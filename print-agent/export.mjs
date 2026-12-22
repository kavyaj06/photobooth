// Follow-up list for Instagram messages after the event:
//   cd print-agent && npm run export          → strngrs-guests.csv (people who said yes to messages)
//   npm run export -- --all                   → everyone, without handles for people who said no
// Each row has a ready-to-paste message for that guest's situation (edit the drafts in export-rows.mjs).
import { createClient } from '@supabase/supabase-js';
import { writeFile } from 'node:fs/promises';
import { buildRows, toCsv } from './export-rows.mjs';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env'); process.exit(1); }
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const all = process.argv.includes('--all');

const [g, p] = await Promise.all([
  db.from('guests').select('code,name,ig,contact_ok,next_event,shot_at'),
  db.from('pairs').select('code,match,score'),
]);
if (g.error || p.error) { console.error((g.error || p.error).message); process.exit(1); }
const rows = buildRows(g.data, p.data, { all });
const file = 'strngrs-guests.csv';
await writeFile(file, toCsv(rows));
const n = k => rows.filter(r => r.situation === k).length;
console.log(`${file}: ${rows.length} guests${all ? ' (everyone)' : ' who said yes to messages'}`);
console.log(`  met ${n('met')} · match didn't come ${n('match_not_shot')} · didn't come ${n('didnt_come')} · no match / carry over ${n('no_match')}`);
console.log(`  want the next event: ${rows.filter(r => r.next_event === 'yes').length}`);
