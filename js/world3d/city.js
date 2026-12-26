// 沿線の街。建物は場所ごとに良い方のデータを使う: PLATEAU(国内の対応地域、屋根の形つき)があればそれ、
// なければ OpenStreetMap。PLATEAU の範囲内でも抜けている建物は OpenStreetMap で補う。列車の近くだけ表示する。
(function (RA) {
  const CELL = 300, FINE = 1400, GRID = 4; // GRID は plateau-worker.js と同じ値

  RA.CityLayer = class {
    constructor(scene, route, env, src, renderer) {
      const route0 = route;
      this.route = route; this.env = env; this.src = src; // タイルは ground.js と共用
      this.group = new THREE.Group(); scene.add(this.group);
      this.cells = new Map(); this.tiles = new Map(); this.covered = new Map(); this.leaving = [];
      this.lead = RA.clamp(route.spec.maxKmh / 3.6 * 70, 1500, 4000); // PLATEAU を先読みする距離(最高速度で約70秒ぶん)
      this.hash = new Map(); // 線路に近い場所(建物を置かない)
      for (const [route, S] of [route0, ...(route0.neighbors || [])].map((r) => [r, r.all])) for (let s = 0; s <= route.length; s += 5) {
        const e = route.extent(s), p = route.at(s, (e.l + e.r) / 2), wide = (e.r - e.l) / 2;
        const kind = route.kindAt(s); if (kind === "tunnel" && p.d < -13) continue; // 浅いトンネルでは、建物の基礎が中へ出ないように上も空ける
        const slope = kind === "cut" || kind === "ground" ? Math.min(14, Math.abs(p.d) * 1.4) : 0, r = wide + (S.some((x) => s > x.from - 5 && s < x.to + 5) ? 5.6 : 5.3) + slope, k = Math.floor(p.x / 20) + ',' + Math.floor(p.z / 20);
        if (!this.hash.has(k)) this.hash.set(k, []);
        this.hash.get(k).push(p.x, p.z, r * r); this.reach = Math.max(this.reach || 0, r);
      }
      for (const q of route0.sites || []) { const k = Math.floor(q.x / 20) + "," + Math.floor(q.z / 20); if (!this.hash.has(k)) this.hash.set(k, []); this.hash.get(k).push(q.x, q.z, 49); } // 駅舎の敷地

      this.facades = new RA.Facades(env, renderer);
      this.plateau = new RA.PlateauSource(route.proj, (t, d) => this._addPlateau(t, d), (t) => this._dropPlateau(t), this.facades.photos, this.facades.bc1, Array.from({ length: Math.ceil(route.length / 50) + 1 }, (_, i) => route.at(Math.min(route.length, i * 50))));
      this.roof = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    }
    _nearTrack(x, z) {
      const a = Math.floor(x / 20), b = Math.floor(z / 20);
      const n = Math.ceil((this.reach || 20) / 20); for (let i = a - n; i <= a + n; i++) for (let j = b - n; j <= b + n; j++) {
        const l = this.hash.get(i + ',' + j);
        if (l) for (let k = 0; k < l.length; k += 3) if ((l[k] - x) ** 2 + (l[k + 1] - z) ** 2 < l[k + 2]) return true;
      }
      return false;
    }
    _blocked(ring) {
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length], n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 8) || 1;
        for (let k = 0; k < n; k++) if (this._nearTrack(p.x + (q.x - p.x) * k / n, p.z + (q.z - p.z) * k / n)) return true;
      }
      return false;
    }
    // --- PLATEAU の建物 ---
    _addPlateau(t, d) {
      const T = this.route.terrain, keep = [], cells = [];
      for (const b of d.list) {
        let hit = false;
        for (let k = b.c0; k < b.c1 && !hit; k++) hit = this._nearTrack((d.cells[k * 2] + 0.5) * GRID, (d.cells[k * 2 + 1] + 0.5) * GRID);
        if (hit || b.h < 1.5) continue;
        for (let k = b.c0 * 2; k < b.c1 * 2; k++) cells.push(d.cells[k]); // ここは PLATEAU が受け持つ。線路にかかる建物や低すぎる建物は置かないので、その場所は数えず、OpenStreetMap の建物を残す
        // 高さの基準が標高データと違うので、建物ごとに今の地形へ載せ直す(斜面では低い側に合わせる)
        const mid = T.height((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2), low = Math.min(mid, T.height(b.x0, b.z0), T.height(b.x1, b.z0), T.height(b.x0, b.z1), T.height(b.x1, b.z1));
        b.dy = Math.max(low, mid - 4) - b.y0 - 0.4; b.look = this.facades.pick(b.h, b.area, Math.abs(Math.round(b.x0 * 7 + b.z0 * 13))); keep.push(b);
      }
      // 材質ごと(外壁の種類、最後が写真)に三角形を並べ直して、1タイルを1つの形にまとめる
      const kinds = this.facades.styles.length, runs = Array.from({ length: kinds + 1 }, () => []);
      for (const b of keep) { const end = b.start + b.count; if (b.photo > b.start) runs[b.look.style].push([b, b.start, b.photo]); if (end > b.photo) runs[kinds].push([b, b.photo, end]); }
      const n = keep.reduce((a, b) => a + b.count, 0);
      if (n) {
        const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2); let at = 0;
        runs.forEach((list, m) => {
          const first = at;
          for (const [b, i0, i1] of list) {
            nor.set(d.nor.subarray(i0 * 3, i1 * 3), at * 3); uv.set(d.uv.subarray(i0 * 2, i1 * 2), at * 2);
            for (let i = i0; i < i1; i++, at++) {
              const y = d.pos[i * 3 + 1], f = d.face[(i / 3) | 0], c = f === 0 ? b.look.wall : b.look.roof, e = f === 0 ? 0.72 + 0.28 * Math.min(1, (y - b.y0) / 12) : 1; // 壁の足もとを少し暗く
              pos[at * 3] = d.pos[i * 3]; pos[at * 3 + 1] = y + b.dy; pos[at * 3 + 2] = d.pos[i * 3 + 2];
              col[at * 3] = f === 2 ? 1 : c.r * e; col[at * 3 + 1] = f === 2 ? 1 : c.g * e; col[at * 3 + 2] = f === 2 ? 1 : c.b * e;
            }
          }
          if (at > first) geo.addGroup(first, at - first, m);
        });
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        if (d.bitmap || d.mips) {
          const x = d.mips ? new THREE.CompressedTexture(d.mips, d.mips[0].width, d.mips[0].height, THREE.RGB_S3TC_DXT1_Format) : new THREE.Texture(d.bitmap); if (d.mips) { x.minFilter = THREE.LinearMipmapLinearFilter; x.magFilter = THREE.LinearFilter; }
          x.flipY = false; x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; x.needsUpdate = true; t.photo = this.facades.photo(x); }
        t.mesh = new THREE.Mesh(geo, [...this.facades.mats, t.photo || this.facades.roof]); t.mesh.position.set(d.ox, 0, d.oz); this.group.add(t.mesh);
      } else if (d.bitmap) d.bitmap.close();
      t.cells = new Int32Array(cells);
      for (let k = 0; k < cells.length; k += 2) { const q = cells[k] + ',' + cells[k + 1]; this.covered.set(q, (this.covered.get(q) || 0) + 1); }
      this._touch(t);
    }
    _dropPlateau(t) { // 見た目は、代わりの OpenStreetMap の建物ができてから消す(_leave)
      if (t.mesh) { this.leaving.push({ mesh: t.mesh, photo: t.photo, x0: t.x0, x1: t.x1, z0: t.z0, z1: t.z1 }); t.mesh = t.photo = null; }
      const c = t.cells || []; for (let k = 0; k < c.length; k += 2) { const q = c[k] + ',' + c[k + 1], v = this.covered.get(q) - 1; if (v > 0) this.covered.set(q, v); else this.covered.delete(q); }
      t.cells = null; this._touch(t);
    }
    _leave() {
      this.leaving = this.leaving.filter((t) => {
        for (const c of this.cells.values()) if (c.mesh && c.dirty && this._over(c, t)) return true;
        this.group.remove(t.mesh); t.mesh.geometry.dispose(); if (t.photo) { if (t.photo.map.image.close) t.photo.map.image.close(); t.photo.map.dispose(); t.photo.dispose(); }
        return false;
      });
    }
    _over(c, t) { return c.x + CELL / 2 + 60 > t.x0 && c.x - CELL / 2 - 60 < t.x1 && c.z + CELL / 2 + 60 > t.z0 && c.z - CELL / 2 - 60 < t.z1; }
    _touch(t) { // このタイルに重なるマスの OpenStreetMap の建物を、少し待ってから組み直す
      const now = performance.now(); for (const c of this.cells.values()) if (c.mesh && this._over(c, t)) { c.dirty = true; c.touched = now; }
    }
    // s から先の線路上の点(100m おき)
    _ahead(s) { const out = [], r = this.route; for (let d = 0; d <= this.lead && (d === 0 || s + d <= r.length); d += 100) out.push(r.at(Math.min(r.length, s + d))); return out; }
    _isCovered(ring) { // PLATEAU の建物とほぼ重なっているか(中心と、中心と角の中間で調べる)
      if (!this.covered.size) return false;
      let x = 0, z = 0; for (const p of ring) { x += p.x; z += p.z; } x /= ring.length; z /= ring.length;
      const at = (a, b) => this.covered.has(Math.floor(a / GRID) + ',' + Math.floor(b / GRID)); let n = 1, hit = at(x, z) ? 1 : 0;
      for (const p of ring) { n++; if (at((x + p.x) / 2, (z + p.z) / 2)) hit++; }
      return hit / n >= 0.34;
    }
    update(p, s) { // p: 先頭の位置、s: その線路上の距離
      const far = RA.rangeFor(this.env), NEAR = far.city;
      this.plateau.update(this._ahead(s), 100, NEAR + 300); if (this.leaving.length) this._leave(); // 通り過ぎた PLATEAU の建物は、街を描く範囲の外に出るまで残す
      for (const key of this.src.keysAround(p, Math.max(1500, far.ground))) if (!this.tiles.has(key)) {
        this.tiles.set(key, null);
        this.src.load(key).then((t) => { if (this.dead) return; this.tiles.set(key, t || false); if (t) this._addTile(t, key); });
      }
      // 近いマスを1フレームに1つずつ組み立て、離れたら捨てる
      const now = performance.now(), redo = now - (this.redone || 0) > 150; let best = null, bd = NEAR; // 差し替えの作り直しは間隔をあけ、動きを止めない
      for (const c of this.cells.values()) {
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (c.mesh && d > NEAR + 250) { RA.disposeGroup(c.mesh); c.mesh = null; }
        if ((!c.mesh || (c.low && d < FINE) || (c.dirty && redo && now - (c.touched || 0) > 700)) && d < bd) { bd = d; best = c; }
      }
      if (best && bd > FINE && (this.tick = (this.tick || 0) + 1) % 3) best = null; // 遠い所は3コマに1回だけ作り、動きを止めない
      this.made = !!best; if (best) { if (best.mesh) this.redone = now; if (best.mesh) RA.disposeGroup(best.mesh); best.low = bd > FINE + 100; best.mesh = this._buildCell(best); best.dirty = false; this.group.add(best.mesh); }
    }
    // 点 p から R 以内で、読み込みと組み立てが済んだ数 [済み, 全体]
    progress(p, R) {
      const keys = this.src.keysAround(p, R), cells = [...this.cells.values()].filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < R);
      return [keys.filter((k) => this.tiles.get(k) || this.tiles.get(k) === false).length + cells.filter((c) => c.mesh).length, keys.length + cells.length];
    }
    _addTile(t, key) {
      for (const b of t.buildings) {
        const q = b.ring[0], i = Math.floor(q.x / CELL), j = Math.floor(q.z / CELL), k = i + ',' + j;
        if (!this.cells.has(k)) this.cells.set(k, { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, list: [], mesh: null });
        const c = this.cells.get(k); c.list.push(b); c.dirty = !!c.mesh;
      }
    }
    _buildCell(c) {
      const w = this.facades.styles.map(() => ({ p: [], n: [], c: [], u: [] })), r = { p: [], n: [], c: [] };
      c.list.forEach((b) => {
        let ring = b.ring;
        const f = ring[0], l = ring[ring.length - 1];
        if (Math.hypot(f.x - l.x, f.z - l.z) < 0.05) ring = ring.slice(0, -1);
        if (ring.length < 3 || (c.low ? ring.some((p) => this._nearTrack(p.x, p.z)) : this._blocked(ring)) || this._isCovered(ring)) return;
        let A = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; A += p.x * q.z - q.x * p.z; });
        if (c.low && Math.abs(A) < 160 && b.h < 9) return; // 遠くの小さな家は省く(80平方m未満)
        if (A < 0) ring = [...ring].reverse();
        const seed = Math.abs(Math.round(f.x * 7 + f.z * 13)), look = this.facades.pick(b.h - b.min, Math.abs(A) / 2, seed), col = look.wall, top = look.roof;
        const gy = this.route.terrain.height(f.x, f.z), y0 = gy + (b.min || -5), y1 = gy + b.h, u0 = seed % 8; let run = 0;
        const W = c.low ? r : w[look.style]; // 遠い所は外壁の絵を貼らず、色だけで1つにまとめる(描く回数を減らす)
        ring.forEach((p, i) => {
          const q = ring[(i + 1) % ring.length], dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz) || 1, nx = dz / L, nz = -dx / L;
          const ax = p.x - c.x, az = p.z - c.z, bx = q.x - c.x, bz = q.z - c.z, ua = u0 + Math.round(run / 3) / 4, ub = ua + Math.max(1, Math.round(L / 3)) / 4, va = (y0 - gy) / 13.2, vb = Math.max(1, Math.round(b.h / 3.3)) / 4;
          run += L;
          W.p.push(ax, y0, az, bx, y1, bz, bx, y0, bz, ax, y0, az, ax, y1, az, bx, y1, bz);
          if (W.u) W.u.push(ua, va, ub, vb, ub, va, ua, va, ua, vb, ub, vb);
          const lo = b.min ? 1 : 0.72; for (const e of [lo, 1, lo, lo, 1, 1]) { W.n.push(nx, 0, nz); W.c.push(col.r * e, col.g * e, col.b * e); } // 足もとを少し暗く
        });
        const v = ring.map((p) => new THREE.Vector2(p.x - c.x, p.z - c.z));
        // 表が上を向く順に並べる(逆だと裏から見ることになり、光が当たらず黒くなる)
        for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(v, [])) for (const i of [i2, i1, i0]) { r.p.push(v[i].x, y1, v[i].y); r.n.push(0, 1, 0); r.c.push(top.r, top.g, top.b); }
      });
      const g = new THREE.Group(), mk = (d, mat) => {
        if (!d.p.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(d.c, 3));
        if (d.u) geo.setAttribute('uv', new THREE.Float32BufferAttribute(d.u, 2));
        g.add(new THREE.Mesh(geo, mat));
      };
      w.forEach((d, i) => mk(d, this.facades.mats[i])); mk(r, this.facades.roof); g.position.set(c.x, 0, c.z);
      return g;
    }
    dispose() { this.dead = true; this.plateau.dispose(); }
  };
})(window.RA = window.RA || {});
