import { io } from "socket.io-client";

// Same server that served this page. For local dev against another server, open the page with
// ?server=http://localhost:8080
const SERVER =
	new URLSearchParams(location.search).get("server") ??
	location.origin;
// This phone's id, made once and kept for the tab. The server counts our clicks under it, so a
// reconnect (which gets a new sid) doesn't lose them. randomUUID needs https or localhost.
let player = sessionStorage.getItem("player");
if (!player) {
	player =
		crypto.randomUUID?.() ??
		`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
	sessionStorage.setItem("player", player);
}
const socket = io(`${SERVER}/rope`, {
	// Sent on every (re)connect, so a dropped player rejoins the same team and keeps their clicks.
	auth: (cb) => {
		const team = sessionStorage.getItem("team");
		cb(
			team === null
				? {
						player,
					}
				: {
						player,
						team: Number(team),
					},
		);
	},
	reconnectionDelayMax: 10000,
	// Without this, ngrok's free tier answers the polling requests with its "you are about to visit" page.
	extraHeaders: {
		"ngrok-skip-browser-warning": "true",
	},
});
const button = document.getElementById("pull");

socket.on("connect", () => button.classList.remove("disconnected"));
socket.on("disconnect", () => button.classList.add("disconnected"));
// Admin rebalance: the server deals us a new team, then drops us; we reconnect onto it.
let shuffled = false;
socket.on("rebalance", ({ team }) => {
	sessionStorage.setItem("team", team);
	shuffled = true;
});
socket.on("disconnect", (reason) => {
	if (reason === "io server disconnect") socket.connect();
});
// team_info.team: 0 = red (Team Isaac), 1 = green (Team Noel)
const TEAMS = [
	{
		cls: "team-red",
		name: "Team Isaac",
		img: "/app/static/faces/isaac.jpg",
	},
	{
		cls: "team-green",
		name: "Team Noel",
		img: "/app/static/faces/noel.jpg",
	},
];
// The admin starts each round; clicks only count while it's running.
let phase = "waiting";
// Pulls are added up and sent together, so a big crowd doesn't flood the server.
const SEND_MS = 500;
let pulls = 0, // not sent yet
	sendTimer = null;
socket.on("round", (r) => {
	const was = phase;
	phase = r.phase;
	if (phase !== was) pulls = 0; // leftovers from the last round don't count in this one
	document.body.classList.toggle("waiting", phase === "waiting");
	document.body.classList.toggle("over", phase === "over");
	const names = {
		red: "Team Isaac won!",
		green: "Team Noel won!",
		tie: "It's a tie!",
	};
	document.getElementById("roundNote").textContent =
		phase === "over"
			? `Time's up! ${names[r.winner]}`
			: "Waiting for the host to start…";
	if (phase === "running" && was !== "running") shout("PULL!");
	if (phase !== "over") document.body.classList.remove("top");
});

// Sent only to the round's top pullers once it ends: { place: 1, places: 3 }.
// The exact place isn't shown, only that they made the top.
socket.on("top", ({ places }) => {
	document.getElementById("topTitle").textContent =
		places === 1 ? "You're the top puller!" : `You got top ${places}!`;
	document.body.classList.add("top");
	navigator.vibrate?.([80, 60, 80, 60, 200]);
	shout("🏆 TOP!");
});

socket.on("team_info", ({ team }) => {
	const isNew = sessionStorage.getItem("team") !== String(team);
	sessionStorage.setItem("team", team);
	const t = TEAMS[team];
	document.body.classList.remove(...TEAMS.map((x) => x.cls));
	document.body.classList.add(t.cls);
	const face = document.createElement("img");
	face.className = `team-face ${t.cls.replace("team-", "")}`;
	face.src = t.img;
	face.alt = "";
	document
		.getElementById("teamBadge")
		.replaceChildren(face, ` You're on ${t.name}`);
	button.setAttribute("aria-label", `Pull for ${t.name}`);
	// Only celebrate a fresh assignment, not a refresh or reconnect onto the same team.
	if (isNew || shuffled) shout(`${t.name.toUpperCase()}!`);
	shuffled = false;
});

const BURSTS = ["❄️", "⭐", "🎄", "🎁", "✨", "🔔"];

function burst(x, y) {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	for (let i = 0; i < 5; i++) {
		const el = document.createElement("span");
		el.className = "burst";
		el.textContent = BURSTS[(Math.random() * BURSTS.length) | 0];
		const angle = Math.random() * Math.PI * 2;
		const dist = 80 + Math.random() * 120;
		el.style.left = `${x}px`;
		el.style.top = `${y}px`;
		el.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
		el.style.setProperty("--dy", `${Math.sin(angle) * dist}px`);
		el.style.setProperty("--rot", `${(Math.random() - 0.5) * 720}deg`);
		el.addEventListener("animationend", () => el.remove());
		document.body.appendChild(el);
	}
}

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// String lights
const lights = document.getElementById("lights");
const LIGHT_COLORS = ["#ff3b3b", "#ffd23f", "#3bff7a", "#3bc8ff", "#ff6bd6"];
for (let i = 0; i < Math.max(10, Math.round(innerWidth / 50)); i++) {
	const li = document.createElement("li");
	li.style.setProperty("--c", LIGHT_COLORS[i % LIGHT_COLORS.length]);
	li.style.setProperty("--d", `${(Math.random() * 1.4).toFixed(2)}s`);
	lights.appendChild(li);
}

// Combo: presses within 400ms of each other keep the streak alive.
const comboEl = document.getElementById("combo");
const SHOUTS = {
	10: "HO HO HO!",
	25: "SLEIGH!",
	50: "NAUGHTY STRONG!",
	100: "NORTH POLE LEGEND!",
};
let combo = 0,
	lastPress = 0,
	comboTimer;

function bumpCombo() {
	const now = performance.now();
	combo = now - lastPress < 400 ? combo + 1 : 1;
	lastPress = now;
	clearTimeout(comboTimer);
	comboTimer = setTimeout(endCombo, 600);

	const heat = Math.min(combo / 30, 1);
	button.style.setProperty("--heat", heat);
	document.body.classList.toggle("hot", combo >= 15);

	if (combo >= 3) {
		comboEl.textContent = `🔥 x${combo} 🔥`;
		comboEl.classList.add("show");
		comboEl.classList.remove("bump");
		void comboEl.offsetWidth;
		comboEl.classList.add("bump");
	}
	if (SHOUTS[combo] || (combo > 100 && combo % 50 === 0))
		shout(SHOUTS[combo] ?? "UNSTOPPABLE!");
	if (combo >= 20 && !reducedMotion) {
		document.body.classList.remove("shake");
		void document.body.offsetWidth;
		document.body.classList.add("shake");
	}
}

function endCombo() {
	combo = 0;
	button.style.setProperty("--heat", 0);
	comboEl.classList.remove("show");
	document.body.classList.remove("hot");
}

function shout(text) {
	const el = document.createElement("div");
	el.className = "shout";
	el.textContent = text;
	el.addEventListener("animationend", () => el.remove());
	document.body.appendChild(el);
}

function sendPulls() {
	sendTimer = null;
	if (pulls && socket.connected && phase === "running")
		socket.emit("click", pulls);
	pulls = 0;
}

function pull(x, y) {
	if (!socket.connected || phase !== "running") return;
	pulls++;
	sendTimer ??= setTimeout(sendPulls, SEND_MS);
	navigator.vibrate?.(15);
	button.classList.add("pressed");
	bumpCombo();
	burst(x, y);
}
const release = () => button.classList.remove("pressed");

// pointerdown instead of click: registers instantly, so mashing feels right on phones.
button.addEventListener("pointerdown", (e) => pull(e.clientX, e.clientY));
button.addEventListener("pointerup", release);
button.addEventListener("pointerleave", release);
button.addEventListener("pointercancel", release);

// Space/Enter mash on desktop.
button.addEventListener("keydown", (e) => {
	if ((e.key === " " || e.key === "Enter") && !e.repeat) {
		e.preventDefault();
		const r = button.getBoundingClientRect();
		pull(r.left + r.width / 2, r.top + r.height / 2);
	}
});
button.addEventListener("keyup", release);
button.focus();

// Snowfall
const canvas = document.getElementById("snow");
const ctx = canvas.getContext("2d");
let flakes = [];

function resize() {
	canvas.width = innerWidth * devicePixelRatio;
	canvas.height = innerHeight * devicePixelRatio;
	flakes = Array.from(
		{
			length: Math.round(innerWidth / 8),
		},
		() => ({
			x: Math.random() * canvas.width,
			y: Math.random() * canvas.height,
			r: (Math.random() * 2.5 + 0.8) * devicePixelRatio,
			v: (Math.random() * 0.8 + 0.4) * devicePixelRatio,
			drift: Math.random() * Math.PI * 2,
		}),
	);
}

function tick() {
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.fillStyle = "rgba(255,255,255,.85)";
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
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) tick();
