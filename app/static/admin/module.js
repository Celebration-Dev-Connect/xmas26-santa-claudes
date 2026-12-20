import { io } from "socket.io-client";

const params = new URLSearchParams(location.search);
const SERVER = params.get("server") ?? location.origin;
const KEY = params.get("key") ?? undefined; // only needed if the server sets ADMIN_KEY
const keep = params.has("server")
	? `?server=${encodeURIComponent(SERVER)}`
	: "";

// Settings every game has. Each setting's key is the name the server uses for it.
const ROUND_TIME = {
	key: "round_seconds",
	label: "Round time",
	unit: "sec",
	min: 10,
	max: 600,
	step: 5,
};

// Each game: its Socket.IO namespace, the event its updates arrive on, its pages, its teams,
// how to read each team's score (and an optional group total) from an update,
// and the settings the admin can change between rounds (def is the server's starting value).
const RED_GREEN = [
	{
		id: "red",
		name: "Team Isaac",
		img: "/app/static/faces/isaac.jpg",
		color: "#d42426",
	},
	{
		id: "green",
		name: "Team Noel",
		img: "/app/static/faces/noel.jpg",
		color: "#1f9d55",
	},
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
		settings: [
			{ ...ROUND_TIME, def: 60 },
			{
				key: "tug_margin",
				label: "Required click lead to win",
				unit: "clicks",
				min: 10,
				max: 5000,
				step: 10,
				def: 150,
			},
			// A checkbox: sent as 1 (on) or 0 (off), so the server checks it like a number from 0 to 1.
			{
				key: "top_enabled",
				label: "Display single winners",
				type: "toggle",
				def: 1,
			},
			{
				key: "top_places",
				label: "Number of winners",
				unit: "winners",
				min: 1,
				max: 10,
				step: 1,
				def: 3,
			},
		],
	},
	{
		id: "sort",
		name: "🎁 Chimney Express",
		hidden: true, // not shown on the admin page for now
		ns: "/sort",
		event: "sort",
		host: "/sort/host",
		player: "/sort",
		teams: RED_GREEN,
		scoreName: "gifts",
		score: (s, t) => s[t],
		settings: [
			{ ...ROUND_TIME, def: 60 },
			{
				key: "cooldown_seconds",
				label: "Wrong-house cooldown",
				unit: "sec",
				min: 0,
				max: 10,
				step: 0.5,
				def: 2,
			},
		],
	},
	{
		id: "cookies",
		name: "🍪 Cookie Factory",
		hidden: true, // not shown on the admin page for now
		ns: "/cookie",
		event: "bakery",
		host: "/cookie/host",
		player: "/cookie",
		teams: [
			{
				id: "mix",
				name: "🥣 Mixing",
				color: "#f8b229",
			},
			{
				id: "chips",
				name: "🍫 Chips",
				color: "#c9895a",
			},
			{
				id: "sheet",
				name: "🔥 Baking",
				color: "#ff8a8a",
			},
			{
				id: "plate",
				name: "🍽️ Plating",
				color: "#7fc4f5",
			},
		],
		scoreName: "done",
		score: (s, t) => s.done[t],
		total: (s) => `🍽️ <b>${s.plates}</b> plates for Santa`,
		settings: [
			{ ...ROUND_TIME, def: 90 },
			{
				key: "mix_seconds",
				label: "Batter mix time",
				unit: "sec",
				min: 1,
				max: 15,
				step: 0.5,
				def: 4,
			},
			{
				key: "dough_per_bowl",
				label: "Dough per bowl",
				unit: "dough",
				min: 1,
				max: 10,
				step: 1,
				def: 1,
			},
			{
				key: "chipped_per_dough",
				label: "Cookies per chip job",
				unit: "cookies",
				min: 1,
				max: 12,
				step: 1,
				def: 4,
			},
			{
				key: "oven_seconds",
				label: "Oven time",
				unit: "sec",
				min: 1,
				max: 30,
				step: 0.5,
				def: 4,
			},
		],
	},
];
const WINNERS = {
	red: "Team Isaac won",
	green: "Team Noel won",
	tie: "It's a tie",
};

const fmt = (secs) => {
	const s = Math.ceil(secs);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

for (const game of GAMES) {
	if (game.hidden) continue;
	const card = document.createElement("section");
	card.className = "game offline";
	card.innerHTML = `
<h2></h2>
<div class="phase">connecting…</div>
<div class="teams">${game.teams
		.map(
			(t) => `
  <div class="team" style="--c:${t.color}"><div class="name">${t.img ? `<img class="team-face ${t.id}" src="${t.img}" alt="" /> ` : ""}${t.name}</div>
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
<details class="settings">
  <summary>⚙️ Settings</summary>
  <form novalidate>
    <fieldset>${game.settings
		.map((f) =>
			f.type === "toggle"
				? `
      <label class="field toggle">
        <span class="label">${f.label}</span>
        <span class="input"><input type="checkbox" name="${f.key}"${f.def ? " checked" : ""} /><span class="unit">on</span></span>
      </label>`
				: `
      <label class="field">
        <span class="label">${f.label}</span>
        <span class="input"><input type="number" name="${f.key}" value="${f.def}"
          min="${f.min}" max="${f.max}" step="${f.step}" required /><span class="unit">${f.unit}</span></span>
      </label>`,
		)
		.join("")}
    </fieldset>
    <div class="settings-foot">
      <button type="submit" class="save">💾 Save settings</button>
      <span class="settings-msg" role="status"></span>
    </div>
  </form>
</details>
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
		phaseEl = $(".phase"),
		form = $(".settings form"),
		fields = $(".settings fieldset"),
		saveBtn = $(".save"),
		msgEl = $(".settings-msg");
	let latest = null,
		endsAt = null,
		edited = false, // the admin has typed in the form since it was last filled from the server
		saving = false;

	const socket = io(`${SERVER}${game.ns}`, {
		auth: {
			role: "admin",
			key: KEY,
		},
		reconnectionDelayMax: 10000,
		extraHeaders: {
			"ngrok-skip-browser-warning": "true",
		},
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
			s.remaining === null
				? null
				: performance.now() + s.remaining * 1000;
		for (const t of game.teams) {
			set(`players-${t.id}`, s.players[t.id]);
			set(`score-${t.id}`, game.score(s, t.id));
		}
		if (game.total) $(`[data-k="total"]`).innerHTML = game.total(s);
		if (s.settings && !edited) fillSettings(s.settings);
		render();
	});

	// ---- Settings ----
	function fillSettings(values) {
		for (const f of game.settings)
			if (values[f.key] !== undefined) {
				if (f.type === "toggle")
					form.elements[f.key].checked = !!values[f.key];
				else form.elements[f.key].value = values[f.key];
			}
	}

	function say(text, kind = "") {
		msgEl.textContent = text;
		msgEl.className = `settings-msg ${kind}`;
	}

	form.addEventListener("input", () => {
		edited = true;
		say("Not saved yet");
	});

	form.addEventListener("submit", (e) => {
		e.preventDefault();
		if (!form.reportValidity()) return;
		const values = {};
		for (const f of game.settings)
			values[f.key] =
				f.type === "toggle"
					? Number(form.elements[f.key].checked)
					: Number(form.elements[f.key].value);
		saving = true;
		say("Saving…");
		render();
		// The server answers with { ok: true } or { error: "why not" }.
		socket.timeout(5000).emit("settings", values, (err, reply) => {
			saving = false;
			if (err)
				say(
					"The server didn't answer. Is update_settings set up?",
					"bad",
				);
			else if (reply?.error) say(reply.error, "bad");
			else if (reply?.ok) {
				edited = false;
				say("Saved ✓", "good");
				if (reply.settings) fillSettings(reply.settings); // what the server kept
			} else say("The server's answer didn't say ok or error.", "bad");
			render();
		});
	});

	function render() {
		const live = socket.connected && latest;
		const phase = latest?.phase;
		startBtn.disabled = !live || phase !== "waiting";
		resetBtn.disabled = !live || phase === "waiting";
		rebalanceBtn.disabled =
			!live || Object.values(latest?.players ?? {}).every((n) => n === 0);
		// Settings only change between rounds.
		fields.disabled = !live || phase === "running" || saving;
		saveBtn.disabled = fields.disabled;
		form.classList.toggle("defaults", !!latest && !latest.settings);
		form.classList.toggle("running", phase === "running");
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
			!confirm(
				`Reconnect everyone in ${title} on evenly sized teams?${warn}`,
			)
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
