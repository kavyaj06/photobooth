import { shapeCards, stampPath } from '../js/shapes.js';
import { rpc, configured } from '../js/config.js';

const $ = s => document.querySelector(s);
const video = $('#video');
const DEF = { key: '', n: 4, secs: 3, look: 'classic', facing: 'user', mirror: true, auto: true, nocode: true, l3: '31 · 12 · 2026', card: 'gingham' };
const LOOKS = { classic: [1.15, 0], high: [1.5, -6], soft: [0.92, 12] };
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const C = { maroon: '#6f1718', red: '#991a1e', cream: '#fffbde' };

let S = load(), stream = null, busy = false, made = 0, idleT = null, wake = null, ac = null;
let guest = null;            // result of booth_lookup (or null for "no code")
let matchImg = null;         // Image of the match's strip, if they've already shot
let lastPage = null, lastUrl = null, jobPoll = null;

function load() { try { return { ...DEF, ...JSON.parse(localStorage.getItem('strngrs-booth') || '{}') }; } catch (e) { return { ...DEF }; } }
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
  idle(0); clearInterval(jobPoll); guest = null; matchImg = null;
  $('#attractMeta').textContent = `${S.n} photos · find your match · printed for you`;
  $('#offline').hidden = online();
  resetBooth();
  screen('attract');
}

/* ---------- the booth scene (attract) ---------- */
const booth = $('#booth'), door = $('#door');
function fitBooth() {
  const k = Math.min((innerHeight - 130) / 780, (innerWidth - 40) / 640, 1.3);
  $('#boothfit').style.setProperty('--k', Math.max(.4, k).toFixed(3));
}
function drawLights() {
  const n = Math.max(10, Math.round(innerWidth / 70)), svg = $('#lights');
  let bulbs = '';
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = t * 1200, y = 18 + Math.sin(t * Math.PI * 3) ** 2 * 26 + 6;
    bulbs += `<g class="bulb" style="animation-delay:${(i * 0.37) % 2.6}s"><line x1="${x}" y1="${y - 10}" x2="${x}" y2="${y}" stroke="#2a0507" stroke-width="2"/><ellipse cx="${x}" cy="${y + 7}" rx="5" ry="8"/></g>`;
  }
  let d = 'M0,18'; for (let i = 0; i <= 60; i++) { const t = i / 60; d += ` L${t * 1200},${18 + Math.sin(t * Math.PI * 3) ** 2 * 26 - 4}`; }
  svg.innerHTML = `<path d="${d}" fill="none" stroke="#2a0507" stroke-width="2"/>${bulbs}`;
}
function resetBooth() {
  booth.style.transition = 'none'; booth.style.transform = ''; booth.style.opacity = '';
  door.classList.remove('open'); booth.classList.remove('entering');
  void booth.offsetWidth; booth.style.transition = '';
}
// curtains part, then we zoom through the door into the camera
async function enterBooth() {
  resetBooth();
  booth.classList.add('entering');
  screen('attract'); $('#gear').hidden = true;
  await wait(450);
  door.classList.add('open'); beep(520, .25, .05);
  await wait(1150);
  const k = parseFloat(getComputedStyle($('#boothfit')).getPropertyValue('--k')) || 1;
  const br = booth.getBoundingClientRect(), dr = door.getBoundingClientRect();
  const ox = (dr.left + dr.width / 2 - br.left) / k, oy = (dr.top + dr.height / 2 - br.top) / k;
  const dx = (innerWidth / 2 - (dr.left + dr.width / 2)) / k, dy = (innerHeight / 2 - (dr.top + dr.height / 2)) / k;
  const z = Math.max(innerWidth / dr.width, innerHeight / dr.height) * 1.05;
  booth.style.transformOrigin = `${ox}px ${oy}px`;
  booth.style.transform = `translate(${dx}px, ${dy}px) scale(${z})`;
  await wait(750);
  screen('stage');
  await wait(450);
}
addEventListener('resize', () => { fitBooth(); drawLights(); });

/* ---------- camera ---------- */
async function startCam() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
    return camErr('The camera only works when this page is opened from an https:// link in Safari (for example your GitHub Pages link).');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    video.srcObject = stream;
    $('#peek').srcObject = stream; $('#peek').play().catch(() => {});
    $('#peek').style.transform = S.mirror ? 'scaleX(-1)' : 'none';
    await video.play().catch(() => {});
    if ($('#err').classList.contains('on')) home();
  } catch (e) {
    camErr(e && e.name === 'NotAllowedError'
      ? 'Camera permission was blocked. On the iPad go to Settings → Apps → Safari → Camera → Allow, then tap try again.'
      : 'Could not start the camera (' + (e && e.name || 'error') + '). Close other apps using the camera and tap try again.');
  }
}
function camErr(msg) { $('#errMsg').textContent = msg; screen('err'); }
function applyLook() {
  video.style.transform = S.mirror ? 'scaleX(-1)' : 'none';
  video.style.filter = `grayscale(1) contrast(${LOOKS[S.look][0]})`;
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

async function lookup() {
  if (!online()) { kmsg('booth isn\'t connected. staff: hold ⚙', true); return; }
  busy = true; kmsg('finding you…');
  try {
    guest = await rpc('booth_lookup', { p_key: S.key, p_code: code });
    busy = false;
    matchImg = null;
    if (guest.match && guest.match.strip) loadImg('data:image/jpeg;base64,' + guest.match.strip).then(i => matchImg = i).catch(() => {});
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
function grab() {
  const vw = video.videoWidth, vh = video.videoHeight;
  let sw = vw, sh = vw / 1.5;
  if (sh > vh) { sh = vh; sw = vh * 1.5; }
  const sx = (vw - sw) / 2, sy = (vh - sh) / 2;
  const W = Math.min(1080, Math.round(sw)), H = Math.round(W / 1.5);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (S.mirror) { x.translate(W, 0); x.scale(-1, 1); }
  x.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
  const [k, b] = LOOKS[S.look] || LOOKS.classic;
  const img = x.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let y = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
    y = (y - 128) * k + 128 + b;
    y = y < 0 ? 0 : y > 255 ? 255 : y;
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.putImageData(img, 0, 0);
  return c;
}

/* ---------- print layout ---------- */
const F = (w, s) => `${w} ${s}px Raleway, "Helvetica Neue", Arial, sans-serif`;
function fitText(x, t, w, s, maxW) { x.font = F(w, s); while (x.measureText(t).width > maxW && s > 12) { s -= 2; x.font = F(w, s); } return s; }

// one 600×1800 strip (2×6 in at 300 dpi): 3–4 photos + strngrs footer
async function buildStrip(shots, who) {
  await Promise.all([document.fonts.load(F(800, 60)), document.fonts.load(F(600, 30))]).catch(() => {});
  const SW = 600, SH = 1800, pad = 30, gap = 18;
  const c = document.createElement('canvas'); c.width = SW; c.height = SH;
  const x = c.getContext('2d');
  x.fillStyle = C.cream; x.fillRect(0, 0, SW, SH);
  const pw = SW - 2 * pad, ph = Math.round(pw / 1.5);
  shots.forEach((s, i) => x.drawImage(s, pad, pad + i * (ph + gap), pw, ph));
  const top = pad + shots.length * (ph + gap), fh = SH - top - 24;
  x.strokeStyle = C.maroon; x.lineWidth = 3; x.strokeRect(12, 12, SW - 24, SH - 24);

  const lines = [['strngrs', 800, 80, C.maroon]];
  if (who.name) lines.push([who.name.toLowerCase(), 700, 36, C.red]);
  if (who.matchName) lines.push([`matched with ${who.matchName.toLowerCase()} · ${who.score}%`, 500, 25, C.maroon]);
  if (who.ig) lines.push(['@' + who.ig, 600, 25, C.red]);
  if (S.l3) lines.push([S.l3, 500, 19, C.maroon]);
  const gapL = 12, natural = lines.reduce((a, l) => a + l[2], 0) + gapL * (lines.length - 1);
  const sc = Math.min(1.6, fh / (natural + 20));
  let y = top + (fh - natural * sc) / 2;
  x.textAlign = 'center'; x.textBaseline = 'top';
  lines.forEach(([t, w, s, col], i) => {
    const size = fitText(x, t, w, Math.round(s * sc), SW - 80);
    x.fillStyle = col; x.fillText(t, SW / 2, y);
    if (i === 0 && assets.star) { const tw = x.measureText(t).width, st = size * .62; x.drawImage(assets.star, SW / 2 + tw / 2 + 6, y - st * .25, st * 1.07, st); }
    y += size + gapL * sc;
  });
  return c;
}

// right half when the match hasn't shot yet
async function buildWaitingCard(m) {
  await document.fonts.load(F(800, 60)).catch(() => {});
  const SW = 600, SH = 1800, c = document.createElement('canvas'); c.width = SW; c.height = SH;
  const x = c.getContext('2d');
  if (S.card === 'gingham' && assets.gingham) { x.drawImage(assets.gingham, -600, 0, 1800, 1800); }
  else { x.fillStyle = C.cream; x.fillRect(0, 0, SW, SH); x.strokeStyle = C.maroon; x.lineWidth = 3; x.strokeRect(12, 12, SW - 24, SH - 24); }
  const cardX = 46, cardY = 260, cw = SW - 92, ch = 1280;
  x.save(); x.translate(cardX, cardY); x.fillStyle = C.cream; x.fill(new Path2D(stampPath(cw, ch, 16, 56)));
  if (S.card !== 'gingham') { x.strokeStyle = C.red; x.lineWidth = 2; x.stroke(new Path2D(stampPath(cw, ch, 16, 56))); }
  x.restore();
  if (assets.star) x.drawImage(assets.star, SW - 170, cardY + 40, 96, 90);
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  if (S.card === 'gingham') { x.fillStyle = C.cream; x.font = F(800, 86); x.fillText('strngrs', SW / 2, 170); }
  const L = (t, w, s, col, yy) => { fitText(x, t, w, s, cw - 70); x.fillStyle = col; x.fillText(t, SW / 2, yy); };
  L('your match', 700, 34, C.red, cardY + 200);
  L(m.name.toLowerCase(), 800, 104, C.maroon, cardY + 330);
  L(`${m.score}% compatible`, 700, 40, C.red, cardY + 400);
  L('hasn\'t made it to', 500, 32, C.maroon, cardY + 540);
  L('the booth yet.', 500, 32, C.maroon, cardY + 584);
  L('look for', 600, 30, C.red, cardY + 720);
  L('#' + m.code, 800, 120, C.maroon, cardY + 850);
  if (m.ig) L('@' + m.ig, 600, 32, C.red, cardY + 930);
  L('they\'ll get your strip', 500, 28, C.maroon, cardY + 1120);
  L('when they shoot theirs ✦', 500, 28, C.maroon, cardY + 1160);
  if (S.card === 'gingham') { x.fillStyle = C.cream; x.font = F(700, 28); x.fillText('somewhere between strangers', SW / 2, 1650); x.fillText('& something more', SW / 2, 1690); }
  return c;
}

// 4×6 page (1200×1800): your strip | your match's strip (or the waiting card)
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
// the shot pops up as a little print over the camera, then flies into its slot on the mini strip
async function snapFly(c, slot) {
  const cam = $('.cam').getBoundingClientRect();
  const w = Math.min(cam.width * .42, 420), el = document.createElement('div');
  el.className = 'snap'; el.style.width = w + 'px';
  const t = document.createElement('canvas'); t.width = 600; t.height = 400; t.getContext('2d').drawImage(c, 0, 0, 600, 400);
  el.appendChild(t); document.body.appendChild(el);
  const x0 = cam.left + cam.width / 2 - w / 2, y0 = cam.top + cam.height / 2 - (w / 1.5 + 40) / 2;
  el.style.left = x0 + 'px'; el.style.top = y0 + 'px';
  const tilt = (Math.random() * 6 - 3).toFixed(1);
  await el.animate([{ transform: 'scale(.6) rotate(0deg)', opacity: 0 }, { transform: `scale(1.04) rotate(${tilt}deg)`, opacity: 1, offset: .7 }, { transform: `scale(1) rotate(${tilt}deg)`, opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'forwards' }).finished;
  await wait(650);
  const r = slot.getBoundingClientRect(), sc = r.width / w;
  await el.animate([{ transform: `scale(1) rotate(${tilt}deg)` }, { transform: `translate(${r.left - x0 - 10 * sc}px, ${r.top - y0 - 10 * sc}px) scale(${sc}) rotate(2deg)`, opacity: .9 }], { duration: 520, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards', composite: 'replace' }).finished;
  el.remove();
  const m = document.createElement('canvas'); m.width = 300; m.height = 200; m.getContext('2d').drawImage(c, 0, 0, 300, 200);
  slot.appendChild(m);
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
  rec(true);
  const shots = [], info = $('#shotInfo');
  try {
    for (let i = 0; i < S.n; i++) {
      info.textContent = i === 0 ? 'get ready ✦' : `photo ${i + 1} of ${S.n}`;
      await wait(i === 0 ? 1000 : 1100);
      info.textContent = `photo ${i + 1} of ${S.n}`;
      await countdown(+S.secs);
      flash();
      const c = grab(); shots.push(c);
      await snapFly(c, mini.children[i]);
      await wait(250);
    }
    info.textContent = ''; rec(false);
    await finish(shots);
  } catch (e) {
    console.error(e); toast('something went wrong, please try again'); home();
  } finally { busy = false; rec(false); }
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

  // remember this strip so the match gets it on their print
  if (guest && online()) rpc('booth_save_strip', { p_key: S.key, p_code: guest.code, p_jpeg: b64(mine, .88) }).catch(e => console.warn('save strip', e));

  // their match may have shot while we were posing: check once more for the strip
  if (m && !matchImg && online()) {
    try { const again = await rpc('booth_lookup', { p_key: S.key, p_code: guest.code }); if (again.match && again.match.strip) matchImg = await loadImg('data:image/jpeg;base64,' + again.match.strip); } catch (e) {}
  }
  const right = m ? (matchImg || await buildWaitingCard(m)) : mine;
  lastPage = buildPage(mine, right);
  const blob = await new Promise(r => lastPage.toBlob(r, 'image/jpeg', .92));
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(blob);
  $('#out').src = lastUrl; $('#printImg').src = lastUrl;
  made++; $('#made').textContent = made;
  await devDone;
  reveal(m);
  queuePrint();
}

async function reveal(m) {
  $('#tease').classList.remove('on'); $('#matchCard').classList.remove('on');
  $('#airprint').hidden = true;
  screen('reveal'); idle(90000);
  if (!m) {
    $('#tease').textContent = guest ? 'everyone\'s already paired up. enjoy the night ✦' : 'thanks for stopping by ✦';
    $('#tease').classList.add('on');
    return;
  }
  $('#tease').textContent = 'somewhere between strangers & something more…';
  await wait(200); $('#tease').classList.add('on');
  await wait(1400);
  $('#mName').textContent = m.name.toLowerCase();
  $('#mNote').innerHTML = matchImg
    ? `they've been to the booth. their strip is on your print${m.ig ? ` · <b>@${m.ig}</b>` : ''}`
    : `they haven't shot yet. look for <b>#${m.code}</b>${m.ig ? ` · <b>@${m.ig}</b>` : ''}`;
  $('#matchCard').classList.add('on'); beep(880, .12, .15); setTimeout(() => beep(1320, .2, .15), 140);
  const el = $('#mScore'), t0 = performance.now();
  const tick = (t) => { const k = Math.min(1, (t - t0) / 1200); el.textContent = Math.round(m.score * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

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
$('#begin').addEventListener('click', () => { keepAwake(); online() ? openKeypad() : (guest = null, session(true)); });
$('#retryCam').addEventListener('click', startCam);

/* ---------- settings ---------- */
const FIELDS = ['key', 'n', 'secs', 'look', 'facing', 'l3', 'card'];
function openSettings() {
  FIELDS.forEach(k => $('#s_' + k).value = S[k]);
  $('#s_mirror').checked = !!S.mirror; $('#s_auto').checked = !!S.auto; $('#s_nocode').checked = !!S.nocode;
  $('#settings').classList.add('on');
}
const closeSettings = () => $('#settings').classList.remove('on');
$('#sform').addEventListener('submit', e => {
  e.preventDefault();
  const oldFacing = S.facing;
  FIELDS.forEach(k => S[k] = $('#s_' + k).value.trim ? $('#s_' + k).value.trim() : $('#s_' + k).value);
  S.n = +S.n; S.secs = +S.secs;
  S.mirror = $('#s_mirror').checked; S.auto = $('#s_auto').checked; S.nocode = $('#s_nocode').checked;
  save(); applyLook(); closeSettings(); home();
  if (S.facing !== oldFacing) startCam();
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
  guest = { code: null, name: 'test', ig: null, match: { code: 'K7MX', name: 'someone', score: 91, ig: 'strngrs.booth' } };
  matchImg = null;
  closeSettings();
  const mine = await buildStrip(Array(S.n).fill(c), { name: 'test', matchName: 'someone', score: 91 });
  lastPage = buildPage(mine, await buildWaitingCard(guest.match));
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
fitBooth(); drawLights();
applyLook();
home();
startCam();
