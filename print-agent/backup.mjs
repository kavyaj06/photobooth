// Save every questionnaire reply to a CSV on this Mac (free Supabase has no backups):
//   cd print-agent && npm run backup   → backups/strngrs-replies-<date-time>.csv
// One row per reply: all answers (q1..q25, 1 = strongly agree … 7 = strongly disagree), preferences,
// Instagram, price and feedback (the test run's suggestion box is stored in `note`).
// Read-only: changes nothing in the database. CSVs are gitignored (they hold personal data).
import { createClient } from '@supabase/supabase-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { STATEMENTS } from '../js/questions.js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env'); process.exit(1); }
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// statement 22 repeated statement 21 until this moment (live fix 14479f2)
const Q22_FIXED = '2026-12-23T19:06:27Z';

const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from('guests').select('*').order('created_at').range(from, from + 999);
  if (error) { console.error(error.message); process.exit(1); }
  rows.push(...data);
  if (data.length < 1000) break;
}

const head = ['submitted_at', 'code', 'name', 'age', 'gender', 'looking_for', 'ig_shared_with_match', 'instagram',
  ...STATEMENTS.map((_, i) => `q${i + 1}`), 'q22_was_old_duplicate', 'price_inr', 'note_or_feedback', 'photo_ok', 'terms_ok', 'next_event', 'shot_at'];
const cell = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const lines = [head.join(',')];
for (const g of rows) lines.push([
  g.created_at, g.code, g.name, g.age, g.gender, (g.seeking || []).join(' / '), g.ig_share, g.ig,
  ...STATEMENTS.map((_, i) => g.answers?.[i]), g.created_at < Q22_FIXED ? 'yes' : 'no',
  g.price, g.note, g.photo_ok, g.terms_ok, g.next_event, g.shot_at,
].map(cell).join(','));

await mkdir(new URL('./backups/', import.meta.url), { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const file = new URL(`./backups/strngrs-replies-${stamp}.csv`, import.meta.url);
await writeFile(file, '\ufeff' + lines.join('\n') + '\n');   // BOM so Excel/Numbers read ₹ and emoji correctly
console.log(`saved ${rows.length} replies → print-agent/backups/strngrs-replies-${stamp}.csv`);
