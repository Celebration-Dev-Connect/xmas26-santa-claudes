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


def read_settings(data, limits):
    """Check the settings the admin page sent before a game uses any of them.

    limits maps each setting's name to (label, lowest, highest, whole_number).
    Returns (values, None) when every setting is there and in range,
    or (None, a message for the admin page) for the first one that isn't.
    """
    if not isinstance(data, dict):
        return None, "The settings didn't arrive as name: value pairs."
    values = {}
    for name, (label, lowest, highest, whole) in limits.items():
        value = data.get(name)
        # True and False count as ints in Python, so rule them out by name.
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None, f"{label} needs a number."
        if not lowest <= value <= highest:
            return None, f"{label} must be between {lowest} and {highest}."
        if whole and value != int(value):
            return None, f"{label} must be a whole number."
        values[name] = int(value) if whole else float(value)
    return values, None
