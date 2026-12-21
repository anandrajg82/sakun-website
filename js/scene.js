/* Sakun — particle journey
   Canvas 2D particles sampled from the SVG art in #lib, driven by a pinned,
   scrubbed GSAP ScrollTrigger timeline (Lenis smooth scroll).
   The rider stays put; scroll moves the world past her in parallax layers. */
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);

  /* ---------- smooth scroll ---------- */
  let lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(t => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  const theme = new URLSearchParams(location.search).get('theme') === 'day' ? 'day' : 'night';
  document.documentElement.dataset.theme = theme;
  window.sakun = { lenis, reduce, theme };
  if (reduce) document.documentElement.classList.add('reduced');

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const scene = $('.scene'), cv = $('#world'), ctx = cv.getContext('2d');
  const LIB = $('#lib');

  /* ---------- world plan (units = screen widths of road travel) ---------- */
  const MAXX = 5.5, ST = [1.75, 2.85, 3.95, 5.05], HUB = 6.1;
  const NIGHT = theme === 'night';

  /* ---------- palette: every particle is quantised to one of these ---------- */
  const GLOW = ['#FFF7E8', '#FFFFFF', '#FFC94A', '#FF8A6B', '#7FD1B9', '#3FBF9C', '#9FD3F0', '#EDBE8E', '#C9D4DE', '#F28B82', '#B9A6F0'];
  const INK = ['#15395B', '#0E2A45', '#C98B1E', '#D9573B', '#2A9D80', '#1F7A63', '#4C7FA8', '#8C6B4F', '#7F93A6', '#B5463A', '#6B5BA8'];
  const PAL = NIGHT ? GLOW : INK;
  const C = { cream: 0, white: 1, sun: 2, coral: 3, mint: 4, teal: 5, sky: 6, sand: 7, silver: 8, rose: 9, lilac: 10 };
  const NB = PAL.length;
  const SRC_RGB = GLOW.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  function bucketOf(r, g, b) {
    r += (255 - r) * 0.38; g += (255 - g) * 0.38; b += (255 - b) * 0.38;   // lighten toward the glow palette
    let best = 0, bd = 1e9;
    for (let i = 0; i < NB; i++) {
      const q = SRC_RGB[i], d = (q[0] - r) ** 2 + (q[1] - g) ** 2 + (q[2] - b) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  const hash = n => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

  /* ---------- rasterise SVG → sample particle pools ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const DEFS = LIB.innerHTML;
  async function raster(inner, vbw, vbh, rh = 340) {
    const rw = Math.max(8, Math.round(rh * vbw / vbh));
    const src = `<svg xmlns="${NS}" width="${rw}" height="${rh}" viewBox="0 0 ${vbw} ${vbh}" style="color:#F2F2F2">${DEFS}${inner}</svg>`;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
    await img.decode();
    const c = document.createElement('canvas'); c.width = rw; c.height = rh;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, rw, rh);
    return x.getImageData(0, 0, rw, rh);
  }
  function makePool(img, cap = 9000) {
    const { width: w, height: h, data: d } = img;
    const al = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : d[(y * w + x) * 4 + 3];
    const diff = (i, j) => Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]);
    const edges = [], fills = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 128) continue;
      let e = al(x + 2, y) < 128 || al(x - 2, y) < 128 || al(x, y + 2) < 128 || al(x, y - 2) < 128;
      if (!e && x + 2 < w && y + 2 < h) e = diff(i, i + 8) > 70 || diff(i, i + w * 8) > 70;
      (e ? edges : fills).push(y * w + x);
    }
    const pick = (arr, n) => {
      n = Math.min(n, arr.length);
      const out = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) {
        const idx = arr[(Math.random() * arr.length) | 0], i = idx * 4;
        out[k * 3] = (idx % w) / w; out[k * 3 + 1] = ((idx / w) | 0) / h;
        out[k * 3 + 2] = bucketOf(d[i], d[i + 1], d[i + 2]);
      }
      return out;
    };
    const tot = Math.max(1, edges.length + fills.length);
    return { e: pick(edges, cap * 0.5), f: pick(fills, cap * 0.5), cover: tot / (w * h), aspect: w / h, edgeShare: edges.length / tot };
  }
  const symbolPool = async id => {
    const [, , vw, vh] = LIB.querySelector('#' + id).getAttribute('viewBox').split(/\s+/).map(Number);
    return makePool(await raster(`<use href="#${id}" width="${vw}" height="${vh}"/>`, vw, vh));
  };

  /* an instance = a pool scaled to a box, particles sorted by colour bucket */
  function instance(pool, w, h, density, size, nOverride, edgeMin = 0.45) {
    let n = nOverride || Math.round(w * h * pool.cover * density);
    n = Math.max(12, Math.min(n, 9000));
    const ne = Math.min(pool.e.length / 3, Math.round(n * Math.max(edgeMin, pool.edgeShare)));
    const nf = Math.min(pool.f.length / 3, n - ne);
    const tmp = [];
    const take = (arr, cnt) => { for (let k = 0; k < cnt; k++) { const j = ((Math.random() * arr.length / 3) | 0) * 3; tmp.push([arr[j] * w, arr[j + 1] * h, arr[j + 2]]); } };
    take(pool.e, ne); take(pool.f, nf);
    while (nOverride && tmp.length < nOverride && tmp.length) tmp.push(tmp[(Math.random() * tmp.length) | 0]);
    tmp.sort((a, b) => a[2] - b[2]);
    const N = tmp.length, xs = new Float32Array(N), ys = new Float32Array(N), ss = new Float32Array(N), bs = new Uint8Array(N);
    const r = new Int32Array(NB + 1);
    tmp.forEach((p, k) => { xs[k] = p[0]; ys[k] = p[1]; bs[k] = p[2]; ss[k] = size * (0.65 + Math.random() * 0.7); r[p[2] + 1]++; });
    for (let b = 0; b < NB; b++) r[b + 1] += r[b];
    return { w, h, xs, ys, ss, bs, r, n: N };
  }

  /* ---------- state driven by the scroll timeline ---------- */
  const world = { x: 0 }, buddy = { x: 0, y: 0, s: 1 }, pulse = { r: 0.3, a: 0 };
  const sun = { x: 0.8, y: 0.52 }, intro = { p: 0 };
  const morph = ST.map(() => ({ p: 0 })), hubM = { p: 0 }, umbM = { p: 0 }, rainM = { a: 0 }, iconM = { p: 0 };
  window.sakun.debug = { world, morph };

  let W, H, dpr, roadH, mobile, rider = {}, layers = {}, obs = [], crowd = [], umb = null, icons = [], rain = [], POOLS = null;
  const TEXTS = {};

  /* ---------- obstacle states: which parts show before / after Sakun ---------- */
  const STATES = {
    ob1: { A: ['.hl', '.mag'], B: ['.fogA'] },
    ob2: { A: ['.signB', '.badge'], B: ['.signA', '.qs'] },
    ob3: { A: ['.stampGood', '.docs'], B: ['.stampBad'], Bfix: c => c.querySelector('.arm').setAttribute('transform', 'rotate(-76 37 85)') },
    ob4: { A: ['.signD', '.paidby'], B: ['.signC', '.coins'] }
  };
  function stateMarkup(svg, remove, fix) {
    const c = svg.cloneNode(true);
    remove.forEach(sel => c.querySelectorAll(sel).forEach(e => e.remove()));
    c.querySelectorAll('text').forEach(e => e.remove());
    if (fix) fix(c);
    return c.innerHTML;
  }
  function stateTexts(svg, remove) {
    return $$('text', svg).filter(t => !remove.some(sel => t.closest(sel))).map(t => {
      const m = t.getCTM(), cs = getComputedStyle(t);
      const rgb = (cs.fill.match(/\d+/g) || [255, 255, 255]).map(Number);
      const white = rgb[0] > 200 && rgb[1] > 200 && rgb[2] > 200;
      return {
        str: t.textContent, x: +t.getAttribute('x'), y: +t.getAttribute('y'),
        m: [m.a, m.b, m.c, m.d, m.e, m.f],
        font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
        fill: white ? (NIGHT ? '#FFFFFF' : PAL[C.cream]) : PAL[bucketOf(rgb[0], rgb[1], rgb[2])],
        align: t.getAttribute('text-anchor') === 'middle' ? 'center' : 'left'
      };
    });
  }

  async function loadPools() {
    const ids = ['umbrella', 'i_hands', 'i_health', 'i_doc', 'p_malayw', 'p_malaym', 'p_chinesew', 'p_indianw', 'p_sikhm', 'p_child', 'afamosa', 'christchurch', 'klstation', 'maybank', 'cloud', 'palm', 'raintree', 'bush', 'kampung', 'shophouse', 'clocktower', 'jamek', 'samad', 'office', 'twins', 'kltower', 'merdeka', 'lamp', 'grass', 'hibiscus', 'hill', 'shield'];
    const P = {};
    await Promise.all(ids.map(async id => { P[id] = await symbolPool(id); }));
    await Promise.all(Object.keys(STATES).map(async id => {
      const svg = $('#src-' + id), st = STATES[id];
      const [, , vw, vh] = svg.getAttribute('viewBox').split(/\s+/).map(Number);
      P[id + 'A'] = makePool(await raster(stateMarkup(svg, st.A), vw, vh, 360), 11000);
      P[id + 'B'] = makePool(await raster(stateMarkup(svg, st.B, st.Bfix), vw, vh, 360), 11000);
      TEXTS[id] = { A: stateTexts(svg, st.A), B: stateTexts(svg, st.B), vw, vh };
    }));
    return P;
  }

  /* ---------- scenery layout ---------- */
  const rng = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  function build() {
    W = innerWidth; H = innerHeight; mobile = W < 760;
    dpr = Math.min(devicePixelRatio || 1, mobile ? 1.75 : 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    roadH = Math.round(Math.min(170, Math.max(80, H * (mobile ? 0.15 : 0.19))));
    const dens = mobile ? 0.7 : 1;
    const sceneDens = mobile ? 2.2 : 1, sceneSize = mobile ? 0.85 : 1;
    scene.style.setProperty('--road-h', roadH + 'px');

    const L = (speed, alpha) => ({ speed, alpha, items: [] });
    const MID = mobile ? 0.8 : 0.55;
    layers = { clouds: L(0.12, 0.7), far: L(0.25, mobile ? 0.6 : 0.42), mid: L(MID, mobile ? 0.88 : 0.66), road: L(1, 0.75), front: L(1.35, 0.9) };
    const HS = mobile ? Math.min(1, (W * 1.7) / H) : 1;   // phones: size scenery by width so it doesn't crowd
    const add = (layer, pool, x, h0, bottom, density, size, extra = {}) => {
      const p = POOLS[pool], h = h0 * HS, w = h * p.aspect;
      const it = instance(p, w, h, density * sceneDens * (extra.mark ? (mobile ? 1.5 : 1.25) : 1), size * sceneSize, 0, extra.mark ? (mobile ? 0.8 : 0.6) : 0.45);
      Object.assign(it, { x, top: H - bottom - h }, extra);
      layers[layer].items.push(it);
      return it;
    };
    const span = sp => MAXX * sp * W + W * 1.3;
    const zoneOf = (px, sp) => (px / W - 0.5) / sp;
    const at = (sp, w0, frac) => (frac + w0 * sp) * W;
    const ground = roadH + H * 0.012;

    let r = rng(7);
    for (let x = -W * 0.1; x < span(0.12); x += W * (0.2 + r() * 0.25)) {
      const h = H * (0.045 + r() * 0.05);
      add('clouds', 'cloud', x, h, H * (0.6 + r() * 0.3), 0.07, 1.5, { drift: r() * 6.28 });
    }

    r = rng(11);
    for (let x = -W * 0.2; x < span(0.25); x += W * (0.2 + r() * 0.2)) {
      add('far', 'hill', x, H * (0.1 + r() * 0.12), roadH + H * 0.02, 0.012, 1.2);
    }
    for (let x = 0; x < span(0.25); x += W * (0.035 + r() * 0.05)) {
      if (false) add('far', 'office', x, H * (0.14 + r() * 0.24), roadH + H * 0.03, 0.03, 1.2);
    }
    if (mobile) {
      add('far', 'merdeka', at(0.25, 3.75, 0.72), H * 0.6, roadH + H * 0.03, 0.05, 1.3, { mark: true });
      add('far', 'kltower', at(0.25, 4.2, 0.2), H * 0.48, roadH + H * 0.03, 0.06, 1.3, { mark: true });
      add('far', 'twins', at(0.25, 4.95, 0.58), H * 0.6, roadH + H * 0.03, 0.05, 1.3, { mark: true });
    } else {
      add('far', 'maybank', at(0.25, 3.7, 0.62), H * 0.5, roadH + H * 0.03, 0.055, 1.3, { mark: true });
      add('far', 'merdeka', at(0.25, 4.05, 0.5), H * 0.66, roadH + H * 0.03, 0.05, 1.3, { mark: true });
      add('far', 'kltower', at(0.25, 4.4, 0.3), H * 0.5, roadH + H * 0.03, 0.06, 1.3, { mark: true });
      add('far', 'twins', at(0.25, 4.95, 0.66), H * 0.64, roadH + H * 0.03, 0.05, 1.3, { mark: true });
    }

    r = rng(23);
    const marks = [
      ['afamosa', 1.68, 0.17, 'A Famosa · Melaka'], ['christchurch', 1.98, 0.22, 'Christ Church · Melaka'], ['clocktower', 2.3, 0.23, 'Stadthuys · Melaka'],
      ['jamek', 2.68, 0.26, 'Masjid Jamek · KL'], ['samad', 3.02, 0.26, 'Sultan Abdul Samad Building'], ['klstation', 3.4, 0.24, 'KL Railway Station']
    ].filter(([id]) => !mobile || !['christchurch', 'klstation'].includes(id)).map(([id, w0, hf, label]) => {
      if (mobile) w0 = { afamosa: 1.3, clocktower: 2.1, jamek: 2.9, samad: 3.7 }[id];
      const h = H * hf * HS * (mobile ? 1.15 : 1), w = h * POOLS[id].aspect, x = at(MID, w0, 0.5) - w / 2;
      return { id, x, h, w, label };
    });
    for (let x = -W * 0.05; x < span(MID);) {
      const m = marks.find(mk => !mk.done && x > mk.x - W * (mobile ? 0.3 : 0.12) && x < mk.x + mk.w);
      if (m) { add('mid', m.id, m.x, m.h / HS, ground, 0.075, 1.4, { mark: true }); m.done = true; x = m.x + m.w + W * (mobile ? 0.25 : 0.04); continue; }
      const z = zoneOf(x, MID), pick = r();
      let id, h;
      if (z < 1.55) {
        [id, h] = pick < 0.34 ? ['palm', H * (0.26 + r() * 0.08)] : pick < 0.64 ? ['kampung', H * (0.17 + r() * 0.03)] : pick < 0.86 ? ['raintree', H * (0.16 + r() * 0.04)] : ['bush', H * 0.05];
      } else if (z < 3.6) {
        [id, h] = mobile ? (pick < 0.5 ? ['raintree', H * 0.15] : ['bush', H * 0.05]) : pick < 0.75 ? ['shophouse', H * (0.2 + r() * 0.04)] : ['raintree', H * 0.17];
      } else {
        [id, h] = pick < 0.55 ? ['raintree', H * (mobile ? 0.15 : 0.17)] : pick < 0.85 ? ['palm', H * (mobile ? 0.24 : 0.27)] : ['bush', H * 0.05];
      }
      const it = add('mid', id, x, h, ground, id === 'bush' ? 0.1 : 0.06, 1.4);
      x += it.w + W * (0.02 + r() * 0.07);
    }

    for (let x = W * 0.35; x < span(1); x += W * 0.62) add('road', 'lamp', x, H * 0.2, roadH - 6, 0.12, 1.4);

    r = rng(41);
    for (let x = 0; x < span(1.35); x += W * (0.06 + r() * 0.16)) {
      const f = r() < 0.18;
      add('front', f ? 'hibiscus' : 'grass', x, roadH * (f ? 0.36 : 0.22), -4, f ? 0.12 : 0.1, 1.8);
    }

    /* roadblocks: paired particle sets (problem → Sakun fix), same count for morphing */
    const obH = H * (mobile ? 0.15 : 0.27);
    obs = ['ob1', 'ob2', 'ob3', 'ob4'].map((id, i) => {
      const pa = POOLS[id + 'A'], pb = POOLS[id + 'B'];
      const w = obH * pa.aspect;
      const n = Math.round(Math.max(pa.cover, pb.cover) * w * obH * 0.16 * dens);
      const A = instance(pa, w, obH, 0, 1.5, n), B = instance(pb, w, obH, 0, 1.5, n);
      const N = Math.min(A.n, B.n);
      return { id, x: ST[i] * W, top: H - roadH * 0.6 - obH, w, h: obH, A, B, N,
        ang: Float32Array.from({ length: N }, () => Math.random() * 6.283), rad: Float32Array.from({ length: N }, () => Math.random()) };
    });
    /* arrival: Malaysians of every background, standing together */
    const order = mobile ? ['p_malayw', 'p_chinesew', 'p_indianw', 'p_malaym']
                         : ['p_malaym', 'p_chinesew', 'p_child', 'p_indianw', 'p_sikhm', 'p_malayw'];
    const adultH = H * (mobile ? 0.21 : 0.28);
    let cx = (MAXX + (mobile ? 0.41 : 0.58)) * W;
    crowd = order.map((id, i) => {
      const pool = POOLS[id];
      const h = adultH * (id === 'p_child' ? 0.64 : ['p_chinesew', 'p_malayw', 'p_indianw'].includes(id) ? 0.93 : 1), w = h * pool.aspect;
      const I = instance(pool, w, h, 0, mobile ? 1.25 : 1.45, Math.round(w * h * pool.cover * (mobile ? 0.45 : 0.24)), 0.62);
      const sc = Float32Array.from({ length: I.n * 2 }, (_, k) => k % 2 ? -H * (0.15 + Math.random() * 0.7) : (Math.random() - 0.5) * W * 0.8);
      const c = { x: cx, top: H - roadH * 0.4 - h, w, h, I, sc, ph: Math.random() * 6.28, i };
      cx += w * 0.8;
      return c;
    });
    /* the Sakun umbrella opens over everyone; care symbols float around it */
    const gx0 = crowd[0].x, gx1 = crowd[crowd.length - 1].x + crowd[crowd.length - 1].w;
    const gTop = Math.min(...crowd.map(c => c.top));
    const uw = Math.min((gx1 - gx0) * (mobile ? 1.15 : 1.3), (mobile ? W * 0.97 - (gx0 + gx1) / 2 + MAXX * W : 1e9) * 2), up = POOLS.umbrella, uh = uw / up.aspect;
    const UI = instance(up, uw, uh, 0, mobile ? 1.35 : 1.55, Math.round(uw * uh * up.cover * (mobile ? 0.5 : 0.3)), 0.6);
    umb = { x: (gx0 + gx1) / 2 - uw / 2, top: gTop - uh * 0.92, w: uw, h: uh, I: UI,
      sc: Float32Array.from({ length: UI.n * 2 }, (_, k) => k % 2 ? uh * 0.9 + Math.random() * 40 : uw * 0.5 + (Math.random() - 0.5) * 30) };
    const iz = H * (mobile ? 0.065 : 0.085);
    icons = (mobile ? [['i_hands', 0.05, 1.7], ['i_health', 0.5, 2.5], ['i_doc', 0.92, 1.75]] : [['i_hands', -0.05, 1.5], ['i_health', 0.5, 2.25], ['i_doc', 1.0, 1.45]]).map(([id, fx, fy], i) => {
      const pl = POOLS[id], h = iz * (id === 'i_doc' ? 1.05 : 0.9), w = h * pl.aspect;
      const I = instance(pl, w, h, 0, mobile ? 1.2 : 1.4, Math.round(w * h * pl.cover * (mobile ? 0.6 : 0.4)), 0.55);
      return { x: umb.x + uw * fx - w / 2, top: umb.top - iz * fy + iz, w, h, I, i, ph: i * 2.1 };
    });
    rain = Array.from({ length: mobile ? 90 : 220 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 7 + Math.random() * 6, l: 7 + Math.random() * 7 }));

    buildRider();
    buildDust();
  }

  /* ---------- rider: parametric particles on a pedalling skeleton ---------- */
  function buildRider() {
    const rh = mobile ? Math.max(110, Math.min(170, H * 0.2)) : Math.max(140, Math.min(290, H * 0.31));
    const k = rh / 260, rw = 300 * k;
    const left = mobile ? W * 0.02 : (W >= 1000 ? W * 0.4 : W * 0.06);
    rider = { k, rw, rh, left, bottom: H - roadH * 0.16, parts: [], fly: [], J: {} };
    const P = (kind, n0, bucket, o) => { const n = Math.round(n0 * 1.9); rider.parts.push(Object.assign({
      kind, n, b: bucket, al: o.alpha || 1,
      t: Float32Array.from({ length: n }, () => Math.random()),
      o: Float32Array.from({ length: n }, (_, i) => kind !== 'spoke' && i % 3 ? (Math.random() < 0.5 ? -1 : 1) * (0.86 + Math.random() * 0.14) : Math.random() * 2 - 1),
      s: Float32Array.from({ length: n }, (_, i) => (o.size || 1.5) * (kind !== 'spoke' && i % 3 ? 1.05 : 0.8) * (0.8 + Math.random() * 0.4)),
      sx: Float32Array.from({ length: n }, () => (Math.random() - 0.5) * 900),
      sy: Float32Array.from({ length: n }, () => (Math.random() - 0.8) * 700)
    }, o)); };
    const J = rider.J;
    const fixed = (x, y) => () => [x, y];
    const joint = name => () => J[name];
    for (const [cx, w] of [[70, 'wR'], [230, 'wF']]) {
      P('ring', 300, C.cream, { cx, cy: 190, r: 52, jit: 3, rot: w, size: 1.6 });
      P('ring', 90, C.sky, { cx, cy: 190, r: 44, jit: 1, rot: w, alpha: 0.7 });
      P('spoke', 110, C.silver, { cx, cy: 190, r: 44, rot: w, alpha: 0.6, size: 1.2 });
      P('disk', 18, C.white, { cx, cy: 190, r: 6 });
    }
    const seg = (a, b, n, bucket, thick, o = {}) => P('seg', n, bucket, Object.assign({}, o, {
      pa: typeof a === 'function' ? a : fixed(...a), pb: typeof b === 'function' ? b : fixed(...b), thick }));
    [[[70, 190], [145, 190]], [[145, 190], [120, 110]], [[120, 110], [70, 190]], [[120, 110], [205, 112]], [[205, 112], [145, 190]], [[207, 100], [230, 190]]]
      .forEach(([a, b]) => seg(a, b, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.75), C.sun, 3.2, { size: 1.6 }));
    seg([207, 100], [210, 88], 10, C.cream, 2); seg([210, 88], [225, 86], 14, C.cream, 2);
    seg([102, 104], [136, 103], 30, C.cream, 3); seg([120, 110], [119, 103], 6, C.cream, 2);
    [[[212, 88], [258, 88]], [[258, 88], [253, 118]], [[253, 118], [217, 118]], [[217, 118], [212, 88]], [[214, 98], [256, 98]], [[216, 108], [254, 108]], [[228, 88], [229, 118]], [[241, 88], [241, 118]]]
      .forEach(([a, b]) => seg(a, b, 22, C.sand, 1.5));
    P('disk', 40, C.mint, { cx: 235, cy: 78, r: 10 });
    P('ring', 50, C.cream, { cx: 145, cy: 190, r: 14, jit: 1.5, rot: 'crank' });
    seg(joint('C'), joint('pF'), 16, C.silver, 2, { alpha: 0.5 });
    seg(joint('hip'), joint('kF'), 70, C.sky, 6, { alpha: 0.45 }); seg(joint('kF'), joint('pF'), 60, C.sky, 5, { alpha: 0.45 });
    seg(joint('fF0'), joint('fF1'), 22, C.coral, 3, { alpha: 0.5 });
    seg(joint('hip'), joint('kN'), 90, C.sky, 7); seg(joint('kN'), joint('pN'), 75, C.sky, 6);
    seg(joint('C'), joint('pN'), 16, C.cream, 2);
    seg(joint('fN0'), joint('fN1'), 26, C.coral, 3.5);
    P('curve', 260, C.mint, { p: [[124, 100], [136, 70], [163, 50]], thick: 13, up: true, size: 1.6 });
    P('curve', 22, C.cream, { p: [[140, 68], [150, 60], [158, 56]], thick: 1.5, up: true });
    seg([163, 52], [190, 76], 45, C.mint, 5, { up: true }); seg([190, 76], [217, 87], 38, C.sand, 4, { up: true });
    P('disk', 14, C.sand, { cx: 219, cy: 87, r: 5, up: true });
    seg([167, 44], [171, 34], 14, C.sand, 4, { up: true });
    P('disk', 170, C.sand, { cx: 176, cy: 25, r: 16.5, up: true });
    seg([191, 22], [195, 27], 10, C.sand, 1.2, { up: true }); seg([195, 27], [191, 29], 8, C.sand, 1.2, { up: true });
    P('curve', 80, C.teal, { p: [[156, 21], [176, -7], [197, 20]], thick: 3.5, up: true, size: 1.6 });
    P('curve', 40, C.white, { p: [[160, 28], [160, 8], [184, 9]], thick: 3, up: true });
    P('pony', 90, C.white, { thick: 5, up: true, size: 1.5 });
    P('disk', 4, C.white, { cx: 184, cy: 25, r: 1.6, up: true });
    seg([30, 251], [276, 251], 110, C.silver, 2.5, { alpha: 0.35, size: 1.2 });
    rider.buddy = instance(POOLS.shield, rw * 0.24, rw * 0.24 * 1.1, 0.3, 1.5);
    rider.ring = Float32Array.from({ length: 90 }, (_, i) => i / 90 * 6.283);
  }

  const CR = 21, CC = { x: 145, y: 190 }, HIP = { x: 124, y: 100 }, L1 = 58, L2 = 58;
  function legIK(a) {
    const px = CC.x + CR * Math.cos(a), py = CC.y + CR * Math.sin(a);
    const dx = px - HIP.x, dy = py - HIP.y, d = Math.min(Math.hypot(dx, dy), L1 + L2 - 0.5);
    const aa = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - aa * aa));
    const mx = HIP.x + aa * dx / d, my = HIP.y + aa * dy / d;
    return { p: [px, py], k: [mx + h * dy / d, my - h * dx / d] };
  }

  /* ---------- ambient dust ---------- */
  let dust = [];
  function buildDust() {
    const n = mobile ? 70 : 140;
    dust = Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random() * 0.75, s: 0.8 + Math.random() * 1.8, ph: Math.random() * 6.28, sp: 0.02 + Math.random() * 0.06 }));
  }

  /* ---------- drawing ---------- */
  function drawLayer(layer, t) {
    const ox = -world.x * W * layer.speed, vis = [];
    for (const it of layer.items) {
      const X = it.x + ox + (it.drift !== undefined ? Math.sin(t * 0.15 + it.drift) * 18 : 0);
      if (X > W + 20 || X + it.w < -20) continue;
      vis.push([it, X]);
    }
    ctx.globalAlpha = layer.alpha;
    ctx.globalAlpha = layer.alpha;
    for (let b = 0; b < NB; b++) {
      ctx.fillStyle = PAL[b];
      for (const [it, X] of vis) {
        const r1 = it.r[b + 1];
        for (let k = it.r[b]; k < r1; k++) ctx.fillRect(X + it.xs[k], it.top + it.ys[k], it.ss[k], it.ss[k]);
      }
    }
  }
  function dotted(y, sp, step, jit, bucket, size, alpha, on = 0, off = 0) {
    const ox = -world.x * W * sp;
    ctx.globalAlpha = alpha; ctx.fillStyle = PAL[bucket];
    const start = Math.floor(-ox / step) * step;
    for (let wx = start; wx < -ox + W + step; wx += step) {
      if (on) { const m = ((wx % (on + off)) + (on + off)) % (on + off); if (m > on) continue; }
      const h = hash(wx), s = size * (0.6 + h * 0.8);
      ctx.fillRect(wx + ox, y + (hash(wx + 7) - 0.5) * jit, s, s);
    }
  }
  function drawRoad() {
    const top = H - roadH;
    dotted(top - H * 0.02, 0.25, 4, 3, C.mint, 1.4, 0.35);
    dotted(top - 3, 0.55, 3, 3, C.mint, 1.6, 0.6);
    dotted(top + 4, 1, 3, 2, C.cream, 1.8, 0.95, 40, 14);
    dotted(top + 9, 1, 5, 2, C.silver, 1.4, 0.6, 20, 20);
    dotted(top + roadH * 0.55, 1, 3, 2, C.cream, 1.8, 0.9, 60, 70);
    dotted(H - 6, 1, 4, 3, C.silver, 1.3, 0.35);
    const ox = -world.x * W;
    ctx.globalAlpha = 0.22; ctx.fillStyle = PAL[C.silver];
    const step = mobile ? 26 : 16, start = Math.floor(-ox / step) * step;
    for (let wx = start; wx < -ox + W + step; wx += step) {
      for (let row = 0; row < 4; row++) {
        const h = hash(wx * 3.1 + row * 91.7);
        ctx.fillRect(wx + ox + h * step, top + 16 + (row + hash(wx + row)) * (roadH - 26) / 4, 1.2, 1.2);
      }
    }
  }
  function drawSun(t) {
    const x = sun.x * W, y = sun.y * H, R = Math.min(W, H) * 0.07, dim = 1 - rainM.a * 0.8;
    if (dim < 0.05) return;
    const g = ctx.createRadialGradient(x, y, R * 0.2, x, y, R * 3.2);
    g.addColorStop(0, 'rgba(255,201,74,.32)'); g.addColorStop(1, 'rgba(255,201,74,0)');
    ctx.globalAlpha = dim; ctx.fillStyle = g; ctx.fillRect(x - R * 3.2, y - R * 3.2, R * 6.4, R * 6.4);
    ctx.fillStyle = PAL[C.sun];
    for (let i = 0; i < 420; i++) {
      const a = hash(i) * 6.283, rr = R * Math.sqrt(hash(i + 0.5));
      ctx.globalAlpha = (0.55 + 0.45 * Math.sin(t * 2 + i)) * dim;
      ctx.fillRect(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 1.6, 1.6);
    }
  }
  function drawDust(t) {
    ctx.fillStyle = PAL[C.cream];
    for (const d of dust) {
      const x = (((d.x - world.x * d.sp + t * 0.004) % 1) + 1) % 1 * W;
      ctx.globalAlpha = 0.25 + 0.35 * Math.sin(t * 1.5 + d.ph);
      ctx.fillRect(x, d.y * H, d.s, d.s);
    }
  }
  const ease = p => p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
  const sstep = (a, b, v) => { const x = Math.min(1, Math.max(0, (v - a) / (b - a))); return x * x * (3 - 2 * x); };
  function drawTexts(list, X, top, h, vh, alpha) {
    if (alpha < 0.02) return;
    const s = h / vh;
    for (const T of list) {
      ctx.save();
      ctx.translate(X, top); ctx.scale(s, s); ctx.transform(...T.m);
      ctx.globalAlpha = alpha; ctx.font = T.font; ctx.fillStyle = T.fill; ctx.textAlign = T.align;
      if (NIGHT) { ctx.shadowColor = 'rgba(8,24,40,.6)'; ctx.shadowBlur = 6; }
      ctx.fillText(T.str, T.x, T.y);
      ctx.restore();
    }
  }
  function drawObstacles() {
    const ox = -world.x * W;
    obs.forEach((o, i) => {
      const X = o.x + ox;
      if (X > W + 40 || X + o.w < -40) return;
      const p = morph[i].p, e = ease(p), burst = Math.sin(p * Math.PI) * o.h * 0.55;
      const A = o.A, B = o.B, src = p >= 0.5 ? B : A;
      ctx.globalAlpha = 0.95;
      let cur = -1;
      for (let k = 0; k < o.N; k++) {
        const b = src.bs[k];
        if (b !== cur) { ctx.fillStyle = PAL[b]; cur = b; }
        const rr = burst * o.rad[k];
        const x = A.xs[k] + (B.xs[k] - A.xs[k]) * e + Math.cos(o.ang[k]) * rr;
        const y = A.ys[k] + (B.ys[k] - A.ys[k]) * e + Math.sin(o.ang[k]) * rr;
        ctx.fillRect(X + x, o.top + y, A.ss[k], A.ss[k]);
      }
      const T = TEXTS[o.id];
      drawTexts(T.A, X, o.top, o.h, T.vh, 1 - sstep(0.15, 0.45, p));
      drawTexts(T.B, X, o.top, o.h, T.vh, sstep(0.55, 0.85, p));
    });
  }
  function drawCrowd(t) {
    const P = hubM.p;
    if (P <= 0.001) return;
    for (const c of crowd) {
      const X = c.x - world.x * W;
      if (X > W + 40 || X + c.w < -40) continue;
      const p = Math.min(1, Math.max(0, P * 1.5 - c.i * 0.1));
      if (p <= 0) continue;
      const e = ease(p), bob = Math.sin(t * 1.8 + c.ph) * 1.3 * e, I = c.I;
      ctx.globalAlpha = Math.min(1, p * 2.5);
      let cur = -1;
      for (let k = 0; k < I.n; k++) {
        const b = I.bs[k];
        if (b !== cur) { ctx.fillStyle = PAL[b]; cur = b; }
        const x = c.sc[k * 2] + (I.xs[k] - c.sc[k * 2]) * e, y = c.sc[k * 2 + 1] + (I.ys[k] - c.sc[k * 2 + 1]) * e;
        ctx.fillRect(X + x, c.top + y + bob, I.ss[k], I.ss[k]);
      }
    }
  }

  function drawFinale(t) {
    const ox = -world.x * W;
    // rain: falls everywhere except under the Sakun umbrella
    if (rainM.a > 0.01) {
      const ux = umb.x + ox, rimY = umb.top + umb.h * 0.87, topY = umb.top + umb.h * 0.1, open = umbM.p > 0.7;
      const groundY = H - roadH * 0.3;
      ctx.fillStyle = PAL[C.sky];
      for (const d of rain) {
        d.y += d.v; d.x -= d.v * 0.12;
        let hit = false;
        if (open && d.x > ux + umb.w * 0.03 && d.x < ux + umb.w * 0.97) {
          const u = (d.x - ux) / umb.w * 2 - 1, cy = rimY - (rimY - topY) * Math.sqrt(Math.max(0, 1 - u * u));
          if (d.y + d.l > cy) hit = true;
        }
        if (hit || d.y > groundY) {
          ctx.globalAlpha = rainM.a * 0.8;
          ctx.fillRect(d.x - 2, d.y + d.l - 1, 1.5, 1.5); ctx.fillRect(d.x + 2, d.y + d.l - 2, 1.5, 1.5);
          d.y = -20 - Math.random() * H * 0.3; d.x = Math.random() * W * 1.1;
          continue;
        }
        ctx.globalAlpha = rainM.a * 0.5;
        ctx.fillRect(d.x, d.y, 1.2, d.l);
      }
    }
    const morphDraw = (o, p, fx0, fy0) => {
      if (p <= 0.001) return;
      const X = o.x + ox, I = o.I, e = ease(p);
      if (X > W + 40 || X + o.w < -40) return;
      ctx.globalAlpha = Math.min(1, p * 2.5);
      let cur = -1;
      for (let k = 0; k < I.n; k++) {
        const b = I.bs[k];
        if (b !== cur) { ctx.fillStyle = PAL[b]; cur = b; }
        const fx = fx0(k), fy = fy0(k);
        ctx.fillRect(X + fx + (I.xs[k] - fx) * e, o.top + fy + (I.ys[k] - fy) * e + (o.bob || 0), I.ss[k], I.ss[k]);
      }
    };
    // umbrella blooms open from its shaft
    morphDraw(umb, umbM.p, k => umb.sc[k * 2], k => umb.sc[k * 2 + 1]);
    for (const ic of icons) {
      ic.bob = Math.sin(t * 1.4 + ic.ph) * 5;
      const p = Math.min(1, Math.max(0, iconM.p * 1.4 - ic.i * 0.2));
      morphDraw(ic, p, k => ic.w / 2 + Math.cos(k) * ic.w, () => ic.h * 2.2);
    }
  }

  let last = 0, vel = 0;
  function drawRider(t) {
    const R = rider, k = R.k, J = R.J;
    const travel = world.x * W;
    const ang = travel / (52 * k), ped = ang * 0.62;
    vel += ((travel - last) - vel) * 0.15; last = travel;
    const wind = Math.max(-10, Math.min(24, vel * 0.9));
    const bob = Math.sin(ped * 2) * 1.1 + Math.sin(t * 2) * 0.6;
    const n = legIK(ped), f = legIK(ped + Math.PI);
    Object.assign(J, { hip: [HIP.x, HIP.y], C: [CC.x, CC.y], kN: n.k, pN: n.p, kF: f.k, pF: f.p,
      fN0: [n.p[0] - 9, n.p[1]], fN1: [n.p[0] + 13, n.p[1]], fF0: [f.p[0] - 9, f.p[1]], fF1: [f.p[0] + 13, f.p[1]] });
    const rot = { wR: ang, wF: ang, crank: ped };
    const sway = Math.sin(t * 2.6) * 4 + wind;
    const ie = 1 - ease(intro.p);
    const X0 = R.left, Y0 = R.bottom - 260 * k;
    const pony = [[163, 18], [148, 8 - sway * 0.6], [131 - sway * 0.25, 32 - sway * 0.9]];
    for (const part of R.parts) {
      ctx.globalAlpha = part.al * Math.min(1, 0.2 + intro.p * 1.2);
      ctx.fillStyle = PAL[part.b];
      const up = part.up ? bob : 0;
      let a0, b0, dx, dy, Ln;
      if (part.kind === 'seg') { a0 = part.pa(); b0 = part.pb(); dx = b0[0] - a0[0]; dy = b0[1] - a0[1]; Ln = Math.hypot(dx, dy) || 1; }
      const cp = part.kind === 'pony' ? pony : part.p;
      for (let i = 0; i < part.n; i++) {
        let x, y; const tt = part.t[i], oo = part.o[i];
        switch (part.kind) {
          case 'ring': { const a = tt * 6.283 + (part.rot ? rot[part.rot] : 0), r = part.r + oo * part.jit; x = part.cx + Math.cos(a) * r; y = part.cy + Math.sin(a) * r; break; }
          case 'spoke': { const a = Math.floor((oo + 1) * 3) * 1.0472 + rot[part.rot], r = (tt * 2 - 1) * part.r; x = part.cx + Math.cos(a) * r; y = part.cy + Math.sin(a) * r; break; }
          case 'disk': { const a = tt * 6.283, r = part.r * (part.edge && i % 2 ? 1 - Math.abs(oo) * 0.12 : Math.sqrt(Math.abs(oo))); x = part.cx + Math.cos(a) * r; y = part.cy + Math.sin(a) * r; break; }
          case 'seg': x = a0[0] + dx * tt - dy / Ln * oo * part.thick; y = a0[1] + dy * tt + dx / Ln * oo * part.thick; break;
          default: {
            const u = 1 - tt;
            x = u * u * cp[0][0] + 2 * u * tt * cp[1][0] + tt * tt * cp[2][0];
            y = u * u * cp[0][1] + 2 * u * tt * cp[1][1] + tt * tt * cp[2][1];
            const th = part.thick * (part.kind === 'pony' ? 1 - tt * 0.6 : 1); x += oo * th * 0.6; y += oo * th;
          }
        }
        ctx.fillRect(X0 + x * k + part.sx[i] * ie, Y0 + (y + up) * k + part.sy[i] * ie, part.s[i], part.s[i]);
      }
    }
    // hair particles breaking away in the wind
    if (vel > 0.4 && intro.p > 0.95 && R.fly.length < 70 && Math.random() < Math.min(1, vel * 0.25)) {
      R.fly.push({ x: X0 + pony[2][0] * k, y: Y0 + (pony[2][1] + bob) * k, vx: -(1 + Math.random() * 2) - vel * 0.25, vy: (Math.random() - 0.6) * 0.8, life: 1 });
    }
    ctx.fillStyle = PAL[C.white];
    R.fly = R.fly.filter(p => (p.life -= 0.02) > 0);
    for (const p of R.fly) { p.x += p.vx; p.y += p.vy; ctx.globalAlpha = p.life * 0.8; ctx.fillRect(p.x, p.y, 1.5, 1.5); }

    // the Sakun buddy shield
    const Bd = R.buddy, s = buddy.s;
    const bx = X0 + R.rw * 0.9 + buddy.x * W, by = Y0 - R.rh * 0.16 + Math.sin(t * 2.8) * R.rh * 0.03 + buddy.y * H;
    ctx.globalAlpha = Math.min(1, intro.p * 1.5);
    for (let b = 0; b < NB; b++) {
      const r1 = Bd.r[b + 1]; if (Bd.r[b] === r1) continue;
      ctx.fillStyle = PAL[b];
      for (let q = Bd.r[b]; q < r1; q++) ctx.fillRect(bx + Bd.xs[q] * s, by + Bd.ys[q] * s, Bd.ss[q], Bd.ss[q]);
    }
    if (pulse.a > 0.01) {
      const cx = bx + Bd.w * s / 2, cy = by + Bd.h * s / 2, rr = pulse.r * Bd.w * 0.6;
      ctx.globalAlpha = pulse.a; ctx.fillStyle = PAL[C.sun];
      for (const a of R.ring) ctx.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.2, 2.2);
    }
  }

  let active = true;
  function render(t) {
    if (!active || !POOLS) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawSun(t); drawDust(t);
    drawLayer(layers.clouds, t); drawLayer(layers.far, t); drawLayer(layers.mid, t);
    drawRoad(); drawLayer(layers.road, t);
    drawObstacles(); drawFinale(t); drawCrowd(t); drawRider(t);
    drawLayer(layers.front, t);
    ctx.globalAlpha = 1;
  }

  /* ---------- boot ---------- */
  const SKY = NIGHT
    ? { a: ['#0E2A45', '#1E4D6B', '#3F7F8C'], b: ['#0F3550', '#1C6170', '#4E9E94'], c: ['#1A2E57', '#4A4A78', '#D98E6A'] }
    : { a: ['#FBE3CF', '#FDF0E2', '#FFF7E8'], b: ['#D7EEF5', '#EAF6F7', '#FFF7E8'], c: ['#F6D9C0', '#FBE9D6', '#FFF3E0'] };
  const skyVars = k => ({ '--top': SKY[k][0], '--mid': SKY[k][1], '--bot': SKY[k][2] });
  gsap.set(scene, skyVars('a'));

  document.fonts.ready.then(loadPools).then(P => {
    POOLS = P;
    build();
    if (reduce) { intro.p = 1; render(0); return; }
    gsap.ticker.add(render);
    setupTimeline();
    gsap.to(intro, { p: 1, duration: 2.4, ease: 'power3.out', delay: 0.15 });
  }).catch(err => console.error('Sakun scene failed to start', err));

  document.fonts.ready.then(() => {
    if (reduce) return;
    const split = SplitText.create('.hero-title', { type: 'words', mask: 'words' });
    gsap.timeline({ defaults: { ease: 'power4.out' } })
      .from('.eyebrow', { y: 20, autoAlpha: 0, duration: 0.8 }, 0.2)
      .from(split.words, { yPercent: 115, duration: 1, stagger: 0.07 }, 0.3)
      .from(['.hero-sub', '.hero-cta', '.scroll-cue'], { y: 24, autoAlpha: 0, duration: 0.8, stagger: 0.1 }, 0.8)
      .from('.map', { autoAlpha: 0, duration: 0.8 }, 1);
  });

  function setupTimeline() {
    const stations = $$('.card[data-station]'), mapDots = $$('.map-dot');
    const front = Math.min(0.75, (rider.left + rider.rw) / W);
    const lead = Math.min(0.92, front + 0.2);
    const RS = ST.map(s => s - lead);
    // braking windows: world units inside a window cost SLOWx more scroll
    const SLOW = 5, WIN = RS.map(rs => [rs - 0.01, rs + 0.11]);
    const T = w => WIN.reduce((t, [a, b]) => t + (SLOW - 1) * Math.max(0, Math.min(w, b) - a), w);
    const TOT = T(MAXX);
    window.sakun.debug.T = T;
    mapDots.forEach((d, i) => { if (i > 0 && i <= 4) d.style.setProperty('--p', (T(RS[i - 1]) / TOT).toFixed(3)); });
    gsap.set('.fix', { clipPath: 'inset(0 100% 0 0 round 14px)' });

    const confetti = $('.confetti');
    const cols = ['#FFC94A', '#FF7A59', '#2A9D80', '#7FD1B9', '#FFF7E8', '#9FD3F0'];
    confetti.innerHTML = Array.from({ length: mobile ? 28 : 46 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${cols[i % cols.length]}"></i>`).join('');

    const dist = () => Math.round(TOT * innerHeight * 1.05);
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: '.journey', start: 'top top', end: () => '+=' + dist(),
        pin: true, scrub: 0.9, invalidateOnRefresh: true, anticipatePin: 1,
        onUpdate: self => {
          const t = self.progress * TOT;
          mapDots.forEach((d, i) => d.classList.toggle('on', i === 0 || (i <= 4 ? t >= T(RS[i - 1]) : t >= TOT - 0.05)));
        }
      }
    });
    // world travel, piecewise so it brakes inside each window
    const knots = [0, ...WIN.flat(), MAXX].sort((p, q) => p - q);
    for (let i = 0; i < knots.length - 1; i++) tl.to(world, { x: knots[i + 1], duration: T(knots[i + 1]) - T(knots[i]) }, T(knots[i]));
    tl.to('.map-fill', { scaleX: 1, duration: TOT }, 0)
      .to(scene, { ...skyVars('b'), duration: T(1.85) - T(0.05), ease: 'sine.inOut' }, T(0.05))
      .to(scene, { ...skyVars('c'), duration: TOT - T(MAXX - 1.4), ease: 'sine.inOut' }, T(MAXX - 1.4))
      .to(sun, { x: 0.7, y: 0.14, duration: T(2.4), ease: 'sine.out' }, 0)
      .to(sun, { x: 0.86, y: 0.42, duration: TOT - T(MAXX - 1.4), ease: 'sine.in' }, T(MAXX - 1.4))
      .to('.hero', { autoAlpha: 0, y: -60, duration: 0.16, ease: 'power1.in' }, T(0.03));

    const card = (c, tin, tout) => {
      tl.fromTo(c, { autoAlpha: 0, y: 40, scale: 0.94 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.12, ease: 'back.out(1.6)', immediateRender: false }, T(tin));
      if (tout) tl.to(c, { autoAlpha: 0, y: -36, duration: 0.1, ease: 'power1.in' }, T(tout));
    };
    card('.card-intro', 0.22, 0.6);
    stations.forEach((c, i) => card(c, ST[i] - 1.05, ST[i] - 0.12));

    RS.forEach((rs, i) => {
      const t0 = T(rs), t1 = T(rs + 0.11);
      tl.to(buddy, { x: 0.1, y: -0.07, s: 1.35, duration: 0.12, ease: 'power2.out' }, t0 - 0.08)
        .fromTo(pulse, { r: 0.3, a: 1 }, { r: 3.2, a: 0, duration: 0.18, ease: 'power1.out', immediateRender: false }, t0 + 0.04)
        .to(buddy, { x: 0, y: 0, s: 1, duration: 0.16, ease: 'power2.inOut' }, t1 - 0.06)
        .to(morph[i], { p: 1, duration: t1 - t0 - 0.04 }, t0 + 0.02)
        .to(stations[i].querySelector('.fix'), { clipPath: 'inset(0 0% 0 0 round 14px)', duration: 0.16, ease: 'power2.out' }, t0 + 0.2);
    });
    tl.to(rainM, { a: 1, duration: 0.3 }, T(MAXX - 1.0))
      .to(umbM, { p: 1, duration: TOT - T(MAXX - 0.42) - 0.12, ease: 'power2.out' }, T(MAXX - 0.42))
      .to(iconM, { p: 1, duration: 0.3, ease: 'power1.out' }, TOT - 0.32)
      .to(hubM, { p: 1, duration: TOT - T(MAXX - 0.85) - 0.1, ease: 'power1.out' }, T(MAXX - 0.85))
      .fromTo('.confetti i', { y: 0, x: 0, rotation: 0, autoAlpha: 1 },
        { y: () => innerHeight * (0.6 + Math.random() * 0.5), x: () => (Math.random() - 0.5) * 160, rotation: () => Math.random() * 720,
          duration: 0.26, stagger: { each: 0.003, from: 'random' }, ease: 'power1.in', immediateRender: false }, TOT - 0.22);

    // phones: the logo bar steps aside once the ride starts, and returns after it
    ScrollTrigger.create({ start: () => Math.round(T(0.15) * innerHeight * 1.05), end: () => dist(), toggleClass: { targets: document.body, className: 'riding' } });

    // stop drawing once the scene has scrolled out of view (saves battery on phones)
    ScrollTrigger.create({ trigger: '.journey', start: 'top bottom', end: () => '+=' + (dist() + innerHeight * 2), onToggle: s => { active = s.isActive; } });

    let lastW = innerWidth, lastH = innerHeight;
    ScrollTrigger.addEventListener('refreshInit', () => {
      if (innerWidth !== lastW || Math.abs(innerHeight - lastH) > 120) { lastW = innerWidth; lastH = innerHeight; build(); }
    });
    ScrollTrigger.sort();
    ScrollTrigger.refresh();
  }
})();
