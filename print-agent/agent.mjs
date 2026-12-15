// STRNGRS print agent: runs on the Mac that the printer is connected to.
// Watches the print_jobs queue in Supabase and prints each 4×6 page with `lp`, no dialogs.
//   cd print-agent && npm install && cp .env.example .env  (fill it in)
//   npm start
import { createClient } from '@supabase/supabase-js';
import { execFile } from 'node:child_process';
import { writeFile, mkdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PRINTER, LP_OPTIONS = '-o media=4x6 -o fit-to-page' } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !PRINTER) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or PRINTER in .env'); process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const dir = join(tmpdir(), 'strngrs-prints');
await mkdir(dir, { recursive: true });

const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);
const sh = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, (e, out, err) => e ? no(new Error(err || e.message)) : ok(out)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const inFlight = new Set();

async function claim(id) {
  // only one agent (or one pass) gets each job
  const { data, error } = await db.from('print_jobs').update({ status: 'printing' }).eq('id', id).eq('status', 'queued').select('id');
  if (error) throw error;
  return data && data.length === 1;
}

async function lpPrint(file) {
  const out = await sh('lp', ['-d', PRINTER, ...LP_OPTIONS.split(/\s+/).filter(Boolean), file]);
  const m = out.match(/request id is (\S+)/);
  return m ? m[1] : null;
}

async function waitDone(req) {
  const t0 = Date.now();
  while (Date.now() - t0 < 5 * 60e3) {
    const q = await sh('lpstat', ['-o', PRINTER]).catch(() => '');
    if (!q.includes(req)) return true;
    await sleep(2000);
  }
  return false;
}

async function handle(id) {
  if (inFlight.has(id)) return;
  inFlight.add(id);
  try {
    if (!(await claim(id))) return;
    const { data, error } = await db.from('print_files').select('jpeg').eq('job_id', id).single();
    if (error) throw error;
    const hex = String(data.jpeg).replace(/^\\x/, '');
    const file = join(dir, `job-${id}.jpg`);
    await writeFile(file, Buffer.from(hex, 'hex'));
    let req = null, lastErr = null;
    for (let attempt = 1; attempt <= 2 && !req; attempt++) {
      try { req = await lpPrint(file); } catch (e) { lastErr = e; log(`job ${id}: lp failed (attempt ${attempt})`, e.message); await sleep(3000); }
    }
    if (!req) throw lastErr || new Error('lp gave no request id');
    log(`job ${id}: sent to ${PRINTER} as ${req}`);
    const ok = await waitDone(req);
    await db.from('print_jobs').update(ok ? { status: 'printed', printed_at: new Date().toISOString() } : { status: 'failed', error: 'timed out in printer queue' }).eq('id', id);
    log(`job ${id}: ${ok ? 'printed ✓' : 'timed out'}`);
    if (ok) await db.from('print_files').delete().eq('job_id', id);   // free database space; the strip itself stays in `strips`
    unlink(file).catch(() => {});
  } catch (e) {
    log(`job ${id}: failed`, e.message);
    await db.from('print_jobs').update({ status: 'failed', error: String(e.message).slice(0, 300) }).eq('id', id);
  } finally { inFlight.delete(id); }
}

async function sweep() {
  const { data, error } = await db.from('print_jobs').select('id').eq('status', 'queued').order('id');
  if (error) return log('sweep error', error.message);
  for (const j of data) await handle(j.id);
}

db.channel('print-jobs')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'print_jobs' }, (p) => handle(p.new.id))
  .subscribe((s) => log('realtime:', s));

log(`STRNGRS print agent → printer "${PRINTER}" (${LP_OPTIONS})`);
await sweep();                       // anything queued while we were offline
setInterval(sweep, 10000);           // safety net if realtime drops
