/* Draws the card at any moment between two rendered pictures.
   The card is five layers, each a rigid box, and track.json says exactly where every
   box is in every picture. For each pixel we find the layer and the point on it that
   are there now, look that point up in the picture before and the picture after, and
   mix the two. So the card moves continuously, not in steps, and every pixel is still
   Blender's. Parts that fly free of their layer are only mixed. */
const VERT = `#version 300 es
in vec2 p; out vec2 at; void main() { at = p; gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float;
in vec2 at; out vec4 color;
uniform sampler2D A, B, G;            // before, after, moving highlight
uniform float mixAB, glint, fillWeight;
uniform mat4 fillView;
uniform int fillLayer, body;
uniform float edgeWeight, chipLift, detailLod;
uniform vec4 span[5];                 // center and half-size enclosing A, B and now
uniform bool warp;
uniform mat4 mA[5], mB[5], mT[5];     // layer to clip space, for A, B and now
uniform mat4 iA[5], iB[5], iT[5];     // and back
uniform vec3 lo[5], hi[5];            // each layer's box

vec3 look(sampler2D s, vec2 q) {
#ifdef PHONE_STACK
  // Only the 4:3 stack textures omit the two black side margins. Restore
  // the complete 16:9 coordinates before blending with adjacent poses.
  ivec2 size = textureSize(s, 0);
  if (size.x * 3 == size.y * 4) {
    q.x *= 4. / 3.;
    float fade = 1. - smoothstep(.96, 1., abs(q.x));
    return textureLod(s, vec2(q.x * .5 + .5, .5 - q.y * .5), 0.).rgb * fade;
  }
#endif
  return textureLod(s, vec2(q.x * .5 + .5, .5 - q.y * .5), 0.).rgb;
}

/* first point of box k that a screen position sees; w is 0 when it misses */
vec4 hit(int k, mat4 inv, vec2 q, float grow) {
  vec4 n = inv * vec4(q, -1., 1.), f = inv * vec4(q, 1., 1.);
  vec3 o = n.xyz / n.w, d = f.xyz / f.w - o;
  vec3 low = lo[k], high = hi[k];
  if (body == 0) low.z = -.85;       // closed, relative to the front
  if (body == 4) high.z = 1.312;     // closed, relative to the tray
  vec3 t0 = (low - grow - o) / d, t1 = (high + grow - o) / d;
  vec3 a = min(t0, t1), b = max(t0, t1);
  float near = max(max(a.x, a.y), a.z), far = min(min(b.x, b.y), b.z);
  return near <= far ? vec4(o + d * near, 1.) : vec4(0.);
}
vec3 on(mat4 m, vec3 p) { vec4 c = m * vec4(p, 1.); return c.xyz / c.w; }

bool outside(int i, vec2 q) {
  return any(greaterThan(abs(q - span[i].xy), span[i].zw));
}
void main() {
  vec3 c;
  if (!warp) c = look(A, at);
  else {
    int k = -1; vec3 point; float front = 2.;
    for (int i = 0; i < 5; i++) {     // the nearest layer here, now
      if ((body >= 0 && i != body) || outside(i, at)) continue;
      vec4 h = hit(i, iT[i], at, .12);
#ifdef PHONE_STACK
      // The stack is parallel and viewed from above. The first hit wins.
      if (body < 0 && h.w > 0.) { k = i; point = h.xyz; break; }
#endif
      if (h.w > 0.) { float z = on(mT[i], h.xyz).z; if (z < front) { front = z; k = i; point = h.xyz; } }
    }
    if (k >= 0) {
      vec3 pa = on(mA[k], point), pb = on(mB[k], point);
      float a = 1., b = 1.;           // 0 where another layer hides this point in that picture
      if (body < 0) for (int i = 0; i < 5; i++) if (i != k) {
#ifdef PHONE_STACK
        if (i > k) break;
#endif
        if (!outside(i, pa.xy)) {
          vec4 h = hit(i, iA[i], pa.xy, 0.);
          if (h.w > 0. && on(mA[i], h.xyz).z < pa.z - 2e-5) a = 0.;
        }
        if (!outside(i, pb.xy)) {
          vec4 h = hit(i, iB[i], pb.xy, 0.);
          if (h.w > 0. && on(mB[i], h.xyz).z < pb.z - 2e-5) b = 0.;
        }
      }
      float w = a == b ? mixAB : b;
      c = mix(look(A, pa.xy), look(B, pb.xy), w);
      if (k == fillLayer && (fillWeight > 0. || edgeWeight > 0.)) {
        // Track the original engraving on the rounded titanium plate.
        // Its narrow left bevel can be smaller than one preview texel.
        vec2 q = abs(point.xy) - (hi[k].xy - 3.18);
        float border = min(max(q.x,q.y),0.) + length(max(q,0.)) - 3.18;
        float rim = smoothstep(-6., -2., border) * (1. - smoothstep(.02, .2, border));
        // The EMV module rises across this corner of the plate.
        float chip = (1. - smoothstep(-27., -21., point.x)) * smoothstep(13., 18., point.y);
        rim *= 1. - chipLift * chip;
        vec2 uv = on(fillView, point).xy * vec2(.5, -.5) + .5;
        vec3 detail = textureLod(G, uv, detailLod).rgb;
        // Keep the moving softbox visible across the engraving. Never
        // paint a dark stationary band over the reflection.
        c = mix(c, detail, fillWeight);
        c = mix(c, max(detail, .92 * c), edgeWeight * rim);
      }
    } else {                          // backdrop: prefer the picture where the card is not in the way
      float a = 1., b = 1.;
      for (int i = 0; i < 5; i++) {
        if ((body >= 0 && i != body) || outside(i, at)) continue;
#ifdef PHONE_STACK
        if (a == 0. && b == 0.) break;
#endif
        a *= 1. - hit(i, iA[i], at, .3).w;
        b *= 1. - hit(i, iB[i], at, .3).w;
      }
      float w = a + b < .5 ? mixAB : b * mixAB / max(1e-4, a * (1. - mixAB) + b * mixAB);
      if (a > .5 && b < .5) w = 0.; if (b > .5 && a < .5) w = 1.;
      c = mix(look(A, at), look(B, at), w);
    }
  }
  if (glint > 0.) c = mix(c, look(G, at), glint);
  c *= smoothstep(-1., -.84, at.y);   // the lit floor must not end in a line
  color = vec4(c, 1.);
}`;

const SLOTS = 6;

const LAYERS = 5;

/* 4x4, row by row */
function invert(m) {
  const a = [0, 1, 2, 3].map((r) => [...m.slice(r * 4, r * 4 + 4), ...[0, 1, 2, 3].map((c) => +(c === r))]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let k = 0; k < 8; k++) a[c][k] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r][c]; if (f) for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k]; }
  }
  return a.flatMap((r) => r.slice(4));
}
const invertAll = (list) => { const out = []; for (let k = 0; k < LAYERS; k++) out.push(...invert(list.slice(k * 16, k * 16 + 16))); return out; };

// All five layers use one clock. Smooth their tracked transforms over a
// symmetric interval of scroll progress rather than filtering past paints.
// The same scroll position produces the same geometry in either direction.
function stackPath(frames, pace) {
  const at = f => {
    const i = Math.floor(f) - 1;
    return pace[i] + (f - i - 1) * (pace[i + 1] - pace[i]);
  };
  const keys = Object.keys(frames).map(Number).filter(f => f >= 55 && f <= 375).sort((a,b) => a-b);
  const x = keys.map(at);
  const step = .0015, sigma = .008, start = at(80);
  const count = Math.ceil((at(355) - start) / step) + 1;
  const size = LAYERS * 16;
  const path = new Float64Array(count * size), sums = new Float64Array(count);
  // Integrate a Gaussian over the irregular Blender sample intervals once.
  for (let k = 1; k < keys.length - 1; k++) {
    const pose = frames[keys[k]];
    const radius = 4 * sigma;
    const lo = Math.max(0, Math.ceil((x[k] - start - radius) / step));
    const hi = Math.min(count - 1, Math.floor((x[k] - start + radius) / step));
    for (let i = lo; i <= hi; i++) {
      const d = (start + i * step - x[k]) / sigma;
      const weight = (x[k+1] - x[k-1]) * Math.exp(-.5 * d*d);
      sums[i] += weight;
      for (let j = 0; j < size; j++) path[i*size+j] += weight * pose[j];
    }
  }
  // All projection components have the same scale, so normalize by weight.
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < size; j++) path[i*size+j] /= sums[i];
  }
  return (f, target) => {
    if (f <= 80 || f >= 355) return;
    const t = (at(f) - start) / step;
    const i = Math.floor(t), u = t - i;
    const a = Math.min(1, (f - 80) / 15, (355 - f) / 13);
    const strength = a * a * (3 - 2*a);
    for (let j = 0; j < size; j++) {
      const k = i * size + j;
      const v = path[k] + (path[k+size] - path[k]) * u;
      target[j] += (v - target[j]) * strength;
    }
  };
}

/* Without WebGL 2: the nearest picture, as it is */
class PlainCanvas {
  constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false }); }
  setTrack() {}
  between() { return false; }
  draw(a, b, mix, glint, strength) {
    const { ctx } = this, { width, height } = this.canvas;
    ctx.globalAlpha = 1;
    if (a.bitmap.width * 3 === a.bitmap.height * 4) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(a.bitmap, width / 8, 0, width * .75, height);
    } else ctx.drawImage(a.bitmap, 0, 0, width, height);
    if (glint) { ctx.globalAlpha = strength; ctx.drawImage(glint.bitmap, 0, 0, width, height); ctx.globalAlpha = 1; }
    const shade = ctx.createLinearGradient(0, height * 0.92, 0, height);
    shade.addColorStop(0, 'rgba(0, 0, 0, 0)'); shade.addColorStop(1, '#000');
    ctx.fillStyle = shade; ctx.fillRect(0, height * 0.92, width, height * 0.08);
  }
  dispose() {}
}

/* A painter for this canvas; `lost` is called if the graphics card drops it */
export function painterFor(canvas, trackUrl, lost, phone = false) {
  let painter;
  try { painter = new WarpCanvas(canvas, phone); } catch (err) { console.warn('Card film: moving in steps.', err.message); return new PlainCanvas(canvas); }
  canvas.addEventListener('webglcontextlost', lost);
  if (trackUrl) painter.loadTrack(trackUrl);
  return painter;
}

export class WarpCanvas {
  /* throws when WebGL 2 is missing */
  constructor(canvas, phone = false) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no WebGL 2');
    this.canvas = canvas; this.track = null; this.slots = []; this.age = 0;
    const prog = gl.createProgram();
    const frag = phone ? FRAG.replace('precision highp float;', '#define PHONE_STACK\nprecision highp float;') : FRAG;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('card shader: ' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.u = Object.fromEntries(['A', 'B', 'G', 'mixAB', 'glint', 'fillWeight', 'fillView', 'fillLayer', 'span', 'body', 'edgeWeight', 'chipLift', 'detailLod', 'warp', 'mA', 'mB', 'mT', 'iA', 'iB', 'iT', 'lo', 'hi'].map((n) => [n, gl.getUniformLocation(prog, n)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
    ['A', 'B', 'G'].forEach((n, i) => gl.uniform1i(this.u[n], i));
  }

  loadTrack(url) {
    fetch(url, { cache: 'no-cache' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('track ' + r.status)))
      .then(t => this.setTrack(t))
      .catch(err => console.warn('Card film: moving in steps.', err.message));
  }

  /* track.json */
  setTrack(track, pace = null) {
    this.stack = pace ? stackPath(track.frames, pace) : null;
    this.track = track.frames; this.inverse = new Map();
    this.boxes = track.boxes;
    this.spans = new Float32Array(4 * LAYERS);
    // The intervals are irregular, especially around the moving components.
    // Precompute per-frame derivatives from the neighboring Blender poses.
    const keys = Object.keys(this.track).map(Number).sort((a,b) => a-b);
    this.slopes = new Map();
    for (let i = 1; i < keys.length - 1; i++) {
      const [a,m,b] = [keys[i-1],keys[i],keys[i+1]];
      if (m < 90) continue;
      const A = this.track[a], M = this.track[m], B = this.track[b];
      this.slopes.set(m, M.map((v,j) => {
        const left = (v - A[j]) / (m-a), right = (B[j] - v) / (b-m);
        // A layer that has come to rest must not overshoot or reverse.
        return left * right <= 0 ? 0 : 2 * left * right / (left + right);
      }));
    }
    this.gl.uniform3fv(this.u.lo, track.boxes.flatMap((b) => b[0])); this.gl.uniform3fv(this.u.hi, track.boxes.flatMap((b) => b[1]));
  }

  /* do we know where the layers are in both frames? */
  between(a, b) { return !!this.track && !!this.track[a] && !!this.track[b] && b - a <= 6; }

  // Mobile frames are uploaded once at decode time. Release the CPU copy
  // immediately, then draw by binding an existing texture during a swipe.
  prepare(bitmap) {
    const gl = this.gl, tex = gl.createTexture();
    if (!tex) return bitmap;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    // Prefilter the reference plates once. Foreshortening otherwise
    // turns a thin bevel into a dotted line as it approaches horizontal.
    const plate = bitmap.width >= 1280;
    if (plate) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, plate ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const width = bitmap.width;
    bitmap.close();
    return { tex, width, close: () => gl.deleteTexture(tex) };
  }

  texture(unit, key, bitmap) {
    if (bitmap.tex) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, bitmap.tex);
      return;
    }
    const gl = this.gl;
    let s = this.slots.find((x) => x.key === key);
    gl.activeTexture(gl.TEXTURE0 + unit);
    if (!s) {
      if (this.slots.length < SLOTS) { s = { tex: gl.createTexture() }; this.slots.push(s); } else s = this.slots.reduce((x, y) => (x.used < y.used ? x : y));
      s.key = key;
      gl.bindTexture(gl.TEXTURE_2D, s.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    } else gl.bindTexture(gl.TEXTURE_2D, s.tex);
    s.used = ++this.age;
  }

  inv(frame) {
    if (!this.inverse.has(frame)) this.inverse.set(frame, invertAll(this.track[frame]));
    return this.inverse.get(frame);
  }

  // Conservative projected bounds for the three poses. Do the projection
  // once per layer so a phone can skip most fragment intersection tests.
  bounds(A, B, T, body) {
    for (let i = 0; i < LAYERS; i++) {
      if (body >= 0 && i !== body) continue;
      const [lo, hi] = this.boxes[i];
      const j = i * 16;
      let left = 2, right = -2, bottom = 2, top = -2;
      for (const m of [A, B, T]) {
        for (let corner = 0; corner < 8; corner++) {
          const x = corner & 1 ? hi[0] + .31 : lo[0] - .31;
          const y = corner & 2 ? hi[1] + .31 : lo[1] - .31;
          const z = corner & 4 ? (body === 4 ? 1.312 : hi[2]) + .31 : (body === 0 ? -.85 : lo[2]) - .31;
          const w = m[j+12]*x + m[j+13]*y + m[j+14]*z + m[j+15];
          const u = (m[j]*x + m[j+1]*y + m[j+2]*z + m[j+3]) / w;
          const v = (m[j+4]*x + m[j+5]*y + m[j+6]*z + m[j+7]) / w;
          left = Math.min(left, u); right = Math.max(right, u);
          bottom = Math.min(bottom, v); top = Math.max(top, v);
        }
      }
      const o = 4*i;
      this.spans[o] = (left + right) / 2; this.spans[o+1] = (top + bottom) / 2;
      this.spans[o+2] = (right - left) / 2; this.spans[o+3] = (top - bottom) / 2;
    }
    this.gl.uniform4fv(this.u.span, this.spans);
  }

  /* a and b: { key, bitmap, frame }; without b, a is drawn as it is */
  draw(a, b = null, mix = 0, glint = null, strength = 0, fill = null) {
    const { gl, u } = this, { width, height } = this.canvas;
    gl.viewport(0, 0, width, height);
    this.texture(0, a.key, a.bitmap);
    gl.uniform1i(u.warp, b ? 1 : 0);
    if (b) {
      this.texture(1, b.key, b.bitmap);
      const A = this.track[a.frame], B = this.track[b.frame];
      // Derive tangents from equally spaced neighbors at either resolution.
      // For fractional desktop samples use the adjacent Blender poses.
      const gap = b.frame - a.frame, step = gap === 6 ? 6 : 1;
      const P = this.track[a.frame - step], Q = this.track[b.frame + step];
      const curved = b.frame <= 97 && gap > 0 && P && Q;
      const start = this.slopes.get(a.frame), end = this.slopes.get(b.frame);
      const T = A.map((v, i) => {
        const delta = B[i] - v;
        const linear = v + delta * mix;
        if (!curved && !(start && end)) return linear;
        const slopeA = curved ? (B[i] - P[i]) * gap / (gap + step) : start[i] * gap;
        const slopeB = curved ? (Q[i] - v) * gap / (gap + step) : end[i] * gap;
        return linear + mix * (1 - mix) * ((1 - mix) * (slopeA - delta) + mix * (delta - slopeB));
      });
      if (this.stack) this.stack(a.frame + mix * gap, T);
      // The boards cannot occlude one another through a closed plate.
      const body = b.frame <= 80 || a.frame >= 355 ? (fill?.layer ?? 0) : -1;
      // Choose one stable mip level from projected plate area. Automatic
      // derivatives cross depth boundaries and make the edge shimmer.
      if (fill && !glint) {
        const j = fill.layer * 16;
        const area = m => Math.abs(m[j] * m[j+5] - m[j+1] * m[j+4]) / (m[j+15] * m[j+15]);
        const ratio = area(this.track[fill.frame]) / Math.max(1e-9, area(T));
        const lod = Math.log2(fill.bitmap.width / width * Math.sqrt(ratio));
        gl.uniform1f(u.detailLod, Math.max(0, Math.min(1.6, lod - .15)));
      }
      gl.uniform1i(u.body, body);
      this.bounds(A, B, T, body);
      gl.uniform1f(u.mixAB, mix);
      gl.uniformMatrix4fv(u.mA, true, A); gl.uniformMatrix4fv(u.mB, true, B);
      gl.uniformMatrix4fv(u.iA, true, this.inv(a.frame)); gl.uniformMatrix4fv(u.iB, true, this.inv(b.frame));
      gl.uniformMatrix4fv(u.mT, true, T); gl.uniformMatrix4fv(u.iT, true, invertAll(T));
    }
    // Project the reference through the tracked plane of the visible side.
    let weight = 0, edge = 0;
    if (b && fill && !glint) {
      const f = a.frame + mix * (b.frame - a.frame);
      const smooth = x => { const v = Math.min(1, Math.max(0, x)); return v*v*(3-2*v); };
      if (f < 83) weight = 0.79 * smooth((f - 1) / 28) * (1 - smooth((f - 63) / 20));
      else if (fill.layer === 4) weight = 0.70 * smooth((f - 395) / 4) * (1 - smooth((f - 420) / 2));
      else if (f < 395) weight = 0.68 * smooth((f - 290) / 44) * (1 - smooth((f - 390) / 5));
      else weight = 0.55 * smooth((f - 422) / 6) * (1 - smooth((f - 430) / 14));
      const visible = f < 395 ? 1 - smooth((f - 388) / 7)
        : f < 422 ? smooth((f - 395) / 5) * (1 - smooth((f - 417) / 5))
        : smooth((f - 422) / 6);
      edge = 0.90 * visible;
      gl.uniform1f(u.chipLift, smooth((f - 168) / 10) * (1 - smooth((f - 274) / 14)));
      const offset = fill.layer * 16;
      gl.uniform1i(u.fillLayer, fill.layer);
      gl.uniformMatrix4fv(u.fillView, true, this.track[fill.frame].slice(offset, offset + 16));
      this.texture(2, 'fill' + fill.frame, fill.bitmap);
    }
    gl.uniform1f(u.fillWeight, weight);
    gl.uniform1f(u.edgeWeight, edge);
    gl.uniform1f(u.glint, glint ? strength : 0);
    if (glint) this.texture(2, glint.key, glint.bitmap);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() { this.slots.forEach((s) => this.gl.deleteTexture(s.tex)); this.slots = []; }
}
