import random

import anyio
from aiohttp import web

from app.app import sio


async def admin_page(request):
    async with await anyio.open_file("app/admin/admin.html") as f:
        return web.Response(text=await f.read(), content_type="text/html")


async def rebalance_players(sids, namespace, teams):
    """Shuffle the players and deal them out across `teams` in turn, so the teams come out even
    and nobody keeps their old team just because of the order they reconnect in.
    Each player is told their new team, then dropped; their page reconnects straight onto it."""
    sids = list(sids)
    random.shuffle(sids)
    for i, sid in enumerate(sids):
        await sio.emit(
            "rebalance", {"team": teams[i % len(teams)]}, to=sid, namespace=namespace
        )
    for sid in sids:
        await sio.disconnect(sid, namespace=namespace)
