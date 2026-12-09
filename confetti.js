// A short burst of confetti from a point on the screen.
const canvas = document.getElementById('confetti');
const g = canvas.getContext('2d');
let pieces = [];
let frame = 0;

function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function burst(x, y, colors) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  resize();
  for (let i = 0; i < 160; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 4 + Math.random() * 9;
    pieces.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 6,
      size: 6 + Math.random() * 7,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.4,
      color: colors[i % colors.length],
      shape: i % 19 === 0 ? 'note' : i % 3 === 0 ? 'dot' : 'rect',
      life: 0,
    });
  }
  if (!frame) frame = requestAnimationFrame(step);
}

function step() {
  g.clearRect(0, 0, innerWidth, innerHeight);
  for (const p of pieces) {
    p.life++;
    p.vy += 0.28;
    p.vx *= 0.985;
    p.vy *= 0.985;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    const alpha = Math.max(0, 1 - p.life / 150);
    g.save();
    g.globalAlpha = alpha;
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    if (p.shape === 'note') {
      g.font = `${p.size * 2.2}px system-ui`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('🎵', 0, 0);
    } else if (p.shape === 'dot') {
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = p.color;
      g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    }
    g.restore();
  }
  pieces = pieces.filter((p) => p.life < 150 && p.y < innerHeight + 40);
  frame = pieces.length ? requestAnimationFrame(step) : 0;
  if (!frame) g.clearRect(0, 0, innerWidth, innerHeight);
}
