/* ==========================================================================
   Background pattern "cracks" (see backdrop.js for the others): one continuous web of cracks behind the whole page. Each
   crack branches off another at a right angle (some curving into arcs), with a
   fringe of colored grain shaded off one side. After Jared Tarbell's "Substrate".
   It keeps clear of blocks of content, and on the home page it starts level with
   the caption under the protein, growing down the sides and on through the page.
   ========================================================================== */
(function () {
  var main = document.querySelector("main");
  var pattern = new URLSearchParams(location.search).get("pattern") || document.body.dataset.pattern;
  if (!main || !window.Int32Array || pattern !== "cracks") return;

  var root = document.documentElement;
  var hero = document.querySelector(".hero");
  var heroCanvas = hero && hero.querySelector("canvas.particles");
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var CELL = 2;        // collision grid, px
  var STRIP = 1024;    // page is drawn on canvases this tall, px
  var MARGIN = 26;     // clear space kept around blocks of text, px
  var JOIN_X = 140;    // text this close side by side is one block, px
  var JOIN_Y = 180;    // text this close in the same column is one block, px
  var BAND = 480;      // every band of the page this tall gets its own seeds, px
  var STEP = 0.42;     // how far a crack moves per step, px
  var GRAINS = 32;     // grains of color per step
  var seed = (Math.random() * 4294967296) >>> 0;

  var layer = document.createElement("div");
  layer.className = "sketch";
  layer.setAttribute("aria-hidden", "true");
  document.body.insertBefore(layer, document.body.firstChild);

  function rng32(a) {
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function cssVar(name) { return getComputedStyle(root).getPropertyValue(name).trim(); }
  function parseHex(v) {
    if (v.length === 4) v = "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    var n = parseInt(v.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Areas to keep clear, in page coordinates: each block of text (a heading, a
  // paragraph, a row of tags), plus bridges across the gaps between close
  // neighbours, so a list reads as one clean block. Stacked neighbours bridge bigger gaps than side-by-side ones.
  function clearRects() {
    var parts = [], walls = [];
    var sy = window.scrollY, sx = window.scrollX;

    // Home page: nothing above the caption under the protein
    var cap = hero && hero.querySelector(".hero-structures");
    if (cap && !cap.hidden) {
      walls.push([0, 0, document.documentElement.clientWidth, cap.getBoundingClientRect().top + sy - MARGIN]);
    } else if (heroCanvas) {
      var hr = heroCanvas.getBoundingClientRect();
      walls.push([0, 0, document.documentElement.clientWidth, hr.bottom + sy]);
    }

    // Sticky labels are measured where they sit in the page, not where they're stuck
    var sticky = [];
    main.querySelectorAll("*").forEach(function (el) {
      if (getComputedStyle(el).position === "sticky") { sticky.push(el); el.style.position = "static"; }
    });

    // One tight rectangle per block of text (its lines' extent). Images aren't
    // measured: they cover the sketch, and cracks between a picture and its text
    // are fine.
    var blocks = new Map(), boxes = [];
    function blockOf(el) {
      while (el && el !== document.body) {
        if (!/^inline($|-flex|-grid)/.test(getComputedStyle(el).display) || el.tagName === "LI") return el;
        el = el.parentElement;
      }
      return el;
    }
    [hero, main].forEach(function (scope) {
      if (!scope) return;
      var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) { return /\S/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT; }
      });
      var range = document.createRange(), node;
      while ((node = walker.nextNode())) {
        if (node.parentElement.closest(".sr-only")) continue;
        range.selectNodeContents(node);
        var rects = range.getClientRects(), el = blockOf(node.parentElement), box = blocks.get(el);
        for (var i = 0; i < rects.length; i++) {
          var r = rects[i];
          if (!r.width || !r.height) continue;
          if (!box) { box = [Infinity, Infinity, -Infinity, -Infinity]; blocks.set(el, box); }
          box[0] = Math.min(box[0], r.left + sx); box[1] = Math.min(box[1], r.top + sy);
          box[2] = Math.max(box[2], r.right + sx); box[3] = Math.max(box[3], r.bottom + sy);
        }
      }
    });
    sticky.forEach(function (el) { el.style.position = ""; });
    blocks.forEach(function (box) { boxes.push(box); });
    boxes.forEach(function (q) { parts.push(q); });

    // Bridge the gap between close neighbours, only across the span they share,
    // so a list reads as one block without swallowing the columns beside it
    for (var i = 0; i < boxes.length; i++) {
      for (var j = i + 1; j < boxes.length; j++) {
        var p = boxes[i], q = boxes[j];
        var x0 = Math.max(p[0], q[0]), x1 = Math.min(p[2], q[2]);
        var y0 = Math.max(p[1], q[1]), y1 = Math.min(p[3], q[3]);
        if (x1 > x0 && Math.max(p[1], q[1]) - Math.min(p[3], q[3]) < JOIN_Y) {
          parts.push([x0, Math.min(p[3], q[3]), x1, Math.max(p[1], q[1])]);         // stacked
        } else if (y1 > y0 && Math.max(p[0], q[0]) - Math.min(p[2], q[2]) < JOIN_X) {
          parts.push([Math.min(p[2], q[2]), y0, Math.max(p[0], q[0]), y1]);         // side by side
        }
      }
    }
    return walls.concat(parts.map(function (p) { return [p[0] - MARGIN, p[1] - MARGIN, p[2] + MARGIN, p[3] + MARGIN]; }));
  }

  // Grid cells: 0 = empty, -1 = content, -2 = seed, >0 = id of the crack there
  var W, H, cols, rows, dpr, owner, stamp, strips, cracks, points, rand;
  var nextId, total, budget, maxActive, ink, sands, raf, fast = false;

  function cellAt(x, y) { return ((y / CELL) | 0) * cols + ((x / CELL) | 0); }
  function inside(x, y) { return x >= 0 && y >= 0 && x < W && y < H; }

  function plot(x, y, c, a) {
    var si = (y / STRIP) | 0, s = strips[si];
    if (!s) return;
    var px = (x * dpr) | 0, py = ((y - si * STRIP) * dpr) | 0;
    if (px < 0 || py < 0 || px >= s.w || py >= s.h) return;
    var d = s.data, k = (py * s.w + px) * 4;
    var A = d[k + 3] / 255, out = a + A * (1 - a), keep = A * (1 - a);
    d[k] = (c[0] * a + d[k] * keep) / out;
    d[k + 1] = (c[1] * a + d[k + 1] * keep) / out;
    d[k + 2] = (c[2] * a + d[k + 2] * keep) / out;
    d[k + 3] = out * 255;
    if (!s.dirty) s.dirty = [px, py, px, py];
    else {
      if (px < s.dirty[0]) s.dirty[0] = px;
      if (py < s.dirty[1]) s.dirty[1] = py;
      if (px > s.dirty[2]) s.dirty[2] = px;
      if (py > s.dirty[3]) s.dirty[3] = py;
    }
  }

  function flush() {
    strips.forEach(function (s) {
      if (!s.dirty) return;
      var d = s.dirty;
      s.ctx.putImageData(s.img, 0, 0, d[0], d[1], d[2] - d[0] + 1, d[3] - d[1] + 1);
      s.dirty = null;
    });
  }

  // A new crack leaves a point on an existing one at (about) a right angle
  function spawnFrom(p) {
    var t = p[2] + (rand() < 0.5 ? 90 : -90) + rand() * 4.2 - 2.1;
    var r = t * Math.PI / 180, x = p[0] + 2.5 * Math.cos(r), y = p[1] + 2.5 * Math.sin(r);
    if (!inside(x, y) || owner[cellAt(x, y)] !== 0) return false;
    var curved = rand() < 0.28;
    cracks.push({
      id: nextId++, parent: p[3], x: x, y: y, t: t, steps: 0,
      bend: curved ? (rand() < 0.5 ? -1 : 1) * (0.04 + rand() * 0.2) : 0,
      sand: rand() < 0.85 ? sands[(rand() * sands.length) | 0] : null,
      gain: 0.01 + rand() * 0.1
    });
    total++;
    return true;
  }
  function spawn() {
    if (total >= budget || !points.length) return false;
    for (var tries = 0; tries < 40; tries++) {
      if (spawnFrom(points[(rand() * points.length) | 0])) return true;
    }
    return false;
  }

  function grow(c) {
    c.t += c.bend;
    var r = c.t * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
    c.x += STEP * cos; c.y += STEP * sin; c.steps++;
    var fx = c.x + (rand() - 0.5) * 0.66, fy = c.y + (rand() - 0.5) * 0.66;
    if (!inside(fx, fy) || c.steps > 12000) return false;
    var i = cellAt(fx, fy), o = owner[i];
    if (o === 0) { owner[i] = c.id; stamp[i] = c.steps; }
    else if (o === c.id) { if (c.steps - stamp[i] > 40) return false; }   // curled back into itself
    else if (!(o === c.parent && c.steps < 14)) return false;                // hit something

    plot(c.x, c.y, ink, 0.5);
    if (c.steps % 6 === 0) points.push([c.x, c.y, c.t, c.id]);

    // Grain: look sideways for the nearest crack, then scatter color toward it,
    // densest at this crack. Its depth wanders, which gives the hairy fringe.
    if (c.sand) {
      var nx = -sin, ny = cos, d = 0, sx, sy, so;
      while (d < 150) {
        d += 1.2;
        sx = c.x + nx * d; sy = c.y + ny * d;
        if (!inside(sx, sy)) break;
        so = owner[cellAt(sx, sy)];
        if (so !== 0 && so !== c.id) break;
      }
      c.gain = Math.min(1, Math.max(0, c.gain + (rand() - 0.5) * 0.1));
      var w = c.gain / (GRAINS - 1);
      for (var k = 0; k < GRAINS; k++) {
        var f = Math.sin(Math.sin(k * w)) * d;
        plot(c.x + nx * f, c.y + ny * f, c.sand, 0.09 - k / (GRAINS * 11));
      }
    }
    return true;
  }

  function frame() {
    var t0 = performance.now(), ms = fast || reduceMotion ? 40 : 10;
    while (performance.now() - t0 < ms) {
      if (!cracks.length && !spawn()) { finish(); return; }
      for (var i = cracks.length - 1; i >= 0; i--) {
        for (var n = 0; n < 24; n++) {
          if (!grow(cracks[i])) {
            cracks.splice(i, 1);
            spawn();
            if (cracks.length < maxActive) spawn();
            break;
          }
        }
      }
    }
    flush();
    raf = requestAnimationFrame(frame);
  }
  function finish() {
    flush();
    layer.style.visibility = "";
    fast = true;   // later rebuilds (resize, theme) redraw quickly instead of regrowing
  }

  function pageHeight() { return Math.ceil(main.getBoundingClientRect().bottom + window.scrollY); }

  var lastW = 0, lastH = 0, lastTheme = "";
  function build() {
    cancelAnimationFrame(raf);
    W = document.documentElement.clientWidth;
    H = pageHeight();
    lastW = W; lastH = H; lastTheme = root.getAttribute("data-theme");
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    layer.style.width = W + "px";
    layer.style.height = H + "px";
    if (reduceMotion) layer.style.visibility = "hidden";

    while (layer.firstChild) layer.removeChild(layer.firstChild);
    strips = [];
    for (var y = 0; y < H; y += STRIP) {
      var h = Math.min(STRIP, H - y), cv = document.createElement("canvas");
      cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(h * dpr);
      cv.style.top = y + "px"; cv.style.width = W + "px"; cv.style.height = h + "px";
      var ctx = cv.getContext("2d"), img = ctx.createImageData(cv.width, cv.height);
      strips.push({ ctx: ctx, img: img, data: img.data, w: cv.width, h: cv.height, dirty: null });
      layer.appendChild(cv);
    }

    cols = Math.ceil(W / CELL); rows = Math.ceil(H / CELL);
    owner = new Int32Array(cols * rows);
    stamp = new Int32Array(cols * rows);
    clearRects().forEach(function (b) {
      var c0 = Math.max(0, (b[0] / CELL) | 0), c1 = Math.min(cols - 1, (b[2] / CELL) | 0);
      var r0 = Math.max(0, (b[1] / CELL) | 0), r1 = Math.min(rows - 1, (b[3] / CELL) | 0);
      for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) owner[r * cols + c] = -1;
    });

    ink = parseHex(cssVar("--fg"));
    sands = cssVar("--sand").split("/").map(function (v) { return v.trim().split(/\s+/).map(Number); });

    rand = rng32(seed);
    cracks = []; points = []; nextId = 1; total = 0;
    var area = W * H, bands = Math.ceil(H / BAND);
    budget = Math.round(area / 7000);
    maxActive = Math.max(8, Math.min(60, bands * 3));

    // Seed every band, and start a crack in each one, so the whole page fills
    // evenly instead of growing out from a few random spots
    var perBand = Math.max(2, Math.round(W / 380)), starts = [];
    for (var b = 0; b < bands; b++) {
      for (var s = 0; s < perBand; s++) {
        for (var tries = 0; tries < 30; tries++) {
          var px = (s + rand()) / perBand * W, py = (b + rand()) * BAND, ci;
          if (!inside(px, py) || owner[ci = cellAt(px, py)] !== 0) continue;
          owner[ci] = -2;
          var pt = [px, py, rand() * 360, -2];
          points.push(pt);
          if (s === 0 || s === perBand - 1) starts.push(pt);
          break;
        }
      }
    }
    starts.forEach(function (p) { spawnFrom(p); });
    raf = requestAnimationFrame(frame);
  }

  var timer;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (document.documentElement.clientWidth !== lastW || pageHeight() !== lastH ||
          root.getAttribute("data-theme") !== lastTheme) build();
    }, 250);
  }

  // Start once fonts are in (and, on the home page, once the protein and its
  // caption are laid out), so everything is measured where it will actually sit
  var ready = [document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()];
  if (heroCanvas) {
    ready.push(new Promise(function (r) {
      var cap = hero.querySelector(".hero-structures");
      if (cap && !cap.hidden) r();
      else document.addEventListener("particles:built", r, { once: true });
    }));
  }
  Promise.race([Promise.all(ready), new Promise(function (r) { setTimeout(r, 2500); })]).then(function () {
    build();
    if ("ResizeObserver" in window) new ResizeObserver(schedule).observe(document.body);
    window.addEventListener("resize", schedule);
    // Grain colors are baked into pixels, so a day/night switch redraws
    new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    // The protein rebuilds on resize; keep its clear area in step
    document.addEventListener("particles:built", function () { lastW = -1; schedule(); });
  });
})();
