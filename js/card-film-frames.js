/* Frame loading for the card film.
   Files:   every encoded frame is fetched once, nearest to the reader first,
            then coarse to fine. A far jump cancels downloads that no longer matter.
   Bitmaps: decoded frames are big, so only a window around the current frame is
            kept (more ahead than behind, evicted least recently used). Small
            versions of every 24th frame always stay, so there is something close
            to show after any jump. */
const MB = 1048576;
const FETCHES = 8, DECODES = 6, RETRIES = 2, ANCHOR = 24, ANCHOR_WIDTH = 720, JUMP = 72;

export class FrameStore {
  constructor({ base, type, set, coarse }) {
    Object.assign(this, { base, type, set });
    const low = (navigator.deviceMemory || 8) <= 4;
    const budget = (coarse ? (low ? 90 : 150) : low ? 200 : 340) * MB;
    this.max = Math.max(10, Math.floor(budget / (set.width * set.height * 4)));
    this.n = set.list.length;
    // Reserve enough frames to interpolate the opening even on a cold load.
    // Desktop keeps its full-resolution frames and the same motion as touch.
    this.opening = [];
    if (set.list[0] === 1) {
      let last = 0;
      this.opening.push(0);
      for (let i = 1; i < this.n && set.list[last] < 94; i++) {
        if (set.list[i + 1] - set.list[last] > 6 || set.list[i] >= 94) {
          this.opening.push(i);
          last = i;
        }
      }
      if (this.opening.length > this.max) this.opening = [];
    }
    this.keys = [0];
    this.keyAt = set.list.map((frame, i) => {
      const gap = frame - set.list[this.keys[this.keys.length - 1]];
      if (gap >= (frame >= 380 ? 1 : 2) || i === this.n - 1) this.keys.push(i);
      return this.keys.length - 1;
    });
    this.files = new Map(); this.bitmaps = new Map(); this.anchors = new Map(); this.glints = new Map();
    this.loading = new Map(); this.decoding = new Set(); this.failed = new Map();
    this.target = 0; this.dir = 1; this.speed = 0; this.awake = false; this.dead = false;
    this.order = [];                                    // coarse to fine: every 96th, 48th, 24th, 12th ...
    const seen = new Set();
    for (const step of [96, 48, ANCHOR, 12, 6, 3, 2, 1]) {
      for (let i = 0; i < this.n; i += step) if (!seen.has(i)) { seen.add(i); this.order.push(i); }
      if (!seen.has(this.n - 1)) { seen.add(this.n - 1); this.order.push(this.n - 1); }
    }
  }

  isAnchor(i) { return i % ANCHOR === 0 || i === this.n - 1; }
  url(i) {
    const n = this.set.list[i];                         // in-between frames look like 0396.25
    return `${this.base}frame-${Number.isInteger(n) ? String(n).padStart(4, '0') : n.toFixed(2).padStart(7, '0')}.${this.type}`;
  }

  wake() { if (this.dead) return; this.awake = true; this.loadGlints(); this.pump(); }
  sleep() { this.awake = false; this.bitmaps.forEach((b) => b.close()); this.bitmaps.clear(); }
  dispose() {
    this.dead = true; this.sleep();
    this.loading.forEach((c) => c.abort());
    [this.anchors, this.glints].forEach((m) => { m.forEach((b) => b.close()); m.clear(); });
    this.files.clear();
  }

  aim(i, dir) {
    const move = i - this.target;
    this.speed = this.speed * 0.9 + Math.abs(move) * 0.1;
    if (!move && !dir) {
      if (this.speed <= 1 && this.speed / 0.9 > 1) this.pump();
      return;
    }
    this.dir = dir || Math.sign(move) || this.dir;
    this.target = i;
    if (Math.abs(move) > JUMP) {
      this.loading.forEach((ctl, k) => { if (Math.abs(k - i) > JUMP && !this.isAnchor(k)) ctl.abort(); });
    }
    this.pump();
  }

  /* closest picture that can be drawn right now */
  best(i) {
    let hit = null;
    const look = (map, kind) => map.forEach((bitmap, k) => {
      const d = Math.abs(k - i) + (kind === 'a' ? 0.5 : 0);
      if (!hit || d < hit.d) hit = { bitmap, d, index: k, key: kind + k };
    });
    look(this.bitmaps, 'f'); look(this.anchors, 'a');
    if (hit && hit.key[0] === 'f') { this.bitmaps.delete(hit.index); this.bitmaps.set(hit.index, hit.bitmap); }   // most recently used
    return hit;
  }

  /* the loaded pictures just before and just after frame f */
  around(f) {
    let a = -1, b = this.n;
    this.bitmaps.forEach((_, k) => { const at = this.set.list[k]; if (at <= f && k > a) a = k; if (at >= f && k < b) b = k; });
    if (a < 0 || b >= this.n) return null;
    const pick = (k) => ({ key: 'f' + k, bitmap: this.bitmaps.get(k), frame: this.set.list[k] });
    return { a: pick(a), b: pick(b) };
  }

  sweep(frame, side) { return this.glints.get(`sweep-${String(frame).padStart(4, '0')}-${side}`) || null; }

  loadGlints() {
    if (this.glintsAsked) return;
    this.glintsAsked = true;
    this.set.sweep.forEach(async (name) => {
      try {
        const b = await createImageBitmap(await (await fetch(`${this.base}${name}.${this.type}`)).blob());
        if (this.dead) b.close(); else this.glints.set(name.replace(/^hd-/, ''), b);
      } catch (e) { /* only the moving highlight is lost */ }
    });
  }

  /* frames wanted in memory, most urgent first */
  window() {
    // The render list has 1–6 pictures per frame in the fastest passages.
    // Keep a stable set of interpolation points ahead, then fill in the details.
    const keys = this.keys;
    let pos = this.keyAt[this.target];
    if (this.dir > 0 && keys[pos] !== this.target) pos++;
    const out = new Set();
    const add = i => { if (i >= 0 && i < this.n && out.size < this.max) out.add(i); };
    if (this.set.list[this.target] <= 94) {
      add(0); // keep the moving fill registered to the front plate
      if (this.target === 0) this.opening.forEach(add);
    }
    const count = Math.floor(this.max * (this.speed > 1 ? 0.8 : 0.55));
    for (let k = 0; k < count; k++) {
      add(keys[pos + k * this.dir]);
      if (k % 4 === 0) add(keys[pos - (1 + k / 4) * this.dir]);
    }
    for (let k = 0; k < this.max && out.size < this.max; k++) {
      add(this.target + k * this.dir);
      if (k % 3 === 0) add(this.target - (1 + k / 3) * this.dir);
    }
    return [...out];
  }

  pump() {
    if (this.dead || !this.awake) return;
    const near = this.window();
    const can = (i) => !this.files.has(i) && !this.loading.has(i) && (this.failed.get(i) || 0) <= RETRIES;
    const queue = [...near.slice(0, Math.max(10, this.opening.length)), ...this.order.filter((i) => this.isAnchor(i)), ...near, ...this.keys, ...this.order];
    for (const i of queue) {
      if (this.loading.size >= FETCHES) break;
      if (can(i)) this.fetch(i);
    }
    for (const i of near) {
      if (this.decoding.size >= DECODES) break;
      if (this.files.has(i) && !this.bitmaps.has(i) && !this.decoding.has(i)) this.decode(i);
    }
  }

  async fetch(i) {
    const ctl = new AbortController();
    this.loading.set(i, ctl);
    try {
      const r = await fetch(this.url(i), { signal: ctl.signal });
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob();
      if (this.dead) return;
      this.files.set(i, blob);
      if (this.isAnchor(i)) {
        const small = await createImageBitmap(blob, { resizeWidth: ANCHOR_WIDTH, resizeQuality: 'medium' });
        if (this.dead) small.close(); else this.anchors.set(i, small);
      }
    } catch (e) {
      if (e.name !== 'AbortError') this.failed.set(i, (this.failed.get(i) || 0) + 1);
    } finally {
      this.loading.delete(i);
      this.pump();
    }
  }

  async decode(i) {
    this.decoding.add(i);
    try {
      const b = await createImageBitmap(this.files.get(i));
      if (this.dead || !this.awake || Math.abs(i - this.target) > this.max * 3) b.close();
      else { this.bitmaps.set(i, b); this.evict(); }
    } catch (e) {
      this.files.delete(i); this.failed.set(i, (this.failed.get(i) || 0) + 1);
    } finally {
      this.decoding.delete(i);
      this.pump();
    }
  }

  evict() {
    if (this.bitmaps.size <= this.max) return;
    const wanted = new Set(this.window());
    for (const [k, b] of this.bitmaps) {
      if (this.bitmaps.size <= this.max) break;
      if (!wanted.has(k)) { b.close(); this.bitmaps.delete(k); }
    }
  }
}

// A single sequential response covers the whole motion on both layouts. Decode
// two pictures at a time, retaining the small frames across direction changes.
export class PackedStore extends FrameStore {
  static async open(response) {
    if (!response?.ok || !response.body) return null;
    const reader = response.body.getReader();
    let bytes = new Uint8Array(0);
    try {
      const fill = async n => {
        while (bytes.length < n) {
          const { done, value } = await reader.read();
          if (done) throw new Error('Incomplete frame header');
          const next = new Uint8Array(bytes.length + value.length);
          next.set(bytes); next.set(value, bytes.length); bytes = next;
        }
      };
      await fill(4);
      const start = 4 + new DataView(bytes.buffer).getUint32(0, true);
      await fill(start);
      const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(4, start)));
      return { reader, meta, initial: bytes.subarray(start) };
    } catch { reader.cancel().catch(() => {}); return null; }
  }

  constructor(options, pack, painter) {
    super(options);
    this.painter = painter;
    this.max = this.n;
    this.upgrades = new Set();
    this.through = -1;
    this.readFrames(pack);
  }

  sleep() {
    super.sleep();
    this.through = -1;
    this.upgrades.clear();
  }

  // Prioritize the actual motion over four optional lighting overlays.
  loadGlints() {
    if (this.finished || this.files.size >= this.n) super.loadGlints();
  }

  async readFrames({ reader, meta, initial }) {
    const offsets = meta.offsets;
    const bytes = new Uint8Array(offsets.at(-1));
    let filled = 0, index = 0;
    const append = chunk => {
      bytes.set(chunk, filled);
      filled += chunk.length;
      while (index + 1 < offsets.length && filled >= offsets[index + 1]) {
        const frame = bytes.subarray(offsets[index], offsets[index + 1]);
        // Pass two omits the two full-resolution end poses.
        const i = index < this.n ? index : index - this.n + 1;
        this.files.set(i, new Blob([frame], { type: 'image/webp' }));
        if (this.bitmaps.has(i)) this.upgrades.add(i);
        index++;
      }
      if (this.awake) this.loadGlints();
      this.pump();
    };
    try {
      append(initial);
      while (index + 1 < offsets.length && !this.dead) {
        const { value, done } = await reader.read();
        if (done) break;
        append(value);
      }
    } catch { /* Remaining pictures can still load separately. */ }
    finally {
      reader.cancel().catch(() => {});
      this.finished = true;
      if (this.awake) this.loadGlints();
      this.pump();
    }
  }

  aim(i, dir) {
    const wasMoving = this.speed > 0.25;
    super.aim(i, dir);
    if (wasMoving && this.speed <= 0.25 && this.upgrades.size) this.pump();
  }

  async decode(i) {
    this.decoding.add(i);
    this.upgrades.delete(i);
    const file = this.files.get(i);
    try {
      const bitmap = await createImageBitmap(file);
      if (this.dead || !this.awake) { bitmap.close(); return; }
      const ready = this.painter.prepare?.(bitmap) || bitmap;
      this.bitmaps.get(i)?.close();
      this.bitmaps.set(i, ready);
      while (this.bitmaps.has(this.through + 1)) this.through++;
      if (this.files.get(i) !== file) this.upgrades.add(i);
    } catch {
      if (this.files.get(i) === file) this.files.delete(i);
      this.failed.set(i, (this.failed.get(i) || 0) + 1);
    } finally {
      this.decoding.delete(i);
      this.pump();
    }
  }

  window() {
    const order = [this.target, this.n - 1, 0];
    for (let i = 1; i < this.n; i++) {
      if (this.target + this.dir * i >= 0 && this.target + this.dir * i < this.n)
        order.push(this.target + this.dir * i);
      if (this.target - this.dir * i >= 0 && this.target - this.dir * i < this.n)
        order.push(this.target - this.dir * i);
    }
    return order;
  }

  pump() {
    if (!this.awake || this.dead || this.decoding.size >= 2) return;
    // During a fast swipe, prioritize coverage over replacing usable pictures.
    const upgrade = this.upgrades.size && this.speed <= 0.25;
    if (this.bitmaps.size === this.n && !upgrade) return;
    for (const i of this.window()) {
      if (this.decoding.has(i) || (this.bitmaps.has(i) && !(upgrade && this.upgrades.has(i)))) continue;
      if (this.files.has(i)) this.decode(i);
      else if (this.finished && this.loading.size < 3 && !this.loading.has(i) &&
               (this.failed.get(i) || 0) <= RETRIES) this.fetch(i);
      if (this.decoding.size >= 2) break;
    }
  }
}
