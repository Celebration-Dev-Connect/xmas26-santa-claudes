"""The whole app: one FastAPI server that serves both pages and JSON from one container."""

from pathlib import Path

from fastapi import FastAPI, Form, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy import Engine

from app.db import open_db
from app.entries import MAX_MESSAGE, MAX_NAME, add_entry, list_entries
from app.theme import THEME

templates = Jinja2Templates(directory=Path(__file__).parent / "templates")


def create_app(engine: Engine | None = None) -> FastAPI:
    engine = engine if engine is not None else open_db()
    app = FastAPI(title=THEME["event_name"])

    @app.get("/", response_class=HTMLResponse)
    def home(request: Request):
        context = {
            "theme": THEME,
            "entries": list_entries(engine),
            "max_name": MAX_NAME,
            "max_message": MAX_MESSAGE,
        }
        return templates.TemplateResponse(request, "index.html", context)

    # Form posts come here, then go back to the page.
    @app.post("/entries")
    def post_entry(name: str = Form(""), message: str = Form("")):
        try:
            add_entry(engine, name, message)
        except ValueError as error:
            return PlainTextResponse(str(error), status_code=400)
        return RedirectResponse("/", status_code=303)

    # The same data as JSON, to build on.
    @app.get("/api/entries")
    def api_entries():
        return [
            {"id": e.id, "name": e.name, "message": e.message, "createdAt": e.created_at.isoformat()}
            for e in list_entries(engine)
        ]

    @app.get("/api/hello")
    def hello():
        return {"message": THEME["greeting"]}

    return app


app = create_app()
