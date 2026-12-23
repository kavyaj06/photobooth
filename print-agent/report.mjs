// Read-only compatibility preview: who would be paired if you ran `npm run pair` now.
//   cd print-agent && npm run report
// Changes nothing in the database. Scores come from the same SQL function the pairing uses.
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env'); process.exit(1); }
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: guests, error } = await db.from('guests').select('code,name,gender,seeking,answers,note,price').order('created_at');
if (error) { console.error(error.message); process.exit(1); }
// test run: the questionnaire's suggestion box is stored in the note column
function feedback() {
  const fb = guests.filter(g => g.note && g.note !== '(no feedback)');
  console.log(`FEEDBACK (${fb.length} of ${guests.length})`);
  for (const g of fb) console.log(`  ${g.name.split(/\s+/)[0].toLowerCase()}: ${g.note.replace(/\s+/g, ' ')}`);
  console.log('');
  // test run: "what would you pay to experience strngrs in person?" (₹150–₹550)
  const ps = guests.map(g => g.price).filter(v => v != null).sort((a, b) => a - b);
  console.log(`PRICE (${ps.length} of ${guests.length} answered)`);
  if (ps.length) {
    const avg = Math.round(ps.reduce((a, b) => a + b, 0) / ps.length);
    const med = ps.length % 2 ? ps[ps.length >> 1] : Math.round((ps[ps.length / 2 - 1] + ps[ps.length / 2]) / 2);
    console.log(`  average ₹${avg} · median ₹${med} · lowest ₹${ps[0]} · highest ₹${ps.at(-1)}`);
    for (let lo = 150; lo <= 550; lo += 100) {
      const hi = lo === 550 ? 550 : lo + 99, n = ps.filter(v => v >= lo && v <= hi).length;
      console.log(`  ₹${lo}${lo === 550 ? '    ' : '–' + hi}  ${'█'.repeat(n)} ${n}`);
    }
  }
  console.log('');
}
if (guests.length < 2) { console.log(`${guests.length} guest(s) so far, need at least 2 to pair.\n`); feedback(); process.exit(0); }

// same rule as strngrs_accepts / strngrs_eligible in SQL
const accepts = (seeking, g) => seeking.includes('everyone') || seeking.includes('prefer not to say') || (g !== 'prefer not to say' && seeking.includes(g));
const eligible = (a, b) => a.code !== b.code && accepts(a.seeking, b.gender) && accepts(b.seeking, a.gender);
const pct = raw => Math.max(60, Math.min(99, Math.round(60 + (raw - 0.5) * 78))); // = strngrs_pct

const edges = [];
const jobs = [];
for (let i = 0; i < guests.length; i++) for (let j = i + 1; j < guests.length; j++) {
  const a = guests[i], b = guests[j];
  if (eligible(a, b)) jobs.push([a, b]);
}
for (let k = 0; k < jobs.length; k += 20) {
  await Promise.all(jobs.slice(k, k + 20).map(async ([a, b]) => {
    const { data, error } = await db.rpc('strngrs_compat', { a: a.answers, b: b.answers });
    if (error) throw new Error(error.message);
    edges.push({ a, b, raw: Number(data) });
  }));
}
edges.sort((x, y) => y.raw - x.raw);

// greedy, highest score first: same as run_pairing
const taken = new Set(), pairs = [];
for (const e of edges) {
  if (taken.has(e.a.code) || taken.has(e.b.code)) continue;
  pairs.push(e); taken.add(e.a.code); taken.add(e.b.code);
}

const nm = g => `${g.name.split(/\s+/)[0].toLowerCase()} (${g.code})`;
const count = (arr, f) => Object.entries(arr.reduce((m, x) => (f(x).forEach(v => m[v] = (m[v] || 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(' · ');

console.log(`\n${guests.length} guests · ${edges.length} possible pairings`);
console.log(`gender:  ${count(guests, g => [g.gender])}`);
console.log(`looking: ${count(guests, g => g.seeking)}`);

console.log(`\nPAIRS IF YOU RAN "npm run pair" NOW (${pairs.length})`);
for (const p of pairs) console.log(`  ${nm(p.a).padEnd(22)} × ${nm(p.b).padEnd(22)} ${pct(p.raw)}%  (raw ${p.raw.toFixed(3)})`);

const left = guests.filter(g => !taken.has(g.code));
if (left.length) {
  console.log(`\nUNPAIRED (${left.length})`);
  for (const g of left) {
    const opts = edges.filter(e => e.a === g || e.b === g).length;
    console.log(`  ${nm(g).padEnd(22)} ${opts ? `${opts} compatible, all taken by better pairs` : 'nobody matches their gender / looking-for'}`);
  }
}

console.log(`\nEACH PERSON'S TOP 3`);
for (const g of guests) {
  const top = edges.filter(e => e.a === g || e.b === g).slice(0, 3).map(e => `${nm(e.a === g ? e.b : e.a)} ${pct(e.raw)}%`);
  console.log(`  ${nm(g).padEnd(22)} ${top.join(', ') || '—'}`);
}

if (edges.length) {
  const ps = edges.map(e => pct(e.raw)).sort((x, y) => x - y);
  console.log(`\nscores across all possible pairings: lowest ${ps[0]}% · median ${ps[ps.length >> 1]}% · highest ${ps.at(-1)}%`);
  const capped = ps.filter(p => p === 60 || p === 99).length;
  if (capped) console.log(`  ${capped} pairing(s) hit the 60% floor or 99% ceiling`);
}
console.log('');
feedback();
