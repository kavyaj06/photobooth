import { STATEMENTS, GENDERS, SEEKING } from './questions.js';
import { shapeCards, stampPath } from './shapes.js';
import { rpc, configured } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const DRAFT = 'strngrs-draft', SAVED = 'strngrs-code';

/* ---------- build the 25 statement slides ---------- */
const basics = $('[data-kind=basics]');
const frag = document.createDocumentFragment();
STATEMENTS.forEach((text, i) => {
  const s = document.createElement('section');
  s.className = 'slide'; s.dataset.kind = 'stmt'; s.dataset.q = i;
  s.innerHTML = `
    <div class="card stamp">
      <span class="star"></span>
      <h3 id="q${i}">${text}</h3>
      <div class="scale" role="radiogroup" aria-labelledby="q${i}">
        ${[1, 2, 3, 4, 5, 6, 7].map(v => `<button type="button" role="radio" aria-checked="false" data-v="${v}" aria-label="${['strongly agree', 'agree', 'somewhat agree', 'neutral', 'somewhat disagree', 'disagree', 'strongly disagree'][v - 1]}"></button>`).join('')}
      </div>
      <div class="ends" aria-hidden="true"><span>strongly agree</span><span>strongly disagree</span></div>
    </div>`;
  frag.appendChild(s);
});
basics.after(frag);

$('#gender').innerHTML = GENDERS.map(g => `<label class="opt"><input type="radio" name="gender" value="${g}"><span class="box"></span><span>${g}</span></label>`).join('');
$('#seeking').innerHTML = SEEKING.map(g => `<label class="opt"><input type="checkbox" name="seeking" value="${g}"><span class="box"></span><span class="lbl">${g}</span></label>`).join('');

const slides = $$('.slide');
const IDX = { basics: 1, firstQ: 2, prefs: 2 + STATEMENTS.length, note: 3 + STATEMENTS.length, submit: 4 + STATEMENTS.length, done: 5 + STATEMENTS.length };
const NOTE_MAX = 280;
shapeCards();

/* polka dots, placed like the deck (around the card edges) */
const DOTS = [[9, 8, 22], [97, 17, 20], [3, 47, 16], [92, 35, 18], [4, 78, 20], [41, 97, 16], [93, 91, 18], [62, 3, 14], [99, 60, 16]];
$('#dots').innerHTML = DOTS.map(([x, y, s]) => `<i style="left:${x}%;top:${y}%;--s:${s}px"></i>`).join('');

/* ---------- state ---------- */
let S = { name: '', age: '', gender: '', answers: Array(STATEMENTS.length).fill(null), seeking: [], igshare: '', ig: '', photoOk: false, termsOk: false, note: '', contact: '' };
try { const d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); if (d && Array.isArray(d.answers) && d.answers.length === STATEMENTS.length) S = { ...S, ...d }; } catch (e) {}
const persist = () => { try { localStorage.setItem(DRAFT, JSON.stringify(S)); } catch (e) {} };

function paint() {
  $('#name').value = S.name; $('#age').value = S.age;
  $$('input[name=gender]').forEach(r => r.checked = r.value === S.gender);
  $$('input[name=seeking]').forEach(c => c.checked = S.seeking.includes(c.value));
  $$('input[name=igshare]').forEach(r => r.checked = r.value === S.igshare);
  $('#ig').value = S.ig; $('#ig2').value = S.ig; $('#photoOk').checked = S.photoOk; $('#termsOk').checked = S.termsOk;
  $('#note').value = S.note; $$('input[name=contact]').forEach(r => r.checked = r.value === S.contact);
  syncIg(); syncNote();
  $$('[data-kind=stmt]').forEach(s => {
    const v = S.answers[+s.dataset.q];
    $$('.scale button', s).forEach(b => b.setAttribute('aria-checked', String(+b.dataset.v === v)));
  });
}
function syncIg() {
  const on = S.igshare === 'yes';
  $('#igRow').classList.toggle('off', !on); $('#ig').disabled = !on;
  const on2 = S.contact === 'yes';
  $('#igRow2').classList.toggle('off', !on2); $('#ig2').disabled = !on2;
}
function syncNote() {
  const n = [...S.note].length, c = $('#noteCount');
  c.textContent = `${n}/${NOTE_MAX}`; c.classList.toggle('full', n >= NOTE_MAX);
}

/* ---------- navigation ---------- */
let cur = 0;
function go(i, focus = true) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  slides.forEach((s, k) => { s.classList.toggle('on', k === i); s.classList.toggle('past', k < i); s.setAttribute('aria-hidden', String(k !== i)); s.inert = k !== i; });
  cur = i;
  const kind = slides[i].dataset.kind;
  $('#back').hidden = i === 0 || kind === 'done';
  $('#progress').hidden = i === 0 || kind === 'done';
  $('#progress i').style.width = (i / IDX.submit * 100) + '%';
  $('#next').hidden = !(kind === 'basics' || kind === 'prefs' || kind === 'note' || (kind === 'stmt' && S.answers[+slides[i].dataset.q] != null));
  $('#film').toggleAttribute('hidden', kind !== 'submit');
  $('#dots').hidden = !(kind === 'basics' || kind === 'prefs');
  if (focus && kind === 'note' && !S.note) setTimeout(() => $('#note').focus({ preventScroll: true }), 450);
  document.body.className = 'k-' + kind;
  if (focus && kind === 'basics' && !S.name) setTimeout(() => $('#name').focus({ preventScroll: true }), 450);
}
const toast = (msg) => { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); };
const shake = (el) => { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };

function checkBasics() {
  const age = parseInt(S.age, 10);
  if (!S.name.trim()) return ['#name', 'tell us what to call you'];
  if (!age) return ['#age', 'how old are you?'];
  if (age < 18) return ['#age', 'strngrs is open to 18+ only'];
  if (age > 99) return ['#age', 'please check your age'];
  if (!S.gender) return ['#gender', 'pick how you identify'];
  return null;
}
const igClean = v => v.trim().replace(/^@+/, '');
function checkPrefs() {
  if (!S.seeking.length) return ['#seeking', 'pick who you\'d like to be matched with'];
  if (!S.igshare) return ['[name=igshare]', 'can we share your Instagram? pick yes or no'];
  if (S.igshare === 'yes' && !igOk(S.ig)) return ['#ig', 'add a valid Instagram ID'];
  if (!S.photoOk) return ['#photoOk', 'please tick the photo consent'];
  if (!S.termsOk) return ['#termsOk', 'please agree to the Terms & Conditions'];
  return null;
}
const igOk = v => /^[A-Za-z0-9._]{1,30}$/.test(igClean(v));
function checkNote() {
  if (!S.note.trim()) return ['#note', 'write a little note for your match'];
  if ([...S.note.trim()].length > NOTE_MAX) return ['#note', `keep it under ${NOTE_MAX} characters`];
  if (!S.contact) return ['[name=contact]', 'can we message you on instagram? pick yes or no'];
  if (S.contact === 'yes' && !igOk(S.ig)) return ['#ig2', 'add your Instagram ID so we can message you'];
  return null;
}
function fail([sel, msg]) {
  toast(msg);
  const el = $(sel); const box = el && (el.closest('.opts, .opt, .q, .ig, .notebox') || el); if (box) shake(box);
  if (el && el.focus && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'radio'))) el.focus();
}

function next() {
  const kind = slides[cur].dataset.kind;
  if (kind === 'basics') { const e = checkBasics(); if (e) return fail(e); }
  if (kind === 'stmt' && S.answers[+slides[cur].dataset.q] == null) return toast('tap a circle to answer');
  if (kind === 'prefs') { const e = checkPrefs(); if (e) return fail(e); }
  if (kind === 'note') { const e = checkNote(); if (e) return fail(e); }
  go(cur + 1);
}
$$('[data-go=next]').forEach(b => b.addEventListener('click', next));
$('#next').addEventListener('click', next);
$('#back').addEventListener('click', () => go(cur - 1));

/* ---------- inputs ---------- */
$('#name').addEventListener('input', e => { S.name = e.target.value; persist(); });
$('#age').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2); S.age = e.target.value; persist(); });
$('#name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#age').focus(); } });
$('#age').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
$$('input[name=gender]').forEach(r => r.addEventListener('change', () => { S.gender = r.value; persist(); }));
$$('input[name=seeking]').forEach(c => c.addEventListener('change', () => { S.seeking = $$('input[name=seeking]:checked').map(x => x.value); persist(); }));
$$('input[name=igshare]').forEach(r => r.addEventListener('change', () => { S.igshare = r.value; syncIg(); persist(); if (r.value === 'yes') $('#ig').focus(); }));
$('#ig').addEventListener('input', e => { S.ig = e.target.value; $('#ig2').value = S.ig; persist(); });
$('#ig2').addEventListener('input', e => { S.ig = e.target.value; $('#ig').value = S.ig; persist(); });
$('#note').addEventListener('input', e => { S.note = e.target.value; syncNote(); persist(); });
$$('input[name=contact]').forEach(r => r.addEventListener('change', () => { S.contact = r.value; syncIg(); persist(); if (r.value === 'yes' && !igOk(S.ig)) $('#ig2').focus(); }));
$('#photoOk').addEventListener('change', e => { S.photoOk = e.target.checked; persist(); });
$('#termsOk').addEventListener('change', e => { S.termsOk = e.target.checked; persist(); });

let advanceT = null;
$$('[data-kind=stmt]').forEach(s => {
  const q = +s.dataset.q;
  $$('.scale button', s).forEach(b => b.addEventListener('click', () => {
    S.answers[q] = +b.dataset.v; persist();
    $$('.scale button', s).forEach(x => x.setAttribute('aria-checked', String(x === b)));
    clearTimeout(advanceT); advanceT = setTimeout(() => { if (slides[cur] === s) go(cur + 1); }, 320);
  }));
});

document.addEventListener('keydown', e => {
  if (!$('#terms').hidden) { if (e.key === 'Escape') closeTerms(); return; }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const s = slides[cur];
  if (s.dataset.kind === 'stmt' && /^[1-7]$/.test(e.key)) $(`.scale button[data-v="${e.key}"]`, s).click();
  else if (e.key === 'ArrowLeft' && !$('#back').hidden) go(cur - 1);
  else if ((e.key === 'ArrowRight' || e.key === 'Enter') && !$('#next').hidden) next();
});

/* ---------- terms ---------- */
const openTerms = e => { e && e.preventDefault(); $('#terms').hidden = false; shapeCards($('#terms')); $('#terms .close').focus(); };
const closeTerms = () => { $('#terms').hidden = true; $('#termsLink').focus(); };
$('#termsLink').addEventListener('click', openTerms);
$('#terms .close').addEventListener('click', closeTerms);
$('#terms').addEventListener('click', e => { if (e.target.id === 'terms') closeTerms(); });

/* ---------- submit ---------- */
$('#submitBtn').addEventListener('click', async () => {
  const b = checkBasics(); if (b) { go(IDX.basics); return fail(b); }
  const missing = S.answers.findIndex(v => v == null);
  if (missing >= 0) { go(IDX.firstQ + missing); return toast('one more to answer'); }
  const p = checkPrefs(); if (p) { go(IDX.prefs); return fail(p); }
  const nt = checkNote(); if (nt) { go(IDX.note); return fail(nt); }
  if (!configured()) return toast('registration isn\'t open yet, check back soon');
  const btn = $('#submitBtn'); btn.disabled = true; btn.querySelector('b').textContent = 'sending…';
  try {
    const res = await rpc('register', { p: {
      name: S.name.trim(), age: parseInt(S.age, 10), gender: S.gender, answers: S.answers,
      seeking: S.seeking, ig_share: S.igshare === 'yes', contact_ok: S.contact === 'yes',
      ig: (S.igshare === 'yes' || S.contact === 'yes') ? igClean(S.ig) : null,
      note: S.note.trim(), photo_ok: S.photoOk, terms_ok: S.termsOk,
    } });
    const saved = { code: res.code, name: S.name.trim() };
    try { localStorage.setItem(SAVED, JSON.stringify(saved)); localStorage.removeItem(DRAFT); } catch (e) {}
    showDone(saved);
  } catch (e) {
    toast(e.message && e.message.length < 90 ? e.message : 'couldn\'t send. check your connection and try again');
  } finally { btn.disabled = false; btn.querySelector('b').textContent = 'submit'; }
});

// "say hi & get notified": a chat link with their code. Instagram doesn't officially pre-fill
// the text, so the message is also copied to paste in.
const hiText = code => `hi strngrs! my code is ${code} ✦`;
function showDone(saved) {
  $('#doneName').textContent = saved.name.split(/\s+/)[0].toLowerCase();
  $('#doneCode').textContent = saved.code;
  $('#sayHi').href = 'https://ig.me/m/strngrs.booth?text=' + encodeURIComponent(hiText(saved.code));
  $('#sayHi').hidden = !!saved.hi; $('#said').hidden = !saved.hi;
  go(IDX.done, false);
}
$('#sayHi').addEventListener('click', () => {
  const saved = JSON.parse(localStorage.getItem(SAVED) || 'null'); if (!saved) return;
  const t = hiText(saved.code);
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(() => {});
  toast('message copied, paste it if it isn\'t already there');
  setTimeout(() => {
    $('#sayHi').hidden = true; $('#said').hidden = false;
    try { localStorage.setItem(SAVED, JSON.stringify({ ...saved, hi: true })); } catch (e) {}
  }, 400);
});

$('#startOver').addEventListener('click', () => {
  if (!confirm('Start a new questionnaire on this phone?')) return;
  try { localStorage.removeItem(SAVED); localStorage.removeItem(DRAFT); } catch (e) {}
  location.reload();
});

/* ---------- ticket image ---------- */
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
$('#saveTicket').addEventListener('click', async () => {
  const saved = JSON.parse(localStorage.getItem(SAVED) || 'null'); if (!saved) return;
  await document.fonts.load('800 100px Raleway'); await document.fonts.load('400 40px Raleway');
  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const [g, star] = await Promise.all([loadImg('assets/gingham.jpg'), loadImg('assets/star.png')]);
  x.drawImage(g, 0, 0, H, H);
  x.fillStyle = '#fffbde'; x.font = '800 84px Raleway'; x.fillText('strngrs', 70, 150);
  x.save(); x.translate(90, 260); x.fillStyle = '#fffbde'; x.fill(new Path2D(stampPath(900, 840, 22, 76))); x.restore();
  x.drawImage(star, 820, 300, 120, 112);
  x.textAlign = 'center'; x.fillStyle = '#991a1e';
  x.font = '500 46px Raleway'; x.fillText(`hi ${saved.name.split(/\s+/)[0].toLowerCase()}, your booth code is`, W / 2, 470);
  x.fillStyle = '#6f1718'; x.font = '800 230px Raleway'; x.fillText(saved.code.split('').join(' '), W / 2, 760);
  x.fillStyle = '#991a1e'; x.font = '500 42px Raleway'; x.fillText('show this at the strngrs booth.', W / 2, 900);
  x.fillText('we\'ll find your someone while you pose.', W / 2, 960);
  x.fillStyle = '#fffbde'; x.font = '700 44px Raleway'; x.fillText('somewhere between strangers & something more', W / 2, 1230);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], `strngrs-${saved.code}.png`, { type: 'image/png' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } }
  catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
});

/* ---------- start ---------- */
paint();
let savedCode = null; try { savedCode = JSON.parse(localStorage.getItem(SAVED) || 'null'); } catch (e) {}
if (savedCode && savedCode.code) showDone(savedCode); else go(0, false);
