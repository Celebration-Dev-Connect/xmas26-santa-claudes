// Pre-game join screen for the host pages: a QR code to the player page and a live
// count of who has joined each team. Shown until the admin starts the round.
//
//   const lobby = createLobby({ title: "Tug of War", joinUrl: `${SERVER}/` });
//   lobby.update({ red: 3, green: 2 });
//
// Teams default to Team Isaac (red) and Team Noel (green); pass `teams` for others:
//   createLobby({ ..., teams: [{ id: "mix", name: "Batter", face: "🥣", color: "#f8b229" }, ...] })
// A team with `img` shows that photo, cut to a circle, instead of its `face` emoji.
//   lobby.show(true);
import qrcode from "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm";

const CSS = `
.lobby {
  position: fixed; inset: 0; z-index: 20;
  display: none; align-items: center; justify-content: center; gap: 5vw;
  padding: 8vh 5vw 5vh;
  background: radial-gradient(ellipse at top, rgba(95,20,20,.92), rgba(60,6,6,.96) 70%);
  color: #fffdf7; font-family: 'DynaPuff', 'Nunito', sans-serif;
}
.lobby.show { display: flex; }
.lobby .qr-card {
  flex: none; display: flex; flex-direction: column; align-items: center; gap: 1.2vh;
  padding: 2.4vh; border-radius: 28px; background: #fffdf7; color: #12324a;
  box-shadow: 0 0 0 8px #d42426, 0 0 0 14px #fffdf7, 0 0 0 20px #1f9d55, 0 30px 60px rgba(0,0,0,.55);
}
.lobby .qr { width: min(38vh, 34vw); aspect-ratio: 1; }
.lobby .qr svg { width: 100%; height: 100%; display: block; }
.lobby .scan { font-size: clamp(1.15rem, 2.2vw, 2rem); line-height: 1; }
.lobby .url { font-family: 'Nunito', sans-serif; font-size: clamp(.8rem, 1.1vw, 1rem); opacity: .75; max-width: min(38vh, 34vw); word-break: break-all; text-align: center; }
.lobby .side { display: flex; flex-direction: column; gap: 2.4vh; min-width: 0; width: 46vw; }
.lobby h2 {
  margin: 0; font-size: clamp(1.95rem, 4.2vw, 4.25rem); line-height: .95;
  text-shadow: 0 6px 0 #8f1416, 0 0 40px rgba(248,178,41,.5);
}
.lobby .teams { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2vw; }
.lobby .team {
  border-radius: 22px; padding: 1.6vh 1.4vw 1.8vh; background: rgba(0,0,0,.3);
  box-shadow: inset 0 0 0 4px var(--c), 0 0 40px color-mix(in srgb, var(--c) 35%, transparent);
}
.lobby .team .name { font-size: clamp(1rem, 1.9vw, 1.75rem); color: color-mix(in srgb, var(--c) 55%, white); }
.lobby .team-face { width: 1em; height: 1em; border-radius: 50%; object-fit: cover; vertical-align: -0.15em; }
.lobby .team .count { font-size: clamp(2.5rem, 5.8vw, 5.4rem); line-height: 1; font-variant-numeric: tabular-nums; transform-origin: left center; }
.lobby.many .team .count { font-size: clamp(1.75rem, 3.6vw, 3.3rem); }
.lobby.many .team .name { font-size: clamp(0.85rem, 1.4vw, 1.45rem); }
.lobby .team .count.bump { animation: lobby-bump 300ms cubic-bezier(.2,1.8,.4,1); }
@keyframes lobby-bump { 40% { transform: scale(1.35); } }
.lobby .team .joined { font-family: 'Nunito', sans-serif; font-size: clamp(.85rem, 1.2vw, 1.1rem); opacity: .75; }
/* Two fixed rows of 13: room for MAX_FACES and the +N, so the box never grows as players join */
.lobby .crowd { margin-top: .8vh; display: grid; grid-template: repeat(2, 1.3em) / repeat(13, minmax(0, 1fr)); font-size: min(1.1vw, 1.3rem); line-height: 1.3; white-space: nowrap; }
.lobby .crowd span { animation: lobby-pop 400ms cubic-bezier(.2,1.8,.4,1) both; }
.lobby .crowd .more { grid-column: span 2; }
@keyframes lobby-pop { from { transform: scale(0) translateY(20px); } }
.lobby .waiting { font-size: clamp(0.95rem, 1.7vw, 1.6rem); color: #f8b229; animation: lobby-breathe 1.8s ease-in-out infinite; }
@keyframes lobby-breathe { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) {
  .lobby .waiting, .lobby .crowd span, .lobby .team .count.bump { animation: none; }
}
`;

const MAX_FACES = 24;
const TWO_TEAMS = [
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

// A team's icon: its photo cut to a circle if it has one, otherwise its emoji.
function faceEl(team) {
	if (!team.img) return document.createTextNode(team.face);
	const img = document.createElement("img");
	img.className = "team-face";
	img.src = team.img;
	img.alt = "";
	img.style.boxShadow = `0 0 0 0.08em ${team.color}`;
	return img;
}

export function createLobby({ title, joinUrl, teams = TWO_TEAMS }) {
	const style = document.createElement("style");
	style.textContent = CSS;
	document.head.appendChild(style);

	const qr = qrcode(0, "M");
	qr.addData(joinUrl);
	qr.make();

	const el = document.createElement("div");
	el.className = "lobby";
	el.setAttribute("role", "dialog");
	el.setAttribute("aria-label", `Join ${title}`);
	el.innerHTML = `
    <div class="qr-card">
      <div class="qr">${qr.createSvgTag({ cellSize: 8, margin: 1, scalable: true })}</div>
      <div class="scan">📱 Scan to join!</div>
      <div class="url"></div>
    </div>
    <div class="side">
      <h2></h2>
      <div class="teams"></div>
      <div class="waiting">Waiting for the host to start…</div>
    </div>`;
	el.querySelector("h2").textContent = title;
	el.classList.toggle("many", teams.length > 2);
	for (const team of teams) {
		const box = document.createElement("div");
		box.className = "team";
		box.dataset.team = team.id;
		box.style.setProperty("--c", team.color);
		box.innerHTML = `<div class="name"></div><div class="count">0</div><div class="joined">joined</div><div class="crowd"></div>`;
		box.querySelector(".name").replaceChildren(faceEl(team), ` ${team.name}`);
		el.querySelector(".teams").appendChild(box);
	}
	el.querySelector(".url").textContent = joinUrl;
	document.body.appendChild(el);

	const counts = Object.fromEntries(teams.map((t) => [t.id, 0]));
	const TEAM = Object.fromEntries(teams.map((t) => [t.id, t]));

	function setTeam(team, n) {
		const box = el.querySelector(`.team[data-team="${team}"]`);
		const countEl = box.querySelector(".count");
		if (n > counts[team]) {
			countEl.classList.remove("bump");
			void countEl.offsetWidth;
			countEl.classList.add("bump");
		}
		countEl.textContent = n;
		box.querySelector(".joined").textContent =
			n === 1 ? "player joined" : "players joined";

		// One face per player; only new faces animate in.
		const crowd = box.querySelector(".crowd");
		const faces = Math.min(n, MAX_FACES);
		crowd.querySelector(".more")?.remove();
		while (crowd.children.length > faces) crowd.lastElementChild.remove();
		while (crowd.children.length < faces) {
			const face = document.createElement("span");
			face.className = "face";
			face.appendChild(faceEl(TEAM[team]));
			crowd.appendChild(face);
		}
		if (n > MAX_FACES) {
			const more = document.createElement("span");
			more.className = "more";
			more.textContent = `+${n - MAX_FACES}`;
			crowd.appendChild(more);
		}
		counts[team] = n;
	}

	return {
		// counts: { [team id]: number of players }
		update(counts) {
			for (const team of teams) setTeam(team.id, counts[team.id] ?? 0);
		},
		show(visible) {
			el.classList.toggle("show", visible);
		},
	};
}
