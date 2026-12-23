// 地面。近くは400m角のマスに標高の形をつけ、国内は航空写真、海外は道路・水面・緑地を描いた絵を貼る。遠くは粗い山並み。
// 線路が地面を通る所(切土・盛土)は絵の透明部分として切り抜き、斜面は railway.js が作る。
(function (RA) {
  const CELL = 400, N = 32, PX = 512, FINE = 1400, FAR = 24000;
  RA.GroundLayer = class {
    constructor(scene, route, env, src) {
      this.photo = new RA.PhotoSource(route.proj); this.tone = { day: 0.72, dusk: 0.95, night: 1.3 }[env.time]; // 写真の明るさ(写真は明るい日に撮ったものなので、昼は抑える)
      // 線路のすぐ近くのマスは細かい写真を使う
      this.close = new Set(); for (let i = 0; i < route.pts.length; i += 8) for (const a of [-260, 0, 260]) for (const b of [-260, 0, 260]) this.close.add(Math.floor((route.pts[i].x + a) / CELL) + ',' + Math.floor((route.pts[i].z + b) / CELL));
      this.env = env; this.reach = 1500; this.route = route; this.src = src; this.cells = new Map();
      this.group = new THREE.Group(); scene.add(this.group);
      this.tree = this._treeGeometry(1); this.treeLow = this._treeGeometry(0); // 近くの木 / 遠くの木(面の数が約1/4)
      this.treeMat = this._treeMaterial();
      this.farMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const rural = this._rural = new THREE.Color(0x5f7a4a), town = this._town = new THREE.Color(0x98a08c); void rural; void town;
      this.tracks = []; this.addTrack(route);
    }
    // 地面を切り抜く線路を足す。ほかの路線の分も切り抜かないと、線路が地面に埋まる。skip(a, b) = その範囲の線路は描かない
    addTrack(route, skip = null) {
      const at = new Map(), hide = new Map(), hidden = (s) => { if (!skip) return false; if (skip.at) return skip.at(s); const k = Math.floor(s / 100); if (!hide.has(k)) hide.set(k, skip(k * 100, Math.min(route.length, k * 100 + 100))); return hide.get(k); };
      const cut = route.pts.map((p, i) => { // 切り抜く幅(5mごと)
        const s = i * 5; if (hidden(s) && (!i || hidden(s - 1))) return null;
        for (let a = Math.floor((p.x - 80) / CELL); a <= Math.floor((p.x + 80) / CELL); a++) for (let b = Math.floor((p.z - 80) / CELL); b <= Math.floor((p.z + 80) / CELL); b++) { const k = a + ',' + b; if (!at.has(k)) at.set(k, []); at.get(k).push(i); }
        const k = route.kindAt(s); if (k !== 'cut' && k !== 'ground') return null;
        const w = RA.corridor(route, s); return { l: w.outL, r: w.outR };
      });
      this.tracks.push({ route, cut, at });
    }
    _near(t, c) { return t.at.get(Math.round(c.x0 / CELL) + ',' + Math.round(c.z0 / CELL)) || []; } // そのマスの近くを通る点
    update(p, deep) {
      this.group.visible = !deep; if (deep) return; const NEAR = this.reach = RA.rangeFor(this.env).ground;
      let best = null, bd = NEAR;
      const ci = Math.floor(p.x / CELL), cj = Math.floor(p.z / CELL), R = Math.ceil(NEAR / CELL);
      for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
        const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL, d = Math.hypot(x - p.x, z - p.z), k = i + ',' + j, c = this.cells.get(k);
        if (d < bd && (!c || c.fresh || (c.low && d < FINE) || (c.painted < c.keys.length && this._loaded(c.keys) > c.painted))) { bd = d; best = { x, z, k, c }; }
      }
      if (best && bd > FINE && (this.tick = (this.tick || 0) + 1) % 3 !== 1) best = null; // 遠い所は3コマに1回だけ
      if (best) {
        if (!best.c || (best.c.low && bd < FINE)) { const low = bd >= FINE + 100, c = this._build(best.x, best.z, !low && this.close.has(best.k), low); if (best.c) this._drop(best.c); this.cells.set(best.k, c); this.group.add(c.g); } // 遠い所は粗く作り、近づいたら作り直す
        else this._paint(best.c);
      }
      for (const c of this.cells.values()) if (c.trees) c.trees.geometry = Math.hypot(c.x - p.x, c.z - p.z) < 420 ? this.tree : this.treeLow;
      for (const [k, c] of this.cells) if (Math.hypot(c.x - p.x, c.z - p.z) > NEAR + 500) { this._drop(c); this.cells.delete(k); }
      this._farPhoto(p);
      if (!this.farAt || this.farAt.R !== NEAR || Math.hypot(this.farAt.x - p.x, this.farAt.z - p.z) > 200) this._far(p);
    }
    progress(p, R) { // [済み, 全体]
      let a = 0, b = 0; if (!this.group.visible) return [1, 1]; const n = Math.ceil(R / CELL), ci = Math.floor(p.x / CELL), cj = Math.floor(p.z / CELL);
      for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) { if (Math.hypot((i + 0.5) * CELL - p.x, (j + 0.5) * CELL - p.z) > R) continue; b++; const c = this.cells.get(i + ',' + j); if (c && !c.fresh && (c.got || !this.photo.enabled)) a++; }
      return [a, b];
    }
    _toned(m) { // 建物と同じ色の補正をかける
      if (m.userData.toned) return; m.userData.toned = true; m.needsUpdate = true;
      m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + RA.photoTone).replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = photoTone(diffuseColor.rgb);'); };
      m.customProgramCacheKey = () => 'photo-ground';
    }
    _loaded(keys) { return keys.filter((k) => this.src.ready.has(k)).length; }
    _drop(c) { this.group.remove(c.g); c.mesh.geometry.dispose(); c.tex.dispose(); c.mesh.material.dispose(); if (c.trees) c.trees.dispose(); }
    _grid(x0, z0, step, n, h, color) { // 高さ関数から、継ぎ目のない法線つきの格子を作る
      const H = [], pos = [], nor = [], uv = [], col = [], idx = [], W = n + 3;
      for (let j = -1; j <= n + 1; j++) for (let i = -1; i <= n + 1; i++) H.push(h(x0 + i * step, z0 + j * step));
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
        const k = (j + 1) * W + i + 1, dx = (H[k + 1] - H[k - 1]) / (2 * step), dz = (H[k + W] - H[k - W]) / (2 * step), l = Math.hypot(dx, 1, dz);
        pos.push(i * step, H[k], j * step); nor.push(-dx / l, 1 / l, -dz / l); uv.push(i / n, 1 - j / n);
        if (color) color(col, H[k], Math.hypot(dx, dz));
        if (i < n && j < n) { const a = j * (n + 1) + i; idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx); return g;
    }
    _build(x, z, close, low = false) {
      const x0 = x - CELL / 2, z0 = z - CELL / 2, T = this.route.terrain, canvas = document.createElement('canvas'); canvas.width = canvas.height = close ? PX * 2 : low ? PX / 2 : PX;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      let slope = 0, n = 0;
      const geo = this._grid(x0, z0, CELL / N, N, (a, b) => T.height(a, b), (c, h, s) => { slope += s; n++; c.push(1, 1, 1); });
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5 })), g = new THREE.Group();
      g.add(mesh); g.position.set(x0, 0, z0);
      const c = { x, z, x0, z0, g, mesh, tex, canvas, slope: slope / n, keys: this.src.keysAround({ x, z }, CELL / 2), painted: 0, trees: null, close, low, photo: null, fresh: false };
      if (this.photo.enabled) this.photo.cover(x0, z0, x0 + CELL, z0 + CELL, close ? 18 : low ? 15 : 16).then((l) => { c.got = true; if (l.length) { c.photo = l; c.fresh = true; } });
      this._paint(c); return c;
    }
    _paint(c) {
      const PX = c.canvas.width; c.fresh = false;
      const x = c.canvas.getContext('2d', { willReadFrequently: !c.low }), k = PX / CELL, X = (p) => (p.x - c.x0) * k, Y = (p) => (p.z - c.z0) * k;
      x.globalCompositeOperation = 'source-over';
      x.fillStyle = c.slope > 0.12 ? '#6f8558' : '#98a08c'; x.fillRect(0, 0, PX, PX);
      const tiles = c.keys.map((q) => this.src.ready.get(q)).filter(Boolean); c.painted = this._loaded(c.keys);
            const fill = (name, color) => { x.fillStyle = color; for (const t of tiles) for (const poly of t[name]) { x.beginPath(); for (const r of poly) r.forEach((p, i) => (i ? x.lineTo(X(p), Y(p)) : x.moveTo(X(p), Y(p)))); x.fill('evenodd'); } };
      fill('green', '#7f9f6a'); fill('wood', '#56743f'); fill('water', '#5d8aa3');
      if (c.photo) {
        for (const t of c.photo) x.drawImage(t.img, X({ x: t.x0 }) - 0.5, Y({ z: t.z0 }) - 0.5, (t.x1 - t.x0) * k + 1, (t.z1 - t.z0) * k + 1);
        c.mesh.material.color.setScalar(this.tone); this._toned(c.mesh.material);
        if (!c.low) this._hideRails(c, x, tiles, X, Y, k);
      }
      x.strokeStyle = '#6c7075'; x.lineCap = x.lineJoin = 'round';
      for (const t of c.photo ? [] : tiles) for (const r of t.roads) {
        if (!r.box) { const a = r.line.map((p) => p.x), b = r.line.map((p) => p.z); r.box = [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)]; }
        if (r.box[1] < c.x0 - 10 || r.box[0] > c.x0 + CELL + 10 || r.box[3] < c.z0 - 10 || r.box[2] > c.z0 + CELL + 10) continue;
        x.lineWidth = r.w * k; x.beginPath(); r.line.forEach((p, i) => (i ? x.lineTo(X(p), Y(p)) : x.moveTo(X(p), Y(p)))); x.stroke();
      }
      x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000';
      const holes = [];
      for (const t of this.tracks) for (const i of this._near(t, c)) {
        const R = t.route, a = t.cut[i], b = t.cut[i + 1]; if (!a || !b) continue;
        const s = i * 5, q = [R.at(s - 0.3, a.l), R.at(s + 5.3, b.l), R.at(s + 5.3, b.r), R.at(s - 0.3, a.r)]; holes.push(q);
        x.beginPath(); q.forEach((p, j) => (j ? x.lineTo(X(p), Y(p)) : x.moveTo(X(p), Y(p)))); x.fill();
      }
      c.tex.needsUpdate = true;
      if (tiles.length && !c.low) this._trees(c, x, tiles, holes);
      if (c.painted === c.keys.length) c.photo = null; // もう描き直さないので写真を手放す
    }
    // 写真に写った実在の線路を、まわりの色をぼかした地面でおおって目立たなくする
    _hideRails(c, x, tiles, X, Y, k) {
      const S = c.canvas.width, lines = [];
      for (const t of tiles) for (const l of t.rails) if (l.some((p) => p.x > c.x0 - 150 && p.x < c.x0 + CELL + 150 && p.z > c.z0 - 150 && p.z < c.z0 + CELL + 150)) lines.push(l);
      if (!lines.length) return;
      const yard = this._isYard(c, tiles);
      const mk = () => { const e = document.createElement('canvas'); e.width = e.height = S; return e.getContext('2d'); }, stroke = (g, w) => { g.lineWidth = w * k; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (const l of lines) l.forEach((p, i) => (i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p)))); g.stroke(); };
      const m = mk(); m.filter = `blur(${(1.2 * k).toFixed(1)}px)`; stroke(m, 7.5); m.filter = 'none'; // ふちをぼかした、線路の範囲
      m.globalCompositeOperation = 'source-in'; m.filter = `blur(${(7 * k).toFixed(1)}px)`; m.drawImage(c.canvas, 0, 0); m.filter = 'none';
      m.globalCompositeOperation = 'source-atop'; m.fillStyle = yard ? 'rgba(122,123,122,.72)' : 'rgba(98,108,76,.55)'; m.fillRect(0, 0, S, S);
      const r = RA.random(Math.round(c.x + c.z * 7)); // 草むららしいむら
      for (const l of lines) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], n = Math.min(400, Math.hypot(b.x - a.x, b.z - a.z) * 1.6); for (let j = 0; j < n; j++) { const t = r(), q = { x: a.x + (b.x - a.x) * t + (r() - 0.5) * 8, z: a.z + (b.z - a.z) * t + (r() - 0.5) * 8 }, s = (0.4 + r() * 1.3) * k; m.fillStyle = yard ? (r() < 0.5 ? 'rgba(96,96,95,.16)' : 'rgba(150,150,148,.16)') : r() < 0.5 ? 'rgba(58,72,42,.35)' : 'rgba(136,140,104,.3)'; m.beginPath(); m.arc(X(q), Y(q), s, 0, 6.3); m.fill(); } }
      x.drawImage(m.canvas, 0, 0);
    }
    // 大きな駅や車両基地のように線路が何本も並ぶ所か(400m角の中の線路の延べ長さで判断)
    _isYard(c, tiles) {
      if (c.yard === undefined || c.yardAt !== tiles.length) { let n = 0; for (const t of tiles) for (const l of t.rails) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], x = (a.x + b.x) / 2, z = (a.z + b.z) / 2; if (x > c.x0 && x < c.x0 + CELL && z > c.z0 && z < c.z0 + CELL) n += Math.hypot(b.x - a.x, b.z - a.z); } c.yard = n > 1700; c.yardAt = tiles.length; }
      return c.yard;
    }
    // 木を立てる場所: 写真があれば写真の中の樹木の色をした所(色も写真から取る)、なければ地図で森とされた所。
    // 建物・道路・水面・線路の上には立てない。
    _trees(c, x, tiles, holes) {
      if (c.trees) { c.g.remove(c.trees); c.trees.dispose(); c.trees = null; }
      const M = 200, k = M / CELL, S = c.canvas.width, m = document.createElement('canvas'); m.width = m.height = M;
      const y = m.getContext('2d', { willReadFrequently: true }), path = (l) => { l.forEach((p, i) => (i ? y.lineTo((p.x - c.x0) * k, (p.z - c.z0) * k) : y.moveTo((p.x - c.x0) * k, (p.z - c.z0) * k))); };
      y.fillStyle = c.photo ? '#fff' : '#000'; y.fillRect(0, 0, M, M);
      if (!c.photo) { y.fillStyle = '#fff'; for (const t of tiles) for (const poly of t.wood) { y.beginPath(); poly.forEach(path); y.fill('evenodd'); } }
      y.fillStyle = y.strokeStyle = '#000'; y.lineWidth = 1.5; const inside = (p) => p.x > c.x0 - 80 && p.x < c.x0 + CELL + 80 && p.z > c.z0 - 80 && p.z < c.z0 + CELL + 80;
      for (const t of tiles) {
        for (const b of t.buildings) if (inside(b.ring[0])) { y.beginPath(); path(b.ring); y.fill(); y.stroke(); }
        for (const poly of t.water) { y.beginPath(); poly.forEach(path); y.fill('evenodd'); }
        for (const r of t.roads) if (!r.box || !(r.box[1] < c.x0 || r.box[0] > c.x0 + CELL || r.box[3] < c.z0 || r.box[2] > c.z0 + CELL)) { y.lineWidth = r.w * k; y.beginPath(); path(r.line); y.stroke(); }
      }
      if (this._isYard(c, tiles)) for (const t of tiles) for (const l of t.rails) { y.lineWidth = 12 * k; y.beginPath(); path(l); y.stroke(); }
      // 線路のそば(高架の下も)には木を立てない
      for (const t of this.tracks) for (const i of this._near(t, c)) { const R = t.route, p = R.pts[i]; if (p.d < -9) continue; const e = R.extent(i * 5), m = (e.l + e.r) / 2; y.lineWidth = (e.r - e.l + 8) * k; y.beginPath(); path([R.at(i * 5, m), R.at(i * 5 + 5, m)]); y.stroke(); }
      for (const q of this.route.sites || []) if (inside(q)) { y.beginPath(); y.arc((q.x - c.x0) * k, (q.z - c.z0) * k, 7 * k, 0, 7); y.fill(); } // 駅舎の敷地
      for (const q of holes) { y.lineWidth = 3; y.beginPath(); path(q); y.fill(); y.stroke(); }
      const ok = y.getImageData(0, 0, M, M).data, px = x.getImageData(0, 0, S, S).data, rnd = RA.random(Math.round(c.x * 3 + c.z)), list = [], T = this.route.terrain, max = c.close ? 620 : 130, used = new Set();
      for (let n = 0; n < (c.close ? 6000 : 900) && list.length < max; n++) {
        const a = rnd() * CELL, b = rnd() * CELL, s = rnd(); if (!ok[(Math.floor(b * k) * M + Math.floor(a * k)) * 4]) continue;
        const cell = Math.floor(a / 5) * 100 + Math.floor(b / 5); if (used.has(cell)) continue; // 5m以内に2本は立てない
        const i = (Math.floor(b / CELL * S) * S + Math.floor(a / CELL * S)) * 4, r = px[i], g = px[i + 1], l = px[i + 2], v = r * 0.3 + g * 0.59 + l * 0.11;
        if (c.photo && !(v > 30 && v < 118 && g > l * 1.1 && g > r * 0.94)) continue; // 樹木の色(芝生は明るく、舗装は灰色なので外れる)
        used.add(cell); list.push([a, T.height(c.x0 + a, c.z0 + b) - 0.3, b, c.photo ? 0.5 + s * 0.45 : 0.6 + s * 0.6, c.photo ? [r, g, l] : [70 + s * 25, 98 + s * 25, 52]]);
      }
      if (!list.length) return;
      const mesh = c.trees = new THREE.InstancedMesh(this.tree, this.treeMat, list.length), d = new THREE.Object3D(), col = new THREE.Color(), hsl = {};
      list.forEach(([a, h, b, s, rgb], i) => { d.position.set(a, h, b); d.scale.set(s, s * (0.9 + (a % 1) * 0.35), s); d.rotation.y = a; d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); col.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace); col.getHSL(hsl); col.setHSL(hsl.h * 0.6 + 0.27 * 0.4, Math.min(0.55, hsl.s * 1.7 + 0.08), RA.clamp(hsl.l * 1.7, 0.05, 0.3)); mesh.setColorAt(i, col); });
      mesh.computeBoundingSphere(); c.g.add(mesh);
    }
    // 近くの木: 葉の茂みを描いた小さな面を、丸い樹冠の表面に重ねる。遠くの木: 簡単な丸い形。
    // 色は木ごとに変えるので、ここでは明暗だけ。法線を樹冠の外向きにして、面の継ぎ目が見えないようにする
    _treeGeometry(detail) {
      const pos = [], nor = [], uv = [], col = [], r = RA.random(11), solid = [0.012, 0.988];
      const put = (p, n, t, v) => { pos.push(...p); nor.push(...n); uv.push(...t); col.push(...v); };
      if (detail) {
        for (let i = 0; i < 5; i++) { const a = i * 1.2566, b = a + 1.2566, P = (q, y, t) => [Math.cos(t) * q, y, Math.sin(t) * q], n = P(1, 0, a + 0.63), v = [0.62, 0.44, 0.36]; for (const p of [P(0.3, 0, b), P(0.3, 0, a), P(0.17, 5, a), P(0.3, 0, b), P(0.17, 5, a), P(0.17, 5, b)]) put(p, n, solid, v); }
        const N = 26, C = 6.7;
        for (let i = 0; i < N; i++) {
          const y = 1 - (i + 0.5) / N * 1.75, q = Math.sqrt(Math.max(0, 1 - y * y)), t = i * 2.39996 + r() * 0.4, d = new THREE.Vector3(Math.cos(t) * q, y, Math.sin(t) * q), depth = 0.62 + r() * 0.3, c = d.clone().multiply(new THREE.Vector3(2.7, 3.1, 2.7)).multiplyScalar(depth).add(new THREE.Vector3(0, C, 0));
          const n = d.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.3, r() - 0.5)).normalize(), u = new THREE.Vector3(0, 1, 0).cross(n).normalize(), w = n.clone().cross(u), s = 1.45 + r() * 0.55, rot = r() * 6.28, cs = Math.cos(rot) * s, sn = Math.sin(rot) * s;
          const corner = (a, b) => c.clone().addScaledVector(u, a * cs - b * sn).addScaledVector(w, a * sn + b * cs);
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { const p = corner(a, b), o = p.clone().sub(new THREE.Vector3(0, C - 1, 0)).normalize(), v = 0.5 + 0.5 * RA.clamp((p.y - 3.4) / 6.5, 0, 1); put([p.x, p.y, p.z], [o.x, o.y, o.z], [0.04 + (a + 1) * 0.48, (b + 1) * 0.48], [v, v, v]); }
        }
      } else {
        const p = new THREE.IcosahedronGeometry(1, 1).attributes.position, warp = new Map();
        for (let i = 0; i < p.count; i++) { const k = [p.getX(i).toFixed(2), p.getY(i).toFixed(2), p.getZ(i).toFixed(2)].join(); if (!warp.has(k)) warp.set(k, 0.84 + r() * 0.3); const w = warp.get(k), y = p.getY(i), v = 0.36 + 0.42 * (y * 0.5 + 0.5); put([p.getX(i) * 3.1 * w, 6.4 + y * 3.6 * w, p.getZ(i) * 3.1 * w], [p.getX(i), y, p.getZ(i)], solid, [v, v, v]); }
      }
      const g = new THREE.BufferGeometry(); for (const [n, a, k] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); return g;
    }
    _treeMaterial() { // 葉の茂みの絵。左上の隅は幹と遠くの木に使う無地
      const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), r = RA.random(5);
      for (let i = 0; i < 620; i++) { const t = r() * 6.283, q = Math.sqrt(r()) * 112 * (0.8 + 0.2 * Math.sin(t * 5)), v = Math.floor(120 + r() * 135), a = 138 + Math.cos(t) * q * 0.98, b = 128 + Math.sin(t) * q; x.fillStyle = `rgb(${v},${v},${Math.floor(v * 0.9)})`; x.beginPath(); x.ellipse(a, b, 4 + r() * 4.5, 2.2 + r() * 2.4, r() * 6.283, 0, 6.3); x.fill(); }
      x.clearRect(0, 0, 9, 9); x.fillStyle = '#fff'; x.fillRect(0, 0, 8, 8);
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, map, alphaTest: 0.4, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
      return m;
    }
    _farPhoto(p) {
      if (!this.photo.enabled || this.farBusy || (this.farTex && Math.hypot(this.farTex.x - p.x, this.farTex.z - p.z) < 2500)) return;
      this.farBusy = true; const at = { x: p.x, z: p.z }, h = FAR / 2;
      this.photo.cover(at.x - h, at.z - h, at.x + h, at.z + h, 12).then((l) => {
        if (!l.length) return; // 写真がない地域では、もう試さない
        const S = 1536, k = S / FAR, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#7f8b72'; x.fillRect(0, 0, S, S);
        for (const t of l) x.drawImage(t.img, (t.x0 - at.x + h) * k - 0.5, (t.z0 - at.z + h) * k - 0.5, (t.x1 - t.x0) * k + 1, (t.z1 - t.z0) * k + 1);
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; if (this.farMat.map) this.farMat.map.dispose();
        this.farMat.map = tex; this.farMat.color.setScalar(this.tone); this._toned(this.farMat); this.farMat.needsUpdate = true;
        this.farTex = at; this.farAt = null; this.farBusy = false;
      });
    }
    _far(p) {
      const step = 150, n = 120, T = this.route.terrain, x0 = Math.round(p.x / step - n / 2) * step, z0 = Math.round(p.z / step - n / 2) * step, c = new THREE.Color(), sea = new THREE.Color(0x5d8aa3);
      const geo = this._grid(x0, z0, step, n, (a, b) => {
        const d = Math.hypot(a - p.x, b - p.z), h = T.far(a, b); // 近景と重なる所は沈めておく
        const e = d - (this.reach - 1500); return h - (e < 900 ? 80 : e < 1150 ? 80 - 70 * (e - 900) / 250 : e < 2000 ? 10 * (2000 - e) / 850 : 0);
      }, (out, h, s) => { c.copy(this._town).lerp(this._rural, RA.clamp((s - 0.04) * 8, 0, 1)); if (h < 0.4 && s < 0.004) c.copy(sea); out.push(c.r, c.g, c.b); });
      if (this.farTex) { // 遠景にも粗い写真を貼る
        const q = geo.attributes.position, uv = geo.attributes.uv, f = this.farTex; for (let i = 0; i < q.count; i++) uv.setXY(i, (q.getX(i) + x0 - f.x) / FAR + 0.5, 0.5 - (q.getZ(i) + z0 - f.z) / FAR);
        geo.attributes.color.array.fill(1);
      }
      if (this.farMesh) { this.farMesh.geometry.dispose(); this.farMesh.geometry = geo; } else { this.farMesh = new THREE.Mesh(geo, this.farMat); this.group.add(this.farMesh); }
      this.farMesh.position.set(x0, 0, z0); this.farAt = { x: p.x, z: p.z, R: this.reach };
    }
  };
  // 線路の敷地。l,r=平らな部分の端、outL,outR=斜面が地面に届く所(自分の軌道から右が正)
  RA.corridor = (route, s) => { const e = route.extent(s), w = RA.clamp(Math.abs(route.at(s).d - 0.9) * 1.4, 1.5, 12); const p = route.pts[RA.clamp(Math.round(s / 5), 0, route.pts.length - 1)], L = p.gl, R = p.gr; // となりに並ぶ線路がある側は、中間まで平ら
    return { l: e.l, r: e.r, outL: L ? Math.min(e.l, e.L - L / 2) - 0.3 : e.l - w, outR: R ? Math.max(e.r, e.R + R / 2) + 0.3 : e.r + w, flatL: !!L, flatR: !!R }; };
})(window.RA = window.RA || {});
