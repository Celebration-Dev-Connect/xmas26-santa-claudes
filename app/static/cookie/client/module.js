import { io } from "socket.io-client";

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const stage = $("stage"),
	belt = $("belt");

const STATIONS = {
	mix: {
		name: "Batter Mixing",
		face: "🥣",
		color: "#f8b229",
		how: "Stir in circles!",
	},
	chips: {
		name: "Chocolate Chips",
		face: "🍫",
		color: "#c9895a",
		how: "Tap the spots to add chips!",
	},
	sheet: {
		name: "Cookie Baking",
		face: "🔥",
		color: "#ff8a8a",
		how: "Drag cookies onto the sheet!",
	},
	plate: {
		name: "Plating",
		face: "🍽️",
		color: "#7fc4f5",
		how: "Drag hot cookies onto the plate!",
	},
};
const WAITING_FOR = {
	dough: "Waiting for dough from the mixers 🥣",
	chipped: "Waiting for chocolate-chip cookies 🍫",
	hot: "Waiting for cookies from the oven 🔥",
};
// Must match COOKIE_MIN_SECONDS on the server, or a too-quick finish is ignored.
const MIN_SECONDS = {
	mix: 3.5,
	chips: 0.8,
	sheet: 0.8,
	plate: 0.8,
};
let STIR_MS = 4000; // time spent stirring in circles to mix a bowl; the admin's "Batter mix time"
const CHIPS_PER_COOKIE = 6;
const OVEN_MS = 1500; // a full sheet dropping into the oven, then the oven sinking away

// ---- Connection ----
const SERVER =
	new URLSearchParams(location.search).get("server") ??
	"http://localhost:8080";
const socket = io(`${SERVER}/cookie`, {
	auth: (cb) => {
		const station = sessionStorage.getItem("cookie-station");
		cb(
			station
				? {
						station,
					}
				: {},
		);
	},
	reconnectionDelayMax: 10000,
	extraHeaders: {
		"ngrok-skip-browser-warning": "true",
	},
});

let station = null,
	phase = "waiting",
	clockEndsAt = null;
let job = null; // { id, station, startedAt }
let waitingFor = null; // what the server says we're waiting on
let made = 0;
let leavingUntil = 0; // the finished item is still sliding off; hold the next one until then

socket.on("connect", () => document.body.classList.remove("off"));
socket.on("disconnect", () => {
	document.body.classList.add("off");
	job = null;
});
// Admin rebalance: the server deals us a new station, then drops us; we reconnect onto it.
let shuffled = false;
socket.on("rebalance", ({ team }) => {
	sessionStorage.setItem("cookie-station", team);
	shuffled = true;
});
socket.on("disconnect", (reason) => {
	if (reason === "io server disconnect") socket.connect();
});

socket.on("station", ({ station: st }) => {
	const isNew = sessionStorage.getItem("cookie-station") !== st;
	sessionStorage.setItem("cookie-station", st);
	station = st;
	const s = STATIONS[st];
	document.documentElement.style.setProperty("--c", s.color);
	$("badge").textContent = `${s.face} ${s.name}`;
	if (isNew || shuffled) shout(s.name.toUpperCase() + "!");
	shuffled = false;
	renderIdle();
});

socket.on("round", (r) => {
	// The server accepts a mix half a second early, so a slightly quick stir still counts.
	if (r.settings?.mix_seconds) {
		STIR_MS = r.settings.mix_seconds * 1000;
		MIN_SECONDS.mix = Math.max(0, r.settings.mix_seconds - 0.5);
	}
	const was = phase;
	phase = r.phase;
	clockEndsAt =
		r.remaining === null ? null : performance.now() + r.remaining * 1000;
	$("plates").textContent = r.plates;
	document.body.classList.toggle("over", phase === "over");
	if (phase === "over") {
		$("overSub").textContent =
			`Together we baked ${r.plates} plate${r.plates === 1 ? "" : "s"} for Santa. You finished ${made} job${made === 1 ? "" : "s"}!`;
		job = null;
	}
	if (phase === "waiting" && was !== "waiting") {
		made = 0;
		job = null;
		renderIdle();
	}
	if (phase === "running" && was !== "running") shout("BAKE!");
});

socket.on("plates", ({ plates }) => {
	$("plates").textContent = plates;
});

socket.on("job", (j) => {
	if (j.id === undefined) {
		waitingFor = j.waiting_for;
		job = null;
		setTimeout(renderIdle, Math.max(0, leavingUntil - performance.now()));
		return;
	}
	waitingFor = null;
	const next = {
		id: j.id,
		station: j.station,
		startedAt: performance.now(),
	};
	job = next;
	setTimeout(
		() => {
			if (job === next) startJob();
		},
		Math.max(0, leavingUntil - performance.now()),
	);
});

// Report a finished job, never sooner than the server's minimum time for it.
// leaveMs is how long the finished item takes to leave the screen.
function finish(leaveMs = 1000) {
	const done = job;
	if (!done) return;
	job = null;
	made++;
	leavingUntil = performance.now() + (reduced ? 50 : leaveMs);
	navigator.vibrate?.(25);
	const wait = Math.max(
		0,
		done.startedAt +
			MIN_SECONDS[done.station] * 1000 +
			150 -
			performance.now(),
	);
	setTimeout(
		() =>
			socket.emit("done", {
				id: done.id,
			}),
		wait,
	);
}

// ---- Screens ----
function clear() {
	stage.innerHTML = "";
	belt.classList.remove("moving");
}

function renderIdle() {
	if (job) return;
	clear();
	const el = document.createElement("div");
	el.className = "centered idle";
	el.textContent = station ? STATIONS[station].face : "🍪";
	stage.appendChild(el);
}

function slideIn(el) {
	el.classList.add("slide-in");
	belt.classList.add("moving");
	el.addEventListener(
		"animationend",
		() => {
			el.classList.remove("slide-in");
			belt.classList.remove("moving");
		},
		{
			once: true,
		},
	);
}

function slideOut(el, then) {
	el.classList.add("slide-out");
	belt.classList.add("moving");
	el.addEventListener(
		"animationend",
		() => {
			el.remove();
			belt.classList.remove("moving");
			then?.();
		},
		{
			once: true,
		},
	);
}

function startJob() {
	clear();
	({
		mix: mixJob,
		chips: chipsJob,
		sheet: sheetJob,
		plate: plateJob,
	})[job.station]();
}

// ---------- Batter mixing: stir in circles ----------
function mixJob() {
	const wrap = document.createElement("div");
	wrap.className = "centered bowl-wrap";
	wrap.innerHTML = `
<div class="bowl">
  <div class="ing flour"></div><div class="ing egg"></div><div class="ing butter"></div><div class="ing sugar"></div><div class="ing vanilla"></div>
  <div class="batter"></div>
</div>
<svg class="ring" viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="47"/><circle class="fill" cx="50" cy="50" r="47" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg>`;
	stage.appendChild(wrap);
	slideIn(wrap);

	const myJob = job;
	const ings = wrap.querySelectorAll(".ing"),
		batter = wrap.querySelector(".batter"),
		fill = wrap.querySelector(".fill");
	let turned = 0,
		stirred = 0,
		lastAngle = null,
		lastMove = 0,
		finished = false;
	const angleAt = (e) => {
		const r = wrap.getBoundingClientRect();
		return Math.atan2(
			e.clientY - (r.top + r.height / 2),
			e.clientX - (r.left + r.width / 2),
		);
	};

	const move = (e) => {
		if (finished || job !== myJob) return;
		$("spoon").style.left = `${e.clientX}px`;
		$("spoon").style.top = `${e.clientY}px`;
		const a = angleAt(e);
		if (lastAngle !== null) {
			let d = a - lastAngle;
			if (d > Math.PI) d -= 2 * Math.PI;
			if (d < -Math.PI) d += 2 * Math.PI;
			// Count stirring time only while the finger is actually going round (ignore jumps and standing still).
			if (Math.abs(d) > 0.01 && Math.abs(d) < 1.2) {
				turned += Math.abs(d);
				stirred += Math.min(100, e.timeStamp - lastMove);
			}
		}
		lastAngle = a;
		lastMove = e.timeStamp;
		const p = Math.min(1, stirred / STIR_MS);
		fill.setAttribute("stroke-dashoffset", String(100 - p * 100));
		batter.style.opacity = p;
		batter.style.transform = `rotate(${turned * 40}deg)`;
		ings.forEach((ing, i) => {
			ing.style.opacity = 1 - p * 1.1;
			ing.style.translate = `${Math.cos(turned + i) * 6 * p}% ${Math.sin(turned + i) * 6 * p}%`;
		});
		if (p >= 1) {
			finished = true;
			end();
			burstAt(wrap);
			finish();
			setTimeout(() => slideOut(wrap, renderIdle), 250);
		}
	};
	const end = () => {
		document.body.classList.remove("stirring");
		lastAngle = null;
		removeEventListener("pointermove", move);
	};
	stage.onpointerdown = (e) => {
		if (finished || job !== myJob) return;
		document.body.classList.add("stirring");
		lastAngle = angleAt(e);
		lastMove = e.timeStamp;
		addEventListener("pointermove", move);
		addEventListener("pointerup", end, {
			once: true,
		});
		addEventListener("pointercancel", end, {
			once: true,
		});
		move(e);
	};
}

// ---------- Chocolate chips: tap the dotted spots ----------
function chipsJob() {
	const wrap = document.createElement("div");
	wrap.className = "centered chip-cookie";
	wrap.innerHTML = `<div class="cookie dough"></div>`;
	const cookie = wrap.firstElementChild;
	stage.onpointerdown = null;
	stage.appendChild(wrap);
	slideIn(wrap);

	const spots = spreadPoints(CHIPS_PER_COOKIE, 0.33, 0.17);
	let left = spots.length;
	setTimeout(
		() =>
			spots.forEach(([x, y]) => {
				const spot = document.createElement("button");
				spot.className = "spot";
				spot.setAttribute("aria-label", "Add a chocolate chip");
				spot.style.left = `${x * 100}%`;
				spot.style.top = `${y * 100}%`;
				spot.addEventListener("pointerdown", (e) => {
					e.stopPropagation();
					spot.remove();
					const chip = document.createElement("span");
					chip.className = "chip pop";
					chip.style.left = `${x * 100}%`;
					chip.style.top = `${y * 100}%`;
					chip.style.setProperty(
						"--r",
						`${(Math.random() - 0.5) * 60}deg`,
					);
					cookie.appendChild(chip);
					navigator.vibrate?.(8);
					if (--left === 0) {
						burstAt(wrap);
						finish();
						setTimeout(() => slideOut(wrap, renderIdle), 300);
					}
				});
				cookie.appendChild(spot);
			}),
		reduced ? 0 : 500,
	);
}

// ---------- Cookie sheet: drag 4 cookies from the belt onto the sheet ----------
function sheetJob() {
	stage.onpointerdown = null;
	const sheet = document.createElement("div");
	sheet.className = "centered sheet";
	sheet.innerHTML = `<div class="slot"></div><div class="slot"></div><div class="slot"></div><div class="slot"></div>`;
	stage.appendChild(sheet);
	slideIn(sheet);
	let placed = 0;

	const nextCookie = () => {
		const c = document.createElement("div");
		c.className = "centered belt-cookie";
		c.innerHTML = cookieHTML("");
		stage.appendChild(c);
		slideIn(c);
		draggable(c, sheet, () => {
			c.remove();
			const slot = sheet.querySelectorAll(".slot")[placed++];
			slot.innerHTML = cookieHTML("");
			navigator.vibrate?.(10);
			if (placed === 4) {
				burstAt(sheet);
				finish(OVEN_MS);
				if (reduced) setTimeout(() => slideOut(sheet, renderIdle), 300);
				else intoOven(sheet);
			} else nextCookie();
		});
	};
	setTimeout(nextCookie, reduced ? 0 : 300);
}

// An oven rises from below, the full sheet drops into it, it glows, then sinks away.
function intoOven(sheet) {
	const oven = document.createElement("div");
	oven.className = "oven";
	oven.innerHTML = `<div class="oven-window"></div>`;
	stage.appendChild(oven);
	sheet.classList.add("into-oven");
	sheet.addEventListener("animationend", function dropped(e) {
		if (e.target !== sheet) return;
		sheet.removeEventListener("animationend", dropped);
		sheet.remove();
		oven.classList.add("baking");
		oven.addEventListener("animationend", function gone(e) {
			if (e.animationName !== "oven-bake") return;
			oven.removeEventListener("animationend", gone);
			oven.remove();
			renderIdle();
		});
	});
}

// ---------- Plating: drag 4 hot cookies off the sheet onto the plate ----------
function plateJob() {
	stage.onpointerdown = null;
	const sheet = document.createElement("div");
	sheet.className = "centered sheet";
	const plate = document.createElement("div");
	plate.className = "centered plate";
	plate.innerHTML = `<div class="pile"></div>`;
	for (let i = 0; i < 4; i++) {
		const g = document.createElement("div");
		g.className = "grab";
		g.innerHTML =
			cookieHTML("hot") +
			[0, 1, 2]
				.map(
					(k) =>
						`<span class="steam" style="--d:${k * 0.5 + i * 0.2}s">♨️</span>`,
				)
				.join("");
		sheet.appendChild(g);
	}
	stage.append(sheet, plate);
	slideIn(sheet);
	slideIn(plate);

	const PILE = [
		[0, 0],
		[52, 0],
		[0, 52],
		[52, 52],
	];
	let plated = 0;
	sheet.querySelectorAll(".grab").forEach((g) =>
		draggable(g, plate, () => {
			g.style.visibility = "hidden";
			const [x, y] = PILE[plated++];
			const c = document.createElement("div");
			c.innerHTML = cookieHTML("hot");
			const cookie = c.firstElementChild;
			cookie.style.left = `${x}%`;
			cookie.style.top = `${y}%`;
			plate.querySelector(".pile").appendChild(cookie);
			navigator.vibrate?.(10);
			if (plated === 4) {
				burstAt(plate, ["🎅", "✨", "🥛", "⭐"]);
				shout("FOR SANTA!");
				finish();
				setTimeout(() => {
					slideOut(sheet);
					slideOut(plate, renderIdle);
				}, 350);
			}
		}),
	);
}

// ---- Helpers ----
function cookieHTML(kind) {
	const chips = spreadPoints(5, 0.32, 0.2)
		.map(
			([x, y]) =>
				`<span class="chip" style="left:${x * 100}%;top:${y * 100}%;--r:${Math.round((Math.random() - 0.5) * 60)}deg"></span>`,
		)
		.join("");
	return `<div class="cookie ${kind}">${chips}</div>`;
}
// n points inside a circle (radius r around the centre, in 0..1 units), at least `gap` apart.
function spreadPoints(n, r, gap) {
	const pts = [];
	for (let tries = 0; pts.length < n && tries < 500; tries++) {
		const a = Math.random() * Math.PI * 2,
			d = Math.sqrt(Math.random()) * r;
		const p = [0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d];
		if (pts.every(([x, y]) => Math.hypot(x - p[0], y - p[1]) >= gap))
			pts.push(p);
	}
	return pts;
}
// Drag `el` with a finger; drop it on `zone` to call onDrop, anywhere else and it springs back.
function draggable(el, zone, onDrop) {
	el.addEventListener("pointerdown", (e) => {
		if (!job || el.classList.contains("slide-in")) return;
		e.preventDefault();
		el.setPointerCapture(e.pointerId);
		el.classList.remove("snap-back");
		el.classList.add("dragging");
		const sx = e.clientX,
			sy = e.clientY;
		const over = (ev) => {
			const r = zone.getBoundingClientRect();
			return (
				ev.clientX > r.left &&
				ev.clientX < r.right &&
				ev.clientY > r.top &&
				ev.clientY < r.bottom
			);
		};
		const move = (ev) => {
			el.style.translate = `${ev.clientX - sx}px ${ev.clientY - sy}px`;
			zone.classList.toggle("hover", over(ev));
		};
		const up = (ev) => {
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerup", up);
			el.removeEventListener("pointercancel", up);
			el.classList.remove("dragging");
			zone.classList.remove("hover");
			if (ev.type === "pointerup" && over(ev)) {
				el.style.translate = "";
				onDrop();
			} else {
				el.classList.add("snap-back");
				el.style.translate = "";
			}
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", up);
	});
}

function burstAt(el, set = ["✨", "⭐", "🍪", "❄️"]) {
	if (reduced) return;
	const r = el.getBoundingClientRect();
	for (let i = 0; i < 7; i++) {
		const b = document.createElement("span");
		b.className = "burst";
		b.textContent = set[(Math.random() * set.length) | 0];
		const a = Math.random() * Math.PI * 2,
			d = 60 + Math.random() * 90;
		b.style.left = `${r.left + r.width / 2}px`;
		b.style.top = `${r.top + r.height / 2}px`;
		b.style.setProperty("--dx", `${Math.cos(a) * d}px`);
		b.style.setProperty("--dy", `${Math.sin(a) * d}px`);
		b.style.setProperty("--rot", `${(Math.random() - 0.5) * 540}deg`);
		b.addEventListener("animationend", () => b.remove());
		document.body.appendChild(b);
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

// The note line: what to do, or what we're waiting for, plus the clock.
setInterval(() => {
	const n = $("note");
	if (phase === "waiting") {
		n.textContent = "Waiting for the host to start…";
		return;
	}
	if (phase !== "running") {
		n.textContent = "";
		return;
	}
	const secs =
		clockEndsAt === null
			? 0
			: Math.max(0, Math.ceil((clockEndsAt - performance.now()) / 1000));
	const what = waitingFor
		? WAITING_FOR[waitingFor]
		: job && station
			? STATIONS[station].how
			: "";
	n.innerHTML = `${what} <span class="clock">⏱ ${secs}s</span>`;
}, 200);
