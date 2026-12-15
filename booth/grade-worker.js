// Runs the vintage grade off the main thread so the camera and animations never stutter.
import { gradeVintage } from './grade-core.js';
self.onmessage = (e) => {
  const { id, w, h, buf, seed } = e.data;
  const d = new Uint8ClampedArray(buf);
  gradeVintage(d, w, h, seed);
  self.postMessage({ id, buf: d.buffer }, [d.buffer]);
};
