import os

from aiohttp import web

import app.core
from app.app import app

PORT = int(os.environ.get("PORT", "8080"))

if __name__ == "__main__":
    web.run_app(app, port=PORT)
