/* ==========================================================================
   Background patterns, drawn behind the whole page and faded out around blocks
   of text. Each page picks one with `pattern:` in its front matter; any page can
   preview another with ?pattern=watercolor|hachure|crosshatch|scribble|cardioid|phase|rosette|flow2|pes|md|ultrasound|dendro|nn|spectra|flow|contours|lattice|halftone
   (or ?pattern=cracks, which sketch.js draws).
     watercolor layered translucent washes with misregistered pen outlines
     hachure    map-style relief hachures on an invisible terrain
     crosshatch pen-and-ink cross-hatching of a tone field
     scribble   looping pencil-scribble shading
     cardioid   string-art cardioids/nephroids: chords z_k -> z_(m k) on circles
     phase      phase portrait of a rational f(z): |f| rings and arg f rays
     rosette    closed curves sum a_k e^(i n_k t): epicycloids, spirographs
     flow2      potential-flow streamlines past (spinning) cylinders
     pes        the real HCN/HNC potential energy surface (assets/data/hcn_pes.json)
     md         molecular dynamics: a Lennard-Jones fluid, trails, atoms, bonds
     ultrasound B-mode ultrasound fans: scan lines, depth ticks, banded speckle
     dendro     clustering dendrograms growing in from both page edges
     nn         neural networks: layers of nodes, weighted curved edges
     spectra    a waterfall of stacked spectra with drifting peaks
     flow      evenly spaced streamlines through a smooth swirling field
     contours  topographic lines of a rolling height map
     lattice   a wobbly honeycomb of bonds and atoms, broken into patches
     halftone  a dot screen whose dots swell and shrink in waves
   ========================================================================== */
(function () {
  var main = document.querySelector("main");
  var root = document.documentElement;
  var name = new URLSearchParams(location.search).get("pattern") || document.body.dataset.pattern;
  if (!main || !name || name === "cracks") return;

  var hero = document.querySelector(".hero");
  var heroCanvas = hero && hero.querySelector("canvas.particles");
  var STRIP = 1024;    // page is drawn on canvases this tall, px
  var MARGIN = 26;     // clear space kept around blocks of text, px
  var FEATHER = 28;    // how softly the pattern fades out at that edge, px
  var JOIN_X = 140;    // text this close side by side is one block, px
  var JOIN_Y = 180;    // text this close in the same column is one block, px
  var TAU = Math.PI * 2;
  var seed = (Math.random() * 4294967296) >>> 0;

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
  function dark() { return root.getAttribute("data-theme") === "dark"; }

  /* ---------------- patterns ----------------
     Each one gets the page size and its randomness and returns
     draw(ctx, top, bottom), which paints whatever falls in that band. */
  var PATTERNS = {};

  // Streamlines spaced evenly through a swirling field (after Jobard & Lefer)
  PATTERNS.flow = function (W, H, rand, noise) {
    var SEP = 9, STEP = 2, CELL = SEP / 2, cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
    var taken = new Uint8Array(cols * rows), lines = [];
    var stops = dark() ? [[110, 150, 235], [170, 140, 255], [236, 128, 160]]
                       : [[38, 72, 150], [214, 92, 12], [205, 80, 120]];
    var tint = rand() * 1000;
    function angle(x, y) { return fbm(noise, x / 420, y / 420, 3) * Math.PI * 2.2; }
    function free(x, y, d) {
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      var c = (x / CELL) | 0, r = (y / CELL) | 0, k = Math.ceil(d / CELL);
      for (var j = Math.max(0, r - k); j <= Math.min(rows - 1, r + k); j++)
        for (var i = Math.max(0, c - k); i <= Math.min(cols - 1, c + k); i++)
          if (taken[j * cols + i]) return false;
      return true;
    }
    function trace(x, y, dir) {
      var pts = [];
      for (var n = 0; n < 420; n++) {
        var a = angle(x, y);
        x += Math.cos(a) * STEP * dir; y += Math.sin(a) * STEP * dir;
        if (!free(x, y, SEP * 0.45)) break;
        pts.push(x, y);
      }
      return pts;
    }
    for (var sy = SEP / 2; sy < H; sy += SEP * 2) {
      for (var sx = SEP / 2; sx < W; sx += SEP * 2) {
        var x = sx + (rand() - 0.5) * SEP, y = sy + (rand() - 0.5) * SEP;
        if (!free(x, y, SEP)) continue;
        var back = trace(x, y, -1), fwd = trace(x, y, 1), pts = [];
        for (var b = back.length - 2; b >= 0; b -= 2) pts.push(back[b], back[b + 1]);
        pts.push(x, y);
        pts = pts.concat(fwd);
        if (pts.length < 24) continue;
        var y0 = Infinity, y1 = -Infinity;
        for (var k = 0; k < pts.length; k += 2) {
          taken[((pts[k + 1] / CELL) | 0) * cols + ((pts[k] / CELL) | 0)] = 1;
          y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
        }
        var t = 0.5 + 0.5 * noise(x / 900 + tint, y / 900);
        lines.push({ pts: pts, y0: y0, y1: y1, color: rgba(ramp(stops, t), dark() ? 0.5 : 0.55) });
      }
    }
    return function (ctx, top, bottom) {
      ctx.lineWidth = 0.9; ctx.lineCap = "round"; ctx.lineJoin = "round";
      lines.forEach(function (l) {
        if (l.y1 < top || l.y0 > bottom) return;
        ctx.strokeStyle = l.color;
        ctx.beginPath();
        ctx.moveTo(l.pts[0], l.pts[1]);
        for (var i = 2; i < l.pts.length; i += 2) ctx.lineTo(l.pts[i], l.pts[i + 1]);
        ctx.stroke();
      });
    };
  };

  // The HCN <-> HNC potential energy surface (real data: _tools/hcn_pes.py, a
  // relaxed PBE0/def2-TZVP scan in Jacobi coordinates), drawn in real space the
  // way the textbook figure is: CN lies along the middle with C on the left and
  // N on the right, and each contour is where the H atom's energy is constant.
  // HCN is the well off the carbon end, HNC the well off the nitrogen end, the
  // transition state sits above the bond. The surface is symmetric about the CN
  // axis, so only the upper half is drawn. On top: the minimum energy path as a
  // bead string, distance rings, the molecule itself, and hover labels for the
  // stationary points.
  var PES_DATA = null;
  PATTERNS.pes = function (W, H, rand, noise, page) {
    var d = PES_DATA;
    if (!d) return function () {};
    var D = dark(), Rs = d.R, Ts = d.theta, E = d.E, nR = Rs.length, nT = Ts.length;
    var R0 = Rs[0], R1 = Rs[nR - 1], dR = Rs[1] - Rs[0], dT = Ts[1] - Ts[0];
    var MASS_C = 12.0, MASS_N = 14.003074, rCN = 1.16;
    // The surface is mirror-symmetric about the CN axis, so draw the upper half:
    // the axis sits just above the first section, the figure rises into the gap
    // under the opening screen's caption
    var cy = page.floor - 34, cx = W / 2;                   // CN centre of mass
    var s = Math.max(70, Math.min(200, (cy - page.anchor - 8) / 2.45, W / 6));   // px per angstrom
    // energy (kcal/mol, relative to HCN) at a page point, by bilinear interpolation
    function energyAt(px, py) {
      var x = (px - cx) / s, y = (py - cy) / s, R = Math.hypot(x, y);
      if (R < R0 || R > R1) return NaN;
      var th = Math.atan2(Math.abs(y), -x) * 180 / Math.PI;   // 0 deg = off the carbon end
      var i = Math.min(nR - 2, Math.floor((R - R0) / dR)), j = Math.min(nT - 2, Math.floor(th / dT));
      var u = (R - Rs[i]) / dR, v = (th - Ts[j]) / dT;
      return (E[i][j] * (1 - v) + E[i][j + 1] * v) * (1 - u) + (E[i + 1][j] * (1 - v) + E[i + 1][j + 1] * v) * u;
    }
    function toPage(R, th, up) {
      var t = th * Math.PI / 180;
      return [cx - R * Math.cos(t) * s, cy + (up ? -1 : 1) * R * Math.sin(t) * s];
    }

    // contours on a pixel grid around the figure
    var CELL = 5, x0 = Math.max(0, cx - R1 * s), y0 = Math.max(0, cy - R1 * s);
    var cols = Math.ceil((Math.min(W, cx + R1 * s) - x0) / CELL) + 1, rows = Math.ceil((cy + 2 - y0) / CELL) + 1;
    var f = new Float32Array(cols * rows);
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) f[r * cols + c] = energyAt(x0 + c * CELL, y0 + r * CELL);
    var STEP = 5, TOP = 110, segs = [];
    function at(a, b, va, vb, lv) { return a + (b - a) * (lv - va) / (vb - va); }
    for (r = 0; r < rows - 1; r++) for (c = 0; c < cols - 1; c++) {
      var a = f[r * cols + c], b = f[r * cols + c + 1], e = f[(r + 1) * cols + c], g = f[(r + 1) * cols + c + 1];
      if (isNaN(a + b + e + g)) continue;
      var x = x0 + c * CELL, y = y0 + r * CELL;
      for (var m = Math.max(1, Math.ceil(Math.min(a, b, e, g) / STEP)); m * STEP <= Math.min(TOP, Math.max(a, b, e, g)); m++) {
        var lv = m * STEP, p = [];
        if ((a < lv) !== (b < lv)) p.push(at(x, x + CELL, a, b, lv), y);
        if ((b < lv) !== (g < lv)) p.push(x + CELL, at(y, y + CELL, b, g, lv));
        if ((e < lv) !== (g < lv)) p.push(at(x, x + CELL, e, g, lv), y + CELL);
        if ((a < lv) !== (e < lv)) p.push(x, at(y, y + CELL, a, e, lv));
        if (p.length >= 4) segs.push(p[0], p[1], p[2], p[3], lv);
        if (p.length === 8) segs.push(p[4], p[5], p[6], p[7], lv);
      }
    }

    var path = d.path.map(function (q) { return toPage(q[0], q[1], true); });
    var pts0 = d.points.map(function (q) {
      var xy = toPage(q.R, q.theta, true);
      return { x: xy[0], y: xy[1], name: q.name, E: q.E };
    });
    var mC = MASS_C + MASS_N, atomC = [cx - rCN * MASS_N / mC * s, cy], atomN = [cx + rCN * MASS_C / mC * s, cy];

    var hi = D ? [120, 130, 170] : [96, 104, 140], lo = D ? [255, 140, 60] : [214, 92, 12];
    var ink = D ? [220, 215, 235] : [40, 36, 60], teal = D ? [79, 195, 192] : [23, 122, 125];
    var draw = function (ctx, top, bottom) {
      if (cy < top || cy - R1 * s > bottom) return;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, cy - R1 * s - 4, W, R1 * s + 16); ctx.clip();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      // distance rings
      ctx.strokeStyle = rgba(ink, 0.16); ctx.lineWidth = 0.8; ctx.setLineDash([2, 5]);
      [1, 2].forEach(function (R) { ctx.beginPath(); ctx.arc(cx, cy, R * s, Math.PI, TAU); ctx.stroke(); });
      ctx.setLineDash([]);
      // the CN axis (theta = 0 / 180 deg) as a baseline
      ctx.beginPath(); ctx.moveTo(cx - R1 * s, cy); ctx.lineTo(cx + R1 * s, cy); ctx.stroke();
      ctx.fillStyle = rgba(ink, 0.45); ctx.font = "11px " + getComputedStyle(root).getPropertyValue("--sans");
      ctx.textAlign = "center";
      ctx.fillText("1 Å", cx, cy - 1 * s - 4);
      ctx.fillText("2 Å", cx, cy - 2 * s - 4);
      ctx.textAlign = "start";
      // contours: deeper energies darker and more orange; every 25 kcal/mol bolder
      for (var band = 0; band < 5; band++) {
        var t = band / 4;
        ctx.strokeStyle = rgba(mix(lo, hi, t), (D ? 0.62 : 0.58) - t * 0.3);
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (var i = 0; i < segs.length; i += 5) {
          var lv = segs[i + 4];
          if (Math.min(4, Math.floor(lv / (TOP / 5))) !== band || lv % 25 === 0) continue;
          ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(lo, D ? 0.8 : 0.75); ctx.lineWidth = 1.3; ctx.beginPath();
      for (i = 0; i < segs.length; i += 5) {
        if (segs[i + 4] % 25 !== 0) continue;
        ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]);
      }
      ctx.stroke();
      // minimum energy path
      ctx.strokeStyle = ctx.fillStyle = rgba(ink, D ? 0.75 : 0.7); ctx.lineWidth = 1.1; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(path[0][0], path[0][1]);
      for (i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
      ctx.stroke(); ctx.setLineDash([]);
      for (i = 2; i < path.length - 2; i += 3) { ctx.beginPath(); ctx.arc(path[i][0], path[i][1], 2, 0, TAU); ctx.fill(); }
      // the molecule
      ctx.strokeStyle = rgba(ink, 0.55); ctx.lineWidth = 1;
      [-2.2, 0, 2.2].forEach(function (o) { ctx.beginPath(); ctx.moveTo(atomC[0], atomC[1] + o); ctx.lineTo(atomN[0], atomN[1] + o); ctx.stroke(); });
      [[atomC, "C"], [atomN, "N"]].forEach(function (q) {
        ctx.fillStyle = D ? "#0d0c10" : "#f6f4ef"; ctx.beginPath(); ctx.arc(q[0][0], q[0][1], 9, 0, TAU); ctx.fill();
        ctx.strokeStyle = rgba(ink, 0.7); ctx.stroke();
        ctx.fillStyle = rgba(ink, 0.85); ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(q[1], q[0][0], q[0][1] + 0.5);
      });
      ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
      // stationary points
      pts0.forEach(function (q) {
        ctx.strokeStyle = rgba(q.name === "TS" ? ink : lo, 0.9); ctx.lineWidth = 1.4;
        ctx.beginPath();
        if (q.name === "TS") { ctx.moveTo(q.x - 5, q.y - 5); ctx.lineTo(q.x + 5, q.y + 5); ctx.moveTo(q.x + 5, q.y - 5); ctx.lineTo(q.x - 5, q.y + 5); }
        else ctx.arc(q.x, q.y, 5.5, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = rgba(ink, 0.7);
        ctx.fillText(q.name === "TS" ? "TS‡" : q.name, q.x + 9, q.y - 8);
      });
      ctx.restore();
    };
    draw.hotspots = pts0.map(function (q) {
      return { x: q.x, y: q.y, title: q.name === "TS" ? "Transition state" : q.name,
               detail: q.name === "HCN" ? "0 kcal/mol (reference)" : "+" + q.E.toFixed(1) + " kcal/mol above HCN" };
    });
    draw.caption = { text: d.reaction + " · " + d.method + " · " + d.source, x: cx, y: cy + 10 };
    return draw;
  };

  // B-mode ultrasound frames: sector fans of faint scan lines with depth ticks,
  // speckle that bands with depth, and a few bright tissue interfaces
  PATTERNS.ultrasound = function (W, H, rand, noise) {
    var D = dark(), fans = [], speck = [], n = Math.max(3, Math.round(W * H / 520000));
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
    var ink = D ? [190, 210, 225] : [44, 66, 88], glow = D ? [110, 205, 200] : [30, 120, 125];
    return function (ctx, top, bottom) {
      fans.forEach(function (f) {
        if (f.y - 10 > bottom || f.y + f.R + 10 < top) return;
        // scan lines
        ctx.strokeStyle = rgba(ink, D ? 0.2 : 0.17); ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (var a = -f.half; a <= f.half + 1e-6; a += f.half / 24) {
          ctx.moveTo(f.x + Math.cos(f.dir + a) * f.R * 0.06, f.y + Math.sin(f.dir + a) * f.R * 0.06);
          ctx.lineTo(f.x + Math.cos(f.dir + a) * f.R, f.y + Math.sin(f.dir + a) * f.R);
        }
        ctx.stroke();
        // sector outline and depth arcs
        ctx.strokeStyle = rgba(ink, D ? 0.55 : 0.5); ctx.lineWidth = 1;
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
        ctx.fillStyle = rgba(speck[i + 3] ? glow : ink, Math.min(1, speck[i + 2] * (D ? 0.85 : 0.8)));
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
  var mdCache = null;   // the run is reused when only the theme changes
  PATTERNS.md = function (W, H, rand, noise) {
    var D = dark(), sim = mdCache && mdCache.W === W && mdCache.H === H ? mdCache : (mdCache = runMD(W, H, rand));
    var parts = sim.parts, bonds = sim.bonds, STEPS = sim.STEPS;
    var colors = D ? [[255, 140, 60], [110, 200, 196], [236, 180, 96]] : [[214, 92, 12], [30, 120, 125], [204, 130, 30]];
    var cBond = D ? "rgba(220,215,235,0.35)" : "rgba(40,36,60,0.3)";
    return function (ctx, top, bottom) {
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = 1;
      parts.forEach(function (p) {
        if (p.y < top - 300 || p.y > bottom + 300) return;
        var col = colors[p.s], seg = Math.max(1, Math.floor(STEPS / 3));
        // trail in three pieces, fading out toward its start
        for (var part = 0; part < 3; part++) {
          ctx.strokeStyle = rgba(col, (D ? 0.18 : 0.16) + part * 0.2);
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
        ctx.fillStyle = rgba(colors[p.s], D ? 0.85 : 0.8);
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

  // Neural networks stacked down the page: columns of nodes, fully connected to
  // the next column by curved edges coloured by the sign of their weight and
  // drawn bolder the stronger it is; nodes shaded by activation
  PATTERNS.nn = function (W, H, rand, noise) {
    var D = dark(), nets = [], y = 10;
    while (y < H) {
      var h = 240 + rand() * 160, layers = [], nl = Math.max(4, Math.round(W / (130 + rand() * 60)));
      var x0 = -20 + rand() * 30, dx = (W + 40 - x0) / (nl - 1), pinch = rand() < 0.5;
      for (var l = 0; l < nl; l++) {
        var t = l / (nl - 1), size = pinch ? 3 + Math.round(7 * Math.abs(2 * t - 1)) : 3 + Math.round(rand() * 6);
        var nodes = [], span = h * (0.25 + 0.7 * (size - 2) / 8);
        for (var k = 0; k < size; k++) {
          var ny = y + h / 2 + (size === 1 ? 0 : (k / (size - 1) - 0.5) * span);
          nodes.push({ x: x0 + l * dx + (rand() - 0.5) * 14, y: ny, act: 0.5 + 0.5 * noise(l * 0.9 + y / 97, k * 0.8) });
        }
        layers.push(nodes);
      }
      var edges = [];
      for (l = 0; l < nl - 1; l++) {
        layers[l].forEach(function (a, i) {
          layers[l + 1].forEach(function (b, j) {
            var w = noise(i * 0.61 + l * 3.3 + y / 53, j * 0.67 + y / 71) * 1.6;
            if (Math.abs(w) > 0.08) edges.push({ a: a, b: b, w: Math.max(-1, Math.min(1, w)) });
          });
        });
      }
      nets.push({ top: y - 10, bottom: y + h + 10, layers: layers, edges: edges });
      y += h + 30 + rand() * 60;
    }
    var pos = D ? [255, 140, 60] : [214, 92, 12], neg = D ? [236, 180, 96] : [204, 130, 30];
    var ink = D ? [220, 215, 235] : [40, 36, 60];
    var paper = parseHex(getComputedStyle(root).getPropertyValue("--bg").trim());
    return function (ctx, top, bottom) {
      ctx.lineCap = "round";
      nets.forEach(function (net) {
        if (net.bottom < top || net.top > bottom) return;
        net.edges.forEach(function (e) {
          var s = Math.abs(e.w);
          ctx.strokeStyle = rgba(e.w > 0 ? pos : neg, (D ? 0.08 : 0.07) + s * (D ? 0.4 : 0.36));
          ctx.lineWidth = 0.5 + s * 1.3;
          var mx = (e.a.x + e.b.x) / 2;
          ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y);
          ctx.bezierCurveTo(mx, e.a.y, mx, e.b.y, e.b.x, e.b.y);
          ctx.stroke();
        });
        net.layers.forEach(function (nodes) {
          nodes.forEach(function (n) {
            ctx.fillStyle = rgba(mix(paper, pos, Math.max(0, n.act) * 0.85), 1);
            ctx.strokeStyle = rgba(ink, D ? 0.6 : 0.55); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(n.x, n.y, 5, 0, TAU); ctx.fill(); ctx.stroke();
          });
        });
      });
    };
  };

  // Clustering dendrograms growing in from both page edges: leaves stacked down
  // the side, right-angled merges reaching inward by merge height, subtrees
  // below a cut coloured by cluster, a dashed line where the cut falls
  PATTERNS.dendro = function (W, H, rand, noise) {
    var D = dark(), LEAF = 9, trees = [];
    var colors = D ? [[255, 140, 60], [110, 200, 196], [236, 180, 96], [236, 128, 160]]
                   : [[214, 92, 12], [30, 120, 125], [196, 122, 24], [205, 70, 110]];
    var grey = D ? [200, 196, 214] : [70, 66, 86];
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
          ctx.strokeStyle = n.col == null ? rgba(grey, D ? 0.45 : 0.4) : rgba(colors[n.col], D ? 0.75 : 0.7);
          ctx.lineWidth = n.col == null ? 1 : 1.1;
          var x = X(n.rh);
          ctx.beginPath();
          ctx.moveTo(X(n.a.rh), Y(n.a.y)); ctx.lineTo(x, Y(n.a.y));
          ctx.lineTo(x, Y(n.b.y)); ctx.lineTo(X(n.b.rh), Y(n.b.y));
          ctx.stroke();
          draw(n.a); draw(n.b);
        })(t.root);
        // root stub
        ctx.strokeStyle = rgba(grey, D ? 0.45 : 0.4); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(X(1), Y(t.root.y)); ctx.lineTo(X(1) + t.dir * 18, Y(t.root.y)); ctx.stroke();
        // leaf dots
        (function leaves(n) {
          if (n.a) { leaves(n.a); leaves(n.b); return; }
          ctx.fillStyle = rgba(n.col == null ? grey : colors[n.col], 0.8);
          ctx.beginPath(); ctx.arc(t.edge, Y(n.y), 1.6, 0, TAU); ctx.fill();
        })(t.root);
        // the cut
        ctx.strokeStyle = rgba(grey, D ? 0.3 : 0.28); ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(X(t.cut), t.y0); ctx.lineTo(X(t.cut), t.bottom - 6); ctx.stroke();
        ctx.setLineDash([]);
      });
    };
  };

  // A waterfall of spectra: traces stacked down the page whose peaks drift and
  // swell from one trace to the next, each one hiding the traces behind it
  PATTERNS.spectra = function (W, H, rand, noise) {
    var D = dark(), GAP = 24, peaks = [], traces = [], np = Math.max(6, Math.round(W / 110));
    for (var i = 0; i < np; i++) peaks.push({ x: rand() * W, w: 3 + Math.pow(rand(), 2) * 34, k: rand() * 100 });
    for (var t = 0, y0 = GAP; y0 < H + 80; t++, y0 += GAP) {
      var pts = [];
      for (var x = 0; x <= W + 3; x += 3) {
        var v = 0;
        for (var j = 0; j < peaks.length; j++) {
          var p = peaks[j];
          var px = p.x + 60 * noise(t * 0.03, p.k), h = Math.max(0, noise(t * 0.045, p.k + 7) + 0.45) * 70;
          var d = (x - px) / p.w;
          v += h / (1 + d * d);
        }
        v += 1.2 * noise(x / 6, t * 3.1);   // detector noise
        pts.push(x, y0 - v);
      }
      traces.push({ y0: y0, pts: pts, tint: t / (H / GAP) });
    }
    var stops = D ? [[255, 140, 60], [110, 200, 196], [236, 180, 96]] : [[88, 60, 170], [34, 116, 130], [196, 120, 36]];
    var bg = getComputedStyle(root).getPropertyValue("--bg").trim();
    return function (ctx, top, bottom) {
      ctx.lineWidth = 1.1; ctx.lineJoin = "round";
      traces.forEach(function (tr) {
        if (tr.y0 < top - 4 || tr.y0 - 140 > bottom) return;
        ctx.beginPath();
        ctx.moveTo(tr.pts[0], tr.pts[1]);
        for (var i = 2; i < tr.pts.length; i += 2) ctx.lineTo(tr.pts[i], tr.pts[i + 1]);
        // fill under the trace with paper first, so it hides the ones behind
        ctx.lineTo(W + 3, tr.y0 + 2); ctx.lineTo(0, tr.y0 + 2); ctx.closePath();
        ctx.fillStyle = bg; ctx.fill();
        ctx.beginPath();
        ctx.moveTo(tr.pts[0], tr.pts[1]);
        for (i = 2; i < tr.pts.length; i += 2) ctx.lineTo(tr.pts[i], tr.pts[i + 1]);
        ctx.strokeStyle = rgba(ramp(stops, tr.tint), D ? 0.8 : 0.75);
        ctx.stroke();
      });
    };
  };

  /* ---- hand-drawn patterns: watercolor, hachure, crosshatch, scribble ---- */

  function gaussian(rand) {
    return Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(TAU * rand());
  }
  // Batch strokes into a few "pens" (width + alpha), one path per pen
  function inkPens(ctx, pens, top, bottom) {
    pens.forEach(function (pen) {
      ctx.strokeStyle = pen.color; ctx.lineWidth = pen.width;
      ctx.beginPath();
      for (var i = 0; i < pen.s.length; i += 7) {
        var y = pen.s[i + 1];
        if (y < top - 20 || y > bottom + 20) continue;
        ctx.moveTo(pen.s[i], y);
        ctx.quadraticCurveTo(pen.s[i + 2], pen.s[i + 3], pen.s[i + 4], pen.s[i + 5]);
      }
      ctx.stroke();
    });
  }
  // A short hand stroke from (x1,y1) to (x2,y2): ends jittered, middle bowed
  function handStroke(out, x1, y1, x2, y2, rand, bow, jit) {
    var dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    var a = (rand() - 0.5) * jit, b = (rand() - 0.5) * jit, m = (rand() - 0.5) * bow;
    x1 += dx / l * a; y1 += dy / l * a; x2 += dx / l * b; y2 += dy / l * b;
    out.push(x1, y1, (x1 + x2) / 2 + nx * m, (y1 + y2) / 2 + ny * m, x2, y2, 0);
  }

  // Watercolor: each blob is a polygon deformed by recursive midpoint
  // displacement, then ~16 further-deformed copies are laid down at a few
  // percent opacity, so edges bleed and pool like wet pigment. A pen outline,
  // slightly misregistered and left open, goes on top; a few ink spatters.
  PATTERNS.watercolor = function (W, H, rand) {
    var D = dark();
    var pigments = D ? [[120, 150, 220], [230, 140, 90], [220, 190, 110], [140, 190, 150], [220, 130, 150]]
                     : [[52, 78, 130], [180, 82, 40], [200, 150, 60], [92, 124, 84], [190, 90, 104]];
    var ink = D ? [225, 220, 235] : [38, 34, 48];
    function deform(poly, depth, scale) {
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
    var blobs = [];
    scatter(W, H, rand, 330, 0.25).forEach(function (p) {
      var R = 55 + rand() * 110, base = [];
      for (var k = 0; k < 10; k++) {
        var t = TAU * k / 10, rr = R * (0.8 + rand() * 0.4);
        base.push({ x: p[0] + Math.cos(t) * rr, y: p[1] + Math.sin(t) * rr * (0.7 + rand() * 0.5), v: 0.12 + rand() * 0.35 });
      }
      base = deform(base, 3, 0.5);
      var layers = [];
      for (var L = 0; L < 20; L++) layers.push(deform(base.slice(), 3, 0.55).map(function (q) { return [q.x, q.y]; }));
      var outline = null;
      if (rand() < 0.7) {
        var ox = (rand() - 0.5) * 14, oy = (rand() - 0.5) * 14, o = deform(base.slice(), 1, 0.15);
        var start = (rand() * o.length) | 0, len = Math.floor(o.length * (0.7 + rand() * 0.25));
        outline = [];
        for (var j = 0; j < len; j++) { var q = o[(start + j) % o.length]; outline.push(q.x + ox, q.y + oy); }
      }
      var spat = [];
      if (rand() < 0.35) for (var s = 0; s < 4 + rand() * 8; s++) {
        var ang = rand() * TAU, dist = R * (1 + rand() * 0.6);
        spat.push(p[0] + Math.cos(ang) * dist, p[1] + Math.sin(ang) * dist, 0.6 + Math.pow(rand(), 3) * 3);
      }
      blobs.push({ y: p[1], R: R * 1.8, layers: layers, color: pigments[(rand() * pigments.length) | 0],
                   outline: outline, spat: spat, dbl: rand() < 0.3 });
    });
    return function (ctx, top, bottom) {
      blobs.forEach(function (b) {
        if (b.y + b.R < top || b.y - b.R > bottom) return;
        ctx.fillStyle = rgba(b.color, D ? 0.028 : 0.034);
        b.layers.forEach(function (poly) {
          ctx.beginPath(); ctx.moveTo(poly[0][0], poly[0][1]);
          for (var i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
          ctx.closePath(); ctx.fill();
        });
        if (b.outline) {
          ctx.lineCap = ctx.lineJoin = "round";
          for (var pass = 0; pass < (b.dbl ? 2 : 1); pass++) {
            ctx.strokeStyle = rgba(ink, pass ? 0.35 : (D ? 0.7 : 0.65)); ctx.lineWidth = pass ? 0.7 : 1.1;
            ctx.beginPath(); ctx.moveTo(b.outline[0] + pass * 2, b.outline[1] - pass * 1.5);
            for (var i = 2; i < b.outline.length; i += 2) ctx.lineTo(b.outline[i] + pass * 2, b.outline[i + 1] - pass * 1.5);
            ctx.stroke();
          }
        }
        ctx.fillStyle = rgba(ink, D ? 0.5 : 0.45);
        for (var s = 0; s < b.spat.length; s += 3) { ctx.beginPath(); ctx.arc(b.spat[s], b.spat[s + 1], b.spat[s + 2], 0, TAU); ctx.fill(); }
      });
    };
  };

  // Hachures, the way 19th-century maps shaded relief: short strokes laid
  // downhill on an invisible terrain, heavy and close on steep ground, absent
  // on the flats, so mountains appear without a single outline
  PATTERNS.hachure = function (W, H, rand, noise) {
    var D = dark(), G = 6, cols = Math.ceil(W / G) + 2, rows = Math.ceil(H / G) + 2, ox = rand() * 50;
    var h = new Float32Array(cols * rows);
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) h[r * cols + c] = fbm(noise, c * G / 430 + ox, r * G / 430, 4);
    function grad(x, y) {
      var c = Math.min(cols - 2, Math.max(1, Math.round(x / G))), r = Math.min(rows - 2, Math.max(1, Math.round(y / G)));
      return [(h[r * cols + c + 1] - h[r * cols + c - 1]) / (2 * G), (h[(r + 1) * cols + c] - h[(r - 1) * cols + c]) / (2 * G)];
    }
    var cand = [], slopes = [];
    for (var y = 0; y < H; y += 4.2) for (var x = 0; x < W; x += 4.2) {
      var px = x + rand() * 4.2, py = y + rand() * 4.2, g = grad(px, py), s = Math.hypot(g[0], g[1]);
      cand.push(px, py, g[0], g[1], s); slopes.push(s);
    }
    slopes.sort(function (a, b) { return a - b; });
    var s0 = slopes[(slopes.length * 0.4) | 0], s1 = slopes[(slopes.length * 0.97) | 0];
    var sepia = D ? [222, 196, 160] : [86, 56, 36];
    var pens = [0, 1, 2].map(function (k) { return { color: rgba(sepia, (D ? 0.6 : 0.58) + k * 0.13), width: 0.55 + k * 0.45, s: [] }; });
    for (var i = 0; i < cand.length; i += 5) {
      var t = (cand[i + 4] - s0) / (s1 - s0);
      if (t <= 0 || rand() > Math.min(1, t) * 0.6) continue;
      t = Math.min(1, t);
      var dx = -cand[i + 2] / cand[i + 4], dy = -cand[i + 3] / cand[i + 4], L = 7 + 7 * t;
      handStroke(pens[Math.min(2, (t * 3) | 0)].s, cand[i] - dx * L / 2, cand[i + 1] - dy * L / 2,
                 cand[i] + dx * L / 2, cand[i + 1] + dy * L / 2, rand, 1.2, 1.5);
    }
    return function (ctx, top, bottom) { ctx.lineCap = "round"; inkPens(ctx, pens, top, bottom); };
  };

  // Pen-and-ink cross-hatching: a tone field built up in up to four layers of
  // parallel hatching at different angles; each stroke is short, slightly
  // bowed, with ragged starts and stops, like a hand working across the page
  PATTERNS.crosshatch = function (W, H, rand, noise) {
    var D = dark(), G = 8, cols = Math.ceil(W / G) + 2, rows = Math.ceil(H / G) + 2, ox = rand() * 50;
    var tone = new Float32Array(cols * rows);
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var v = 0.5 + 0.75 * fbm(noise, c * G / 520 + ox, r * G / 520, 4);
      tone[r * cols + c] = Math.max(0, Math.min(1, (v - 0.25) / 0.45));
    }
    function T(x, y) { return tone[Math.min(rows - 1, Math.max(0, Math.round(y / G))) * cols + Math.min(cols - 1, Math.max(0, Math.round(x / G)))]; }
    var a0 = rand() * Math.PI, ink = D ? [215, 215, 235] : [28, 32, 58];
    var layers = [[0.18, a0], [0.42, a0 + Math.PI / 2 + 0.1], [0.62, a0 + Math.PI / 4 - 0.05], [0.8, a0 - Math.PI / 5]];
    var pens = [0, 1, 2, 3].map(function (k) { return { color: rgba(ink, (D ? 0.55 : 0.5) + (k % 2) * 0.12), width: 0.7 + (k % 2) * 0.3, s: [] }; });
    var SP = 6.5, STEP = 5, diag = Math.hypot(W, H);
    layers.forEach(function (Lr, li) {
      var thr = Lr[0], ang = Lr[1] + (rand() - 0.5) * 0.08, dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx;
      for (var u = -diag; u < diag; u += SP * (0.85 + rand() * 0.3)) {
        var cx = W / 2 + nx * u, cy = H / 2 + ny * u, run = null, runLen = 0, target = 30 + rand() * 60;
        for (var s = -diag; s <= diag; s += STEP) {
          var x = cx + dx * s, y = cy + dy * s;
          var on = x >= 0 && y >= 0 && x <= W && y <= H && T(x, y) > thr + (rand() - 0.5) * 0.08;
          if (on && !run) { run = [x, y]; runLen = 0; target = 25 + rand() * 65; }
          else if (run && (!on || runLen >= target)) {
            handStroke(pens[(rand() * 4) | 0].s, run[0], run[1], x - dx * STEP, y - dy * STEP, rand, 2.2, 3);
            run = on ? [x + dx * (2 + rand() * 3), y + dy * (2 + rand() * 3)] : null; runLen = 0; target = 25 + rand() * 65;
          }
          if (run) runLen += STEP;
        }
      }
    });
    return function (ctx, top, bottom) { ctx.lineCap = "round"; inkPens(ctx, pens, top, bottom); };
  };

  // Pencil scribble: continuous looping coils, like shading by circling a
  // pencil, drifting along a slow flow; they coil tighter where it's darker
  // and get a second faint pass offset a hair for graphite grain
  PATTERNS.scribble = function (W, H, rand, noise) {
    var D = dark(), paths = [], n = Math.max(8, Math.round(W * H / 60000)), ox = rand() * 50;
    var lead = D ? [205, 205, 220] : [62, 60, 72], orange = D ? [255, 140, 60] : [214, 92, 12];
    for (var k = 0; k < n; k++) {
      var cx = rand() * W, cy = rand() * H, phi = rand() * TAU, pts = [], N = 700 + rand() * 1100;
      var spin = (rand() < 0.5 ? -1 : 1) * (0.3 + rand() * 0.12), r0 = 9 + rand() * 12;
      for (var i = 0; i < N; i++) {
        var dens = 0.5 + 0.5 * fbm(noise, cx / 380 + ox, cy / 380, 3);
        var fa = fbm(noise, cx / 700, cy / 700 + ox, 2) * TAU * 1.5;
        var drift = 0.15 + 0.7 * (1 - dens);
        cx += Math.cos(fa) * drift; cy += Math.sin(fa) * drift;
        phi += spin * (0.85 + 0.3 * rand());
        var rr = r0 * (0.6 + 0.8 * (0.5 + 0.5 * noise(i * 0.02, k * 7.1))) + (rand() - 0.5) * 2;
        pts.push(cx + Math.cos(phi) * rr, cy + Math.sin(phi) * rr * (0.75 + 0.25 * Math.sin(i * 0.01)));
      }
      var ys = pts.filter(function (_, j) { return j % 2; });
      paths.push({ pts: pts, y0: Math.min.apply(null, ys) - 20, y1: Math.max.apply(null, ys) + 20,
                   color: rand() < 0.22 ? orange : lead, a: 0.32 + rand() * 0.22 });
    }
    return function (ctx, top, bottom) {
      ctx.lineCap = ctx.lineJoin = "round";
      paths.forEach(function (p) {
        if (p.y1 < top || p.y0 > bottom) return;
        for (var pass = 0; pass < 2; pass++) {
          ctx.strokeStyle = rgba(p.color, pass ? p.a * 0.35 : p.a); ctx.lineWidth = pass ? 0.5 : 0.65;
          ctx.beginPath(); ctx.moveTo(p.pts[0] + pass * 0.8, p.pts[1] + pass * 0.6);
          for (var i = 2; i < p.pts.length; i += 2) ctx.lineTo(p.pts[i] + pass * 0.8, p.pts[i + 1] + pass * 0.6);
          ctx.stroke();
        }
      });
    };
  };

  /* ---- complex-function patterns: cardioid, phase, rosette, flow ---- */

  // Marching squares over a grid of values, for evenly spaced levels
  // (off + k * step); a huge step gives just the level `off`. `mask`, if given,
  // keeps only cells where it's positive. Pushes x1,y1,x2,y2,tag.
  function march(v, cols, rows, cell, step, off, out, tag, mask) {
    for (var r = 0; r < rows - 1; r++) for (var c = 0; c < cols - 1; c++) {
      var i = r * cols + c, a = v[i], b = v[i + 1], d = v[i + cols], e = v[i + cols + 1];
      if (a !== a || b !== b || d !== d || e !== e) continue;
      if (mask && mask[i] + mask[i + 1] + mask[i + cols] + mask[i + cols + 1] <= 0) continue;
      var lo = Math.min(a, b, d, e), hi = Math.max(a, b, d, e), x = c * cell, y = r * cell;
      for (var m = Math.ceil((lo - off) / step); off + m * step <= hi; m++) {
        var lv = off + m * step, p = [];
        if ((a < lv) !== (b < lv)) p.push(x + cell * (lv - a) / (b - a), y);
        if ((b < lv) !== (e < lv)) p.push(x + cell, y + cell * (lv - b) / (e - b));
        if ((d < lv) !== (e < lv)) p.push(x + cell * (lv - d) / (e - d), y + cell);
        if ((a < lv) !== (d < lv)) p.push(x, y + cell * (lv - a) / (d - a));
        if (p.length >= 4) out.push(p[0], p[1], p[2], p[3], tag);
        if (p.length === 8) out.push(p[4], p[5], p[6], p[7], tag);
      }
    }
  }
  function strokeSegs(ctx, segs, tag, top, bottom) {
    ctx.beginPath();
    for (var i = 0; i < segs.length; i += 5) {
      if (segs[i + 4] !== tag || segs[i + 1] < top - 8 || segs[i + 1] > bottom + 8) continue;
      ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]);
    }
    ctx.stroke();
  }
  // Centres for scattered figures: a jittered grid, so they spread evenly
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

  // Cardioids and their cousins as string art: N points z_k = c + r e^(2 pi i k/N)
  // on a circle, each joined to z_(m k mod N). m = 2 envelopes a cardioid, 3 a
  // nephroid, 4 a three-cusped epicycloid... fractional m twists them.
  PATTERNS.cardioid = function (W, H, rand) {
    var D = dark(), figs = [];
    var MULTS = [2, 2, 2, 3, 3, 4, 5, 2.5, 3.5, 7, 9];
    scatter(W, H, rand, 290, 0.12).forEach(function (p) {
      figs.push({ x: p[0], y: p[1], r: 70 + rand() * 85, n: 150 + ((rand() * 4) | 0) * 30,
                  m: MULTS[(rand() * MULTS.length) | 0], rot: rand() * TAU, hot: rand() < 0.2 });
    });
    var ink = D ? [220, 215, 235] : [40, 36, 60], acc = D ? [255, 140, 60] : [214, 92, 12];
    return function (ctx, top, bottom) {
      ctx.lineWidth = 0.6;
      figs.forEach(function (f) {
        if (f.y + f.r < top || f.y - f.r > bottom) return;
        var col = f.hot ? acc : ink;
        ctx.strokeStyle = rgba(col, f.hot ? (D ? 0.3 : 0.26) : (D ? 0.2 : 0.17));
        ctx.beginPath();
        for (var k = 0; k < f.n; k++) {
          var a = f.rot + TAU * k / f.n, b = f.rot + TAU * ((k * f.m) % f.n) / f.n;
          ctx.moveTo(f.x + f.r * Math.cos(a), f.y + f.r * Math.sin(a));
          ctx.lineTo(f.x + f.r * Math.cos(b), f.y + f.r * Math.sin(b));
        }
        ctx.stroke();
        ctx.strokeStyle = rgba(col, D ? 0.4 : 0.35);
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.stroke();
      });
    };
  };

  // Phase portrait of a rational function f(z) = prod (z - a_j) / prod (z - b_j):
  // rings where |f| is constant (orange) and rays where arg f is constant (teal),
  // a conformal net that meets at right angles, knotting at every zero and pole
  PATTERNS.phase = function (W, H, rand) {
    var D = dark(), CELL = 6, cols = Math.ceil(W / CELL) + 1, rows = Math.ceil(H / CELL) + 1;
    var zs = scatter(W, H, rand, 340, 0.1).map(function (p, i) { return { x: p[0], y: p[1], pole: i % 2 === 1 }; });
    var re = new Float32Array(cols * rows), im = new Float32Array(cols * rows), mod = new Float32Array(cols * rows);
    var SC = 1 / 150;   // 150 px = 1 unit
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var x = c * CELL, y = r * CELL, lr = 0, th = 0;
      for (var k = 0; k < zs.length; k++) {
        var dx = (x - zs[k].x) * SC, dy = (y - zs[k].y) * SC, d2 = dx * dx + dy * dy;
        var w = zs[k].pole ? -1 : 1;
        lr += w * 0.5 * Math.log(d2 + 1e-9);
        th += w * Math.atan2(dy, dx);
      }
      var i = r * cols + c;
      mod[i] = Math.max(-3.2, Math.min(3.2, lr));
      re[i] = Math.cos(th); im[i] = Math.sin(th);
    }
    var segs = [];
    march(mod, cols, rows, CELL, 0.32, 0.16, segs, 0);
    // arg f = phi  <=>  Im(f e^(-i phi)) = 0 with Re(f e^(-i phi)) > 0
    var g = new Float32Array(cols * rows), h = new Float32Array(cols * rows);
    for (var a = 0; a < 12; a++) {
      var phi = a * Math.PI / 6, cs = Math.cos(phi), sn = Math.sin(phi);
      for (i = 0; i < g.length; i++) { g[i] = im[i] * cs - re[i] * sn; h[i] = re[i] * cs + im[i] * sn; }
      march(g, cols, rows, CELL, 1e12, 0, segs, 1, h);
    }
    var acc = D ? [255, 140, 60] : [214, 92, 12], teal = D ? [79, 195, 192] : [23, 122, 125];
    return function (ctx, top, bottom) {
      ctx.lineCap = "round"; ctx.lineWidth = 0.75;
      ctx.strokeStyle = rgba(acc, D ? 0.45 : 0.42); strokeSegs(ctx, segs, 0, top, bottom);
      ctx.strokeStyle = rgba(teal, D ? 0.42 : 0.38); strokeSegs(ctx, segs, 1, top, bottom);
    };
  };

  // Rosettes: z(t) = a1 e^(i n1 t) + a2 e^(i n2 t) + a3 e^(i n3 t) with integer
  // frequencies, so every curve closes: epicycloids, hypocycloids, spirographs
  PATTERNS.rosette = function (W, H, rand) {
    var D = dark(), figs = [];
    var cols = D ? [[255, 140, 60], [79, 195, 192], [170, 176, 220], [236, 128, 160]]
                 : [[214, 92, 12], [23, 122, 125], [70, 84, 150], [200, 70, 110]];
    scatter(W, H, rand, 270, 0.15).forEach(function (p) {
      var R = 60 + rand() * 80, n2 = (rand() < 0.5 ? -1 : 1) * (3 + ((rand() * 7) | 0));
      var n3 = n2 * (2 + ((rand() * 3) | 0)) + (n2 > 0 ? -1 : 1), a2 = 0.25 + rand() * 0.4, a3 = rand() < 0.7 ? 0 : 0.06 + rand() * 0.08;
      var pts = [], N = 900, rot = rand() * TAU, norm = 1 + a2 + a3;
      for (var k = 0; k <= N; k++) {
        var t = TAU * k / N;
        var x = Math.cos(t + rot) + a2 * Math.cos(n2 * t + rot) + a3 * Math.cos(n3 * t);
        var y = Math.sin(t + rot) + a2 * Math.sin(n2 * t + rot) + a3 * Math.sin(n3 * t);
        pts.push(p[0] + R * x / norm, p[1] + R * y / norm);
      }
      figs.push({ y: p[1], R: R, pts: pts, col: cols[(rand() * cols.length) | 0] });
    });
    return function (ctx, top, bottom) {
      ctx.lineWidth = 0.9; ctx.lineJoin = "round";
      figs.forEach(function (f) {
        if (f.y + f.R < top || f.y - f.R > bottom) return;
        ctx.strokeStyle = rgba(f.col, D ? 0.7 : 0.62);
        ctx.beginPath(); ctx.moveTo(f.pts[0], f.pts[1]);
        for (var i = 2; i < f.pts.length; i += 2) ctx.lineTo(f.pts[i], f.pts[i + 1]);
        ctx.stroke();
      });
    };
  };

  // Potential flow: streamlines (Im W = const) of W(z) = U z + sum U R^2/(z - c)
  // + sum (i G / 2 pi) log(z - c), a stream past cylinders, some of them spinning
  PATTERNS.flow2 = function (W, H, rand) {
    var D = dark(), CELL = 5, cols = Math.ceil(W / CELL) + 1, rows = Math.ceil(H / CELL) + 1;
    var ang = (rand() - 0.5) * 0.5, ca = Math.cos(ang), sa = Math.sin(ang);
    var cyl = scatter(W, H, rand, 380, 0.25).map(function (p) {
      return { x: p[0], y: p[1], R: 22 + rand() * 38, G: rand() < 0.45 ? (rand() - 0.5) * 160 : 0 };
    });
    var psi = new Float32Array(cols * rows);
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var x = c * CELL, y = r * CELL, v = -x * sa + y * ca, inside = false;
      for (var k = 0; k < cyl.length; k++) {
        var q = cyl[k], dx = x - q.x, dy = y - q.y, d2 = dx * dx + dy * dy;
        if (d2 < q.R * q.R) { inside = true; break; }
        var ry = -dx * sa + dy * ca;                 // across-stream offset
        v -= q.R * q.R * ry / d2;
        if (q.G) v += q.G / TAU * 0.5 * Math.log(d2 / (q.R * q.R));
      }
      psi[r * cols + c] = inside ? NaN : v;
    }
    var segs = [];
    march(psi, cols, rows, CELL, 14, 0, segs, 0);
    var ink = D ? [170, 176, 220] : [60, 70, 120], acc = D ? [255, 140, 60] : [214, 92, 12];
    return function (ctx, top, bottom) {
      ctx.lineCap = "round"; ctx.lineWidth = 0.75;
      ctx.strokeStyle = rgba(ink, D ? 0.6 : 0.55); strokeSegs(ctx, segs, 0, top, bottom);
      ctx.strokeStyle = rgba(acc, D ? 0.75 : 0.7); ctx.lineWidth = 1;
      cyl.forEach(function (q) {
        if (q.y + q.R < top || q.y - q.R > bottom) return;
        ctx.beginPath(); ctx.arc(q.x, q.y, q.R, 0, TAU); ctx.stroke();
      });
    };
  };

  // Topographic contour lines (marching squares over a rolling height map)
  PATTERNS.contours = function (W, H, rand, noise) {
    var CELL = 7, STEP = 0.05, cols = Math.ceil(W / CELL) + 1, rows = Math.ceil(H / CELL) + 1;
    var f = new Float32Array(cols * rows), ox = rand() * 100;
    for (var r = 0; r < rows; r++)
      for (var c = 0; c < cols; c++)
        f[r * cols + c] = fbm(noise, c * CELL / 560 + ox, r * CELL / 560, 4) + r * CELL / 9000;
    var thin = [], bold = [];   // flat arrays of x1,y1,x2,y2
    function at(a, b, va, vb, lv) { return a + (b - a) * (lv - va) / (vb - va); }
    for (r = 0; r < rows - 1; r++) {
      for (c = 0; c < cols - 1; c++) {
        var a = f[r * cols + c], b = f[r * cols + c + 1], d = f[(r + 1) * cols + c], e = f[(r + 1) * cols + c + 1];
        var lo = Math.min(a, b, d, e), hi = Math.max(a, b, d, e);
        var x = c * CELL, y = r * CELL;
        for (var n = Math.ceil(lo / STEP); n * STEP <= hi; n++) {
          var lv = n * STEP, pts = [];
          if ((a < lv) !== (b < lv)) pts.push(at(x, x + CELL, a, b, lv), y);
          if ((b < lv) !== (e < lv)) pts.push(x + CELL, at(y, y + CELL, b, e, lv));
          if ((d < lv) !== (e < lv)) pts.push(at(x, x + CELL, d, e, lv), y + CELL);
          if ((a < lv) !== (d < lv)) pts.push(x, at(y, y + CELL, a, d, lv));
          var out = ((n % 5) + 5) % 5 === 0 ? bold : thin;
          if (pts.length >= 4) out.push(pts[0], pts[1], pts[2], pts[3]);
          if (pts.length === 8) out.push(pts[4], pts[5], pts[6], pts[7]);
        }
      }
    }
    var cThin = dark() ? "rgba(214,160,120,0.32)" : "rgba(160,92,54,0.38)";
    var cBold = dark() ? "rgba(236,186,146,0.62)" : "rgba(122,58,28,0.7)";
    function stroke(ctx, segs, top, bottom) {
      ctx.beginPath();
      for (var i = 0; i < segs.length; i += 4) {
        if (segs[i + 1] < top - CELL || segs[i + 1] > bottom + CELL) continue;
        ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]);
      }
      ctx.stroke();
    }
    return function (ctx, top, bottom) {
      ctx.lineCap = "round";
      ctx.strokeStyle = cThin; ctx.lineWidth = 0.8; stroke(ctx, thin, top, bottom);
      ctx.strokeStyle = cBold; ctx.lineWidth = 1.3; stroke(ctx, bold, top, bottom);
    };
  };

  // A wobbly honeycomb of bonds and atoms, broken into patches, with the odd
  // double bond and highlighted atom
  PATTERNS.lattice = function (W, H, rand, noise) {
    var A = 22, S3 = Math.sqrt(3), ax = A * S3, ay = 1.5 * A, ox = rand() * 100;
    var atoms = {}, bonds = [];
    function atom(i, j, s) {
      var key = i + "," + j + "," + s;
      if (atoms[key]) return atoms[key];
      var x = i * ax + j * ax / 2, y = j * ay + (s ? A : 0);
      var wob = 5;
      x += wob * noise(x / 120 + ox, y / 120); y += wob * noise(x / 120, y / 120 + ox);
      return (atoms[key] = { x: x, y: y, n: 0, hot: rand() < 0.04 });
    }
    function keep(p, q) {
      var mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      return fbm(noise, mx / 260 + ox, my / 260, 3) > -0.12 && rand() > 0.07;
    }
    function bond(p, q) {
      if (p.x < -A || p.x > W + A || q.x < -A || q.x > W + A || p.y > H + A || q.y > H + A || p.y < -A || q.y < -A) return;
      if (!keep(p, q)) return;
      p.n++; q.n++;
      bonds.push({ p: p, q: q, dbl: rand() < 0.06 });
    }
    for (var j = -1; j * ay < H + A; j++) {
      for (var i = Math.floor(-j / 2) - 1; i * ax + j * ax / 2 < W + ax; i++) {
        var a = atom(i, j, 0);
        bond(a, atom(i, j, 1));
        bond(a, atom(i, j - 1, 1));
        bond(a, atom(i + 1, j - 1, 1));
      }
    }
    var list = Object.keys(atoms).map(function (k) { return atoms[k]; }).filter(function (a) { return a.n > 0; });
    var cBond = dark() ? "rgba(112,192,190,0.42)" : "rgba(38,104,108,0.45)";
    var cAtom = dark() ? "rgba(150,216,210,0.8)" : "rgba(28,82,86,0.75)";
    var cHot = dark() ? "rgba(244,154,96,0.9)" : "rgba(224,112,52,0.85)";
    return function (ctx, top, bottom) {
      ctx.strokeStyle = cBond; ctx.lineWidth = 1; ctx.lineCap = "round";
      ctx.beginPath();
      bonds.forEach(function (b) {
        if (Math.max(b.p.y, b.q.y) < top - A || Math.min(b.p.y, b.q.y) > bottom + A) return;
        ctx.moveTo(b.p.x, b.p.y); ctx.lineTo(b.q.x, b.q.y);
        if (b.dbl) {
          var dx = b.q.x - b.p.x, dy = b.q.y - b.p.y, l = Math.hypot(dx, dy), nx = -dy / l * 3.2, ny = dx / l * 3.2;
          ctx.moveTo(b.p.x + nx + dx * 0.18, b.p.y + ny + dy * 0.18);
          ctx.lineTo(b.q.x + nx - dx * 0.18, b.q.y + ny - dy * 0.18);
        }
      });
      ctx.stroke();
      list.forEach(function (a) {
        if (a.y < top - 8 || a.y > bottom + 8) return;
        ctx.fillStyle = a.hot ? cHot : cAtom;
        ctx.beginPath(); ctx.arc(a.x, a.y, a.hot ? 3.2 : 1.7, 0, TAU); ctx.fill();
      });
    };
  };

  // A staggered dot screen; dot size follows slow diagonal waves bent by noise
  PATTERNS.halftone = function (W, H, rand, noise) {
    var G = 11, ox = rand() * 100, ang = (rand() * 0.6 + 0.4), dots = [];
    var stops = dark() ? [[84, 176, 128], [140, 196, 110], [236, 192, 84]]
                       : [[40, 108, 78], [104, 140, 60], [212, 158, 36]];
    for (var r = 0, y = G / 2; y < H + G; r++, y += G * 0.87) {
      for (var x = (r % 2) * G / 2; x < W + G; x += G) {
        var warp = fbm(noise, x / 380 + ox, y / 380, 3);
        var wave = Math.sin((x * Math.cos(ang) + y * Math.sin(ang)) / 70 + warp * 4);
        var v = 0.5 + 0.32 * wave + 0.28 * fbm(noise, x / 170, y / 170 + ox, 2);
        var rad = Math.pow(Math.max(0, v), 1.7) * 4.4;
        if (rad < 0.45) continue;
        var t = 0.5 + 0.6 * noise(x / 700, y / 700 + ox * 2);
        dots.push(x, y, rad, t);
      }
    }
    var a = dark() ? 0.6 : 0.62;
    return function (ctx, top, bottom) {
      for (var i = 0; i < dots.length; i += 4) {
        var y = dots[i + 1];
        if (y < top - 6 || y > bottom + 6) continue;
        ctx.fillStyle = rgba(ramp(stops, dots[i + 3]), a);
        ctx.beginPath(); ctx.arc(dots[i], y, dots[i + 2], 0, TAU); ctx.fill();
      }
    };
  };

  if (!PATTERNS[name]) name = "flow";

  /* ---------------- where text sits ----------------
     Each block of text (a heading, a paragraph, a row of tags) as a rectangle,
     plus bridges across the gaps between close neighbours, so a list reads as
     one clean block. Stacked neighbours bridge bigger gaps than side-by-side
     ones. Images aren't measured: they cover the pattern anyway. */
  function clearRects() {
    var parts = [], walls = [];
    var sy = window.scrollY, sx = window.scrollX, W0 = document.documentElement.clientWidth;

    // Home page: nothing above the caption under the protein
    var cap = hero && hero.querySelector(".hero-structures");
    if (cap && !cap.hidden) walls.push([0, -FEATHER, W0, cap.getBoundingClientRect().top + sy - MARGIN]);
    else if (heroCanvas) walls.push([0, -FEATHER, W0, heroCanvas.getBoundingClientRect().bottom + sy]);

    // Sticky labels are measured where they sit in the page, not where they're stuck
    var sticky = [];
    main.querySelectorAll("*").forEach(function (el) {
      if (getComputedStyle(el).position === "sticky") { sticky.push(el); el.style.position = "static"; }
    });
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
    blocks.forEach(function (box) { boxes.push(box); parts.push(box); });
    for (var i = 0; i < boxes.length; i++) {
      for (var j = i + 1; j < boxes.length; j++) {
        var p = boxes[i], q = boxes[j];
        var x0 = Math.max(p[0], q[0]), x1 = Math.min(p[2], q[2]);
        var y0 = Math.max(p[1], q[1]), y1 = Math.min(p[3], q[3]);
        if (x1 > x0 && Math.max(p[1], q[1]) - Math.min(p[3], q[3]) < JOIN_Y) {
          parts.push([x0, Math.min(p[3], q[3]), x1, Math.max(p[1], q[1])]);
        } else if (y1 > y0 && Math.max(p[0], q[0]) - Math.min(p[2], q[2]) < JOIN_X) {
          parts.push([Math.min(p[2], q[2]), y0, Math.max(p[0], q[0]), y1]);
        }
      }
    }
    return walls.concat(parts.map(function (p) { return [p[0] - MARGIN, p[1] - MARGIN, p[2] + MARGIN, p[3] + MARGIN]; }));
  }

  /* ---------------- drawing ---------------- */
  function pageHeight() { return Math.ceil(main.getBoundingClientRect().bottom + window.scrollY); }

  var lastW = 0, lastH = 0, lastTheme = "", first = true;
  function build() {
    var W = document.documentElement.clientWidth, H = pageHeight();
    lastW = W; lastH = H; lastTheme = root.getAttribute("data-theme");
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var rand = rng32(seed), noise = makeNoise(rand);
    // where the opening screen's caption ends, for patterns that anchor to it
    var cap = hero && hero.querySelector(".hero-structures"), anchorEl = cap && !cap.hidden ? cap : hero;
    var page = { anchor: anchorEl ? anchorEl.getBoundingClientRect().bottom + window.scrollY : 240,
                 floor: main.getBoundingClientRect().top + window.scrollY };
    var draw = PATTERNS[name](W, H, rand, noise, page);
    var clear = clearRects();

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

      // Fade the pattern out around text: erase each clear area through a blurred
      // shadow (the shape itself is drawn far off-canvas, only its shadow lands)
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = ctx.shadowColor = "#000";
      ctx.shadowBlur = FEATHER * dpr;
      var OFF = 1e5;
      ctx.shadowOffsetX = OFF;
      clear.forEach(function (b) {
        if (b[3] + FEATHER < top || b[1] - FEATHER > top + h) return;
        var e = FEATHER / 2;
        ctx.fillRect((b[0] - e) * dpr - OFF, (b[1] - e - top) * dpr, (b[2] - b[0] + 2 * e) * dpr, (b[3] - b[1] + 2 * e) * dpr);
      });
      layer.appendChild(cv);
    }
    // Labels a pattern wants: hover spots (only where the pattern isn't faded
    // out) and a caption
    function covered(x, y) { return clear.some(function (b) { return x > b[0] && x < b[2] && y > b[1] && y < b[3]; }); }
    hotspots = (draw.hotspots || []).filter(function (h) { return !covered(h.x, h.y); });
    if (draw.caption && !covered(draw.caption.x, draw.caption.y)) {
      var note = document.createElement("p");
      note.className = "sketch-caption";
      note.textContent = draw.caption.text;
      note.style.left = draw.caption.x + "px"; note.style.top = draw.caption.y + "px";
      layer.appendChild(note);
    }
    if (first) { first = false; layer.classList.add("sketch-in"); }
  }

  // Hover labels for a pattern's hotspots (the layer itself ignores the pointer)
  var hotspots = [], tip = null;
  document.addEventListener("pointermove", function (e) {
    if (!hotspots.length) return;
    var x = e.clientX + window.scrollX, y = e.clientY + window.scrollY, hit = null;
    hotspots.forEach(function (h) { if (Math.hypot(h.x - x, h.y - y) < 16) hit = h; });
    if (hit && !tip) {
      tip = document.createElement("div");
      tip.className = "protein-tip";
      tip.setAttribute("aria-hidden", "true");
      tip.innerHTML = '<span class="tip-name"></span><span class="tip-id"></span>';
      document.body.appendChild(tip);
    }
    if (!tip) return;
    if (hit) {
      tip.firstChild.textContent = hit.title;
      tip.lastChild.textContent = hit.detail;
      tip.style.transform = "translate(" + (e.clientX + 14) + "px," + (e.clientY + 14) + "px)";
    }
    tip.classList.toggle("show", !!hit);
  }, { passive: true });

  var timer;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (document.documentElement.clientWidth !== lastW || pageHeight() !== lastH ||
          root.getAttribute("data-theme") !== lastTheme) build();
    }, 250);
  }

  // Start once fonts are in (and, on the home page, once the protein and its
  // caption are laid out), so text is measured where it will actually sit
  var ready = [document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()];
  if (name === "pes") {
    var me = document.querySelector('script[src*="backdrop.js"]');
    ready.push(fetch(new URL("../data/hcn_pes.json", me ? me.src : location.href))
      .then(function (r) { return r.json(); })
      .then(function (d) { PES_DATA = d; })
      .catch(function () {}));
  }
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
    new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    document.addEventListener("particles:built", function () { lastW = -1; schedule(); });
  });
})();
