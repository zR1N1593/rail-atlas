// 運転台: 車体の内装、計器、マスコン、時刻表、雨とワイパー。原点は先頭車の前面・レール面、前方は -z
// 内装だけが影を落とし、影を受ける(窓から差す日差し)。沿線の景色には影を付けない
(function (RA) {
  const EYE = -0.6; // 運転士の左右位置(view.js のカメラと同じ)
  const STYLE = { // 路線の種類ごとの内装色と窓。pillar=中央の柱の位置(なしは null)
    tram:  { wall: 0xcfc5ab, desk: 0x7d766a, trim: 0x34332f, pillar: null, post: 0.07 },
    metro: { wall: 0xc4c8c4, desk: 0x66717a, trim: 0x262b2f, pillar: 0.4, post: 0.09 },
    rail:  { wall: 0x9fb09d, desk: 0x657b70, trim: 0x252d2a, pillar: 0.4, post: 0.09 },
    hsr:   { wall: 0xb4b9bf, desk: 0x424b55, trim: 0x171b1f, pillar: null, post: 0.12 },
  };
  const FONT = '"Yu Gothic UI","Hiragino Sans",sans-serif', TAU = Math.PI * 2, UV = 4; // UV: 1m あたりの模様の繰り返し
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // canvas を貼った板。glow=自分で光る割合(0なら光を受けるだけ)。null は常に一定の明るさ
  const screen = (w, h, pw, glow = null) => {
    const c = canvas(pw, Math.round(pw * h / w)), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = glow === null ? new THREE.MeshBasicMaterial({ map: tex, transparent: true }) : new THREE.MeshStandardMaterial({ map: tex, color: new THREE.Color().setScalar(1 - glow * 0.6), emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: glow, roughness: 0.75 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); mesh.receiveShadow = glow !== null;
    return { c, x: c.getContext('2d'), tex, mesh };
  };
  const grain = (kind) => { // 凹凸の模様: leather=樹脂のシボ, paint=塗装のゆず肌, brush=金属のすじ
    const N = 256, c = canvas(N, N), x = c.getContext('2d'), r = RA.random(kind.length * 7); x.fillStyle = '#808080'; x.fillRect(0, 0, N, N);
    const n = { leather: 2600, paint: 900, brush: 700 }[kind];
    for (let i = 0; i < n; i++) {
      const px = r() * N, py = r() * N, v = Math.floor(r() * 256), a = kind === 'leather' ? 0.35 : 0.13, s = kind === 'leather' ? 1.5 + r() * 3.5 : 3 + r() * 8;
      x.fillStyle = `rgba(${v},${v},${v},${a})`;
      for (const dx of [0, -N, N]) for (const dy of [0, -N, N]) { // 端をまたいでもつながるように描く
        if (px + dx < -20 || px + dx > N + 20 || py + dy < -20 || py + dy > N + 20) continue;
        if (kind === 'brush') x.fillRect(0, py + dy, N, 1 + s / 8); else { x.beginPath(); x.ellipse(px + dx, py + dy, s, s * 0.7, r() * 3, 0, TAU); x.fill(); }
      }
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
  };
  const surround = (renderer, night, rain) => { // 金属やガラスに映り込む周囲(窓の明るさと暗い天井)
    const c = canvas(256, 128), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128), k = night ? 0.12 : rain ? 0.6 : 1, tone = (r, gg, b) => `rgb(${r * k | 0},${gg * k | 0},${b * k | 0})`;
    g.addColorStop(0, tone(70, 72, 72)); g.addColorStop(0.5, tone(105, 106, 102)); g.addColorStop(1, tone(34, 35, 36)); x.fillStyle = g; x.fillRect(0, 0, 256, 128);
    x.filter = 'blur(2px)'; const w = x.createLinearGradient(0, 28, 0, 70); w.addColorStop(0, tone(205, 226, 248)); w.addColorStop(0.75, tone(252, 252, 248)); w.addColorStop(1, tone(150, 150, 132)); x.fillStyle = w;
    for (const [a, b] of [[34, 60], [68, 94], [118, 140], [246, 262], [-10, 6]]) x.fillRect(a, 28, b - a, 42);
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.PMREMGenerator(renderer), out = p.fromEquirectangular(t).texture; p.dispose(); t.dispose(); return out;
  };
  const dropSprite = (() => { let c; return () => { // 雨粒1つ。水滴は景色を上下逆に映すので、上が暗く下が明るい
    if (c) return c; c = canvas(64, 64); const x = c.getContext('2d');
    let g = x.createLinearGradient(0, 6, 0, 58); g.addColorStop(0, 'rgba(28,36,42,.62)'); g.addColorStop(0.45, 'rgba(120,134,142,.22)'); g.addColorStop(1, 'rgba(236,243,247,.72)');
    x.fillStyle = g; x.beginPath(); x.ellipse(32, 32, 24, 27, 0, 0, TAU); x.fill();
    g = x.createRadialGradient(32, 32, 15, 32, 32, 27); g.addColorStop(0, 'rgba(10,16,20,0)'); g.addColorStop(1, 'rgba(10,16,20,.4)'); x.fillStyle = g; x.beginPath(); x.ellipse(32, 32, 24, 27, 0, 0, TAU); x.fill();
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.ellipse(24, 19, 4.5, 3, -0.6, 0, TAU); x.fill(); return c;
  }; })();

  RA.Cab = class {
    constructor(scene, route, env, renderer, sun) {
      this.style = STYLE[route.mode] || STYLE.rail; this.hsr = route.mode === 'hsr'; this.night = env.time === 'night'; this.rain = env.weather === 'rain';
      this.mats = []; this.light = 1; this.drawn = -1; this.last = performance.now(); this.angle = null; this.renderer = renderer;
      this.top = Math.ceil(route.spec.maxKmh * 1.05 / 20) * 20; this.step = this.top <= 60 ? 10 : this.top <= 160 ? 20 : 50;
      this.env = surround(renderer, this.night, this.rain); this.bump = { leather: grain('leather'), paint: grain('paint'), brush: grain('brush') };
      this.group = new THREE.Group(); scene.add(this.group);
      this._sun(sun); this._body(); this._desk(); this._handle(route.spec); this._glass(); this._shade();
      this.group.traverse((m) => { if (m.isMesh && m.material.isMeshStandardMaterial && !m.material.transparent) m.receiveShadow = m.castShadow = true; });
    }
    _sun(sun) { // 影の範囲は運転室のまわりだけ
      this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; sun.castShadow = true;
      const s = sun.shadow, c = s.camera; s.mapSize.set(2048, 2048); s.radius = 2.5; s.bias = -0.0003; s.normalBias = 0.006;
      c.left = c.bottom = -4.2; c.right = c.top = 4.2; c.near = 565; c.far = 590; c.updateProjectionMatrix();
    }
    mat(color, rough = 0.6, metal = 0, bump = 'paint', depth = 0.6) {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMap: this.env, envMapIntensity: metal ? 1 : 0.8, side: THREE.DoubleSide });
      if (bump) { m.bumpMap = this.bump[bump]; m.bumpScale = depth; }
      this.mats.push({ m, base: m.color.clone(), env: m.envMapIntensity }); return m;
    }
    add(geo, mat, x, y, z, parent = this.group) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; }
    box(mat, x, y, z, a, b, c, parent) { // 模様の大きさを実寸に合わせた箱
      const g = new THREE.BoxGeometry(a, b, c), u = g.attributes.uv, S = [[c, b], [c, b], [a, c], [a, c], [a, b], [a, b]];
      for (let i = 0; i < 24; i++) u.setXY(i, u.getX(i) * S[i >> 2][0] * UV, u.getY(i) * S[i >> 2][1] * UV);
      return this.add(g, mat, x, y, z, parent);
    }
    soft(mat, x, y, z, a, b, c, parent, r = 0.012) { // 角を丸めた箱
      r = Math.min(r, a / 2.1, b / 2.1, c / 2.1); const w = a / 2 - r, h = b / 2 - r, s = new THREE.Shape(), q = Math.min(r, w, h);
      s.moveTo(-w + q, -h); s.lineTo(w - q, -h); s.quadraticCurveTo(w, -h, w, -h + q); s.lineTo(w, h - q); s.quadraticCurveTo(w, h, w - q, h); s.lineTo(-w + q, h); s.quadraticCurveTo(-w, h, -w, h - q); s.lineTo(-w, -h + q); s.quadraticCurveTo(-w, -h, -w + q, -h);
      const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.0005, c - 2 * r), bevelSize: r, bevelThickness: r, bevelSegments: 4, curveSegments: 5 }); g.translate(0, 0, -(c - 2 * r) / 2);
      const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * UV, u.getY(i) * UV);
      return this.add(g, mat, x, y, z, parent);
    }

    _body() { // 前面の窓枠、側壁、天井、背面
      const S = this.style, wall = this.wall = this.mat(S.wall, 0.5), trim = this.trim = this.mat(S.trim, 0.7, 0, 'leather', 1), rubber = this.rubber = this.mat(0x15171a, 0.82, 0, 'leather', 0.5), post = S.post;
      this.steel = this.mat(0xc4cacd, 0.28, 1, 'brush', 0.25); this.black = this.mat(0x101214, 0.38, 0, 'leather', 0.4);
      this.box(trim, 0, 1.5, 0.3, 2.8, 1, 0.2); this.soft(rubber, 0, 2.005, 0.32, 2.78, 0.032, 0.14);
      this.box(wall, 0, 3.5, 0.34, 2.8, 0.36, 0.22); this.soft(rubber, 0, 3.31, 0.32, 2.78, 0.032, 0.14);
      for (const e of [-1, 1]) { // 両端の柱は上ほど内側に傾く
        const p = this.soft(wall, e * 1.36, 2.66, 0.34, post, 1.5, 0.16, undefined, 0.02), q = this.soft(rubber, e * (1.355 - post / 2), 2.66, 0.31, 0.024, 1.5, 0.12); p.rotation.z = q.rotation.z = e * 0.05;
      }
      if (S.pillar !== null) { this.soft(wall, S.pillar, 2.66, 0.35, 0.078, 1.4, 0.1, undefined, 0.02); for (const e of [-1, 1]) this.soft(rubber, S.pillar + e * 0.043, 2.66, 0.32, 0.016, 1.4, 0.1); }
      const w = canvas(64, 64), wx = w.getContext('2d'); wx.fillStyle = 'rgba(20,32,27,.86)'; wx.fillRect(0, 0, 64, 64); wx.clearRect(8, 8, 12, 12); wx.clearRect(40, 8, 12, 12); wx.clearRect(24, 40, 12, 12); wx.clearRect(56, 40, 8, 12); wx.clearRect(0, 40, 4, 12);
      const weave = new THREE.CanvasTexture(w); weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(150, 24); weave.anisotropy = 8;
      const shade = this.shadeCloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.24), new THREE.MeshBasicMaterial({ map: weave, color: new THREE.Color().setScalar(this.night ? 0.1 : 1), transparent: true, side: THREE.DoubleSide })); // 細かい穴のあいた遮光幕
      shade.position.set(EYE, 3.21, 0.43); shade.renderOrder = 6; this.group.add(shade);
      const bar = this.add(new THREE.CylinderGeometry(0.008, 0.008, 1.52, 14), this.steel, EYE, 3.09, 0.43); bar.rotation.z = Math.PI / 2;
      for (const e of [-1, 1]) { // 側壁。窓の部分は開けておく
        const x = e * 1.39; this.box(wall, x, 1.55, 1.45, 0.05, 1.3, 2.1); this.box(wall, x, 3.35, 1.45, 0.05, 0.5, 2.1); this.box(wall, x, 2.65, 0.52, 0.05, 0.9, 0.24); this.box(wall, x, 2.65, 2.05, 0.05, 0.9, 0.9);
        for (const y of [2.205, 3.095]) this.soft(this.steel, x - e * 0.03, y, 1.12, 0.03, 0.026, 1.0, undefined, 0.006);
        for (const z of [0.65, 1.59]) this.soft(this.steel, x - e * 0.03, 2.65, z, 0.03, 0.88, 0.026, undefined, 0.006);
        this.soft(this.black, x - e * 0.05, 2.228, 1.12, 0.03, 0.03, 0.14); // 窓の取っ手
      }
      this.box(wall, 0, 3.62, 1.45, 2.8, 0.05, 2.1); this.box(trim, 0, 0.95, 1.45, 2.8, 0.05, 2.1); this.box(wall, 0, 2.3, 2.5, 2.8, 2.7, 0.05);
      this.soft(this.mat(0xaeb4b6, 0.35, 0.9, 'brush', 0.3), 0.75, 2.05, 2.46, 0.75, 2.1, 0.03); this.soft(this.black, 0.75, 2.6, 2.44, 0.45, 0.7, 0.02); this.soft(this.steel, 0.46, 2.0, 2.42, 0.03, 0.16, 0.05); // 客室への扉
    }

    _desk() {
      const S = this.style, desk = this.desk = this.mat(S.desk, 0.62, 0, 'leather', 1.4), top = this.mat(new THREE.Color(S.desk).multiplyScalar(0.7).getHex(), 0.78, 0, 'leather', 1.6);
      const shape = new THREE.Shape(); shape.moveTo(-0.4, 1); shape.lineTo(-0.4, 2.0); shape.lineTo(-0.62, 2.03); shape.lineTo(-0.98, 1.963); shape.quadraticCurveTo(-1.05, 1.95, -1.045, 1.88); shape.lineTo(-0.95, 1); // 横から見た断面
      const g = new THREE.ExtrudeGeometry(shape, { depth: 2.7, bevelEnabled: false, curveSegments: 10 }), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * UV, u.getY(i) * UV);
      this.add(g, desk, -1.35, 0, 0).rotation.y = Math.PI / 2;
      // 計器盤。手前に起こし、上にひさしを付ける
      const P = this.panel = new THREE.Group(); P.position.set(EYE + 0.058, 2.236, 0.72); P.rotation.x = -0.3; P.scale.setScalar(0.9); this.group.add(P);
      this.soft(desk, 0, -0.03, -0.055, 0.92, 0.37, 0.1, P, 0.02); this.soft(this.trim, 0, 0, -0.004, 0.866, 0.296, 0.012, P, 0.004);
      const hood = this.soft(top, 0, 0.163, 0.035, 0.95, 0.024, 0.16, P, 0.011); hood.rotation.x = 0.12;
      for (const e of [-1, 1]) this.soft(top, e * 0.457, 0.01, -0.012, 0.02, 0.32, 0.075, P, 0.009);
      this.main = screen(0.84, 0.27, 1536, this.hsr ? 0.95 : this.night ? 0.8 : 0.5); this.main.mesh.position.z = 0.004; P.add(this.main.mesh);
      const ring = this.mat(0xb9c0c4, 0.22, 1, null), glass = this.gloss = new THREE.MeshStandardMaterial({ color: 0x1c1f21, roughness: 0.06, metalness: 1, envMap: this.env, envMapIntensity: this.night ? 0.6 : 1.3, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      if (this.hsr) this.add(new THREE.PlaneGeometry(0.84, 0.27), glass, 0, 0, 0.008, P);
      else for (const [cx, r] of [[300, 216], [760, 168], [1110, 168]]) {
        const R = r / 1536 * 0.84, X = (cx / 1536 - 0.5) * 0.84, pts = [[R - 0.004, 0], [R - 0.003, 0.007], [R + 0.001, 0.011], [R + 0.005, 0.009], [R + 0.007, 0]].map(([a, b]) => new THREE.Vector2(a, b)); // 金属の縁
        this.add(new THREE.LatheGeometry(pts, 72), ring, X, 0, 0.004, P).rotation.x = Math.PI / 2;
        const c = new THREE.SphereGeometry(R * 3, 40, 10, 0, TAU, 0, Math.asin(1 / 3)); c.translate(0, -R * 3 * Math.cos(Math.asin(1 / 3)), 0); this.add(c, glass, X, 0, 0.005, P).rotation.x = Math.PI / 2; // 少しふくらんだガラス
      }
      for (const [x, y] of [[-0.42, 0.137], [0.42, 0.137], [-0.42, -0.137], [0.42, -0.137]]) this.screw(x, y, 0.004, P);
      // 左: 時刻表と懐中時計
      const T = new THREE.Group(); T.position.set(EYE - 0.468, 2.228, 0.765); T.scale.setScalar(0.92); T.rotation.set(-0.3, 0.12, 0, 'YXZ'); this.group.add(T);
      this.soft(this.trim, 0, -0.01, -0.02, 0.21, 0.315, 0.036, T, 0.01); this.card = screen(0.185, 0.27, 512, this.night ? 0.42 : 0.12); this.card.mesh.position.z = 0.002; T.add(this.card.mesh);
      const R = 0.185 * 150 / 512; this.add(new THREE.TorusGeometry(R, 0.0042, 12, 60), ring, 0, 0.135 - 168 / 747 * 0.27, 0.004, T); this.add(new THREE.CircleGeometry(R, 48), glass, 0, 0.135 - 168 / 747 * 0.27, 0.006, T);
      this.soft(this.steel, 0, -0.148, 0.004, 0.17, 0.012, 0.012, T, 0.004); // 時刻表の押さえ
      // 右: スイッチ類と無線の受話器
      const colors = [0xe2e5e4, 0xe2e5e4, 0x2f8c4c, 0xe2e5e4, 0xc49a1c, 0xa82a20], names = ['前灯', '室内灯', '戸閉', 'ワイパ', '確認', '復帰'], K = new THREE.Group(); K.position.set(0.52, 2.09, 0.7); K.rotation.x = -0.75; this.group.add(K);
      this.soft(top, 0, 0, -0.045, 0.5, 0.17, 0.1, K, 0.014); const label = screen(0.46, 0.03, 1024, 0.15), lx = label.x; lx.fillStyle = '#1b2023'; lx.fillRect(0, 0, 1024, 80); lx.fillStyle = '#eef0ec'; lx.font = '600 40px ' + FONT; lx.textAlign = 'center'; label.mesh.position.set(0, 0.052, 0.0065); K.add(label.mesh);
      colors.forEach((c, i) => {
        const x = -0.19 + i * 0.076; lx.fillText(names[i], (x / 0.46 + 0.5) * 1024, 54);
        this.add(new THREE.CylinderGeometry(0.024, 0.026, 0.012, 28), this.steel, x, -0.012, 0.01, K).rotation.x = Math.PI / 2;
        this.add(new THREE.LatheGeometry([[0, 0.022], [0.013, 0.021], [0.017, 0.017], [0.018, 0]].map((p) => new THREE.Vector2(...p)), 28), this.mat(c, 0.3, 0, null), x, -0.012, 0.014, K).rotation.x = Math.PI / 2;
      });
      label.tex.needsUpdate = true;
      this.soft(this.black, 1.0, 2.2, 0.62, 0.06, 0.3, 0.045, undefined, 0.02); for (const y of [2.09, 2.31]) this.soft(this.black, 1.0, y, 0.65, 0.085, 0.075, 0.06, undefined, 0.025);
      const coil = []; for (let i = 0; i <= 220; i++) { const t = i / 220, a = t * TAU * 22; coil.push(new THREE.Vector3(1 + 0.2 * t + Math.cos(a) * 0.012, 2.05 - Math.sin(t * Math.PI) * 0.015 + Math.sin(a) * 0.012, 0.66 + Math.sin(t * Math.PI) * 0.1)); } // らせんのコード
      this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 440, 0.0035, 6), this.black, 0, 0, 0);
    }
    screw(x, y, z, parent) { this.add(new THREE.CylinderGeometry(0.0055, 0.006, 0.004, 16), this.steel, x, y, z, parent).rotation.x = Math.PI / 2; const s = this.box(this.black, x, y, z + 0.0021, 0.009, 0.0016, 0.0006, parent); s.rotation.z = x * 7 + y * 11; }

    _handle(spec) { // ワンハンドルマスコン。手前=力行、奥=ブレーキ
      const x = EYE + 0.62, H = new THREE.Group(); H.position.set(x, 2.02, 0.8); this.group.add(H);
      this.soft(this.desk, 0, 0, -0.02, 0.2, 0.17, 0.27, H, 0.016); this.soft(this.steel, 0.015, 0.0855, -0.02, 0.05, 0.004, 0.236, H, 0.0015);
      const plate = screen(0.05, 0.22, 192, this.night ? 0.6 : 0.15), c = plate.x, n = spec.powerNotches + spec.brakeNotches + 1, W = plate.c.width, h = plate.c.height; // 段の目盛り
      c.fillStyle = '#111518'; c.fillRect(0, 0, W, h); c.textAlign = 'right'; c.textBaseline = 'middle'; c.font = 'bold 50px ' + FONT;
      for (let i = 0; i <= n; i++) { const v = i - spec.brakeNotches - 1, y = 36 + i * (h - 72) / n; c.fillStyle = i === 0 ? '#ff5a45' : v < 0 ? '#ffc56b' : v ? '#8fd0ff' : '#fff'; c.fillText(i === 0 ? 'EB' : v < 0 ? 'B' + -v : v ? 'P' + v : 'N', 136, y); c.fillRect(150, y - 3, 34, 6); }
      plate.tex.needsUpdate = true; plate.mesh.rotation.x = -Math.PI / 2; plate.mesh.position.set(-0.045, 0.0875, -0.02); H.add(plate.mesh);
      this.soft(this.rubber, 0.015, 0.0865, -0.02, 0.026, 0.005, 0.216, H, 0.002);
      const L = this.lever = new THREE.Group(); L.position.set(0.015, 0, -0.02); H.add(L);
      this.add(new THREE.CylinderGeometry(0.0105, 0.013, 0.23, 24), this.steel, 0, 0.13, 0, L); this.add(new THREE.CylinderGeometry(0.017, 0.019, 0.03, 24), this.black, 0, 0.215, 0, L);
      const prof = [[0, -0.088], [0.014, -0.086], [0.022, -0.078], [0.0245, -0.06], [0.0215, -0.025], [0.021, 0], [0.0215, 0.025], [0.0245, 0.06], [0.022, 0.078], [0.014, 0.086], [0, 0.088]]; // 握り。指のかかる所を細くする
      this.add(new THREE.LatheGeometry(new THREE.SplineCurve(prof.map((p) => new THREE.Vector2(...p))).getPoints(50), 32), this.black, 0, 0.25, 0, L).rotation.z = Math.PI / 2;
      this.soft(this.mat(0xa82a20, 0.35, 0, null), 0, 0.272, 0, 0.036, 0.009, 0.02, L, 0.004);
    }

    _shade() { // 物が接する所の柔らかい陰
      const c = canvas(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 8, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(0.55, 'rgba(0,0,0,.34)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const soft = m.clone(); soft.opacity = 0.4; const put = (px, py, pz, w, h, rx, ry = 0) => { const s = this.add(new THREE.PlaneGeometry(w, h), ry ? soft : m, px, py, pz); s.rotation.set(rx, ry, 0, 'YXZ'); s.renderOrder = 1; }, slope = -Math.PI / 2 + 0.184;
      put(EYE + 0.045, 2.004, 0.8, 1.15, 0.38, slope); put(EYE - 0.475, 2.001, 0.82, 0.34, 0.3, slope); put(EYE + 0.62, 2.002, 0.81, 0.34, 0.4, slope); put(0.52, 2.011, 0.77, 0.66, 0.26, slope);
      for (const e of [-1, 1]) { put(e * 1.362, 2.0, 0.9, 1.6, 0.5, 0, Math.PI / 2); put(e * 1.362, 3.58, 1.4, 2.4, 0.4, 0, Math.PI / 2); }
      put(0, 3.59, 0.5, 3.2, 0.5, Math.PI / 2);
    }

    _glass() { // 前面ガラス(z=0.28)の汚れと映り込み、雨粒、ワイパー
      const W = this.wiper = new THREE.Group(); W.position.set(EYE + 0.05, 1.99, 0.25); this.group.add(W);
      this.soft(this.black, 0, 0.38, 0, 0.014, 0.76, 0.012, W, 0.004); this.soft(this.rubber, 0.012, 0.62, 0.012, 0.01, 0.62, 0.012, W, 0.003); this.add(new THREE.CylinderGeometry(0.02, 0.024, 0.03, 20), this.black, 0, 0, 0, W).rotation.x = Math.PI / 2;
      W.rotation.z = 1.35; this.wipe = 0;
      const D = screen(2.6, 1.3, 1024), x = D.x, w = D.c.width, h = D.c.height, r = RA.random(11), a = this.night ? 0.4 : 1; // 縁にたまる汚れと、ワイパーの拭き跡
      for (const [x0, y0, x1, y1, o] of [[0, h, 0, h * 0.72, 0.2], [0, 0, 0, h * 0.2, 0.1], [0, 0, w * 0.09, 0, 0.12], [w, 0, w * 0.91, 0, 0.12]]) { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(196,190,174,${o * a})`); g.addColorStop(1, 'rgba(196,190,174,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
      const cx = (EYE + 1.35) / 2.6 * w, cy = 1.32 / 1.3 * h, k = w / 2.6;
      for (let i = 0; i < 26; i++) { x.strokeStyle = `rgba(222,222,214,${(0.012 + r() * 0.03) * a})`; x.lineWidth = 1 + r() * 2.5; x.beginPath(); x.arc(cx, cy, (0.32 + r() * 0.62) * k, -2.8 + r() * 0.4, -0.4 - r() * 0.4); x.stroke(); }
      for (let i = 0; i < 150; i++) { x.fillStyle = `rgba(${r() < 0.4 ? '60,54,44' : '225,222,212'},${(0.08 + r() * 0.2) * a})`; x.beginPath(); x.arc(r() * w, r() * h, 0.5 + r() * 1.1, 0, TAU); x.fill(); }
      D.mesh.position.set(0, 2.66, 0.281); D.mesh.material.depthWrite = false; D.mesh.renderOrder = 4; this.group.add(D.mesh);
      if (!this.rain) return;
      const G = this.drops = screen(2.6, 1.3, 1536); G.mesh.position.set(0, 2.66, 0.28); G.mesh.material.depthWrite = false; G.mesh.renderOrder = 5; this.group.add(G.mesh);
      for (let i = 0; i < 420; i++) this._drop(0);
    }
    _drop(speed) {
      const { x, c } = this.drops, px = Math.random() * c.width, py = Math.random() * c.height, r = 1.5 + Math.random() ** 3 * 8, long = 1 + Math.random() * 0.35;
      if (speed > 8 && Math.random() < 0.3) { x.strokeStyle = 'rgba(214,226,232,.2)'; x.lineWidth = r * 0.7; x.lineCap = 'round'; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (px / c.width - 0.5) * speed * 1.4, py - speed * (0.6 + Math.random())); x.stroke(); } // 風で流れた跡
      x.drawImage(dropSprite(), px - r, py - r * long, r * 2, r * 2 * long);
    }
    _rain(dt, tunnel, speed) {
      const G = this.drops, x = G.x, px = (v) => (v + 1.3) / 2.6 * G.c.width, py = (v) => (3.31 - v) / 1.3 * G.c.height, k = G.c.width / 2.6;
      if (!tunnel) for (let n = dt * (170 + speed * 7); n > Math.random(); n--) this._drop(speed);
      const from = this.wiper.rotation.z; this.wipe += dt * 2.6; const to = this.wiper.rotation.z = 0.1 + Math.cos(this.wipe) * 1.25;
      x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); // 拭いた扇形を消す
      const cx = px(this.wiper.position.x), cy = py(this.wiper.position.y), a = -Math.PI / 2 - from, b = -Math.PI / 2 - to;
      x.arc(cx, cy, 0.94 * k, Math.min(a, b) - 0.02, Math.max(a, b) + 0.02); x.arc(cx, cy, 0.3 * k, Math.max(a, b) + 0.02, Math.min(a, b) - 0.02, true); x.fill();
      this.fade = (this.fade || 0) + dt; if (this.fade > 0.25) { x.fillStyle = 'rgba(0,0,0,.06)'; x.fillRect(0, 0, G.c.width, G.c.height); this.fade = 0; } // 拭かない所の粒も少しずつ流れ落ちる
      x.restore(); G.tex.needsUpdate = true;
    }

    // ---- 計器 ----
    _dial(cx, cy, R, val, top, step, minor, label, mark) {
      const x = this.main.x, A = (v) => (0.75 + RA.clamp(v / top, 0, 1.02) * 1.5) * Math.PI, at = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      const f = x.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R); f.addColorStop(0, this.night ? '#26332f' : '#23282b'); f.addColorStop(1, '#0b0d0e');
      x.fillStyle = f; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.fill();
      const ink = this.night ? '#d9f5d0' : '#f2f4f2'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let i = 0; i <= Math.round(top / minor); i++) {
        const v = i * minor, big = Math.abs(v / step - Math.round(v / step)) < 1e-6, a = A(v);
        x.strokeStyle = ink; x.lineWidth = big ? 6 : 2.5; x.beginPath(); x.moveTo(...at(a, R - 10)); x.lineTo(...at(a, R - (big ? 32 : 22))); x.stroke();
        if (big) { x.fillStyle = ink; x.font = `600 ${Math.round(R * 0.17)}px ${FONT}`; x.fillText(v, ...at(a, R - 34 - R * 0.13)); }
      }
      if (mark !== undefined) { const a = A(mark); x.fillStyle = '#ff4b38'; x.beginPath(); x.moveTo(...at(a, R - 24)); x.lineTo(...at(a - 0.055, R - 1)); x.lineTo(...at(a + 0.055, R - 1)); x.fill(); } // 制限速度
      x.fillStyle = ink; x.font = `${Math.round(R * 0.14)}px ${FONT}`; x.fillText(label, cx, cy + R * 0.62);
      const a = A(val); x.save(); x.shadowColor = 'rgba(0,0,0,.7)'; x.shadowBlur = 10; x.shadowOffsetY = 7; x.fillStyle = '#ff7043';
      x.beginPath(); x.moveTo(...at(a, R - 26)); x.lineTo(...at(a + Math.PI / 2, 7)); x.lineTo(...at(a + Math.PI, R * 0.2)); x.lineTo(...at(a - Math.PI / 2, 7)); x.fill(); x.restore();
      x.fillStyle = '#3a4145'; x.beginPath(); x.arc(cx, cy, R * 0.095, 0, TAU); x.fill(); x.fillStyle = '#6c757a'; x.beginPath(); x.arc(cx, cy - 2, R * 0.05, 0, TAU); x.fill();
      const v = x.createRadialGradient(cx, cy + R * 0.05, R * 0.78, cx, cy, R); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.6)'); x.fillStyle = v; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.fill(); // 縁の落とす陰
    }
    _lamps(X, Y, w, h, gap, sim) {
      const x = this.main.x, t = sim.train, on = this.blink;
      const list = [['戸閉', t.doorsClosed, '#7dff8a'], ['力行', t.traction > 0.02, '#8fd0ff'], ['制動', t.brake > 0.02, '#ffc56b'], ['ATS', sim.safety.state === 'warn' || sim.safety.state === 'brake', '#ffd400'], ['EB', sim.safety.vigilance && on, '#ff9d2e'], ['非常', t.emergency, '#ff5a45']];
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `bold ${Math.round(h * 0.56)}px ${FONT}`;
      list.forEach(([s, lit, c], i) => {
        const y = Y + i * (h + gap); x.save(); if (lit) { x.shadowColor = c; x.shadowBlur = 22; }
        x.fillStyle = lit ? c : '#20272b'; x.beginPath(); x.roundRect(X, y, w, h, 8); x.fill(); x.restore();
        x.strokeStyle = '#4b555b'; x.lineWidth = 2; x.stroke(); x.fillStyle = lit ? '#101010' : '#76828a'; x.fillText(s, X + w / 2, y + h / 2 + 2);
      });
    }
    _plate(w, h) { // 計器盤の地。塗装の細かいざらつき
      const c = canvas(w, h), x = c.getContext('2d'), r = RA.random(3); x.fillStyle = this.hsr ? '#05080b' : '#2b3234'; x.fillRect(0, 0, w, h); if (this.hsr) return c;
      for (let i = 0; i < 26000; i++) { x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.09)'; x.fillRect(r() * w, r() * h, 2, 2); }
      const g = x.createLinearGradient(0, 0, 0, h * 0.35); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); return c; // ひさしの陰
    }
    _main(sim) {
      const { x, c } = this.main, t = sim.train, bc = Math.max(0, t.brake / t.spec.serviceBrake * 400), amp = t.traction * 100, lim = sim.safety.limitKmh;
      x.drawImage(this.plate || (this.plate = this._plate(c.width, c.height)), 0, 0);
      const cy = c.height / 2;
      if (this.hsr) this._glassCockpit(sim, bc, amp, lim, cy);
      else {
        this._dial(300, cy, 216, t.kmh, this.top, this.step, this.step === 10 ? 2 : 5, 'km/h', lim);
        this._dial(760, cy, 168, bc, 600, 100, 20, 'BC kPa'); this._dial(1110, cy, 168, amp, 100, 20, 5, '出力 %');
      }
      this._lamps(1330, 20, 180, 66, 10, sim); this.main.tex.needsUpdate = true;
    }
    _glassCockpit(sim, bc, amp, lim, cy) { // 高速鉄道は液晶の表示
      const x = this.main.x, t = sim.train, A = (v) => (0.75 + RA.clamp(v / this.top, 0, 1) * 1.5) * Math.PI, cx = 300, over = t.kmh > lim;
      const arc = (a, b, r, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.arc(cx, cy, r, a, b); x.stroke(); };
      arc(A(0), A(this.top), 205, 24, '#1b262e'); arc(A(0), A(t.kmh), 205, 24, over ? '#ff5a45' : '#38c6f4'); arc(A(lim) - 0.015, A(lim) + 0.015, 205, 40, '#ff4b38');
      x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#8fa3af'; x.font = `26px ${FONT}`;
      for (let v = 0; v <= this.top; v += this.step) x.fillText(v, cx + Math.cos(A(v)) * 160, cy + Math.sin(A(v)) * 160);
      x.fillStyle = '#fff'; x.font = `600 118px ${FONT}`; x.fillText(Math.floor(t.kmh), cx, cy); x.fillStyle = '#8fa3af'; x.font = `30px ${FONT}`; x.fillText('km/h', cx, cy + 82);
      const S = sim.service, st = S.current, X = 590; x.textAlign = 'left';
      const text = (s, y, size, col) => { x.fillStyle = col; x.font = `600 ${size}px ${FONT}`; x.fillText(s, X, y, 690); };
      text('次の停車駅', 48, 28, '#8fa3af'); text(st.name, 104, 58, '#fff'); text((S.distance / 1000).toFixed(1) + ' km　制限 ' + lim + '　' + t.label(), 172, 38, '#cfe2ec');
      const bar = (y, s, v, top, col) => { text(s, y, 28, '#8fa3af'); x.fillStyle = '#1b262e'; x.fillRect(X, y + 26, 660, 34); x.fillStyle = col; x.fillRect(X, y + 26, 660 * RA.clamp(v / top, 0, 1), 34); };
      bar(256, `出力　${Math.round(amp)} %`, amp, 100, '#38c6f4'); bar(366, `ブレーキ　${Math.round(bc)} kPa`, bc, 600, '#ffb02e');
    }
    _card(sim) { // 懐中時計と、次からの停車駅
      const { x, c } = this.card, W = c.width, H = c.height, S = sim.service, cx = W / 2, cy = 168, R = 142, T = sim.time;
      x.fillStyle = '#23292c'; x.fillRect(0, 0, W, H); x.fillStyle = '#c9ced0'; x.beginPath(); x.arc(cx, cy, R + 14, 0, TAU); x.fill(); x.fillStyle = this.night ? '#d5e6c4' : '#fbfaf3'; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.fill();
      x.strokeStyle = x.fillStyle = '#16191b'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `600 36px ${FONT}`;
      for (let i = 0; i < 60; i++) { const a = i / 60 * TAU, r = R - (i % 5 ? 10 : 18); x.lineWidth = i % 5 ? 2 : 5; x.beginPath(); x.moveTo(cx + Math.sin(a) * (R - 3), cy - Math.cos(a) * (R - 3)); x.lineTo(cx + Math.sin(a) * r, cy - Math.cos(a) * r); x.stroke(); }
      for (let i = 3; i <= 12; i += 3) x.fillText(i, cx + Math.sin(i / 12 * TAU) * (R - 42), cy - Math.cos(i / 12 * TAU) * (R - 42));
      const hand = (a, l, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(cx - Math.sin(a) * 16, cy + Math.cos(a) * 16); x.lineTo(cx + Math.sin(a) * l, cy - Math.cos(a) * l); x.stroke(); x.lineCap = 'butt'; };
      hand(T / 43200 * TAU, R * 0.52, 12, '#16191b'); hand(T / 3600 * TAU, R * 0.8, 8, '#16191b'); hand(Math.floor(T) / 60 * TAU, R * 0.86, 3, '#c8281e');
      const y0 = 336, h = (H - y0 - 10) / 4, i0 = Math.max(0, S.stops.indexOf(S.current)); x.fillStyle = this.night ? '#cfc6a4' : '#f6f1dc'; x.fillRect(12, y0, W - 24, H - y0 - 10);
      for (let i = 0; i < 4; i++) {
        const st = S.stops[i0 + i], y = y0 + h * i; if (i === 0) { x.fillStyle = '#ffd35c'; x.fillRect(12, y, W - 24, h); }
        x.strokeStyle = '#8c8569'; x.lineWidth = 2; x.strokeRect(12, y, W - 24, h); if (!st) continue;
        const time = st.dep !== null ? st.dep : st.arr; x.fillStyle = '#1b1b18'; x.font = `600 46px ${FONT}`; x.textAlign = 'left'; x.fillText(st.name, 26, y + h / 2 + 2, 262); x.textAlign = 'right'; x.fillText(RA.hms(time).slice(-8), W - 26, y + h / 2 + 2, 180);
      }
      this.card.tex.needsUpdate = true;
    }

    update(sim) {
      const t = sim.train, p = sim.route.at(t.s), now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000), tunnel = sim.route.kindAt(t.s) === 'tunnel'; this.last = now;
      this.group.position.set(p.x, p.y, p.z); this.group.rotation.set(Math.atan(p.g / 1000), -p.h, 0, 'YXZ');
      const goal = t.handle * 0.075; this.angle = this.angle === null ? goal : this.angle + (goal - this.angle) * Math.min(1, dt * 16); this.lever.rotation.x = this.angle;
      const light = tunnel ? 0.4 : 1; this.light += (light - this.light) * Math.min(1, dt * 4); // トンネルでは車内も暗くなる
      if (this.light !== this.lit) { for (const { m, base, env } of this.mats) { m.color.copy(base).multiplyScalar(this.light); m.envMapIntensity = env * this.light; } this.lit = this.light; }
      if (this.drops) this._rain(dt, tunnel, Math.abs(t.v));
      if (now - this.drawn > 40) { this.blink = now % 600 < 380; this._main(sim); this.drawn = now; }
      const sec = Math.floor(sim.time); if (sec !== this.sec) { this.sec = sec; this._card(sim); }
    }
  };
})(window.RA = window.RA || {});
