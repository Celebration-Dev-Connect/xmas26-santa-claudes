import asyncio
import os
import time

import anyio
from aiohttp import web

from app.admin.main import read_settings, rebalance_players
from app.app import is_admin, sio

NAMESPACE = "/cookie"

STATIONS = ["mix", "chips", "sheet", "plate"]
INPUT = {
    "chips": "dough",
    "sheet": "chipped",
    "plate": "hot",
}  # what each station uses up
NEED = {
    "mix": 0,
    "chips": 1,
    "sheet": 4,
    "plate": 4,
}  # how many of it one job takes
DOUGH_PER_BOWL = 1
CHIPPED_PER_DOUGH = (
    4  # chipping one dough makes this many cookies, so the sheets fill fast
)
OVEN_SECONDS = 4
# Jobs finished faster than this are ignored, so a player can't skip the gesture.
MIN_SECONDS = {
    "mix": 3.5,
    "chips": 0.8,
    "sheet": 0.8,
    "plate": 0.8,
}  # mixing is about 4s of stirring
ROUND_SECONDS = int(os.environ.get("ROUND_SECONDS", "90"))

STATION_OF = {}  # sid -> station
JOBS = {}  # sid -> {"id", "station", "started"}: the job that player is doing right now
WAITING = {
    station: [] for station in STATIONS
}  # players with nothing to do, first come first served
STOCK = {"dough": 0, "chipped": 0, "hot": 0}
OVEN = []  # time.monotonic() when each sheet in the oven is baked
PLATES = 0
DONE = {station: 0 for station in STATIONS}
EVENTS = []  # finished jobs and baked sheets since the last host update, for the host's animations
ROUND_ENDS_AT = None
OVER = False
NEXT_JOB = 0
CHANGED = True


async def client(request):
    async with await anyio.open_file("app/games/cookie/client.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def host(request):
    async with await anyio.open_file("app/games/cookie/host.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def serve_host(app):
    sio.start_background_task(send_to_hosts)


# -------------------------------------------------------------------------------------------------


async def connect(sid, environ, auth):
    global CHANGED
    auth = auth if isinstance(auth, dict) else {}
    print("cookie connect", sid, auth)

    if auth.get("role") == "admin":
        if not is_admin(auth):
            return False
        await sio.enter_room(sid, "cookie-admins", namespace=NAMESPACE)
    if auth.get("role") in ("host", "admin"):
        await sio.enter_room(sid, "cookie-hosts", namespace=NAMESPACE)
        await sio.emit("bakery", state(), to=sid, namespace=NAMESPACE)
        return

    # Keep a reconnecting player's station; otherwise put them where there are fewest players.
    if auth.get("station") in STATIONS:
        station = auth["station"]
    else:
        counts = state()["players"]
        station = min(STATIONS, key=lambda st: counts[st])
    STATION_OF[sid] = station
    CHANGED = True

    await sio.emit("station", {"station": station}, to=sid, namespace=NAMESPACE)
    await sio.emit("round", round(), to=sid, namespace=NAMESPACE)
    await give_job(sid)


async def disconnect(sid, *args):
    global CHANGED
    print("cookie disconnect", sid)
    station = STATION_OF.pop(sid, None)
    if station is None:
        return
    CHANGED = True
    if sid in WAITING[station]:
        WAITING[station].remove(sid)
    # Put back what they were holding so someone else can finish it.
    job = JOBS.pop(sid, None)
    if job and NEED[station] and phase() == "running":
        STOCK[INPUT[station]] += NEED[station]
        await feed(station)


async def start(sid):
    """The admin opens the bakery."""
    global ROUND_ENDS_AT, CHANGED
    if (
        "cookie-admins" not in sio.rooms(sid, namespace=NAMESPACE)
        or phase() != "waiting"
    ):
        return
    ROUND_ENDS_AT = time.monotonic() + ROUND_SECONDS
    CHANGED = True
    await sio.emit("round", round(), namespace=NAMESPACE)
    for player in list(STATION_OF):
        await give_job(player)


async def reset(sid):
    """A bakery host or the admin clears the line and goes back to the join screen."""
    global ROUND_ENDS_AT, OVER, PLATES, OVEN, CHANGED
    if "cookie-hosts" not in sio.rooms(sid, namespace=NAMESPACE):
        return
    ROUND_ENDS_AT = None
    OVER = False
    PLATES = 0
    OVEN = []
    JOBS.clear()
    EVENTS.clear()
    for station in STATIONS:
        WAITING[station].clear()
        DONE[station] = 0
    for item in STOCK:
        STOCK[item] = 0
    CHANGED = True
    await sio.emit("round", round(), namespace=NAMESPACE)


async def rebalance(sid):
    """The admin spreads the bakers evenly across the four stations."""
    if "cookie-admins" in sio.rooms(sid, namespace=NAMESPACE):
        await rebalance_players(STATION_OF, NAMESPACE, STATIONS)


async def done(sid, data):
    """A player finished their job: pass the result down the line and give them the next one."""
    global PLATES, CHANGED
    await end_round_if_time_is_up()
    job = JOBS.get(sid)
    if (
        job is None
        or not isinstance(data, dict)
        or data.get("id") != job["id"]
        or phase() != "running"
    ):
        return
    station = job["station"]
    if time.monotonic() - job["started"] < MIN_SECONDS[station]:
        return

    del JOBS[sid]
    DONE[station] += 1
    EVENTS.append({"station": station})
    CHANGED = True
    if station == "mix":
        STOCK["dough"] += DOUGH_PER_BOWL
        await feed("chips")
    elif station == "chips":
        STOCK["chipped"] += CHIPPED_PER_DOUGH
        await feed("sheet")
    elif station == "sheet":
        OVEN.append(time.monotonic() + OVEN_SECONDS)
    else:
        PLATES += 1

        if PLATES % 10 == 0:
            await sio.emit("plates", {"plates": PLATES}, namespace=NAMESPACE)
    await give_job(sid)


# Settings: the admin page changes these between rounds.


# name: (label on the admin page, lowest, highest, whole number?)
SETTING_LIMITS = {
    "round_seconds": ("Round time", 10, 600, True),
    "mix_seconds": ("Batter mix time", 1, 15, False),
    "dough_per_bowl": ("Dough per bowl", 1, 10, True),
    "chipped_per_dough": ("Cookies per chip job", 1, 12, True),
    "oven_seconds": ("Oven time", 1, 30, False),
}
# Players stir for mix_seconds, but a mix this much quicker still counts.
MIX_SLACK = 0.5


def settings():
    """The settings the admin page can change, by the names it uses for them.
    round() carries them to the players and, through state(), to the hosts and the admin page.
    """
    return {
        "round_seconds": ROUND_SECONDS,
        "mix_seconds": MIN_SECONDS["mix"] + MIX_SLACK,
        "dough_per_bowl": DOUGH_PER_BOWL,
        "chipped_per_dough": CHIPPED_PER_DOUGH,
        "oven_seconds": OVEN_SECONDS,
    }


async def update_settings(sid, data):
    """The admin pressed "Save settings". data is a dict like
    {"round_seconds": 90, "mix_seconds": 4, "dough_per_bowl": 1, "chipped_per_dough": 4, "oven_seconds": 4}.

    Whatever this returns goes back to the admin page:
    {"ok": True} shows "Saved ✓", and {"error": "some reason"} shows the reason in red.
    """
    global ROUND_SECONDS, DOUGH_PER_BOWL, CHIPPED_PER_DOUGH, OVEN_SECONDS, CHANGED
    if "cookie-admins" not in sio.rooms(sid, namespace=NAMESPACE):
        return {"error": "Only the admin can change settings."}
    if phase() == "running":
        return {"error": "Wait for the round to finish first."}

    values, error = read_settings(data, SETTING_LIMITS)
    if values is None:
        return {"error": error}
    ROUND_SECONDS = values["round_seconds"]
    MIN_SECONDS["mix"] = values["mix_seconds"] - MIX_SLACK
    DOUGH_PER_BOWL = values["dough_per_bowl"]
    CHIPPED_PER_DOUGH = values["chipped_per_dough"]
    OVEN_SECONDS = values["oven_seconds"]
    CHANGED = True  # send_to_hosts passes them to the hosts and the admin page
    await sio.emit(
        "round", round(), namespace=NAMESPACE
    )  # the players need the mix time
    return {"ok": True, "settings": settings()}


sio.on("connect", handler=connect, namespace=NAMESPACE)
sio.on("disconnect", handler=disconnect, namespace=NAMESPACE)
sio.on("start", handler=start, namespace=NAMESPACE)
sio.on("reset", handler=reset, namespace=NAMESPACE)
sio.on("rebalance", handler=rebalance, namespace=NAMESPACE)
sio.on("settings", handler=update_settings, namespace=NAMESPACE)

sio.on("done", handler=done, namespace=NAMESPACE)

# -------------------------------------------------------------------------------------------------


def phase():
    if OVER:
        return "over"
    return "waiting" if ROUND_ENDS_AT is None else "running"


def round():
    remaining = (
        None if ROUND_ENDS_AT is None else max(0.0, ROUND_ENDS_AT - time.monotonic())
    )
    return {
        "phase": phase(),
        "remaining": remaining,
        "seconds": ROUND_SECONDS,
        "plates": PLATES,
        "settings": settings(),
    }


def state():
    now = time.monotonic()
    return {
        "players": {
            st: sum(1 for v in STATION_OF.values() if v == st) for st in STATIONS
        },
        "busy": {
            st: sum(1 for j in JOBS.values() if j["station"] == st) for st in STATIONS
        },
        "waiting": {st: len(WAITING[st]) for st in STATIONS},
        "done": dict(DONE),
        "stock": dict(STOCK),
        "oven": [max(0.0, t - now) for t in OVEN],
        "events": [],  # filled by send_to_hosts
        **round(),
    }


async def give_job(sid):
    """Hand a player their next job, or queue them until the station before them delivers."""
    global NEXT_JOB, CHANGED
    station = STATION_OF.get(sid)
    if station is None or phase() != "running" or sid in JOBS:
        return
    need = NEED[station]

    if station == "mix":
        source = None
    else:
        source = INPUT.get(station)
        if source is None:
            return

    CHANGED = True
    if source is not None and need and STOCK[source] < need:
        if sid not in WAITING[station]:
            WAITING[station].append(sid)
        await sio.emit("job", {"waiting_for": source}, to=sid, namespace=NAMESPACE)
        return
    if source is not None and need:
        STOCK[source] -= need
    if sid in WAITING[station]:
        WAITING[station].remove(sid)
    NEXT_JOB += 1
    JOBS[sid] = {
        "id": NEXT_JOB,
        "station": station,
        "started": time.monotonic(),
    }
    await sio.emit(
        "job", {"id": NEXT_JOB, "station": station}, to=sid, namespace=NAMESPACE
    )


async def feed(station):
    """New stock arrived for this station: give it to the players who've been waiting longest."""
    source, need = INPUT[station], NEED[station]
    for sid in list(WAITING[station]):
        if STOCK[source] < need:
            break
        await give_job(sid)


async def end_round_if_time_is_up():
    global OVER, CHANGED
    if not OVER and ROUND_ENDS_AT is not None and time.monotonic() >= ROUND_ENDS_AT:
        OVER = True
        JOBS.clear()
        for waiting in WAITING.values():
            waiting.clear()
        CHANGED = True
        await sio.emit("round", round(), namespace=NAMESPACE)


async def take_out_baked_sheets():
    global OVEN, CHANGED
    now = time.monotonic()
    baked = [t for t in OVEN if t <= now]
    if not baked:
        return
    OVEN = [t for t in OVEN if t > now]
    STOCK["hot"] += NEED["sheet"] * len(baked)
    EVENTS.extend({"station": "oven"} for _ in baked)
    CHANGED = True
    await feed("plate")


async def send_to_hosts():
    """Like send_to_hosts: at most 20 updates a second, with what got finished since last time."""
    global CHANGED
    while True:
        await asyncio.sleep(0.05)
        await end_round_if_time_is_up()
        if phase() == "running":
            await take_out_baked_sheets()
        if CHANGED or OVEN:
            CHANGED = False
            current_state = state()
            current_state["events"] = EVENTS.copy()
            EVENTS.clear()
            await sio.emit(
                "bakery", current_state, room="cookie-hosts", namespace=NAMESPACE
            )
