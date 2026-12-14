import { io } from "socket.io-client";

// ---- Gifts and houses: kind N goes in house N ----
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
  return `<svg viewBox="0 0 100 100" role="img" aria-label="${KINDS[k].name} gift">
<defs><clipPath id="${id}">${SHAPES[shape]}</clipPath></defs>
<g fill="${color}" stroke="${dark}" stroke-width="3">${SHAPES[shape]}</g>
<g clip-path="url(#${id})" fill="#fffdf7" opacity=".95">
<rect x="45" y="0" width="10" height="100"/><rect x="0" y="53" width="100" height="10"/>
</g>
<g fill="#fffdf7" stroke="#d8d2c0" stroke-width="2">
<ellipse cx="40" cy="16" rx="11" ry="7" transform="rotate(-25 40 16)"/>
<ellipse cx="60" cy="16" rx="11" ry="7" transform="rotate(25 60 16)"/>
<circle cx="50" cy="18" r="5"/>
</g>
</svg>`;
}
function houseSVG(k) {
  const { color, dark, shape } = KINDS[k];
  return `<svg viewBox="0 0 120 100" aria-hidden="true">
<rect x="80" y="8" width="14" height="26" fill="#7a3b2a" stroke="#4a2017" stroke-width="2"/>
<polygon points="10,48 60,10 110,48" fill="${color}" stroke="${dark}" stroke-width="3"/>
<path d="M14 46 L60 13 L106 46" fill="none" stroke="#fffdf7" stroke-width="4" stroke-linecap="round" opacity=".9"/>
<rect x="20" y="46" width="80" height="50" fill="#f2e6cf" stroke="#b9a785" stroke-width="2"/>
<rect x="50" y="64" width="20" height="32" rx="3" fill="${dark}"/>
<g transform="translate(24 52) scale(.24)" fill="${color}" stroke="${dark}" stroke-width="6">${SHAPES[shape]}</g>
<rect x="76" y="56" width="16" height="14" fill="#ffd66b" stroke="#b9a785" stroke-width="2"/>
</svg>`;
}

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const housesEl = $("houses");
const houseButtons = KINDS.map((k, i) => {
  const b = document.createElement("button");
  b.className = "house";
  b.innerHTML = `${houseSVG(i)}<span class="name">${k.name}</span>`;
  b.setAttribute("aria-label", `${k.name} house`);
  housesEl.appendChild(b);
  return b;
});

// ---- Connection (same server choice as the tug of war pages) ----
const SERVER =
  new URLSearchParams(location.search).get("server") ?? "http://localhost:8080";
const socket = io(`${SERVER}/sort`, {
  auth: (cb) => {
    const team = sessionStorage.getItem("sort-team");
    cb(team === null ? {} : { team: Number(team) });
  },
  reconnectionDelayMax: 10000,
  extraHeaders: { "ngrok-skip-browser-warning": "true" },
});

let gift = null; // the kind you're holding
let waiting = false; // a delivery is on its way to the server
let lockedUntil = 0;
let phase = "waiting";
let delivered = 0;
let streak = 0;
let clockEndsAt = null;

const TEAMS = [
  { cls: "team-red", name: "Team Santa", emoji: "🎅" },
  { cls: "team-green", name: "Team Elf", emoji: "🧝" },
];

socket.on("connect", () => {
  document.body.classList.remove("off");
  waiting = false;
});
socket.on("disconnect", () => document.body.classList.add("off"));
// Admin rebalance: the server deals us a new team, then drops us; we reconnect onto it.
let shuffled = false;
socket.on("rebalance", ({ team }) => {
  sessionStorage.setItem("sort-team", team);
  shuffled = true;
});
socket.on("disconnect", (reason) => {
  if (reason === "io server disconnect") socket.connect();
});

socket.on("team_info", ({ team }) => {
  const isNew = sessionStorage.getItem("sort-team") !== String(team);
  sessionStorage.setItem("sort-team", team);
  const t = TEAMS[team];
  document.body.classList.remove(...TEAMS.map((x) => x.cls));
  document.body.classList.add(t.cls);
  $("badge").textContent = `${t.emoji} ${t.name}`;
  if (isNew || shuffled) shout(`${t.name.toUpperCase()}!`);
  shuffled = false;
});

socket.on("gift", ({ gift: g }) => showGift(g));
socket.on("right", ({ gift: g }) => {
  waiting = false;
  setTimeout(() => showGift(g), reduced ? 0 : 260);
});
socket.on("wrong", ({ locked }) => {
  waiting = false;
  lockedUntil = performance.now() + locked * 1000;
  document.body.classList.add("locked");
  const tickCooldown = () => {
    const left = Math.max(0, lockedUntil - performance.now());
    $("coolBar").style.transform = `scaleX(${left / (locked * 1000)})`;
    if (left > 0) requestAnimationFrame(tickCooldown);
    else document.body.classList.remove("locked");
  };
  tickCooldown();
});

socket.on("round", (r) => {
  const was = phase;
  phase = r.phase;
  clockEndsAt =
    r.remaining === null ? null : performance.now() + r.remaining * 1000;
  document.body.classList.toggle("over", phase === "over");
  document.body.classList.toggle("waiting", phase === "waiting");
  if (phase === "over") {
    const names = {
      red: "Team Santa wins!",
      green: "Team Elf wins!",
      tie: "It's a tie!",
    };
    $("overTitle").textContent = names[r.winner];
    $("overSub").textContent =
      `You delivered ${delivered} gift${delivered === 1 ? "" : "s"}.`;
  }
  if (phase === "waiting" && was === "over") {
    delivered = 0;
    streak = 0;
    $("mine").textContent = 0;
  }
  if (phase === "running" && was === "waiting") shout("GO!");
});

function showGift(g) {
  gift = g;
  const el = $("gift");
  el.className = "gift";
  el.style.transform = "";
  el.style.opacity = "";
  el.innerHTML = giftSVG(g);
  void el.offsetWidth;
}

// ---- Tapping a house ----
houseButtons.forEach((b, house) => {
  b.addEventListener("pointerdown", () => tap(house, b));
  b.addEventListener("pointerup", () => b.classList.remove("pressed"));
  b.addEventListener("pointerleave", () => b.classList.remove("pressed"));
  b.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
      e.preventDefault();
      tap(house, b);
    }
  });
});
// Keys 1-4 sort too, for laptop players.
addEventListener("keydown", (e) => {
  const n = Number(e.key) - 1;
  if (n >= 0 && n < 4 && !e.repeat) tap(n, houseButtons[n]);
});

function tap(house, btn) {
  btn.classList.add("pressed");
  setTimeout(() => btn.classList.remove("pressed"), 120);
  if (performance.now() < lockedUntil) {
    // Still frozen: shake the cooldown so it's obvious why nothing happened.
    const c = $("cooldown");
    c.classList.remove("nudge");
    void c.offsetWidth;
    c.classList.add("nudge");
    navigator.vibrate?.(15);
    return;
  }
  if (!socket.connected || waiting || gift === null || phase !== "running")
    return;
  waiting = true;
  socket.emit("deliver", { house });

  // We know our own gift, so show the result straight away; the server still keeps score.
  if (house === gift) {
    delivered++;
    streak++;
    $("mine").textContent = delivered;
    flash(btn, "good");
    throwGiftAt(btn);
    burst(btn);
    navigator.vibrate?.(20);
    const STREAKS = {
      5: "SPEEDY!",
      10: "ELF-LEVEL SORTING!",
      20: "POSTMASTER GENERAL!",
      30: "UNSTOPPABLE!",
    };
    if (STREAKS[streak]) shout(STREAKS[streak]);
    document.body.classList.toggle("hot", streak >= 10);
    note("Delivered! 🎁", false);
  } else {
    streak = 0;
    document.body.classList.remove("hot");
    flash(btn, "bad");
    const g = $("gift");
    g.classList.remove("shake");
    void g.offsetWidth;
    g.classList.add("shake");
    navigator.vibrate?.([60, 40, 60]);
    note(`Nope! That's for the ${KINDS[gift].name} house`, true);
  }
}

function flash(btn, cls) {
  btn.classList.add(cls);
  setTimeout(() => btn.classList.remove(cls), cls === "bad" ? 900 : 300);
}
let noteTimer;
function note(text, bad) {
  $("note").textContent = text;
  $("note").classList.toggle("bad", bad);
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    $("note").classList.remove("bad");
    noteTimer = null;
  }, 900);
}
function throwGiftAt(btn) {
  if (reduced) return;
  const g = $("gift"),
    a = g.getBoundingClientRect(),
    b = btn.getBoundingClientRect();
  g.classList.add("away");
  g.style.transform = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 3 - (a.top + a.height / 2)}px) scale(.15) rotate(40deg)`;
  g.style.opacity = "0";
}
const BURSTS = ["✨", "⭐", "🎄", "❄️", "🔔"];
function burst(btn) {
  if (reduced) return;
  const r = btn.getBoundingClientRect();
  for (let i = 0; i < 6; i++) {
    const el = document.createElement("span");
    el.className = "burst";
    el.textContent = BURSTS[(Math.random() * BURSTS.length) | 0];
    const ang = Math.random() * Math.PI * 2,
      d = 50 + Math.random() * 80;
    el.style.left = `${r.left + r.width / 2}px`;
    el.style.top = `${r.top + r.height / 3}px`;
    el.style.setProperty("--dx", `${Math.cos(ang) * d}px`);
    el.style.setProperty("--dy", `${Math.sin(ang) * d}px`);
    el.style.setProperty("--rot", `${(Math.random() - 0.5) * 540}deg`);
    el.addEventListener("animationend", () => el.remove());
    document.body.appendChild(el);
  }
}
function shout(text) {
  if (reduced) return;
  const el = document.createElement("div");
  el.className = "shout";
  el.textContent = text;
  el.addEventListener("animationend", () => el.remove());
  document.body.appendChild(el);
}

// Show the clock in the note line while nothing else is being said.
setInterval(() => {
  if (noteTimer) return;
  const n = $("note");
  if (phase === "waiting") n.innerHTML = "Waiting for the host to start…";
  else if (phase === "running" && clockEndsAt !== null) {
    const s = Math.max(0, Math.ceil((clockEndsAt - performance.now()) / 1000));
    n.innerHTML = `Which house? <span class="clock">⏱ ${s}s</span>`;
  }
}, 200);

// ---- Lights and snow ----
const LIGHT_COLORS = ["#d42426", "#f8b229", "#1f9d55", "#3fa9f5", "#ff7ad9"];
for (let i = 0; i < 14; i++) {
  const li = document.createElement("li");
  li.style.setProperty("--c", LIGHT_COLORS[i % LIGHT_COLORS.length]);
  li.style.setProperty("--d", `${(i * 0.23) % 1.4}s`);
  $("lights").appendChild(li);
}
const canvas = $("snow"),
  ctx = canvas.getContext("2d");
let flakes = [];
function resize() {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;
  flakes = Array.from({ length: Math.round(innerWidth / 9) }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: (Math.random() * 2.2 + 0.8) * devicePixelRatio,
    v: (Math.random() * 0.8 + 0.4) * devicePixelRatio,
    drift: Math.random() * Math.PI * 2,
  }));
}
function tick() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(255,255,255,.8)";
  for (const f of flakes) {
    f.y += f.v;
    f.drift += 0.01;
    f.x += Math.sin(f.drift) * 0.4 * devicePixelRatio;
    if (f.y > canvas.height) {
      f.y = -f.r;
      f.x = Math.random() * canvas.width;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }
  requestAnimationFrame(tick);
}
addEventListener("resize", resize);
resize();
if (!reduced) tick();
