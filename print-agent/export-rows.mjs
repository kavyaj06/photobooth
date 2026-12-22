// Turns guests + pairs into one follow-up row per guest (used by export.mjs).
// Edit the message drafts here. {name} = the guest, {match} = their match, {score} = their %.
export const DRAFTS = {
  met: 'hey {name} ✦ thanks for coming to strngrs! you and {match} were {score}% compatible. did you find each other\'s strips on the wall? are you happy with your match? we\'d love to have you at our next strngrs 🖤',
  match_not_shot: 'hey {name} ✦ thanks for coming to strngrs! your stranger {match} ({score}%) didn\'t make it to the booth this time. are you happy with your match? we\'d love to have you at our next strngrs 🖤',
  didnt_come: 'hey {name} ✦ we missed you at the strngrs booth! your stranger {match} ({score}%) left a strip for you. would you like to come to our next strngrs? 🖤',
  no_match: 'hey {name} ✦ thanks for being part of strngrs! we couldn\'t find your stranger this time, so you\'re first in line for our next event. shall we save you a spot? 🖤',
};
export const pct = raw => Math.max(60, Math.min(99, Math.round(60 + (Number(raw) - 0.5) * 78)));
const first = n => String(n || '').trim().split(/\s+/)[0].toLowerCase();

export function buildRows(guests, pairs, { all = false } = {}) {
  const byCode = new Map(guests.map(g => [g.code, g]));
  const pairOf = new Map(pairs.map(p => [p.code, p]));
  return guests
    .filter(g => all || g.contact_ok)
    .map(g => {
      const p = pairOf.get(g.code), m = p && byCode.get(p.match);
      const shot = !!g.shot_at, mShot = !!(m && m.shot_at);
      const situation = !m ? 'no_match' : !shot ? (mShot ? 'didnt_come' : 'match_not_shot') : mShot ? 'met' : 'match_not_shot';
      const score = m ? pct(p.score) : '';
      return {
        code: g.code, name: g.name, ig: g.contact_ok ? (g.ig || '') : '', contact_ok: g.contact_ok,
        next_event: g.next_event == null ? '' : g.next_event ? 'yes' : 'no',
        matched: !!m, match_name: m ? m.name : '', match_score: score,
        shot, match_shot: m ? mShot : '', carry_over: !m, situation,
        message: g.contact_ok ? DRAFTS[situation].replace('{name}', first(g.name)).replace('{match}', first(m && m.name)).replace('{score}', score) : '',
      };
    })
    .sort((a, b) => Number(b.carry_over) - Number(a.carry_over) || a.name.localeCompare(b.name));
}

const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function toCsv(rows) {
  const cols = ['code', 'name', 'ig', 'contact_ok', 'next_event', 'matched', 'match_name', 'match_score', 'shot', 'match_shot', 'carry_over', 'situation', 'message'];
  return '\uFEFF' + [cols.join(','), ...rows.map(r => cols.map(c => cell(r[c])).join(','))].join('\n') + '\n';
}
