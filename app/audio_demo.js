// audio_demo.js — Howler 2.2.4 playing tiny synthesized WAV effects.
// Balls bounce in a 2D box; every wall hit triggers a pooled 'blip' with a pitch
// mapped from x, rate-limited so the mixer is never flooded.
const { Howl, Howler } = window;

// ---- in-page WAV synthesis: no network requests, so no download manager can grab them ----
function wavDataURI(seconds, fn) {
  const SR = 44100, n = Math.floor(SR * seconds);
  const bytes = new Uint8Array(44 + n * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = fn(t, i);
    v = Math.max(-1, Math.min(1, v));
    dv.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(bin);
}
const URIs = {
  blip: wavDataURI(0.12, (t) => { const f = 440 + 440 * (t / 0.12); return Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 30) * 0.5; }),
  thud: wavDataURI(0.25, (t, i) => { const noise = ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.2; return (Math.sin(2 * Math.PI * 70 * t) + noise) * Math.exp(-t * 14) * 0.7; }),
  pluck: wavDataURI(0.5, (t) => { let s = 0; for (let k = 1; k <= 5; k++) s += Math.sin(2 * Math.PI * 220 * k * t) / k * Math.exp(-t * (4 + k * 3)); return s * 0.35; }),
  chord: wavDataURI(1.0, (t) => { const env = Math.min(1, t * 20) * Math.min(1, (1 - t) * 20); return (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.18 * t) + Math.sin(2 * Math.PI * 329.63 * t)) / 3 * env * 0.5; }),
};

const sounds = {
  blip: new Howl({ src: [URIs.blip], pool: 24, volume: 0.35 }),
  thud: new Howl({ src: [URIs.thud], pool: 8, volume: 0.8 }),
  pluck: new Howl({ src: [URIs.pluck], pool: 8, volume: 0.6 }),
  chord: new Howl({ src: [URIs.chord], loop: true, volume: 0.25 }),
};

const state = { loaded: 0, plays: 0, playsPerSec: 0, usingWebAudio: false, ctx: 'none', limit: 24 };
window.__audioState = () => state;
window.__audioPlay = (name) => sounds[name].play();

let loadedCount = 0;
for (const k of Object.keys(sounds)) {
  sounds[k].on('load', () => { loadedCount++; state.loaded = loadedCount; if (loadedCount === 4) { state.usingWebAudio = !!Howler.usingWebAudio; window.__audioReady = true; } });
  sounds[k].on('loaderror', () => console.error('loaderror', k));
}

for (const b of document.querySelectorAll('button[data-s]')) {
  b.addEventListener('click', () => sounds[b.dataset.s].play());
}
document.getElementById('loop').addEventListener('click', (e) => {
  if (sounds.chord.playing()) { sounds.chord.stop(); e.target.classList.remove('on'); }
  else { sounds.chord.play(); e.target.classList.add('on'); }
});

// ---- 2D bouncing balls -> sound on wall hits ------------------------------
const canvas = document.getElementById('c');
const ctx2 = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const N = 14;
let seed = 1234567;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const balls = [];
for (let i = 0; i < N; i++) balls.push({ x: 100 + rnd() * (W - 200), y: 100 + rnd() * (H - 200), vx: (rnd() - 0.5) * 520, vy: (rnd() - 0.5) * 520, r: 10 + rnd() * 16 });

let playsSince = 0, playsWinT = performance.now();
let limiterCount = 0, limiterT = performance.now();

function ping(x) {
  // rate limit: at most `state.limit` blips per second
  const now = performance.now();
  if (now - limiterT > 1000) { limiterT = now; limiterCount = 0; }
  if (limiterCount >= state.limit) return;
  limiterCount++;
  const id = sounds.blip.play();
  sounds.blip.rate(0.75 + 0.85 * (x / W), id);
  state.plays++; playsSince++;
}

let last = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  state.frames = (state.frames || 0) + 1;

  for (const b of balls) {
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx); ping(b.x); }
    else if (b.x + b.r > W) { b.x = W - b.r; b.vx = -Math.abs(b.vx); ping(b.x); }
    if (b.y - b.r < 0) { b.y = b.r; b.vy = Math.abs(b.vy); }
    else if (b.y + b.r > H) { b.y = H - b.r; b.vy = -Math.abs(b.vy); }
  }

  ctx2.fillStyle = '#05070c'; ctx2.fillRect(0, 0, W, H);
  for (const b of balls) {
    ctx2.beginPath(); ctx2.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx2.fillStyle = '#5b8cff'; ctx2.fill();
  }

  if (now - playsWinT >= 500) {
    state.playsPerSec = Math.round(playsSince * 1000 / (now - playsWinT));
    document.getElementById('stat').innerHTML = 'loaded <b>' + state.loaded + '/4</b> · webAudio <b>' + state.usingWebAudio + '</b> · plays/s <b>' + state.playsPerSec + '</b>';
    playsSince = 0; playsWinT = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);