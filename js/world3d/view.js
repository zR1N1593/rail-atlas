// 3D画面全体: 空・光・雨・カメラ
(function (RA) {
  const SKY = {
    day:   { top: 0x5b9bd5, low: 0xd3e4ee, sun: 0xfff4e0, sunI: 2.4, amb: 1.7, ground: 0x9aa191 },
    dusk:  { top: 0x3d4f7f, low: 0xf0b48a, sun: 0xffb070, sunI: 1.8, amb: 1.1, ground: 0x6c665c },
    night: { top: 0x05080f, low: 0x151d2b, sun: 0x8fa6d0, sunI: 0.25, amb: 0.4, ground: 0x14171a },
  };
  RA.View3D = class {
    constructor(canvas, sim, env) {
      this.env = env; this.sim = sim; this.canvas = canvas; this.mode = 0; this.look = { yaw: 0, pitch: 0 }; this.orbit = { yaw: 0.5, pitch: 0.28, dist: 45 }; this.side = null;
      const rain = env.weather === 'rain', k = { ...SKY[env.time] };
      if (rain && env.time !== 'night') { k.top = 0x7d878f; k.low = 0xaab2b7; k.sunI *= 0.3; }
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: false });
      this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      const sc = this.scene = new THREE.Scene(); sc.fog = new THREE.FogExp2(k.low, rain ? 0.0016 : env.time === "night" ? 0.0009 : 0.00022);
      this.renderer.setClearColor(k.low);
      this.camera = new THREE.PerspectiveCamera(60, 1, 0.35, 16000);
      sc.add(new THREE.HemisphereLight(0xffffff, 0x8c8678, k.amb));
      const sun = this.sun = new THREE.DirectionalLight(k.sun, k.sunI); sc.add(sun, sun.target);
      if (env.time === 'night') { this.lamp = new THREE.SpotLight(0xfff2d0, 900, 220, 0.35, 0.6, 1.6); sc.add(this.lamp, this.lamp.target); }
      // 空(上から下への色変化)
      const geo = new THREE.SphereGeometry(3000, 24, 16), a = new THREE.Color(k.top), b = new THREE.Color(k.low), col = [], q = geo.attributes.position;
      for (let i = 0; i < q.count; i++) { const c = b.clone().lerp(a, RA.clamp(q.getY(i) / 1400, 0, 1)); col.push(c.r, c.g, c.b); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      this.sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthTest: false, depthWrite: false })); this.sky.renderOrder = -100; sc.add(this.sky);
      const src = new RA.TileSource(sim.route.proj);
      this.stations = new RA.Stations(sc, sim.route, env); // 駅舎。敷地(route.sites)を地面と街より先に決める
      this.halls = new RA.Halls(sc, sim.route, env); // 地図で輪郭を描いた駅舎(hall.js)
      this.ground = new RA.GroundLayer(sc, sim.route, env, src);
      this.city = new RA.CityLayer(sc, sim.route, env, src, this.renderer);
      this.stations.city = this.city; this.stations.ground = this.ground; // 駅前の空き地を埋めるのに使う
      this.railway = new RA.Railway(sc, sim.route, env);
      this.neighbors = new RA.Neighbors(sc, sim.route, sim.route.neighbors || [], env, this.railway, sim.diagram); for (const n of this.neighbors.list) this.ground.addTrack(n.route, n.skip);
      this.train = new RA.TrainMesh(sc, sim.route, env);
      this.others = [...(sim.diagram ? Array.from({ length: Math.min(6, sim.traffic.length) }, () => ({ t: null, on: true })) : sim.oncoming.map((t) => ({ t }))).map((q) => ({ ...q, m: new RA.TrainMesh(sc, sim.route, env) })), // 時刻表の列車は多いので、近い6本だけを描く
         ...(sim.leader ? [{ t: sim.leader, m: new RA.TrainMesh(sc, sim.route, env) }] : [])];
      this.cab = new RA.Cab(sc, sim.route, env, this.renderer, sun);
      if (rain) {
        const n = 2500, p = new Float32Array(n * 6), r = RA.random(5); for (let i = 0; i < n; i++) { const x = r() * 50 - 25, y = r() * 24 - 8, z = r() * 50 - 25; p.set([x, y, z, x, y + 0.7, z], i * 6); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xc8d4dc, transparent: true, opacity: 0.35 })); this.rain.frustumCulled = false; sc.add(this.rain);
      }
      this._input();
    }
    _input() {
      const c = this.canvas, on = new Map(); let turn = false; // on: 触れている指(マウス)の位置
      c.oncontextmenu = (e) => e.preventDefault();
      c.onpointerdown = (e) => { on.set(e.pointerId, [e.clientX, e.clientY]); turn = e.button === 2 || e.shiftKey || e.ctrlKey; c.setPointerCapture(e.pointerId); };
      c.onpointermove = (e) => {
        const old = on.get(e.pointerId); if (!old) return; const now = [e.clientX, e.clientY], dx = (now[0] - old[0]) * 0.004, dy = (now[1] - old[1]) * 0.004;
        if (on.size > 1) { // 2本の指: 広げる・狭める・ひねる
          const o = [...on].find(([id]) => id !== e.pointerId)[1], a = [old[0] - o[0], old[1] - o[1]], b = [now[0] - o[0], now[1] - o[1]], la = Math.hypot(...a), lb = Math.hypot(...b); on.set(e.pointerId, now); if (la < 10 || lb < 10) return;
          this.zoom(la / lb, (now[0] + o[0]) / 2, (now[1] + o[1]) / 2); if (this.mode === 3) { const t = Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]); this.bird.turn(-Math.atan2(Math.sin(t), Math.cos(t)), dy * 0.5); } return;
        }
        on.set(e.pointerId, now);
        if (this.mode === 3) { if (turn) this.bird.turn(dx, dy); else this.bird.drag(this._ray(...old), this._ray(...now)); return; }
        if (this.mode === 0) { this.look.yaw = RA.clamp(this.look.yaw + dx, -2, 2); this.look.pitch = RA.clamp(this.look.pitch + dy, -0.6, 0.6); } else { this.orbit.yaw -= dx; this.orbit.pitch = RA.clamp(this.orbit.pitch + dy, 0.05, 1.4); }
      };
      c.onpointerup = c.onpointercancel = (e) => { on.delete(e.pointerId); }; c.ondblclick = () => { this.look = { yaw: 0, pitch: 0 }; if (this.mode === 3) this.bird.follow(); };
      c.onwheel = (e) => { e.preventDefault(); this.zoom(Math.exp(RA.clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0014), e.clientX, e.clientY); };
    }
    // 画面の点の、目からの向き
    _ray(x, y) { const b = this.canvas.getBoundingClientRect(); return new THREE.Vector3((x - b.left) / b.width * 2 - 1, 1 - (y - b.top) / b.height * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize(); }
    // k > 1 で引く。x, y は画面の位置(俯瞰で、そこへ寄る)
    zoom(k, x, y) { if (this.mode === 3) this.bird.zoom(k, x === undefined ? null : this._ray(x, y)); else if (this.mode === 1) this.orbit.dist = RA.clamp(this.orbit.dist * k, 12, 2500); }
    setCamera(i) { this.mode = i; this.side = null; if (i === 3 && !this.bird) this.bird = new RA.Bird(0.5 - this.sim.route.at(this.sim.train.s).h); }
    // 路線の中で、p に一番近い地点までの距離
    _nearest(p) { const P = this.sim.route.pts; let b = 0, d = Infinity; for (let i = 0; i < P.length; i += 4) { const q = (P[i].x - p.x) ** 2 + (P[i].z - p.z) ** 2; if (q < d) { d = q; b = i; } } return b * 5; }
    // 引いて見るときは、近くの切り捨てを遠ざけて(奥行きの計算が粗くなるのを防ぐ)、かすみを薄くする
    _depth(dist) { const c = this.camera, n = RA.clamp(dist * 0.02, 0.35, 40), f = this.scene.fog; if (Math.abs(c.near - n) > n * 0.05) { c.near = n; c.far = n > 0.35 ? 30000 : 16000; c.updateProjectionMatrix(); } if (this.haze === undefined) this.haze = f.density; f.density = this.haze / Math.max(1, dist / 900); }
    update(dt, quiet = false) {
      const { sim, camera: cam, canvas } = this, t = sim.train, r = sim.route, w = canvas.clientWidth, h = canvas.clientHeight;
      const size = this.renderer.getSize(new THREE.Vector2());
      if (w && h && (size.x !== w || size.y !== h)) { this.renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      const under = r.kindAt(t.s) === "tunnel", front = r.at(t.s), T = r.terrain;
      const z = under && r.zones.find((q) => t.s <= q.to), deep = under && this.mode < 2 && t.s - t.length - 60 > z.from && z.to - t.s > 700; // 地上が見えない深い所では地面と街を描かない
      this.cab.group.visible = this.renderer.shadowMap.autoUpdate = this.mode === 0; this.train.visible(this.mode !== 0);
      const bird = this.mode === 3 && this.bird; let eye = front, es = t.s; // eye, es: まわりを描く中心と、その線路上の距離
      this._depth(bird ? bird.dist : this.mode === 1 && !under ? this.orbit.dist : 0);
      if (bird) {
        bird.max = Math.min(6000, RA.rangeFor(this.env).ground * 2); bird.dist = Math.min(bird.dist, bird.max); // 街を描く範囲より引きすぎない
        const m = r.at(t.s - Math.min(60, t.length / 2)); eye = bird.aim(m, (x, z) => T.height(x, z)); if (bird.free) es = this._nearest(eye);
        cam.position.set(bird.eye.x, bird.eye.y, bird.eye.z); cam.lookAt(eye.x, eye.y, eye.z);
      } else if (this.mode === 0) {
        const p = r.at(t.s - 1.65, -0.6);
        cam.position.set(p.x, p.y + 2.62, p.z); cam.rotation.set(Math.atan(p.g / 1000) - 0.09 + this.look.pitch, -p.h + this.look.yaw, 0, 'YXZ');
      } else if (this.mode === 1 && !under) {
        const m = r.at(t.s - Math.min(30, t.length / 2)), a = -m.h + this.orbit.yaw, d = this.orbit.dist, e = this.orbit.pitch;
        cam.position.set(m.x + Math.sin(a) * Math.cos(e) * d, m.y + 2 + Math.sin(e) * d, m.z + Math.cos(a) * Math.cos(e) * d); cam.position.y = Math.max(cam.position.y, T.height(cam.position.x, cam.position.z) + 3); cam.lookAt(m.x, m.y + 2.5, m.z);
      } else if (this.mode === 1 || under) { // 地下では後ろから追う
        const p = r.at(t.s - t.length - 14, (r.extent(t.s).L + r.extent(t.s).R) / 2), q = r.at(t.s - t.length + 10, 0); cam.position.set(p.x, p.y + 4, p.z); cam.lookAt(q.x, q.y + 2, q.z);
      } else {
        if (this.side === null || t.s - t.length - this.side > 60 || this.side - t.s > 250) this.side = t.s + (t.v > 3 ? 160 : 40);
        const p = r.at(this.side, r.kindAt(this.side) === 'tunnel' ? 1.9 : r.extent(this.side).l - 3); cam.position.set(p.x, r.kindAt(this.side) === "tunnel" ? p.y + 4 : Math.max(p.y + 2.4, T.height(p.x, p.z) + 2.2), p.z); cam.lookAt(front.x, front.y + 2, front.z);
      }
      this.sky.position.copy(cam.position);
      this.sun.target.position.set(front.x, front.y, front.z); this.sun.position.set(front.x + 300, front.y + 420, front.z + 260);
      if (this.lamp) { const f = r.at(t.s + 60); this.lamp.position.set(front.x, front.y + 2, front.z); this.lamp.target.position.set(f.x, f.y, f.z); }
      if (this.rain) { this.rain.visible = !under; this.rain.position.set(cam.position.x, cam.position.y - (performance.now() * 0.018 % 8), cam.position.z); }
      const far = RA.rangeFor(this.env); this.railway.update(sim, es, far.rail, bird ? far.rail : undefined); this.city.update(eye, es); if (quiet) for (const t0 = performance.now(); this.city.made && performance.now() - t0 < 30;) this.city.update(eye, es); /* 読み込み中は、街を1コマにまとめて組み立てる */ this.city.group.visible = !deep; this.ground.update(eye, deep); this.halls.update(eye, far.city, deep); this.stations.update(eye, far.city, deep); this.neighbors.time = sim.time; this.neighbors.update(eye, dt, deep);
      this.train.place(t.s); { const st = r.stations.reduce((a, x) => (Math.abs(x.s - t.s) < Math.abs(a.s - t.s) ? x : a)); this.train.setDoors(t.door, r.doorsRight(st) ? 1 : -1); } if (this.mode === 0) this.cab.update(sim);
      if (sim.diagram) { const near = sim.traffic.filter((x) => x.active && Math.abs(x.s - t.s) < far.trains + 600).sort((a, b) => Math.abs(a.s - t.s) - Math.abs(b.s - t.s)), free = this.others.filter((o) => o.on), keep = new Set(near.slice(0, free.length)); for (const o of free) if (o.t && !keep.has(o.t)) { o.t = null; o.m.visible(false); } const has = new Set(free.map((o) => o.t)); for (const x of keep) if (!has.has(x)) free.find((o) => !o.t).t = x; }
      for (const o of this.others) {
        if (!o.t) { o.m.visible(false); continue; }
        const s = o.t.s, on = o.t.active && Math.abs(s - es) < far.trains; o.m.visible(on);
        if (on) { o.m.place(s, o.t.dir); o.m.setDoors(o.t.v === 0 ? RA.clamp(Math.min(o.t.dwell, 25 - o.t.dwell) / 2, 0, 1) : 0); }
      }
      if (quiet) { // 読み込みの画面に隠れている間は、描画の準備(シェーダー)を裏で進め、できたら、たまにだけ描く。画面を固まらせないため
        if (!this.warm) { this.warm = 1; const done = () => { this.warm = 2; }; setTimeout(done, 15000); if (this.renderer.compileAsync) this.renderer.compileAsync(this.scene, cam).then(done, done); else done(); }
        if (this.warm < 2 || performance.now() - (this.drawn || 0) < 1500) return;
      }
      this.drawn = performance.now(); this.renderer.render(this.scene, cam); this.drawn = performance.now();
    }
    // 発車する駅のまわりの読み込み具合(読み込み画面に出す)
    progress() {
      const r = this.sim.route, s = this.sim.train.s, p = r.at(s), R = 700;
      return { map: this.city.group.visible ? this.city.progress(p, R) : [1, 1], photo: this.ground.progress(p, R), building: this.city.group.visible ? this.city.plateau.progress(this.city._ahead(s)) : [1, 1] };
    }
    dispose() { this.city.dispose(); this.scene.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); this.renderer.dispose(); this.renderer.forceContextLoss(); }
  };
})(window.RA = window.RA || {});
