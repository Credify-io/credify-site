/* "Capital Streams" + floating Credify card.
   One fixed canvas per page, drawn behind the content. The page's dark scenes
   are transparent, so the canvas shows through them; light sections cover it.
   On the home page the card sits over whichever [data-card-stage] box is on
   screen and turns as that box scrolls past. The card in the
   hero is a separate pre-rendered film (js/card-film.js).

   Perf contract: particles = single Points draw call computed analytically
   in the vertex shader; card = 3 meshes + 1 sprite + 4 lights; DPR clamped;
   nothing renders while no dark scene is on screen; frame-time watchdog
   degrades, then falls back to the static (no-3d) treatment. */
import * as THREE from 'three';

const WIRE_COLOR = new THREE.Color('#f5f5f7');

const isCoarse = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;

/* Keyframes run over the whole page scroll:
   camZ/camY  camera dolly   fx/fy  particle convergence point   b  brightness */
const PAGE_CONFIGS = {
  home: {
    count: isCoarse ? 12000 : 45000,
    card: true,
    keyframes: [
      { at: 0.00, camZ: 8.0, camY: 0.0, fx: 0.0, fy: -1.2, b: 0.70 },
      { at: 0.60, camZ: 8.0, camY: 0.0, fx: 1.8, fy: 0.6,  b: 0.45 },
      { at: 1.00, camZ: 8.0, camY: 0.0, fx: 0.0, fy: 0.4,  b: 0.70 },
    ],
  },
  solutions: {
    count: isCoarse ? 8000 : 15000,
    card: false,
    keyframes: [
      { at: 0.00, camZ: 8.5, camY: 0.0,  fx: 1.5,  fy: 0.3,  b: 0.85 },
      { at: 0.25, camZ: 9.0, camY: -0.4, fx: -1.5, fy: 0.0,  b: 0.30 },
      { at: 0.60, camZ: 9.5, camY: -0.6, fx: 1.5,  fy: -0.3, b: 0.25 },
      { at: 0.90, camZ: 8.0, camY: 0.0,  fx: 0.0,  fy: 0.4,  b: 0.85 },
      { at: 1.00, camZ: 8.0, camY: 0.0,  fx: 0.0,  fy: 0.6,  b: 0.60 },
    ],
  },
  apply: {
    count: isCoarse ? 5000 : 8000,
    card: false,
    keyframes: [
      { at: 0.00, camZ: 9.0, camY: 0.0, fx: 1.8, fy: 0.5, b: 0.70 },
      { at: 0.30, camZ: 9.0, camY: 0.0, fx: 0.0, fy: 0.0, b: 0.30 },
      { at: 1.00, camZ: 9.0, camY: 0.0, fx: 0.0, fy: 0.0, b: 0.25 },
    ],
  },
};

/* Card pose per stage. `turn` is how far the card rotates (radians) while its
   box travels one viewport height; `rest` is where on screen (0 top, 1 bottom)
   the card shows its base pose. */
const CARD_POSES = {
  calculator: { rx: -0.08, ry: -0.18, rz: 0.00,  turn: 0.9, rest: 0.40, glow: 0.30 },
};
const CARD_W = 3.4;

const VERT = /* glsl */ `
  attribute vec3 aSeed;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aMix;
  uniform float uTime;
  uniform vec3 uFocus;
  uniform float uIntensity;
  varying float vT;
  varying float vMix;

  void main() {
    // Analytic streamline: each particle's whole trajectory is a function of
    // its seed and time - zero CPU attribute updates per frame.
    float t = fract(aSeed.x + uTime * aSpeed * (0.5 + 0.5 * uIntensity));
    float tt = pow(t, 1.15);
    float side = sign(aSeed.y - 0.5);
    float spread = mix(4.5, 0.25, pow(tt, 1.5));

    vec3 p;
    p.x = mix(16.0 * side, uFocus.x, tt);
    p.y = uFocus.y
        + (fract(aSeed.y * 13.7) * 2.0 - 1.0) * spread * 0.5
        + sin(tt * 12.566 + aSeed.z * 6.2832 + uTime * 0.5) * 0.4 * (1.0 - tt);
    p.z = (aSeed.z * 2.0 - 1.0) * spread * 0.8
        + cos(tt * 9.42 + aSeed.x * 6.2832 + uTime * 0.35) * 0.35 * (1.0 - tt);

    vT = tt;
    vMix = aMix;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * (48.0 / -mv.z) * (0.3 + 0.7 * tt);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  varying float vT;
  varying float vMix;
  uniform float uBrightness;
  uniform float uIntensity;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float a = smoothstep(0.5, 0.05, d);
    vec3 silver = vec3(0.63, 0.63, 0.65);
    vec3 pearl = vec3(0.96, 0.96, 0.97);
    vec3 col = mix(silver, pearl, vMix * 0.15 + vT * 0.12);
    // Keep per-particle alpha tiny: 45k additive points saturate fast.
    float alpha = a * (0.025 + 0.12 * vT) * uBrightness * (0.5 + 0.5 * uIntensity);
    alpha *= smoothstep(0.0, 0.15, vT); // fade births so screen edges stay clean
    gl_FragColor = vec4(col, alpha);
  }
`;

function buildParticles(count) {
  const geo = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const mixes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    seeds[i * 3] = Math.random();
    seeds[i * 3 + 1] = Math.random();
    seeds[i * 3 + 2] = Math.random();
    speeds[i] = 0.015 + Math.random() * 0.05;
    sizes[i] = 0.5 + Math.random() * 1.0;
    mixes[i] = Math.random();
  }
  // Positions are computed in the shader; the attribute just has to exist.
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aMix', new THREE.BufferAttribute(mixes, 1));
  // The whole field lives within +/-16 world units; skip per-frame culling math.
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 40);
  return geo;
}

const LERP_KEYS = ['camZ', 'camY', 'fx', 'fy', 'b'];

function sampleKeyframes(frames, p) {
  if (p <= frames[0].at) return { ...frames[0] };
  const last = frames[frames.length - 1];
  if (p >= last.at) return { ...last };
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i], b = frames[i + 1];
    if (p >= a.at && p <= b.at) {
      const t = (p - a.at) / (b.at - a.at);
      const e = t * t * (3 - 2 * t); // smoothstep
      const out = {};
      LERP_KEYS.forEach((k) => {
        if (a[k] !== undefined) out[k] = a[k] + (b[k] - a[k]) * e;
      });
      return out;
    }
  }
  return { ...last };
}

/* ---------------- Card face textures (CanvasTexture) ---------------- */

const TEX_W = 1600, TEX_H = 1009, TEX_R = 59;

function roundRectPath(ctx, x, y, w, h, r) {
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return; }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* The faces use the same artwork as the card film (assets/card-film/card-*.webp,
   made by card-animation/art_from_reference.py). */
function loadFace(name) {
  const img = new Image();
  img.src = `/assets/card-film/card-${name}.webp`;
  return img.decode().then(() => img);
}

function drawFace(ctx, img) {
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  roundRectPath(ctx, 0, 0, TEX_W, TEX_H, TEX_R);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#0b0c0d';
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  if (img) ctx.drawImage(img, 0, 0, TEX_W, TEX_H);
  ctx.restore();
}

function makeHaloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
  g.addColorStop(0, 'rgba(245,245,247,0.55)');
  g.addColorStop(0.35, 'rgba(245,245,247,0.16)');
  g.addColorStop(1, 'rgba(245,245,247,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function buildCard(renderer) {
  const CARD_H = 2.14, CARD_T = 0.045;
  const group = new THREE.Group();

  const frontCanvas = document.createElement('canvas');
  frontCanvas.width = TEX_W; frontCanvas.height = TEX_H;
  const frontCtx = frontCanvas.getContext('2d');
  drawFace(frontCtx, null);
  const frontTex = new THREE.CanvasTexture(frontCanvas);

  const backCanvas = document.createElement('canvas');
  backCanvas.width = TEX_W; backCanvas.height = TEX_H;
  const backCtx = backCanvas.getContext('2d');
  drawFace(backCtx, null);
  const backTex = new THREE.CanvasTexture(backCanvas);

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  [frontTex, backTex].forEach((t) => {
    t.anisotropy = aniso;
    t.colorSpace = THREE.SRGBColorSpace;
  });

  // thin metal body (slightly inset so the rounded texture corners read)
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(CARD_W * 0.984, CARD_H * 0.975, CARD_T),
    new THREE.MeshStandardMaterial({ color: 0x1b221f, metalness: 0.9, roughness: 0.26 })
  );
  group.add(body);

  const faceGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
  const front = new THREE.Mesh(
    faceGeo,
    new THREE.MeshStandardMaterial({
      map: frontTex, transparent: true, metalness: 0.35, roughness: 0.38,
      emissive: 0xffffff, emissiveMap: frontTex, emissiveIntensity: 0.9,
    })
  );
  front.position.z = CARD_T / 2 + 0.001;
  group.add(front);

  const back = new THREE.Mesh(
    faceGeo,
    new THREE.MeshStandardMaterial({
      map: backTex, transparent: true, metalness: 0.35, roughness: 0.38,
      emissive: 0xffffff, emissiveMap: backTex, emissiveIntensity: 0.9,
    })
  );
  back.position.z = -(CARD_T / 2 + 0.001);
  back.rotation.y = Math.PI;
  group.add(back);

  // soft halo behind the card
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeHaloTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.5,
  }));
  halo.scale.set(7, 7, 1);

  loadFace('front').then((img) => { drawFace(frontCtx, img); frontTex.needsUpdate = true; }).catch(() => {});
  loadFace('back').then((img) => { drawFace(backCtx, img); backTex.needsUpdate = true; }).catch(() => {});

  return {
    group, halo,
    dispose() {
      body.geometry.dispose(); body.material.dispose();
      faceGeo.dispose();
      front.material.dispose(); back.material.dispose();
      frontTex.dispose(); backTex.dispose();
      halo.material.map.dispose(); halo.material.dispose();
    },
  };
}

export function init() {
  const page = document.body.dataset.page || 'home';
  const cfg = PAGE_CONFIGS[page] || PAGE_CONFIGS.home;

  const canvas = document.createElement('canvas');
  canvas.id = 'gl-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true, // the card's straight edges need it
      powerPreference: 'high-performance',
    });
  } catch (e) {
    canvas.remove();
    document.documentElement.classList.add('no-3d');
    return;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse ? 1.5 : 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, 8);

  const uniforms = {
    uTime: { value: 0 },
    uFocus: { value: new THREE.Vector3(2.2, 0.4, 0) },
    uBrightness: { value: 1 },
    uIntensity: { value: 0.5 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });

  const geo = buildParticles(cfg.count);
  const points = new THREE.Points(geo, material);
  scene.add(points);

  // Low-opacity wireframe for structure behind the streams.
  const wire = new THREE.LineSegments(
    new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(4.5, 1)),
    new THREE.LineBasicMaterial({
      color: WIRE_COLOR,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
    })
  );
  wire.position.set(1.5, 0, -4);
  scene.add(wire);

  // ---------- The card (home only) ----------
  let card = null;
  if (cfg.card) {
    card = buildCard(renderer);
    card.group.visible = card.halo.visible = false; // placeCard reveals it at the calculator
    scene.add(card.group);
    scene.add(card.halo);
    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    card.key = new THREE.DirectionalLight(0xffffff, 2.6);
    card.key.position.set(4, 6, 6);
    scene.add(card.key);
    card.rim = new THREE.DirectionalLight(0xffffff, 1.4);
    card.rim.position.set(-5, -2, 3);
    scene.add(card.rim);
    const backlight = new THREE.DirectionalLight(0xffffff, 0.8);
    backlight.position.set(-3, 4, -5);
    scene.add(backlight);
  }

  document.documentElement.classList.remove('no-3d');
  document.documentElement.classList.add('has-3d');

  // ---------- Inputs: scroll, pointer, calculator ----------
  let scrollTarget = 0, scrollSmooth = 0;
  let lastActivity = performance.now();
  const readScroll = () => {
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    scrollTarget = Math.min(1, Math.max(0, window.scrollY / max));
    lastActivity = performance.now();
  };
  window.addEventListener('scroll', readScroll, { passive: true });
  readScroll();

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  if (!isCoarse) {
    window.addEventListener('pointermove', (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      lastActivity = performance.now();
    }, { passive: true });
  }

  let intensityTarget = 0.5;
  window.addEventListener('credify:calc', (e) => {
    intensityTarget = 0.35 + 0.65 * (e.detail && e.detail.ratio ? e.detail.ratio : 0);
    lastActivity = performance.now();
  });

  // Skip all work while the light sections cover the canvas.
  const film = document.querySelector('[data-card-film]');
  const scenes = Array.from(document.querySelectorAll('.hero, .sol-hero, .apply-hero, #calculator'),
    el => film && isCoarse && el.matches('.hero') ? el.querySelector('.wrap') : el);
  const onScreen = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight;
  };

  const stages = Array.from(document.querySelectorAll('[data-card-stage]'));
  const worldPerPixel = () =>
    (2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / window.innerHeight;

  // Place the card over the visible stage; returns false when there is none.
  function placeCard(t) {
    const vh = window.innerHeight;
    let best = null;
    stages.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < -vh * 0.3 || r.top > vh * 1.3) return;
      const mid = r.top + r.height / 2;
      const dist = Math.abs(mid - vh / 2);
      if (!best || dist < best.dist) best = { el, r, mid, dist };
    });
    if (!best) return false;
    const pose = CARD_POSES[best.el.dataset.cardStage];
    const unit = worldPerPixel();
    const travel = best.mid / vh - pose.rest;
    const g = card.group;
    g.position.set(
      (best.r.left + best.r.width / 2 - document.documentElement.clientWidth / 2) * unit,
      (vh / 2 - best.mid) * unit + Math.sin(t * 1.15) * 0.05,
      0
    );
    g.rotation.set(
      pose.rx + pointer.sy * -0.14 + Math.sin(t * 0.9) * 0.03,
      pose.ry - travel * pose.turn + pointer.sx * 0.22 + Math.sin(t * 0.6) * 0.05,
      pose.rz + Math.sin(t * 0.5) * 0.02
    );
    const s = (best.r.width * unit) / CARD_W;
    g.scale.setScalar(s);
    card.halo.position.set(g.position.x, g.position.y, -0.8);
    card.halo.scale.set(7 * s, 7 * s, 1);
    card.halo.material.opacity = 0.6 * pose.glow;
    return true;
  }

  // Apply page: the form is the focus - pause the scene while it dominates the viewport.
  let formDominant = false;
  const formShell = page === 'apply' ? document.querySelector('.apply-form-shell') : null;
  if (formShell && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      entries.forEach((en) => { formDominant = en.intersectionRatio > 0.5; });
    }, { threshold: [0, 0.5, 1] }).observe(formShell);
  }

  // ---------- Resize (debounced) ----------
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    }, 150);
  });

  // ---------- Render loop: on-demand when idle, watchdog degrade ----------
  let rafId = null;
  let prev = performance.now();
  let frame = 0;
  let slowFrames = 0;
  let degradeStage = 0;

  function teardown() {
    cancelAnimationFrame(rafId);
    geo.dispose();
    material.dispose();
    wire.geometry.dispose();
    wire.material.dispose();
    if (card) card.dispose();
    renderer.dispose();
    canvas.remove();
    document.documentElement.classList.remove('has-3d');
    document.documentElement.classList.add('no-3d');
  }

  function watchdog(dt) {
    if (dt > 24) slowFrames++;
    else slowFrames = Math.max(0, slowFrames - 2);
    if (slowFrames > 60) {
      slowFrames = 0;
      degradeStage++;
      if (degradeStage === 1) {
        geo.setDrawRange(0, Math.floor(cfg.count / 2));
      } else {
        teardown();
      }
    }
  }

  function loop(now) {
    rafId = requestAnimationFrame(loop);
    frame++;

    const heroVisible = window.scrollY < window.innerHeight;
    // A reverse fling can reveal the hero before the film has settled.
    // Resume its background only after the card has finished tilting.
    if (heroVisible && film && (film.film?.rising || Number(film.dataset.frame) > 1) &&
        !film.classList.contains('is-static') && !card?.group.visible) {
      prev = now;
      return;
    }
    // On touch devices, also keep the background still during the opening swipe.
    if (page === 'home' && isCoarse && heroVisible && frame > 1 &&
        window.scrollY > 0 && now - lastActivity < 160) { prev = now; return; }
    const idle = now - lastActivity > 1500;
    // Form dominant on apply: pause entirely.
    if (formDominant && !heroVisible) return;
    if (!scenes.some(onScreen)) { prev = now; return; }
    // The card, lights, and field animate perpetually - heavy frame-skipping
    // reads as jank. Desktop always renders at full rate (one draw call is
    // cheap); coarse-pointer devices drop to 30fps when idle to save battery.
    if (isCoarse && !heroVisible && idle && frame % 2 !== 0) return;

    const dt = Math.min(50, now - prev);
    prev = now;
    watchdog(dt);
    if (degradeStage > 1) return;

    uniforms.uTime.value += dt / 1000;
    const t = uniforms.uTime.value;

    scrollSmooth += (scrollTarget - scrollSmooth) * 0.08;
    const k = sampleKeyframes(cfg.keyframes, scrollSmooth);

    pointer.sx += (pointer.x - pointer.sx) * 0.04;
    pointer.sy += (pointer.y - pointer.sy) * 0.04;

    camera.position.z = k.camZ;
    camera.position.y = k.camY + pointer.sy * -0.1;
    camera.position.x = pointer.sx * 0.1;
    camera.lookAt(0, k.camY, 0);

    uniforms.uFocus.value.set(k.fx, k.fy, 0);
    uniforms.uBrightness.value = k.b;
    uniforms.uIntensity.value += (intensityTarget - uniforms.uIntensity.value) * 0.05;

    wire.rotation.y += dt * 0.00004;
    wire.rotation.x += dt * 0.000022;

    if (card) {
      // orbiting key light drags a live specular streak across the faces
      card.key.position.set(Math.cos(t * 0.35) * 6, 5, Math.sin(t * 0.35) * 6 + 3);
      card.rim.intensity = 1.4 + Math.sin(t * 1.3) * 0.55;
      const placed = placeCard(t);
      card.group.visible = placed;
      card.halo.visible = placed;
    }

    renderer.render(scene, camera);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!rafId && degradeStage <= 1) {
      prev = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  });

  rafId = requestAnimationFrame(loop);
}
