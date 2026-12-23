// 写真テクスチャの材質と、線路に沿った面・部品の配置。画像は lib/textures.js(RA.textures)
(function (RA) {
  const TAU = Math.PI * 2, images = {}, canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const wrap = (t, srgb) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  // 画像は最初に使う時に1回だけ読む。avg = 平均色(材質の色を合わせるため)
  const load = (name) => images[name] || (images[name] = Promise.all(['map', 'normal'].map((k) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = RA.textures[name][k]; }))).then(([a, b]) => {
    const c = canvas(16, 16), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data, avg = new THREE.Color(0, 0, 0), q = new THREE.Color();
    for (let i = 0; i < d.length; i += 4) { q.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); avg.r += q.r / 256; avg.g += q.g / 256; avg.b += q.b / 256; }
    return { map: wrap(new THREE.Texture(a), true), normal: wrap(new THREE.Texture(b)), avg };
  }));
  // 同じ模様の繰り返しを目立たなくする: ずらした2枚をむらに沿って混ぜ、明るさにもむらを付ける
  const NOISE = `
    float raHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
    float raNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(raHash(i), raHash(i + vec2(1, 0)), f.x), mix(raHash(i + vec2(0, 1)), raHash(i + vec2(1, 1)), f.x), f.y); }
    float raFine, raMix; // むらは1画素に1回だけ計算し、色と凹凸で使い回す
    vec4 raTex(sampler2D t, vec2 uv) { return mix(texture2D(t, uv), texture2D(t, uv + vec2(0.37, 0.61)), raMix); }`;
  const breakUp = (m, vary, sat) => {
    m.onBeforeCompile = (s) => {
      const C = THREE.ShaderChunk, f = vary.toFixed(2);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE)
        .replace('#include <map_fragment>', '#ifdef USE_MAP\n raFine = raNoise(vMapUv * 1.7 + 5.0); raMix = smoothstep(0.42, 0.58, raFine);\n#endif\n' + C.map_fragment.replace('texture2D( map, vMapUv )', 'raTex( map, vMapUv )') + `\n#ifdef USE_MAP\n diffuseColor.rgb *= 1.0 + ${f} * (raNoise(vMapUv * 0.45) + 0.6 * raFine - 0.8);\n diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.21, 0.72, 0.07))), diffuseColor.rgb, ${sat.toFixed(2)});\n#endif`)
        .replace('#include <normal_fragment_maps>', C.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv )', 'raTex( normalMap, vNormalMapUv )'));
    };
    m.customProgramCacheKey = () => 'raPhoto' + vary + '/' + sat;
  };
  // 写真の材質。color = 仕上がりの平均色(hue = 色味を合わせる強さ、sat = 鮮やかさ)。glow = 照明に照らされている度合い(夜・地下)。tint = 頂点の色を使う
  RA.photo = function (name, { color, rough = 0.95, bump = 1, vary = 0.35, glow = 0, tint = false, wet = false, envMap = null, env = 0.5, hue = 0.5, sat = 1, size = RA.textures[name].size }) {
    const c = new THREE.Color(color); if (wet) { c.multiplyScalar(0.62); rough *= 0.42; }
    const m = new THREE.MeshStandardMaterial({ color: c.clone(), roughness: rough, envMap, envMapIntensity: env, side: THREE.DoubleSide, vertexColors: tint });
    m.userData.size = size; breakUp(m, vary, sat);
    if (glow) { m.emissive.copy(c).multiplyScalar(glow); }
    load(name).then(({ map, normal, avg }) => {
      const lum = (q) => 0.21 * q.r + 0.72 * q.g + 0.07 * q.b, fit = (q) => { const k = lum(q) / lum(avg), mix = (v, a) => Math.min(4, k * (1 - hue) + v / a * hue); return q.setRGB(mix(q.r, avg.r), mix(q.g, avg.g), mix(q.b, avg.b)); }; // 明るさは合わせ、色味は写真を活かす
      m.map = map; m.normalMap = normal; m.normalScale.set(bump, bump); fit(m.color); if (glow) { m.emissiveMap = map; fit(m.emissive); } m.needsUpdate = true;
    }).catch((e) => console.error('テクスチャを読めませんでした: ' + name, e));
    return m;
  };
  // canvas に描いた模様の材質。draw(x, w, 高さ用か) を色と凹凸で2回呼ぶ。size = 模様1枚の実寸(m)
  RA.pattern = function (size, draw, { rough = 0.7, metal = 0, bump = 1, glow = 0, envMap = null, env = 0.5, color = 0xffffff } = {}) {
    const t = [false, true].map((h) => { const c = canvas(256, 256); draw(c.getContext('2d'), 256, h); return wrap(new THREE.CanvasTexture(c), !h); });
    const m = new THREE.MeshStandardMaterial({ color, map: t[0], bumpMap: t[1], bumpScale: bump, roughness: rough, metalness: metal, envMap, envMapIntensity: env, side: THREE.DoubleSide });
    if (glow) { m.emissive.setScalar(glow); m.emissiveMap = t[0]; } m.userData.size = size; return m;
  };
  RA.skyMap = function (time, rain) { // レールや濡れた面に映る空
    const [top, low, ground] = rain && time !== 'night' ? ['#7d878f', '#b4bcc0', '#5d5f5b'] : { day: ['#4f8fd0', '#e6eff4', '#77755f'], dusk: ['#3d4f7f', '#f3b68a', '#5a5048'], night: ['#04060b', '#1b2434', '#0b0d0f'] }[time];
    const c = canvas(64, 128), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, top); g.addColorStop(0.47, low); g.addColorStop(0.53, ground); g.addColorStop(1, ground); x.fillStyle = g; x.fillRect(0, 0, 64, 128);
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  };

  // RA.ribbon の写真用。profile(s) → [[右へのずれ, 高さ, 色の倍率], ...]、null で線を切る。角は立て、模様は実寸で貼る
  RA.surface = function (route, s0, s1, profile, mat, o, step = 10) {
    const n = Math.max(1, Math.ceil((s1 - s0) / step)), pos = [], uv = [], col = [], idx = [], size = mat.userData.size || 1, base = Math.floor(s0 / size) * size; let W = 0;
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n, c = route.at(s), cs = Math.cos(c.h), sn = Math.sin(c.h), pr = profile(s); let u = 0, w = 0;
      const put = (p, v) => { pos.push(c.x + cs * p[0] - o.x, c.y + p[1], c.z + sn * p[0] - o.z); uv.push(v / size, (s - base) / size); const t = p[2] === undefined ? 1 : p[2]; if (t.length) col.push(...t); else col.push(t, t, t); w++; };
      for (let k = 1; k < pr.length; k++) { const a = pr[k - 1], b = pr[k]; if (!a || !b) { u = 0; continue; } put(a, u); u += Math.hypot(b[0] - a[0], b[1] - a[1]); put(b, u); }
      W = w; if (i) for (let k = 0; k < W; k += 2) { const a = (i - 1) * W + k, b = i * W + k; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.position.set(o.x, 0, o.z); return m;
  };

  // 形の部品 [[geometry, x, y, z, 回転z, 回転x], ...] を1つにまとめる
  RA.merge = function (parts) {
    const out = { position: [], normal: [], uv: [] }, d = new THREE.Object3D();
    for (const [geo, x = 0, y = 0, z = 0, rz = 0, rx = 0] of parts) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone(); d.position.set(x, y, z); d.rotation.set(rx, 0, rz); d.updateMatrix(); g.applyMatrix4(d.matrix);
      for (const k in out) { const a = g.attributes[k].array; for (let i = 0; i < a.length; i++) out[k].push(a[i]); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2)); g.userData.shared = true; return g;
  };
  RA.block = function (a, b, c, size = 1) { // 模様を実寸で貼った箱
    const g = new THREE.BoxGeometry(a, b, c), u = g.attributes.uv, S = [[c, b], [c, b], [a, c], [a, c], [a, b], [a, b]]; for (let i = 0; i < 24; i++) u.setXY(i, u.getX(i) * S[i >> 2][0] / size, u.getY(i) * S[i >> 2][1] / size); return g;
  };
  RA.Props = class { // 同じ形と材質の部品をまとめて1回で描く(RA.Boxes の形が自由な版)
    constructor(route, o) { this.route = route; this.o = o; this.sets = new Map(); this.d = new THREE.Object3D(); }
    add(geo, mat, s, off, y, { scale = [1, 1, 1], turn = 0, roll = 0, tone = null } = {}) {
      const p = this.route.at(s, off), d = this.d; d.position.set(p.x - this.o.x, p.y + y, p.z - this.o.z); d.rotation.set(Math.atan(p.g / 1000), -p.h + turn, roll, 'YXZ'); d.scale.set(...scale); d.updateMatrix();
      let m = this.sets.get(geo); if (!m) this.sets.set(geo, m = new Map()); if (!m.has(mat)) m.set(mat, []); m.get(mat).push([d.matrix.clone(), tone]);
    }
    flush(group) {
      const out = [], c = new THREE.Color();
      for (const [geo, by] of this.sets) for (const [mat, list] of by) {
        const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(([x, t], i) => { m.setMatrixAt(i, x); if (t !== null) m.setColorAt(i, t.isColor ? t : c.setScalar(t)); });
        m.position.set(this.o.x, 0, this.o.z); m.computeBoundingSphere(); group.add(m); out.push(m);
      }
      return out;
    }
  };

  // ---- 部品の形 ----
  const box = (a, b, c) => new THREE.BoxGeometry(a, b, c), cyl = (a, b, h, n = 10) => new THREE.CylinderGeometry(a, b, h, n);
  let shapes; RA.shapes = () => shapes || (shapes = {
    sleeper: (() => { // PCまくらぎ。中央が低く、上が狭い
      const S = [[-1, -0.185, 0.085], [-0.82, -0.162, 0.095], [-0.36, -0.162, 0.095], [-0.2, -0.186, 0.085], [0.2, -0.186, 0.085], [0.36, -0.162, 0.095], [0.82, -0.162, 0.095], [1, -0.185, 0.085]], pos = [], uv = [];
      const tri = (...p) => p.forEach((q) => { pos.push(q[0], q[1], q[2]); uv.push(q[0] / 2.7, (q[2] + q[1]) / 2.7); }), quad = (a, b, c, d) => tri(a, b, c, a, c, d), pt = ([x, y, w], k) => [[x, -0.34, 0.13], [x, y, w], [x, y, -w], [x, -0.34, -0.13]][k];
      for (let i = 1; i < S.length; i++) for (let k = 0; k < 3; k++) quad(pt(S[i - 1], k), pt(S[i], k), pt(S[i], k + 1), pt(S[i - 1], k + 1));
      quad(pt(S[0], 0), pt(S[0], 1), pt(S[0], 2), pt(S[0], 3)); const e = S[S.length - 1]; quad(pt(e, 3), pt(e, 2), pt(e, 1), pt(e, 0));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); g.userData.shared = true; return g;
    })(),
    sleeperFar: (() => { // 遠く用: 上面と手前・奥の面だけ
      const g = new THREE.BufferGeometry(), p = [-1, -0.17, 0.09, 1, -0.17, 0.09, 1, -0.17, -0.09, -1, -0.17, -0.09, -1, -0.23, 0.1, 1, -0.23, 0.1]; g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0.3, 0.95, 0, 0.3, 0.95], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(p.flatMap((v, i) => (i % 3 === 0 ? [v / 2.7, p[i + 2] / 2.7] : [])), 2)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 1, 4, 1, 0]); g.userData.shared = true; return g;
    })(),
    clips: RA.merge([-0.55, 0.55].flatMap((x) => [[box(0.2, 0.012, 0.15), x, -0.158, 0], ...[-1, 1].map((e) => [box(0.055, 0.034, 0.09), x + e * 0.075, -0.136, 0])])), // レールの締結装置
    stone: (() => { const g = new THREE.OctahedronGeometry(1, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.78 + 0.32 * Math.abs(Math.sin(x * 5.1 + y * 9.7 + z * 13.3)); p.setXYZ(i, x * k, y * k * 0.75, z * k); } g.computeVertexNormals(); g.userData.shared = true; return g; })(),
    pole: RA.merge([[cyl(0.13, 0.18, 1, 14)]]),
    beam: RA.merge([[box(10, 0.07, 0.07), 0, 0.2], [box(10, 0.07, 0.07), 0, -0.2], ...Array.from({ length: 16 }, (_, i) => [box(0.74, 0.035, 0.035), -4.69 + i * 0.625, 0, 0, i % 2 ? 0.57 : -0.57])]), // 架線柱のビーム
    hanger: RA.merge([[box(0.05, 0.62, 0.05), 0, 0.31], [cyl(0.055, 0.055, 0.2, 10), 0, 0.02], [box(0.9, 0.035, 0.035), 0.4, -0.12, 0, 0.12]]),
    column: RA.merge([[box(0.2, 1, 0.014), 0, 0, 0.1], [box(0.2, 1, 0.014), 0, 0, -0.1], [box(0.012, 1, 0.2)]]), // H形鋼
    bench: RA.merge([...[-0.9, -0.3, 0.3, 0.9].flatMap((z) => [[box(0.42, 0.04, 0.5), 0, 0.42, z], [box(0.04, 0.42, 0.5), 0.22, 0.66, z, -0.14]])]),
    benchLeg: RA.merge([[box(0.06, 0.05, 2.4), 0, 0.37, 0], ...[-0.8, 0.8].flatMap((z) => [[box(0.06, 0.36, 0.06), 0, 0.18, z], [box(0.4, 0.03, 0.07), 0, 0.015, z]])]),
    torso: RA.merge([[new THREE.LatheGeometry([[0.001, 0.76], [0.15, 0.77], [0.155, 0.95], [0.15, 1.05], [0.185, 1.28], [0.17, 1.38], [0.07, 1.45], [0.045, 1.5]].map((p) => new THREE.Vector2(...p)), 10)], ...[-1, 1].map((e) => [cyl(0.05, 0.04, 0.6, 6), e * 0.215, 1.09, 0.01, e * 0.1])]).scale(1, 1, 0.68),
    legs: RA.merge([...[-1, 1].flatMap((e) => [[cyl(0.075, 0.055, 0.78, 6), e * 0.08, 0.42, 0], [box(0.09, 0.07, 0.25), e * 0.085, 0.035, 0.05]])]),
    head: RA.merge([[new THREE.SphereGeometry(0.1, 10, 7), 0, 1.6, 0.01], [cyl(0.045, 0.05, 0.1, 6), 0, 1.49, 0]]).scale(0.92, 1, 1),
    hair: RA.merge([[new THREE.SphereGeometry(0.112, 10, 5, 0, TAU, 0, 1.75), 0, 1.615, -0.018, 0, -0.35]]).scale(0.94, 1, 1),
    // 遠くの乗客用
    legsFar: RA.merge([[cyl(0.13, 0.1, 0.8, 4), 0, 0.42, 0]]), torsoFar: RA.merge([[cyl(0.2, 0.18, 0.7, 5), 0, 1.1, 0]]).scale(1, 1, 0.68), headFar: RA.merge([[new THREE.OctahedronGeometry(0.115, 0), 0, 1.59, 0]]),
    flat: RA.merge([[new THREE.PlaneGeometry(1, 1), 0, 0, 0, 0, -Math.PI / 2]]),
  });
  let blob; RA.blobMat = () => blob || (blob = (() => { // 足元の柔らかい影
    const c = canvas(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 3, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(0.5, 'rgba(0,0,0,.26)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  })());
})(window.RA = window.RA || {});
