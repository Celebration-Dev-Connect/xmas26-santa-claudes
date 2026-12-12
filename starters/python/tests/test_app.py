from fastapi.testclient import TestClient

from app.db import open_db
from app.main import create_app
from app.theme import THEME


def client(tmp_path):
    return TestClient(create_app(open_db(f"sqlite:///{tmp_path}/test.db")))


def test_home_page_is_the_health_check(tmp_path):
    res = client(tmp_path).get("/")
    # Only checks that the page works, so you can change every word on it.
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/html")


def test_hello_json(tmp_path):
    res = client(tmp_path).get("/api/hello")
    assert res.status_code == 200
    assert res.json() == {"message": THEME["greeting"]}


def test_guestbook_saves_and_shows_entries(tmp_path):
    c = client(tmp_path)
    post = c.post("/entries", data={"name": "Ana", "message": "Merry Christmas"}, follow_redirects=False)
    assert post.status_code == 303
    assert "Merry Christmas" in c.get("/").text
    assert c.get("/api/entries").json()[0]["name"] == "Ana"
