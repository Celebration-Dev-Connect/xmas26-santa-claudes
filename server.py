import asyncio
import os
import random
import time

import socketio
from aiohttp import web

PORT = int(os.environ.get("PORT", 8080))

CLICKS_RED = 0
CLICKS_GREEN = 0
PLAYERS_RED = []
PLAYERS_GREEN = []
PLAYER_CLICKS = {}
CHANGED = True  # set when the host screen needs a fresh copy of the numbers

# The admin screen starts a round; it lasts ROUND_SECONDS. Clicks before the start are ignored.
ROUND_SECONDS = int(os.environ.get("ROUND_SECONDS", 60))
ROUND_ENDS_AT = None  # time.monotonic() when the clock runs out; None until the admin starts the round
WINNER = None  # "red" | "green" | "tie" once the clock runs out or the rope is pulled all the way
# A team this many clicks ahead has pulled the rope all the way to their side and wins on the spot.
TUG_MARGIN = int(os.environ.get("TUG_MARGIN", 150))

# Set ADMIN_KEY to require /admin?key=... before anyone can start games. Unset, the admin screen is open.
ADMIN_KEY = os.environ.get("ADMIN_KEY")


def is_admin(auth):
    return auth.get("role") == "admin" and (
        not ADMIN_KEY or auth.get("key") == ADMIN_KEY
    )


# Any origin may connect by default. Set CORS_ALLOWED_ORIGINS to a comma-separated list to lock it down.
_origins = os.environ.get("CORS_ALLOWED_ORIGINS")
CORS_ALLOWED_ORIGINS = _origins.split(",") if _origins and _origins != "*" else "*"

sio = socketio.AsyncServer(
    async_mode="aiohttp", cors_allowed_origins=CORS_ALLOWED_ORIGINS
)


@web.middleware
async def not_found(request, handler):
    """Serve the festive 404 page for any URL we don't know."""
    try:
        return await handler(request)
    except web.HTTPNotFound:
        with open("404.html") as f:
            return web.Response(text=f.read(), content_type="text/html", status=404)


app = web.Application(middlewares=[not_found])
sio.attach(app)


async def index(request):
    """Serve the client-side application."""
    with open("index.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


async def host(request):
    """Serve the big-screen tug of war."""
    with open("host.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


def state():
    return {
        "red": CLICKS_RED,
        "green": CLICKS_GREEN,
        "players": {"red": len(PLAYERS_RED), "green": len(PLAYERS_GREEN)},
        "seconds": ROUND_SECONDS,
        "margin": TUG_MARGIN,
        # Seconds left, or None if the round hasn't started. Hosts run their own countdown from this.
        "remaining": None
        if ROUND_ENDS_AT is None
        else max(0.0, ROUND_ENDS_AT - time.monotonic()),
        "winner": WINNER,
        "phase": tug_phase(),
    }


def tug_phase():
    if WINNER is not None:
        return "over"
    return "waiting" if ROUND_ENDS_AT is None else "running"


def tug_round():
    """What players need to know about the round."""
    return {"phase": tug_phase(), "winner": WINNER}


async def end_round_if_time_is_up():
    global WINNER, CHANGED
    if (
        WINNER is None
        and ROUND_ENDS_AT is not None
        and time.monotonic() >= ROUND_ENDS_AT
    ):
        if CLICKS_RED > CLICKS_GREEN:
            WINNER = "red"
        elif CLICKS_GREEN > CLICKS_RED:
            WINNER = "green"
        else:
            WINNER = "tie"
        CHANGED = True
        await sio.emit("round", tug_round())


@sio.event
async def connect(sid, environ, var):
    global CHANGED
    print("connect ", sid, var)
    auth = var if isinstance(var, dict) else {}

    # The host screen watches; it isn't on a team. The admin screen watches too, and can start rounds.
    if auth.get("role") == "admin":
        if not is_admin(auth):
            return False  # wrong key: refuse the connection
        await sio.enter_room(sid, "admins")
    if auth.get("role") in ("host", "admin"):
        await sio.enter_room(sid, "hosts")
        await sio.emit("tug", state(), to=sid)
        return

    CHANGED = True
    team = 0
    # A reconnecting player sends the team they had, so they stay on it.
    if auth.get("team") in (0, 1):
        team = auth["team"]
        (PLAYERS_GREEN if team == 1 else PLAYERS_RED).append(sid)
    elif len(PLAYERS_RED) > len(PLAYERS_GREEN):
        # If there are more players on red, then add them to green
        PLAYERS_GREEN.append(sid)
        team = 1
    else:
        # If there are more players on green, or they are equal, add them to red
        PLAYERS_RED.append(sid)

    await sio.emit("team_info", {"team": team}, to=sid)
    await sio.emit("round", tug_round(), to=sid)


@sio.event
async def chat_message(sid, data):
    print("message ", data)


@sio.event
async def click(sid):
    global CLICKS_RED
    global CLICKS_GREEN
    global CHANGED

    await end_round_if_time_is_up()
    if tug_phase() != "running":
        return  # not started yet, or the buzzer went
    CHANGED = True

    if sid in PLAYERS_RED:
        CLICKS_RED += 1

    if sid in PLAYERS_GREEN:
        CLICKS_GREEN += 1

    if not sid in PLAYER_CLICKS:
        PLAYER_CLICKS[sid] = 0

    PLAYER_CLICKS[sid] += 1

    await end_round_if_rope_is_pulled()


async def end_round_if_rope_is_pulled():
    global WINNER, CHANGED
    if WINNER is None and abs(CLICKS_RED - CLICKS_GREEN) >= TUG_MARGIN:
        WINNER = "red" if CLICKS_RED > CLICKS_GREEN else "green"
        CHANGED = True
        await sio.emit("round", tug_round())


@sio.event
async def start(sid):
    """The admin starts the clock."""
    global ROUND_ENDS_AT, CHANGED
    if "admins" in sio.rooms(sid) and tug_phase() == "waiting":
        ROUND_ENDS_AT = time.monotonic() + ROUND_SECONDS
        CHANGED = True
        await sio.emit("round", tug_round())


async def rebalance_players(sids, namespace, teams):
    """Shuffle the players and deal them out across `teams` in turn, so the teams come out even
    and nobody keeps their old team just because of the order they reconnect in.
    Each player is told their new team, then dropped; their page reconnects straight onto it."""
    sids = list(sids)
    random.shuffle(sids)
    for i, sid in enumerate(sids):
        await sio.emit("rebalance", {"team": teams[i % len(teams)]}, to=sid, namespace=namespace)
    for sid in sids:
        await sio.disconnect(sid, namespace=namespace)


@sio.event
async def rebalance(sid):
    """The admin evens out the tug of war teams."""
    if "admins" in sio.rooms(sid):
        await rebalance_players(PLAYERS_RED + PLAYERS_GREEN, "/", [0, 1])


@sio.event
async def reset(sid):
    """A host or the admin clears the scores and goes back to the join screen."""
    global CLICKS_RED, CLICKS_GREEN, CHANGED, ROUND_ENDS_AT, WINNER
    if "hosts" in sio.rooms(sid):
        CLICKS_RED = CLICKS_GREEN = 0
        ROUND_ENDS_AT = None
        WINNER = None
        CHANGED = True
        await sio.emit("round", tug_round())


@sio.event
def disconnect(sid):
    global CHANGED
    print("disconnect ", sid)
    for players in (PLAYERS_RED, PLAYERS_GREEN):
        if sid in players:
            players.remove(sid)
            CHANGED = True


async def send_to_hosts():
    """Send the numbers to host screens at most 20 times a second, and only when they changed."""
    global CHANGED
    while True:
        await asyncio.sleep(0.05)
        await end_round_if_time_is_up()
        if CHANGED:
            CHANGED = False
            await sio.emit("tug", state(), room="hosts")


async def start_sending(app):
    sio.start_background_task(send_to_hosts)


# ---------------------------------------------------------------------------
# Gift sorting game: players see a gift and tap the house it belongs to.
# Lives on the /sort Socket.IO namespace so none of its events mix with tug of war.
# ---------------------------------------------------------------------------

SORT_NS = "/sort"
SORT_HOUSES = 4  # gift kind N belongs in house N (0 red square, 1 blue circle, 2 green triangle, 3 gold star)
SORT_ROUND_SECONDS = int(os.environ.get("SORT_ROUND_SECONDS", 60))
SORT_WRONG_LOCK_SECONDS = (
    2.0 # a wrong house freezes that player briefly, so tapping every house doesn't pay
)

SORT_SCORE_RED = 0
SORT_SCORE_GREEN = 0
SORT_PLAYERS_RED = []
SORT_PLAYERS_GREEN = []
SORT_GIFTS = {}  # sid -> the gift kind that player is holding
SORT_LOCKED_UNTIL = {}  # sid -> time.monotonic() until which their taps are ignored
SORT_HOUSE_TOTALS = [0] * SORT_HOUSES
SORT_DELIVERIES = []  # correct sorts since the last host update: {"team": "red"|"green", "house": n}
SORT_ROUND_ENDS_AT = None
SORT_WINNER = None
SORT_CHANGED = True


def sort_new_gift(sid):
    SORT_GIFTS[sid] = random.randrange(SORT_HOUSES)
    return SORT_GIFTS[sid]


def sort_team_of(sid):
    if sid in SORT_PLAYERS_RED:
        return "red"
    if sid in SORT_PLAYERS_GREEN:
        return "green"
    return None


def sort_remaining():
    return (
        None
        if SORT_ROUND_ENDS_AT is None
        else max(0.0, SORT_ROUND_ENDS_AT - time.monotonic())
    )


def sort_round():
    """What players need to know about the round."""
    if SORT_WINNER is not None:
        phase = "over"
    elif SORT_ROUND_ENDS_AT is None:
        phase = "waiting"
    else:
        phase = "running"
    return {
        "phase": phase,
        "winner": SORT_WINNER,
        "remaining": sort_remaining(),
        "seconds": SORT_ROUND_SECONDS,
    }


def sort_state():
    """What host screens need: scores, the round, and the gifts to fire since last time."""
    return {
        "red": SORT_SCORE_RED,
        "green": SORT_SCORE_GREEN,
        "players": {"red": len(SORT_PLAYERS_RED), "green": len(SORT_PLAYERS_GREEN)},
        "houses": SORT_HOUSE_TOTALS,
        "deliveries": [],  # filled by sort_send_to_hosts; a freshly connected host has nothing to fire
        **sort_round(),
    }


async def sort_end_round_if_time_is_up():
    global SORT_WINNER, SORT_CHANGED
    if (
        SORT_WINNER is None
        and SORT_ROUND_ENDS_AT is not None
        and time.monotonic() >= SORT_ROUND_ENDS_AT
    ):
        if SORT_SCORE_RED > SORT_SCORE_GREEN:
            SORT_WINNER = "red"
        elif SORT_SCORE_GREEN > SORT_SCORE_RED:
            SORT_WINNER = "green"
        else:
            SORT_WINNER = "tie"
        SORT_CHANGED = True
        await sio.emit("round", sort_round(), namespace=SORT_NS)


@sio.on("connect", namespace=SORT_NS)
async def sort_connect(sid, environ, auth):
    global SORT_CHANGED
    auth = auth if isinstance(auth, dict) else {}
    print("sort connect ", sid, auth)

    if auth.get("role") == "admin":
        if not is_admin(auth):
            return False
        await sio.enter_room(sid, "sort-admins", namespace=SORT_NS)
    if auth.get("role") in ("host", "admin"):
        await sio.enter_room(sid, "sort-hosts", namespace=SORT_NS)
        await sio.emit("sort", sort_state(), to=sid, namespace=SORT_NS)
        return

    # Same team rules as tug of war: keep a reconnecting player's team, otherwise fill the smaller team.
    if auth.get("team") in (0, 1):
        team = auth["team"]
    else:
        team = 1 if len(SORT_PLAYERS_RED) > len(SORT_PLAYERS_GREEN) else 0
    (SORT_PLAYERS_GREEN if team == 1 else SORT_PLAYERS_RED).append(sid)
    SORT_CHANGED = True

    await sio.emit("team_info", {"sid": sid, "team": team}, to=sid, namespace=SORT_NS)
    await sio.emit("round", sort_round(), to=sid, namespace=SORT_NS)
    await sio.emit("gift", {"gift": sort_new_gift(sid)}, to=sid, namespace=SORT_NS)


@sio.on("deliver", namespace=SORT_NS)
async def sort_deliver(sid, data):
    """A player tapped a house for the gift they're holding."""
    global SORT_SCORE_RED, SORT_SCORE_GREEN, SORT_CHANGED
    team = sort_team_of(sid)
    house = data.get("house") if isinstance(data, dict) else None
    if team is None or house not in range(SORT_HOUSES):
        return

    await sort_end_round_if_time_is_up()
    if SORT_WINNER is not None:
        return
    now = time.monotonic()
    if now < SORT_LOCKED_UNTIL.get(sid, 0):
        return
    if SORT_ROUND_ENDS_AT is None:
        return  # the admin hasn't started the round yet

    if house != SORT_GIFTS.get(sid):
        SORT_LOCKED_UNTIL[sid] = now + SORT_WRONG_LOCK_SECONDS
        await sio.emit(
            "wrong", {"locked": SORT_WRONG_LOCK_SECONDS}, to=sid, namespace=SORT_NS
        )
        return

    if team == "red":
        SORT_SCORE_RED += 1
    else:
        SORT_SCORE_GREEN += 1
    SORT_HOUSE_TOTALS[house] += 1
    SORT_DELIVERIES.append({"team": team, "house": house})
    SORT_CHANGED = True
    await sio.emit("right", {"gift": sort_new_gift(sid)}, to=sid, namespace=SORT_NS)


@sio.on("start", namespace=SORT_NS)
async def sort_start(sid):
    """The admin starts the clock."""
    global SORT_ROUND_ENDS_AT, SORT_CHANGED
    if (
        "sort-admins" in sio.rooms(sid, namespace=SORT_NS)
        and SORT_ROUND_ENDS_AT is None
        and SORT_WINNER is None
    ):
        SORT_ROUND_ENDS_AT = time.monotonic() + SORT_ROUND_SECONDS
        SORT_CHANGED = True
        await sio.emit("round", sort_round(), namespace=SORT_NS)


@sio.on("rebalance", namespace=SORT_NS)
async def sort_rebalance(sid):
    """The admin evens out the gift sorting teams."""
    if "sort-admins" in sio.rooms(sid, namespace=SORT_NS):
        await rebalance_players(SORT_PLAYERS_RED + SORT_PLAYERS_GREEN, SORT_NS, [0, 1])


@sio.on("reset", namespace=SORT_NS)
async def sort_reset(sid):
    """A sort host or the admin clears the scores and goes back to the join screen."""
    global \
        SORT_SCORE_RED, \
        SORT_SCORE_GREEN, \
        SORT_HOUSE_TOTALS, \
        SORT_ROUND_ENDS_AT, \
        SORT_WINNER, \
        SORT_CHANGED
    if "sort-hosts" not in sio.rooms(sid, namespace=SORT_NS):
        return
    SORT_SCORE_RED = SORT_SCORE_GREEN = 0
    SORT_HOUSE_TOTALS = [0] * SORT_HOUSES
    SORT_DELIVERIES.clear()
    SORT_LOCKED_UNTIL.clear()
    SORT_ROUND_ENDS_AT = None
    SORT_WINNER = None
    SORT_CHANGED = True
    await sio.emit("round", sort_round(), namespace=SORT_NS)


@sio.on("disconnect", namespace=SORT_NS)
def sort_disconnect(sid, *args):
    global SORT_CHANGED
    print("sort disconnect ", sid)
    for players in (SORT_PLAYERS_RED, SORT_PLAYERS_GREEN):
        if sid in players:
            players.remove(sid)
            SORT_CHANGED = True
    SORT_GIFTS.pop(sid, None)
    SORT_LOCKED_UNTIL.pop(sid, None)


async def sort_send_to_hosts():
    """Like send_to_hosts: at most 20 updates a second, carrying the gifts Santa should fire."""
    global SORT_CHANGED
    while True:
        await asyncio.sleep(0.05)
        await sort_end_round_if_time_is_up()
        if SORT_CHANGED:
            SORT_CHANGED = False
            state = sort_state()
            state["deliveries"] = SORT_DELIVERIES.copy()
            SORT_DELIVERIES.clear()  # before the await, so a delivery arriving mid-send isn't lost
            await sio.emit("sort", state, room="sort-hosts", namespace=SORT_NS)


async def sort_start_sending(app):
    sio.start_background_task(sort_send_to_hosts)


# ---------------------------------------------------------------------------
# Cookie bakery: a cooperative assembly line on the /cookies namespace.
# Players are split across four stations; each station turns the previous station's
# output into its own: mix bowls -> dough, add chips -> chipped cookies,
# fill sheets -> oven -> hot cookies, plate them -> plates for Santa.
# Everything starts empty: only the mixers have work until the first batter comes down the line.
# ---------------------------------------------------------------------------

COOKIE_NS = "/cookies"
COOKIE_STATIONS = ["mix", "chips", "sheet", "plate"]
COOKIE_INPUT = {
    "chips": "dough",
    "sheet": "chipped",
    "plate": "hot",
}  # what each station uses up
COOKIE_NEED = {
    "mix": 0,
    "chips": 1,
    "sheet": 4,
    "plate": 4,
}  # how many of it one job takes
COOKIE_DOUGH_PER_BOWL = 1
COOKIE_CHIPPED_PER_DOUGH = (
    4  # chipping one dough makes this many cookies, so the sheets fill fast
)
COOKIE_OVEN_SECONDS = 4
# Jobs finished faster than this are ignored, so a player can't skip the gesture.
COOKIE_MIN_SECONDS = {
    "mix": 3.5,
    "chips": 0.8,
    "sheet": 0.8,
    "plate": 0.8,
}  # mixing is about 4s of stirring
COOKIE_ROUND_SECONDS = int(os.environ.get("COOKIE_ROUND_SECONDS", 90))

COOKIE_STATION_OF = {}  # sid -> station
COOKIE_JOBS = {}  # sid -> {"id", "station", "started"}: the job that player is doing right now
COOKIE_WAITING = {
    station: [] for station in COOKIE_STATIONS
}  # players with nothing to do, first come first served
COOKIE_STOCK = {"dough": 0, "chipped": 0, "hot": 0}
COOKIE_OVEN = []  # time.monotonic() when each sheet in the oven is baked
COOKIE_PLATES = 0
COOKIE_DONE = {station: 0 for station in COOKIE_STATIONS}
COOKIE_EVENTS = []  # finished jobs and baked sheets since the last host update, for the host's animations
COOKIE_ROUND_ENDS_AT = None
COOKIE_OVER = False
COOKIE_NEXT_JOB = 0
COOKIE_CHANGED = True


def cookie_phase():
    if COOKIE_OVER:
        return "over"
    return "waiting" if COOKIE_ROUND_ENDS_AT is None else "running"


def cookie_round():
    remaining = (
        None
        if COOKIE_ROUND_ENDS_AT is None
        else max(0.0, COOKIE_ROUND_ENDS_AT - time.monotonic())
    )
    return {
        "phase": cookie_phase(),
        "remaining": remaining,
        "seconds": COOKIE_ROUND_SECONDS,
        "plates": COOKIE_PLATES,
    }


def cookie_state():
    now = time.monotonic()
    return {
        "players": {
            st: sum(1 for v in COOKIE_STATION_OF.values() if v == st)
            for st in COOKIE_STATIONS
        },
        "busy": {
            st: sum(1 for j in COOKIE_JOBS.values() if j["station"] == st)
            for st in COOKIE_STATIONS
        },
        "waiting": {st: len(COOKIE_WAITING[st]) for st in COOKIE_STATIONS},
        "done": dict(COOKIE_DONE),
        "stock": dict(COOKIE_STOCK),
        "oven": [max(0.0, t - now) for t in COOKIE_OVEN],
        "events": [],  # filled by cookie_send_to_hosts
        **cookie_round(),
    }


async def cookie_give_job(sid):
    """Hand a player their next job, or queue them until the station before them delivers."""
    global COOKIE_NEXT_JOB, COOKIE_CHANGED
    station = COOKIE_STATION_OF.get(sid)
    if station is None or cookie_phase() != "running" or sid in COOKIE_JOBS:
        return
    source, need = COOKIE_INPUT.get(station), COOKIE_NEED[station]
    COOKIE_CHANGED = True
    if need and COOKIE_STOCK[source] < need:
        if sid not in COOKIE_WAITING[station]:
            COOKIE_WAITING[station].append(sid)
        await sio.emit("job", {"waiting_for": source}, to=sid, namespace=COOKIE_NS)
        return
    if need:
        COOKIE_STOCK[source] -= need
    if sid in COOKIE_WAITING[station]:
        COOKIE_WAITING[station].remove(sid)
    COOKIE_NEXT_JOB += 1
    COOKIE_JOBS[sid] = {
        "id": COOKIE_NEXT_JOB,
        "station": station,
        "started": time.monotonic(),
    }
    await sio.emit(
        "job", {"id": COOKIE_NEXT_JOB, "station": station}, to=sid, namespace=COOKIE_NS
    )


async def cookie_feed(station):
    """New stock arrived for this station: give it to the players who've been waiting longest."""
    source, need = COOKIE_INPUT[station], COOKIE_NEED[station]
    for sid in list(COOKIE_WAITING[station]):
        if COOKIE_STOCK[source] < need:
            break
        await cookie_give_job(sid)


async def cookie_end_round_if_time_is_up():
    global COOKIE_OVER, COOKIE_CHANGED
    if (
        not COOKIE_OVER
        and COOKIE_ROUND_ENDS_AT is not None
        and time.monotonic() >= COOKIE_ROUND_ENDS_AT
    ):
        COOKIE_OVER = True
        COOKIE_JOBS.clear()
        for waiting in COOKIE_WAITING.values():
            waiting.clear()
        COOKIE_CHANGED = True
        await sio.emit("round", cookie_round(), namespace=COOKIE_NS)


async def cookie_take_out_baked_sheets():
    global COOKIE_OVEN, COOKIE_CHANGED
    now = time.monotonic()
    baked = [t for t in COOKIE_OVEN if t <= now]
    if not baked:
        return
    COOKIE_OVEN = [t for t in COOKIE_OVEN if t > now]
    COOKIE_STOCK["hot"] += COOKIE_NEED["sheet"] * len(baked)
    COOKIE_EVENTS.extend({"station": "oven"} for _ in baked)
    COOKIE_CHANGED = True
    await cookie_feed("plate")


@sio.on("connect", namespace=COOKIE_NS)
async def cookie_connect(sid, environ, auth):
    global COOKIE_CHANGED
    auth = auth if isinstance(auth, dict) else {}
    print("cookie connect ", sid, auth)

    if auth.get("role") == "admin":
        if not is_admin(auth):
            return False
        await sio.enter_room(sid, "cookie-admins", namespace=COOKIE_NS)
    if auth.get("role") in ("host", "admin"):
        await sio.enter_room(sid, "cookie-hosts", namespace=COOKIE_NS)
        await sio.emit("bakery", cookie_state(), to=sid, namespace=COOKIE_NS)
        return

    # Keep a reconnecting player's station; otherwise put them where there are fewest players.
    if auth.get("station") in COOKIE_STATIONS:
        station = auth["station"]
    else:
        counts = cookie_state()["players"]
        station = min(COOKIE_STATIONS, key=lambda st: counts[st])
    COOKIE_STATION_OF[sid] = station
    COOKIE_CHANGED = True

    await sio.emit("station", {"station": station}, to=sid, namespace=COOKIE_NS)
    await sio.emit("round", cookie_round(), to=sid, namespace=COOKIE_NS)
    await cookie_give_job(sid)


@sio.on("done", namespace=COOKIE_NS)
async def cookie_done(sid, data):
    """A player finished their job: pass the result down the line and give them the next one."""
    global COOKIE_PLATES, COOKIE_CHANGED
    await cookie_end_round_if_time_is_up()
    job = COOKIE_JOBS.get(sid)
    if (
        job is None
        or not isinstance(data, dict)
        or data.get("id") != job["id"]
        or cookie_phase() != "running"
    ):
        return
    station = job["station"]
    if time.monotonic() - job["started"] < COOKIE_MIN_SECONDS[station]:
        return

    del COOKIE_JOBS[sid]
    COOKIE_DONE[station] += 1
    COOKIE_EVENTS.append({"station": station})
    COOKIE_CHANGED = True
    if station == "mix":
        COOKIE_STOCK["dough"] += COOKIE_DOUGH_PER_BOWL
        await cookie_feed("chips")
    elif station == "chips":
        COOKIE_STOCK["chipped"] += COOKIE_CHIPPED_PER_DOUGH
        await cookie_feed("sheet")
    elif station == "sheet":
        COOKIE_OVEN.append(time.monotonic() + COOKIE_OVEN_SECONDS)
    else:
        COOKIE_PLATES += 1
        await sio.emit("plates", {"plates": COOKIE_PLATES}, namespace=COOKIE_NS)
    await cookie_give_job(sid)


@sio.on("start", namespace=COOKIE_NS)
async def cookie_start(sid):
    """The admin opens the bakery."""
    global COOKIE_ROUND_ENDS_AT, COOKIE_CHANGED
    if (
        "cookie-admins" not in sio.rooms(sid, namespace=COOKIE_NS)
        or cookie_phase() != "waiting"
    ):
        return
    COOKIE_ROUND_ENDS_AT = time.monotonic() + COOKIE_ROUND_SECONDS
    COOKIE_CHANGED = True
    await sio.emit("round", cookie_round(), namespace=COOKIE_NS)
    for player in list(COOKIE_STATION_OF):
        await cookie_give_job(player)


@sio.on("rebalance", namespace=COOKIE_NS)
async def cookie_rebalance(sid):
    """The admin spreads the bakers evenly across the four stations."""
    if "cookie-admins" in sio.rooms(sid, namespace=COOKIE_NS):
        await rebalance_players(COOKIE_STATION_OF, COOKIE_NS, COOKIE_STATIONS)


@sio.on("reset", namespace=COOKIE_NS)
async def cookie_reset(sid):
    """A bakery host or the admin clears the line and goes back to the join screen."""
    global COOKIE_ROUND_ENDS_AT, COOKIE_OVER, COOKIE_PLATES, COOKIE_OVEN, COOKIE_CHANGED
    if "cookie-hosts" not in sio.rooms(sid, namespace=COOKIE_NS):
        return
    COOKIE_ROUND_ENDS_AT = None
    COOKIE_OVER = False
    COOKIE_PLATES = 0
    COOKIE_OVEN = []
    COOKIE_JOBS.clear()
    COOKIE_EVENTS.clear()
    for station in COOKIE_STATIONS:
        COOKIE_WAITING[station].clear()
        COOKIE_DONE[station] = 0
    for item in COOKIE_STOCK:
        COOKIE_STOCK[item] = 0
    COOKIE_CHANGED = True
    await sio.emit("round", cookie_round(), namespace=COOKIE_NS)


@sio.on("disconnect", namespace=COOKIE_NS)
async def cookie_disconnect(sid, *args):
    global COOKIE_CHANGED
    print("cookie disconnect ", sid)
    station = COOKIE_STATION_OF.pop(sid, None)
    if station is None:
        return
    COOKIE_CHANGED = True
    if sid in COOKIE_WAITING[station]:
        COOKIE_WAITING[station].remove(sid)
    # Put back what they were holding so someone else can finish it.
    job = COOKIE_JOBS.pop(sid, None)
    if job and COOKIE_NEED[station] and cookie_phase() == "running":
        COOKIE_STOCK[COOKIE_INPUT[station]] += COOKIE_NEED[station]
        await cookie_feed(station)


async def cookie_send_to_hosts():
    """Like send_to_hosts: at most 20 updates a second, with what got finished since last time."""
    global COOKIE_CHANGED
    while True:
        await asyncio.sleep(0.05)
        await cookie_end_round_if_time_is_up()
        if cookie_phase() == "running":
            await cookie_take_out_baked_sheets()
        if COOKIE_CHANGED or COOKIE_OVEN:
            COOKIE_CHANGED = False
            state = cookie_state()
            state["events"] = COOKIE_EVENTS.copy()
            COOKIE_EVENTS.clear()
            await sio.emit("bakery", state, room="cookie-hosts", namespace=COOKIE_NS)


async def cookie_start_sending(app):
    sio.start_background_task(cookie_send_to_hosts)


async def cookie_page(request):
    """Serve a baker's station screen."""
    with open("cookies.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


async def cookie_host_page(request):
    """Serve the big-screen view of the whole assembly line."""
    with open("cookies-host.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


async def admin_page(request):
    """Serve the admin screen that starts each game."""
    with open("admin.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


async def sort_page(request):
    """Serve the player's gift-sorting screen."""
    with open("sort.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


async def sort_host_page(request):
    """Serve the big-screen street of houses."""
    with open("sort-host.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


app.router.add_static("/static", "static")
app.router.add_get("/rope", index)
app.router.add_get("/rope/host", host)
app.on_startup.append(start_sending)
app.router.add_get("/admin", admin_page)
app.router.add_get("/sort", sort_page)
app.router.add_get("/sort/host", sort_host_page)
app.on_startup.append(sort_start_sending)
app.router.add_get("/cookies", cookie_page)
app.router.add_get("/cookies/host", cookie_host_page)
app.on_startup.append(cookie_start_sending)

if __name__ == "__main__":
    web.run_app(app, port=PORT)

"""
- People join, assign sids to different teams
- Track clicks, click route
- Host screen, show clicks of both teams on each half
- Admin screen
"""
