/* Eiland Studio, prototype script. Everything here is an enhancement: the pages read and
   work without it. Four jobs:
   1. colour preferences (season by date or chosen, light/dark), kept in localStorage only
      when the visitor chooses something;
   2. the scroll scene: the zoom through the e's eye;
   3. small scroll links: reveals (IntersectionObserver), the step line, parallax (the app
      screens in their panels, the large e's);
   4. the header logo across page transitions (View Transitions).
   Scenes write only transform, opacity and clip-path. The zoom scales two flat layers cut to the
   e (clip-path: path(), vector masks), so it stays sharp at any scale without redrawing a picture.
   Where the browser has scroll-driven animations, the zoom and the drift of the e's and the app
   screens run in CSS, with the scroll; the script only measures and sets them up. */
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
  // scroll-driven animations (Safari from 26, Chromium): the zoom and the drift run with the scroll,
  // off the main thread; without them the script moves them at each frame
  const SCROLL_TL = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline: view(0px)'));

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

  // A path of the brand file (absolute M, L, H, V, A and Z, as the e is drawn) as a list of
  // subpaths, and one of them written moved and scaled: x → ax + b·x, y → ay + b·y, in pixels.
  function subpaths(d) {
    const t = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE]-?\d+)?/g) || [];
    const ARGS = { M: 2, L: 2, H: 1, V: 1, A: 7, Z: 0 };
    const out = [];
    let i = 0, c = '';
    while (i < t.length) {
      if (/[a-zA-Z]/.test(t[i])) c = t[i++];
      else if (c === 'Z') return [];                     // a number after Z: not a path this can read
      if (!(c in ARGS) || (c !== 'M' && !out.length)) return [];   // relative or curved: neither is in the e
      if (c === 'M') out.push([]);
      const v = t.slice(i, i + ARGS[c]).map(Number);
      if (v.length < ARGS[c] || v.some(isNaN)) return [];
      out[out.length - 1].push([c, ...v]);
      i += ARGS[c];
      if (c === 'M') c = 'L';                            // numbers after a move are lines
    }
    return out;
  }
  const px = (v) => Math.round(v * 100) / 100;
  function pathD(sub, ax, ay, b) {
    let s = '';
    for (const [c, ...v] of sub) {
      if (c === 'M' || c === 'L') s += `${c}${px(ax + b * v[0])} ${px(ay + b * v[1])}`;
      else if (c === 'H') s += `H${px(ax + b * v[0])}`;
      else if (c === 'V') s += `V${px(ay + b * v[0])}`;
      else if (c === 'A') s += `A${px(b * v[0])} ${px(b * v[1])} ${v[2]} ${v[3]} ${v[4]} ${px(ax + b * v[5])} ${px(ay + b * v[6])}`;
      else s += 'Z';
    }
    return s;
  }

  // The zoom through the eye. Two flat layers in one box (.eye-zoomer), cut to the e once: the sea
  // around the e (.eye-sea) and the creme e with its eye cut out (.eye-body); the colour and the logo
  // beyond lie under them and show through the eye. The zoom only scales and moves the box, so no
  // cut line is redrawn while it runs. Safari on iOS stuttered when the script redrew the two cut
  // lines at each frame (owner, 13 Dec 2026, after the first fix): its updates came at 60 Hz and a
  // frame behind the scroll. With scroll-driven animations the box follows the scroll on its own:
  // the zoom is written out as keyframes (@keyframes eye-zoom, eye-logo; see "the zoom" in site.css).
  function eyeScene(el) {
    const stage = el.querySelector('.eye-stage');
    const front = el.querySelector('[data-eye-front]');
    const svg = front.querySelector('svg');
    const g = el.querySelector('[data-eye-zoom]');
    const zoomer = el.querySelector('[data-eye-zoomer]');       // the box: 1 px = 1 unit of the svg
    const sea = el.querySelector('[data-eye-sea]');             // the sea, cut to the outside of the e
    const body = el.querySelector('[data-eye-body]');           // the creme e, its eye cut out
    const beyond = el.querySelector('[data-eye-beyond]');
    const brand = el.querySelector('[data-brand]');
    const tr = track(el, stage);
    // the e of the svg: its outline, then its eye
    const eD = svg.querySelector('.eye-e');
    const D = eD ? eD.getAttribute('d') || '' : '';
    const [OUTLINE, EYE] = subpaths(D);
    let zMax = 8, F = [50, 40], S = [50, 50], unit = 1, W = 0, H = 0, z0 = 2.2, sheet = null;
    // the svg's zoom at p (user point P → S + z(P − F)) in stage pixels: the svg is centred on the
    // stage, 72 units across, so P lands at the middle + unit·(S + z(P − F) − 50) = (ax, ay) + b·P
    const at = (p) => {
      // from the first pixel of scroll the view zooms into the tinted eye (exponential scale)
      const z = z0 * Math.pow(zMax / z0, inOut(seg(p, 0, 0.8)));
      return [W / 2 + unit * (S[0] - 50 - z * F[0]), H / 2 + unit * (S[1] - 50 - z * F[1]), unit * z];
    };
    const zoomAt = (p) => { const [ax, ay, b] = at(p); return `translate(${px(ax)}px,${px(ay)}px) scale(${+b.toFixed(5)})`; };
    // the logo appears only once the eye is open wide enough to show it whole
    const logoAt = (p) => { const o = out(seg(p, 0.5, 0.88)); return [n(o), `scale(${n(lerp(0.86, 1, o))})`]; };
    return {
      el, tr,
      ok: () => vh >= 460 && !!(OUTLINE && EYE && zoomer && sea && body && beyond),
      stops: true,
      measure() {
        tr.measure();
        // exact layout sizes: the e must lie where the svg would draw it (and where .home-e lies for
        // the page transition); clientWidth would round (288.6 px on a 390 px phone)
        unit = (parseFloat(getComputedStyle(svg).width) || svg.getBoundingClientRect().width) / 72;
        const sr = stage.getBoundingClientRect();
        W = sr.width; H = sr.height;
        const A = W / H;
        // the largest rectangle with the screen's aspect that fits in the eye:
        // the eye is the half ellipse (centre 50,50; 23.5 x 24.2) above the bar at y 44.75
        let lo = 0, hi = 20;
        for (let i = 0; i < 32; i++) {
          const h = (lo + hi) / 2, w = A * h;
          const fits = ((w / 2) / 23.5) ** 2 + ((5.25 + h) / 24.2) ** 2 <= 1;
          if (fits) lo = h; else hi = h;
        }
        const fx = 50, fy = 44.75 - lo / 2;
        // at the end that rectangle fills the screen with a tenth to spare: the eye covers it all
        zMax = (H / (lo * unit)) * 1.1;
        // start: the cropped e of the page top (same numbers as the CSS); end: that rectangle centred.
        // One fixed point F inside the eye stays put on screen (at S), so the view zooms straight in.
        const small = vw < 720;
        const q0 = small ? [62, 54] : [66, 96];
        z0 = small ? 1.55 : 2.2;
        F = [0, 1].map((i) => (50 - zMax * [fx, fy][i] - q0[i] + z0 * 50) / (z0 - zMax));
        S = [0, 1].map((i) => q0[i] + z0 * (F[i] - 50));
        // the sea: a box that covers the stage at the start (from there it only grows), with room for
        // the bars of iOS Safari coming and going, cut to the e's outline. Whole units, so the path
        // keeps the digits of the brand file.
        const [ax0, ay0, b0] = at(0);
        const m = Math.ceil((0.3 * Math.max(W, H)) / b0) + 2;
        const x0 = Math.floor(-ax0 / b0) - m, y0 = Math.floor(-ay0 / b0) - m;
        const w = Math.ceil((W - ax0) / b0) + m - x0, h = Math.ceil((H - ay0) / b0) + m - y0;
        Object.assign(sea.style, { left: x0 + 'px', top: y0 + 'px', width: w + 'px', height: h + 'px' });
        sea.style.clipPath = `path(evenodd, "M0 0H${w}V${h}H0Z${pathD(OUTLINE, -x0, -y0, 1)}")`;
        body.style.clipPath = `path(evenodd, "${D}")`;
        if (SCROLL_TL) {
          // the zoom as keyframes of the scene's progress (65 steps up to 0.8, where it ends; straight
          // lines between them keep the fixed point exactly in place and stay within 0.3 % of the scale)
          const Z = [], L = ['0%{opacity:0;transform:scale(.86)}'];
          for (let i = 0; i <= 64; i++) { const p = (0.8 * i) / 64; Z.push(`${n(p * 100)}%{transform:${zoomAt(p)}}`); }
          Z.push(`100%{transform:${zoomAt(1)}}`);
          for (let i = 0; i <= 24; i++) { const p = 0.5 + (0.38 * i) / 24, [o, t] = logoAt(p); L.push(`${n(p * 100)}%{opacity:${o};transform:${t}}`); }
          L.push('100%{opacity:1;transform:none}');
          if (!sheet) { sheet = document.createElement('style'); document.head.appendChild(sheet); }
          sheet.textContent = `@keyframes eye-zoom{${Z.join('')}}@keyframes eye-logo{${L.join('')}}`;
        }
        // where the page stands now; with scroll-driven animations only until their timeline has a
        // time (the first frames after loading), since an animation wins over these
        this.place(tr.p(scrollY));
      },
      place(p) {
        zoomer.style.transform = zoomAt(p);
        const [o, t] = logoAt(p);
        beyond.style.opacity = o;
        beyond.style.transform = t;
      },
      update(p) {
        if (!SCROLL_TL) this.place(p);
        // once the eye is open, the logo beyond it builds itself (once per visit)
        if (brand && p >= 0.62) brand.classList.add('is-in');
      },
      reset() { [g, front, zoomer, sea, body, beyond].forEach((x) => x && x.removeAttribute('style')); },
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
  // Parallax and rise are CSS where the browser has scroll-driven animations ("drift" in site.css).
  const followers = [
    ...[...document.querySelectorAll('[data-progress]')].map((el) => follower(el, 'progress')),
    ...(SCROLL_TL ? [] : [...document.querySelectorAll('[data-parallax]')].map((el) => follower(el, 'parallax'))),
    ...(SCROLL_TL ? [] : [...document.querySelectorAll('[data-rise]')].map((el) => follower(el, 'rise'))),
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
  // A block below the screen waits hidden (.pending) and fades and rises when it comes on screen,
  // the blocks of a group .07 s apart (data-reveal: its place, 0 to 4). The fade and the rise run
  // from here, a frame at a time, not as CSS animations: Safari 27.3 runs those on a thread of its
  // own, and while the page scrolled that thread held them still for 60 to 80 ms at a time and then
  // jumped (owner, 21 Dec 2026: on the Mac the text lagged and then popped in). See "reveals" in site.css.
  const bezier = (x1, y1, x2, y2) => (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 24; i++) {
      t = (lo + hi) / 2;
      if (3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t < x) lo = t; else hi = t;
    }
    return 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  };
  const easeOut = bezier(0.16, 0.84, 0.24, 1);           // --ease-out in site.css
  const FADE = 900, RISE = 1100, RISE_PX = 26, STEP = 70;  // ms, ms, px, ms between the blocks of a group
  const revealing = new Map();                             // block → [its first frame, its wait]
  let io = null, revealId = 0;
  function revealFrame(now) {
    revealId = 0;
    for (const [el, r] of revealing) {
      if (r[0] == null) r[0] = now;                        // the clock starts with the first frame drawn
      const t = now - r[0] - r[1];
      if (t >= RISE) { done(el); continue; }
      el.style.opacity = n(easeOut(t / FADE));
      el.style.transform = `translateY(${n(RISE_PX * (1 - easeOut(t / RISE)))}px)`;
    }
    if (revealing.size) revealId = requestAnimationFrame(revealFrame);
  }
  function done(el) {
    revealing.delete(el);
    el.style.opacity = el.style.transform = '';
    el.classList.replace('pending', 'in');                 // keeps its layer: nothing is painted at the end
  }
  function startReveals() {
    if (!('IntersectionObserver' in window)) return;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        revealing.set(e.target, [null, STEP * (+e.target.dataset.reveal || 0)]);
        if (!revealId) revealId = requestAnimationFrame(revealFrame);
      }
    }, { rootMargin: '0px 0px -6% 0px' });
    const fold = innerHeight * 0.96;
    document.querySelectorAll('[data-reveal]').forEach((el) => {
      if (el.getBoundingClientRect().top < fold) return;     // already on screen: never hide it
      const sibs = [...el.parentElement.children].filter((x) => x.hasAttribute('data-reveal'));
      el.dataset.reveal = Math.min(sibs.indexOf(el), 4);
      el.classList.add('pending');
      io.observe(el);
    });
  }
  function stopReveals() {
    if (io) io.disconnect();
    io = null;
    if (revealId) cancelAnimationFrame(revealId);
    revealId = 0;
    revealing.forEach((_, el) => { el.style.opacity = el.style.transform = ''; });
    revealing.clear();
    document.querySelectorAll('[data-reveal].pending, [data-reveal].in').forEach((el) => el.classList.remove('pending', 'in'));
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
    if (pending) { if (io) io.unobserve(pending); done(pending); }   // shown at once, without the animation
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

  /* ------------------------------------------------------------ the bars of Safari on iOS */
  // Each band (see "the bars of Safari on iOS" in site.css) takes the colour of the page under it
  // (it paints nothing itself): at three points along it, the first element with a colour of its own (its
  // background colour, or --tint for a layer painted with an image: the sea of the zoom); the
  // colour most of them show, the middle one if all differ. Safari fades its bars to a new colour,
  // so while the page scrolls a look every tenth of a second is enough, and one more at rest.
  const bands = [...document.querySelectorAll('.edge-tint')].filter((b) => getComputedStyle(b).display !== 'none');
  if (bands.length && document.elementsFromPoint) {
    const rgb = (c) => {
      const h = /^#([0-9a-f]{6})$/i.exec(c);
      return h ? `rgb(${[0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)).join(', ')})` : c;
    };
    const solid = (c) => {
      if (!c || c === 'transparent') return false;
      const m = /^rgba?\(([^)]*)\)$/.exec(c);
      if (!m) return true;
      const a = m[1].split(/[\s,/]+/).filter(Boolean)[3];
      return a === undefined || parseFloat(a) >= 0.9;
    };
    const colourAt = (x, y) => {
      for (const el of document.elementsFromPoint(x, y)) {
        if (el.classList.contains('edge-tint')) continue;
        const cs = getComputedStyle(el);
        const t = cs.getPropertyValue('--tint').trim();
        if (t) return rgb(t);
        if (solid(cs.backgroundColor)) return cs.backgroundColor;
      }
      return null;
    };
    const paintBands = () => {
      for (const b of bands) {
        const r = b.getBoundingClientRect(), y = r.top + r.height / 2;
        const votes = new Map();
        let best = null, most = 0;
        for (const f of [0.5, 0.2, 0.8]) {
          const c = colourAt(innerWidth * f, y);
          if (!c) continue;
          const v = (votes.get(c) || 0) + 1;
          votes.set(c, v);
          if (v > most) { most = v; best = c; }
        }
        if (best && best !== b.dataset.tint) { b.dataset.tint = best; b.style.backgroundColor = best; }
      }
    };
    let tintTimer = 0, lastTint = 0;
    const tint = () => {
      if (tintTimer) return;
      tintTimer = setTimeout(() => { tintTimer = 0; lastTint = performance.now(); paintBands(); }, Math.max(0, 100 - (performance.now() - lastTint)));
    };
    paintBands();
    addEventListener('scroll', tint, { passive: true });
    if (hasScrollEnd) addEventListener('scrollend', tint, { passive: true });
    addEventListener('resize', tint);
    addEventListener('load', tint);
    addEventListener('pageshow', tint);
    // a colour or theme from the panel (or the system): the page has its new colours at once
    new MutationObserver(tint).observe(d, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  }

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
