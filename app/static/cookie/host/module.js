import { io } from "socket.io-client";
import { createLobby } from "/app/static/lobby.js";

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const STATIONS = {
  mix: {
    name: "Batter Mixing",
    face: "🥣",
    color: "#f8b229",
    needs: "needs nothing",
  },
  chips: {
    name: "Chocolate Chips",
    face: "🍫",
    color: "#c9895a",
    needs: "NEEDS DOUGH!",
  },
  sheet: {
    name: "Cookie Sheets",
    face: "🍳",
    color: "#7fc4f5",
    needs: "NEEDS COOKIES!",
  },
  plate: {
    name: "Plating",
    face: "🍽️",
    color: "#ff8a8a",
    needs: "WAITING ON OVEN!",
  },
};
const OVEN_SECONDS = 4; // matches COOKIE_OVEN_SECONDS on the server

const stationEl = {};
for (const el of document.querySelectorAll(".station")) {
  const st = STATIONS[el.dataset.st];
  el.style.setProperty("--c", st.color);
  el.innerHTML = `<div class="need">${st.needs}</div>
<div class="face">${st.face}</div>
<div class="name">${st.name}</div>
<div class="done">0</div>
<div class="stats"><span class="bakers">0 bakers</span><br><span class="state">idle</span></div>`;
  stationEl[el.dataset.st] = el;
}

// ---- Connection ----
const SERVER =
  new URLSearchParams(location.search).get("server") ?? "http://localhost:8080";
const lobby = createLobby({
  title: "Santa's Cookie Factory",
  joinUrl:
    `${SERVER}/cookie` +
    (new URLSearchParams(location.search).has("server")
      ? `?server=${encodeURIComponent(SERVER)}`
      : ""),
  teams: Object.entries(STATIONS).map(([id, s]) => ({
    id,
    name: s.name,
    face: s.face,
    color: s.color,
  })),
});
lobby.show(true);
const socket = io(`${SERVER}/cookie`, {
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

let phase = "waiting",
  plates = 0,
  roundSeconds = 90,
  endsAt = null,
  lastSecond = null,
  latest = null;
const recent = []; // [time, total jobs done] for the belt speed

socket.on("bakery", (s) => {
  latest = s;
  lobby.update(s.players);
  lobby.show(s.phase === "waiting");
  roundSeconds = s.seconds;
  endsAt = s.remaining === null ? null : performance.now() + s.remaining * 1000;

  const total = Object.values(s.players).reduce((a, b) => a + b, 0);
  $("bakers").textContent = total;

  for (const [id, el] of Object.entries(stationEl)) {
    const n = s.players[id],
      busy = s.busy[id],
      waiting = s.waiting[id];
    el.querySelector(".done").textContent = s.done[id];
    el.querySelector(".bakers").textContent =
      `👩‍🍳 ${n} baker${n === 1 ? "" : "s"}`;
    el.querySelector(".state").textContent =
      s.phase !== "running"
        ? "ready"
        : busy
          ? `${busy} working${waiting ? ` · ${waiting} waiting` : ""}`
          : waiting
            ? `${waiting} waiting`
            : "idle";
    el.classList.toggle("busy", s.phase === "running" && busy > 0);
    el.classList.toggle("starved", s.phase === "running" && waiting > 0);
    el.style.setProperty("--speed", `${Math.max(0.2, 0.8 - busy * 0.1)}s`);
  }

  setPile("dough", s.stock.dough, () => `<span class="ball"></span>`);
  setPile("chipped", s.stock.chipped, () => `<span class="mini">🍪</span>`);
  $("hot").textContent = s.stock.hot;
  $("oven").classList.toggle("on", s.oven.length > 0);
  $("ovenWindow").innerHTML =
    s.oven
      .slice(0, 4)
      .map(
        (left) =>
          `<div class="bar"><i style="width:${Math.round((1 - left / OVEN_SECONDS) * 100)}%"></i></div>`,
      )
      .join("") +
    (s.oven.length > 4
      ? `<div style="font-family:Georgia,serif;font-size:.8rem">+${s.oven.length - 4} more</div>`
      : "");

  if (s.plates > plates) {
    bumpPlates(s.plates);
  }
  if (s.plates < plates) {
    $("plates").textContent = s.plates;
    $("plateStack").innerHTML = "";
  }
  plates = s.plates;

  for (const e of s.events) animateEvent(e.station);

  const now = performance.now();
  recent.push([now, Object.values(s.done).reduce((a, b) => a + b, 0)]);
  while (recent.length && now - recent[0][0] > 3000) recent.shift();
  const rate =
    recent.length > 1
      ? (recent[recent.length - 1][1] - recent[0][1]) /
        Math.max(1, (now - recent[0][0]) / 1000)
      : 0;
  document.body.classList.toggle("hot", rate > 3);

  const was = phase;
  phase = s.phase;
  document.body.classList.toggle("running", phase === "running");
  if (phase === "running" && was === "waiting") shout("OVENS ON! 🔥");
  if (phase === "over" && was !== "over") closeBakery(s);
  if (phase === "waiting" && was === "over")
    document.body.classList.remove("won");
});

function setPile(id, n, icon) {
  const pile = $(id);
  pile.querySelector(".count").textContent = n;
  const stack = pile.querySelector(".stack");
  const want = Math.min(n, 12);
  while (stack.children.length > want) stack.lastElementChild.remove();
  while (stack.children.length < want)
    stack.insertAdjacentHTML("beforeend", icon());
}

function bumpPlates(n) {
  const num = $("plates");
  num.textContent = n;
  num.classList.remove("bump");
  void num.offsetWidth;
  num.classList.add("bump");
  const stack = $("plateStack");
  while (stack.children.length < Math.min(n, 10))
    stack.insertAdjacentHTML("beforeend", "<span>🍽️</span>");
  const santa = $("santa");
  santa.classList.remove("cheer");
  void santa.offsetWidth;
  santa.classList.add("cheer");
  if (n % 5 === 0) shout(`${n} PLATES!`);
}

// ---- Something got finished: send it down the belt ----
const center = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
let flying = 0;
function animateEvent(station) {
  const from = station === "oven" ? $("oven") : stationEl[station];
  if (station !== "oven") {
    from.classList.remove("done-flash");
    void from.offsetWidth;
    from.classList.add("done-flash");
  }
  if (reduced || flying > 40) return;
  const routes = {
    mix: [$("dough"), [`<span class="ball"></span>`]],
    chips: [$("chipped"), Array(4).fill("🍪")],
    sheet: [
      $("oven"),
      [`<span class="tray"><i></i><i></i><i></i><i></i></span>`],
    ],
    oven: [stationEl.plate, ["🍪", "♨️"]],
    plate: [$("table"), ["🍽️"]],
  };
  const [to, items] = routes[station];
  items.forEach((html, i) =>
    setTimeout(
      () => fly(html, center(from), center(to), station === "plate"),
      i * 90,
    ),
  );
}
function fly(html, a, b, isPlate) {
  const el = document.createElement("div");
  el.className = "flyer";
  el.innerHTML = html;
  document.body.appendChild(el);
  flying++;
  const w = el.offsetWidth / 2,
    h = el.offsetHeight / 2;
  // Drop to the belt, ride it, hop up at the other end.
  const beltY = innerHeight * 0.88;
  const anim = el.animate(
    [
      {
        transform: `translate(${a.x - w}px, ${a.y - h}px) scale(.6)`,
      },
      {
        transform: `translate(${a.x - w}px, ${beltY - h}px) scale(1)`,
        offset: 0.2,
      },
      {
        transform: `translate(${b.x - w}px, ${beltY - h}px) scale(1)`,
        offset: 0.8,
      },
      {
        transform: `translate(${b.x - w}px, ${b.y - h}px) scale(.6)`,
      },
    ],
    {
      duration: 1400 + Math.abs(b.x - a.x) * 0.6,
      easing: "ease-in-out",
    },
  );
  anim.onfinish = () => {
    el.remove();
    flying--;
    if (isPlate) {
      const p = document.createElement("div");
      p.className = "plus";
      p.textContent = "+1 plate!";
      p.style.left = `${b.x}px`;
      p.style.top = `${b.y}px`;
      p.addEventListener("animationend", () => p.remove());
      document.body.appendChild(p);
    }
  };
}

// ---- Clock and the end of the round ----
function drawClock(now) {
  const left =
    phase === "over"
      ? 0
      : endsAt === null
        ? roundSeconds
        : Math.max(0, (endsAt - now) / 1000);
  const whole = Math.ceil(left);
  $("clock").textContent =
    `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  document.body.classList.toggle(
    "final",
    phase === "running" && left <= 10 && left > 0,
  );
  if (phase === "running" && whole !== lastSecond) {
    if (whole === 30) shout("30 SECONDS!");
    else if (whole === 10) shout("10 SECONDS!");
    else if (whole <= 3 && whole >= 1) shout(String(whole));
    lastSecond = whole;
  }
  drawConfetti();
  requestAnimationFrame(drawClock);
}
requestAnimationFrame(drawClock);

function closeBakery(s) {
  $("winBig").textContent =
    `We baked ${s.plates} plate${s.plates === 1 ? "" : "s"} for Santa! 🎅`;
  $("winPer").textContent =
    `🥣 ${s.done.mix} bowls mixed · 🍫 ${s.done.chips} cookies chipped · 🍳 ${s.done.sheet} sheets baked · 🍽️ ${s.done.plate} plates served`;
  document.body.classList.add("won");
  launchConfetti();
}
const reset = () => socket.emit("reset");
$("again").addEventListener("click", reset);
addEventListener("keydown", (e) => {
  if (e.key === "r" || e.key === "R") reset();
});

function shout(text) {
  if (reduced) return;
  const el = document.createElement("div");
  el.className = "shout";
  el.textContent = text;
  el.addEventListener("animationend", () => el.remove());
  document.body.appendChild(el);
}

// ---- Confetti (sprinkles, really) ----
const cc = $("confetti"),
  cx = cc.getContext("2d");
const confetti = [];
function launchConfetti() {
  if (reduced) return;
  const colors = [
    "#d42426",
    "#1f9d55",
    "#fffdf7",
    "#f8b229",
    "#7fc4f5",
    "#ff8ad8",
  ];
  for (let i = 0; i < 300; i++) {
    confetti.push({
      x: cc.width / 2,
      y: cc.height * 0.55,
      vx: (Math.random() - 0.5) * 28 * devicePixelRatio,
      vy: (-Math.random() * 26 - 6) * devicePixelRatio,
      s: (5 + Math.random() * 6) * devicePixelRatio,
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
    cx.fillRect(-p.s / 2, -p.s / 5, p.s, p.s / 2.5);
    cx.restore();
  }
}
function resize() {
  cc.width = innerWidth * devicePixelRatio;
  cc.height = innerHeight * devicePixelRatio;
}
addEventListener("resize", resize);
resize();

const LIGHT_COLORS = ["#d42426", "#f8b229", "#1f9d55", "#3fa9f5", "#ff7ad9"];
for (let i = 0; i < 28; i++) {
  const li = document.createElement("li");
  li.style.setProperty("--c", LIGHT_COLORS[i % LIGHT_COLORS.length]);
  li.style.setProperty("--d", `${(i * 0.23) % 1.4}s`);
  $("lights").appendChild(li);
}
