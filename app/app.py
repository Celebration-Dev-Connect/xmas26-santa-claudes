import os

import anyio
import socketio
from aiohttp import web

ADMIN_KEY = os.environ.get(
    "ADMIN_KEY"
)  # Set ADMIN_KEY to require /admin?key=... before anyone can start games. Unset, the admin screen is open.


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
    try:
        return await handler(request)
    except web.HTTPNotFound:
        async with await anyio.open_file("app/server/404.html") as f:
            return web.Response(
                text=await f.read(), content_type="text/html", status=404
            )


app = web.Application(middlewares=[not_found])
sio.attach(app)
