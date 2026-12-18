import asyncio
import os
import time

import anyio
from aiohttp import web

from app.admin.main import read_settings, rebalance_players
from app.app import is_admin, sio

NAMESPACE = "/rope"

CLICKS_RED = 0
CLICKS_GREEN = 0
PLAYERS_RED = []
PLAYERS_GREEN = []
PLAYER_CLICKS = {}  # player id: clicks this round
# sid: the player id the phone sent. A phone keeps its id when it reconnects with a new sid,
# so its clicks still count for it.
PLAYER_IDS = {}
CHANGED = True  # set when the host screen needs a fresh copy of the numbers

# The admin screen starts a round; it lasts ROUND_SECONDS. Clicks before the start are ignored.
ROUND_SECONDS = int(os.environ.get("ROUND_SECONDS", "60"))
ROUND_ENDS_AT = None  # time.monotonic() when the clock runs out; None until the admin starts the round
WINNER = None  # "red" | "green" | "tie" once the clock runs out or the rope is pulled all the way
# A team this many clicks ahead has pulled the rope all the way to their side and wins on the spot.
TUG_MARGIN = int(os.environ.get("TUG_MARGIN", "150"))
TOP_ENABLED = 1
TOP_PLACES = 3


async def client(request):
    async with await anyio.open_file("app/games/rope/client.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def host(request):
    async with await anyio.open_file("app/games/rope/host.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def serve_host(app):
    sio.start_background_task(send_to_hosts)


# -------------------------------------------------------------------------------------------------


async def connect(sid, environ, var):
    global CHANGED
    print("rope connect", sid, var)
    auth = var if isinstance(var, dict) else {}

    # The host screen watches; it isn't on a team. The admin screen watches too, and can start rounds.
    if auth.get("role") == "admin":
        if not is_admin(auth):
            return False  # wrong key: refuse the connection
        await sio.enter_room(sid, "admins", namespace=NAMESPACE)
    if auth.get("role") in ("host", "admin"):
        await sio.enter_room(sid, "hosts", namespace=NAMESPACE)
        await sio.emit("tug", state(), to=sid, namespace=NAMESPACE)
        return

    CHANGED = True
    player = auth.get("player")
    if isinstance(player, str) and 0 < len(player) <= 64:
        PLAYER_IDS[sid] = player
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

    await sio.emit("team_info", {"team": team}, to=sid, namespace=NAMESPACE)
    await sio.emit("round", tug_round(), to=sid, namespace=NAMESPACE)


def disconnect(sid):
    global CHANGED
    print("rope disconnect", sid)
    PLAYER_IDS.pop(sid, None)
    for players in (PLAYERS_RED, PLAYERS_GREEN):
        if sid in players:
            players.remove(sid)
            CHANGED = True


async def start(sid):
    """The admin starts the clock."""
    global ROUND_ENDS_AT, CHANGED
    if "admins" in sio.rooms(sid, namespace=NAMESPACE) and tug_phase() == "waiting":
        ROUND_ENDS_AT = time.monotonic() + ROUND_SECONDS
        CHANGED = True
        await sio.emit("round", tug_round(), namespace=NAMESPACE)


async def reset(sid):
    """A host or the admin clears the scores and goes back to the join screen."""
    global CLICKS_RED, CLICKS_GREEN, CHANGED, ROUND_ENDS_AT, WINNER, PLAYER_CLICKS
    if "hosts" in sio.rooms(sid, namespace=NAMESPACE):
        CLICKS_RED = CLICKS_GREEN = 0
        PLAYER_CLICKS = {}
        ROUND_ENDS_AT = None
        WINNER = None
        CHANGED = True
        await sio.emit("round", tug_round(), namespace=NAMESPACE)


async def rebalance(sid):
    """The admin evens out the tug of war teams."""
    if "admins" in sio.rooms(sid, namespace=NAMESPACE):
        await rebalance_players(PLAYERS_RED + PLAYERS_GREEN, "/", [0, 1])


async def click(sid, count=1):
    global CLICKS_RED
    global CLICKS_GREEN
    global CHANGED

    if not isinstance(count, int) or isinstance(count, bool):
        return

    if count < 1 or count > 20:
        return

    await end_round_if_time_is_up()
    if tug_phase() != "running":
        return  # not started yet, or the buzzer went
    CHANGED = True

    if sid in PLAYERS_RED:
        CLICKS_RED += count

    if sid in PLAYERS_GREEN:
        CLICKS_GREEN += count

    player = player_id(sid)
    if not player in PLAYER_CLICKS:
        PLAYER_CLICKS[player] = 0

    PLAYER_CLICKS[player] += count

    await end_round_if_rope_is_pulled()


# Settings: the admin page changes these between rounds.


# name: (label on the admin page, lowest, highest, whole number?)
SETTING_LIMITS = {
    "round_seconds": ("Round time", 10, 600, True),
    "tug_margin": ("Required click lead to win", 10, 5000, True),
    "top_enabled": ("Display single winners", 0, 1, True),
    "top_places": ("Number of winners", 1, 10, True),
}


def settings():
    """The settings the admin page can change, by the names it uses for them."""
    return {
        "round_seconds": ROUND_SECONDS,
        "tug_margin": TUG_MARGIN,
        "top_enabled": TOP_ENABLED,
        "top_places": TOP_PLACES,
    }


async def update_settings(sid, data):
    """The admin pressed "Save settings". data is a dict like {"round_seconds": 60, "tug_margin": 150}.

    Whatever this returns goes back to the admin page:
    {"ok": True} shows "Saved ✓", and {"error": "some reason"} shows the reason in red.
    """
    global ROUND_SECONDS, TUG_MARGIN, TOP_ENABLED, TOP_PLACES, CHANGED
    if "admins" not in sio.rooms(sid, namespace=NAMESPACE):
        return {"error": "Only the admin can change settings."}
    if tug_phase() == "running":
        return {"error": "Wait for the round to finish first."}

    values, error = read_settings(data, SETTING_LIMITS)
    if values is None:
        return {"error": error}
    ROUND_SECONDS = values["round_seconds"]
    TUG_MARGIN = values["tug_margin"]
    TOP_ENABLED = values["top_enabled"]
    TOP_PLACES = values["top_places"]
    CHANGED = (
        True  # send_to_hosts passes the new numbers to the hosts and the admin page
    )
    return {"ok": True, "settings": settings()}


sio.on("connect", handler=connect, namespace=NAMESPACE)
sio.on("disconnect", handler=disconnect, namespace=NAMESPACE)
sio.on("start", handler=start, namespace=NAMESPACE)
sio.on("reset", handler=reset, namespace=NAMESPACE)
sio.on("rebalance", handler=rebalance, namespace=NAMESPACE)
sio.on("settings", handler=update_settings, namespace=NAMESPACE)

sio.on("click", handler=click, namespace=NAMESPACE)

# -------------------------------------------------------------------------------------------------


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
        "settings": settings(),
    }


def player_id(sid):
    """The id a player's clicks are kept under: the one their phone sent, or their sid if none."""
    return PLAYER_IDS.get(sid, sid)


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
        await choose_winners()
        await sio.emit("round", tug_round(), namespace=NAMESPACE)


async def end_round_if_rope_is_pulled():
    global WINNER, CHANGED
    if WINNER is None and abs(CLICKS_RED - CLICKS_GREEN) >= TUG_MARGIN:
        WINNER = "red" if CLICKS_RED > CLICKS_GREEN else "green"
        CHANGED = True
        await choose_winners()
        await sio.emit("round", tug_round(), namespace=NAMESPACE)


async def choose_winners():
    if TOP_ENABLED == 0:
        return

    scores = {}

    if WINNER == "red":
        scores = {sid: PLAYER_CLICKS.get(player_id(sid), 0) for sid in PLAYERS_RED}

    if WINNER == "green":
        scores = {sid: PLAYER_CLICKS.get(player_id(sid), 0) for sid in PLAYERS_GREEN}

    if WINNER == "tie":
        scores = {sid: PLAYER_CLICKS.get(player_id(sid), 0) for sid in PLAYERS_RED + PLAYERS_GREEN}

    # A phone that dropped and came back can have two sids for a while: the server only notices the
    # old one is gone when its heartbeat times out. Keep just the newest (the team lists are in the
    # order players joined), so each player takes one place and the message reaches the live one.
    newest = {player_id(sid): sid for sid in scores}
    scores = {sid: scores[sid] for sid in newest.values()}

    clicks = {
        k: v for k, v in sorted(scores.items(), key=lambda item: item[1], reverse=True)
    }
    winner_sids = list(clicks.keys())[:TOP_PLACES]

    # Each top puller hears only their own place; the phone shows the gold card.
    for place, sid in enumerate(winner_sids, start=1):
        await sio.emit(
            "top", {"place": place, "places": TOP_PLACES}, to=sid, namespace=NAMESPACE
        )


async def send_to_hosts():
    """Send the numbers to host screens at most 20 times a second, and only when they changed."""
    global CHANGED
    while True:
        await asyncio.sleep(0.05)
        await end_round_if_time_is_up()
        if CHANGED:
            CHANGED = False
            await sio.emit("tug", state(), room="hosts", namespace=NAMESPACE)
