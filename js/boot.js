/* Capability gate for the WebGL layer.
   Passes -> idle-time dynamic import of /js/three-scene.js (adds html.has-3d).
   Fails -> html.no-3d; the stylesheet's default solid backgrounds are the fallback. */
(function () {
  var root = document.documentElement;

  function fallback() {
    root.classList.remove('has-3d');
    root.classList.add('no-3d');
  }

  function hasWebGL() {
    try {
      var c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch (e) {
      return false;
    }
  }

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var conn = navigator.connection || {};
  var weak =
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4) ||
    (navigator.deviceMemory && navigator.deviceMemory < 4) ||
    conn.saveData === true;

  if (reduce || weak || !hasWebGL()) {
    fallback();
    return;
  }

  // A network request can finish in the middle of the next gesture.
  // Wait for both scrolling and the eased card pose to settle before
  // compiling the secondary scene. The calculator itself never waits.
  async function waitForCard() {
    const film = document.querySelector('[data-card-film]');
    // A return swipe can reach scrollY = 0 before the tilt finishes.
    while (film?.classList.contains('is-ready') && !film.classList.contains('is-static') &&
           (film.film?.rising || window.scrollY > 0 || Number(film.dataset.frame) > 1) &&
           film.getBoundingClientRect().bottom > 0) {
      const frame = film.dataset.frame;
      const y = window.scrollY;
      await new Promise(resolve => setTimeout(resolve, 160));
      if (!film.film?.rising && y === window.scrollY && frame === film.dataset.frame) break;
    }
  }

  async function start() {
    try {
      await waitForCard();
      const scene = await import('/js/three-scene.js?v=touch22');
      await waitForCard();
      scene.init();
    } catch (err) {
      fallback();
    }
  }

  function whenIdle() {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(start, { timeout: 2000 });
    } else {
      setTimeout(start, 250);
    }
  }

  // The secondary WebGL scene can be expensive to compile in the middle of
  // the opening gesture. Wait for a pause, or proximity to the calculator.
  function schedule() {
    const calc = document.querySelector('[data-card-stage="calculator"]');
    if (!calc) return whenIdle();
    let timer, started = false;
    const near = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) launch();
    }, { rootMargin: '150% 0px' });
    function launch() {
      if (started) return;
      started = true;
      clearTimeout(timer);
      near.disconnect();
      window.removeEventListener('scroll', defer);
      whenIdle();
    }
    function defer() {
      clearTimeout(timer);
      timer = setTimeout(launch, 1500);
    }
    near.observe(calc);
    window.addEventListener('scroll', defer, { passive: true });
    defer();
  }

  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule);
})();
