import { io } from "socket.io-client";
import { createLobby } from "/app/static/lobby.js";

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Same server as the player page; override with ?server=http://localhost:8080 for local dev.
const SERVER =
	new URLSearchParams(location.search).get("server") ??
	location.origin;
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
	auth: {
		role: "host",
	},
	reconnectionDelayMax: 10000,
	extraHeaders: {
		"ngrok-skip-browser-warning": "true",
	},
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
let lastDanger = null;
const history = []; // [time, red, green] over the last second, for pulls/s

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
	setCrew($("redCrew"), "red", s.players.red);
	setCrew($("greenCrew"), "green", s.players.green);

	const now = performance.now();
	history.push([now, red, green]);
	while (history.length && now - history[0][0] > 1000) history.shift();

	commentary();

	roundSeconds = s.seconds;
	endsAt =
		s.remaining === null ? null : performance.now() + s.remaining * 1000;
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
			? `<span class="big">⚖️</span>Dead even`
			: `<span class="big">${diff < 0 ? "⬅️" : "➡️"}</span><b class="lead ${diff < 0 ? "red" : "green"}">${Math.abs(diff)}</b><span class="dash">—</span>${diff < 0 ? "Isaac" : "Noel"} ahead`;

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
// Each puller is the team's face, cut to a circle.
const FACES = {
	red: "/app/static/faces/isaac.jpg",
	green: "/app/static/faces/noel.jpg",
};

function setCrew(el, team, count) {
	const want = Math.max(1, Math.min(6, count));
	if (el.children.length === want && el.dataset.idle === String(count === 0))
		return;
	el.dataset.idle = String(count === 0);
	el.innerHTML = "";
	for (let i = 0; i < want; i++) {
		const p = document.createElement("img");
		p.className = `puller team-face ${team}` + (count === 0 ? " idle" : "");
		p.src = FACES[team];
		p.alt = "";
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
	const t = winner
		? {
				red: -1,
				green: 1,
				tie: 0,
			}[winner]
		: target();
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
			: "linear-gradient(90deg, var(--green), #8fcf9c)";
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
		red: "Team Isaac wins!",
		green: "Team Noel wins!",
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
	lastDanger = lastSecond = null;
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
		red: ["#b01e28", "#ff6b6b", "#f6eedb", "#d6a940"],
		green: ["#2e6b3c", "#8fcf9c", "#f6eedb", "#d6a940"],
		tie: ["#b01e28", "#2e6b3c", "#f6eedb", "#d6a940"],
	}[team];
	for (let i = 0; i < 260; i++) {
		// A round burst: random direction and speed, wide enough to reach the screen edges
		const a = Math.random() * Math.PI * 2,
			sp = Math.sqrt(Math.random());
		confetti.push({
			x: cc.width / 2,
			y: cc.height * 0.55,
			vx: (Math.cos(a) * sp * cc.width) / 130,
			vy: (Math.sin(a) * sp * 28 - 12) * devicePixelRatio,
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
const LIGHT_COLORS = ["#b01e28", "#d6a940", "#2e6b3c", "#3fa9f5", "#ff7ad9"];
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
	flakes = Array.from(
		{
			length: Math.round(innerWidth / 6),
		},
		() => ({
			x: Math.random() * sc.width,
			y: Math.random() * sc.height,
			r: (Math.random() * 2.5 + 0.8) * devicePixelRatio,
			v: (Math.random() * 0.8 + 0.4) * devicePixelRatio,
			drift: Math.random() * Math.PI * 2,
		}),
	);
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

setCrew($("redCrew"), "red", 0);
setCrew($("greenCrew"), "green", 0);
