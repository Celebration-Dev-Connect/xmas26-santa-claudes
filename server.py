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

# A round starts on the first click after a reset and lasts ROUND_SECONDS.
ROUND_SECONDS = int(os.environ.get("ROUND_SECONDS", 60))
ROUND_ENDS_AT = None  # time.monotonic() when the clock runs out; None until the first click
WINNER = None  # "red" | "green" | "tie" once the clock runs out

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
        # Seconds left, or None if the round hasn't started. Hosts run their own countdown from this.
        "remaining": None if ROUND_ENDS_AT is None else max(0.0, ROUND_ENDS_AT - time.monotonic()),
        "winner": WINNER,
    }


def end_round_if_time_is_up():
    global WINNER, CHANGED
    if WINNER is None and ROUND_ENDS_AT is not None and time.monotonic() >= ROUND_ENDS_AT:
        if CLICKS_RED > CLICKS_GREEN:
            WINNER = "red"
        elif CLICKS_GREEN > CLICKS_RED:
            WINNER = "green"
        else:
            WINNER = "tie"
        CHANGED = True


@sio.event
async def connect(sid, environ, var):
    global CHANGED
    print("connect ", sid, var)
    auth = var if isinstance(var, dict) else {}

    # The host screen watches; it isn't on a team.
    if auth.get("role") == "host":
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


@sio.event
async def chat_message(sid, data):
    print("message ", data)


@sio.event
async def click(sid):
    global CLICKS_RED
    global CLICKS_GREEN
    global CHANGED
    global ROUND_ENDS_AT

    end_round_if_time_is_up()
    if WINNER is not None:
        return  # the buzzer went; wait for the host to start a new round
    if ROUND_ENDS_AT is None:
        ROUND_ENDS_AT = time.monotonic() + ROUND_SECONDS
    CHANGED = True

    if sid in PLAYERS_RED:
        CLICKS_RED += 1

    if sid in PLAYERS_GREEN:
        CLICKS_GREEN += 1

    if not sid in PLAYER_CLICKS:
        PLAYER_CLICKS[sid] = 0

    PLAYER_CLICKS[sid] += 1


@sio.event
async def reset(sid):
    """A host starts a new round."""
    global CLICKS_RED, CLICKS_GREEN, CHANGED, ROUND_ENDS_AT, WINNER
    if "hosts" in sio.rooms(sid):
        CLICKS_RED = CLICKS_GREEN = 0
        ROUND_ENDS_AT = None
        WINNER = None
        CHANGED = True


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
        end_round_if_time_is_up()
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
SORT_WRONG_LOCK_SECONDS = 1.0  # a wrong house freezes that player briefly, so tapping every house doesn't pay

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
    return None if SORT_ROUND_ENDS_AT is None else max(0.0, SORT_ROUND_ENDS_AT - time.monotonic())


def sort_round():
    """What players need to know about the round."""
    if SORT_WINNER is not None:
        phase = "over"
    elif SORT_ROUND_ENDS_AT is None:
        phase = "waiting"
    else:
        phase = "running"
    return {"phase": phase, "winner": SORT_WINNER, "remaining": sort_remaining(), "seconds": SORT_ROUND_SECONDS}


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
    if SORT_WINNER is None and SORT_ROUND_ENDS_AT is not None and time.monotonic() >= SORT_ROUND_ENDS_AT:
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

    if auth.get("role") == "host":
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
    global SORT_SCORE_RED, SORT_SCORE_GREEN, SORT_ROUND_ENDS_AT, SORT_CHANGED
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
        SORT_ROUND_ENDS_AT = now + SORT_ROUND_SECONDS
        await sio.emit("round", sort_round(), namespace=SORT_NS)

    if house != SORT_GIFTS.get(sid):
        SORT_LOCKED_UNTIL[sid] = now + SORT_WRONG_LOCK_SECONDS
        await sio.emit("wrong", {"locked": SORT_WRONG_LOCK_SECONDS}, to=sid, namespace=SORT_NS)
        return

    if team == "red":
        SORT_SCORE_RED += 1
    else:
        SORT_SCORE_GREEN += 1
    SORT_HOUSE_TOTALS[house] += 1
    SORT_DELIVERIES.append({"team": team, "house": house})
    SORT_CHANGED = True
    await sio.emit("right", {"gift": sort_new_gift(sid)}, to=sid, namespace=SORT_NS)


@sio.on("reset", namespace=SORT_NS)
async def sort_reset(sid):
    """A sort host starts a new round."""
    global SORT_SCORE_RED, SORT_SCORE_GREEN, SORT_HOUSE_TOTALS, SORT_ROUND_ENDS_AT, SORT_WINNER, SORT_CHANGED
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


async def sort_page(request):
    """Serve the player's gift-sorting screen."""
    with open("sort.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


async def sort_host_page(request):
    """Serve the big-screen street of houses."""
    with open("sort-host.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


app.router.add_static("/static", "static")
app.router.add_get("/", index)
app.router.add_get("/host", host)
app.on_startup.append(start_sending)
app.router.add_get("/sort", sort_page)
app.router.add_get("/sort/host", sort_host_page)
app.on_startup.append(sort_start_sending)

if __name__ == "__main__":
    web.run_app(app, port=PORT)

"""
- People join, assign sids to different teams
- Track clicks, click route
- Host screen, show clicks of both teams on each half
- Admin screen
"""
