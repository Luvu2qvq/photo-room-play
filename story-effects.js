import { sound } from './sound.js';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = document.getElementById('story-transition');
const ctx = canvas.getContext('2d');
const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (n) => n * n * (3 - 2 * n);

function makeParticles(image, width, height, from) {
  const columns = from ? 96 : 128;
  const rows = Math.max(1, Math.round(columns * image.naturalHeight / image.naturalWidth));
  const sample = document.createElement('canvas');
  sample.width = columns;
  sample.height = rows;
  const surface = sample.getContext('2d', { willReadFrequently: true });
  surface.drawImage(image, 0, 0, columns, rows);
  const { data } = surface.getImageData(0, 0, columns, rows);
  const fit = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * fit;
  const h = image.naturalHeight * fit;
  const particles = [];
  for (let i = 0; i < columns * rows; i++) {
    const u = (i % columns + .5) / columns;
    const v = (Math.floor(i / columns) + .5) / rows;
    const angle = Math.random() * Math.PI * 2;
    const spread = (.14 + Math.random() * .46) * Math.min(width, height);
    particles.push({
      x: from ? from.left + u * from.width : (width - w) / 2 + w * u,
      y: from ? from.top + v * from.height : (height - h) / 2 + h * v,
      dx: Math.cos(angle) * spread,
      dy: Math.sin(angle) * spread,
      delay: Math.min(.47, Math.random() * .32 + .24 * (1 - Math.max(Math.abs(u - .5), Math.abs(v - .5)) * 2)),
      bend: (Math.random() - .5) * .64,
      size: .65 + Math.random() * .68,
      color: 'rgb(' + data[i * 4] + ',' + data[i * 4 + 1] + ',' + data[i * 4 + 2] + ')',
    });
  }
  return { particles, size: (from ? from.width : w) / columns };
}

function animate(ms, paint) {
  return new Promise((resolve) => {
    let start;
    function frame(now) {
      start ??= now;
      const t = clamp((now - start) / ms);
      paint(t);
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
}

function paintFrame(cover, field, t, gathering) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = cover;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (field) {
    for (const particle of field.particles) {
      const age = smooth(clamp((t - particle.delay) / .58));
      const drift = gathering ? 1 - age : age;
      const opacity = gathering ? age * clamp((1 - t) / .24) : (1 - age) ** .63 * clamp(t / .10);
      if (opacity <= .02) continue;
      const size = Math.max(.8, field.size * particle.size * (1.28 - .68 * drift));
      const curl = particle.bend * Math.sin(Math.PI * drift);
      ctx.globalAlpha = opacity;
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x + particle.dx * drift - particle.dy * curl - size / 2,
        particle.y + particle.dy * drift + particle.dx * curl - size / 2, size, size * .88);
    }
  }
  ctx.globalAlpha = 1;
}

export async function transitionPhoto(image, prepare) {
  await image.decode();
  const from = image.getBoundingClientRect();
  const width = canvas.width = innerWidth;
  const height = canvas.height = innerHeight;
  const motion = !reducedMotion.matches;
  const outgoing = motion ? makeParticles(image, width, height, from) : null;
  const incoming = motion ? makeParticles(image, width, height) : null;
  canvas.hidden = false;
  try {
    sound.cue('dissolve');
    await animate(motion ? 900 : 280, (t) => {
      if (motion) image.style.opacity = String(1 - smooth(clamp(t / .32)));
      paintFrame(smooth(t), outgoing, t, false);
    });
    canvas.hidden = true;
    await prepare();
    paintFrame(1, incoming, 0, true);
    canvas.hidden = false;
    sound.cue('gather');
    await animate(motion ? 1280 : 420,
      (t) => paintFrame(1 - smooth(clamp((t - .69) / .31)), incoming, t, true));
  } finally {
    image.style.opacity = "";
    canvas.hidden = true;
  }
}

export async function forgetPhoto(image, emptySlot) {
  await image.decode();
  const box = image.getBoundingClientRect();
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const motion = !reducedMotion.matches;
  const particles = motion ? makeParticles(image, canvas.width, canvas.height, box) : null;
  const shards = motion ? makeFragments(box) : [];
  canvas.hidden = false;
  try {
    sound.cue('dissolve', .66);
    await animate(motion ? 900 : 330, (t) => {
      if (motion) image.style.opacity = String(1 - smooth(clamp(t / .32)));
      paintFrame(smooth(t), particles, t, false);
    });
    await new Promise((resolve) => setTimeout(resolve, 1250));
    sound.cue('fracture');
    emptySlot();
    await animate(motion ? 1160 : 440, (t) => {
      paintFrame(1 - smooth(clamp((t - .42) / .58)), null, t, false);
      for (const shard of shards) {
        const drift = t * t;
        const alpha = clamp(t / .13) * (1 - t) ** 1.35;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(box.left + shard.x + shard.dx * t, box.top + shard.y - 28 * t + 390 * drift);
        ctx.rotate(shard.spin * drift);
        ctx.beginPath();
        for (const [x, y] of shard.points) ctx.lineTo(x - shard.x, y - shard.y);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(image, -shard.x, -shard.y, box.width, box.height);
        ctx.restore();
      }
    });
  } finally {
    image.style.opacity = '';
    canvas.hidden = true;
  }
}

function makeFragments(box) {
  const across = 5;
  const down = 4;
  const vertices = Array.from({ length: down + 1 }, (_, row) =>
    Array.from({ length: across + 1 }, (_, col) => [
      (col + (col && col < across ? (Math.random() - .5) * .6 : 0)) * box.width / across,
      (row + (row && row < down ? (Math.random() - .5) * .6 : 0)) * box.height / down,
    ]),
  );
  const fragments = [];
  for (let row = 0; row < down; row++) {
    for (let col = 0; col < across; col++) {
      const a = vertices[row][col];
      const b = vertices[row][col + 1];
      const c = vertices[row + 1][col];
      const d = vertices[row + 1][col + 1];
      for (const points of [[a, b, c], [b, d, c]]) {
        const x = (points[0][0] + points[1][0] + points[2][0]) / 3;
        const y = (points[0][1] + points[1][1] + points[2][1]) / 3;
        fragments.push({
          points, x, y, dx: 1.1 * (x - box.width / 2) + (Math.random() - .5) * 70,
          spin: (Math.random() - .5) * 3,
        });
      }
    }
  }
  return fragments;
}

export async function cutMemory(prepare, caption = '', kind = 'fade') {
  const veil = document.getElementById('story-cut');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  veil.dataset.cut = kind;
  veil.textContent = caption;
  veil.hidden = false;
  try {
    await veil.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reduced ? 100 : kind === 'jump' ? 205 : kind === 'glide' ? 230 : 410, easing: 'ease-in-out', fill: 'forwards',
    }).finished;
    await prepare();
    await veil.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reduced ? 100 : kind === 'jump' ? 560 : kind === 'glide' ? 350 : 515, easing: 'ease-out', fill: 'forwards',
    }).finished;
  } finally {
    veil.hidden = true;
    for (const animation of veil.getAnimations()) animation.cancel();
  }
}