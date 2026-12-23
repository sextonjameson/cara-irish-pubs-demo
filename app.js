/* Cara Irish Pubs — website concept by Supire AI
   Vanilla JS: scroll-driven pour sequence, nav, menu, reveals. */
(function () {
  'use strict';

  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var REDUCED = reduceMQ.matches;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };

  /* =======================================================
     NAV + MOBILE MENU
     ======================================================= */
  var nav = document.getElementById('nav');
  var burger = nav.querySelector('.nav__burger');
  var menu = document.getElementById('menu');

  function onNavScroll() {
    nav.classList.toggle('is-scrolled', window.scrollY > 40);
  }
  window.addEventListener('scroll', onNavScroll, { passive: true });
  onNavScroll();

  function setMenu(open) {
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.body.classList.toggle('menu-open', open);
    if (open) {
      menu.hidden = false;
      requestAnimationFrame(function () { menu.classList.add('is-open'); });
      var first = menu.querySelector('a');
      if (first) first.focus({ preventScroll: true });
    } else {
      menu.classList.remove('is-open');
      setTimeout(function () { if (!menu.classList.contains('is-open')) menu.hidden = true; }, REDUCED ? 0 : 400);
    }
  }
  burger.addEventListener('click', function () {
    setMenu(burger.getAttribute('aria-expanded') !== 'true');
  });
  menu.addEventListener('click', function (e) {
    if (e.target.closest('a')) setMenu(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && burger.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      burger.focus();
    }
  });
  window.addEventListener('resize', function () {
    if (window.innerWidth > 1080 && burger.getAttribute('aria-expanded') === 'true') setMenu(false);
  });

  /* =======================================================
     REVEAL ON SCROLL
     ======================================================= */
  var reveals = document.querySelectorAll('.reveal');
  if (REDUCED || !('IntersectionObserver' in window)) {
    reveals.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('is-in');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  }

  /* =======================================================
     POUR SEQUENCE
     ======================================================= */
  var seq = document.querySelector('.seq');
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('pour');
  if (!seq || !stage || !canvas) return;

  var ctx = canvas.getContext('2d', { alpha: false });
  var FRAMES = 192;
  var LAST = FRAMES - 1;
  // Glass bounding box inside each frame (fractions of frame width/height)
  var GLASS = { x0: 0.263, x1: 0.742, y0: 0.186, y1: 0.923 };
  // Background of the source frames; used to lift it to pure white so that
  // mix-blend-mode: multiply melts it perfectly into the page background.
  var DODGE = 'rgb(11,12,17)'; // 255 - (244,243,238)

  var steps = Array.prototype.slice.call(seq.querySelectorAll('.step'));
  var nums = Array.prototype.slice.call(seq.querySelectorAll('.seq__num-big i'));
  var bgword = seq.querySelector('.seq__bgword');
  var cue = seq.querySelector('.seq__cue');
  var progress = seq.querySelector('.seq__progress');
  var annot = document.getElementById('annot');
  var svg = document.getElementById('seqLines');
  var gAnnot = svg.querySelector('.g-annot');
  var gCards = svg.querySelector('.g-cards');
  var annotLine = document.getElementById('annotLine');
  var annotDot = document.getElementById('annotDot');
  var cardsWrap = document.getElementById('cards');
  var cards = Array.prototype.slice.call(cardsWrap.querySelectorAll('.card'));
  var cardLines = svg.querySelectorAll('.g-cards line');
  var cardDots = svg.querySelectorAll('.g-cards circle');

  // Windows: [fadeInStart, fullStart, fullEnd, fadeOutEnd]
  var WIN = [
    [-1, -1, 0.15, 0.19],
    [0.18, 0.22, 0.43, 0.47],
    [0.45, 0.49, 0.68, 0.72],
    [0.70, 0.75, 2, 2]
  ];
  function winOpacity(p, w) {
    if (p <= w[0] || p >= w[3]) return 0;
    if (p < w[1]) return (p - w[0]) / (w[1] - w[0]);
    if (p > w[2]) return 1 - (p - w[2]) / (w[3] - w[2]);
    return 1;
  }
  function ease(t) { return t * t * (3 - 2 * t); }

  function frameAt(p) {
    // Hold the empty glass, play the pour, then reach the settled pint
    // before the "settle" step and annotation appear (bottle leaves ~frame 124).
    var keys = [[0, 0], [0.12, 0.03], [0.46, 0.66], [0.70, 0.97], [1, 1]];
    for (var i = 1; i < keys.length; i++) {
      if (p <= keys[i][0]) {
        var a = keys[i - 1], b = keys[i];
        return a[1] + (b[1] - a[1]) * (p - a[0]) / (b[0] - a[0]);
      }
    }
    return 1;
  }
  var state = {
    mobile: null,
    frames: [],
    loaded: [],
    drawn: -1,
    want: 0,
    target: 0,
    current: 0,
    running: false,
    W: 0, H: 0,
    glass: { x: 0, y: 0, w: 0, h: 0 },
    dpr: 1,
    gen: 0
  };

  function framePath(i) {
    var n = ('00' + i).slice(-3);
    return state.mobile ? 'media/pour/m_' + n + '.webp' : 'media/pour/pour_' + n + '.webp';
  }

  /* ---------- loading ---------- */
  function loadOrder() {
    // Coarse-to-fine so any scroll position quickly has a near frame.
    var order = [], seen = {};
    function add(i) { if (!seen[i]) { seen[i] = 1; order.push(i); } }
    add(0); add(LAST);
    [32, 16, 8, 4, 2, 1].forEach(function (step) {
      for (var i = 0; i < FRAMES; i += step) add(i);
    });
    return order;
  }

  function loadFrame(i, gen) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        var done = function () {
          if (gen !== state.gen) return resolve();
          state.frames[i] = img;
          state.loaded[i] = true;
          resolve();
          scheduleDraw();
        };
        if (img.decode) img.decode().then(done, done); else done();
      };
      img.onerror = function () { resolve(); };
      img.src = framePath(i);
    });
  }

  function startLoading() {
    state.gen++;
    var gen = state.gen;
    state.frames = new Array(FRAMES);
    state.loaded = new Array(FRAMES);
    state.drawn = -1;

    if (REDUCED) {
      loadFrame(LAST, gen);
      return;
    }
    var queue = loadOrder();
    var first = queue.shift(); // frame 0 first, alone, drawn immediately
    loadFrame(first, gen).then(function () {
      if (gen !== state.gen) return;
      var active = 0, CONC = 6;
      function pump() {
        while (active < CONC && queue.length) {
          active++;
          loadFrame(queue.shift(), gen).then(function () {
            active--;
            if (gen === state.gen) pump();
          });
        }
      }
      pump();
    });
  }

  function nearestLoaded(idx) {
    if (state.loaded[idx]) return idx;
    for (var d = 1; d < FRAMES; d++) {
      if (idx - d >= 0 && state.loaded[idx - d]) return idx - d;
      if (idx + d <= LAST && state.loaded[idx + d]) return idx + d;
    }
    return -1;
  }

  /* ---------- glass logo ---------- */
  // Guinness logo printed on the glass. Placement is in frame space
  // (fractions of the canvas), so it stays locked to the glass.
  // The PNGs are 1112x954: the 1016x858 artwork centred inside 48 px of
  // transparent padding on every side. w and aspect describe the whole
  // padded image, scaled up by 1112/1016 so the artwork itself stays 0.25
  // of the canvas width. The padding is symmetric, so cx/cy (the artwork
  // centre) are unchanged.
  var LOGO = { w: 0.25 * 1112 / 1016, cx: 0.5, cy: 302 / 818, aspect: 954 / 1112, f0: 78, f1: 88 };
  var logoDark = { img: null, ready: false };
  var logoLight = { img: null, ready: false };

  function loadLogo(slot, src) {
    try {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        slot.img = img;
        slot.ready = true;
        drawFrame(true);
      };
      img.onerror = function () {};
      img.src = src;
    } catch (e) { /* fail silently */ }
  }

  function drawLogo(idx) {
    if (!logoDark.ready && !logoLight.ready) return;
    var t = clamp((idx - LOGO.f0) / (LOGO.f1 - LOGO.f0), 0, 1);
    t = t * t * (3 - 2 * t);
    var lw = canvas.width * LOGO.w;
    var lh = lw * LOGO.aspect;
    var lx = canvas.width * LOGO.cx - lw / 2;
    var ly = canvas.height * LOGO.cy - lh / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.shadowColor = 'rgba(18,10,4,0.40)';
    ctx.shadowBlur = lw * 0.012;
    ctx.shadowOffsetX = lw * 0.006;
    ctx.shadowOffsetY = lw * 0.012;
    if (logoDark.ready) {
      ctx.globalAlpha = 1;
      ctx.drawImage(logoDark.img, lx, ly, lw, lh);
      if (logoLight.ready && t > 0) {
        ctx.globalAlpha = t;
        ctx.drawImage(logoLight.img, lx, ly, lw, lh);
      }
    } else if (t > 0.5) {
      ctx.globalAlpha = 1;
      ctx.drawImage(logoLight.img, lx, ly, lw, lh);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /* ---------- drawing ---------- */
  function paintBlank() {
    // White * multiply == page background, so this is invisible (never black).
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function drawFrame(force) {
    var idx = nearestLoaded(state.want);
    if (idx < 0) { if (force) paintBlank(); return; }
    if (idx === state.drawn && !force) return;
    var img = state.frames[idx];
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Lift the frame's warm off-white to pure white (see DODGE above).
    ctx.globalCompositeOperation = 'color-dodge';
    ctx.fillStyle = DODGE;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    drawLogo(idx);
    state.drawn = idx;
  }

  loadLogo(logoDark, 'media/guinness-logo-dark.png');
  loadLogo(logoLight, 'media/guinness-logo-light.png');

  var drawQueued = false;
  function scheduleDraw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(function () { drawQueued = false; drawFrame(false); });
  }

  /* ---------- layout ---------- */
  function layout() {
    var mobile = window.innerWidth <= 820;
    var W = stage.clientWidth, H = stage.clientHeight;
    state.W = W; state.H = H;

    var glassFrac = GLASS.y1 - GLASS.y0;
    var glassH, fH, fTop;
    if (mobile) {
      glassH = Math.min(H * 0.44, W * 1.0);
      fH = glassH / glassFrac;
      fTop = H * 0.60 - fH * (GLASS.y0 + GLASS.y1) / 2;
    } else {
      // Pin the frame's top edge just above the viewport (−1% of its height)
      // so the bottle's top is never sliced by the stage, while the glass,
      // its base and its shadow stay fully in view.
      fH = H;
      fTop = -0.01 * fH;
      glassH = fH * glassFrac;
    }
    var fW = fH * 600 / 818;
    var fLeft = W / 2 - fW * (GLASS.x0 + GLASS.x1) / 2;

    canvas.style.width = fW + 'px';
    canvas.style.height = fH + 'px';
    canvas.style.transform = 'translate3d(' + fLeft.toFixed(2) + 'px,' + fTop.toFixed(2) + 'px,0)';

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.dpr = dpr;
    var cw = Math.round(fW * dpr), ch = Math.round(fH * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw; canvas.height = ch;
    }

    state.glass = {
      x: fLeft + fW * GLASS.x0,
      y: fTop + fH * GLASS.y0,
      w: fW * (GLASS.x1 - GLASS.x0),
      h: glassH
    };

    // Room left of the glass for the opening headline (desktop): the
    // step-1 block is sized to this so "fáilte." never touches the glass.
    var padL = parseFloat(getComputedStyle(steps[0]).paddingLeft) || 0;
    var room = state.glass.x - padL - Math.max(32, W * 0.035);
    stage.style.setProperty('--hero-room', Math.max(200, Math.round(room)) + 'px');

    if (state.mobile !== mobile) {
      state.mobile = mobile;
      paintBlank();
      startLoading();
    } else {
      drawFrame(true);
    }
    placeGraphics();
  }

  function setLine(el, x1, y1, x2, y2) {
    el.setAttribute('x1', x1.toFixed(1)); el.setAttribute('y1', y1.toFixed(1));
    el.setAttribute('x2', x2.toFixed(1)); el.setAttribute('y2', y2.toFixed(1));
  }

  function placeGraphics() {
    var g = state.glass, W = state.W, mobile = state.mobile;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + state.H);

    // Annotation: leader from the foam head out to the right
    var ax0 = g.x + g.w * 0.80, ay = g.y + g.h * 0.09;
    var labelX = mobile ? Math.min(g.x + g.w + 6, W - 90) : g.x + g.w + 70;
    setLine(annotLine, ax0, ay, labelX - 10, ay);
    annotDot.setAttribute('cx', ax0.toFixed(1)); annotDot.setAttribute('cy', ay.toFixed(1));
    annot.style.setProperty('--ax', labelX + 'px');
    annot.style.setProperty('--ay', ay + 'px');
    if (mobile) setLine(annotLine, ax0, ay, labelX - 4, ay);

    // Cards around the glass
    var layoutDef = mobile ? [
      { side: 'l', y: 0.14, ax: 0.16, ay: 0.12 },
      { side: 'l', y: 0.62, ax: 0.22, ay: 0.58 },
      { side: 'r', y: 0.36, ax: 0.84, ay: 0.34 },
      { side: 'r', y: 0.82, ax: 0.78, ay: 0.80 }
    ] : [
      { side: 'l', y: 0.10, ax: 0.14, ay: 0.08 },
      { side: 'l', y: 0.62, ax: 0.20, ay: 0.58 },
      { side: 'r', y: 0.56, ax: 0.84, ay: 0.48 },
      { side: 'r', y: 0.84, ax: 0.78, ay: 0.82 }
    ];
    var gap = mobile ? -18 : 64;
    var edge = mobile ? 8 : 24;
    cards.forEach(function (card, i) {
      var d = layoutDef[i];
      var w = card.offsetWidth;
      var cy = g.y + g.h * d.y;
      var cx, lx;
      if (d.side === 'l') {
        cx = Math.max(edge, g.x - gap - w);
        lx = cx + w;
      } else {
        cx = Math.min(W - edge - w, g.x + g.w + gap);
        lx = cx;
      }
      card.style.setProperty('--cx', cx + 'px');
      card.style.setProperty('--cy', cy + 'px');
      var px = g.x + g.w * d.ax, py = g.y + g.h * d.ay;
      setLine(cardLines[i], px, py, lx, cy);
      cardDots[i].setAttribute('cx', px.toFixed(1));
      cardDots[i].setAttribute('cy', py.toFixed(1));
    });
  }

  /* ---------- choreography ---------- */
  var lastP = -1;
  function applyProgress(p) {
    if (Math.abs(p - lastP) < 0.0002) return;
    lastP = p;

    var ops = WIN.map(function (w) { return ease(winOpacity(p, w)); });

    steps.forEach(function (el, i) {
      var o = ops[i];
      var w = WIN[i];
      var mid = (w[1] + w[2]) / 2;
      var dir = p < mid ? 1 : -1; // enter from below, leave upwards
      var ty = (1 - o) * 36 * dir;
      el.style.setProperty('--o', o.toFixed(3));
      el.firstElementChild.style.setProperty('--ty', ty.toFixed(1) + 'px');
      el.classList.toggle('is-visible', o > 0.001);
      el.classList.toggle('is-active', o > 0.5);
      if (nums[i]) {
        nums[i].style.setProperty('--o', o.toFixed(3));
        nums[i].style.setProperty('--ty', (ty * 0.6).toFixed(1) + 'px');
      }
    });

    // Background word: pouring phase, gentle horizontal drift
    var bo = ease(winOpacity(p, [0.16, 0.24, 0.44, 0.52]));
    bgword.style.setProperty('--o', bo.toFixed(3));
    bgword.style.setProperty('--bx', ((0.34 - p) * (state.mobile ? 60 : 220)).toFixed(1) + 'px');

    cue.style.setProperty('--o', ops[0].toFixed(3));

    var ao = ops[2];
    annot.style.setProperty('--o', ao.toFixed(3));
    annot.style.setProperty('--ty', ((1 - ao) * 10).toFixed(1) + 'px');
    gAnnot.style.setProperty('--o', ao.toFixed(3));

    var co = ops[3];
    cards.forEach(function (c, i) {
      var local = ease(clamp((co * 1.6) - i * 0.15, 0, 1));
      c.style.setProperty('--o', local.toFixed(3));
      c.style.setProperty('--ty', ((1 - local) * 18).toFixed(1) + 'px');
    });
    gCards.style.setProperty('--o', co.toFixed(3));
    seq.classList.toggle('is-cards', co > 0.6);

    progress.style.setProperty('--p', p.toFixed(4));

    state.want = Math.round(frameAt(p) * LAST);
    drawFrame(false);
  }

  function readTarget() {
    var rect = seq.getBoundingClientRect();
    var total = seq.offsetHeight - stage.offsetHeight;
    state.target = total > 0 ? clamp(-rect.top / total, 0, 1) : 0;
  }

  function tick() {
    var diff = state.target - state.current;
    if (Math.abs(diff) < 0.0004) {
      state.current = state.target;
      applyProgress(state.current);
      state.running = false;
      return;
    }
    state.current += diff * 0.18;
    applyProgress(state.current);
    requestAnimationFrame(tick);
  }

  function onScroll() {
    readTarget();
    if (!state.running) {
      state.running = true;
      requestAnimationFrame(tick);
    }
  }

  /* ---------- static (reduced motion) ---------- */
  function setupStatic() {
    seq.classList.add('is-static', 'is-cards');
    var stack = document.getElementById('seqStack');
    // Steps 2–4 move into a readable stacked list below the settled pint
    steps.slice(1).forEach(function (el) { stack.appendChild(el); });
    var s1 = steps[0];
    s1.style.setProperty('--o', '1');
    s1.classList.add('is-visible', 'is-active');
    cards.forEach(function (c) { c.style.setProperty('--o', '1'); c.style.setProperty('--ty', '0px'); });
    gCards.style.setProperty('--o', '1');
    state.want = LAST;
  }

  /* ---------- init ---------- */
  var resizeRaf = 0;
  function onResize() {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(function () {
      layout();
      if (!REDUCED) { lastP = -1; readTarget(); applyProgress(state.current); }
    });
  }

  if (REDUCED) {
    setupStatic();
    layout();
    drawFrame(true);
  } else {
    layout();
    readTarget();
    state.current = state.target;
    applyProgress(state.current);
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(onResize);
  // Switching the reduced-motion preference mid-session: simplest correct path.
  if (reduceMQ.addEventListener) {
    reduceMQ.addEventListener('change', function () { window.location.reload(); });
  }
})();
