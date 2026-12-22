// Fill these in after creating the Supabase project (see README.md → "Supabase").
// The anon key is safe to publish: the database only lets it call register() and the
// booth functions, and the booth functions also require the secret booth key.
export const SUPABASE_URL = 'https://mtpbzyqlgbzukmslzman.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im10cGJ6eXFsZ2J6dWttc2x6bWFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5MzUwOTIsImV4cCI6MjExMzUxMTA5Mn0.D9ttBQiNvt2OJUOSlfaU7wozM4toVI7IL20IgXZA_u0';

export const configured = () => !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.startsWith('YOUR-');

export async function rpc(fn, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {}),
  });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!r.ok) {
    const err = new Error((data && (data.message || data.hint)) || `Request failed (${r.status})`);
    err.status = r.status; err.code = data && data.code; throw err;
  }
  return data;
}
