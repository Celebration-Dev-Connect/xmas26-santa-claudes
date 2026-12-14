import asyncio
import os
import random
import time

import anyio
from aiohttp import web

from app.admin.main import read_settings, rebalance_players
from app.app import is_admin, sio

NAMESPACE = "/sort"

HOUSES = 4  # gift kind N belongs in house N (0 red square, 1 blue circle, 2 green triangle, 3 gold star)
ROUND_SECONDS = int(os.environ.get("ROUND_SECONDS", "60"))
WRONG_LOCK_SECONDS = (
    2.0  # a wrong house freezes that player briefly, so tapping every house doesn't pay
)

SCORE_RED = 0
SCORE_GREEN = 0
PLAYERS_RED = []
PLAYERS_GREEN = []
GIFTS = {}  # sid -> the gift kind that player is holding
LOCKED_UNTIL = {}  # sid -> time.monotonic() until which their taps are ignored
HOUSE_TOTALS = [0] * HOUSES
DELIVERIES = []  # correct sorts since the last host update: {"team": "red"|"green", "house": n}
ROUND_ENDS_AT = None
WINNER = None
CHANGED = True


async def client(request):
    async with await anyio.open_file("app/games/sort/client.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def host(request):
    async with await anyio.open_file("app/games/sort/host.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def serve_host(app):
    sio.start_background_task(send_to_hosts)


# -------------------------------------------------------------------------------------------------


async def connect(sid, environ, auth):
    global CHANGED
    auth = auth if isinstance(auth, dict) else {}
    print("sort connect", sid, auth)

    if auth.get("role") == "admin":
        if not is_admin(auth):
            return False
        await sio.enter_room(sid, "sort-admins", namespace=NAMESPACE)
    if auth.get("role") in ("host", "admin"):
        await sio.enter_room(sid, "sort-hosts", namespace=NAMESPACE)
        await sio.emit("sort", state(), to=sid, namespace=NAMESPACE)
        return

    # Same team rules as tug of war: keep a reconnecting player's team, otherwise fill the smaller team.
    if auth.get("team") in (0, 1):
        team = auth["team"]
    else:
        team = 1 if len(PLAYERS_RED) > len(PLAYERS_GREEN) else 0
    (PLAYERS_GREEN if team == 1 else PLAYERS_RED).append(sid)
    CHANGED = True

    await sio.emit("team_info", {"sid": sid, "team": team}, to=sid, namespace=NAMESPACE)
    await sio.emit("round", round(), to=sid, namespace=NAMESPACE)
    await sio.emit("gift", {"gift": new_gift(sid)}, to=sid, namespace=NAMESPACE)


def disconnect(sid, *args):
    global CHANGED
    print("sort disconnect", sid)
    for players in (PLAYERS_RED, PLAYERS_GREEN):
        if sid in players:
            players.remove(sid)
            CHANGED = True
    GIFTS.pop(sid, None)
    LOCKED_UNTIL.pop(sid, None)


async def start(sid):
    """The admin starts the clock."""
    global ROUND_ENDS_AT, CHANGED
    if (
        "sort-admins" in sio.rooms(sid, namespace=NAMESPACE)
        and ROUND_ENDS_AT is None
        and WINNER is None
    ):
        ROUND_ENDS_AT = time.monotonic() + ROUND_SECONDS
        CHANGED = True
        await sio.emit("round", round(), namespace=NAMESPACE)


async def reset(sid):
    """A sort host or the admin clears the scores and goes back to the join screen."""
    global SCORE_RED, SCORE_GREEN, HOUSE_TOTALS, ROUND_ENDS_AT, WINNER, CHANGED
    if "sort-hosts" not in sio.rooms(sid, namespace=NAMESPACE):
        return
    SCORE_RED = SCORE_GREEN = 0
    HOUSE_TOTALS = [0] * HOUSES
    DELIVERIES.clear()
    LOCKED_UNTIL.clear()
    ROUND_ENDS_AT = None
    WINNER = None
    CHANGED = True
    await sio.emit("round", round(), namespace=NAMESPACE)


async def rebalance(sid):
    """The admin evens out the gift sorting teams."""
    if "sort-admins" in sio.rooms(sid, namespace=NAMESPACE):
        await rebalance_players(PLAYERS_RED + PLAYERS_GREEN, NAMESPACE, [0, 1])


async def deliver(sid, data):
    """A player tapped a house for the gift they're holding."""
    global SCORE_RED, SCORE_GREEN, CHANGED
    team = team_of(sid)
    house = data.get("house") if isinstance(data, dict) else None

    if team is None or house not in range(HOUSES) or house == None:
        return

    await end_round_if_time_is_up()
    if WINNER is not None:
        return
    now = time.monotonic()
    if now < LOCKED_UNTIL.get(sid, 0):
        return
    if ROUND_ENDS_AT is None:
        return  # the admin hasn't started the round yet

    if house != GIFTS.get(sid):
        LOCKED_UNTIL[sid] = now + WRONG_LOCK_SECONDS
        await sio.emit(
            "wrong", {"locked": WRONG_LOCK_SECONDS}, to=sid, namespace=NAMESPACE
        )
        return

    if team == "red":
        SCORE_RED += 1
    else:
        SCORE_GREEN += 1

    HOUSE_TOTALS[house] += 1
    DELIVERIES.append({"team": team, "house": house})
    CHANGED = True
    await sio.emit("right", {"gift": new_gift(sid)}, to=sid, namespace=NAMESPACE)


# Settings: the admin page changes these between rounds.


# name: (label on the admin page, lowest, highest, whole number?)
SETTING_LIMITS = {
    "round_seconds": ("Round time", 10, 600, True),
    "cooldown_seconds": ("Wrong-house cooldown", 0, 10, False),
}


def settings():
    """The settings the admin page can change, by the names it uses for them."""
    return {"round_seconds": ROUND_SECONDS, "cooldown_seconds": WRONG_LOCK_SECONDS}


async def update_settings(sid, data):
    """The admin pressed "Save settings". data is a dict like {"round_seconds": 60, "cooldown_seconds": 2}.

    Whatever this returns goes back to the admin page:
    {"ok": True} shows "Saved ✓", and {"error": "some reason"} shows the reason in red.
    """
    global ROUND_SECONDS, WRONG_LOCK_SECONDS, CHANGED
    if "sort-admins" not in sio.rooms(sid, namespace=NAMESPACE):
        return {"error": "Only the admin can change settings."}
    if round()["phase"] == "running":
        return {"error": "Wait for the round to finish first."}

    values, error = read_settings(data, SETTING_LIMITS)
    if values is None:
        return {"error": error}
    ROUND_SECONDS = values["round_seconds"]
    WRONG_LOCK_SECONDS = values["cooldown_seconds"]
    CHANGED = True  # send_to_hosts passes them to the hosts and the admin page
    await sio.emit("round", round(), namespace=NAMESPACE)
    return {"ok": True, "settings": settings()}


sio.on("connect", handler=connect, namespace=NAMESPACE)
sio.on("disconnect", handler=disconnect, namespace=NAMESPACE)
sio.on("start", handler=start, namespace=NAMESPACE)
sio.on("reset", handler=reset, namespace=NAMESPACE)
sio.on("rebalance", handler=rebalance, namespace=NAMESPACE)
sio.on("settings", handler=update_settings, namespace=NAMESPACE)

sio.on("deliver", handler=deliver, namespace=NAMESPACE)

# -------------------------------------------------------------------------------------------------


def new_gift(sid):
    GIFTS[sid] = random.randrange(HOUSES)
    return GIFTS[sid]


def team_of(sid):
    if sid in PLAYERS_RED:
        return "red"
    if sid in PLAYERS_GREEN:
        return "green"
    return None


def remaining():
    return None if ROUND_ENDS_AT is None else max(0.0, ROUND_ENDS_AT - time.monotonic())


def round():
    """What players need to know about the round."""
    if WINNER is not None:
        phase = "over"
    elif ROUND_ENDS_AT is None:
        phase = "waiting"
    else:
        phase = "running"
    return {
        "phase": phase,
        "winner": WINNER,
        "remaining": remaining(),
        "seconds": ROUND_SECONDS,
        "settings": settings(),
    }


def state():
    """What host screens need: scores, the round, and the gifts to fire since last time."""
    return {
        "red": SCORE_RED,
        "green": SCORE_GREEN,
        "players": {"red": len(PLAYERS_RED), "green": len(PLAYERS_GREEN)},
        "houses": HOUSE_TOTALS,
        "deliveries": [],  # filled by send_to_hosts; a freshly connected host has nothing to fire
        **round(),
    }


async def end_round_if_time_is_up():
    global WINNER, CHANGED
    if (
        WINNER is None
        and ROUND_ENDS_AT is not None
        and time.monotonic() >= ROUND_ENDS_AT
    ):
        if SCORE_RED > SCORE_GREEN:
            WINNER = "red"
        elif SCORE_GREEN > SCORE_RED:
            WINNER = "green"
        else:
            WINNER = "tie"
        CHANGED = True
        await sio.emit("round", round(), namespace=NAMESPACE)


async def send_to_hosts():
    """Like send_to_hosts: at most 20 updates a second, carrying the gifts Santa should fire."""
    global CHANGED
    while True:
        await asyncio.sleep(0.05)
        await end_round_if_time_is_up()
        if CHANGED:
            CHANGED = False
            current_state = state()
            current_state["deliveries"] = DELIVERIES.copy()
            DELIVERIES.clear()  # before the await, so a delivery arriving mid-send isn't lost
            await sio.emit(
                "sort", current_state, room="sort-hosts", namespace=NAMESPACE
            )
