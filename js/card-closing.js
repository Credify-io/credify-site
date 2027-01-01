/* The card on the last screen. When that screen comes in, the card turns to face
   the reader and stays there, floating gently. The turn plays by itself, on time
   and not on scroll, so it is equally smooth however the reader scrolls. It uses
   the end of the pre-rendered film (assets/card-film). Without motion, or if
   anything fails, the still picture in the page stays. */
import { FrameStore } from '/js/card-film-frames.js';
import { painterFor } from '/js/card-film-warp.js';

const BASE = '/assets/card-film/';
const FROM = 426;                 // film frame the turn starts at: card at an angle, front already showing
const SECONDS = 1.7;
const CARD_SHARE = 0.65;          // card width as a share of the picture, on the last frame
const START = 0.6, RESET = 0.98;  // where the top of the screen has to be (share of the window) to play, and to get ready again

const clamp01 = (v) => Math.min(1, Math.max(0, v));
/* gentle start, long settle */
const ease = (v) => { const u = clamp01(v) ** 0.8; return u * u * u * (u * (u * 6 - 15) + 10); };

const screen = document.querySelector('.closing');
const slot = screen && screen.querySelector('.closing-card');
const still = window.matchMedia('(prefers-reduced-motion: reduce)');
if (slot && !still.matches && !(navigator.connection && navigator.connection.saveData)) {
  const io = new IntersectionObserver(([en]) => {
    if (!en.isIntersecting) return;
    io.disconnect();
    start().catch((err) => console.warn('Closing card: keeping the still picture.', err));
  }, { rootMargin: '120% 0px' });
  io.observe(screen);
}

async function start() {
  const res = await fetch(BASE + 'manifest.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('manifest ' + res.status);
  const manifest = await res.json();
  const box = slot.querySelector('.card-stage');
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const name = window.innerWidth < window.innerHeight && manifest.sets.phone ? 'phone' : 'desktop';
  const all = manifest.sets[name], first = all.list.findIndex((f) => f >= FROM);
  const set = { ...all, list: all.list.slice(first), sweep: [] };
  const type = await canShowAvif() ? 'avif' : 'webp';
  const store = new FrameStore({ base: BASE + name + '/', type, set, coarse });

  // share the time out by how far the card moves, so the eased speed is the speed on screen
  const pace = manifest.pace, from = Math.ceil(set.list[0]);
  const frameAt = (share) => {
    const at = pace[from - 1] + (1 - pace[from - 1]) * share;
    let i = from - 1;
    while (i < pace.length - 2 && pace[i + 1] < at) i++;
    return i + 1 + clamp01((at - pace[i]) / (pace[i + 1] - pace[i]));
  };

  const canvas = document.createElement('canvas');
  const painter = painterFor(canvas, BASE + 'track.json', () => stop());
  canvas.className = 'closing-film';
  slot.append(canvas);
  function layout() {
    const w = box.offsetWidth / CARD_SHARE, dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.min(set.width, Math.round(w * dpr));
    canvas.height = Math.round(canvas.width * set.height / set.width);
    canvas.style.width = w + 'px';
    drawn = '';
  }

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let drawn = '', played = 0, playing = false, clock = 0, calm = 0, last = 0, raf = 0;
  layout();
  new ResizeObserver(layout).observe(slot);

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now; clock += dt;
    const top = screen.getBoundingClientRect().top / window.innerHeight;
    if (top > RESET) { playing = false; played = 0; } else if (top < START && !playing) playing = store.bitmaps.size >= Math.min(10, store.n);
    if (playing) played = Math.min(SECONDS, played + dt);

    const f = frameAt(ease(played / SECONDS));
    let i = 0;
    while (i < set.list.length - 1 && set.list[i + 1] <= f) i++;
    store.aim(i, 1);
    const pair = store.around(f), free = pair && pair.a.frame < pair.b.frame && painter.between(pair.a.frame, pair.b.frame);
    const mix = free ? (f - pair.a.frame) / (pair.b.frame - pair.a.frame) : 0, img = free ? pair.a : store.best(i);
    const key = img && `${img.key} ${mix.toFixed(4)}`;
    if (img && key !== drawn) {
      painter.draw(img, free ? pair.b : null, mix);
      drawn = key;
      slot.classList.add('is-ready');
      slot.dataset.frame = free ? f.toFixed(3) : set.list[img.index];
    }

    // float: fades in as the turn settles, small enough that the card still faces the reader
    const e = 1 - Math.exp(-dt / 0.18);
    pointer.sx += (pointer.x - pointer.sx) * e; pointer.sy += (pointer.y - pointer.sy) * e;
    calm += ((played >= SECONDS * 0.8 ? 1 : 0) - calm) * (1 - Math.exp(-dt / 0.7));
    const rx = calm * (Math.sin(clock * 0.9) * 0.012 - pointer.sy * 0.017), ry = calm * (Math.sin(clock * 0.6) * 0.018 + pointer.sx * 0.026);
    canvas.style.transform = `translate(-50%, -50%) perspective(1500px) translateY(${(calm * Math.sin(clock * 1.15) * 5).toFixed(2)}px) rotateX(${rx.toFixed(4)}rad) rotateY(${ry.toFixed(4)}rad)`;
  }

  new IntersectionObserver(([en]) => {
    if (gone) return;
    if (en.isIntersecting) { store.wake(); last = 0; drawn = ''; if (!raf) raf = requestAnimationFrame(tick); } else { cancelAnimationFrame(raf); raf = 0; store.sleep(); }
  }, { rootMargin: '60% 0px' }).observe(screen);
  if (!coarse) {
    window.addEventListener('pointermove', (ev) => { pointer.x = (ev.clientX / window.innerWidth) * 2 - 1; pointer.y = (ev.clientY / window.innerHeight) * 2 - 1; }, { passive: true });
  }
  let gone = false;
  function stop() {                           // back to the still picture
    gone = true; cancelAnimationFrame(raf); store.dispose(); painter.dispose(); canvas.remove(); slot.classList.remove('is-ready');
  }
  still.addEventListener('change', () => { if (still.matches && !gone) stop(); });
}

function canShowAvif() {
  const img = new Image();
  img.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQ0MAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACVtZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A=';
  return img.decode().then(() => true, () => false);
}
