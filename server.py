import os

import socketio
from aiohttp import web

PORT = int(os.environ.get("PORT", 8080))

CLICKS_RED = 0
CLICKS_GREEN = 0
PLAYERS_RED = []
PLAYERS_GREEN = []
PLAYER_CLICKS = {}

# Any origin may connect by default. Set CORS_ALLOWED_ORIGINS to a comma-separated list to lock it down.
_origins = os.environ.get("CORS_ALLOWED_ORIGINS")
CORS_ALLOWED_ORIGINS = _origins.split(",") if _origins and _origins != "*" else "*"

sio = socketio.AsyncServer(
    async_mode="aiohttp", cors_allowed_origins=CORS_ALLOWED_ORIGINS
)
app = web.Application()
sio.attach(app)


async def index(request):
    """Serve the client-side application."""
    with open("index.html") as f:
        return web.Response(text=f.read(), content_type="text/html")


@sio.event
async def connect(sid, environ, var):
    print("connect ", sid, var)

    team = 0
    if len(PLAYERS_RED) > len(PLAYERS_GREEN):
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

    if sid in PLAYERS_RED:
        CLICKS_RED += 1

    if sid in PLAYERS_GREEN:
        CLICKS_GREEN += 1

    if not sid in PLAYER_CLICKS:
        PLAYER_CLICKS[sid] = 0

    PLAYER_CLICKS[sid] += 1


@sio.event
def disconnect(sid):
    print("disconnect ", sid)


app.router.add_static("/static", "static")
app.router.add_get("/", index)

if __name__ == "__main__":
    web.run_app(app, port=PORT)

"""
- People join, assign sids to different teams
- Track clicks, click route
- Host screen, show clicks of both teams on each half
- Admin screen
"""
