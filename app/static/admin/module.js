import { io } from "socket.io-client";

const params = new URLSearchParams(location.search);
const SERVER = params.get("server") ?? "http://localhost:8080";
const KEY = params.get("key") ?? undefined; // only needed if the server sets ADMIN_KEY
const keep = params.has("server")
  ? `?server=${encodeURIComponent(SERVER)}`
  : "";

// Each game: its Socket.IO namespace, the event its updates arrive on, its pages, its teams,
// and how to read each team's score (and an optional group total) from an update.
const RED_GREEN = [
  { id: "red", name: "🎅 Team Santa", color: "#d42426" },
  { id: "green", name: "🧝 Team Elf", color: "#1f9d55" },
];
const GAMES = [
  {
    id: "tug",
    name: "🪢 Tug of War",
    ns: "/rope",
    event: "tug",
    host: "/rope/host",
    player: "/rope",
    teams: RED_GREEN,
    scoreName: "clicks",
    score: (s, t) => s[t],
  },
  {
    id: "sort",
    name: "🎁 Chimney Express",
    ns: "/sort",
    event: "sort",
    host: "/sort/host",
    player: "/sort",
    teams: RED_GREEN,
    scoreName: "gifts",
    score: (s, t) => s[t],
  },
  {
    id: "cookies",
    name: "🍪 Cookie Factory",
    ns: "/cookie",
    event: "bakery",
    host: "/cookie/host",
    player: "/cookie",
    teams: [
      { id: "mix", name: "🥣 Mixing", color: "#f8b229" },
      { id: "chips", name: "🍫 Chips", color: "#c9895a" },
      { id: "sheet", name: "🍳 Sheets", color: "#7fc4f5" },
      { id: "plate", name: "🍽️ Plating", color: "#ff8a8a" },
    ],
    scoreName: "done",
    score: (s, t) => s.done[t],
    total: (s) => `🍽️ <b>${s.plates}</b> plates for Santa`,
  },
];
const WINNERS = {
  red: "Team Santa won",
  green: "Team Elf won",
  tie: "It's a tie",
};

const fmt = (secs) => {
  const s = Math.ceil(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

for (const game of GAMES) {
  const card = document.createElement("section");
  card.className = "game offline";
  card.innerHTML = `
<h2></h2>
<div class="phase">connecting…</div>
<div class="teams">${game.teams
    .map(
      (t) => `
  <div class="team" style="--c:${t.color}"><div class="name">${t.name}</div>
    <div class="num" data-k="players-${t.id}">0</div><div class="what">players</div>
    <div class="num" data-k="score-${t.id}">0</div><div class="what">${game.scoreName}</div></div>`,
    )
    .join("")}
</div>
${game.total ? `<div class="total" data-k="total"></div>` : ""}
<div class="actions">
  <button class="start" disabled>▶ Start game</button>
  <button class="reset" disabled>↺ Back to join screen</button>
  <button class="rebalance" disabled>⚖️ Rebalance teams</button>
</div>
<div class="links">
  <a target="_blank" rel="noopener" href="${game.host}${keep}">Open host screen ↗</a>
  <a target="_blank" rel="noopener" href="${game.player}${keep}">Open player page ↗</a>
</div>`;
  card.querySelector("h2").textContent = game.name;
  document.getElementById("games").appendChild(card);

  const $ = (sel) => card.querySelector(sel);
  const set = (k, v) => {
    $(`[data-k="${k}"]`).textContent = v;
  };
  const startBtn = $(".start"),
    resetBtn = $(".reset"),
    rebalanceBtn = $(".rebalance"),
    phaseEl = $(".phase");
  let latest = null,
    endsAt = null;

  const socket = io(`${SERVER}${game.ns}`, {
    auth: { role: "admin", key: KEY },
    reconnectionDelayMax: 10000,
    extraHeaders: { "ngrok-skip-browser-warning": "true" },
  });
  socket.on("connect", () => {
    card.classList.remove("offline");
    document.getElementById("error").classList.remove("show");
  });
  socket.on("disconnect", () => {
    card.classList.add("offline");
    phaseEl.textContent = "reconnecting…";
    phaseEl.className = "phase";
    render();
  });
  socket.on("connect_error", () => {
    const err = document.getElementById("error");
    err.textContent =
      KEY === undefined
        ? "Can't connect as admin. If the server sets ADMIN_KEY, open this page with ?key=… in the URL."
        : "Can't connect as admin. Check the ?key=… in the URL, and that the server is running.";
    err.classList.add("show");
  });

  socket.on(game.event, (s) => {
    latest = s;
    endsAt =
      s.remaining === null ? null : performance.now() + s.remaining * 1000;
    for (const t of game.teams) {
      set(`players-${t.id}`, s.players[t.id]);
      set(`score-${t.id}`, game.score(s, t.id));
    }
    if (game.total) $(`[data-k="total"]`).innerHTML = game.total(s);
    render();
  });

  function render() {
    const live = socket.connected && latest;
    const phase = latest?.phase;
    startBtn.disabled = !live || phase !== "waiting";
    resetBtn.disabled = !live || phase === "waiting";
    rebalanceBtn.disabled =
      !live || Object.values(latest?.players ?? {}).every((n) => n === 0);
    if (!live) return;
    phaseEl.className = `phase ${phase}`;
    if (phase === "waiting") {
      const n = Object.values(latest.players).reduce((a, b) => a + b, 0);
      phaseEl.textContent = `Join screen · ${n} player${n === 1 ? "" : "s"} in`;
    } else if (phase === "running") {
      phaseEl.textContent = `Running · ${fmt(Math.max(0, (endsAt - performance.now()) / 1000))} left`;
    } else {
      phaseEl.textContent = latest.winner
        ? `Over · ${WINNERS[latest.winner]}`
        : "Over";
    }
  }
  setInterval(render, 250);

  startBtn.addEventListener("click", () => socket.emit("start"));
  rebalanceBtn.addEventListener("click", () => {
    const title = game.name.replace(/^\S+ /, "");
    const warn =
      latest?.phase === "running"
        ? " The game is running, so players lose a moment while they reconnect."
        : "";
    if (
      !confirm(`Reconnect everyone in ${title} on evenly sized teams?${warn}`)
    )
      return;
    socket.emit("rebalance");
  });
  resetBtn.addEventListener("click", () => {
    if (
      latest?.phase === "running" &&
      !confirm(
        `${game.name.replace(/^\S+ /, "")} is still running. Stop it and clear the scores?`,
      )
    )
      return;
    socket.emit("reset");
  });
}
