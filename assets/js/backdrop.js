/* ==========================================================================
   Background: watercolor washes with pen-and-ink, drawn behind the whole page
   and frosted (blurred and tinted) behind blocks of text. Random on every load.

   Each wash is a polygon deformed by recursive midpoint displacement, then
   ~20 further-deformed copies are laid down at a few percent opacity, so the
   edges bleed and pool like wet pigment. Most get a pen outline, slightly
   misregistered and left open; some get spatters; a few loose blots land on
   their own. Spatters and blots are the same paint as the nearest wash, just
   more concentrated.
   ========================================================================== */
(function () {
  var main = document.querySelector("main");
  if (!main) return;

  var hero = document.querySelector(".hero");
  var heroCanvas = hero && hero.querySelector("canvas.particles");
  var STRIP = 1024;    // page is drawn on canvases this tall, px
  var MARGIN = 26;     // clear space kept around blocks of text, px
  var FEATHER = 28;    // how softly the pattern fades out above the protein caption, px
  var RADIUS = 32;     // corner radius of the frosted panels behind text, px
  var BLUR = 14;       // blur of those panels, px (the same as the sticky labels')
  var JOIN_X = 140;    // text this close side by side is one block, px
  var JOIN_Y = 180;    // text this close in the same column is one block, px
  var TAU = Math.PI * 2;
  var seed = (Math.random() * 4294967296) >>> 0;

  var PIGMENTS = [[52, 78, 130], [180, 82, 40], [200, 150, 60], [92, 124, 84], [190, 90, 104]];
  var INK = [38, 34, 48];

  var layer = document.createElement("div");
  layer.className = "sketch";
  layer.setAttribute("aria-hidden", "true");
  document.body.insertBefore(layer, document.body.firstChild);

  /* ---------------- helpers ---------------- */
  function rng32(a) {
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rand) {
    return Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(TAU * rand());
  }
  function rgba(c, a) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  // The same pigment, more concentrated: darker and a little richer
  function deepen(c) { return c.map(function (v) { return Math.round(v * 0.72); }); }
  // Centres spread evenly over the page: a jittered grid with some cells skipped
  function scatter(W, H, rand, gap, skip) {
    var out = [];
    for (var y = gap * 0.4; y < H + gap * 0.3; y += gap * 0.87) {
      for (var x = (out.length % 2) * gap * 0.5; x < W + gap * 0.5; x += gap) {
        if (rand() < skip) continue;
        out.push([x + (rand() - 0.5) * gap * 0.5, y + (rand() - 0.5) * gap * 0.5]);
      }
    }
    return out;
  }
  // Recursive midpoint displacement; each vertex carries how wild its edge is (v)
  function deform(poly, depth, scale, rand) {
    for (var d = 0; d < depth; d++) {
      var out = [];
      for (var i = 0; i < poly.length; i++) {
        var a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b.x - a.x, b.y - a.y);
        out.push(a);
        out.push({ x: (a.x + b.x) / 2 + gaussian(rand) * l * a.v * scale, y: (a.y + b.y) / 2 + gaussian(rand) * l * a.v * scale,
                   v: (a.v + b.v) / 2 * (0.7 + rand() * 0.4) });
      }
      poly = out;
    }
    return poly;
  }
  function blob(x, y, R, n, wild, rand) {
    var poly = [];
    for (var k = 0; k < n; k++) {
      var t = TAU * k / n, rr = R * (0.8 + rand() * 0.4);
      poly.push({ x: x + Math.cos(t) * rr, y: y + Math.sin(t) * rr * (0.7 + rand() * 0.5), v: wild * (0.4 + rand()) });
    }
    return poly;
  }
  function fillPoly(ctx, poly) {
    ctx.beginPath(); ctx.moveTo(poly[0][0], poly[0][1]);
    for (var i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
    ctx.closePath(); ctx.fill();
  }
  function flat(poly) { return poly.map(function (q) { return [q.x, q.y]; }); }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------------- the pattern ---------------- */
  function watercolor(W, H, rand) {
    var washes = [], blots = [];
    scatter(W, H, rand, 380, 0.3).forEach(function (p) {
      var R = 55 + rand() * 100, base = deform(blob(p[0], p[1], R, 10, 0.25, rand), 3, 0.5, rand);
      var layers = [];
      for (var L = 0; L < 20; L++) layers.push(flat(deform(base.slice(), 3, 0.55, rand)));
      var outline = null;
      if (rand() < 0.7) {
        var ox = (rand() - 0.5) * 14, oy = (rand() - 0.5) * 14, o = deform(base.slice(), 1, 0.15, rand);
        var start = (rand() * o.length) | 0, len = Math.floor(o.length * (0.7 + rand() * 0.25));
        outline = [];
        for (var j = 0; j < len; j++) { var q = o[(start + j) % o.length]; outline.push(q.x + ox, q.y + oy); }
      }
      var spat = [];
      if (rand() < 0.6) for (var s = 0; s < 5 + rand() * 10; s++) {
        var ang = rand() * TAU, dist = R * (0.9 + rand() * 0.7);
        spat.push(p[0] + Math.cos(ang) * dist, p[1] + Math.sin(ang) * dist, 0.6 + Math.pow(rand(), 3) * 3);
      }
      washes.push({ x: p[0], y: p[1], R: R * 1.8, layers: layers, color: PIGMENTS[(rand() * PIGMENTS.length) | 0],
                    outline: outline, spat: spat, dbl: rand() < 0.3 });
    });
    // Loose blots: a small ragged pool of paint with a few droplets thrown off,
    // in the colour of the nearest wash
    scatter(W, H, rand, 300, 0.55).forEach(function (p) {
      var near = null, nd = Infinity;
      washes.forEach(function (w) { var d = Math.hypot(w.x - p[0], w.y - p[1]); if (d < nd) { nd = d; near = w; } });
      var R = 3 + Math.pow(rand(), 2) * 9, drops = [];
      for (var d = 0; d < 2 + rand() * 6; d++) {
        var ang = rand() * TAU, dist = R * (1.6 + rand() * 3);
        drops.push(p[0] + Math.cos(ang) * dist, p[1] + Math.sin(ang) * dist, 0.5 + rand() * R * 0.25);
      }
      blots.push({ y: p[1], R: R * 5, poly: flat(deform(blob(p[0], p[1], R, 8, 0.35, rand), 3, 0.5, rand)),
                   drops: drops, a: 0.45 + rand() * 0.3, color: deepen(near ? near.color : PIGMENTS[0]) });
    });

    return function (ctx, top, bottom) {
      ctx.lineCap = ctx.lineJoin = "round";
      washes.forEach(function (b) {
        if (b.y + b.R < top || b.y - b.R > bottom) return;
        ctx.fillStyle = rgba(b.color, 0.034);
        b.layers.forEach(function (poly) { fillPoly(ctx, poly); });
        if (b.outline) {
          for (var pass = 0; pass < (b.dbl ? 2 : 1); pass++) {
            ctx.strokeStyle = rgba(INK, pass ? 0.35 : 0.65); ctx.lineWidth = pass ? 0.7 : 1.1;
            ctx.beginPath(); ctx.moveTo(b.outline[0] + pass * 2, b.outline[1] - pass * 1.5);
            for (var i = 2; i < b.outline.length; i += 2) ctx.lineTo(b.outline[i] + pass * 2, b.outline[i + 1] - pass * 1.5);
            ctx.stroke();
          }
        }
        ctx.fillStyle = rgba(deepen(b.color), 0.55);
        for (var s = 0; s < b.spat.length; s += 3) { ctx.beginPath(); ctx.arc(b.spat[s], b.spat[s + 1], b.spat[s + 2], 0, TAU); ctx.fill(); }
      });
      blots.forEach(function (b) {
        if (b.y + b.R < top || b.y - b.R > bottom) return;
        ctx.fillStyle = rgba(b.color, b.a);
        fillPoly(ctx, b.poly);
        for (var s = 0; s < b.drops.length; s += 3) { ctx.beginPath(); ctx.arc(b.drops[s], b.drops[s + 1], b.drops[s + 2], 0, TAU); ctx.fill(); }
      });
    };
  }

  /* ---------------- where text sits ----------------
     Each block of text (a heading, a paragraph, a row of tags) is measured,
     blocks close to each other are grouped (stacked ones across bigger gaps
     than side-by-side ones), and each group becomes one rectangle spanning it.
     Images aren't measured: they cover the pattern anyway. */
  function clearRects() {
    var parts = [], walls = [];
    var sy = window.scrollY, sx = window.scrollX, W0 = document.documentElement.clientWidth;

    // Home page: nothing above the caption under the protein
    var cap = hero && hero.querySelector(".hero-structures");
    if (cap && !cap.hidden) walls.push([0, -FEATHER, W0, cap.getBoundingClientRect().top + sy - MARGIN]);
    else if (heroCanvas) walls.push([0, -FEATHER, W0, heroCanvas.getBoundingClientRect().bottom + sy]);

    var blocks = new Map(), boxes = [], keys = [];
    // Text only groups with text in the same unit: a page's intro, a section's
    // body, a year's papers. Sticky labels are left out (they frost themselves).
    var UNIT = ".page-head, .section-body, .year-group, .section, main";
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
        if (node.parentElement.closest(".sr-only, .section-label, .year")) continue;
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
    blocks.forEach(function (box, el) { boxes.push(box); keys.push(el.closest(UNIT)); });
    // Group blocks that sit close together (union-find), then give each group
    // one panel spanning all of it, so a section reads as a single shape
    var up = boxes.map(function (_, i) { return i; });
    function find(i) { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }
    for (var i = 0; i < boxes.length; i++) {
      for (var j = i + 1; j < boxes.length; j++) {
        if (keys[i] !== keys[j]) continue;
        var p = boxes[i], q = boxes[j];
        var overlapX = Math.min(p[2], q[2]) > Math.max(p[0], q[0]), overlapY = Math.min(p[3], q[3]) > Math.max(p[1], q[1]);
        if ((overlapX && Math.max(p[1], q[1]) - Math.min(p[3], q[3]) < JOIN_Y) ||
            (overlapY && Math.max(p[0], q[0]) - Math.min(p[2], q[2]) < JOIN_X)) up[find(i)] = find(j);
      }
    }
    var groups = {};
    boxes.forEach(function (b, i) {
      var g = groups[find(i)] || (groups[find(i)] = [Infinity, Infinity, -Infinity, -Infinity]);
      g[0] = Math.min(g[0], b[0]); g[1] = Math.min(g[1], b[1]); g[2] = Math.max(g[2], b[2]); g[3] = Math.max(g[3], b[3]);
    });
    for (var k in groups) parts.push(groups[k]);
    return { soft: walls, hard: parts.map(function (p) { return [p[0] - MARGIN, p[1] - MARGIN, p[2] + MARGIN, p[3] + MARGIN]; }) };
  }

  /* ---------------- drawing ---------------- */
  function pageHeight() { return Math.ceil(main.getBoundingClientRect().bottom + window.scrollY); }

  var lastW = 0, lastH = 0, first = true;
  function build() {
    var W = document.documentElement.clientWidth, H = pageHeight();
    lastW = W; lastH = H;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var draw = watercolor(W, H, rng32(seed));
    var clear = clearRects();
    var tint = getComputedStyle(document.documentElement).getPropertyValue("--nav-bg").trim() || "rgba(246,244,239,0.66)";

    layer.style.width = W + "px";
    layer.style.height = H + "px";
    while (layer.firstChild) layer.removeChild(layer.firstChild);
    for (var top = 0; top < H; top += STRIP) {
      var h = Math.min(STRIP, H - top), cv = document.createElement("canvas");
      cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(h * dpr);
      cv.style.top = top + "px"; cv.style.width = W + "px"; cv.style.height = h + "px";
      var ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, -top * dpr);
      draw(ctx, top, top + h);

      // Behind text, frost the pattern like the sticky labels: inside rounded
      // panels, redraw the strip blurred and lay the labels' tint over it
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var copy = document.createElement("canvas");
      copy.width = cv.width; copy.height = cv.height;
      copy.getContext("2d").drawImage(cv, 0, 0);
      ctx.save();
      ctx.beginPath();
      clear.hard.forEach(function (b) {
        if (b[3] < top || b[1] > top + h) return;
        roundRect(ctx, b[0] * dpr, (b[1] - top) * dpr, (b[2] - b[0]) * dpr, (b[3] - b[1]) * dpr, RADIUS * dpr);
      });
      ctx.clip();
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (typeof ctx.filter === "string") {
        ctx.filter = "blur(" + BLUR * dpr + "px)";
        ctx.drawImage(copy, 0, 0);
        ctx.filter = "none";
      }
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.restore();

      // Above the protein caption, fade it out softly instead: erase through a
      // blurred shadow (the shape is drawn far off-canvas, only its shadow lands)
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = ctx.shadowColor = "#000";
      ctx.shadowBlur = FEATHER * dpr;
      var OFF = 1e5, e = FEATHER / 2;
      ctx.shadowOffsetX = OFF;
      clear.soft.forEach(function (b) {
        if (b[3] + FEATHER < top || b[1] - FEATHER > top + h) return;
        ctx.fillRect((b[0] - e) * dpr - OFF, (b[1] - e - top) * dpr, (b[2] - b[0] + 2 * e) * dpr, (b[3] - b[1] + 2 * e) * dpr);
      });
      layer.appendChild(cv);
    }
    if (first) { first = false; layer.classList.add("sketch-in"); }
  }

  var timer;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (document.documentElement.clientWidth !== lastW || pageHeight() !== lastH) build();
    }, 250);
  }

  // Start once fonts are in (and, on the home page, once the protein and its
  // caption are laid out), so text is measured where it will actually sit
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
    document.addEventListener("particles:built", function () { lastW = -1; schedule(); });
  });
})();
