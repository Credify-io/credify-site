/* Scroll-driven card film: a pre-rendered image sequence drawn on a canvas.
   The section is several screens tall and its stage is sticky, so the page
   scrolls normally (no snapping, no hijacking). All input types share the same
   animation-frame sampler and springs. At the first and last frame the card
   keeps floating and answers the pointer.
   How to re-render or change the frames: card-animation/README.md */
import { FrameStore, PackedStore } from '/js/card-film-frames.js?v=glide23';
import { painterFor } from '/js/card-film-warp.js?v=stack24';

const BASE = '/assets/card-film/';
const FLOAT_OUT = [4, 52];       // live motion fades away between these frames
const FLOAT_IN = [436, 450];     // and comes back between these
const INTRO = 0.264;              // match the opening of the 390 × 844 phone layout
const HOLD = 0.065;               // last share of the scroll: the card has arrived, faces the reader and stays
const FILL = 0.94;               // most of the stage width the product may use
const CARD = { x: 0.0113, y: 0.0202, height: 0.71 };   // first picture: how far the card sits off center, and its height, as shares of the picture
const CLEAR = 22;                // pixels kept free above and below the waiting card
const FOLLOW = 10;               // how firmly the film follows the scroll, per second. Critically damped, so it eases out and never overshoots
// Size of the picture against a full-height fit, by frame: leaves clear space
// around the card, and evens out the camera moving closer towards the end
const ZOOM = {
  desktop: [[1, 0.9], [130, 0.8], [315, 0.8], [450, 0.72]],
  portrait: [[1, 1], [35, 0.92], [450, 0.92]],
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const zoomAt = (keys, f) => {
  const k = Math.max(1, keys.findIndex(([at]) => at >= f));
  const [a, from] = keys[k - 1], [b, to] = keys[k];
  return from + (to - from) * smooth((f - a) / (b - a));
};
/* index of the last value that is not above v, in a rising list */
const before = (list, v) => {
  let lo = 0, hi = list.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m] <= v) lo = m; else hi = m - 1; }
  return lo;
};
const coarse = window.matchMedia('(pointer: coarse)').matches;

const section = document.querySelector('[data-card-film]');
if (section) start(section).catch((err) => goStatic(section, err));

/* No motion wanted, data saver on, or something failed: two stills instead. */
function goStatic(el, err) {
  if (err) console.warn('Card film: showing stills instead.', err);
  el.parentElement.classList.remove('is-playing');
  el.classList.add('is-static');
}

async function start(el) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduce.matches || (navigator.connection && navigator.connection.saveData)) return goStatic(el);

  const stage = el.querySelector('.card-film-stage');
  const canvas = el.querySelector('canvas');
  const message = el.querySelector('.card-process');
  const sticky = document.getElementById('sticky-cta');
  let openScale = 1, openShift = 0;
  const poster = el.querySelector('.card-film-poster img');
  let pack, manifest, painter, stop;
  function resetPoster() {
    el.classList.remove('is-loading');
    poster.style.removeProperty('width');
    poster.style.removeProperty('height');
    poster.style.removeProperty('transform');
  }
  // Use the faster-to-decode WebP sequence for scrubbing.
  const type = 'webp';

  const state = { at: 0 };                             // how far the reader has scrolled, 0 to 1
  const view = { at: 0, shown: 0, speed: 0, catchUp: 0, fresh: true };       // what is shown: eased towards it
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };

  el.film = { drawn: 0, missed: 0 };
  let set, store, detail, zoom, backIndex, lastImage, raf = 0, visible = false, drawn = '', sweep = 0, time = 0, prev = 0;

  // Center frame one in the space below the hero until the copy scrolls away.
  const hero = document.querySelector('.hero');
  const copy = coarse ? hero.querySelector('.wrap') : hero;
  let copyTravel = 0;
  const navHeight = () => parseFloat(getComputedStyle(stage).top) || 0;
  const pageTop = (n) => n.getBoundingClientRect().top + window.scrollY;
  // The copy sets the initial pose, never the duration of the opening.
  const endAt = () => pageTop(el) + el.offsetHeight - stage.offsetHeight - navHeight();
  let wait = 0, room = 0, copyBottom = 0, endScroll = 0;
  let cw = 0, ch = 0, middle = 0;

  // Wheel and touch samples can repeat across paints. Keep velocity between
  // samples so the card never alternates between a big step and a small one.
  const rise = { at: 0, speed: 0, shown: 0, cadence: 1000 / 60 };
  function followRise(scroll, dt) {
    // On the way back keep the stage centered until the layers are shut.
    // Ease into the landing during the last part of the tilt.
    const target = Math.max(clamp01(scroll / wait), smooth((view.shown - 0.004) / 0.09));
    if (view.fresh) { rise.at = rise.shown = target; rise.speed = 0; }
    // Absorb isolated late paints without limiting a sustained 30 Hz display.
    if (dt > 0) rise.cadence += (Math.min(dt, 34) - rise.cadence) * 0.16;
    const t = Math.min(dt, rise.cadence * 1.14) / 1000, omega = 21;
    // Both directions use the same velocity cap and damping.
    const reach = 2 * 2.65 / omega;
    const goal = rise.at + Math.max(-reach, Math.min(target - rise.at, reach));
    const offset = rise.at - goal, decay = Math.exp(-omega * t);
    const c = rise.speed + omega * offset;
    rise.at = goal + (offset + c * t) * decay;
    rise.speed = (rise.speed - omega * c * t) * decay;
    if (Math.abs(rise.at - target) < 0.0001 && Math.abs(rise.speed) < 0.002) {
      rise.at = target;
      rise.speed = 0;
    }
    // Safari can deliver several identical scroll samples followed by a
    // burst. Filter the residual ripple, never the page's native scrolling.
    rise.shown += (rise.at - rise.shown) * (1 - Math.exp(-t / 0.040));
    if (Math.abs(rise.at - rise.shown) < 0.0001) rise.shown = rise.at;

    // On touch, keep both layers sticky. Compensating for native scrolling
    // with a sampled scrollY makes the text oscillate on a short return.
    if (coarse) {
      el.film.rising = Math.abs(target - rise.shown) > 0.001;
      copy.style.transform = `translate3d(0,${(-copyTravel * rise.shown).toFixed(2)}px,0)`;
    } else {
      // A quick return can reach the top before the film has settled.
      const lift = Math.min(0, scroll - wait * rise.shown);
      copy.style.transform = lift < -0.1 ? `translateY(${lift.toFixed(2)}px)` : '';
    }
  }

  function lead() {
    const x = clamp01(rise.shown);
    const left = 1 - (0.6 * x + 0.4 * smooth(x));
    el.classList.toggle('is-waiting', left > 0);
    if (!left) return { y: 0, size: 1 };
    const full = CARD.height * ch * zoom[0][1];
    const clearance = Math.max(CLEAR, Math.min(room * 0.09, 56));
    const size = Math.min(1, Math.max(0.1, (room - 2 * clearance) / full));
    return { y: (copyBottom + room / 2 - middle) * left, size: 1 - (1 - size) * left };
  }

  function measure() {
    const w = stage.clientWidth, h = stage.clientHeight;
    const portrait = w / h < 1;
    zoom = ZOOM[portrait ? 'portrait' : 'desktop'];
    endScroll = endAt();
    wait = INTRO * endScroll;
    middle = navHeight() + h / 2;
    copyBottom = pageTop(el) + hero.offsetHeight;
    copyTravel = Math.max(wait, copyBottom + 4);
    room = navHeight() + h - copyBottom;
    stage.style.setProperty('--copy-height', hero.offsetHeight + 'px');
    return { w, h, portrait };
  }

  function layout() {
    const { w, h, portrait } = measure();
    const name = (pack ? coarse : portrait) && manifest.sets.phone ? 'phone' : 'desktop';
    if (!set || set.name !== name) {
      if (store) store.dispose();
      tiltBuffered = false;
      set = { name, ...manifest.sets[name] };
      const options = { base: BASE + name + '/', type, set, coarse };
      if (pack) {
        set.list = pack.meta.list;
        if (pack.meta.sweep) set.sweep = pack.meta.sweep;
      }
      backIndex = indexOf(409);
      store = pack ? new PackedStore(options, pack, painter) : new FrameStore(options);
      if (pack && !coarse) {
        // Keep the preview on the GPU while the 1080p images catch up.
        // Leave room for it within the existing desktop memory budget.
        detail = new FrameStore({ ...options, set: { ...manifest.sets.desktop, sweep: [] } });
        detail.max = Math.max(12, detail.max - 16);
      }
      store.aim(indexOf(frameAt(state.at)), 1);
      if (visible) store.wake();
    }
    const scale = Math.min(h / set.height, (w * FILL) / (set.width * set.content));
    // Keep the thin metal rim at screen resolution. The mobile renderer
    // limits expensive layer tests to the part of the canvas that needs them.
    const mobile = pack && coarse;
    const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 3 : 2);
    cw = Math.round(set.width * scale); ch = Math.round(set.height * scale);
    const width = Math.min(mobile ? 1728 : set.width, Math.round(cw * dpr));
    if (canvas.width !== width || canvas.height !== Math.round(width * set.height / set.width)) {
      canvas.width = width;
      canvas.height = Math.round(width * set.height / set.width);
    }
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    // Reserve a fixed line above the highest open layer. Fit the full
    // stack between that line and the sticky button on shorter screens.
    const gap = Math.min(40, Math.max(14, 0.04 * h));
    const floor = h / 2 - (sticky?.offsetHeight || 0) - 10;
    const offset = Math.min(ch * 0.335 + gap, h / 2 - message.offsetHeight - gap * 0.6);
    stage.style.setProperty('--process-offset', offset + 'px');
    // In the rendered sequence the top and bottom extend 46% and 50%
    // of the picture height from its center at maximum separation.
    const top = offset - gap;
    const height = Math.min(ch * zoomAt(zoom, 210), (top + floor) / 0.96);
    openScale = height / (ch * zoomAt(zoom, 210));
    openShift = Math.min(floor - 0.50 * height, Math.max(0, 0.46 * height - top));
    // The front face occupies 72% of the final frame, centered vertically.
    stage.style.setProperty('--card-half', ch * zoom[zoom.length - 1][1] * 0.36 + 'px');
    drawn = '';
  }

  // Use the same spring, dimensions and center while the frames load.
  // The first canvas draw replaces the moving poster in a single paint.
  let priming = true, tiltBuffered = false, requestedTrack = false;
  function startPoster() {
    el.parentElement.classList.add('is-playing');
    el.classList.add('is-loading');
    const { w, h } = measure();
    cw = Math.round(Math.min(h * 16 / 9, w * FILL / (coarse ? 0.714 : 0.715)));
    ch = Math.round(cw * 9 / 16);
    poster.style.width = cw + 'px';
    poster.style.height = ch + 'px';
    visible = true;
    tick(performance.now());
  }
  startPoster();
  function drawPoster() {
    const from = lead(), scale = zoom[0][1] * from.size;
    const dx = -CARD.x * cw * scale, dy = from.y - CARD.y * ch * scale;
    poster.style.transform = `translate(-50%, -50%) translate(${dx}px,${dy}px) scale(${scale})`;
  }
  try {
    // Compile before the first gesture, not when a slow network delivers
    // the stream header halfway through a swipe.
    const request = fetch(BASE + 'manifest.json', { cache: 'no-cache' });
    painter = painterFor(canvas, null, () => stop?.(new Error('graphics context lost')), coarse);
    const res = await request;
    if (!res.ok) throw new Error('manifest ' + res.status);
    manifest = await res.json();
    pack = window.cardSequence && await PackedStore.open(await window.cardSequence);
    delete window.cardSequence;
    if (pack) painter.setTrack(pack.meta, coarse ? manifest.pace : null);
    else painter.loadTrack?.(BASE + 'track.json');
    if (!poster.complete) await poster.decode().catch(() => {});
  } catch (err) {
    cancelAnimationFrame(raf);
    painter?.dispose();
    resetPoster();
    throw err;
  }

  /* The scroll is shared out by how much moves on screen (manifest.pace), so fast
     parts such as the spin get more of it and every picture gets a similar share */
  const pace = manifest.pace || Array.from({ length: manifest.frames }, (_, i) => i / (manifest.frames - 1));
  const frameAt = (at) => {
    const i = Math.min(pace.length - 2, before(pace, at));
    return i + 1 + clamp01((at - pace[i]) / (pace[i + 1] - pace[i]));
  };

  const indexOf = (f, list = set.list) => {
    const i = before(list, f);
    return i < list.length - 1 && list[i + 1] - f < f - list[i] ? i + 1 : i;
  };

  /* critically damped spring */
  function follow(dt) {
    const goal = state.at; // let the spring settle into the hold while the image stops at 450
    if (view.fresh) { view.shown = Math.min(1, goal); view.at = goal; view.speed = view.catchUp = 0; view.fresh = false; return; }
    // The last few percent of scrolling hold the front face. Leaving
    // that hold should start the turn without replaying invisible travel.
    if (goal < 1 && view.at >= 1) { view.at = 1; view.speed = 0; }
    const t = Math.min(dt, rise.cadence * 1.14) / 1000, off = view.at - goal, k = Math.exp(-FOLLOW * t);
    const c = view.speed + FOLLOW * off;
    const next = goal + (off + c * t) * k;
    // Spread a burst of touch events across paints without changing scroll distance.
    // Give the steep pitch change enough display frames even during a fling.
    // The scroll destinations and the overall pinned section stay unchanged.
    const frame = frameAt(view.at);
    const tilt = smooth((frame - 6) / 29);
    // These are rates in normalized motion per second, shared by both
    // layouts. Keep the return as measured as the opening, and ease into
    // the final pose without changing any of the scroll destinations.
    const separation = smooth((frame - 80) / 55);
    const open = smooth((frame - 185) / 45) * (1 - smooth((frame - 230) / 25));
    const closing = smooth((frame - 285) / 34) * (1 - smooth((frame - 355) / 32));
    const settle = smooth((frame - 423) / 12);
    let limit = 0.35 - 0.11 * tilt + 0.075 * separation + 0.15 * open
      - 0.065 * closing - 0.19 * settle;
    // Near the face-on view, the corners barely travel while the card is
    // still turning. Limit angular travel too, using a centered pace sample.
    if (frame > 373 && frame < 437) {
      const n = Math.floor(frame) - 1;
      const span = j => (pace[j + 2] - pace[j - 2]) / 4;
      const rate = span(n) + (span(n + 1) - span(n)) * (frame - n - 1);
      const turn = smooth((frame - 373) / 10) * (1 - smooth((frame - 428) / 9));
      limit += (Math.min(limit, 60 * rate) - limit) * turn;
    }
    // Recover smoothly when a long upward fling outruns the film.
    // Keep the normal curve for short gestures and as the card settles.
    const catchUp = smooth((off - 0.08) / 0.36);
    view.catchUp += (catchUp - view.catchUp) * (1 - Math.exp(-t / 0.075));
    if (off > 0) limit *= 1 + 0.78 * view.catchUp;
    const maxStep = Math.min(0.034, rise.cadence * 0.0012, t) * limit;
    view.at += Math.max(-maxStep, Math.min(maxStep, next - view.at));
    view.speed = (view.speed - FOLLOW * c * t) * k;
    view.speed = Math.max(-limit, Math.min(limit, view.speed));
    if (Math.abs(view.at - goal) < 0.00005 && Math.abs(view.speed) < 0.0005) { view.at = goal; view.speed = 0; }

    // Carry the same time-based filter as the landing through every pose.
    // Filter before looking up a frame, so all layers, lights and captions
    // stay together even if touch events arrive in bursts or reverse.
    view.shown += (view.at - view.shown) * (1 - Math.exp(-t / 0.040));
    if (Math.abs(view.shown - view.at) < 0.00001) view.shown = view.at;
    view.shown = clamp01(view.shown);
  }

  function tick(now) {
    raf = visible ? requestAnimationFrame(tick) : 0;
    const dt = Math.max(0, Math.min(50, now - (prev || now)));
    prev = now;
    const scroll = Math.max(0, window.scrollY);
    followRise(scroll, dt);
    // Downloads may finish out of order. Keep the moving poster until its
    // exact opening pose is ready so a later frame cannot flash at startup.
    if (priming && (!store || (!store.bitmaps.has(0) && !(store.failed.get(0) > 2)))) {
      view.fresh = false;
      drawPoster();
      return;
    }
    state.at = clamp01((scroll - wait) / Math.max(1, endScroll - wait)) / (1 - HOLD);
    // Buffer the initial tilt before leaving the moving first pose.
    // Coming back from a lower section should resume at its scroll position,
    // without replaying the tilt while the GPU textures are restored.
    if (view.fresh && !priming && store.finished && scroll > endScroll * 0.35) {
      tiltBuffered = true;
    }
    if (!tiltBuffered) {
      const ready = i => store.bitmaps.has(i) || (store.failed.get(i) || 0) > 2;
      tiltBuffered = pack
        ? set.list.every((f, i) => f > 94 || ready(i))
        : store.opening.every(ready);
    }
    if (rise.shown < 0.78 || !tiltBuffered) state.at = 0;
    // Ease toward the last contiguous pose on slow connections instead of
    // racing ahead, freezing, then snapping to each newly decoded image.
    if (pack && !store.finished && store.through < store.n - 1) {
      const last = Math.floor(set.list[Math.max(0, store.through)]);
      state.at = Math.min(state.at, pace[last - 1]);
    }
    time += dt / 1000;
    follow(dt);
    const f = frameAt(view.shown), i = indexOf(f);
    store.aim(i);
    if (detail && store.finished) {
      if (!requestedTrack) {
        requestedTrack = true;
        painter.loadTrack?.(BASE + 'track.json');
      }
      if (!detail.awake && visible) detail.wake();
      detail.aim(indexOf(f, detail.set.list));
    }

    const first = 1 - smooth((f - FLOAT_OUT[0]) / (FLOAT_OUT[1] - FLOAT_OUT[0]));
    const last = smooth((f - FLOAT_IN[0]) / (FLOAT_IN[1] - FLOAT_IN[0]));
    const live = first + last;
    const ease = 1 - Math.exp(-dt / 180);
    pointer.sx += (pointer.x - pointer.sx) * ease;
    pointer.sy += (pointer.y - pointer.sy) * ease;
    const sway = first + last * 0.25, reach = first + last * 0.12;     // at the end the card faces the reader: a degree or two at most
    const rx = sway * Math.sin(time * 0.9) * 0.03 - reach * pointer.sy * 0.14;
    const ry = sway * Math.sin(time * 0.6) * 0.05 + reach * pointer.sx * 0.22;
    const rz = first * Math.sin(time * 0.5) * 0.012;
    const y = live * Math.sin(time * 1.15) * 0.011 * ch;
    const open = smooth((f - 75) / 47) * (1 - smooth((f - 315) / 45));
    const from = lead(), scale = zoomAt(zoom, f) * from.size * (1 + open * (openScale - 1));
    const dx = -first * CARD.x * cw * scale;
    const dy = from.y - first * CARD.y * ch * scale + open * openShift;
    const size = `translate(-50%, -50%) translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${scale.toFixed(4)})`;
    canvas.style.transform = `${size} perspective(1500px) translateY(${y.toFixed(2)}px) rotateX(${rx.toFixed(4)}rad) rotateY(${ry.toFixed(4)}rad) rotateZ(${rz.toFixed(4)}rad)`;

    // highlight travelling over the metal while the card is at rest
    const resting = i === 0 || i === set.list.length - 1;
    const want = resting ? Math.max(-1, Math.min(1, Math.sin(time * 0.55) * 0.75 + pointer.sx * 0.6)) : 0;
    // While only the card position changes, let the compositor reuse its
    // existing surface. The reflection still fades out before the tilt.
    if (!el.film.rising || f > 1) {
      sweep += (want - sweep) * (1 - Math.exp(-dt / (resting ? 260 : 60)));
    }

    // between two pictures: move the card to its exact place; otherwise the closest picture as it is
    let pair = store.around(f);
    if (detail?.awake) {
      const full = detail.around(f);
      const ahead = detail.target + detail.dir * 4;
      const covered = Math.abs(view.speed) < 0.02 || detail.bitmaps.has(ahead);
      if (covered && full && painter.between(full.a.frame, full.b.frame)) {
        full.a.key = 'hd' + full.a.key;
        full.b.key = 'hd' + full.b.key;
        pair = full;
      }
    }
    // Use a separate reference for each side. Never project front artwork
    // onto the back or blend across an edge-on crossing.
    const rear = f >= 395 && f < 422;
    // Use the original front plate as a high-resolution edge reference
    // during separation too. The chip and moving parts stay in the film.
    const reference = rear ? backIndex : f >= 422 ? set.list.length - 1 : 0;
    const source = store.bitmaps.get(reference);
    const fill = source ? { bitmap: source, frame: set.list[reference], layer: rear ? 4 : 0 } : null;
    const free = pair && f > 1 && f < manifest.frames
      && painter.between(pair.a.frame, pair.b.frame);
    const mix = free && pair.b.frame !== pair.a.frame ? (f - pair.a.frame) / (pair.b.frame - pair.a.frame) : 0;
    const img = free ? pair.a : store.best(i);
    // A late decode must not reverse the animation while the viewer keeps scrolling.
    const previous = Number(el.dataset.frame);
    if (img && !free && img.index !== i && !el.classList.contains('is-returning') &&
        Math.abs(set.list[img.index] - f) > Math.abs(previous - f)) return;
    el.film.drawn++; if (!free && !(img && img.index === i)) el.film.missed++;      // read by tests
    if (!img) return;                         // the poster is still showing
    const end = f < 225 ? 1 : manifest.frames, side = sweep < 0 ? 'a' : 'b';
    // The highlight textures contain the entire end pose and must not ghost
    // over the moving card as it rotates away from that pose.
    const fade = end === 1 ? 1 - smooth((rise.shown - 0.38) / 0.45) : 1;
    const strength = Math.abs(sweep) * fade * (1 - smooth(Math.abs(f - end) / 6));
    const light = strength > 0.01 ? store.sweep(end, side) : null;
    const key = `${img.key} ${free ? pair.b.key : ""} ${mix.toFixed(4)} ${light ? side + strength.toFixed(3) : ''}`;
    if (key === drawn && (!pack || lastImage === img.bitmap)) return;
    lastImage = img.bitmap;
    drawn = key;
    painter.draw(img, free ? pair.b : null, mix, light ? { key: end + side, bitmap: light } : null, strength, fill);
    if (priming) {
      priming = false;
      resetPoster();
    }
    el.classList.add('is-ready');
    el.classList.remove('is-returning');
    el.dataset.frame = free ? f.toFixed(3) : set.list[img.index];
    // Use what was drawn, not the requested scroll position. The headline
    // must stay through reassembly and hand off only on the last front pose.
    const shown = Number(el.dataset.frame);
    if (shown < manifest.frames && previous === manifest.frames) el.classList.add('is-reversing');
    if (shown < 70 || shown === manifest.frames) el.classList.remove('is-reversing');
    el.classList.toggle('is-open-card', shown >= 70 && shown < manifest.frames);
    el.classList.toggle('is-complete', shown === manifest.frames);
  }

  layout();
  let timer = 0;
  const resize = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(layout, 80); });
  resize.observe(stage);
  resize.observe(hero);
  if (!coarse) {
    window.addEventListener('pointermove', (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { pointer.x = pointer.y = 0; });
  }
  const visibility = new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible) {
      store.wake();
      if (!priming) { prev = 0; view.fresh = true; }
      if (!raf) raf = requestAnimationFrame(tick);
    }
    else {
      tiltBuffered = false;
      store.sleep();
      detail?.sleep();
    }
  }, { rootMargin: '50% 0px' });
  visibility.observe(el);

  // Only reset for a restored page or a jump from outside the film.
  // An ordinary upward swipe must play through the final tilt and float.
  const restoreLanding = (event) => {
    if (visible && event.type === 'scroll') return;
    if (window.scrollY <= 0 && !priming && (!el.classList.contains('is-waiting') || view.at > 0)) {
      el.classList.remove('is-complete', 'is-open-card', 'is-reversing');
      copy.style.transform = '';
      el.classList.add('is-returning');
      view.shown = view.at = view.speed = view.catchUp = state.at = 0;
      rise.shown = rise.speed = rise.at = 0;
      drawn = '';
    }
  };
  window.addEventListener('scroll', restoreLanding, { passive: true });
  window.addEventListener('pageshow', restoreLanding);
  stop = (why) => {
    stop = null;
    window.removeEventListener('scroll', restoreLanding);
    window.removeEventListener('pageshow', restoreLanding);
    visibility.disconnect();
    resize.disconnect();
    clearTimeout(timer);
    visible = false;
    cancelAnimationFrame(raf);
    resetPoster();
    store.dispose();
    detail?.dispose();
    copy.style.transform = '';
    painter.dispose();
    goStatic(el, why);
  };
  reduce.addEventListener('change', () => { if (reduce.matches && stop) stop(); });
}
