// The whole app: one Express server that serves both pages and JSON from one container.

import express from "express";
import type { Db } from "./db.ts";
import { addEntry, listEntries, MAX_MESSAGE, MAX_NAME } from "./entries.ts";
import { theme } from "./theme.ts";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function createApp(db: Db) {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());

  app.get("/", async (_req, res) => {
    const list = await listEntries(db);
    res.type("html").send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(theme.eventName)}</title>
    <style>
      body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 3rem auto; padding: 0 1rem;
             background: #0b1d33; color: #f5f1e6; line-height: 1.5; }
      h1 { color: #f6c945; }
      li { margin: 0.25rem 0; }
      form { display: grid; gap: 0.5rem; margin: 1.5rem 0; }
      input, textarea, button { font: inherit; padding: 0.5rem; border-radius: 0.4rem; border: 0; }
      button { background: #f6c945; color: #0b1d33; font-weight: 600; cursor: pointer; }
      .entry { border-top: 1px solid #2a4566; padding: 0.5rem 0; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(theme.greeting)}</h1>
    <p>${escapeHtml(theme.tagline)}</p>
    <ol>${theme.nextSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>

    <h2>Guestbook</h2>
    <form method="post" action="/entries">
      <input name="name" placeholder="Your first name" maxlength="${MAX_NAME}" />
      <textarea name="message" placeholder="Say hello (made-up words only, this is public)" maxlength="${MAX_MESSAGE}" required></textarea>
      <button type="submit">Sign the guestbook</button>
    </form>
    ${list
      .map((e) => `<div class="entry"><strong>${escapeHtml(e.name)}</strong>: ${escapeHtml(e.message)}</div>`)
      .join("")}
  </body>
</html>`);
  });

  // Form posts come here, then go back to the page.
  app.post("/entries", async (req, res) => {
    try {
      await addEntry(db, String(req.body.name ?? ""), String(req.body.message ?? ""));
      res.redirect(303, "/");
    } catch (error) {
      res.status(400).send(escapeHtml(error instanceof Error ? error.message : "Couldn't save that."));
    }
  });

  // The same data as JSON, to build on.
  app.get("/api/entries", async (_req, res) => {
    res.json(await listEntries(db));
  });

  app.get("/api/hello", (_req, res) => {
    res.json({ message: theme.greeting });
  });

  return app;
}
