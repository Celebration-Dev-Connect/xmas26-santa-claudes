import { io } from "socket.io-client";
import { createLobby } from "/app/static/lobby.js";

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Same server as the player page; override with ?server=http://localhost:8080 for local dev.
const SERVER =
  new URLSearchParams(location.search).get("server") ?? "http://localhost:8080";
// The QR sends phones to the player page; pass the ?server override along for local testing.
const lobby = createLobby({
  title: "Tug of War",
  joinUrl:
    `${SERVER}/rope` +
    (new URLSearchParams(location.search).has("server")
      ? `?server=${encodeURIComponent(SERVER)}`
      : ""),
});
lobby.show(true);
const socket = io(`${SERVER}/rope`, {
  auth: { role: "host" },
  reconnectionDelayMax: 10000,
  extraHeaders: { "ngrok-skip-browser-warning": "true" },
});

// ---- State the server sends: two ints and some extras ----
// The server runs the 60s clock and picks the winner. margin is how many clicks ahead pulls
// the rope all the way to one side, which ends the round early; the server sets it (TUG_MARGIN).
let margin = 150;
let red = 0,
  green = 0,
  winner = null;
let roundSeconds = 60;
let endsAt = null; // performance.now() when the clock hits 0; null before the first pull
let lastSecond = null; // for the countdown shouts
let shown = 0; // smoothed rope position, -1..1
let lastLeader = null;
let lastDanger = null;
const history = []; // [time, red, green] over the last second, for pulls/s

socket.on("connect", () => {
  $("status").textContent = "";
  $("status").classList.remove("off");
});
socket.on("disconnect", () => {
  $("status").textContent = "lost the North Pole, reconnecting…";
  $("status").classList.add("off");
});

socket.on("tug", (s) => {
  const redUp = s.red > red,
    greenUp = s.green > green;
  red = s.red;
  green = s.green;
  margin = s.margin;

  $("redScore").textContent = red;
  $("greenScore").textContent = green;
  if (redUp) bump($("redScore"));
  if (greenUp) bump($("greenScore"));
  $("redPlayers").textContent = s.players.red;
  $("greenPlayers").textContent = s.players.green;
  setCrew($("redCrew"), "🎅", s.players.red);
  setCrew($("greenCrew"), "🧝", s.players.green);

  const now = performance.now();
  history.push([now, red, green]);
  while (history.length && now - history[0][0] > 1000) history.shift();

  commentary();

  roundSeconds = s.seconds;
  endsAt = s.remaining === null ? null : performance.now() + s.remaining * 1000;
  lobby.update(s.players);
  lobby.show(s.phase === "waiting");

  if (s.winner && !winner) celebrate(s.winner);
  if (!s.winner && winner) newRound();
  winner = s.winner;
});

// ---- Who's winning, said loudly ----
const target = () => Math.max(-1, Math.min(1, (green - red) / margin));

function commentary() {
  const diff = green - red;
  $("gap").innerHTML =
    diff === 0
      ? `<span class="big">⚖️</span>dead even`
      : `<span class="big">${diff < 0 ? "⬅️" : "➡️"} ${Math.abs(diff)}</span>${diff < 0 ? "Santa" : "Elves"} ahead`;

  const leader = diff < 0 ? "red" : diff > 0 ? "green" : lastLeader;
  if (leader && lastLeader && leader !== lastLeader && red + green > 10) {
    shout(leader === "red" ? "SANTA TAKES IT!" : "ELVES TAKE IT!", leader);
  }
  lastLeader = leader;

  const t = target();
  const danger = t <= -0.75 ? "red" : t >= 0.75 ? "green" : null;
  document.body.classList.toggle("danger-red", danger === "red");
  document.body.classList.toggle("danger-green", danger === "green");
  lastDanger = danger;

  const [rr, gr] = rates();
  $("redRate").textContent = rr;
  $("greenRate").textContent = gr;
  document.body.classList.toggle("hot", rr + gr > 15);
  speed($("redCrew"), rr);
  speed($("greenCrew"), gr);
}

function rates() {
  if (history.length < 2) return [0, 0];
  const [t0, r0, g0] = history[0];
  const [t1, r1, g1] = history[history.length - 1];
  const secs = Math.max((t1 - t0) / 1000, 0.25);
  return [Math.round((r1 - r0) / secs), Math.round((g1 - g0) / secs)];
}

// ---- Crews: one puller per player, up to 6 shown ----
function setCrew(el, emoji, count) {
  const want = Math.max(1, Math.min(6, count));
  if (el.children.length === want && el.dataset.idle === String(count === 0))
    return;
  el.dataset.idle = String(count === 0);
  el.innerHTML = "";
  for (let i = 0; i < want; i++) {
    const p = document.createElement("span");
    p.className = "puller" + (count === 0 ? " idle" : "");
    p.textContent = emoji;
    p.style.setProperty("--d", `${-i * 0.17}s`);
    el.appendChild(p);
  }
  if (count > 6) {
    const more = document.createElement("span");
    more.style.fontSize = ".45em";
    more.textContent = `+${count - 6}`;
    el.appendChild(more);
  }
}
function speed(el, rate) {
  el.style.setProperty("--speed", `${Math.max(0.12, 1.2 - rate * 0.08)}s`);
}

function bump(el) {
  el.classList.remove("bump");
  void el.offsetWidth;
  el.classList.add("bump");
}

function shout(text, team) {
  if (reduced) return;
  const el = document.createElement("div");
  el.className = "shout";
  el.textContent = text;
  el.style.setProperty(
    "--c",
    team === "red" ? "var(--red-dark)" : "var(--green-dark)",
  );
  el.addEventListener("animationend", () => el.remove());
  document.body.appendChild(el);
  document.body.classList.remove("shake");
  void document.body.offsetWidth;
  document.body.classList.add("shake");
}

function dust(dir) {
  if (reduced) return;
  const arena = $("arena").getBoundingClientRect();
  const el = document.createElement("span");
  el.className = "dust";
  el.textContent = Math.random() < 0.5 ? "❄️" : "💨";
  const x =
    arena.width / 2 +
    shown * arena.width * 0.4 +
    (dir < 0 ? -1 : 1) * arena.width * (0.2 + Math.random() * 0.15);
  el.style.left = `${x}px`;
  el.style.setProperty("--dx", `${-dir * (30 + Math.random() * 40)}px`);
  el.addEventListener("animationend", () => el.remove());
  $("arena").appendChild(el);
}

// ---- Animate the rope toward where the two ints say it should be ----
let lastDust = 0;
function frame(now) {
  const t = winner ? { red: -1, green: 1, tie: 0 }[winner] : target();
  drawClock(now);
  const prev = shown;
  shown += (t - shown) * 0.12;
  document.documentElement.style.setProperty("--pos", shown.toFixed(4));

  const velocity = shown - prev;
  $("rope").style.setProperty(
    "--wobble",
    `${Math.sin(now / 40) * Math.min(6, Math.abs(velocity) * 600)}px`,
  );
  if (Math.abs(velocity) > 0.002 && now - lastDust > 90) {
    dust(Math.sign(velocity));
    lastDust = now;
  }

  const fill = $("fill");
  const pct = Math.abs(shown) * 50;
  fill.style.width = `${pct}%`;
  fill.style.left = shown < 0 ? `${50 - pct}%` : "50%";
  fill.style.background =
    shown < 0
      ? "linear-gradient(90deg, #ff6b6b, var(--red))"
      : "linear-gradient(90deg, var(--green), #6ee7a0)";
  fill.style.boxShadow = `0 0 20px ${shown < 0 ? "var(--red)" : "var(--green)"}`;

  drawConfetti();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- Rounds ----
function drawClock(now) {
  const left = winner
    ? 0
    : endsAt === null
      ? roundSeconds
      : Math.max(0, (endsAt - now) / 1000);
  const whole = Math.ceil(left);
  $("clock").textContent =
    `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  document.body.classList.toggle("waiting", endsAt === null && !winner);
  document.body.classList.toggle(
    "final",
    endsAt !== null && !winner && left <= 10 && left > 0,
  );
  $("clockNote").textContent = winner
    ? pulledAllTheWay()
      ? "pulled!"
      : "time!"
    : endsAt === null
      ? "waiting for the start"
      : "";

  if (endsAt !== null && !winner && whole !== lastSecond) {
    const lead = green > red ? "green" : "red";
    if (whole === 30) shout("30 SECONDS!", lead);
    else if (whole === 10) shout("10 SECONDS!", lead);
    else if (whole <= 3 && whole >= 1) shout(String(whole), lead);
    lastSecond = whole;
  }
}

const pulledAllTheWay = () => Math.abs(green - red) >= margin;

function celebrate(team) {
  $("win").className = `win ${team}`;
  $("winTitle").textContent = {
    red: "Team Santa wins!",
    green: "Team Elf wins!",
    tie: "It's a tie!",
  }[team];
  $("winSub").textContent =
    team === "tie"
      ? `${red} all. Nobody gets the rope.`
      : pulledAllTheWay()
        ? `Pulled all the way! ${red} to ${green}. The rope is theirs.`
        : `Time! ${red} to ${green}. The rope is theirs.`;
  document.body.classList.add("won");
  launchConfetti(team);
}
function newRound() {
  document.body.classList.remove("won", "danger-red", "danger-green");
  lastLeader = lastDanger = lastSecond = null;
  history.length = 0;
  confetti.length = 0;
}
const reset = () => socket.emit("reset");
$("again").addEventListener("click", reset);
addEventListener("keydown", (e) => {
  if (e.key === "r" || e.key === "R") reset();
});

// ---- Confetti ----
const cc = $("confetti"),
  cx = cc.getContext("2d");
const confetti = [];
function launchConfetti(team) {
  if (reduced) return;
  const colors = {
    red: ["#d42426", "#ff6b6b", "#fffdf7", "#f8b229"],
    green: ["#1f9d55", "#6ee7a0", "#fffdf7", "#f8b229"],
    tie: ["#d42426", "#1f9d55", "#fffdf7", "#f8b229"],
  }[team];
  for (let i = 0; i < 260; i++) {
    confetti.push({
      x: cc.width / 2,
      y: cc.height * 0.55,
      vx: (Math.random() - 0.5) * 28 * devicePixelRatio,
      vy: (-Math.random() * 26 - 6) * devicePixelRatio,
      s: (6 + Math.random() * 8) * devicePixelRatio,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.4,
      c: colors[(Math.random() * colors.length) | 0],
    });
  }
}
function drawConfetti() {
  cx.clearRect(0, 0, cc.width, cc.height);
  for (let i = confetti.length - 1; i >= 0; i--) {
    const p = confetti[i];
    p.vy += 0.6 * devicePixelRatio;
    p.vx *= 0.99;
    p.x += p.vx;
    p.y += p.vy;
    p.r += p.vr;
    if (p.y > cc.height + 40) {
      confetti.splice(i, 1);
      continue;
    }
    cx.save();
    cx.translate(p.x, p.y);
    cx.rotate(p.r);
    cx.fillStyle = p.c;
    cx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
    cx.restore();
  }
}

// ---- Lights ----
const LIGHT_COLORS = ["#d42426", "#f8b229", "#1f9d55", "#3fa9f5", "#ff7ad9"];
const lights = $("lights");
for (let i = 0; i < 28; i++) {
  const li = document.createElement("li");
  li.style.setProperty("--c", LIGHT_COLORS[i % LIGHT_COLORS.length]);
  li.style.setProperty("--d", `${(i * 0.23) % 1.4}s`);
  lights.appendChild(li);
}

// ---- Snow ----
const sc = $("snow"),
  sx = sc.getContext("2d");
let flakes = [];
function resize() {
  for (const c of [sc, cc]) {
    c.width = innerWidth * devicePixelRatio;
    c.height = innerHeight * devicePixelRatio;
  }
  flakes = Array.from({ length: Math.round(innerWidth / 6) }, () => ({
    x: Math.random() * sc.width,
    y: Math.random() * sc.height,
    r: (Math.random() * 2.5 + 0.8) * devicePixelRatio,
    v: (Math.random() * 0.8 + 0.4) * devicePixelRatio,
    drift: Math.random() * Math.PI * 2,
  }));
}
function snow() {
  sx.clearRect(0, 0, sc.width, sc.height);
  sx.fillStyle = "rgba(255,255,255,.85)";
  // Wind blows toward whoever is winning.
  const wind = shown * 2 * devicePixelRatio;
  for (const f of flakes) {
    f.y += f.v;
    f.drift += 0.01;
    f.x += Math.sin(f.drift) * 0.4 * devicePixelRatio + wind;
    if (f.y > sc.height) {
      f.y = -f.r;
      f.x = Math.random() * sc.width;
    }
    if (f.x < 0) f.x += sc.width;
    else if (f.x > sc.width) f.x -= sc.width;
    sx.beginPath();
    sx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    sx.fill();
  }
  requestAnimationFrame(snow);
}
addEventListener("resize", resize);
resize();
if (!reduced) snow();

setCrew($("redCrew"), "🎅", 0);
setCrew($("greenCrew"), "🧝", 0);
