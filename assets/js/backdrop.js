/* ==========================================================================
   Background, drawn behind the whole page and frosted (blurred and tinted)
   behind blocks of text. Each page picks one with `pattern:` in its front
   matter; ?pattern=<name> previews another. Random on every load.
     pes         a potential energy surface: contours, optimizer runs, reaction paths
     md          Langevin dynamics of a Lennard-Jones fluid: trails, atoms, bonds
     ultrasound  B-mode ultrasound fans: scan lines, depth ticks, banded speckle
     dendro      clustering dendrograms growing in from both page edges
     watercolor  watercolor washes with pen-and-ink

   Watercolor: each wash is a polygon deformed by recursive midpoint displacement, then
   ~20 further-deformed copies are laid down at a few percent opacity, so the
   edges bleed and pool like wet pigment. Most get a pen outline, slightly
   misregistered and left open; some get spatters; a few loose blots land on
   their own. Spatters and blots are the same paint as the nearest wash, just
   more concentrated.
   ========================================================================== */
(function () {
  var main = document.querySelector("main");
  var root = document.documentElement;
  var name = new URLSearchParams(location.search).get("pattern") || document.body.dataset.pattern || "watercolor";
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
  // Seeded 2D gradient noise, roughly -1..1
  function makeNoise(rand) {
    var p = new Uint16Array(512), gx = new Float32Array(256), gy = new Float32Array(256), i;
    for (i = 0; i < 256; i++) { p[i] = i; var a = rand() * TAU; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
    for (i = 255; i > 0; i--) { var j = (rand() * (i + 1)) | 0, t = p[i]; p[i] = p[j]; p[j] = t; }
    for (i = 0; i < 256; i++) p[i + 256] = p[i];
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    return function (x, y) {
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      xi &= 255; yi &= 255;
      var h00 = p[p[xi] + yi], h10 = p[p[xi + 1] + yi], h01 = p[p[xi] + yi + 1], h11 = p[p[xi + 1] + yi + 1];
      var n00 = gx[h00] * xf + gy[h00] * yf, n10 = gx[h10] * (xf - 1) + gy[h10] * yf;
      var n01 = gx[h01] * xf + gy[h01] * (yf - 1), n11 = gx[h11] * (xf - 1) + gy[h11] * (yf - 1);
      var u = fade(xf), v = fade(yf);
      return 1.4 * ((n00 + (n10 - n00) * u) + ((n01 + (n11 - n01) * u) - (n00 + (n10 - n00) * u)) * v);
    };
  }
  function fbm(noise, x, y, oct) {
    var s = 0, amp = 0.5, f = 1, norm = 0;
    for (var o = 0; o < oct; o++) { s += amp * noise(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.03; }
    return s / norm;
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function parseHex(v) {
    if (v.length === 4) v = "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    var n = parseInt(v.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(c, a) { return "rgba(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + "," + a + ")"; }
  function ramp(stops, t) {
    t = Math.max(0, Math.min(1, t)) * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(t));
    return mix(stops[i], stops[i + 1], t - i);
  }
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

  /* ---------------- patterns ----------------
     Each gets the page size and its randomness, and
     returns draw(ctx, top, bottom), which paints whatever falls in that band. */
  var PATTERNS = {};

  // A potential energy surface: wells and barriers drawn as iso-energy contours,
  // optimizer runs sliding (with momentum) into the minima with a dot at every
  // iterate, rings at the minima, and bead-string reaction paths over the saddle
  // between neighbouring minima
  PATTERNS.pes = function (W, H, rand, noise) {
    var wells = [], n = Math.max(10, Math.round(W * H / 110000));
    for (var i = 0; i < n; i++) {
      var deep = rand() < 0.75, s = 90 + rand() * 150, r = 0.5 + rand() * 0.9, th = rand() * Math.PI;
      wells.push({ x: rand() * W, y: rand() * H, a: deep ? -(0.6 + rand() * 0.6) : 0.35 + rand() * 0.4,
                   c: Math.cos(th), s: Math.sin(th), ix: 1 / (s * s), iy: 1 / (s * s * r * r) });
    }
    function V(x, y) {
      var v = 0.08 * noise(x / 300, y / 300);
      for (var k = 0; k < wells.length; k++) {
        var w = wells[k], dx = x - w.x, dy = y - w.y;
        var u = dx * w.c + dy * w.s, t = -dx * w.s + dy * w.c, q = u * u * w.ix + t * t * w.iy;
        if (q < 12) v += w.a * Math.exp(-q);
      }
      return v;
    }
    function grad(x, y) { return [(V(x + 1, y) - V(x - 1, y)) / 2, (V(x, y + 1) - V(x, y - 1)) / 2]; }

    // Iso-energy contours
    var CELL = 8, STEP = 0.075, cols = Math.ceil(W / CELL) + 1, rows = Math.ceil(H / CELL) + 1;
    var f = new Float32Array(cols * rows), lo = Infinity;
    for (var r0 = 0; r0 < rows; r0++) for (var c0 = 0; c0 < cols; c0++) {
      var v0 = V(c0 * CELL, r0 * CELL); f[r0 * cols + c0] = v0; if (v0 < lo) lo = v0;
    }
    var segs = [];   // x1,y1,x2,y2,depth(0..1)
    function at(a, b, va, vb, lv) { return a + (b - a) * (lv - va) / (vb - va); }
    for (var rr = 0; rr < rows - 1; rr++) for (var cc = 0; cc < cols - 1; cc++) {
      var a = f[rr * cols + cc], b = f[rr * cols + cc + 1], d = f[(rr + 1) * cols + cc], e = f[(rr + 1) * cols + cc + 1];
      var x = cc * CELL, y = rr * CELL;
      for (var m = Math.ceil(Math.min(a, b, d, e) / STEP); m * STEP <= Math.max(a, b, d, e); m++) {
        var lv = m * STEP, p = [];
        if (Math.abs(lv) < STEP / 2) continue;   // skip the flat "sea level"
        if ((a < lv) !== (b < lv)) p.push(at(x, x + CELL, a, b, lv), y);
        if ((b < lv) !== (e < lv)) p.push(x + CELL, at(y, y + CELL, b, e, lv));
        if ((d < lv) !== (e < lv)) p.push(at(x, x + CELL, d, e, lv), y + CELL);
        if ((a < lv) !== (d < lv)) p.push(x, at(y, y + CELL, a, d, lv));
        var depth = Math.max(0, Math.min(1, lv / lo));
        if (p.length >= 4) segs.push(p[0], p[1], p[2], p[3], depth);
        if (p.length === 8) segs.push(p[4], p[5], p[6], p[7], depth);
      }
    }

    // Optimizer runs: gradient descent with momentum from random starts
    var runs = [], minima = [], tries = Math.round(W * H / 22000);
    for (var k = 0; k < tries; k++) {
      var px = rand() * W, py = rand() * H, vx = 0, vy = 0, pts = [px, py];
      if (V(px, py) > -0.06) continue;   // start somewhere on a slope, not out on the flats
      for (var it = 0; it < 220; it++) {
        var g = grad(px, py);
        vx = 0.82 * vx - 2600 * g[0]; vy = 0.82 * vy - 2600 * g[1];
        var sp = Math.hypot(vx, vy);
        if (sp > 14) { vx *= 14 / sp; vy *= 14 / sp; }
        px += vx; py += vy;
        if (px < 0 || py < 0 || px > W || py > H) break;
        pts.push(px, py);
        if (sp < 0.15 && it > 10) break;
      }
      if (pts.length < 12) continue;
      runs.push(pts);
      var ex = pts[pts.length - 2], ey = pts[pts.length - 1];
      if (!minima.some(function (q) { return Math.hypot(q[0] - ex, q[1] - ey) < 30; })) minima.push([ex, ey]);
    }

    // Reaction paths: relax a string of beads between neighbouring minima
    var paths = [];
    minima.forEach(function (p, i) {
      var best = null, bd = 420;
      minima.forEach(function (q, j) {
        if (j <= i) return;
        var dd = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (dd < bd && dd > 90) { bd = dd; best = q; }
      });
      if (!best || rand() < 0.35) return;
      var N = 14, bx = [], by = [];
      for (var t = 0; t <= N; t++) { bx.push(p[0] + (best[0] - p[0]) * t / N); by.push(p[1] + (best[1] - p[1]) * t / N); }
      for (var iter = 0; iter < 80; iter++) {
        for (t = 1; t < N; t++) {
          var tx = bx[t + 1] - bx[t - 1], ty = by[t + 1] - by[t - 1], tl = Math.hypot(tx, ty) || 1;
          tx /= tl; ty /= tl;
          var g2 = grad(bx[t], by[t]), along = g2[0] * tx + g2[1] * ty;
          bx[t] -= 900 * (g2[0] - along * tx); by[t] -= 900 * (g2[1] - along * ty);
        }
        // keep the beads evenly spaced along the string
        var L = [0];
        for (t = 1; t <= N; t++) L.push(L[t - 1] + Math.hypot(bx[t] - bx[t - 1], by[t] - by[t - 1]));
        var nx = [bx[0]], ny = [by[0]], s = 1;
        for (t = 1; t < N; t++) {
          var want = L[N] * t / N;
          while (L[s] < want) s++;
          var u2 = (want - L[s - 1]) / ((L[s] - L[s - 1]) || 1);
          nx.push(bx[s - 1] + (bx[s] - bx[s - 1]) * u2); ny.push(by[s - 1] + (by[s] - by[s - 1]) * u2);
        }
        nx.push(bx[N]); ny.push(by[N]); bx = nx; by = ny;
      }
      paths.push({ x: bx, y: by });
    });

    var cHi = [70, 84, 150], cLo = [214, 92, 12];
    var cRun = "rgba(205,70,110,0.65)";
    var cMin = "rgba(214,92,12,0.75)";
    var cPath = "rgba(200,132,30,0.8)";
    return function (ctx, top, bottom) {
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      // contours, in a few depth bands so deeper rings read darker
      for (var band = 0; band < 4; band++) {
        ctx.strokeStyle = rgba(mix(cHi, cLo, band / 3), 0.3 + band * 0.1);
        ctx.lineWidth = 0.7 + band * 0.12;
        ctx.beginPath();
        for (var i = 0; i < segs.length; i += 5) {
          if (Math.min(3, (segs[i + 4] * 4) | 0) !== band) continue;
          if (segs[i + 1] < top - CELL || segs[i + 1] > bottom + CELL) continue;
          ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]);
        }
        ctx.stroke();
      }
      // optimizer runs
      ctx.strokeStyle = cRun; ctx.fillStyle = cRun; ctx.lineWidth = 0.8;
      runs.forEach(function (p) {
        ctx.beginPath(); ctx.moveTo(p[0], p[1]);
        for (var i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
        ctx.stroke();
        for (i = 0; i < p.length; i += 4) { ctx.beginPath(); ctx.arc(p[i], p[i + 1], 1.3, 0, TAU); ctx.fill(); }
      });
      // reaction paths
      ctx.strokeStyle = cPath; ctx.fillStyle = cPath; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
      paths.forEach(function (q) {
        ctx.beginPath(); ctx.moveTo(q.x[0], q.y[0]);
        for (var i = 1; i < q.x.length; i++) ctx.lineTo(q.x[i], q.y[i]);
        ctx.stroke();
      });
      ctx.setLineDash([]);
      paths.forEach(function (q) {
        for (var i = 1; i < q.x.length - 1; i++) { ctx.beginPath(); ctx.arc(q.x[i], q.y[i], 2.1, 0, TAU); ctx.fill(); }
      });
      // minima
      ctx.strokeStyle = cMin; ctx.lineWidth = 1.2;
      minima.forEach(function (q) { ctx.beginPath(); ctx.arc(q[0], q[1], 4.5, 0, TAU); ctx.stroke(); });
    };
  };

  // B-mode ultrasound frames: sector fans of faint scan lines with depth ticks,
  // speckle that bands with depth, and a few bright tissue interfaces
  PATTERNS.ultrasound = function (W, H, rand, noise) {
    var fans = [], speck = [], n = Math.max(3, Math.round(W * H / 520000));
    for (var i = 0; i < n; i++) {
      var R = 340 + rand() * 260, half = (30 + rand() * 12) * Math.PI / 180;
      var dir = Math.PI / 2 + (rand() - 0.5) * 0.9;   // mostly pointing down the page
      var ax = (i % 3 + 0.5) / 3 * W + (rand() - 0.5) * W * 0.25;
      var ay = (i + rand() * 0.6) * H / n - R * 0.35;
      var layers = [];
      for (var l = 0; l < 3; l++) layers.push({ r: R * (0.3 + 0.2 * l + rand() * 0.12), amp: 10 + rand() * 18, ph: rand() * 10 });
      fans.push({ x: ax, y: ay, R: R, dir: dir, half: half, layers: layers });
    }
    fans.forEach(function (f) {
      var count = Math.round(f.R * f.R * f.half / 9);
      for (var k = 0; k < count; k++) {
        var r = f.R * Math.sqrt(rand()), th = f.dir + (rand() * 2 - 1) * f.half;
        var x = f.x + Math.cos(th) * r, y = f.y + Math.sin(th) * r;
        if (x < 0 || y < 0 || x > W || y > H) continue;
        var tissue = 0.5 + 0.5 * Math.sin(r / 26 + 3 * noise(x / 90, y / 90));
        var edge = 0;
        f.layers.forEach(function (L) {
          var lr = L.r + L.amp * noise(th * 3 + L.ph, L.ph);
          edge = Math.max(edge, Math.exp(-Math.pow((r - lr) / 6, 2)));
        });
        var v = (0.25 + 0.55 * tissue * rand() + 0.9 * edge) * Math.exp(-r / (f.R * 1.1)) * (1 - Math.pow(Math.abs(th - f.dir) / f.half, 6));
        if (v < 0.12) continue;
        speck.push(x, y, Math.min(1, v), edge > 0.5 ? 1 : 0);
      }
    });
    var ink = [44, 66, 88], glow = [30, 120, 125];
    return function (ctx, top, bottom) {
      fans.forEach(function (f) {
        if (f.y - 10 > bottom || f.y + f.R + 10 < top) return;
        // scan lines
        ctx.strokeStyle = rgba(ink, 0.17); ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (var a = -f.half; a <= f.half + 1e-6; a += f.half / 24) {
          ctx.moveTo(f.x + Math.cos(f.dir + a) * f.R * 0.06, f.y + Math.sin(f.dir + a) * f.R * 0.06);
          ctx.lineTo(f.x + Math.cos(f.dir + a) * f.R, f.y + Math.sin(f.dir + a) * f.R);
        }
        ctx.stroke();
        // sector outline and depth arcs
        ctx.strokeStyle = rgba(ink, 0.5); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.R, f.dir - f.half, f.dir + f.half); ctx.stroke();
        ctx.setLineDash([2, 5]);
        for (var d = 100; d < f.R; d += 100) { ctx.beginPath(); ctx.arc(f.x, f.y, d, f.dir - f.half, f.dir + f.half); ctx.stroke(); }
        ctx.setLineDash([]);
        // depth ticks down one edge, like the scanner's scale
        ctx.fillStyle = rgba(ink, 0.7);
        var ex = Math.cos(f.dir + f.half), ey = Math.sin(f.dir + f.half);
        for (d = 20; d < f.R; d += 20) {
          ctx.beginPath(); ctx.arc(f.x + ex * (d) + ey * 8, f.y + ey * d - ex * 8, d % 100 === 0 ? 1.8 : 1, 0, TAU); ctx.fill();
        }
      });
      // speckle
      for (var i = 0; i < speck.length; i += 4) {
        var y = speck[i + 1];
        if (y < top - 2 || y > bottom + 2) continue;
        ctx.fillStyle = rgba(speck[i + 3] ? glow : ink, Math.min(1, speck[i + 2] * (0.8)));
        ctx.fillRect(speck[i] - 0.7, y - 0.5, 1.6 + speck[i + 2], 1.1);
      }
    };
  };

  // Molecular dynamics, for real: Langevin dynamics (atoms in an implicit
  // solvent) of a 2D Lennard-Jones fluid with three species of slightly
  // different size, cool enough that atoms cluster into droplets. Velocity
  // Verlet for the forces, then solvent friction and thermal kicks (the "O" step
  // of a VVO splitting). After it settles, the last stretch of each atom's
  // trajectory is drawn as a trail fading toward its start; bonds join atoms
  // sitting in each other's potential well.
  var mdCache = null;   // the run is reused across rebuilds at the same size
  PATTERNS.md = function (W, H, rand, noise) {
    var sim = mdCache && mdCache.W === W && mdCache.H === H ? mdCache : (mdCache = runMD(W, H, rand));
    var parts = sim.parts, bonds = sim.bonds, STEPS = sim.STEPS;
    var colors = [[214, 92, 12], [30, 120, 125], [204, 130, 30]];
    var cBond = "rgba(40,36,60,0.3)";
    return function (ctx, top, bottom) {
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = 1;
      parts.forEach(function (p) {
        if (p.y < top - 300 || p.y > bottom + 300) return;
        var col = colors[p.s], seg = Math.max(1, Math.floor(STEPS / 3));
        // trail in three pieces, fading out toward its start
        for (var part = 0; part < 3; part++) {
          ctx.strokeStyle = rgba(col, (0.16) + part * 0.2);
          ctx.beginPath();
          var a = part * seg * 2, b = part === 2 ? p.pts.length - 2 : Math.min(p.pts.length - 2, (part + 1) * seg * 2);
          ctx.moveTo(p.pts[a], p.pts[a + 1]);
          for (var i = a + 2; i <= b; i += 2) ctx.lineTo(p.pts[i], p.pts[i + 1]);
          ctx.stroke();
        }
      });
      ctx.strokeStyle = cBond; ctx.lineWidth = 1; ctx.beginPath();
      for (var i = 0; i < bonds.length; i += 2) {
        var p = bonds[i], q = bonds[i + 1];
        if (Math.max(p.y, q.y) < top - 10 || Math.min(p.y, q.y) > bottom + 10) continue;
        ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
      }
      ctx.stroke();
      parts.forEach(function (p) {
        if (p.y < top - 6 || p.y > bottom + 6) return;
        ctx.fillStyle = rgba(colors[p.s], 0.8);
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      });
    };
  };
  function runMD(W, H, rand) {
    var S = 10;                       // 1 sigma = 10 px
    var Lx = W / S, Ly = H / S, RC = 2.5, RC2 = RC * RC, DT = 0.01, T0 = 0.4, GAMMA = 0.8;
    var EQUIL = 250, RECORD = 800, EVERY = 8;
    var SIG = [1, 0.85, 1.15];
    var x = [], y = [], sp = [];
    var taken = {};
    function add(px, py, s) {
      if (px < 0.6 || py < 0.6 || px > Lx - 0.6 || py > Ly - 0.6) return;
      var key = Math.round(px / 0.9) + "," + Math.round(py / 0.9);
      if (taken[key]) return;
      taken[key] = 1;
      x.push(px); y.push(py); sp.push(s);
    }
    function species() { var r = rand(); return r < 0.55 ? 0 : r < 0.8 ? 1 : 2; }
    // liquid droplets: little patches of triangular lattice
    var drops = Math.max(3, Math.round(W * H / 200000));
    for (var d = 0; d < drops; d++) {
      var cx = rand() * Lx, cy = rand() * Ly, R = 1.3 + rand() * 1.4;
      for (var j = -4; j <= 4; j++) for (var i = -4; i <= 4; i++) {
        var px = cx + (i + j / 2) * 1.12, py = cy + j * 0.97;
        if (Math.hypot(px - cx, py - cy) <= R) add(px, py, species());
      }
    }
    // dilute gas everywhere else
    var gas = Math.round(W * H / 12000);
    for (var g = 0; g < gas; g++) add(rand() * Lx, rand() * Ly, species());

    var n = x.length, vx = new Float64Array(n), vy = new Float64Array(n);
    var fx = new Float64Array(n), fy = new Float64Array(n), mx = 0, my = 0;
    for (i = 0; i < n; i++) {   // Maxwell-Boltzmann start, no net momentum
      var u = Math.max(1e-9, rand()), v = rand(), m = Math.sqrt(-2 * Math.log(u) * T0);
      vx[i] = m * Math.cos(TAU * v); vy[i] = m * Math.sin(TAU * v); mx += vx[i]; my += vy[i];
    }
    for (i = 0; i < n; i++) { vx[i] -= mx / n; vy[i] -= my / n; }

    // cell list for the cutoff
    var cols = Math.max(1, Math.floor(Lx / RC)), rows = Math.max(1, Math.floor(Ly / RC));
    var head = new Int32Array(cols * rows), next = new Int32Array(n);
    function forces() {
      fx.fill(0); fy.fill(0); head.fill(-1);
      for (var i = 0; i < n; i++) {
        var c = Math.min(cols - 1, Math.max(0, (x[i] / Lx * cols) | 0));
        var r = Math.min(rows - 1, Math.max(0, (y[i] / Ly * rows) | 0));
        var k = r * cols + c; next[i] = head[k]; head[k] = i;
      }
      for (var r0 = 0; r0 < rows; r0++) for (var c0 = 0; c0 < cols; c0++) {
        for (var a = head[r0 * cols + c0]; a !== -1; a = next[a]) {
          for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
            var r1 = r0 + dr, c1 = c0 + dc;
            if (r1 < 0 || c1 < 0 || r1 >= rows || c1 >= cols) continue;
            for (var b = head[r1 * cols + c1]; b !== -1; b = next[b]) {
              if (b <= a) continue;
              var dx = x[a] - x[b], dy = y[a] - y[b], r2 = dx * dx + dy * dy;
              if (r2 >= RC2) continue;
              var s = (SIG[sp[a]] + SIG[sp[b]]) / 2, sr2 = s * s / r2, sr6 = sr2 * sr2 * sr2;
              var f = 24 * (2 * sr6 * sr6 - sr6) / r2;
              if (f > 400) f = 400;               // guard against rare overlaps
              fx[a] += f * dx; fy[a] += f * dy; fx[b] -= f * dx; fy[b] -= f * dy;
            }
          }
        }
      }
    }
    var trails = [];
    for (i = 0; i < n; i++) trails.push([]);
    forces();
    var C1 = Math.exp(-GAMMA * DT), C2 = Math.sqrt((1 - C1 * C1) * T0), spare = null;
    function gauss() {
      if (spare !== null) { var g = spare; spare = null; return g; }
      var u = Math.max(1e-12, rand()), v = rand(), m = Math.sqrt(-2 * Math.log(u));
      spare = m * Math.sin(TAU * v);
      return m * Math.cos(TAU * v);
    }
    for (var step = 0; step < EQUIL + RECORD; step++) {
      for (i = 0; i < n; i++) {
        vx[i] += 0.5 * DT * fx[i]; vy[i] += 0.5 * DT * fy[i];
        x[i] += DT * vx[i]; y[i] += DT * vy[i];
        // reflecting walls at the page edges
        if (x[i] < 0.5) { x[i] = 0.5; vx[i] = Math.abs(vx[i]); } else if (x[i] > Lx - 0.5) { x[i] = Lx - 0.5; vx[i] = -Math.abs(vx[i]); }
        if (y[i] < 0.5) { y[i] = 0.5; vy[i] = Math.abs(vy[i]); } else if (y[i] > Ly - 0.5) { y[i] = Ly - 0.5; vy[i] = -Math.abs(vy[i]); }
      }
      forces();
      for (i = 0; i < n; i++) {
        vx[i] += 0.5 * DT * fx[i]; vy[i] += 0.5 * DT * fy[i];
        // solvent: friction plus a matching thermal kick (keeps temperature at T0)
        vx[i] = C1 * vx[i] + C2 * gauss(); vy[i] = C1 * vy[i] + C2 * gauss();
      }
      if (step >= EQUIL && (step - EQUIL) % EVERY === 0) {
        for (i = 0; i < n; i++) trails[i].push(x[i] * S, y[i] * S);
      }
    }

    var parts = [];
    for (i = 0; i < n; i++) {
      trails[i].push(x[i] * S, y[i] * S);
      parts.push({ pts: trails[i], s: sp[i], x: x[i] * S, y: y[i] * S, r: SIG[sp[i]] * 3.3 });
    }
    // bonds: pairs sitting inside each other's potential well
    var bonds = [];
    forces();   // refresh the cell list for the final positions
    for (var r0 = 0; r0 < rows; r0++) for (var c0 = 0; c0 < cols; c0++) {
      for (var a = head[r0 * cols + c0]; a !== -1; a = next[a]) {
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
          var r1 = r0 + dr, c1 = c0 + dc;
          if (r1 < 0 || c1 < 0 || r1 >= rows || c1 >= cols) continue;
          for (var b = head[r1 * cols + c1]; b !== -1; b = next[b]) {
            if (b <= a) continue;
            var s = (SIG[sp[a]] + SIG[sp[b]]) / 2;
            if (Math.hypot(x[a] - x[b], y[a] - y[b]) < 1.35 * s) bonds.push(parts[a], parts[b]);
          }
        }
      }
    }
    return { W: W, H: H, parts: parts, bonds: bonds, STEPS: trails[0] ? trails[0].length / 2 - 1 : 0 };
  }

  // Clustering dendrograms growing in from both page edges: leaves stacked down
  // the side, right-angled merges reaching inward by merge height, subtrees
  // below a cut coloured by cluster, a dashed line where the cut falls
  PATTERNS.dendro = function (W, H, rand, noise) {
    var LEAF = 9, trees = [];
    var colors = [[214, 92, 12], [30, 120, 125], [196, 122, 24], [205, 70, 110]];
    var grey = [70, 66, 86];
    function grow(lo, hi) {
      var n = hi - lo;
      if (n === 1) return { y: lo, h: 0, n: 1 };
      var s = lo + Math.max(1, Math.min(n - 1, Math.round(n * (0.2 + 0.6 * rand()))));
      var a = grow(lo, s), b = grow(s, hi);
      return { a: a, b: b, y: (a.y + b.y) / 2, n: n, h: Math.max(a.h, b.h) + (0.25 + rand()) * Math.pow(n, 0.7) };
    }
    [1, -1].forEach(function (dir) {
      var y = 8 + rand() * 40;
      while (y < H) {
        var leaves = 18 + Math.round(rand() * 40), reach = W * (0.18 + rand() * 0.22);
        var root = grow(0, leaves), cut = 0.3 + rand() * 0.25, c = (rand() * 4) | 0;
        // colour each cluster: the first subtree at or under the cut
        (function paint(node, col) {
          node.rh = node.h / root.h;
          if (col == null && node.rh <= cut) col = c++ % colors.length;
          node.col = col;
          if (node.a) { paint(node.a, col); paint(node.b, col); }
        })(root, null);
        trees.push({ root: root, y0: y, dir: dir, edge: dir > 0 ? 10 : W - 10, reach: reach, cut: cut,
                     top: y - 6, bottom: y + leaves * LEAF + 6 });
        y += leaves * LEAF + 24 + rand() * 50;
      }
    });
    return function (ctx, top, bottom) {
      ctx.lineCap = "square";
      trees.forEach(function (t) {
        if (t.bottom < top || t.top > bottom) return;
        function X(rh) { return t.edge + t.dir * rh * t.reach; }
        function Y(y) { return t.y0 + y * LEAF + LEAF / 2; }
        (function draw(n) {
          if (!n.a) return;
          ctx.strokeStyle = n.col == null ? rgba(grey, 0.4) : rgba(colors[n.col], 0.7);
          ctx.lineWidth = n.col == null ? 1 : 1.1;
          var x = X(n.rh);
          ctx.beginPath();
          ctx.moveTo(X(n.a.rh), Y(n.a.y)); ctx.lineTo(x, Y(n.a.y));
          ctx.lineTo(x, Y(n.b.y)); ctx.lineTo(X(n.b.rh), Y(n.b.y));
          ctx.stroke();
          draw(n.a); draw(n.b);
        })(t.root);
        // root stub
        ctx.strokeStyle = rgba(grey, 0.4); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(X(1), Y(t.root.y)); ctx.lineTo(X(1) + t.dir * 18, Y(t.root.y)); ctx.stroke();
        // leaf dots
        (function leaves(n) {
          if (n.a) { leaves(n.a); leaves(n.b); return; }
          ctx.fillStyle = rgba(n.col == null ? grey : colors[n.col], 0.8);
          ctx.beginPath(); ctx.arc(t.edge, Y(n.y), 1.6, 0, TAU); ctx.fill();
        })(t.root);
        // the cut
        ctx.strokeStyle = rgba(grey, 0.28); ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(X(t.cut), t.y0); ctx.lineTo(X(t.cut), t.bottom - 6); ctx.stroke();
        ctx.setLineDash([]);
      });
    };
  };


  PATTERNS.watercolor = function (W, H, rand) {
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
  };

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
    if (!PATTERNS[name]) name = "watercolor";
    var rand = rng32(seed), noise = makeNoise(rand);
    var draw = PATTERNS[name](W, H, rand, noise);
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
