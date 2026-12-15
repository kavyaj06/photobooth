// Card shapes from the deck, drawn as SVG so they stay crisp at any size.
//  .card.stamp  → postage-stamp card with half-circle bites along every edge (statement slides)
//  .card.wavy   → wavy-edged card inside a hand-drawn frame line ("first, the basics")
const NS = 'http://www.w3.org/2000/svg';

export function stampPath(w, h, r, step) {
  const edge = (len) => { const n = Math.max(1, Math.round(len / step)); return Array.from({ length: n }, (_, i) => (i + 0.5) * len / n); };
  let d = `M0,0`;
  for (const c of edge(w)) d += ` L${c - r},0 A${r},${r} 0 0 0 ${c + r},0`;
  d += ` L${w},0`;
  for (const c of edge(h)) d += ` L${w},${c - r} A${r},${r} 0 0 0 ${w},${c + r}`;
  d += ` L${w},${h}`;
  for (const c of edge(w).reverse()) d += ` L${c + r},${h} A${r},${r} 0 0 0 ${c - r},${h}`;
  d += ` L0,${h}`;
  for (const c of edge(h).reverse()) d += ` L0,${c + r} A${r},${r} 0 0 0 0,${c - r}`;
  return d + ' Z';
}

export function wavyPath(w, h, amp, wl, inset = 0) {
  const pts = [];
  const a = amp, s = inset;
  const wave = (t) => a + a * Math.sin(t * 2 * Math.PI / wl);
  for (let x = s; x <= w - s; x += 4) pts.push([x, s + wave(x)]);
  for (let y = s; y <= h - s; y += 4) pts.push([w - s - wave(y), y]);
  for (let x = w - s; x >= s; x -= 4) pts.push([x, h - s - wave(x)]);
  for (let y = h - s; y >= s; y -= 4) pts.push([s + wave(y), y]);
  return 'M' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L') + ' Z';
}

// slightly wobbly rectangle, like the hand-drawn frame in the deck
export function wobblyRect(w, h, j = 2.5) {
  const pts = [], seg = 60;
  const jit = (i) => Math.sin(i * 12.9898) * j;
  let i = 0;
  for (let x = 0; x <= w; x += seg) pts.push([x, jit(i++)]);
  for (let y = 0; y <= h; y += seg) pts.push([w + jit(i++), y]);
  for (let x = w; x >= 0; x -= seg) pts.push([x, h + jit(i++)]);
  for (let y = h; y >= 0; y -= seg) pts.push([jit(i++), y]);
  return 'M' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L') + ' Z';
}

function draw(el) {
  const w = el.clientWidth, h = el.clientHeight;
  if (!w || !h) return;
  let svg = el.querySelector(':scope > svg.shape');
  if (!svg) {
    svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'shape'); svg.setAttribute('aria-hidden', 'true');
    el.prepend(svg);
  }
  const small = Math.min(w, h) < 520;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  if (el.classList.contains('stamp')) {
    const r = small ? 9 : 15, step = small ? 34 : 54;
    svg.innerHTML = `<path d="${stampPath(w, h, r, step)}" fill="var(--cream)"/>`;
  } else {
    const gap = small ? 10 : 16;
    svg.innerHTML = `<path d="${wobblyRect(w, h)}" fill="none" stroke="var(--cream)" stroke-width="${small ? 3 : 4}" stroke-linejoin="round"/>` +
      `<path d="${wavyPath(w, h, small ? 4 : 6, small ? 46 : 64, gap)}" fill="var(--cream)"/>`;
  }
}

export function shapeCards(root = document) {
  const cards = root.querySelectorAll('.card.stamp, .card.wavy');
  const ro = new ResizeObserver(entries => entries.forEach(e => draw(e.target)));
  cards.forEach(c => { draw(c); ro.observe(c); });
  return ro;
}
