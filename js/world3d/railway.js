// 線路まわり: 道床・レール・高架・掘割・トンネル・架線・ホーム・信号・標識。100mごとに作り、離れたら捨てる。
// 軌道の本数と位置、ホームの形は route.plan(trackplan.js)に従う。自分の列車が通る軌道が横位置 0。
// 材質と部品の形は surface.js。近くの区間だけ砕石の粒や締結装置を足す(_detail)
(function (RA) {
  const CH = 100, BEHIND = 500, RUST = [0.74, 0.62, 0.53];
  const dots = (x, w, h) => { // 点字ブロック 30cm 角
    x.fillStyle = h ? '#555' : '#d9a514'; x.fillRect(0, 0, w, w); x.strokeStyle = h ? '#111' : '#8d6c12'; x.lineWidth = 5; x.strokeRect(0, 0, w, w);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const X = (i + 0.5) * w / 5, Y = (j + 0.5) * w / 5, g = x.createRadialGradient(X - 2, Y - 3, 4, X, Y, 17); g.addColorStop(0, h ? '#fff' : '#f0c23a'); g.addColorStop(0.62, h ? '#eee' : '#dfae1f'); g.addColorStop(1, h ? '#555' : '#a98212'); x.fillStyle = g; x.beginPath(); x.arc(X, Y, 17, 0, 7); x.fill(); }
    if (!h) { const r = RA.random(4); for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(50,42,25,${r() * 0.16})`; x.fillRect(r() * w, r() * w, 1 + r() * 7, 1 + r() * 4); } }
  };
  const deck = (x, w, h) => { // 屋根の折板
    const g = x.createLinearGradient(0, 0, 0, w); for (const [p, v] of [[0, 90], [0.1, 225], [0.45, 225], [0.55, 90], [1, 90]]) { const q = h ? v : 190 + v * 0.18; g.addColorStop(p, `rgb(${q},${q},${q})`); } x.fillStyle = g; x.fillRect(0, 0, w, w);
    if (!h) { const r = RA.random(9); for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(92,78,60,${r() * 0.07})`; x.fillRect(0, r() * w, w, 1 + r() * 9); } }
  };
  const tiles = (x, w, h) => { x.fillStyle = h ? '#fff' : '#d8dcd8'; x.fillRect(0, 0, w, w); const r = RA.random(6); if (!h) for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = `rgba(90,100,95,${r() * 0.12})`; x.fillRect(i * w / 4, j * w / 4, w / 4, w / 4); } x.strokeStyle = h ? '#333' : '#9ba19d'; x.lineWidth = 3; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * w / 4, 0); x.lineTo(i * w / 4, w); x.moveTo(0, i * w / 4); x.lineTo(w, i * w / 4); x.stroke(); } };
  RA.Railway = class {
    constructor(scene, route, env, { scenery = null, skip = null } = {}) { // scenery: 他の路線を景色として描くときの、材質の借用元
      this.route = route; this.env = env; this.skip = skip; this.chunks = new Map(); this.near = new Map();
      this.open = new THREE.Group(); this.under = new THREE.Group(); scene.add(this.open, this.under);
      if (scenery) { this.m = scenery.m; this.blocks = scenery.blocks || (scenery.blocks = {}); this.signals = []; this.stationObjs = []; this._portals(); return; }
      const night = env.time === 'night', wet = env.weather === 'rain', envMap = RA.skyMap(env.time, wet), lit = night ? 0.5 : 0, P = (n, o) => RA.photo(n, { envMap, env: night ? 0.3 : 0.5, ...o });
      const plain = (color, rough, metal = 0, e = 0.7) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMap, envMapIntensity: e, side: THREE.DoubleSide });
      this.m = {
        ballast: P('ballast', { color: 0x7f776c, tint: true, wet, bump: 1.5, hue: 0.45, size: 0.95 }), slope: P('grass', { color: 0x717b5d, tint: true, wet, bump: 1.2, vary: 0.5, hue: 0.6, sat: 0.5 }), sleeper: P('concrete', { color: 0xb0a799, wet, bump: 1.2 }), stone: plain(wet ? 0x5a544d : 0x857c72, wet ? 0.45 : 0.95),
        concrete: P('formwork', { color: 0xaaa9a2, tint: true, wet, vary: 0.4 }), wall: P('formwork', { color: 0x95968f, tint: true, vary: 0.4 }), steel: P('concrete', { color: 0x5f7f8c, tint: true, rough: 0.6, vary: 0.15, bump: 0.4 }),
        rail: new THREE.MeshStandardMaterial({ color: 0x5a4031, roughness: 0.88, side: THREE.DoubleSide, vertexColors: true }), head: plain(0xc3c6c8, 0.24, 1, 1.1), headIn: plain(0xc3c6c8, 0.34, 1, 0.22), clip: plain(0x4b3a30, 0.7, 0.3), pole: P('concrete', { color: 0xa5a49d, vary: 0.2 }), zinc: plain(0x8b9396, 0.5, 0.6), paint: plain(0xb9bfbd, 0.5), insulator: plain(0x5e2f22, 0.25),
        tunnel: P('formwork', { color: 0x5b5d5b, tint: true, env: 0.05, vary: 0.5 }), slab: P('concrete', { color: 0x6d6c67, tint: true, env: 0.05, vary: 0.5 }),
        light: RA.mat(0xfff3d6, { basic: true }), black: RA.mat(0x050607, { basic: true }), wire: new THREE.LineBasicMaterial({ color: 0x33383c }),
        cloth: [0x27344a, 0x5e3434, 0x3c5442, 0x857658, 0x3a3a42, 0xb9b6ae, 0x22252b, 0x6f7f92].map((c) => new THREE.Color(c)), hairs: [0x17130f, 0x2a1d14, 0x4a4643].map((c) => new THREE.Color(c)), skin: plain(0xd2a383, 0.7, 0, 0.3), seat: plain(0x2f6296, 0.45), person: plain(0xffffff, 0.9, 0, 0.3),
      };
      const M = this.m, glow = (g) => ({ // ホームの材質。g = 照明の明るさ
        floor: P('asphalt', { color: 0x94938e, tint: true, glow: g, vary: 0.3 }), edge: P('concrete', { color: 0xbab8b0, tint: true, glow: g }), wall: P('concrete', { color: 0xb3b4ae, tint: true, glow: g }), dots: RA.pattern(0.3, dots, { rough: 0.65, bump: 3, glow: g * 0.8, envMap, env: 0.4 }), roof: RA.pattern(0.5, deck, { rough: 0.5, bump: 5, glow: g * 0.5, envMap, env: 0.5, color: 0xd5d8d5 }), hall: RA.pattern(1.2, tiles, { rough: 0.3, bump: 0.6, glow: g * 0.75, envMap, env: 0.15 }),
      });
      M.above = glow(lit); M.below = glow(0.5);
      this.signals = route.signals.map((s) => this._signal(s));
      this.stationObjs = route.all.filter((st) => !st.node).map((st) => this._stationExtras(st));
      this._signs(); this._portals();
    }
    _home(s) { return this.route.kindAt(s) === 'tunnel' ? this.under : this.open; }
    _zonesIn(a, b) { const all = this._zones(a, b); return this.skip && this.skip.open ? this.skip.open(a, b).flatMap(([x, y]) => all.map((z) => ({ kind: z.kind, a: Math.max(z.a, x), b: Math.min(z.b, y) })).filter((z) => z.b - z.a > 0.01)) : all; } // 景色の路線は、先に描いた線路と重なる所を除く
    _zones(a, b) { return this.route.zones.map((z) => ({ kind: z.kind, a: Math.max(a, z.from), b: Math.min(b, z.to) })).filter((z) => z.b - z.a > 0.01); }
    // その範囲にある軌道。同じ範囲のものをまとめて描く → [{ x, y, off: [s => 位置], real: 渡り線以外 }]
    _tracks(a, b) {
      const plan = this.route.plan, own = (s) => plan.own(s), by = new Map();
      for (const p of plan.pieces) { const x = Math.max(a, p.from), y = Math.min(b, p.to); if (y - x < 0.3) continue; const k = x.toFixed(1) + '|' + y.toFixed(1) + (p.link ? 'L' : ''); if (!by.has(k)) by.set(k, { x, y, link: !!p.link, off: [] }); by.get(k).off.push((s) => plan.pieceOffset(p, s) - own(s)); }
      return [...by.values()];
    }
    _chunk(i) {
      const a = i * CH, b = Math.min(this.route.length, a + CH), r = this.route, m = this.m, o = r.at(a), out = [], K = RA.shapes(), rnd = RA.random(i + 77);
      if (b - a < 1) return out;
      for (const z of this._zonesIn(a, b)) {
        const g = new THREE.Group(), high = z.kind === 'viaduct' || z.kind === 'bridge', under = z.kind === 'tunnel'; (under ? this.under : this.open).add(g); out.push(g);
        const rib = (p, mat, x = z.a, y = z.b, step = 10) => g.add(RA.surface(r, x, y, p, mat, o, step)), boxes = new RA.Props(r, o), cube = (mat, s, off, y, w, h, l) => boxes.add(this.cube || (this.cube = Object.assign(new THREE.BoxGeometry(1, 1, 1), { userData: { shared: true } })), mat, s, off, y, { scale: [w, h, l] });
        const E = (f) => (s) => { const e = r.extent(s); return f(e.L, e.R, s); }, T = this._tracks(z.a, z.b); // E: 両端の軌道の位置を使う断面
        if (high) {
          const mat = z.kind === 'bridge' ? m.steel : m.concrete;
          rib(E((L, R) => [[L - 2.15, -0.42, 0.8], [L - 1.65, -0.24, 1], [R + 1.65, -0.24, 1], [R + 2.15, -0.42, 0.8]]), m.ballast, z.a, z.b, 5);
          rib(E((L, R) => [[L - 3.2, -0.35, 0.8], [L - 2, -0.35, 0.85], null, [R + 2, -0.35, 0.85], [R + 3.2, -0.35, 0.8]]), m.concrete, z.a, z.b, 5);
          rib(E((L, R) => [[L - 3.2, -0.35, 0.65], [L - 3.2, 0.8], [L - 3.5, 0.8, 1.1], [L - 3.5, -1.3, 0.8], [L - 1.6, -2.1, 0.6], [R + 1.6, -2.1, 0.6], [R + 3.5, -1.3, 0.8], [R + 3.5, 0.8, 1.1], [R + 3.2, 0.8], [R + 3.2, -0.35, 0.65]]), mat, z.a, z.b, 5);
          if (z.kind === 'bridge' && z.b - z.a > 5) { // トラス
            for (const e of [-1, 1]) rib(E((L, R) => { const x = e < 0 ? L - 3.9 : R + 3.9; return [[x - 0.2, 6.6], [x + 0.2, 6.6], [x + 0.2, 7.1], [x - 0.2, 7.1], [x - 0.2, 6.6]]; }), m.steel);
            for (let s = Math.ceil(z.a / 10) * 10; s < z.b; s += 10) { const { L, R } = r.extent(s); for (const x of [L - 3.9, R + 3.9]) cube(m.zinc, s, x, 3, 0.35, 7.8, 0.35); cube(m.zinc, s, (L + R) / 2, 6.9, R - L + 7.8, 0.3, 0.3); }
          }
        } else if (under) { // トンネルは砕石のないコンクリート道床
          rib(E((L, R) => [[L - 3.2, -0.35, 0.7], [R + 3.2, -0.35, 0.7]]), m.slab, z.a, z.b, 5);
          for (const t of T) rib((s) => t.off.flatMap((f) => { const x = f(s); return [null, [x - 1.25, -0.35, 0.7], [x - 1.25, -0.16], [x - 0.6, -0.16, 0.8], [x, -0.17, 0.9], [x + 0.6, -0.16, 0.8], [x + 1.25, -0.16], [x + 1.25, -0.35, 0.7]]; }), m.slab, t.x, t.y, 5);
        } else { // 切土・盛土: 平らな路盤と、地面に届く斜面
          rib(E((L, R) => [[L - 3.7, -0.8, 0.9], [L - 2.4, -0.44, 1], [L - 1.65, -0.24, 1], [R + 1.65, -0.24, 1], [R + 2.4, -0.44, 1], [R + 3.7, -0.8, 0.9]]), m.ballast, z.a, z.b, 5);
          for (const e of [-1, 1]) rib((s) => { const w = RA.corridor(r, s), x = e < 0 ? w.l : w.r, y = e < 0 ? w.outL : w.outR, q = r.extent(s); if (e < 0 ? w.flatL : w.flatR) return [[e < 0 ? q.L - 3.5 : q.R + 3.5, -0.76, 0.75], [x, -0.85, 0.85], [y, -0.88], [y + e * 0.2, -0.9]]; return [[e < 0 ? q.L - 3.5 : q.R + 3.5, -0.76, 0.75], [x, -0.85, 0.85], [y, r.side(s, y) - 0.02], [y + e * 1.6, r.side(s, y + e * 1.6) - 0.15]]; }, m.slope, z.a, z.b, 5);
        }
        // 道床の盛り上がり(まくらぎの間まで砕石、レール際は鉄さび、中央は油で少し暗い)と、レール(さびた側面、磨かれた頭)
        const bed = [[-1.65, -0.215, 1.03], [-1.02, -0.2, 0.95], [-0.62, -0.225, RUST], [-0.45, -0.225, RUST], [-0.12, -0.215, [0.8, 0.77, 0.73]], [0.12, -0.215, [0.8, 0.77, 0.73]], [0.45, -0.225, RUST], [0.62, -0.225, RUST], [1.02, -0.2, 0.95], [1.65, -0.215, 1.03]];
        for (const t of T) {
          const rails = (s) => t.off.flatMap((f) => { const x = f(s); return [x - 0.55, x + 0.55]; });
          if (!under && !t.link) rib((s) => t.off.flatMap((f) => { const x = f(s); return [null, ...bed.map(([p, h, c]) => [x + p, h, c])]; }), m.ballast, t.x, t.y, 5);
          rib((s) => rails(s).flatMap((x) => [null, [x - 0.06, -0.152, 0.8], [x - 0.012, -0.132, 0.9], [x - 0.012, -0.045, 0.7], [x - 0.032, -0.034, 0.8], [x - 0.032, -0.008, 1.2], null, [x + 0.032, -0.008, 1.2], [x + 0.032, -0.034, 0.8], [x + 0.012, -0.045, 0.7], [x + 0.012, -0.132, 0.9], [x + 0.06, -0.152, 0.8]]), m.rail, t.x, t.y, 5);
          rib((s) => rails(s).flatMap((x) => [null, [x - 0.032, -0.008], [x - 0.022, 0], [x + 0.022, 0], [x + 0.032, -0.008]]), under ? m.headIn : m.head, t.x, t.y, 5);
          if (!under && !t.link) for (let n = Math.ceil(t.x / 0.625); n * 0.625 < t.y; n++) for (const f of t.off) boxes.add(K.sleeper, m.sleeper, n * 0.625, f(n * 0.625), 0, { tone: 0.86 + rnd() * 0.24 });
          if (!t.link) for (const e of [9, r.length - 9]) if (e >= t.x && e < t.y) for (const f of t.off) { const x = f(e); cube(m.zinc, e, x, 0.75, 2.3, 0.35, 0.3); cube(m.light, e + (e < 20 ? 0.2 : -0.2), x, 0.75, 0.5, 0.22, 0.05); for (const v of [-0.55, 0.55]) cube(m.zinc, e, x + v, 0.35, 0.15, 0.9, 0.9); } // 車止め
        }
        // 駅の範囲とそれ以外に分ける
        let from = z.a; const spans = [];
        for (const st of r.all) { const x = Math.max(z.a, st.from), y = Math.min(z.b, st.to); if (y > x) { if (x > from) spans.push([from, x, null]); spans.push([x, y, st]); from = y; } }
        if (z.b > from) spans.push([from, z.b, null]);
        for (const [x, y, st] of spans) {
          if (st) this._platform(rib, boxes, cube, z.kind, x, y, st);
          else if (under) {
            rib(E((L, R) => [[L - 3.2, -0.4, 0.6], [L - 3.2, 1.2, 0.9], [L - 3.2, 4.2], [L - 2.6, 5.1, 0.9], [L - 1.6, 5.4, 0.75], [R + 1.6, 5.4, 0.75], [R + 2.6, 5.1, 0.9], [R + 3.2, 4.2], [R + 3.2, 1.2, 0.9], [R + 3.2, -0.4, 0.6]]), m.tunnel, x, y, 5);
            rib(E((L) => [[L - 3.12, 1.5, 0.35], [L - 3.02, 1.5, 0.35], [L - 3.02, 1.62, 0.5], [L - 3.12, 1.62, 0.5], null, [L - 3.12, 1.9, 0.35], [L - 3.02, 1.9, 0.35], [L - 3.02, 2.0, 0.5], [L - 3.12, 2.0, 0.5]]), m.tunnel, x, y, 5); // ケーブル
            for (let s = Math.ceil(x / 20) * 20; s < y; s += 20) cube(m.light, s, r.extent(s).L - 3.1, 2.8, 0.1, 0.12, 1.4);
          }
        }
        if (!under) {
          if (z.kind !== 'bridge') for (let s = Math.ceil(z.a / 50) * 50; s < z.b; s += 50) {
            const { L, R } = r.extent(s); for (const x of [L - 3.05, R + 3.05]) boxes.add(K.pole, m.pole, s, x, 3, { scale: [1, 7.4, 1] });
            boxes.add(K.beam, m.zinc, s, (L + R) / 2, 6.3, { scale: [(R - L + 6.1) / 9.9, 1, 1] }); for (const t of T) if (!t.link && s >= t.x && s < t.y) for (const f of t.off) boxes.add(K.hanger, m.insulator, s, f(s), 5.45);
          }
          if (high) { const gap = z.kind === 'bridge' ? 50 : 25; for (let s = Math.ceil(z.a / gap) * gap; s < z.b; s += gap) { const y = r.at(s).d + 3; if (y > 5) { const { L, R } = r.extent(s), t = y > 25 ? 3.2 : 1.8, h = Math.ceil(y - 2); boxes.add(this._block(Math.round((R - L + 1.2) * 2) / 2, h, t), m.pole, s, (L + R) / 2, -2 - h / 2); } } }
        }
        // 架線: 吊架線は柱の間でたるみ、5mごとにトロリ線を吊る
        const p = [], W = (s, t, h) => { const q = r.at(s, t); p.push(q.x - o.x, q.y + h, q.z - o.z); }, sag = (s) => { const u = (s / 50 - Math.floor(s / 50)) * 2 - 1; return 5.32 + 0.68 * u * u; };
        for (const t of T) if (!t.link) for (const f of t.off) for (let s = t.x; s < t.y; s += 5) { const e = Math.min(t.y, s + 5), x = f(s), y = f(e); W(s, x, under ? 5 : 5.1); W(e, y, under ? 5 : 5.1); if (!under) { W(s, x, sag(s)); W(e, y, sag(e)); W(s, x, sag(s)); W(s, x, 5.1); } }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const l = new THREE.LineSegments(geo, m.wire); l.position.set(o.x, 0, o.z); g.add(l);
        for (const q of boxes.flush(g)) if (q.geometry === K.sleeper) { const far = this._twin(q, K.sleeperFar); g.add(far); g.userData.lod = [q, far]; }
      }
      return out;
    }
    _twin(q, geo) { // 配置と色を共有する、形だけ違う遠く用
      const f = new THREE.InstancedMesh(geo, q.material, q.count); f.instanceMatrix = q.instanceMatrix; f.instanceColor = q.instanceColor; f.position.copy(q.position); f.computeBoundingSphere(); return f;
    }
    _block(a, b, c) { const k = [a, b, c].join(), all = this.blocks || (this.blocks = {}); if (!all[k]) { all[k] = RA.block(a, b, c, 2.71); all[k].userData.shared = true; } return all[k]; }
    // ホームの面。t=面する軌道の位置, dir=軌道から見たホームの向き(-1左, 1右), wall=外側(片面だけのホーム)
    _faces(st) {
      const out = []; for (const p of this.route.platforms(st)) { if (p.right !== null) out.push({ t: p.r + 1.62, dir: -1, wall: p.left === null }); if (p.left !== null) out.push({ t: p.l - 1.62, dir: 1, wall: p.right === null }); }
      return out.map((f) => ({ ...f, q: (v) => f.t + f.dir * v }));
    }
    _platform(rib, boxes, cube, kind, x, y, st) { // x〜y の範囲のホーム
      const m = this.m, K = RA.shapes(), under = kind === 'tunnel', high = kind === 'viaduct' || kind === 'bridge', M = under ? m.below : m.above, F = this._faces(st), each = (f, only = F) => () => only.flatMap((q) => [null, ...f(q.q, q)]), wall = F.filter((f) => f.wall), isle = F.filter((f) => !f.wall);
      rib(each((q) => [[q(1.95), -0.6, 0.3], [q(1.95), 0.72, 0.45], [q(1.64), 0.78, 0.55], [q(1.64), 1.02, 0.95], [q(1.62), 1.05, 1.05], [q(1.98), 1.05, 1.05]]), M.edge, x, y); // 側面と笠石
      rib(each((q) => [[q(1.98), 1.05, 0.95], [q(2.3), 1.05, 1]]), M.floor, x, y); rib(each((q) => [[q(2.3), 1.05], [q(2.6), 1.05]]), M.dots, x, y);
      rib(each((q, f) => (f.wall ? [[q(2.6), 1.05, 1], [q(3.6), 1.05, 0.98], [q(5.2), 1.05, 0.86], [q(under ? 6.8 : 6.2), 1.05, 0.62]] : [[q(2.6), 1.05, 1], [q(4.2), 1.05, 0.98], [q(5.62), 1.05, 0.94]])), M.floor, x, y);
      if (!under) {
        if (wall.length) rib(each((q) => [[q(6.2), 1.05, 0.6], [q(6.2), 1.5, 0.92], [q(6.2), 2.3, 1], [q(6.3), 2.3, 1.1], [q(6.3), high ? -1.2 : -0.85, 0.8]], wall), M.wall, x, y);
        rib(each((q, f) => (f.wall ? [[q(1.9), 4.42], [q(1.9), 4.62], [q(4.2), 4.34], [q(6.6), 4.72], [q(6.6), 4.5]] : [[q(1.9), 4.5], [q(1.9), 4.7], [q(5.62), 4.34]])), M.roof, x, y);
        rib(each((q, f) => (f.wall ? [3, 5.4] : [3, 4.9]).flatMap((v) => [null, [q(v), 4.46], [q(v), 4.3], [q(v + 0.1), 4.3], [q(v + 0.1), 4.46]])), m.steel, x, y);
      } else {
        const e = this.route.extent(st.c), A = Math.min(e.L - 3.2, ...wall.map((f) => f.q(6.8))), B = Math.max(e.R + 3.2, ...wall.map((f) => f.q(6.8)));
        rib(() => [[A, -0.4, 0.5], [A, 1.05, 0.7], [A, 5.2], null, [B, 5.2], [B, 1.05, 0.7], [B, -0.4, 0.5]], M.hall, x, y); rib(() => [[A, 5.2, 0.8], [e.L - 1.8, 5.2, 0.9], [e.L - 1.4, 5.6, 0.4], [e.R + 1.4, 5.6, 0.4], [e.R + 1.8, 5.2, 0.9], [B, 5.2, 0.8]], M.wall, x, y);
        for (const s of [st.from, st.to]) if (s >= x && s <= y) for (const [p, q] of [[A, e.L - 3.2], [e.R + 3.2, B]]) if (q - p > 0.3) boxes.add(this._block(Math.round((q - p) * 10) / 10, 6, 0.3), m.pole, s, (p + q) / 2, 2.5); // ホーム端の壁
      }
      for (const f of F) {
        const q = f.q, turn = f.dir < 0 ? Math.PI : 0, col = f.wall ? 4.6 : 5.62;
        for (let s = Math.ceil(x / 5) * 5; s < y; s += 5) {
          if (!under) cube(m.paint, s, q(f.wall ? 4.25 : 3.77), 4.24, f.wall ? 4.5 : 3.7, 0.14, 0.1);
          if (s % 10 === 0) { cube(m.light, s, q(3.4), under ? 4.95 : 4.1, 0.14, 0.05, 2.4); cube(m.paint, s, q(3.4), under ? 5.02 : 4.16, 0.24, 0.08, 2.5); if (f.wall || f.dir < 0) { boxes.add(K.column, m.paint, s, q(col), under ? 3.12 : 2.65, { scale: [1, under ? 4.15 : 3.2, 1] }); boxes.add(K.flat, RA.blobMat(), s, q(col), 1.06, { scale: [0.7, 1, 0.7] }); } }
          if (s % 40 === 15) { const v = f.wall ? 5.6 : 5.1; boxes.add(K.bench, m.seat, s, q(v), 1.05, { turn }); boxes.add(K.benchLeg, m.zinc, s, q(v), 1.05, { turn }); boxes.add(K.flat, RA.blobMat(), s, q(v), 1.06, { scale: [1.1, 1, 3] }); }
        }
      }
    }
    _detail(i, groups) { // 近い区間だけ: 砕石の粒とレールの締結装置(自分の軌道と、その両隣まで)
      const a = i * CH, b = Math.min(this.route.length, a + CH), r = this.route, o = r.at(a), K = RA.shapes(), rnd = RA.random(i + 5), out = [];
      this._zonesIn(a, b).forEach((z, k) => {
        const p = new RA.Props(r, o), under = z.kind === 'tunnel', len = z.b - z.a, T = this._tracks(z.a, z.b).filter((t) => !t.link), lanes = (s) => T.flatMap((t) => (s >= t.x && s < t.y ? t.off.map((f) => f(s)) : [])).filter((x) => Math.abs(x) < 6);
        for (let n = Math.ceil(z.a / 0.625); n * 0.625 < z.b; n++) for (const x of lanes(n * 0.625)) p.add(K.clips, this.m.clip, n * 0.625, x, 0);
        if (!under) for (let n = 0; n < len * 26; n++) {
          const s = z.a + rnd() * len, L = lanes(s); if (!L.length) continue; const lo = Math.min(...L) - 1.75, hi = Math.max(...L) + 1.75, x = lo + rnd() * (hi - lo), c = Math.min(...L.map((q) => Math.abs(x - q))), q = 0.022 + rnd() * 0.024, on = Math.abs(s / 0.625 - Math.round(s / 0.625)) < 0.2 && c < 1.02;
          if (on || Math.abs(c - 0.55) < 0.12) continue; p.add(K.stone, this.m.stone, s, x, c < 0.9 ? -0.215 : c > 1.65 ? -0.25 : -0.195, { scale: [q, q, q], turn: rnd() * 6, roll: rnd() * 6, tone: 0.62 + rnd() * 0.62 });
        }
        if (groups[k]) out.push(...p.flush(groups[k]));
      });
      return out;
    }
    _place(obj, s, off, y, turn = 0) { const p = this.route.at(s, off); obj.position.set(p.x, p.y + y, p.z); obj.rotation.y = -p.h + turn; this._home(s).add(obj); return obj; }
    _signal(sig) {
      const g = new THREE.Group(), box = (mat, x, y, z, a, b, c) => { const q = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), mat); q.position.set(x, y, z); g.add(q); return q; };
      box(this.m.pole, 0, 2, 0, 0.14, 4.4, 0.14); box(this.m.black, 0, 4, 0, 0.55, 1.9, 0.2);
      const lamps = [0xffb300, 0xff2a1a, 0x18e07a, 0xffb300].map((c, i) => { // 上から 黄・赤・緑・黄
        const q = new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), new THREE.MeshBasicMaterial({ color: c })); q.position.set(0, 4.66 - i * 0.44, 0.11); g.add(q); return { mat: q.material, on: new THREE.Color(c) };
      });
      this._place(g, sig.s, this.route.extent(sig.s).L < -1 ? -1.9 : -2.75, 0);
      return { lamps, last: -1 };
    }
    _signs() {
      let prev = this.route.spec.maxKmh;
      for (const l of this.route.limits.slice(1)) {
        const down = l.kmh < prev; prev = l.kmh;
        const b = RA.board(0.9, 0.9, (x, w, h) => { x.fillStyle = down ? '#ffd400' : '#fff'; x.fillRect(0, 0, w, h); x.strokeStyle = '#111'; x.lineWidth = 20; x.strokeRect(10, 10, w - 20, h - 20); x.fillStyle = '#111'; x.font = 'bold 250px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(l.kmh, w / 2, h / 2 + 12, w - 60); });
        this._place(b, l.s, this.route.extent(l.s).L < -1 ? -1.9 : -2.7, 2.6);
      }
    }
    _stationExtras(st) {
      const g = new THREE.Group(), r = this.route, home = this._home(st.c); home.add(g);
      const all = r.all, F = this._faces(st), mine = Math.max(0, F.findIndex((f) => Math.abs(f.t) < 0.1)), sign = () => RA.board(3.6, 1.2, (x, w, h) => {
        x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = r.color; x.fillRect(0, h * 0.66, w, h * 0.12); x.fillStyle = '#17232e'; x.textAlign = 'center';
        x.font = 'bold 74px "BIZ UDPGothic",sans-serif'; x.fillText(st.name, w / 2, h * 0.5, w * 0.9); x.font = '24px "BIZ UDPGothic",sans-serif';
        const near = (k) => { let i = st.i + k; while (all[i] && all[i].node) i += k; return all[i]; }, L = near(-1), N = near(1); if (L) { x.textAlign = 'left'; x.fillText('← ' + L.name, 14, h * 0.94, w * 0.45); }
        if (N) { x.textAlign = 'right'; x.fillText(N.name + ' →', w - 14, h * 0.94, w * 0.45); }
      });
      for (let s = st.from + 25; s < st.to; s += 50) for (const f of F) {
        const side = f.dir, p = r.at(s, f.q(f.wall ? 6 : 5.55)), b = sign(); b.position.set(p.x, p.y + 2.6, p.z); b.rotation.y = -p.h + (side < 0 ? Math.PI / 2 : -Math.PI / 2); g.add(b);
      }
      const mark = RA.board(0.5, 0.5, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#c8102e'; x.font = 'bold 330px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(r.cars, w / 2, h / 2 + 20, w - 40); });
      const mp = r.at(st.s + 1.5, F[mine] && F[mine].dir > 0 ? 2 : -2); mark.position.set(mp.x, mp.y + 2.1, mp.z); mark.rotation.y = -mp.h; g.add(mark);
      // 待っている乗客(手前のホームは乗車すると減る)
      const rnd = RA.random(st.i + 3), n = Math.min(70, Math.round((st.to - st.from) / 3)), K = RA.shapes(), M = this.m, d = new THREE.Object3D(), o = r.at(st.c), pick = (a) => a[Math.floor(rnd() * a.length)];
      const people = (st.pass ? [] : F).map((f) => {
        const side = f.dir;
        const parts = [[K.legs, M.person], [K.torso, M.person], [K.head, M.skin], [K.hair, M.person], [K.flat, RA.blobMat()]].map(([a, m]) => new THREE.InstancedMesh(a, m, n));
        for (let i = 0; i < n; i++) {
          const v = 2.9 + rnd() * 2.2, p = r.at(st.from + 6 + rnd() * (st.to - st.from - 12), f.q(v)), k = 0.92 + rnd() * 0.15;
          d.position.set(p.x - o.x, p.y + 1.05, p.z - o.z); d.rotation.y = -p.h + (side < 0 ? 1 : -1) * Math.PI / 2 + (rnd() - 0.5) * 1.6; d.scale.setScalar(k); d.updateMatrix(); // 線路の方を向く
          parts.slice(0, 4).forEach((q) => q.setMatrixAt(i, d.matrix)); parts[0].setColorAt(i, pick(M.cloth.slice(4))); parts[1].setColorAt(i, pick(M.cloth)); parts[3].setColorAt(i, pick(M.hairs));
          d.position.y += 0.012; d.scale.set(0.8, 1, 0.8); d.updateMatrix(); parts[4].setMatrixAt(i, d.matrix);
        }
        const far = [K.legsFar, K.torsoFar, K.headFar].map((a, i) => this._twin(parts[i], a)), all = [...parts, ...far]; for (const q of all) { q.position.set(o.x, 0, o.z); q.computeBoundingSphere(); g.add(q); }
        return { set: (k) => { const c = Math.round(n * k); for (const q of all) q.count = c; }, lod: (dist) => { for (const q of parts) q.visible = dist < 90; for (const q of far) q.visible = dist >= 90 && dist < 600; } };
      });
      return { st, g, people, mine };
    }
    _portals() { // 坑門
      const Z = this.route.zones, r = this.route;
      Z.forEach((z, i) => {
        if (z.kind !== 'tunnel') return;
        for (const s of [i > 0 ? z.from : null, i < Z.length - 1 ? z.to : null]) if (s !== null && !(this.skip && this.skip(Math.floor(s / CH) * CH, Math.min(r.length, Math.floor(s / CH) * CH + CH)))) { // 線路を省く所には坑門も出さない
          const o = r.at(s), b = new RA.Props(r, o), top = Math.ceil(Math.max(7, 1.2 - o.d)), add = (w, h, l, c, y) => b.add(this._block(w, h, l), this.m.pole, s, c, y), g = new THREE.Group();
          const { L, R } = r.extent(s), W = Math.round((R - L + 6.6) * 10) / 10, C = (L + R) / 2; for (const c of [L - 9.2, R + 9.2]) add(12, top + 2, 0.8, c, top / 2 - 1);
          add(W, top - 5.4, 0.8, C, (5.4 + top) / 2); add(W + 26, 0.35, 1.3, C, top + 0.15);
          b.flush(g); this.open.add(g);
        }
      });
    }
    _drop(g) { g.traverse((m) => { if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); }); if (g.parent) g.parent.remove(g); }
    // 景色の路線: p から far 以内の区間を、近い順に作る。環状線などで同じ路線が2か所を通っても、両方が見える
    around(p, far) {
      const r = this.route, want = []; for (let i = 0; i * CH < r.length; i++) { const q = r.pts[Math.min(r.pts.length - 1, i * CH / 5 + CH / 10)], d = Math.hypot(q.x - p.x, q.z - p.z); if (d < far) want.push([d, i]); }
      want.sort((a, b) => a[0] - b[0]); const keep = new Set(want.map((w) => w[1])); let made = 0;
      for (const [i, gs] of this.chunks) if (!keep.has(i)) { gs.forEach((g) => this._drop(g)); this.chunks.delete(i); }
      for (const [d, i] of want) { if (!this.chunks.has(i)) { if (made >= 3) continue; const gs = this._chunk(i); this.chunks.set(i, gs); if (gs.length) made++; } for (const g of this.chunks.get(i)) if (g.userData.lod) { g.userData.lod[0].visible = d < 180; g.userData.lod[1].visible = d >= 180; } }
    }
    update(sim, focus, ahead = RA.range.rail, behind = BEHIND) {
      const a = Math.max(0, Math.floor((focus - behind) / CH)), b = Math.min(Math.ceil(this.route.length / CH) - 1, Math.floor((focus + ahead) / CH));
      for (const [i, gs] of this.chunks) if (i < a || i > b) { gs.forEach((g) => this._drop(g)); this.chunks.delete(i); this.near.delete(i); }
      let made = 0;
      for (let i = Math.max(a, Math.floor(focus / CH)); i <= b && made < 2; i++) if (!this.chunks.has(i)) { this.chunks.set(i, this._chunk(i)); made++; }
      for (let i = Math.floor(focus / CH); i >= a && made < 3; i--) if (!this.chunks.has(i)) { this.chunks.set(i, this._chunk(i)); made++; }
      for (const [i, gs] of this.chunks) { const near = focus > i * CH - 130 && focus < (i + 1) * CH + 130; for (const g of gs) if (g.userData.lod) { g.userData.lod[0].visible = near; g.userData.lod[1].visible = !near; } }
      if (sim) for (const i of [Math.floor(focus / CH), Math.floor((focus + 70) / CH)]) if (this.chunks.has(i) && !this.near.has(i)) this.near.set(i, this._detail(i, this.chunks.get(i)));
      for (const [i, list] of this.near) { const on = focus > i * CH - 90 && focus < (i + 1) * CH + 60; for (const m of list) m.visible = on; }
      if (!sim) return;
      sim.signalling.signals.forEach((s, i) => {
        const g = this.signals[i]; if (g.last === s.aspect) return; g.last = s.aspect;
        const lit = [[1], [3], [2, 3], [2]][s.aspect]; g.lamps.forEach((l, k) => l.mat.color.copy(l.on).multiplyScalar(lit.includes(k) ? 1 : 0.1));
      });
      this.stationObjs.forEach((x) => { x.g.visible = Math.abs(x.st.c - focus) < Math.max(1500, ahead - 200); const away = Math.max(0, x.st.from - focus, focus - x.st.to); for (const p of x.people) p.lod(away); const stop = sim.service.stops[x.st.index]; if (stop && x.people[x.mine]) x.people[x.mine].set(stop.waiting); });
    }
  };
})(window.RA = window.RA || {});
