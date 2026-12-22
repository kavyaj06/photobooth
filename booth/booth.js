import { shapeCards, stampPath } from '../js/shapes.js';
import { rpc, configured } from '../js/config.js';
import { gradeVintage, gradeMono } from './grade-core.js';
import qrcode from './vendor/qrcode.mjs';

const $ = s => document.querySelector(s);
const video = $('#video');
const DEF = { key: '', n: 4, secs: 3, look: 'vintage', cam: 'auto', camLabel: '', mirror: true, auto: true, nocode: true, l3: '31 · 12 · 2026' };
// built-in iPad/Mac cameras; anything else (a USB webcam or capture card) counts as external
const BUILTIN = /front|back|facetime|built-?in|desk view|ultra wide|telephoto|true ?depth/i;
const LOOKS = ['vintage', 'mono', 'color'];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const C = { maroon: '#6f1718', red: '#991a1e', cream: '#fffbde' };

let S = load(), stream = null, busy = false, made = 0, idleT = null, wake = null, ac = null;
let guest = null;            // result of booth_lookup (or null for classic / no code)
let lastPage = null, lastUrl = null, jobPoll = null;

function load() {
  let s; try { s = { ...DEF, ...JSON.parse(localStorage.getItem('strngrs-booth') || '{}') }; } catch (e) { s = { ...DEF }; }
  if (!LOOKS.includes(s.look)) s.look = 'vintage';           // older saved settings
  if ('facing' in s) { if (!s.cam || s.cam === 'auto') s.cam = s.facing === 'environment' ? 'environment' : 'auto'; delete s.facing; }
  delete s.card;
  return s;
}
function save() { try { localStorage.setItem('strngrs-booth', JSON.stringify(S)); } catch (e) {} }
const wait = ms => new Promise(r => setTimeout(r, ms));
const online = () => configured() && !!S.key;
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3000); };
const assets = {};
Promise.all([loadImg('../assets/gingham.jpg'), loadImg('../assets/star.png')]).then(([g, s]) => { assets.gingham = g; assets.star = s; }).catch(() => {});

/* ---------- screens ---------- */
function screen(id) {
  document.querySelectorAll('.screen').forEach(s => { if (s.id !== 'settings') s.classList.toggle('on', s.id === id); });
  $('#gear').hidden = !(id === 'attract');
}
function idle(ms) { clearTimeout(idleT); if (ms) idleT = setTimeout(home, ms); }
function home() {
  idle(0); if (shutterWait) shutterWait(false); clearInterval(jobPoll); guest = null;
  if (camPending) { camPending = false; startCam(true); }
  $('#attractMeta').textContent = `${S.n} photos · find your match · printed for you`;
  document.querySelectorAll('.mnum').forEach(e => e.textContent = S.n);
  $('#offline').hidden = online();
  resetBooth();
  screen('attract');
}

/* ---------- the booth scene (attract) ---------- */
const scene = $('#scene'), door = $('#door'), hang = $('#hang');
function drawLights() {
  const el = $('#lights'), W = innerWidth, n = Math.max(9, Math.round(W / 64));
  const y = t => 14 + Math.sin(t * Math.PI * 3) ** 2 * 30;
  let d = ''; for (let i = 0; i <= 80; i++) { const t = i / 80; d += (i ? ' L' : 'M') + (t * W).toFixed(1) + ',' + y(t).toFixed(1); }
  el.innerHTML = `<svg viewBox="0 0 ${W} 90" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="#1a120d" stroke-width="1.5"/></svg>` +
    Array.from({ length: n }, (_, i) => { const t = (i + .5) / n; return `<i class="bulb" style="left:${(t * 100).toFixed(2)}%;top:${(y(t) + 3).toFixed(1)}px;animation-delay:${((i * .37) % 2.6).toFixed(2)}s"></i>`; }).join('');
}
function resetBooth() {
  scene.getAnimations().forEach(a => a.cancel());
  $('#lights').getAnimations().forEach(a => a.cancel());
  $('.film').getAnimations().forEach(a => a.cancel());
  door.querySelectorAll('.curtain-hang.half').forEach(h => h.remove());
  hang.style.display = '';
  const b = $('#begin'); b.getAnimations().forEach(a => a.cancel());
}
// Start → the curtain sweeps open, we zoom into the booth until its little screen is exactly the real camera screen
async function enterBooth() {
  resetBooth();
  screen('attract'); $('#gear').hidden = true;
  await wait(500);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { swapToStage(); return; }
  $('#begin').animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.85)' }], { duration: 220, fill: 'forwards' });
  // split the curtain into two halves that gather to the sides
  const halves = ['left', 'right'].map(side => {
    const half = hang.cloneNode(true);
    half.removeAttribute('id'); half.querySelector('.begin')?.remove(); half.classList.add('half');
    const f = half.querySelector('filter'), r = half.querySelector('rect[filter]');
    if (f && r) { f.id = 'velvet-' + side; r.setAttribute('filter', `url(#velvet-${side})`); }
    half.style.clipPath = side === 'left' ? 'inset(0 50% 0 0)' : 'inset(0 0 0 50%)';
    half.style.transformOrigin = side === 'left' ? '0% 50%' : '100% 50%';
    hang.after(half); return half;
  });
  hang.style.display = 'none';
  swoosh();
  const open = halves.map(h => h.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(.3)', offset: .85 }, { transform: 'scaleX(.34)' }],
    { duration: 900, delay: 140, easing: 'cubic-bezier(.5,0,.25,1)', fill: 'forwards' }));
  // zoom: the booth's mini screen grows until it sits exactly on the real camera screen
  const mini = $('#miniScreen').getBoundingClientRect(), sr = scene.getBoundingClientRect(), cam = $('.cam').getBoundingClientRect();
  const fx = mini.left + mini.width / 2, fy = mini.top + mini.height / 2, tx = cam.left + cam.width / 2, ty = cam.top + cam.height / 2;
  const k = cam.height / mini.height;
  scene.style.transformOrigin = `${fx - sr.left}px ${fy - sr.top}px`;
  const zoom = scene.animate([
    { transform: 'translate(0,0) scale(1)', filter: 'sepia(.18) saturate(.88) contrast(1.04)' },
    { transform: `translate(${(tx - fx) * .25}px, ${(ty - fy) * .25}px) scale(1.25)`, offset: .3 },
    { transform: `translate(${tx - fx}px, ${ty - fy}px) scale(${k})`, filter: 'sepia(0) saturate(1) contrast(1)' },
  ], { duration: 1500, delay: 900, easing: 'cubic-bezier(.6,0,.35,1)', fill: 'forwards' });
  $('#lights').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, delay: 600, fill: 'forwards' });
  await Promise.all([zoom.finished, ...open.map(a => a.finished)]).catch(() => {});
  swapToStage();
}
// instant swap: the zoomed mini screen and the real screen are in the same place, so nobody sees a cut
function swapToStage() {
  const st = $('#stage'), at = $('#attract');
  // stage appears at once on top; the zoomed booth room dissolves underneath it
  st.classList.add('instant'); st.style.zIndex = 3;
  screen('stage');
  requestAnimationFrame(() => requestAnimationFrame(() => st.classList.remove('instant')));
  setTimeout(() => { st.style.zIndex = ''; if (!at.classList.contains('on')) resetBooth(); }, 600);
  // fade in the bits around the screen
  ['#mini', '#stage .logo', '#controls'].forEach(s => $(s).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 100, fill: 'backwards' }));
}
// soft curtain swoosh: filtered noise sweeping up then down
function swoosh() {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const t = ac.currentTime, len = ac.sampleRate, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf; f.type = 'bandpass'; f.Q.value = .7;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2200, t + .45); f.frequency.exponentialRampToValueAtTime(600, t + .95);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.12, t + .25); g.gain.linearRampToValueAtTime(0, t + 1);
    src.connect(f).connect(g).connect(ac.destination); src.start(t); src.stop(t + 1);
  } catch (e) {}
}
addEventListener('resize', drawLights);



/* ---------- camera ---------- */
// S.cam: 'auto' (an external camera if one is plugged in, else the front camera),
// 'user' / 'environment' (built-in front / back), or a specific deviceId.
let camPending = false, camLabel = '';
const videoInputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
async function camConstraint() {
  if (S.cam === 'user' || S.cam === 'environment') return { facingMode: S.cam };
  const devs = await videoInputs().catch(() => []);
  if (S.cam !== 'auto') {
    if (devs.some(d => d.deviceId === S.cam)) return { deviceId: { exact: S.cam } };
    // Safari can hand out a new id for the same camera: find it again by its name
    const same = S.camLabel && devs.find(d => d.label === S.camLabel);
    if (same) { S.cam = same.deviceId; save(); return { deviceId: { exact: same.deviceId } }; }
    toast((S.camLabel || 'that camera') + ' isn\'t connected, using auto');
  }
  const ext = devs.find(d => d.label && !BUILTIN.test(d.label));
  return ext ? { deviceId: { exact: ext.deviceId } } : { facingMode: 'user' };
}
async function startCam(announce) {
  if (stream) stream.getTracks().forEach(t => t.stop());
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
    return camErr('The camera only works when this page is opened from an https:// link in Safari (for example your GitHub Pages link).');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(await camConstraint()), width: { ideal: 1920 }, height: { ideal: 1440 } } });
    // camera names are only visible after permission: on the very first start, look again for an external one
    if (S.cam === 'auto' && !startCam.looked) {
      startCam.looked = true;
      const ext = (await videoInputs()).find(d => d.label && !BUILTIN.test(d.label));
      const cur = stream.getVideoTracks()[0].getSettings().deviceId;
      if (ext && ext.deviceId !== cur) return startCam(true);
    }
    const track = stream.getVideoTracks()[0];
    camLabel = track.label || 'camera';
    // a cable knocked loose doesn't always fire devicechange: restart when the track dies
    track.addEventListener('ended', () => { if (stream && stream.getVideoTracks()[0] === track) { if (busy) camPending = true; else startCam(true); } });
    video.srcObject = stream;
    $('#peek').srcObject = stream; $('#peek').play().catch(() => {});
    $('#peek').style.transform = S.mirror ? 'scaleX(-1)' : 'none';
    await video.play().catch(() => {});
    if (announce || !startCam.said) toast('using ' + camLabel);
    startCam.said = true;
    if ($('#err').classList.contains('on')) home();
  } catch (e) {
    camErr(e && e.name === 'NotAllowedError'
      ? 'Camera permission was blocked. On the iPad go to Settings → Apps → Safari → Camera → Allow, then tap try again.'
      : 'Could not start the camera (' + (e && e.name || 'error') + '). Check the camera cable, close other apps using the camera and tap try again.');
  }
}
// a camera plugged in or pulled out: switch in auto mode (never mid-shoot)
let devT = null;
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => {
  clearTimeout(devT); devT = setTimeout(() => {
    const live = stream && stream.active && stream.getVideoTracks().some(t => t.readyState === 'live');
    if (S.cam !== 'auto' && live) return;
    if (busy) camPending = true; else startCam(true);
  }, 600);
});
function camErr(msg) { $('#errMsg').textContent = msg; screen('err'); }
function applyLook() {
  video.style.transform = S.mirror ? 'scaleX(-1)' : 'none';
  video.style.filter = 'none';
  $('#peek').style.transform = S.mirror ? 'scaleX(-1)' : 'none';
}

/* ---------- sound + wake ---------- */
function beep(f = 880, d = .12, v = .25) {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = f; g.gain.setValueAtTime(v, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d);
    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
  } catch (e) {}
}
async function keepAwake() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); if (!stream || !stream.active) startCam(); } });

/* ---------- keypad ---------- */
let code = '';
$('#keys').innerHTML = ALPHABET.split('').map(c => `<button type="button" data-k="${c}">${c}</button>`).join('');
function paintSlots() {
  [...$('#slots').children].forEach((s, i) => { s.textContent = code[i] || ''; s.classList.toggle('f', !!code[i]); s.classList.toggle('cur', i === code.length); });
}
function openKeypad() {
  code = ''; paintSlots(); kmsg('it\'s on your strngrs ticket');
  $('#nocode').hidden = !S.nocode;
  screen('keypad'); idle(60000); beep(600, .01, .01);
}
function kmsg(t, bad) { const m = $('#kmsg'); m.textContent = t; m.classList.toggle('bad', !!bad); }
$('#keys').addEventListener('click', e => {
  const k = e.target.closest('button'); if (!k || code.length >= 4 || busy) return;
  code += k.dataset.k; paintSlots(); beep(900, .04, .08); idle(60000);
  if (code.length === 4) lookup();
});
$('#kdel').addEventListener('click', () => { code = code.slice(0, -1); paintSlots(); kmsg('it\'s on your strngrs ticket'); });
$('#kback').addEventListener('click', home);
$('#nocode').addEventListener('click', () => { guest = null; session(true); });
$('#modeMatch').addEventListener('click', openKeypad);
$('#modeClassic').addEventListener('click', () => { guest = null; session(true); });
$('#modeBack').addEventListener('click', home);

async function lookup() {
  if (!online()) { kmsg('booth isn\'t connected. staff: hold ⚙', true); return; }
  busy = true; kmsg('finding you…');
  try {
    guest = await rpc('booth_lookup', { p_key: S.key, p_code: code });
    busy = false;
    startShoot();
  } catch (e) {
    busy = false;
    const card = $('.kp'); card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
    beep(220, .2, .2);
    if (/not found/i.test(e.message)) kmsg('hmm, we can\'t find that code. try again?', true);
    else if (/booth key/i.test(e.message)) kmsg('booth key is wrong. staff: hold ⚙', true);
    else kmsg('no connection right now. try again, or shoot without a code', true), ($('#nocode').hidden = false);
    code = ''; setTimeout(paintSlots, 450);
  }
}

/* ---------- capture (from the original booth) ---------- */
// raw 4:3 frame from the camera (mirrored like the preview)
function grab() {
  const vw = video.videoWidth, vh = video.videoHeight;
  let sw = vw, sh = vw * 3 / 4;
  if (sh > vh) { sh = vh; sw = vh * 4 / 3; }
  const sx = (vw - sw) / 2, sy = (vh - sh) / 2;
  const W = Math.min(800, Math.round(sw)), H = Math.round(W * 3 / 4);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (S.mirror) { x.translate(W, 0); x.scale(-1, 1); }
  x.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
  return c;
}

// the "booth film" look runs in a worker so nothing on screen stutters
let worker = null, jobN = 0; const jobs = new Map();
try {
  worker = new Worker(new URL('./grade-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = e => { const f = jobs.get(e.data.id); jobs.delete(e.data.id); f && f(e.data.buf); };
  worker.onerror = () => { worker = null; jobs.forEach(f => f(null)); jobs.clear(); };
} catch (e) { worker = null; }
function gradeOffThread(img) {
  const seed = Math.random();
  if (!worker) { gradeVintage(img.data, img.width, img.height, seed); return Promise.resolve(img); }
  return new Promise(ok => {
    const id = ++jobN, copy = new Uint8ClampedArray(img.data);
    jobs.set(id, buf => { if (buf) ok(new ImageData(new Uint8ClampedArray(buf), img.width, img.height)); else { gradeVintage(img.data, img.width, img.height, seed); ok(img); } });
    worker.postMessage({ id, w: img.width, h: img.height, buf: copy.buffer, seed }, [copy.buffer]);
  });
}
const rnd = (a, b) => a + Math.random() * (b - a);
async function develop(raw) {
  const W = raw.width, H = raw.height;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(raw, 0, 0);
  if (S.look === 'color') return c;
  const img = x.getImageData(0, 0, W, H);
  if (S.look === 'mono') { gradeMono(img.data); x.putImageData(img, 0, 0); return c; }
  x.putImageData(await gradeOffThread(img), 0, 0);
  // dust specks and the odd hairline scratch
  for (let k = 0, n = 6 + Math.random() * 10; k < n; k++) {
    x.fillStyle = Math.random() < .75 ? 'rgba(240,234,220,.75)' : 'rgba(10,8,6,.6)';
    x.beginPath(); x.arc(rnd(0, W), rnd(0, H), rnd(.4, 1.4), 0, Math.PI * 2); x.fill();
  }
  x.lineWidth = .8;
  for (let k = 0, n = Math.random() < .6 ? 1 + Math.floor(Math.random() * 2) : 0; k < n; k++) {
    x.strokeStyle = `rgba(238,232,218,${rnd(.25, .5)})`;
    const hx = rnd(0, W), hy = rnd(0, H);
    x.beginPath(); x.moveTo(hx, hy);
    x.bezierCurveTo(hx + rnd(-30, 30), hy + rnd(-30, 30), hx + rnd(-50, 50), hy + rnd(-50, 50), hx + rnd(-60, 60), hy + rnd(-60, 60));
    x.stroke();
  }
  return c;
}

/* ---------- print layout ---------- */
const F = (w, s) => `${w} ${s}px Raleway, "Helvetica Neue", Arial, sans-serif`;
function fitText(x, t, w, s, maxW) { x.font = F(w, s); while (x.measureText(t).width > maxW && s > 12) { s -= 2; x.font = F(w, s); } return s; }

// ---- strip template: aged booth paper, rough black frames, typewriter stamp ----
const STRIP_W = 600, STRIP_H = 1800, SIDE = 36, TOP = 36, GAP = 24;
const INK = 'rgba(70,18,20,.92)';                                  // strngrs maroon stamp ink
const TYPE = (s) => `700 ${s}px "Courier Prime", "Courier New", monospace`;
function roughRect(x, l, t, w, h, amp, step = 16) {
  const j = () => (Math.random() - .5) * amp;
  x.beginPath(); x.moveTo(l + j(), t + j());
  for (let p = step; p < w; p += step) x.lineTo(l + p, t + j());
  x.lineTo(l + w + j(), t + j());
  for (let p = step; p < h; p += step) x.lineTo(l + w + j(), t + p);
  x.lineTo(l + w + j(), t + h + j());
  for (let p = w - step; p > 0; p -= step) x.lineTo(l + p, t + h + j());
  x.lineTo(l + j(), t + h + j());
  for (let p = h - step; p > 0; p -= step) x.lineTo(l + j(), t + p);
  x.closePath();
}
let paperTile = null;
function paper(x) {
  if (!paperTile) {
    paperTile = document.createElement('canvas'); paperTile.width = paperTile.height = 160;
    const px = paperTile.getContext('2d'), id = px.createImageData(160, 160);
    for (let i = 0; i < id.data.length; i += 4) { const n = 229 + (Math.random() - .5) * 14; id.data[i] = n + 5; id.data[i + 1] = n; id.data[i + 2] = n - 14; id.data[i + 3] = 255; }
    px.putImageData(id, 0, 0);
  }
  return x.createPattern(paperTile, 'repeat');
}
function paperSheet() {
  const c = document.createElement('canvas'); c.width = STRIP_W; c.height = STRIP_H;
  const x = c.getContext('2d');
  roughRect(x, 3, 3, STRIP_W - 6, STRIP_H - 6, 2.5, 12);
  x.save(); x.clip();
  x.fillStyle = paper(x); x.fillRect(0, 0, STRIP_W, STRIP_H);
  const age = x.createRadialGradient(STRIP_W / 2, STRIP_H / 2, STRIP_W * .3, STRIP_W / 2, STRIP_H / 2, STRIP_H * .75);
  age.addColorStop(0, 'rgba(120,90,50,0)'); age.addColorStop(1, 'rgba(120,90,50,.14)');
  x.fillStyle = age; x.fillRect(0, 0, STRIP_W, STRIP_H);
  return { c, x };
}
function stamp(x, text, y, size, spacing = 3, maxW = STRIP_W - 60) {
  x.save(); x.translate(STRIP_W / 2, y); x.rotate(rnd(-.012, .012));
  x.font = TYPE(size); if ('letterSpacing' in x) x.letterSpacing = spacing + 'px';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = INK;
  x.fillText(text, 0, 0, maxW);
  x.restore();
}
const up = s => String(s || '').toUpperCase();

// one 2×6 strip: photos in rough black frames + strngrs stamp
async function buildStrip(shots, who) {
  await document.fonts.load(TYPE(28)).catch(() => {});
  const lines = [];
  if (who.forName) {             // the wall copy, left for their match
    lines.push([`FOR ${up(who.forName)} · #${who.forCode}`, 28]);
    lines.push([['FROM ' + up(who.name), who.ig && '@' + who.ig, 'STRNGRS'].filter(Boolean).join(' · '), 20]);
  } else {
    if (who.matchName) lines.push([`${up(who.name)} × ${up(who.matchName)} · ${who.score}%`, 28]);
    else if (who.name) lines.push([up(who.name), 28]);
    lines.push([['STRNGRS', S.l3, who.ig && '@' + who.ig].filter(Boolean).join(' · '), 20]);
  }
  const BOTTOM = 70 + lines.length * 40;
  const FW = STRIP_W - SIDE * 2, FH = Math.floor((STRIP_H - TOP - BOTTOM - GAP * (shots.length - 1)) / shots.length);
  const { c, x } = paperSheet();
  shots.forEach((ph, row) => {
    const fy = TOP + row * (FH + GAP);
    x.save();
    x.translate(SIDE + FW / 2 + rnd(-1.5, 1.5), fy + FH / 2 + rnd(-1.5, 1.5)); x.rotate(rnd(-.004, .004));
    x.fillStyle = '#16120f'; roughRect(x, -FW / 2 - 4, -FH / 2 - 4, FW + 8, FH + 8, 2, 10); x.fill();
    // cover-fit the 4:3 photo into the frame
    const pw = FW - 4, ph2 = FH - 4, r = Math.max(pw / ph.width, ph2 / ph.height), sw = pw / r, sh = ph2 / r;
    x.drawImage(ph, (ph.width - sw) / 2, (ph.height - sh) / 2, sw, sh, -FW / 2 + 2, -FH / 2 + 2, pw, ph2);
    x.restore();
  });
  const top = STRIP_H - BOTTOM, step = BOTTOM / (lines.length + 1);
  lines.forEach(([t, sz], i) => stamp(x, t, top + step * (i + 1) + 2, sz, sz > 24 ? 3 : 2));
  x.restore();
  return c;
}

// 4×6 page (1200×1800), cut in half: your strip | the wall copy for your match (or a second copy)
function buildPage(left, right) {
  const page = document.createElement('canvas'); page.width = 1200; page.height = 1800;
  const p = page.getContext('2d');
  p.drawImage(left, 0, 0); p.drawImage(right, 600, 0);
  p.strokeStyle = '#999'; p.lineWidth = 2;
  p.beginPath(); p.moveTo(600, 0); p.lineTo(600, 16); p.moveTo(600, 1784); p.lineTo(600, 1800); p.stroke();
  return page;
}
const b64 = (canvas, q = .9) => canvas.toDataURL('image/jpeg', q).split(',')[1];

/* ---------- session ---------- */
async function countdown(n) {
  const box = $('#count'), num = $('#num');
  box.hidden = false;
  for (let sec = n; sec > 0; sec--) {
    num.textContent = sec; num.classList.remove('go'); void num.offsetWidth; num.classList.add('go');
    beep(sec === 1 ? 1100 : 700, .15);
    await wait(1000);
  }
  box.hidden = true; num.classList.remove('go');
}
let recT = null;
function rec(on) {
  clearInterval(recT); $('#rec').classList.toggle('on', on);
  if (!on) return;
  const t0 = Date.now(), el = $('#recT');
  const tick = () => { const s = Math.floor((Date.now() - t0) / 1000); el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  tick(); recT = setInterval(tick, 500);
}
// the shot pops up over the live view in a black print border (stays ~1.6 s while the next
// countdown runs on top), then drops into its slot on the mini strip
let popT = 0;
function showShot(c, slot) {
  const pop = $('#shotpop'), pc = pop.firstElementChild;
  pc.getContext('2d').drawImage(c, 0, 0, pc.width, pc.height);
  clearTimeout(popT); pop.getAnimations().forEach(a => a.cancel());
  pop.hidden = false;
  pop.animate([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 140, easing: 'cubic-bezier(.33,1,.68,1)' });
  popT = setTimeout(() => {
    pop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }).finished.then(() => hideShot(), () => {});
  }, 1480);
  const m = document.createElement('canvas'); m.width = 300; m.height = 225; m.getContext('2d').drawImage(c, 0, 0, 300, 225);
  slot.appendChild(m); m.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 1500, fill: 'backwards' });
}
function hideShot() { clearTimeout(popT); const p = $('#shotpop'); p.getAnimations().forEach(a => a.cancel()); p.hidden = true; }
// the shutter button: the countdown starts only when the guest presses it
let shutterWait = null;
function waitShutter() {
  const ctl = $('#controls'), b = $('#shoot');
  ctl.classList.remove('busy'); b.disabled = false;
  idle(90000);
  return new Promise(res => {
    shutterWait = ok => { shutterWait = null; b.onclick = null; ctl.classList.add('busy'); b.disabled = true; res(ok); };
    b.onclick = () => { idle(0); shutterWait(true); };
  });
}
function flash() { const f = $('#flash'); f.classList.add('on'); beep(1700, .06, .3); setTimeout(() => beep(1200, .08, .2), 70); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on'))); }

async function startShoot() {
  if (guest) {
    $('#hiName').textContent = guest.name.toLowerCase();
    screen('hello'); idle(0); await wait(2200);
  }
  session(true);
}

async function session(enter) {
  if (busy) return;
  if (!video.videoWidth) { await startCam(); if (!video.videoWidth) return; }
  busy = true; keepAwake(); idle(0);
  const mini = $('#mini'); mini.innerHTML = ''; for (let i = 0; i < S.n; i++) mini.appendChild(document.createElement('div'));
  if (enter) await enterBooth(); else screen('stage');
  const shots = [], info = $('#shotInfo');
  hideShot(); info.textContent = '';
  try {
    if (!(await waitShutter())) return;
    rec(true);
    for (let i = 0; i < S.n; i++) {
      info.textContent = `photo ${i + 1} of ${S.n}`;
      await countdown(+S.secs);
      flash();
      const dev = develop(grab()); shots.push(dev);
      const slot = mini.children[i];
      dev.then(c => showShot(c, slot));
      await wait(450);
    }
    await shots[S.n - 1]; await wait(900);
    info.textContent = ''; rec(false);
    await finish(await Promise.all(shots));
  } catch (e) {
    console.error(e); toast('something went wrong, please try again'); home();
  } finally { busy = false; rec(false); hideShot(); }
}

async function finish(shots) {
  const m = guest && guest.match;
  const mine = await buildStrip(shots, { name: guest && guest.name, ig: guest && guest.ig, matchName: m && m.name, score: m && m.score });
  const dc = $('#devCanvas'); dc.getContext('2d').drawImage(mine, 0, 0);
  dc.style.transform = 'translateY(-100%)';
  screen('developing');
  const n = shots.length, frames = [{ transform: 'translateY(-100%)', filter: 'brightness(1.8) contrast(.4)' }];
  for (let i = 1; i <= n; i++) {
    const y = -100 + (100 * i / (n + 1));
    frames.push({ transform: `translateY(${y}%)`, offset: (i - .5) / (n + 1) }, { transform: `translateY(${y}%)`, offset: i / (n + 1) });
  }
  frames.push({ transform: 'translateY(0%)', filter: 'none' });
  const devDone = dc.animate(frames, { duration: 900 * (n + 1) + 400, easing: 'ease-in-out', fill: 'forwards', delay: 450 }).finished.then(() => wait(700));
  const buzz = setInterval(() => beep(140 + Math.random() * 30, .08, .03), 180);
  devDone.then(() => clearInterval(buzz));

  // their match may have shot while we were posing
  if (m && !m.shot && online()) {
    try { const again = await rpc('booth_lookup', { p_key: S.key, p_code: guest.code }); if (again.match && again.match.code === m.code) m.shot = again.match.shot; } catch (e) {}
  }
  // every sheet is two strips: matched guests leave the second one on the wall for their match
  const right = m ? await buildStrip(shots, { name: guest.name, ig: guest.ig, forName: m.name, forCode: m.code, score: m.score }) : mine;
  lastPage = buildPage(mine, right);
  const blob = await new Promise(r => lastPage.toBlob(r, 'image/jpeg', .92));
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(blob);
  $('#out').src = lastUrl; $('#printImg').src = lastUrl;
  made++; $('#made').textContent = made;
  // they've shot: this is what tells their match (and the notify page) that a strip is on the wall
  if (guest && online()) rpc('booth_shot', { p_key: S.key, p_code: guest.code }).catch(e => console.warn('booth_shot', e));
  await devDone;
  reveal(m);
  queuePrint();
}
function showSayHi(text) { $('#gnText').textContent = text; $('#qr').innerHTML = qrSvg(sayHiUrl(guest.code)); $('#getNote').hidden = false; }
const sayHiUrl = code => 'https://ig.me/m/strngrs.booth?text=' + encodeURIComponent(`hi strngrs! my code is ${code} ✦`);
function qrSvg(url, cell = 4) { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag(cell, 2); }

async function reveal(m) {
  $('#tease').classList.remove('on'); $('#matchCard').classList.remove('on');
  $('#airprint').hidden = true; $('#letter').hidden = true; $('#wallMsg').hidden = true; $('#getNote').hidden = true;
  $('#nextQ').hidden = true; $('#nextThanks').hidden = true; $('#matchCard').hidden = false;
  $('#nextQ').querySelectorAll('button').forEach(b => b.disabled = false);
  screen('reveal'); idle(90000);
  if (!m) {
    $('#matchCard').hidden = true;
    if (!guest) { $('#tease').textContent = 'two strips: one for you, one for someone ✦'; $('#tease').classList.add('on'); return; }
    // nobody compatible, or everyone compatible is already paired: they carry over to the next event
    $('#tease').textContent = 'no stranger for you tonight… you\'re first in line for the next strngrs ✦';
    $('#tease').classList.add('on');
    await wait(900);
    $('#nextQ').hidden = false;
    return;
  }
  $('#tease').textContent = 'somewhere between strangers & something more…';
  await wait(200); $('#tease').classList.add('on');
  await wait(1400);
  const nm = m.name.toLowerCase();
  $('#mName').textContent = nm;
  $('#mNote').innerHTML = m.ig ? `find them at <b>@${m.ig}</b>` : '';
  if (m.note) { $('#lFrom').textContent = nm; $('#lText').textContent = m.note; $('#letter').hidden = false; }
  $('#wallMsg').innerHTML = m.shot
    ? `<b>${nm} left a strip for you on the wall.</b> grab it, and pin your second strip for them.`
    : `<b>pin your second strip on the wall for ${nm}.</b> when they come, they'll leave one for you.`;
  $('#wallMsg').hidden = false;
  if (!m.shot) showSayHi("scan to say hi on instagram, and we'll let you know when their strip is on the wall");
  $('#matchCard').classList.add('on'); beep(880, .12, .15); setTimeout(() => beep(1320, .2, .15), 140);
  const el = $('#mScore'), t0 = performance.now();
  const tick = (t) => { const k = Math.min(1, (t - t0) / 1200); el.textContent = Math.round(m.score * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
// "would you like to take part in our next strngrs event?"
$('#nextQ').addEventListener('click', async e => {
  const b = e.target.closest('button[data-yes]'); if (!b || !guest) return;
  const yes = b.dataset.yes === '1'; idle(90000);
  $('#nextQ').querySelectorAll('button').forEach(x => x.disabled = true);
  try { if (online()) await rpc('booth_next_event', { p_key: S.key, p_code: guest.code, p_yes: yes }); } catch (err) { console.warn('next_event', err); }
  const t = $('#nextThanks');
  t.textContent = yes ? 'lovely. you\'re on the list for the next one 🖤' : 'no worries. enjoy the night ✦';
  if (yes) showSayHi("scan to say hi on instagram, and we'll message you about the next strngrs");
  t.hidden = false;
});

/* ---------- printing ---------- */
const status = (t) => { $('#pstatus').textContent = t; };
async function queuePrint() {
  clearInterval(jobPoll);
  if (!(S.auto && online())) { status('tap “print with AirPrint” to print'); $('#airprint').hidden = false; return; }
  status('sending to the printer…');
  try {
    const id = await rpc('booth_print', { p_key: S.key, p_code: guest ? guest.code : null, p_jpeg: b64(lastPage, .92) });
    status('printing… your strip will pop out in a moment');
    const t0 = Date.now();
    jobPoll = setInterval(async () => {
      try {
        const j = await rpc('booth_job', { p_key: S.key, p_id: id });
        if (j.status === 'printed') { clearInterval(jobPoll); status('printed ✓ grab your strip from the printer'); }
        else if (j.status === 'failed') { clearInterval(jobPoll); status('printer hiccup, a staff member will help'); $('#airprint').hidden = false; }
        else if (Date.now() - t0 > 60000 && j.status === 'queued') status('still waiting for the printer… (staff: is the Mac agent running?)');
      } catch (e) {}
      if (Date.now() - t0 > 180000) clearInterval(jobPoll);
    }, 2000);
  } catch (e) {
    status('couldn\'t reach the printer queue'); $('#airprint').hidden = false;
  }
}
function airPrint() { idle(90000); try { window.print(); } catch (e) {} }

$('#done').addEventListener('click', home);
$('#retake').addEventListener('click', () => { clearInterval(jobPoll); session(false); });
$('#airprint').addEventListener('click', airPrint);
$('#begin').addEventListener('click', () => { keepAwake(); if (online()) { screen('mode'); idle(60000); } else { guest = null; session(true); } });
$('#retryCam').addEventListener('click', () => startCam());

/* ---------- settings ---------- */
const FIELDS = ['key', 'n', 'secs', 'look', 'cam', 'l3'];
async function fillCams() {
  const sel = $('#s_cam');
  sel.querySelectorAll('option.dev').forEach(o => o.remove());
  const devs = await videoInputs().catch(() => []);
  devs.forEach((d, i) => { const o = document.createElement('option'); o.className = 'dev'; o.value = d.deviceId; o.dataset.label = d.label; o.textContent = (d.label || 'Camera ' + (i + 1)) + (d.label && !BUILTIN.test(d.label) ? ' (external)' : ''); sel.appendChild(o); });
  sel.value = S.cam; if (sel.value !== S.cam) sel.value = 'auto';
  const st = stream && stream.getVideoTracks()[0] ? stream.getVideoTracks()[0].getSettings() : {};
  $('#camName').textContent = camLabel ? '· now: ' + camLabel + (st.width ? ' · ' + st.width + '×' + st.height : '') : '';
}
function openSettings() {
  FIELDS.forEach(k => { if (k !== 'cam') $('#s_' + k).value = S[k]; });
  fillCams();
  const nu = new URL('notify.html', location.href).href;
  $('#notifyLink').href = nu; $('#notifyQr').innerHTML = qrSvg(nu, 3);
  $('#s_mirror').checked = !!S.mirror; $('#s_auto').checked = !!S.auto; $('#s_nocode').checked = !!S.nocode;
  $('#settings').classList.add('on');
}
const closeSettings = () => $('#settings').classList.remove('on');
$('#sform').addEventListener('submit', e => {
  e.preventDefault();
  const oldCam = S.cam;
  FIELDS.forEach(k => S[k] = $('#s_' + k).value.trim ? $('#s_' + k).value.trim() : $('#s_' + k).value);
  S.n = +S.n; S.secs = +S.secs;
  const camOpt = $('#s_cam').selectedOptions[0]; S.camLabel = camOpt && camOpt.dataset.label || '';
  S.mirror = $('#s_mirror').checked; S.auto = $('#s_auto').checked; S.nocode = $('#s_nocode').checked;
  save(); applyLook(); closeSettings(); home();
  if (S.cam !== oldCam) startCam(true);
});
$('#cancelS').addEventListener('click', closeSettings);
$('#testKey').addEventListener('click', async () => {
  const conn = $('#conn');
  if (!configured()) { conn.textContent = 'js/config.js not filled in'; return; }
  conn.textContent = 'testing…';
  try { await rpc('booth_ping', { p_key: $('#s_key').value.trim() }); conn.textContent = 'connected ✓'; }
  catch (e) { conn.textContent = /booth key/i.test(e.message) ? 'wrong booth key' : 'no connection'; }
});
$('#fs').addEventListener('click', () => { const d = document.documentElement; try { (d.requestFullscreen || d.webkitRequestFullscreen).call(d); } catch (e) {} });
$('#testPrint').addEventListener('click', async () => {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 720;
  const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 1080, 720);
  g.addColorStop(0, '#222'); g.addColorStop(1, '#ddd'); x.fillStyle = g; x.fillRect(0, 0, 1080, 720);
  x.fillStyle = '#fff'; x.font = F(800, 120); x.textAlign = 'center'; x.fillText('TEST', 540, 400);
  guest = { code: null, name: 'test', ig: null, match: { code: 'K7MX', name: 'someone', score: 91, ig: 'strngrs.booth', note: 'this is what a note from your match looks like ✦', shot: false } };
  closeSettings();
  const shots = Array(S.n).fill(c);
  const mine = await buildStrip(shots, { name: 'test', matchName: 'someone', score: 91 });
  lastPage = buildPage(mine, await buildStrip(shots, { name: 'test', forName: 'someone', forCode: 'K7MX', score: 91 }));
  const blob = await new Promise(r => lastPage.toBlob(r, 'image/jpeg', .92));
  if (lastUrl) URL.revokeObjectURL(lastUrl); lastUrl = URL.createObjectURL(blob);
  $('#out').src = lastUrl; $('#printImg').src = lastUrl;
  guest.code = null;
  reveal(guest.match); queuePrint();
});

let lp = null;
const gear = $('#gear');
gear.addEventListener('pointerdown', () => { lp = setTimeout(() => { lp = null; openSettings(); }, 1200); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => gear.addEventListener(ev, () => {
  if (lp) { clearTimeout(lp); lp = null; toast('hold ⚙ to open settings'); }
}));
gear.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- start ---------- */
shapeCards();
drawLights();
applyLook();
home();
startCam();
