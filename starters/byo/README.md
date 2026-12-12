# Our project

## Our pitch

_Paste your team's one-page pitch here (copy it from the pitch you picked), then commit and push.
That earns **Glad Tidings**._

---

## Bring your own stack

You picked "bring your own": use any language or framework you know. Right now this repo serves
the plain page in `public/index.html`, so you can deploy before writing any code.

**The one rule:** the `Dockerfile` at the top of the repo builds one app that serves web pages on
the port in the `PORT` setting (8080), and the home page `/` answers. The comments in the
`Dockerfile` have examples for Go, .NET, Ruby and Java.

1. Deploy the sample first: push, then `./launchpad deploy` (or **Actions → Deploy → Run
   workflow**). You'll get a live link in about 4–5 minutes.
2. Replace `public/` and the `Dockerfile` with your own app. Run it on your laptop however your
   stack normally does, on port 8080.
3. Put your test command in `.launchpad/test.sh`. Every deploy runs it first, and stops if it
   fails.
4. Need a database? Your deployed app gets one automatically, as a Postgres connection string in
   `DATABASE_URL`. Don't run your own database container.

**Use made-up data only:** your app's link is public. **Need Planning Center data?** Use the
Practice Planning Center (see `AGENTS.md`), never the church's real data.

New to coding? The Node or Python starter gives you a working app to change. Ask a host to help
you switch, and you lose nothing.

## Stuck?

- Every `./launchpad` error says what went wrong (✗) and what to try next (→).
- `./launchpad status` shows recent deploys. `./launchpad logs` shows what your live app printed.
- Wave a host over anytime.
