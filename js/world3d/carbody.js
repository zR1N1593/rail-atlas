// 車体の外観: 側面・屋根・前頭部・台車・客室。RA.CarBody(scene, route, env) が1編成分の車両を作る
// 車両の原点は中央・レール面、前方は -z。同じ形の車両と材質は編成どうしで共有し、遠くでは簡易形に替わる
(function (RA) {
  // half = 断面の右半分(下から屋根の中央へ [横, 高さ])。wall = 平らな側面の範囲。win = 窓の高さ
  const STEEL = [0.86, 0.88, 0.89], WHITE = [0.74, 0.755, 0.77], CREAM = [0.74, 0.7, 0.58];
  const STYLE = {
    tram:  { half: [[1.26, 0.42], [1.38, 0.7], [1.38, 3.1], [1.33, 3.32], [1.15, 3.46], [0.7, 3.53], [0, 3.55]], wall: [0.7, 3.1], win: [1.85, 2.9], doors: 2, base: CREAM, metal: 0.05, rough: 0.3, bands: [[0.7, 1.62, 1], [1.62, 1.68, 0]], cap: 0.75, seat: [0.1, 0.3, 0.2] },
    metro: { half: [[1.33, 0.95], [1.4, 1.1], [1.4, 3.15], [1.35, 3.37], [1.16, 3.52], [0.7, 3.6], [0, 3.62]], wall: [1.1, 3.15], win: [1.95, 2.88], doors: 4, base: [0.8, 0.83, 0.85], metal: 0.7, rough: 0.42, bands: [[1.5, 1.78, 1], [1.78, 1.83, 0], [2.99, 3.1, 1]], cap: 0.6, seat: [0.45, 0.12, 0.14] },
    rail:  { half: [[1.33, 0.95], [1.4, 1.1], [1.4, 3.15], [1.35, 3.39], [1.16, 3.56], [0.7, 3.65], [0, 3.68]], wall: [1.1, 3.15], win: [1.95, 2.88], doors: 4, base: STEEL, metal: 0.75, rough: 0.38, bands: [[1.52, 1.76, 1], [2.99, 3.1, 1]], cap: 0.5, seat: [0.12, 0.3, 0.2] },
    hsr:   { half: [[1.3, 0.32], [1.45, 0.6], [1.5, 1.15], [1.5, 3.02], [1.42, 3.27], [1.15, 3.47], [0.65, 3.58], [0, 3.62]], wall: [1.15, 3.02], win: [2.05, 2.66], doors: 2, base: WHITE, metal: 0.05, rough: 0.2, bands: [[1.5, 1.66, 1], [1.72, 1.77, 1]], cap: 8.5, seat: [0.16, 0.22, 0.36] },
  };
  // 路線ごとの見た目(trains.js の body・band・face・doors)を、種類ごとの形に重ねる
  const BODY = { steel: [STEEL, 0.75, 0.38], alumi: [[0.8, 0.83, 0.85], 0.7, 0.42], white: [[0.8, 0.81, 0.82], 0.05, 0.25], cream: [CREAM, 0.05, 0.3], black: [[0.045, 0.05, 0.056], 0.15, 0.25] };
  const BAND = { wide: [[1.4, 1.86, 1], [2.99, 3.1, 1]], double: [[1.42, 1.55, 1], [1.65, 1.78, 1], [2.99, 3.1, 1]], low: [[1.16, 1.42, 1]], window: [[1.84, 2.97, 1]], none: [] }, GREEN = Object.assign([0.02, 0.27, 0.11], { mat: 'paint' });
  const styleOf = function (mode, look, line) {
    const S = { ...(STYLE[mode] || STYLE.rail) }, d = look ? RA.trainDefault(mode) : null; if (!look) return { S, band: line, face: null };
    const own = look.color ? ((c) => [c.r, c.g, c.b])(new THREE.Color(look.color)) : line; let band = own;
    if (look.body !== d.body) { if (BODY[look.body]) [S.base, S.metal, S.rough] = BODY[look.body]; else if (look.body === 'line') { S.base = own; S.metal = 0.05; S.rough = 0.3; band = [0.8, 0.8, 0.78]; } else if (look.body === 'two') { S.base = BODY.white[0]; S.metal = 0.05; S.rough = 0.3; } }
    if (look.band !== 'normal') S.bands = BAND[look.band] || []; if (look.body === 'two') S.bands = [[S.wall[0], 1.8, 1], ...S.bands.filter((b) => b[0] > 1.8)];
    if (look.doors !== d.doors) S.doors = look.doors; if (look.face === 'slant' && mode !== 'hsr') S.cap = 0.95; return { S, band, face: look.face };
  };
  const DARK = [0.012, 0.014, 0.016], GREY = [0.11, 0.115, 0.12], ROOF = [0.3, 0.31, 0.32], GEAR = [0.055, 0.052, 0.048], IRON = [0.17, 0.16, 0.15], SILVER = [0.5, 0.52, 0.53];
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }, mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k], smooth = (a, b, t) => { t = RA.clamp((t - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const uniq = (v) => [...v].sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > 1e-4);

  // 材質ごとに三角形をためて、最後に1つの形にまとめる
  class Build {
    constructor() { this.sets = {}; this.turn = 1; } // turn=-1 で前後を入れ替える(最後尾の顔)
    vert(mat, p, n, uv, c) { const s = this.sets[mat] || (this.sets[mat] = { p: [], n: [], u: [], c: [] }), t = this.turn; s.p.push(p[0] * t, p[1], p[2] * t); s.n.push(n[0] * t, n[1], n[2] * t); s.u.push(uv[0], uv[1]); s.c.push(c[0], c[1], c[2]); }
    tri(mat, P, c, N, U) {
      const [a, b, d] = P, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n); if (l < 1e-9) return;
      const back = N && n[0] * N[0][0] + n[1] * N[0][1] + n[2] * N[0][2] < 0; if (!N) N = [0, 1, 2].map(() => n.map((v) => v / l)); // 頂点の並びを法線の向きにそろえる(逆だと陰影が裏返る)
      for (const i of back ? [0, 2, 1] : [0, 1, 2]) this.vert(mat, P[i], N[i], U ? U[i] : [P[i][2] / 2, (P[i][0] + P[i][1]) / 2], c[0].length ? c[i] : c);
    }
    quad(mat, a, b, c, d, col, N, U) { const four = col[0].length; this.tri(mat, [a, b, c], four ? [col[0], col[1], col[2]] : col, N && [N[0], N[1], N[2]], U && [U[0], U[1], U[2]]); this.tri(mat, [a, c, d], four ? [col[0], col[2], col[3]] : col, N && [N[0], N[2], N[3]], U && [U[0], U[2], U[3]]); }
    geo(mat, g, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
      const o = new THREE.Object3D(); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.updateMatrix(); const q = g.index ? g.toNonIndexed() : g.clone(); q.applyMatrix4(o.matrix);
      const p = q.attributes.position, n = q.attributes.normal, u = q.attributes.uv; for (let i = 0; i < p.count; i++) this.vert(mat, [p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], u ? [u.getX(i), u.getY(i)] : [0, 0], col);
    }
    box(mat, x, y, z, w, h, l, col, rx = 0) { this.geo(mat, new THREE.BoxGeometry(w, h, l), col, x, y, z, rx); }
    rod(mat, a, b, r, col, n = 6) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, d.length(), n, 1, true); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); this.geo(mat, g, col, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); }
    // なめらかな曲面。f(i, j) → { p, uv, c }
    grid(mat, ni, nj, f) {
      const V = [], g = new THREE.BufferGeometry(), idx = []; for (let i = 0; i <= ni; i++) for (let j = 0; j <= nj; j++) V.push(f(i, j));
      for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) { const a = i * (nj + 1) + j, b = a + nj + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(V.flatMap((v) => v.p), 3)); g.setIndex(idx); g.computeVertexNormals(); const n = g.attributes.normal;
      for (const k of idx) this.vert(mat, V[k].p, [n.getX(k), n.getY(k), n.getZ(k)], V[k].uv || [V[k].p[2] / 2, V[k].p[1] / 2], V[k].c || [1, 1, 1]);
    }
    // 側面の板(x の位置)。holes = [z0, z1, y0, y1, 角の丸み]、color(高さ) → 色
    panel(mat, x, z0, z1, y0, y1, holes, color, cuts = []) {
      const Z = uniq([z0, z1, ...holes.flatMap((h) => [h[0], h[1]])]).filter((v) => v >= z0 - 1e-6 && v <= z1 + 1e-6), Y = uniq([y0, y1, ...cuts, ...holes.flatMap((h) => [h[2], h[3]])]).filter((v) => v >= y0 - 1e-6 && v <= y1 + 1e-6), n = [Math.sign(x), 0, 0], N = [n, n, n, n];
      for (let j = 1; j < Y.length; j++) { const a = Y[j - 1], b = Y[j], q = color((a + b) / 2), m = q.mat || mat, lo = mul(q, dirt(a)), hi = mul(q, dirt(b)); let from = null;
        for (let i = 1; i <= Z.length; i++) { // 続いている部分は1枚にする
          const solid = i < Z.length && !holes.some((h) => (Z[i - 1] + Z[i]) / 2 > h[0] && (Z[i - 1] + Z[i]) / 2 < h[1] && (a + b) / 2 > h[2] && (a + b) / 2 < h[3]);
          if (solid && from === null) from = Z[i - 1]; if (!solid && from !== null) { this.quad(m, [x, a, from], [x, a, Z[i - 1]], [x, b, Z[i - 1]], [x, b, from], [lo, lo, hi, hi], N); from = null; }
        } }
      for (const [a, b, c, d, r] of holes) if (r) for (const [cz, cy, sz, sy] of [[a, c, 1, 1], [b, c, -1, 1], [b, d, -1, -1], [a, d, 1, -1]]) { const q = color(cy + sy * r / 2), k = mul(q, dirt(cy)); for (let i = 0; i < 4; i++) { const p = (t) => [x, cy + sy * r * (1 - Math.sin(t)), cz + sz * r * (1 - Math.cos(t))]; this.tri(q.mat || mat, [[x, cy, cz], p(i * Math.PI / 8), p((i + 1) * Math.PI / 8)], k, [n, n, n]); } }
    }
    ring(mat, x, x2, [a, b, c, d, r = 0], col) { // 窓のふち(外の面から奥へ)
      const P = []; if (r) for (const [cz, cy, q] of [[b - r, d - r, 0], [a + r, d - r, 1], [a + r, c + r, 2], [b - r, c + r, 3]]) for (let i = 0; i < 4; i++) { const t = (q + i / 3) * Math.PI / 2; P.push([cy + Math.sin(t) * r, cz + Math.cos(t) * r]); } else P.push([d, b], [d, a], [c, a], [c, b]);
      P.forEach((p, i) => { const q = P[(i + 1) % P.length]; this.quad(mat, [x, ...p], [x, ...q], [x2, ...q], [x2, ...p], col); });
    }
    pane(mat, x, [a, b, c, d], col) { this.quad(mat, [x, c, a], [x, c, b], [x, d, b], [x, d, a], col); }
    meshes(M) {
      return Object.entries(this.sets).map(([k, s]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(s.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(s.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(s.c, 3)); return [k, g]; });
    }
  }
  const dirt = (y) => 0.72 + 0.28 * smooth(0.7, 1.7, y); // 裾ほど汚れて暗い

  // 車体に映り込む景色: 空、雲、地平線の街並み
  const scenery = (time, rain) => {
    const c = canvas(512, 256), x = c.getContext('2d'), r = RA.random(9), g = x.createLinearGradient(0, 0, 0, 256), K = time === 'night' ? ['#04060b', '#1b2434', '#0b0d0f', '#0a0e16'] : rain ? ['#7d878f', '#b4bcc0', '#5d5f5b', '#7b8388'] : time === 'dusk' ? ['#3d4f7f', '#f3b68a', '#4a4038', '#5a4c50'] : ['#4a86c6', '#e8f0f4', '#6f6c60', '#8d9a9f'];
    g.addColorStop(0, K[0]); g.addColorStop(0.47, K[1]); g.addColorStop(0.5, K[2]); g.addColorStop(1, K[2]); x.fillStyle = g; x.fillRect(0, 0, 512, 256);
    if (time === 'day' && !rain) { x.filter = 'blur(6px)'; x.fillStyle = 'rgba(255,255,255,.55)'; for (let i = 0; i < 26; i++) { x.beginPath(); x.ellipse(r() * 512, 40 + r() * 62, 20 + r() * 38, 4 + r() * 8, 0, 0, 7); x.fill(); } x.filter = 'none'; }
    for (let i = 0; i < 90; i++) { const w = 4 + r() * 12, h = 3 + r() * r() * 26, u = r() * 512; x.globalAlpha = 0.75; x.fillStyle = K[3]; x.fillRect(u, 126 - h, w, h + 4); if (time === 'night') { x.fillStyle = '#ffdc9a'; for (let k = 0; k < 3; k++) x.fillRect(u + r() * w, 126 - r() * h, 1, 1); } } x.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const texture = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const FONT = '"Yu Gothic UI","Hiragino Sans",sans-serif';
  const fit = (x, text, w, size) => { do { x.font = `600 ${size}px ${FONT}`; } while (x.measureText(text).width > w && --size > 8); };

  class Kit { // 1つの画面で共有する材質と形
    constructor(route, env) {
      this.mode = route.mode; this.look = route.look || null; this.cars = route.cars; this.L = route.spec.carLength; this.H = this.L / 2 - 0.25; this.night = env.time === 'night'; this.name = route.name || ''; this.g = false;
      const c = new THREE.Color(route.color), st = styleOf(this.mode, this.look, [c.r, c.g, c.b]); this.S = st.S; this.color = st.band; this.css = '#' + new THREE.Color(...st.band).getHexString(); this.faceKind = st.face || { metro: 'door', tram: 'wide' }[this.mode] || 'two'; this.variants = {}; const S = this.S, wet = env.weather === 'rain', envMap = scenery(env.time, wet), dim = this.night ? 0.8 : 1;
      const steel = (x, w, high) => { const r = RA.random(3); x.fillStyle = high ? '#808080' : '#f4f4f4'; x.fillRect(0, 0, w, w); for (let i = 0; i < 420; i++) { const v = high ? 90 + r() * 80 : 222 + r() * 33; x.fillStyle = `rgba(${v},${v},${v},${S.metal > 0.3 ? 0.3 : 0.06})`; x.fillRect(0, r() * w, w, 0.5 + r() * 1.5); } };
      const body = RA.pattern(2, steel, { rough: S.rough * (wet ? 0.7 : 1), metal: S.metal, bump: S.metal > 0.3 ? 0.25 : 0.05, envMap, env: dim * (S.metal > 0.3 ? 1 : 0.6) }); body.vertexColors = true;
      const std = (o) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, envMap, ...o }), face = this._face(route), atlas = this._atlas();
      const day = { body, paint: std({ vertexColors: true, roughness: wet ? 0.35 : 0.55, envMapIntensity: 0.5 * dim }), glass: std({ color: 0x0b1211, roughness: 0.06, metalness: 0.1, transparent: true, opacity: this.night ? 0.3 : 0.5, depthWrite: false, envMapIntensity: 1.5 }),
        inside: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, color: new THREE.Color().setScalar(this.night ? 0.8 : 0.5) }), lamp: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
        face: std({ map: face.map, roughnessMap: face.rough, roughness: 1, metalness: S.metal * 0.5, emissive: 0xffffff, emissiveMap: face.glow, envMapIntensity: dim }), plate: std({ map: atlas, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0.5, roughness: 0.6, transparent: true }) };
      // トンネルの中: 空の映り込みと日差しを抑え、客室の明かりを目立たせる
      const dark = {}; for (const k in day) { const m = dark[k] = day[k].clone(); if (m.envMap) m.envMapIntensity *= 0.12; if (k !== 'lamp' && k !== 'inside') m.color.multiplyScalar(0.4); }
      dark.inside.color.setScalar(0.8); dark.glass.opacity = 0.3; this.mats = { day, dark };
      const h = canvas(64, 64), x = h.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(255,255,255,.45)'); g.addColorStop(0.5, 'rgba(255,255,255,.08)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const ht = texture(h);
      this.halo = [0xfff4dc, 0xff2010].map((color) => new THREE.SpriteMaterial({ map: ht, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: this.night ? 0.9 : env.time === 'dusk' || wet ? 0.6 : 0.3 }));
    }
    _atlas() { // 0行目=行き先表示器、以降=車両番号
      const n = this.cars + 1, c = canvas(512, 64 * n), x = c.getContext('2d'); x.fillStyle = '#050505'; x.fillRect(0, 0, 512, 64); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#ffa63a'; fit(x, this.name, 250, 50); x.fillText(this.name, 256, 34);
      const p = { tram: '7', metro: '10', rail: '23', hsr: '78' }[this.mode] || '1'; x.fillStyle = '#2a2e31'; for (let i = 1; i < n; i++) { x.font = `600 44px ${FONT}`; x.fillText(`${p}${String(i).padStart(2, '0')} − ${i}`, 256, 64 * i + 34); }
      return texture(c);
    }
    // 前頭部の絵: 色、つや(緑=粗さ)、光る所
    _face(route) {
      const N = 1024, [map, rough, glow] = [0, 0, 0].map(() => canvas(N, N)), X = [map, rough, glow].map((c) => c.getContext('2d')), [m, r, g] = X, S = this.S, hsr = this.mode === 'hsr', css = this.css, all = (f) => X.forEach(f);
      const hex = (c) => '#' + new THREE.Color(c[0], c[1], c[2]).getHexString(), gloss = (v) => `rgb(0,${Math.round(v * 255)},0)`; m.fillStyle = hex(S.metal > 0.3 ? mul(S.base, 0.6) : S.base); r.fillStyle = gloss(S.rough); g.fillStyle = '#000'; all((x) => x.fillRect(0, 0, N, N));
      const shape = (path, col, ro) => { m.fillStyle = col; r.fillStyle = gloss(ro); for (const x of [m, r]) { x.beginPath(); path(x); x.fill(); } };
      if (hsr) { // 横=屋根の中央から左右の裾へ、縦=鼻先(下)から客室(上)へ
        const u = (y, s) => 512 + s * 512 * this.arc(y), v = (t) => N * (1 - t);
        for (const s of [-1, 1]) {
          for (const [a, b] of S.bands) shape((x) => { x.moveTo(u(a, s), 0); x.lineTo(u(b, s), 0); x.lineTo(u(b, s), v(0.3)); x.lineTo(u(a, s), v(0.16)); }, css, 0.25);
          shape((x) => { x.moveTo(u(0.62, s), 0); x.lineTo(u(0.32, s), 0); x.lineTo(u(0.32, s), N); x.lineTo(u(0.62, s), N); }, '#8d9296', 0.5);
          shape((x) => x.ellipse(u(3.1, s), v(0.3), 26, 74, s * 0.25, 0, 7), '#0b0e10', 0.08); // 前照灯のくぼみ
          shape((x) => x.roundRect(u(2.72, s) - 24, v(0.86), 48, 62, 10), '#0b0e10', 0.08); // 乗務員室の窓
          m.strokeStyle = 'rgba(40,46,52,.55)'; m.lineWidth = 2.5; m.strokeRect(Math.min(u(1.3, s), u(2.95, s)), v(0.95), Math.abs(u(2.95, s) - u(1.3, s)), 86); // 乗務員扉
        }
        shape((x) => { x.moveTo(512 - 118, v(0.53)); x.quadraticCurveTo(512, v(0.47), 512 + 118, v(0.53)); x.lineTo(512 + 170, v(0.68)); x.quadraticCurveTo(512, v(0.75), 512 - 170, v(0.68)); }, '#080b0d', 0.05);
        m.strokeStyle = '#30363b'; m.lineWidth = 5; m.beginPath(); m.moveTo(500, v(0.51)); m.lineTo(430, v(0.63)); m.stroke();
        m.strokeStyle = 'rgba(60,66,72,.5)'; m.lineWidth = 2; for (const t of [0.13, 0.4]) { m.beginPath(); m.moveTo(0, v(t)); m.lineTo(N, v(t)); m.stroke(); }
      } else {
        const px = (x) => (1.5 - x) / 3 * N, py = (y) => (3.75 - y) / 2.85 * N, rr = (a, b, c, d, q) => (x) => x.roundRect(px(b), py(d), px(a) - px(b), py(c) - py(d), q), tram = this.mode === 'tram', metro = this.faceKind === 'door' && !tram, one = ['wide', 'slant'].includes(this.faceKind), low = S.bands.filter((b) => b[2] && b[0] < 1.86), side = low.length > 0, lo = tram ? 1.72 : metro ? 2.0 : 1.92;
        if (tram && S.bands.length) shape(rr(-1.5, 1.5, 0.9, 1.62, 0), css, 0.3); else for (const b of low) shape(rr(-1.5, 1.5, b[0], Math.min(b[1], 1.86), 0), css, 0.35);
        if (!tram && side) shape((x) => { for (const s of [-1, 1]) { x.moveTo(px(s * 1.5), py(1.7)); x.lineTo(px(s * 1.12), py(1.7)); x.lineTo(px(s * 1.27), py(3.3)); x.lineTo(px(s * 1.5), py(3.3)); x.closePath(); } }, css, 0.35); // 窓の脇へ立ち上がる帯
        shape(rr(-1.27, 1.27, lo - 0.1, tram ? 3.4 : 3.5, 60), '#0a0c0e', 0.16); // 黒い前面
        const sky = m.createLinearGradient(0, py(3.1), 0, py(lo)); sky.addColorStop(0, '#1d2a31'); sky.addColorStop(0.45, '#121a1f'); sky.addColorStop(1, '#0a0f12');
        const panes = tram || one ? [[-1.2, 1.2]] : [[-1.19, 0.34], [0.46, 1.19]]; for (const [a, b] of panes) shape(rr(a, b, lo, 3.12, 26), sky, 0.04);
        if (metro) { m.strokeStyle = '#3a4146'; m.lineWidth = 4; m.strokeRect(px(1.2), py(3.2), px(0.42) - px(1.2), py(1.12) - py(3.2)); shape(rr(1.08, 1.13, 1.7, 1.86, 4), '#8b9297', 0.3); } // 非常扉
        m.strokeStyle = '#2f363a'; m.lineCap = 'round'; for (const [a, b] of panes) { m.lineWidth = 9; m.beginPath(); m.moveTo(px((a + b) / 2), py(lo - 0.03)); m.lineTo(px(a + 0.14), py(2.62)); m.stroke(); m.lineWidth = 5; m.beginPath(); m.moveTo(px(a + 0.2), py(lo + 0.16)); m.lineTo(px(a + 0.1), py(2.92)); m.stroke(); }
        for (const x of [m, g]) { x.fillStyle = '#050505'; x.fillRect(px(0.62), py(3.42), px(-0.62) - px(0.62), py(3.17) - py(3.42)); x.fillStyle = x === g ? '#c87a20' : '#ffb04a'; x.textAlign = 'center'; x.textBaseline = 'middle'; fit(x, this.name, 380, 66); x.fillText(this.name, px(0), py(3.29)); }
        for (const s of [-1, 1]) shape(rr(s * 0.96 - 0.25, s * 0.96 + 0.25, tram ? 1.2 : 1.49, tram ? 1.42 : 1.72, 22), '#101316', 0.12); // 灯具
        m.strokeStyle = 'rgba(30,34,38,.6)'; m.lineWidth = 3; m.beginPath(); m.moveTo(0, py(1.3)); m.lineTo(N, py(1.3)); m.stroke();
        if (!tram) { m.fillStyle = 'rgba(40,34,26,.22)'; m.fillRect(0, py(1.15), N, N); }
      }
      return { map: texture(map), rough: texture(rough, false), glow: texture(glow) };
    }
    arc(y) { const P = this.S.half; let all = 0, at = null; for (let i = P.length - 1; i > 0; i--) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); if (at === null && y >= P[i - 1][1]) at = all + d * (P[i][1] - y) / (P[i][1] - P[i - 1][1] || 1); all += d; } return at === null ? 1 : at / all; } // 屋根の中央から測った割合
    paintAt(y) { if (this.g && y > 1.88 && y < 1.97) return GREEN; const b = this.S.bands.find((q) => y > q[0] && y < q[1]); if (!b) return this.mode === 'tram' && y < 0.7 ? this.color : [...this.S.base]; const c = b[2] ? [...this.color] : [0.8, 0.8, 0.78]; c.mat = 'paint'; return c; }

    variant(front, rear, panto, green = false) { const k = [front, rear, panto, green].join(); this.g = green; return this.variants[k] || (this.variants[k] = { near: this._car(front, rear, panto), far: this._far(front, rear) }); }

    _layout(front, rear) { // 扉・窓・壁の範囲。前後の顔がある側は短くする
      const { S, H, L, mode } = this, hsr = mode === 'hsr', a = front ? -H + S.cap : -H, b = rear ? H - S.cap : H, D = [], W = [];
      const w = hsr ? 0.45 : 0.65, top = hsr ? 3 : 3, bottom = 1.14, n = this.g ? 2 : S.doors;
      if (hsr) { D.push(a + (front ? 1.1 : 1.4), b - (rear ? 1.1 : 1.4)); for (let z = D[0] + 1.6; z < D[1] - 1.5; z += 1.04) W.push([z, z + 0.62, ...S.win, 0.12]); }
      else {
        for (let k = 0; k < n; k++) D.push((k + 0.5) / n * (L - 2) - (L - 2) / 2); const gap = w + 0.66;
        for (let k = 1; k < n; k++) { const p = D[k - 1] + gap, q = D[k] - gap, m = Math.max(1, Math.round((q - p) / 1.9)); for (let i = 0; i < m; i++) W.push([p + (q - p) * i / m + 0.04, p + (q - p) * (i + 1) / m - 0.04, ...S.win, 0.09]); }
        if (!front && D[0] - gap - a > 0.9) W.push([a + 0.5, D[0] - gap, ...S.win, 0.09]); if (!rear && b - D[n - 1] - gap > 0.9) W.push([D[n - 1] + gap, b - 0.5, ...S.win, 0.09]);
        if (front) W.push([a + 0.28, a + 0.72, 2.1, 2.85, 0.07]); if (rear) W.push([b - 0.72, b - 0.28, 2.1, 2.85, 0.07]); // 乗務員扉の窓
      }
      return { a, b, W, D: D.map((z) => [z - w, z + w, bottom, top]) };
    }
    _shell(B, a, b, gap = null) { // 側面の平らな所を除いた外板。屋根は灰色
      const P = this.S.half, N = P.map((p, i) => { const q = P[Math.max(0, i - 1)], r = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(r[0] - q[0], r[1] - q[1]); return i === P.length - 1 ? [0, 1] : [(r[1] - q[1]) / l, -(r[0] - q[0]) / l]; }), [w0, w1] = this.S.wall;
      for (let i = 1; i < P.length; i++) { const p = P[i - 1], q = P[i], flat = p[1] >= w0 - 1e-6 && q[1] <= w1 + 1e-6; if (flat) continue;
        const top = p[1] >= w1 + 0.15, col = top ? (this.mode === 'hsr' ? mul(this.S.base, 0.8) : ROOF) : p[1] >= w1 - 0.01 ? mul(this.S.base, 0.95) : mul(this.mode === 'tram' ? this.color : this.S.base, this.mode === 'hsr' ? 0.85 : 0.68);
        for (const s of [-1, 1]) { const n = (k, wall) => (wall ? [s, 0, 0] : [s * N[k][0], N[k][1], 0]), n0 = n(i - 1, Math.abs(p[1] - w1) < 1e-6), n1 = n(i, Math.abs(q[1] - w0) < 1e-6); this.quadZ(B, top || this.mode === 'tram' ? 'paint' : 'body', [s * p[0], p[1]], [s * q[0], q[1]], a, b, col, n0, n1); } }
    }
    quadZ(B, mat, p, q, a, b, col, n0, n1) { B.quad(mat, [...p, a], [...p, b], [...q, b], [...q, a], col, [n0, n0, n1, n1]); }

    _car(front, rear, panto) {
      const { S, H, mode } = this, hsr = mode === 'hsr', tram = mode === 'tram', B = new Build(), X = S.half.find((p) => p[1] === S.wall[0])[0], { a, b, W, D } = this._layout(front, rear), color = (y) => this.paintAt(y), cuts = S.bands.flatMap((q) => [q[0], q[1]]).concat(1.35, 1.7, this.g ? [1.88, 1.97] : []), leaves = [], top = S.half[S.half.length - 1][1];
      this._shell(B, a, b);
      for (const s of [-1, 1]) {
        const x = s * X, holes = [...W, ...D];
        B.panel('body', x, a, b, ...S.wall, holes, color, cuts);
        for (const h of W) { B.ring('paint', x, x - s * 0.045, h, DARK); B.pane('glass', x - s * (hsr ? 0.008 : 0.03), h, [1, 1, 1]); if (!hsr && h[1] - h[0] > 0.8) B.box('paint', x - s * 0.028, h[3] - 0.3, (h[0] + h[1]) / 2, 0.02, 0.035, h[1] - h[0], GREY); }
        for (const h of D) { // 戸袋の口、くつずり、扉の上の灯
          B.ring('paint', x, x - s * 0.09, h, GREY); B.box('paint', x + s * 0.015, h[2] - 0.02, (h[0] + h[1]) / 2, 0.07, 0.035, h[1] - h[0], SILVER); B.box('paint', x + s * 0.004, h[3] + 0.02, (h[0] + h[1]) / 2, 0.03, 0.022, h[1] - h[0] + 0.06, SILVER);
          if (!hsr) B.box('lamp', x + s * 0.008, 3.06, h[0] - 0.24, 0.03, 0.05, 0.07, [0.22, 0.03, 0.02]);
        }
        if (this.g) for (const h of D) B.pane('paint', x + s * 0.008, [h[1] + 0.14, h[1] + 0.46, 2.05, 2.37], GREEN); // グリーン車の印
        // 外板の継ぎ目と乗務員扉
        for (const h of D) for (const z of [h[0] - 0.62, h[1] + 0.62]) if (z > a + 0.1 && z < b - 0.1 && !hsr) B.box('paint', x, 2.12, z, 0.006, 2.02, 0.008, mul(S.base, 0.3));
        for (const [on, e, z] of [[front, -1, a], [rear, 1, b]]) if (on && !hsr) { for (const d of [0.18, 0.82]) B.box('paint', x, 2.05, z - e * d, 0.008, 1.85, 0.014, DARK); B.rod('paint', [x + s * 0.035, 1.35, z - e * 0.93], [x + s * 0.035, 2.4, z - e * 0.93], 0.013, SILVER, 5); }
        // 客室の内張り、座席、仕切り
        B.panel('inside', x - s * 0.1, a, b, 1.14, S.wall[1], holes, () => [0.8, 0.8, 0.76]);
        const zone = [a + 0.4, ...D.flatMap((h) => [h[0] - 0.14, h[1] + 0.14]), b - 0.4];
        for (let i = 0; i < zone.length; i += 2) { const l = zone[i + 1] - zone[i], z = (zone[i] + zone[i + 1]) / 2; if (l < 0.8) continue; if (hsr || this.g) { for (let q = zone[i] + 0.5; q < zone[i + 1] - 0.3; q += 1.04) { B.box('inside', s * 0.85, 1.62, q, 0.95, 0.14, 0.45, S.seat); B.box('inside', s * 0.85, 2.0, q + 0.24, 0.95, 0.8, 0.12, mul(S.seat, 1.25)); } } else { B.box('inside', s * (X - 0.36), 1.52, z, 0.48, 0.16, l, S.seat); B.box('inside', s * (X - 0.17), 1.83, z, 0.12, 0.48, l, mul(S.seat, 1.3)); for (const q of [zone[i], zone[i + 1]]) { B.box('inside', s * (X - 0.36), 1.85, q, 0.5, 0.95, 0.03, [0.6, 0.6, 0.56]); B.rod('inside', [s * (X - 0.62), 1.14, q], [s * (X - 0.62), 3.2, q], 0.017, [0.75, 0.77, 0.78], 5); } } }
        B.box('lamp', s * 0.5, S.wall[1] + 0.06, (a + b) / 2, 0.16, 0.03, b - a - 1, [1, 0.97, 0.88]);
        // 扉(開く部分)
        const L2 = new Build(), R2 = new Build(); for (const h of D) { const z = (h[0] + h[1]) / 2, w = (h[1] - h[0]) / 2; for (const [G, e] of [[L2, -1], [R2, 1]]) {
          const p = Math.min(z, z + e * w), q = Math.max(z, z + e * w), xx = x - s * 0.05, hole = hsr ? [z + e * w / 2 - 0.13, z + e * w / 2 + 0.13, 2.15, 2.75, 0.06] : [p + 0.11, q - 0.11, 1.95, 2.86, 0.07];
          G.panel('body', xx, p, q, h[2], h[3], [hole], (y) => (tram || hsr ? color(y) : mul(S.base, 0.94)), hsr || tram ? cuts : [1.35, 1.7]); G.ring('paint', xx, xx - s * 0.03, hole, DARK); G.pane('glass', xx - s * 0.02, hole, [1, 1, 1]); G.panel('inside', xx - s * 0.035, p, q, h[2], h[3], [hole], () => [0.7, 0.71, 0.7]);
          G.box('paint', xx, (h[2] + h[3]) / 2, z + e * 0.009, 0.03, h[3] - h[2], 0.018, DARK);
        } }
        leaves.push({ s, e: -1, w: hsr ? 0.42 : 0.6, parts: L2.meshes() }, { s, e: 1, w: hsr ? 0.42 : 0.6, parts: R2.meshes() });
      }
      B.quad('inside', [-X, 1.14, a], [X, 1.14, a], [X, 1.14, b], [-X, 1.14, b], [0.3, 0.3, 0.29]); B.quad('inside', [-X, S.wall[1] + 0.09, a], [X, S.wall[1] + 0.09, a], [X, S.wall[1] + 0.09, b], [-X, S.wall[1] + 0.09, b], [0.72, 0.72, 0.68]);
      B.quad('paint', [-X, 1, a], [X, 1, a], [X, 1, b], [-X, 1, b], GEAR); // 床下の面
      for (const [on, e, z] of [[front, -1, a], [rear, 1, b]]) {
        B.quad('inside', [-X, 1.14, z - e * 0.02], [X, 1.14, z - e * 0.02], [X, S.wall[1] + 0.1, z - e * 0.02], [-X, S.wall[1] + 0.1, z - e * 0.02], on ? [0.3, 0.32, 0.31] : [0.62, 0.62, 0.58]);
        B.turn = -e; if (on) { if (hsr) this._nose(B); else this._cap(B); } else this._end(B, -H); B.turn = 1;
      }
      this._roof(B, a, b, panto, top); this._under(B, front, rear);
      return { parts: B.meshes(), leaves };
    }
    _end(B, z) { // 連結面と貫通幌
      const P = this.S.half; for (let i = 1; i < P.length; i++) B.quad('paint', [-P[i - 1][0], P[i - 1][1], z], [P[i - 1][0], P[i - 1][1], z], [P[i][0], P[i][1], z], [-P[i][0], P[i][1], z], mul(this.S.base, 0.42));
      for (let i = 0; i < 4; i++) { const w = i % 2 ? 1.06 : 1.16, y = i % 2 ? 2.02 : 2.07; B.box('paint', 0, 2.1, z - 0.035 - i * 0.065, w, y, 0.065, mul(GREY, i % 2 ? 0.35 : 0.6)); }
      B.box('paint', 0, 0.82, z - 0.12, 0.24, 0.26, 0.4, GEAR); for (const x of [-0.7, 0.7]) B.rod('paint', [x, 0.95, z], [x * 0.9, 0.72, z - 0.25], 0.03, DARK, 5);
    }
    _cap(B) { // 平らな顔(前面は -z 側)。角を丸め、上を少し後ろへ倒す
      const { S, H, mode } = this, tram = mode === 'tram', zf = -H - 0.12, back = -H + S.cap, P = [], N = 18, rake = this.faceKind === 'slant' ? 0.75 : tram ? 0.42 : this.faceKind === 'door' ? 0.2 : 0.14;
      S.half.forEach((p, i) => { if (i) { const q = S.half[i - 1], n = Math.max(1, Math.round((p[1] - q[1]) / 0.2)); for (let k = 1; k < n; k++) P.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); } P.push(p); });
      for (const y of S.bands.flatMap((q) => [q[0], q[1]])) if (!P.some((p) => Math.abs(p[1] - y) < 1e-4)) P.push([1.4, y].map((v, i) => (i ? v : S.half.find((p) => p[1] === S.wall[0])[0]))); P.sort((p, q) => p[1] - q[1]);
      const lean = (y) => rake * smooth(1.7, 3.7, y) + 0.16 * smooth(3.2, 3.7, y), depth = (x, y, w) => { const u = Math.min(1, Math.abs(x) / (w || 1)); return zf + 0.09 * u * u + 0.2 * u ** 7 + lean(y); };
      B.grid('face', P.length - 1, N, (i, j) => { const [w, y] = P[i], x = w * Math.sin((j / N * 2 - 1) * Math.PI / 2); return { p: [x, y, w ? depth(x, y, w) : zf + 0.29 + lean(y)], uv: [(1.5 - x) / 3, 1 - (3.75 - y) / 2.85] }; });
      for (let i = 1; i < P.length; i++) { const [w0, y0] = P[i - 1], [w1, y1] = P[i], y = (y0 + y1) / 2, q = y > S.wall[1] + 0.2 ? Object.assign([...ROOF], { mat: 'paint' }) : this.paintAt(y), l = Math.hypot(w1 - w0, y1 - y0), n = [(y1 - y0) / l, (w0 - w1) / l]; for (const s of [-1, 1]) { const m = [s * n[0], n[1], 0]; B.quad(q.mat || 'body', [s * w0, y0, depth(w0, y0, w0)], [s * w0, y0, back], [s * w1, y1, back], [s * w1, y1, w1 ? depth(w1, y1, w1) : zf + 0.29 + lean(y1)], [mul(q, dirt(y0)), mul(q, dirt(y0)), mul(q, dirt(y1)), mul(q, dirt(y1))], [m, m, m, m]); } }
      this.lights = { y: tram ? 1.31 : 1.605, z: depth(0.9, 1.6, 1.4) - 0.03, head: 0.84, tail: 1.08 };
      if (!tram) B.grid('paint', 3, 12, (i, j) => { const u = j / 6 - 1, y = 0.94 - i * 0.22; return { p: [u * (1.27 - i * 0.05), y, zf + 0.12 + 0.3 * u * u + i * 0.035], c: mul(GREY, 1.6 - i * 0.2) }; }); // 排障器
      B.box('paint', 0, 0.78, zf + 0.02, 0.34, 0.3, 0.44, GEAR); B.box('paint', 0, 0.78, zf - 0.21, 0.26, 0.22, 0.03, IRON); // 連結器
      for (const x of [-1, 1]) B.rod('paint', [x * 0.5, 0.92, zf + 0.05], [x * 0.42, 0.55, zf - 0.02], 0.025, DARK, 5);
    }
    _nose(B) { // 流線形の先頭。鼻先(t=0)から客室(t=1)へ断面を広げる
      const { S, H } = this, P = S.half, n = P.length - 1, z0 = -H - 0.15, len = S.cap + 0.15, T = 34, F = []; // F: 断面の細かい点
      for (let i = 0; i < n; i++) { const k = Math.max(1, Math.round(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]) / 0.24)); for (let q = 0; q < k; q++) F.push([P[i][0] + (P[i + 1][0] - P[i][0]) * q / k, P[i][1] + (P[i + 1][1] - P[i][1]) * q / k]); } F.push(P[n]);
      const w = (t) => 0.34 + 0.66 * Math.pow(1 - Math.pow(1 - t, 2.6), 0.62), h = (t) => 0.2 + 0.16 * Math.sqrt(smooth(0, 0.2, t)) + 0.26 * smooth(0.02, 0.6, t) + 0.38 * smooth(0.4, 0.82, t);
      const at = (j, t) => { const k = F.length - 1, s = j <= k ? -1 : 1, p = F[j <= k ? j : 2 * k - j], r = 1 - smooth(0.2, 0.95, t), q = (p[1] - 0.32) / 3.3, round = 1 - r * 0.42 * q * q; const e = Math.min(1, t / 0.045), v = Math.sqrt(e * (2 - e)), my = 0.72, y = 0.32 + (p[1] - 0.32) * h(t); return [s * p[0] * w(t) * round * (0.02 + 0.98 * v), my + (y - my) * (0.02 + 0.98 * v), z0 + len * t]; };
      const row = (i) => (i / T) ** 1.5; B.grid('face', T, 2 * (F.length - 1), (i, j) => { const t = row(i), k = F.length - 1, p = F[j <= k ? j : 2 * k - j]; return { p: at(j, t), uv: [0.5 - (j <= k ? -1 : 1) * this.arc(p[1]) / 2, t] }; });
      const tip = [0, 0.72, z0]; for (let j = 0; j < 2 * (F.length - 1); j++) B.tri('body', [at(j, 0), at(j + 1, 0), tip], mul(S.base, 0.9));
      const J = 2 * (F.length - 1); for (let i = 0; i < T; i++) B.quad('body', at(0, row(i)), at(0, row(i + 1)), at(J, row(i + 1)), at(J, row(i)), mul(S.base, 0.5)); // 底
      const j = F.findIndex((p) => p[1] > 3.08), q = at(j, 0.3); this.lights = { y: q[1] - 0.02, z: q[2] - 0.03, head: Math.abs(q[0]) - 0.03, tail: Math.abs(q[0]) - 0.13, big: 1 };
    }
    _roof(B, a, b, panto, top) {
      const { mode, H } = this, hsr = mode === 'hsr', tram = mode === 'tram', y = top - 0.03;
      if (!hsr) {
        for (const x of [-0.95, 0.95]) B.box('paint', x, y - 0.06, (a + b) / 2, 0.03, 0.05, b - a - 0.6, mul(ROOF, 0.7)); // 雨どい
        const l = tram ? 2.4 : 3.4, z = panto && !tram ? 1.4 : tram ? 1.8 : 0, w = 1.72; // 冷房装置
        const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, 0.24); s.lineTo(-w / 2 + 0.16, 0.36); s.lineTo(w / 2 - 0.16, 0.36); s.lineTo(w / 2, 0.24); s.lineTo(w / 2, 0); B.geo('paint', new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false }), [0.4, 0.41, 0.415], 0, y - 0.02, z - l / 2);
        for (const e of [-1, 1]) { for (let i = 0; i < 6; i++) B.box('paint', e * (w / 2 + 0.004), y + 0.11, z - l / 2 + (i + 0.5) * l / 6, 0.012, 0.13, l / 6 - 0.1, mul(GREY, 0.45)); B.geo('paint', new THREE.CylinderGeometry(0.36, 0.36, 0.02, 18), mul(GREY, 0.5), 0, y + 0.35, z + e * l * 0.24); B.geo('paint', new THREE.TorusGeometry(0.37, 0.025, 5, 18), SILVER, 0, y + 0.36, z + e * l * 0.24, Math.PI / 2); }
        for (const q of [a + 1.6, b - 1.6]) if (Math.abs(q - z) > l / 2 + 0.7 && !(panto && q < 0)) { B.box('paint', 0, y + 0.07, q, 0.7, 0.18, 0.9, mul(ROOF, 1.2)); }
      }
      if (panto) { // シングルアームのパンタグラフ
        const z = hsr ? -H + 5.2 : tram ? -1.6 : -H + 3.4, h = 5.03, bas = y + 0.28; if (hsr) for (const e of [-1, 1]) B.box('body', e * 0.98, y + 0.12, z, 0.06, 0.52, 3.6, mul(this.S.base, 0.9));
        for (const x of [-0.5, 0.5]) { B.box('paint', x, bas, z, 0.06, 0.06, 1.5, IRON); for (const q of [-0.6, 0.6]) B.geo('paint', new THREE.CylinderGeometry(0.06, 0.085, 0.24, 8), [0.33, 0.3, 0.26], x, bas - 0.15, z + q); }
        for (const q of [-0.7, 0.7]) B.box('paint', 0, bas, z + q, 1.06, 0.06, 0.06, IRON);
        const elbow = [0, bas + (h - bas) * 0.48, z + 0.95], head = [0, h - 0.09, z - 0.1]; B.rod('paint', [0, bas + 0.04, z - 0.5], elbow, 0.045, IRON, 8); B.rod('paint', [0.16, bas + 0.04, z - 0.28], [0.05, elbow[1] - 0.07, elbow[2]], 0.018, IRON, 5); for (const e of [-1, 1]) B.rod('paint', elbow, [e * 0.28, head[1], head[2]], 0.024, IRON, 6);
        for (const q of [-0.17, 0.17]) { B.box('paint', 0, h - 0.025, z - 0.1 + q, 1.1, 0.04, 0.05, [0.06, 0.055, 0.05]); for (const e of [-1, 1]) B.rod('paint', [e * 0.55, h - 0.025, z - 0.1 + q], [e * 0.82, h - 0.19, z - 0.1 + q], 0.018, IRON, 5); } for (const e of [-0.4, 0.4]) B.box('paint', e, head[1], head[2], 0.03, 0.03, 0.4, IRON);
      }
    }
    _under(B, front, rear) {
      const { H, mode, L } = this, hsr = mode === 'hsr', tram = mode === 'tram', bz = hsr ? L / 2 - 3.75 : tram ? 3.6 : L / 2 - 3.1, axle = hsr ? 1.25 : tram ? 0.9 : 1.05, R = tram ? 0.33 : 0.43, r = RA.random(21);
      const wheel = new THREE.CylinderGeometry(R, R, 0.12, 22), hub = new THREE.CylinderGeometry(R * 0.72, R * 0.72, 0.13, 16), flange = new THREE.CylinderGeometry(R + 0.025, R + 0.025, 0.025, 22), Z = Math.PI / 2;
      for (const c of [-bz, bz]) {
        for (const e of [-1, 1]) {
          const z = c + e * axle; B.rod('paint', [-0.75, R, z], [0.75, R, z], 0.08, GEAR, 8);
          for (const s of [-1, 1]) { B.geo('paint', wheel, IRON, s * 0.6, R, z, 0, 0, Z); B.geo('paint', hub, mul(GEAR, 1.5), s * 0.605, R, z, 0, 0, Z); B.geo('paint', flange, GEAR, s * 0.53, R, z, 0, 0, Z); B.box('paint', s * 0.92, R + 0.02, z, 0.2, 0.24, 0.3, GEAR); B.geo('paint', new THREE.CylinderGeometry(0.1, 0.1, 0.04, 12), mul(GREY, 1.3), s * 1.03, R + 0.02, z, 0, 0, Z); for (const q of [-0.2, 0.2]) B.geo('paint', new THREE.CylinderGeometry(0.055, 0.055, 0.22, 8), IRON, s * 0.93, R + 0.17, z + q); }
        }
        for (const s of [-1, 1]) { // 台車枠: 中央が下がった側ばりと空気ばね
          const g = new THREE.Shape(), k = axle; [[-k - 0.4, 0.26], [-k + 0.25, 0.27], [-0.5, 0.1], [0.5, 0.1], [k - 0.25, 0.27], [k + 0.4, 0.26], [k + 0.35, 0.36], [k - 0.3, 0.4], [0.45, 0.28], [-0.45, 0.28], [-k + 0.3, 0.4], [-k - 0.35, 0.36]].forEach(([p, q], i) => g[i ? 'lineTo' : 'moveTo'](p, q)); g.closePath();
          B.geo('paint', new THREE.ExtrudeGeometry(g, { depth: 0.14, bevelEnabled: false }), mul(GREY, 0.8), s * 0.92 + 0.07, R - 0.02, c, 0, -Z); B.geo('paint', new THREE.CylinderGeometry(0.27, 0.27, 0.2, 14), DARK, s * 0.9, R + 0.36, c); B.rod('paint', [s * 1.02, R + 0.12, c - 0.35], [s * 1.02, R + 0.45, c + 0.3], 0.03, SILVER, 6);
        }
        B.box('paint', 0, R + 0.12, c, 1.7, 0.2, 0.42, GEAR);
      }
      // 床下の機器箱
      if (!hsr && !tram) for (const s of [-1, 1]) { let z = -bz + 2.1; while (z < bz - 2.4) { const l = 0.7 + r() * 1.5, h = 0.38 + r() * 0.24, w = 0.75, k = 0.75 + r() * 0.5, g = mul(GREY, k); if (r() < 0.16) { B.geo('paint', new THREE.CylinderGeometry(0.21, 0.21, l, 14), g, s * 0.98, 0.7, z + l / 2, Math.PI / 2); } else { B.box('paint', s * 0.92, 0.98 - h / 2, z + l / 2, w, h, l, g); if (l > 1.1) for (let i = 0; i < 4; i++) B.box('paint', s * (0.92 + w / 2 + 0.004), 0.94 - h * (0.25 + i * 0.16), z + l / 2, 0.012, 0.022, l * 0.7, mul(g, 0.45)); B.box('paint', s * (0.92 + w / 2 + 0.01), 0.98 - h * 0.15, z + l * 0.15, 0.02, 0.05, 0.07, SILVER); } z += l + 0.12 + r() * 0.35; } }
      const B0 = -H + 0.2, B1 = H - 0.2; if (!hsr) for (const x of [-0.45, 0.45]) B.rod('paint', [x, 0.9, front ? B0 + 0.6 : B0], [x, 0.9, rear ? B1 - 0.6 : B1], 0.03, GEAR, 5);
    }
    _far(front, rear) { // 遠く用: 窓と扉は板だけ
      const { S, H, L, mode } = this, hsr = mode === 'hsr', B = new Build(), X = S.half.find((p) => p[1] === S.wall[0])[0], { a, b, W, D } = this._layout(front, rear); this._shell(B, a, b);
      const lit = this.night, glassAt = (h, s) => B.pane(lit ? 'lamp' : 'paint', s * (X + 0.012), h, lit ? [0.85, 0.8, 0.66] : [0.03, 0.04, 0.045]);
      for (const s of [-1, 1]) { B.panel('body', s * X, a, b, ...S.wall, [], (y) => this.paintAt(y), S.bands.flatMap((q) => [q[0], q[1]]).concat(1.35, 1.7, this.g ? [1.88, 1.97] : [])); for (const h of W) glassAt(h, s); for (const h of D) { if (!hsr) { B.pane('paint', s * (X + 0.006), [h[0], h[0] + 0.03, h[2], h[3]], GREY); B.pane('paint', s * (X + 0.006), [h[1] - 0.03, h[1], h[2], h[3]], GREY); } glassAt([h[0] + 0.12, h[1] - 0.12, 2, 2.85], s); } }
      for (const [on, e] of [[front, -1], [rear, 1]]) { B.turn = -e; if (on) { if (hsr) this._nose(B); else this._cap(B); } else B.box('paint', 0, 2.1, -H - 0.1, 2.5, 2.3, 0.2, mul(GREY, 0.5)); B.turn = 1; }
      const bz = L / 2 - 3.2; for (const z of [-bz, bz]) B.box('paint', 0, 0.45, z, 2.0, 0.6, 2.9, GEAR); if (!hsr) { B.box('paint', 0, 0.7, 0, 2.4, 0.55, 2 * bz - 4, mul(GREY, 0.8)); B.box('paint', 0, S.half[S.half.length - 1][1] + 0.12, 0, 1.7, 0.36, 3.4, ROOF); }
      return { parts: B.meshes(), leaves: [] };
    }
    plates(i) { // 車両番号と行き先表示器(両側)
      this.g = !!this.look && this.look.greenCars.includes(i);
      const { a, b, D } = this._layout(i === 0, i === this.cars - 1), X = this.S.half.find((p) => p[1] === this.S.wall[0])[0] + 0.007, B = new Build(), n = this.cars + 1, k = this.mode === 'hsr' ? 0.55 : 0;
      const put = (row, s, z, y, w, h) => { const v0 = 1 - (row + 1) / n, v1 = 1 - row / n, q = s > 0 ? -1 : 1, x = s * X; B.quad('plate', [x, y - h / 2, z - q * w / 2], [x, y - h / 2, z + q * w / 2], [x, y + h / 2, z + q * w / 2], [x, y + h / 2, z - q * w / 2], [1, 1, 1], null, ((c) => [[0.5 - c, v0], [0.5 + c, v0], [0.5 + c, v1], [0.5 - c, v1]])(Math.min(0.5, w / h / 16))); };
      for (const s of [-1, 1]) { const d = D[D.length > 2 ? 1 : 0]; put(0, s, d[1] + 0.36 + k * 0.4, 2.74, 0.56, 0.14); put(i + 1, s, D[D.length - 1][1] + 0.4, this.mode === 'hsr' ? 1.95 : 1.34, 0.56, 0.07 * 1.0); }
      return B.meshes();
    }
  }

  const kits = new WeakMap(); // 画面(scene)ごとに1つ
  RA.CarBody = class {
    constructor(scene, route, env) {
      let own = kits.get(scene); if (!own) kits.set(scene, own = new Map()); const id = route.mode + "|" + route.color + "|" + route.name + "|" + route.cars + JSON.stringify(route.look || null); let kit = own.get(id); if (!kit) own.set(id, kit = new Kit(route, env)); // 路線ごとに色と行先表示が違う
      this.kit = kit; this.route = route; this.cars = []; this.doors = []; this.parts = []; this.tick = 0;
      const n = route.cars, day = kit.mats.day;
      for (let i = 0; i < n; i++) {
        const front = i === 0, rear = i === n - 1, panto = n < 3 ? front : i % 3 === 1, V = kit.variant(front, rear, panto, !!route.look && route.look.greenCars.includes(i)), g = new THREE.Group(), lod = new THREE.LOD(), near = new THREE.Group(), far = new THREE.Group(), set = [];
        const add = (to, list) => { for (const [k, geo] of list) { const m = new THREE.Mesh(geo, day[k]); m.userData.kind = k; if (k === 'glass') m.renderOrder = 2; to.add(m); set.push(m); } };
        add(near, V.near.parts); add(near, kit.plates(i)); add(far, V.far.parts);
        for (const l of V.near.leaves) { const d = new THREE.Group(); add(d, l.parts); near.add(d); this.doors.push({ g: d, ...l }); }
        lod.addLevel(near, 0); lod.addLevel(far, 95, 0.08); g.add(lod);
        const shade = new THREE.Mesh(RA.shapes().flat, RA.blobMat()); shade.scale.set(4.2, 1, kit.L + 0.6); shade.position.y = -0.13; g.add(shade); // 車体の下の影
        const q = kit.lights; for (const [on, e, c] of [[front, -1, 0], [rear, 1, 1]]) if (on) for (const s of [-1, 1]) { // 前照灯と尾灯
          const x = s * (c ? q.tail : q.head), r = (q.big || 1) * (c ? 0.05 : 0.075), m = new THREE.Mesh(kit.disc || (kit.disc = new THREE.SphereGeometry(1, 12, 8)), kit['lit' + c] || (kit['lit' + c] = new THREE.MeshBasicMaterial({ color: c ? 0xff1a10 : 0xfffaf0 }))); m.scale.set(r, r, 0.03); m.position.set(x, q.y, -e * q.z); g.add(m);
          const h = new THREE.Sprite(kit.halo[c]); h.position.set(x, q.y, -e * q.z + e * 0.12); h.scale.setScalar(c ? 0.6 : 1.5); g.add(h);
        }
        scene.add(g); this.cars.push(g); this.parts.push(set);
      }
    }
    // 開き具合 0〜1。side: -1=左(省略時)、1=右。毎コマ呼ばれるので、トンネルの内外の見分けもここで少しずつ行う
    setDoors(open, side = -1) {
      for (const d of this.doors) d.g.position.z = d.s === side ? d.e * d.w * open : 0;
      const i = this.tick++ % this.cars.length, g = this.cars[i], p = g.position; if (!g.visible) return;
      const mats = this.kit.mats[this.route.terrain.height(p.x, p.z) - p.y > 8 ? 'dark' : 'day']; if (g.userData.mats !== mats) { g.userData.mats = mats; for (const m of this.parts[i]) m.material = mats[m.userData.kind]; }
    }
  };
})(window.RA = window.RA || {});
