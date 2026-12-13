from pathlib import Path

import anyio
from aiohttp import web

from app.admin.main import admin_page
from app.app import app, sio
from app.games.cookie.main import client as cookie_client
from app.games.cookie.main import host as cookie_host
from app.games.cookie.main import serve_host as cookie_serve_host
from app.games.rope.main import client as rope_client
from app.games.rope.main import host as rope_host
from app.games.rope.main import serve_host as rope_serve_host
from app.games.sort.main import client as sort_client
from app.games.sort.main import host as sort_host
from app.games.sort.main import serve_host as sort_serve_host

STATIC_DIR = Path(__file__).resolve().parent / "static"


async def index(request):
    async with await anyio.open_file("index.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


@sio.event
async def chat_message(sid, data):
    print("message ", data)


app.router.add_static("/app/static", STATIC_DIR)

app.router.add_get("/admin", admin_page)

app.router.add_get("/rope", rope_client)
app.router.add_get("/rope/host", rope_host)
app.on_startup.append(rope_serve_host)

app.router.add_get("/sort", sort_client)
app.router.add_get("/sort/host", sort_host)
app.on_startup.append(sort_serve_host)

app.router.add_get("/cookie", cookie_client)
app.router.add_get("/cookie/host", cookie_host)
app.on_startup.append(cookie_serve_host)
