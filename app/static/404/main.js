document.getElementById("path").textContent = location.pathname;

const canvas = document.getElementById("snow");
const ctx = canvas.getContext("2d");
let flakes = [];
function resize() {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;
  flakes = Array.from({ length: Math.round(innerWidth / 7) }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: (Math.random() * 2.5 + 0.8) * devicePixelRatio,
    v: (Math.random() * 0.8 + 0.4) * devicePixelRatio,
    drift: Math.random() * Math.PI * 2,
  }));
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
