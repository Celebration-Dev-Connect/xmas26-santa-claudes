# Instructions for AI coding agents (and humans)

This is a hackathon team repo on the **Launchpad**. Read this before changing anything.

- The app must be **one container**, built from the `Dockerfile` at the repo root, serving HTTP on
  the port in `$PORT` (8080). `/` must return 200; it's the health check.
- Use the `./launchpad` command for everything: `init`, `dev`, `test`, `deploy`, `status`, `logs`.
- Deploy only with `./launchpad deploy` (or the **Run workflow** button). **Never add a `push`
  trigger** to `.github/workflows/deploy.yml`.
- Don't remove or rename `launchpad`, `.launchpad/`, `AGENTS.md`, or the Deploy workflow.
- `./launchpad logs` gives you the team scoreboard page. Open it and sign in with a GitHub account
  that has accepted its DevConnect organization invitation. Keep secrets and personal data out of logs.

## Planning Center (PCO) data

Never ask for, paste, or use real Planning Center credentials or the church's real PCO data.
If your idea needs PCO data, use the Practice Planning Center
(<https://github.com/Celebration-Dev-Connect/pco-practice-api>): it answers like PCO's real API
with an invented church.

1. Bring it in: `npx -y github:Celebration-Dev-Connect/pco-practice-api init`
   (no Node? `docker run --rm -v "$PWD:/work" -w /work ghcr.io/celebration-dev-connect/pco-practice-api init`)
2. Read `PCO.md` (added by init) for what's there and how to ask for it.
3. Run it locally next to your app: `npx -y github:Celebration-Dev-Connect/pco-practice-api`
4. Change or add invented data in `pco-data/`, then check it:
   `npx -y github:Celebration-Dev-Connect/pco-practice-api check`

Your deployed app runs it too (init set up the Dockerfile).

