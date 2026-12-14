import { io } from "socket.io-client";
import { createLobby } from "/app/static/lobby.js";

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- Gifts and houses: same kinds, same order as the player screen ----
const KINDS = [
  {
    name: "Red Square",
    color: "#d42426",
    dark: "#8f1416",
    shape: "square",
  },
  {
    name: "Blue Circle",
    color: "#2f7fe0",
    dark: "#174a8f",
    shape: "circle",
  },
  {
    name: "Green Triangle",
    color: "#1f9d55",
    dark: "#0c4d28",
    shape: "triangle",
  },
  {
    name: "Gold Star",
    color: "#f8b229",
    dark: "#a66f00",
    shape: "star",
  },
];
const SHAPES = {
  square: `<rect x="14" y="22" width="72" height="68" rx="6"/>`,
  circle: `<circle cx="50" cy="58" r="37"/>`,
  triangle: `<polygon points="50,18 90,90 10,90"/>`,
  star: `<polygon points="50,14 60,42 90,43 66,61 75,90 50,73 25,90 34,61 10,43 40,42"/>`,
};
let clipId = 0;
function giftSVG(k) {
  const { color, dark, shape } = KINDS[k];
  const id = `clip${clipId++}`;
  return `<svg viewBox="0 0 100 100">
<defs><clipPath id="${id}">${SHAPES[shape]}</clipPath></defs>
<g fill="${color}" stroke="${dark}" stroke-width="3">${SHAPES[shape]}</g>
<g clip-path="url(#${id})" fill="#fffdf7"><rect x="45" y="0" width="10" height="100"/><rect x="0" y="53" width="100" height="10"/></g>
<g fill="#fffdf7" stroke="#d8d2c0" stroke-width="2">
  <ellipse cx="40" cy="16" rx="11" ry="7" transform="rotate(-25 40 16)"/>
  <ellipse cx="60" cy="16" rx="11" ry="7" transform="rotate(25 60 16)"/>
  <circle cx="50" cy="18" r="5"/>
</g>
</svg>`;
}
// Chimney mouth in house-SVG units (viewBox 120 x 100); shots aim here.
const CHIMNEY = { x: 87, y: 8 };
function houseSVG(k) {
  const { color, dark, shape } = KINDS[k];
  return `<svg viewBox="0 0 120 100">
<rect x="80" y="8" width="14" height="26" fill="#7a3b2a" stroke="#4a2017" stroke-width="2"/>
<rect x="78" y="6" width="18" height="5" rx="1" fill="#fffdf7"/>
<polygon points="10,48 60,10 110,48" fill="${color}" stroke="${dark}" stroke-width="3"/>
<path d="M14 46 L60 13 L106 46" fill="none" stroke="#fffdf7" stroke-width="4" stroke-linecap="round" opacity=".9"/>
<rect x="20" y="46" width="80" height="50" fill="#f2e6cf" stroke="#b9a785" stroke-width="2"/>
<rect x="50" y="64" width="20" height="32" rx="3" fill="${dark}"/>
<circle cx="66" cy="81" r="1.6" fill="${color}"/>
<g transform="translate(24 52) scale(.24)" fill="${color}" stroke="${dark}" stroke-width="6">${SHAPES[shape]}</g>
<rect x="76" y="56" width="16" height="14" fill="#ffd66b" stroke="#b9a785" stroke-width="2"/>
<path d="M84 56 V70 M76 63 H92" stroke="#b9a785" stroke-width="1.5"/>
</svg>`;
}

const houses = KINDS.map((k, i) => {
  const el = document.createElement("div");
  el.className = "house";
  el.innerHTML = `${houseSVG(i)}<span class="label">${k.name}</span><span class="count"><span>0</span> delivered</span>`;
  $("street").appendChild(el);
  return el;
});
function chimneyOf(house) {
  const r = houses[house].querySelector("svg").getBoundingClientRect();
  return {
    x: r.left + (CHIMNEY.x / 120) * r.width,
    y: r.top + (CHIMNEY.y / 100) * r.height,
  };
}

// ---- Connection ----
const SERVER =
  new URLSearchParams(location.search).get("server") ?? "http://localhost:8080";
// The QR sends phones to the player page; pass the ?server override along for local testing.
const lobby = createLobby({
  title: "Santa's Chimney Express",
  joinUrl:
    `${SERVER}/sort` +
    (new URLSearchParams(location.search).has("server")
      ? `?server=${encodeURIComponent(SERVER)}`
      : ""),
});
lobby.show(true);
const socket = io(`${SERVER}/sort`, {
  auth: { role: "host" },
  reconnectionDelayMax: 10000,
  extraHeaders: { "ngrok-skip-browser-warning": "true" },
});
socket.on("connect", () => {
  $("status").textContent = "";
  $("status").classList.remove("off");
});
socket.on("disconnect", () => {
  $("status").textContent = "lost the North Pole, reconnecting…";
  $("status").classList.add("off");
});

let red = 0,
  green = 0,
  winner = null;
let serverTotals = [0, 0, 0, 0]; // per-house totals; the counters catch up when nothing is in flight
let roundSeconds = 60,
  endsAt = null,
  lastSecond = null,
  lastLeader = null;
const history = [];

socket.on("sort", (s) => {
  if (s.red > red) bump($("redScore"));
  if (s.green > green) bump($("greenScore"));
  red = s.red;
  green = s.green;
  $("redScore").textContent = red;
  $("greenScore").textContent = green;
  $("redPlayers").textContent = s.players.red;
  $("greenPlayers").textContent = s.players.green;
  roundSeconds = s.seconds;
  lobby.update(s.players);
  lobby.show(s.phase === "waiting");
  endsAt = s.remaining === null ? null : performance.now() + s.remaining * 1000;

  serverTotals = s.houses;

  for (const d of s.deliveries) queue.push(d);

  const now = performance.now();
  history.push([now, red, green]);
  while (history.length && now - history[0][0] > 2000) history.shift();
  const [rr, gr] = rates();
  $("redRate").textContent = rr;
  $("greenRate").textContent = gr;
  document.body.classList.toggle("hot", rr + gr > 6);

  const leader = red > green ? "red" : green > red ? "green" : lastLeader;
  if (leader && lastLeader && leader !== lastLeader && red + green > 6)
    shout(
      leader === "red" ? "SANTA TAKES THE LEAD!" : "ELVES TAKE THE LEAD!",
      leader,
    );
  lastLeader = leader;

  if (s.winner && !winner) celebrate(s.winner);
  if (!s.winner && winner) newRound();
  winner = s.winner;
});

function rates() {
  if (history.length < 2) return [0, 0];
  const [t0, r0, g0] = history[0],
    [t1, r1, g1] = history[history.length - 1];
  const secs = Math.max((t1 - t0) / 1000, 0.5);
  return [((r1 - r0) / secs).toFixed(1), ((g1 - g0) / secs).toFixed(1)];
}

// ---- The sleigh ----
const sleigh = $("sleigh"),
  rig = $("rig"),
  bazooka = $("bazooka");
let sleighPos = { x: 0, y: 0 };
function moveSleigh(now) {
  const t = now / 1000;
  const w = innerWidth,
    sw = sleigh.offsetWidth;
  const x = (w - sw) / 2 + Math.sin(t * 0.35) * (w - sw) * 0.42;
  const y = innerHeight * 0.3 + Math.sin(t * 1.3) * 14;
  sleigh.style.transform = `translate(${x}px, ${y}px)`;
  rig.classList.toggle("left", Math.cos(t * 0.35) < 0);
  // The muzzle: roughly the front end of the bazooka.
  const b = bazooka.getBoundingClientRect();
  sleighPos = {
    x: b.left + b.width / 2,
    y: b.top + b.height / 2,
  };
}

// ---- Firing gifts at chimneys ----
const queue = []; // deliveries waiting to be fired
const shots = []; // gifts in flight
let lastFire = 0;
const FLIGHT_MS = 850;

function fire(d, now) {
  const from = { ...sleighPos };
  const to = chimneyOf(d.house);
  // Aim the bazooka (account for the rig being mirrored).
  const facingLeft = rig.classList.contains("left");
  const ang =
    (Math.atan2(to.y - from.y, (to.x - from.x) * (facingLeft ? -1 : 1)) * 180) /
    Math.PI;
  bazooka.style.setProperty("--aim", `${Math.max(-10, Math.min(80, ang))}deg`);
  rig.classList.remove("recoil");
  void rig.offsetWidth;
  rig.classList.add("recoil");
  pop("flash", "💥", from.x, from.y);

  if (reduced) {
    land(d);
    return;
  }
  const el = document.createElement("div");
  el.className = `shot ${d.team}`;
  el.innerHTML = giftSVG(d.house);
  document.body.appendChild(el);
  // Arc peaks above the higher of the two ends.
  const apex =
    Math.min(from.y, to.y) - innerHeight * (0.04 + Math.random() * 0.06);
  shots.push({
    el,
    d,
    from,
    to,
    apex,
    start: now,
    spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 360),
    lastTrail: 0,
  });
}

function flyShots(now) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    const p = Math.min(1, (now - s.start) / FLIGHT_MS);
    const x = s.from.x + (s.to.x - s.from.x) * p;
    // Quadratic Bezier through the apex for y.
    const cy = 2 * s.apex - (s.from.y + s.to.y) / 2;
    const y = (1 - p) ** 2 * s.from.y + 2 * (1 - p) * p * cy + p ** 2 * s.to.y;
    const size = s.el.offsetWidth;
    const scale = 1 - p * 0.45;
    s.el.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px) rotate(${s.spin * p}deg) scale(${scale})`;
    if (now - s.lastTrail > 35) {
      trail(x, y, s.d.team);
      s.lastTrail = now;
    }
    if (p >= 1) {
      s.el.remove();
      shots.splice(i, 1);
      land(s.d);
    }
  }
}

function land(d) {
  const { x, y } = chimneyOf(d.house);
  const h = houses[d.house];
  const count = h.querySelector(".count span");
  count.textContent = Number(count.textContent) + 1;
  h.classList.remove("hit");
  void h.offsetWidth;
  h.classList.add("hit");
  const plus = pop("plus", "+1", x, y - 10);
  plus.classList.add(d.team);
  for (let i = 0; i < 2; i++) {
    const p = pop("puff", i ? "✨" : "💨", x, y);
    p.style.setProperty("--dx", `${(Math.random() - 0.5) * 60}px`);
  }
}

function pop(cls, text, x, y) {
  const el = document.createElement("div");
  el.className = cls;
  el.textContent = text;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.addEventListener("animationend", () => el.remove());
  document.body.appendChild(el);
  return el;
}
function trail(x, y, team) {
  const el = document.createElement("div");
  el.className = "trail";
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.background =
    team === "red"
      ? "radial-gradient(circle, #fff, var(--red))"
      : "radial-gradient(circle, #fff, var(--green))";
  el.addEventListener("animationend", () => el.remove());
  document.body.appendChild(el);
}

function frame(now) {
  moveSleigh(now);
  // Fire faster when there's a backlog; skip the oldest if it gets silly (scores are already counted).
  if (queue.length > 40) queue.splice(0, queue.length - 40);
  const gap = queue.length > 10 ? 40 : 110;
  if (queue.length && now - lastFire > gap) {
    fire(queue.shift(), now);
    lastFire = now;
  }
  flyShots(now);
  if (!queue.length && !shots.length) {
    houses.forEach((h, i) => {
      h.querySelector(".count span").textContent = serverTotals[i];
    });
  }
  drawClock(now);
  drawConfetti();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- Clock and rounds ----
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
    ? "time!"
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
function celebrate(team) {
  $("win").className = `win ${team}`;
  $("winTitle").textContent = {
    red: "Team Santa wins!",
    green: "Team Elf wins!",
    tie: "It's a tie!",
  }[team];
  $("winSub").textContent =
    team === "tie"
      ? `${red} gifts each. Every chimney is happy.`
      : `Time! ${red} to ${green} gifts delivered.`;
  document.body.classList.add("won");
  launchConfetti(team);
}
function newRound() {
  document.body.classList.remove("won");
  lastLeader = lastSecond = null;
  history.length = 0;
  queue.length = 0;
  confetti.length = 0;
  shots.forEach((s) => s.el.remove());
  shots.length = 0;
}
const reset = () => socket.emit("reset");
$("again").addEventListener("click", reset);
addEventListener("keydown", (e) => {
  if (e.key === "r" || e.key === "R") reset();
});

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
}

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

// ---- Lights and snow ----
const LIGHT_COLORS = ["#d42426", "#f8b229", "#1f9d55", "#3fa9f5", "#ff7ad9"];
for (let i = 0; i < 28; i++) {
  const li = document.createElement("li");
  li.style.setProperty("--c", LIGHT_COLORS[i % LIGHT_COLORS.length]);
  li.style.setProperty("--d", `${(i * 0.23) % 1.4}s`);
  $("lights").appendChild(li);
}
const sc = $("snow"),
  sx = sc.getContext("2d");
let flakes = [];
function resize() {
  for (const c of [sc, cc]) {
    c.width = innerWidth * devicePixelRatio;
    c.height = innerHeight * devicePixelRatio;
  }
  flakes = Array.from({ length: Math.round(innerWidth / 7) }, () => ({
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
  for (const f of flakes) {
    f.y += f.v;
    f.drift += 0.01;
    f.x += Math.sin(f.drift) * 0.4 * devicePixelRatio;
    if (f.y > sc.height) {
      f.y = -f.r;
      f.x = Math.random() * sc.width;
    }
    sx.beginPath();
    sx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    sx.fill();
  }
  requestAnimationFrame(snow);
}
addEventListener("resize", resize);
resize();
if (!reduced) snow();
