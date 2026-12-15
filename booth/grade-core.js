// strngrs "booth film" grade: direct-flash black & white with warm silver toning.
// Pure functions on RGBA bytes so they can run in a worker (grade-worker.js) or on the main thread.

// separable box blur, repeated for a smooth (near-gaussian) result
export function boxBlur(src, W, H, r, passes = 3) {
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  const n = 2 * r + 1, cx = v => (v < 0 ? 0 : v >= W ? W - 1 : v), cy = v => (v < 0 ? 0 : v >= H ? H - 1 : v);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) {
      const row = y * W; let s = 0;
      for (let k = -r; k <= r; k++) s += a[row + cx(k)];
      for (let x = 0; x < W; x++) { b[row + x] = s / n; s += a[row + cx(x + r + 1)] - a[row + cx(x - r)]; }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += b[cy(k) * W + x];
      for (let y = 0; y < H; y++) { a[y * W + x] = s / n; s += b[cy(y + r + 1) * W + x] - b[cy(y - r) * W + x]; }
    }
  }
  return a;
}

// warm silver-gelatin ramp: deep brown-black → warm grey → cream white
const RAMP = [[0, [17, 12, 10]], [0.45, [123, 112, 99]], [1, [247, 240, 224]]];
function toneOf(v) {
  for (let k = 1; k < RAMP.length; k++) {
    const [p1, c1] = RAMP[k], [p0, c0] = RAMP[k - 1];
    if (v <= p1) { const t = (v - p0) / (p1 - p0); return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t]; }
  }
  return RAMP[RAMP.length - 1][1];
}

export function gradeVintage(d, W, H, seed = Math.random()) {
  let rs = seed * 1e9 | 0;                      // small deterministic PRNG so one photo looks consistent
  const rnd = () => ((rs = (rs * 1664525 + 1013904223) | 0) >>> 0) / 4294967296;
  const between = (a, b) => a + rnd() * (b - a);
  const N = W * H, L = new Float32Array(N);
  for (let i = 0; i < N; i++) L[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;

  // 1. a little softness, like an old booth lens
  const soft = boxBlur(L, W, H, 1, 2);
  for (let i = 0; i < N; i++) L[i] = L[i] * 0.35 + soft[i] * 0.65;

  // 2. on-camera flash: bright where the face is, falling off toward the corners
  const gain = between(1.0, 1.1), fx = W * between(0.42, 0.58), fy = H * between(0.38, 0.5), far = Math.hypot(W, H) / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, dist = Math.min(Math.hypot(x - fx, (y - fy) * 1.2) / far, 1.2);
    L[i] = Math.pow(Math.max(0, L[i] * gain * (1.15 - 0.55 * Math.pow(dist, 2.1))), 1.15);
  }

  // 3. local contrast (big-radius unsharp) + a soft S-curve for the glossy look
  const base = boxBlur(L, W, H, 7);
  for (let i = 0; i < N; i++) {
    let v = L[i] + 0.5 * (L[i] - base[i]);
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    L[i] = v * 0.3 + v * v * (3 - 2 * v) * 0.7;
  }

  // 4. highlight bloom
  const hi = new Float32Array(N);
  for (let i = 0; i < N; i++) hi[i] = Math.max(0, (L[i] - 0.64) / 0.36);
  const g1 = boxBlur(hi, W, H, 5), g2 = boxBlur(hi, W, H, 14);
  for (let i = 0; i < N; i++) { const g = Math.min(1, g1[i] * 0.65 + g2[i] * 0.35); L[i] = 1 - (1 - L[i]) * (1 - g); }

  // 5. film grain (strongest in the mid-tones) and the warm silver tone
  for (let i = 0; i < N; i++) {
    let v = L[i] + (rnd() + rnd() + rnd() - 1.5) * 0.06 * (0.45 + 2.2 * L[i] * (1 - L[i]));
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    const [r, g, b] = toneOf(v);
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b;
  }
}

// plain black & white (the original booth look)
export function gradeMono(d, k = 1.15, b = 0) {
  for (let i = 0; i < d.length; i += 4) {
    let y = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
    y = (y - 128) * k + 128 + b; y = y < 0 ? 0 : y > 255 ? 255 : y;
    d[i] = d[i + 1] = d[i + 2] = y;
  }
}
