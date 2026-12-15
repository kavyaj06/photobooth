// Make the mutual 1-to-1 pairs. Run the night before and again at doors-open:
//   cd print-agent && npm run pair
// Safe to re-run: anyone who has already shot keeps their pair; everyone else is re-paired.
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY'); process.exit(1); }
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: made, error } = await db.rpc('run_pairing');
if (error) { console.error(error.message); process.exit(1); }

const [{ count: guests }, { count: paired }] = await Promise.all([
  db.from('guests').select('*', { count: 'exact', head: true }),
  db.from('pairs').select('*', { count: 'exact', head: true }),
]);
console.log(`new pairs: ${made}`);
console.log(`guests: ${guests} · paired: ${paired} · unpaired: ${guests - paired} (matched live at the booth)`);
