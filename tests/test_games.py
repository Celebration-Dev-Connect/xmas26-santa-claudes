"""The server really ships games: each one has a player page and a host page, both served.

Run from the repo root:  python -m unittest discover tests
"""

import asyncio
import os
import unittest
from pathlib import Path

from aiohttp.test_utils import TestClient, TestServer

ROOT = Path(__file__).resolve().parent.parent

# Every game we ship: where players go, where the big screen goes, and the
# Socket.IO namespace its pages connect to ("" is the default namespace).
GAMES = {
    "tug of war": {"player": "/rope", "host": "/rope/host", "namespace": ""},
    "gift sorting": {"player": "/sort", "host": "/sort/host", "namespace": "/sort"},
    "cookie factory": {"player": "/cookies", "host": "/cookies/host", "namespace": "/cookies"},
}


class GamesTest(unittest.TestCase):
    # server.app is created once at import and binds to the first event loop that runs it,
    # so the whole class shares one loop and one running server.
    @classmethod
    def setUpClass(cls):
        cls._cwd = os.getcwd()
        os.chdir(ROOT)  # server.py opens its pages relative to the working directory
        import server

        cls.server = server
        cls.loop = asyncio.new_event_loop()
        cls.client = TestClient(TestServer(server.app), loop=cls.loop)
        cls.loop.run_until_complete(cls.client.start_server())

    @classmethod
    def tearDownClass(cls):
        cls.loop.run_until_complete(cls.client.close())
        # Stop the server's forever-running host update loops so they don't warn on exit.
        pending = asyncio.all_tasks(cls.loop)
        for task in pending:
            task.cancel()
        cls.loop.run_until_complete(asyncio.gather(*pending, return_exceptions=True))
        cls.loop.close()
        os.chdir(cls._cwd)

    def get(self, path):
        async def fetch():
            resp = await self.client.get(path)
            return resp.status, resp.content_type, await resp.text()

        return self.loop.run_until_complete(fetch())

    def test_there_are_games(self):
        self.assertGreaterEqual(len(GAMES), 3, "the repo should ship at least three games")

    def test_every_game_serves_a_player_and_a_host_page(self):
        for name, game in GAMES.items():
            for screen in ("player", "host"):
                with self.subTest(game=name, screen=screen):
                    status, content_type, body = self.get(game[screen])
                    self.assertEqual(status, 200)
                    self.assertEqual(content_type, "text/html")
                    # A real game page talks to the server over Socket.IO.
                    self.assertIn("socket.io-client", body)
                    self.assertIn(f"${{SERVER}}{game['namespace']}" if game["namespace"] else "io(", body)

    def test_host_pages_sign_in_as_host(self):
        for name, game in GAMES.items():
            with self.subTest(game=name):
                _, _, body = self.get(game["host"])
                self.assertIn('role: "host"', body)

    def test_server_handles_each_games_events(self):
        handlers = self.server.sio.handlers
        self.assertIn("click", handlers["/"], "tug of war needs a click handler")
        self.assertIn("deliver", handlers["/sort"], "gift sorting needs a deliver handler")
        self.assertIn("done", handlers["/cookies"], "the cookie factory needs a done handler")
        for namespace in ("/", "/sort", "/cookies"):
            with self.subTest(namespace=namespace):
                for event in ("connect", "disconnect", "start", "reset", "rebalance"):
                    self.assertIn(event, handlers[namespace])

    def test_host_pages_show_the_join_screen(self):
        status, content_type, body = self.get("/static/lobby.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", content_type)
        self.assertIn("export function createLobby", body)
        for name, game in GAMES.items():
            with self.subTest(game=name):
                _, _, page = self.get(game["host"])
                self.assertIn('from "/static/lobby.js"', page)

    def test_admin_screen_can_start_every_game(self):
        status, content_type, body = self.get("/admin")
        self.assertEqual(status, 200)
        self.assertEqual(content_type, "text/html")
        self.assertIn('role: "admin"', body)
        self.assertIn('socket.emit("start")', body)
        self.assertIn('socket.emit("rebalance")', body)
        for name, game in GAMES.items():
            with self.subTest(game=name):
                self.assertIn(f'host: "{game["host"]}"', body)

    def test_unknown_page_is_not_a_game(self):
        status, _, body = self.get("/not-a-game")
        self.assertEqual(status, 404)
        self.assertIn("fell off Santa's sleigh", body)


if __name__ == "__main__":
    unittest.main()
