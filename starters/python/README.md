# Our project

## Our pitch

_Paste your team's one-page pitch here (copy it from the pitch you picked), then commit and push.
That earns **Glad Tidings**._

---

## Your app in one minute

This is a small working website: a page with a guestbook that saves messages to a database.
You'll change it into your project, one small step at a time. It's written in Python using
**FastAPI** (a popular tool for building web servers) and an HTML page template.

| File | What it does | Change it when you want to… |
|---|---|---|
| `app/theme.py` | Every word on the starter page | Change the title, greeting, or text |
| `app/templates/index.html` | The page itself (HTML, with `{{ … }}` to fill in data) | Change the page layout |
| `app/main.py` | The addresses your app answers (`/`, `/entries`, `/api/…`) | Add a new page |
| `app/entries.py` | Saving and reading guestbook messages | Change what gets saved or how it's listed |
| `app/db.py` | The database tables | Save a new kind of thing |
| `tests/` | Small checks that run before every deploy | Make sure something keeps working |
| `Dockerfile` | How the Launchpad packages your app to put it online | Usually never |

**Words you'll see:** a *route* is an address your app answers, like `/` (the home page) or
`/api/entries`. A *database table* is like a spreadsheet tab: columns, and one row per thing saved.

## Your first change (about 5 minutes)

1. Run `./launchpad dev` and open <http://localhost:8080>. You'll see the starter page.
   (The first run takes a minute to install Python packages.)
2. Open `app/theme.py`, change `"greeting"` to anything you like, and save the file.
3. Refresh the browser. Your words are there (the app restarts on its own when you save).
4. Save it to GitHub, so your team and the Launchpad can see it:

   ```sh
   git add -A
   git commit -m "feat: our own greeting"
   git push
   ```

5. Put it online: `./launchpad deploy` (or **Actions → Deploy → Run workflow** on GitHub). About
   4–5 minutes later you get a link. Open it on your phone and show a host! 🎉

## Next steps, in small bites

- **Add a field to the form** (e.g. "favourite carol"): add an `<input name="carol">` in
  `app/templates/index.html`, a `carol` column on `Entry` in `app/db.py`, a `carol: str = Form("")`
  in `post_entry` in `app/main.py`, and pass it through in `app/entries.py`. A table that already
  exists doesn't get new columns by itself: on your laptop delete the `.data` folder, and if
  you've already deployed, ask a host to reset your team's database (made-up data only, so
  nothing is lost).
- **Add a new page**: copy `home` in `app/main.py`, change `"/"` to `"/about"`, and give it its
  own HTML file in `app/templates/`.
- **Save a new kind of thing** (e.g. teams, tags, notes): add a class like `Entry` in `app/db.py`
  (it's created on startup), then copy `app/entries.py` as a pattern.
- **Use the data from JavaScript in the browser**: `/api/entries` gives the saved messages as JSON.
- **Need Planning Center data?** Never use the church's real data. Use the Practice Planning
  Center: see the Planning Center section in `AGENTS.md`.

Your database is a file in `.data/` on your laptop. When deployed, your team gets its own real
database automatically. **Use made-up data only:** your app's link is public.

## Tests

`./launchpad test` runs the checks in `tests/`. Every deploy runs them first, and if one fails,
nothing goes online and your last version keeps running. Read the failure: it says which check
failed. If you changed something on purpose, update that check to match.

## Stuck?

- Every `./launchpad` error says what went wrong (✗) and what to try next (→).
- `./launchpad status` shows your recent deploys. `./launchpad logs` shows what your live app
  printed.
- Wave a host over. Asking early is how this day is supposed to work. 🙂
- Using an AI coding tool? It reads `AGENTS.md`. Optional: everything here works by hand too.
