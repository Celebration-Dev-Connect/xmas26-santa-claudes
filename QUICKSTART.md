# Launchpad Quickstart

From an empty laptop to your app live on the internet. New to coding? You're in the right
place: follow the steps in order, copy the commands exactly, and wave a host over any time.
Every step works without an AI tool.

## Before the day (about 20 minutes)

1. **A GitHub account**: sign up free at <https://github.com>. Send your username to the hosts
   (Discord, or at check-in) so they can invite you.
2. **Git**: <https://git-scm.com/downloads>.
   **On Windows**, this also installs **Git Bash**. Use Git Bash for every command in this guide.
3. **The GitHub CLI** (`gh`): <https://cli.github.com>. Then open a terminal and run
   `gh auth login` (pick GitHub.com → HTTPS → "Login with a web browser"). This lets you push
   your code and deploy from the terminal.
4. **A code editor**: [VS Code](https://code.visualstudio.com) if you don't have a favourite.
5. **One language**: [Node.js 24](https://nodejs.org) _or_ [Python 3.12+](https://python.org).
   Not sure? Pick Node.
6. **Tell git your name** (it labels your saved changes):

   ```sh
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```

**Check it worked.** Each of these should print a version number:
`git --version`, `gh --version`, and `node --version` (or `python3 --version`).

> **What's a terminal?** A window where you type commands. On a Mac: the **Terminal** app.
> On Windows: **Git Bash**. In VS Code: **Terminal → New Terminal**.

## On the day

### 1. Join the organization and get your team's repo

- Accept your DevConnect invitation: check your email, or open
  <https://github.com/orgs/Celebration-Dev-Connect/invitation>.
- The hosts create your team's **repo** (a project folder on GitHub), named `xmas26-<team>`.
  Copy it to your laptop:

  ```sh
  gh repo clone Celebration-Dev-Connect/xmas26-<team>
  cd xmas26-<team>
  ```

### 2. Pick a starter (one person per team)

**One teammate** runs this and picks `node`, `python`, or `byo` (bring your own):

```sh
./launchpad init
git push
```

Everyone else then runs `git pull` to get it. Your repo's `README.md` is now a guide to your
starter app. Read it next.

### 3. See it on your laptop

```sh
./launchpad dev
```

Open <http://localhost:8080> in your browser. Press **Ctrl+C** in the terminal to stop it.

### 4. Make your first change

Follow **"Your first change"** in your `README.md`: change the greeting, save, refresh.

### 5. Save and share your work

```sh
git add -A
git commit -m "feat: what you changed"
git push
```

Teammates get it with `git pull`. Pull often, so you don't drift apart. If git says there's a
**conflict** (two people changed the same lines), wave a host over: it's quick to fix together.

### 6. Put it online

```sh
./launchpad deploy
```

About 4–5 minutes later it prints your app's link 🌐. Open it on your phone and show a host!

**By hand instead:** on your repo's GitHub page, open **Actions → Deploy → Run workflow → Run
workflow**. When the run turns green, click it: the link is in the summary.

Deploys run your tests first. If a test fails, nothing changes online and your last version keeps
running.

### 7. When something goes wrong

- Every `./launchpad` error has a ✗ line (what went wrong) and a → line (what to try next).
- `./launchpad status`: your recent deploys, and whether your app answers.
- `./launchpad logs`: a link to what your live app printed. Sign in with GitHub to see it.
- Wave a host over. Asking early is how this day is supposed to work.

| You see | Try |
|---|---|
| `permission denied: ./launchpad` | `sh ./launchpad …` instead |
| `command not found: gh` | Do "Before the day" step 3, or use the Run workflow button |
| `Node.js isn't installed` / `Python isn't installed` | Install it (step 5 above), then open a new terminal |
| `git push` is rejected | `git pull`, then `git push` again |
| Your app isn't live after a deploy | `./launchpad status`, then `./launchpad logs` |

## Two rules

- **Made-up data only.** Your app's link is public. Never put real church member information in
  your app or its logs, and never use the church's real Planning Center account.
- **No secrets in your code.** Never commit passwords or API keys.

## Words you'll hear

| Word | Means |
|---|---|
| repo | Your team's project folder, kept on GitHub |
| commit | A saved snapshot of your changes, with a short message |
| push / pull | Send your commits to GitHub / get your teammates' commits |
| deploy | Put your app online at a public link |
| starter | The small working app you begin from |
| localhost:8080 | Your app, running only on your own laptop |
| Dockerfile | The recipe the Launchpad uses to package your app; you rarely touch it |
