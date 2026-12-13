/* Eiland Studio, prototype script. Everything here is an enhancement: the pages read and
   work without it. Four jobs:
   1. colour preferences (season by date or chosen, light/dark), kept in localStorage only
      when the visitor chooses something;
   2. the scroll scene: the zoom through the e's eye;
   3. small scroll links: reveals (IntersectionObserver), the step line, parallax (the app
      screens in their panels, the large e's);
   4. the header logo across page transitions (View Transitions).
   Scenes write only transform and opacity. SVG groups are transformed through style.transform,
   so the browser redraws the vectors and the zooms stay sharp at any scale. */
(() => {
  'use strict';
  const d = document.documentElement;
  const reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const NAMES = {
    de: { spring: 'Frühling', summer: 'Sommer', autumn: 'Herbst', winter: 'Winter' },
    en: { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' },
  };
  const T = NAMES[d.lang === 'en' ? 'en' : 'de'];

  /* ------------------------------------------------------------ preferences */
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  const autoSeason = d.getAttribute('data-season-auto') || 'winter';
  const themeMetas = [...document.querySelectorAll('meta[name="theme-color"]')];
  themeMetas.forEach((m) => { m.dataset.original = m.content; });

  function applySeason(s) {
    d.classList.remove(...SEASONS.map((x) => 'season-' + x));
    d.classList.add('season-' + s);
  }
  function applyTheme(t) {
    if (t === 'light' || t === 'dark') d.setAttribute('data-theme', t);
    else d.removeAttribute('data-theme');
    const forced = d.getAttribute('data-theme');
    themeMetas.forEach((m) => { m.content = forced ? (forced === 'dark' ? '#0F1917' : '#F3EDE2') : m.dataset.original; });
  }
  // 13 Dec 2026: the footer no longer shows the colour status ("Colour: Winter, by date"; owner).
  // The panel's radio buttons say which colour is on.
  function withTransition(fn) {
    if (!document.startViewTransition || reduceMQ.matches) { fn(); return; }
    d.classList.add('vt-colour');
    const vt = document.startViewTransition(fn);
    vt.finished.finally(() => d.classList.remove('vt-colour'));
  }

  const form = document.querySelector('[data-prefs]');
  if (form) {
    const autoName = form.querySelector('[data-auto-name]');
    if (autoName) autoName.textContent = `(${T[autoSeason]})`;
    const sv = store.get('es-season'), tv = store.get('es-theme');
    form.season.value = SEASONS.includes(sv) ? sv : 'auto';
    form.theme.value = tv === 'light' || tv === 'dark' ? tv : 'system';
    form.addEventListener('change', (e) => {
      const { name, value } = e.target;
      withTransition(() => {
        if (name === 'season') {
          store.set('es-season', value === 'auto' ? null : value);
          applySeason(value === 'auto' ? autoSeason : value);
        } else if (name === 'theme') {
          store.set('es-theme', value === 'system' ? null : value);
          applyTheme(value);
        }
      });
    });
  }
  applyTheme(store.get('es-theme'));

  /* ------------------------------------------------------------ maths */
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const seg = (p, a, b) => clamp((p - a) / (b - a));
  const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const out = (t) => 1 - Math.pow(1 - t, 3);
  const n = (v) => +v.toFixed(4);

  let vw = 0;
  let vh = 0;

  /* ------------------------------------------------------------ scenes */
  // A scene is a tall track with a sticky stage; progress p runs 0..1 while the stage is pinned.
  function track(el, stage) {
    return {
      top: 0, len: 1,
      measure() {
        this.top = el.getBoundingClientRect().top + scrollY;
        this.len = Math.max(1, el.offsetHeight - stage.offsetHeight);
      },
      p(y) { return clamp((y - this.top) / this.len); },
      near(y) { return y + vh > this.top - vh * 0.5 && y < this.top + this.len + vh * 1.5; },
    };
  }

  function eyeScene(el) {
    const stage = el.querySelector('.eye-stage');
    const front = el.querySelector('[data-eye-front]');
    const svg = front.querySelector('svg');
    const g = el.querySelector('[data-eye-zoom]');
    const beyond = el.querySelector('[data-eye-beyond]');
    const brand = el.querySelector('[data-brand]');
    const tr = track(el, stage);
    let zMax = 8, F = [50, 40], S = [50, 50];
    return {
      el, tr,
      ok: () => vh >= 460,
      stops: true,
      measure() {
        tr.measure();
        const unit = (svg.clientWidth || svg.getBoundingClientRect().width) / 72;   // layout size: ignores the load settle
        const W = stage.clientWidth, H = stage.clientHeight, A = W / H;
        // the largest rectangle with the screen's aspect that fits in the eye:
        // the eye is the half ellipse (centre 50,50; 23.5 x 24.2) above the bar at y 44.75
        let lo = 0, hi = 20;
        for (let i = 0; i < 32; i++) {
          const h = (lo + hi) / 2, w = A * h;
          const fits = ((w / 2) / 23.5) ** 2 + ((5.25 + h) / 24.2) ** 2 <= 1;
          if (fits) lo = h; else hi = h;
        }
        const fx = 50, fy = 44.75 - lo / 2;
        zMax = (H / (lo * unit)) * 1.1;
        // start: the cropped e of the page top (same numbers as the CSS); end: that rectangle centred.
        // One fixed point F inside the eye stays put on screen (at S), so the view zooms straight in.
        const small = vw < 720;
        const z0 = small ? 1.55 : 2.2, q0 = small ? [62, 54] : [66, 96];
        F = [0, 1].map((i) => (50 - zMax * [fx, fy][i] - q0[i] + z0 * 50) / (z0 - zMax));
        S = [0, 1].map((i) => q0[i] + z0 * (F[i] - 50));
        this.z0 = z0;
      },
      update(p) {
        // from the first pixel of scroll the view zooms into the tinted eye (exponential scale)
        const e = inOut(seg(p, 0, 0.8));
        const z = this.z0 * Math.pow(zMax / this.z0, e);
        g.style.transform = `translate(${n(S[0])}px,${n(S[1])}px) scale(${n(z)}) translate(${n(-F[0])}px,${n(-F[1])}px)`;
        front.style.opacity = n(1 - seg(p, 0.76, 0.82));
        front.style.visibility = p >= 0.82 ? 'hidden' : '';
        // the logo appears only once the eye is open wide enough to show it whole
        const b = out(seg(p, 0.5, 0.88));
        beyond.style.opacity = n(b);
        beyond.style.transform = `scale(${n(lerp(0.86, 1, b))})`;
        // once the eye is open, the logo beyond it builds itself (once per visit)
        if (brand && p >= 0.62) brand.classList.add('is-in');
      },
      reset() { [g, front, beyond].forEach((x) => x.removeAttribute('style')); },
    };
  }

  // Elements that follow their own position in the viewport: --p for line drawings; parallax;
  // rise (parallax only below the screen's middle: the element comes up into place, then rests).
  function follower(el, kind) {
    let top = 0, h = 0;
    const k = parseFloat(kind === 'rise' ? el.dataset.rise : el.dataset.parallax) || 0;
    return {
      el,
      measure() {
        if (kind !== 'progress') el.style.transform = '';
        const r = el.getBoundingClientRect();
        top = r.top + scrollY; h = r.height;
      },
      near(y) { return top < y + vh * 1.2 && top + h > y - vh * 0.2; },
      update(y) {
        if (kind === 'progress') {
          el.style.setProperty('--p', n(clamp((y + vh * 0.95 - top) / (vh * 0.4))));
        } else {
          let c = (top + h / 2 - y - vh / 2) / vh;
          if (kind === 'rise') c = Math.max(0, c);
          el.style.transform = `translate3d(0,${n(c * k * vh)}px,0)`;
        }
      },
      reset() { el.style.removeProperty('--p'); el.style.transform = ''; },
    };
  }

  /* ------------------------------------------------------------ engine */
  const scenes = [];
  const sceneMakers = { eye: eyeScene };
  document.querySelectorAll('[data-scene]').forEach((el) => {
    const make = sceneMakers[el.dataset.scene];
    if (make) scenes.push(make(el));
  });
  const followers = [
    ...[...document.querySelectorAll('[data-progress]')].map((el) => follower(el, 'progress')),
    ...[...document.querySelectorAll('[data-parallax]')].map((el) => follower(el, 'parallax')),
    ...[...document.querySelectorAll('[data-rise]')].map((el) => follower(el, 'rise')),
  ];

  let running = false;
  let queued = false;

  function measureAll() {
    vw = d.clientWidth;
    vh = innerHeight;
    scenes.forEach((s) => {
      const on = running && s.ok();
      if (on !== s.el.classList.contains('scene-on')) {
        s.el.classList.toggle('scene-on', on);
        if (!on) s.reset();
      }
    });
    scenes.forEach((s) => { if (s.el.classList.contains('scene-on')) { s.reset(); s.measure(); } });
    if (running) followers.forEach((f) => f.measure());
    frame();
  }

  function frame() {
    queued = false;
    if (!running) return;
    const y = scrollY;
    for (const s of scenes) {
      if (s.el.classList.contains('scene-on') && s.tr.near(y)) s.update(s.tr.p(y));
    }
    for (const f of followers) if (f.near(y)) f.update(y);
  }
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };
  let resizeQueued = false;
  const onResize = () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; measureAll(); });
  };

  /* ------------------------------------------------------------ stops */
  // A scene with stops never rests halfway: when a scroll comes to rest inside it, the page
  // finishes the move in the direction it was going (down: to the end, up: to the start).
  // Any movement counts, so one wheel notch or arrow key is enough to go either way.
  const hasScrollEnd = 'onscrollend' in window;
  let lastY = 0, dir = 1, endTimer = 0;
  const onScrollDir = () => { const y = scrollY; if (y !== lastY) dir = y > lastY ? 1 : -1; lastY = y; };
  // The move is a glide of its own, slower than the browser's smooth scroll: about 1.7 s down
  // through the zoom, 1.1 s back up (less for a shorter way). Any wheel, touch, key or click stops it.
  const GLIDE_DOWN = 1700, GLIDE_UP = 1100;
  let glideId = 0;
  const stopGlide = () => { if (glideId) { cancelAnimationFrame(glideId); glideId = 0; } };
  function glide(to, ms) {
    stopGlide();
    const from = scrollY, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      scrollTo({ top: from + (to - from) * (0.5 - Math.cos(Math.PI * k) / 2), behavior: 'instant' });
      glideId = k < 1 ? requestAnimationFrame(step) : 0;
    };
    glideId = requestAnimationFrame(step);
  }
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((t) => addEventListener(t, stopGlide, { passive: true }));
  function settle() {
    if (glideId) return;                        // the glide's own scrolls end every frame
    const y = scrollY;
    for (const s of scenes) {
      if (!s.stops || !s.el.classList.contains('scene-on')) continue;
      const start = s.tr.top, end = s.tr.top + s.tr.len;
      if (y <= start + 1 || y >= end - 1) continue;
      const to = dir > 0 ? end : start;
      const share = Math.abs(to - y) / s.tr.len;          // part of the way still to go
      glide(to, (dir > 0 ? GLIDE_DOWN : GLIDE_UP) * Math.max(0.35, Math.sqrt(share)));
    }
  }
  // scrollend where there is one; elsewhere a short quiet spell after the last scroll event
  const onScrollEnd = hasScrollEnd ? settle : () => { clearTimeout(endTimer); endTimer = setTimeout(settle, 160); };

  /* ------------------------------------------------------------ reveals */
  let io = null;
  function startReveals() {
    if (!('IntersectionObserver' in window)) return;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.remove('pending'); io.unobserve(e.target); }
      }
    }, { rootMargin: '0px 0px -6% 0px' });
    const fold = innerHeight * 0.96;
    document.querySelectorAll('[data-reveal]').forEach((el) => {
      if (el.getBoundingClientRect().top < fold) return;     // already on screen: never hide it
      const sibs = [...el.parentElement.children].filter((x) => x.hasAttribute('data-reveal'));
      el.style.setProperty('--d', `${Math.min(sibs.indexOf(el), 4) * 0.07}s`);
      el.classList.add('pending');
      io.observe(el);
    });
  }
  function stopReveals() {
    if (io) io.disconnect();
    io = null;
    document.querySelectorAll('[data-reveal].pending').forEach((el) => el.classList.remove('pending'));
  }

  /* ------------------------------------------------------------ start / stop */
  function start() {
    running = true;
    measureAll();
    startReveals();
    addEventListener('scroll', request, { passive: true });
    addEventListener('scroll', onScrollDir, { passive: true });
    addEventListener(hasScrollEnd ? 'scrollend' : 'scroll', onScrollEnd, { passive: true });
    addEventListener('resize', onResize);
  }
  function stop() {
    running = false;
    removeEventListener('scroll', request);
    removeEventListener('scroll', onScrollDir);
    removeEventListener(hasScrollEnd ? 'scrollend' : 'scroll', onScrollEnd);
    clearTimeout(endTimer);
    stopGlide();
    removeEventListener('resize', onResize);
    scenes.forEach((s) => { s.el.classList.remove('scene-on'); s.reset(); });
    followers.forEach((f) => f.reset());
    stopReveals();
  }

  // Keep focused content visible even mid-animation (keyboard users).
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest) return;
    // Focus inside a running scene: scroll to where its content is fully shown, so the
    // scroll position and the scene state agree (the browser's own focus scroll does not know).
    const sc = running && scenes.find((x) => x.focusP != null && x.el.classList.contains('scene-on') && x.el.contains(e.target));
    if (sc) requestAnimationFrame(() => { if (!sc.el.contains(document.activeElement)) return; scrollTo({ top: sc.tr.top + sc.tr.len * sc.focusP, behavior: 'instant' }); frame(); });
    const pending = e.target.closest('[data-reveal].pending');
    if (pending) { pending.style.transition = 'none'; pending.classList.remove('pending'); if (io) io.unobserve(pending); }
  });

  // Page to page (see "page transitions" in site.css), the header, the underline of the current
  // page and the colour block of the page header are shared. One that is off screen drops its
  // name, so it never flies in from outside.
  const SHARED = ['.site-header', '.nav-line', '.page-hero', '.page-hero-inner', '.page-hero-e'];
  const sharedOffscreen = () => SHARED.forEach((q) => {
    const el = document.querySelector(q);
    const r = el && el.getBoundingClientRect();
    if (r && (r.bottom <= 0 || r.top >= innerHeight)) el.style.viewTransitionName = 'none';
  });
  // (Arriving pages do the same, and set the direction, in the inline head script: pagereveal
  // fires before this file runs.)
  // Going to the same page in the other language: one calm crossfade of the whole page, so nothing
  // is shared (the arriving page drops its names too, in the inline head script).
  const toOtherLanguage = (e) => {
    try {
      const u = new URL(e.activation.entry.url);
      return u.origin === location.origin && u.pathname !== location.pathname &&
        [...document.querySelectorAll('link[rel="alternate"][hreflang]')].some((l) => new URL(l.href).pathname === u.pathname);
    } catch { return false; }
  };
  addEventListener('pageswap', (e) => {
    const v = e.viewTransition;
    if (!v) return;
    // a skipped or aborted transition is not an error: settle all three of its promises
    [v.ready, v.finished, v.updateCallbackDone].forEach((p) => p && p.catch(() => {}));
    if (toOtherLanguage(e)) {
      SHARED.forEach((q) => { const el = document.querySelector(q); if (el) el.style.viewTransitionName = 'none'; });
      return;
    }
    sharedOffscreen();
    // leaving the home page at its top: the e of the zoom hands over to the same e in one piece,
    // which morphs into the corner e of the page header (only at rest, scrollY 0)
    if (document.querySelector('.home-e') && scrollY < 8) document.documentElement.classList.add('vt-e');
  });
  // Back on a page restored from the back/forward cache, the names it dropped come back.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    document.documentElement.classList.remove('vt-e');
    SHARED.forEach((q) => {
      const el = document.querySelector(q);
      if (el) el.style.viewTransitionName = '';
    });
  });

  if (!reduceMQ.matches) start();
  reduceMQ.addEventListener('change', () => { if (reduceMQ.matches) stop(); else start(); });
  // The system switching light and dark fades too, unless a theme was picked in the panel. The
  // page has not been drawn in the new colours yet when this runs: it holds the old ones for the
  // picture of the old state, and lets go of them inside the transition.
  darkMQ.addEventListener('change', (e) => {
    const picked = store.get('es-theme');
    if (picked === 'light' || picked === 'dark') return;
    if (document.startViewTransition && !reduceMQ.matches) d.setAttribute('data-theme', e.matches ? 'light' : 'dark');
    withTransition(() => applyTheme(null));
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (running) measureAll(); });
  addEventListener('load', () => { if (running) measureAll(); });
})();
