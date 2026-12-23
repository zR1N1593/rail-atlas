// 写真がない建物の外壁。大きさから種類を推定し、種類ごとの模様(4柱間×4階ぶん、12m×13.2m)を繰り返し貼る。
(function (RA) {
  const C = 128, N = 4; // 1柱間=3m, 1階=3.3m を C 画素で描く
  const hex = (...l) => l.map((h) => new THREE.Color(h));
  const TINT = {
    house: hex(0xf1ece0, 0xe3d8c4, 0xf6f5f1, 0xd6cec0, 0xcfd3d4, 0xe9dcc9, 0xb9aa96, 0x9aa0a3),
    flat: hex(0xf3efe6, 0xe4d9c6, 0xffffff, 0xcbb59b, 0xb48e72, 0xdedfdd, 0x9f7a62, 0xe9e2d2),
    ribbon: hex(0xe9e9e6, 0xcfd2d3, 0xbfb8ab, 0xf5f4f0, 0xa9aeb1), grid: hex(0xe2dccf, 0xc9c3b6, 0xf0eee9, 0xa88f7b, 0xb9bec1, 0x8f7565),
    glass: hex(0xffffff, 0xe3edf2, 0xcfdde4, 0xd9e2dc), public: hex(0xf0e9da, 0xe2d6c0, 0xf7f5ef, 0xc9a98a),
  };
  const TILE = hex(0x4a4f57, 0x6b4a3e, 0x59636b, 0x75675a, 0x3f4a50, 0x7d5243, 0x565b5e), FLATROOF = hex(0x9c9d9a, 0x8a9a8c, 0xb4b2ab, 0x83878a, 0xa39c90, 0x7f9184);

  const glass = (x, r, a, b, w, h) => { // 空の映り込みと、ところどころカーテン
    const g = x.createLinearGradient(0, b, 0, b + h), d = r() * 26; g.addColorStop(0, `rgb(${150 + d},${176 + d},${192 + d})`); g.addColorStop(1, `rgb(${62 + d},${82 + d},${96 + d})`);
    x.fillStyle = g; x.fillRect(a, b, w, h); if (r() < 0.35) { x.fillStyle = 'rgba(226,221,208,.75)'; x.fillRect(a, b, w * (0.3 + r() * 0.6), h); }
  };
  const frame = (x, a, b, w, h, c = '#5b6266', t = 3) => { x.strokeStyle = c; x.lineWidth = t; x.strokeRect(a, b, w, h); };
  // 各種類の1マスを描く。glow(a,b,w,h) は夜に光る所
  const DRAW = {
    house(x, r, i, j, glow) {
      x.strokeStyle = 'rgba(90,85,75,.16)'; x.lineWidth = 1; for (let y = 8; y < C; y += 11) { x.beginPath(); x.moveTo(0, y); x.lineTo(C, y); x.stroke(); }
      if (r() < 0.38) return; const w = 44 + r() * 36, h = r() < 0.3 ? 62 : 44, a = (C - w) / 2, b = 34;
      glass(x, r, a, b, w, h); frame(x, a, b, w, h, '#e9e9e6', 5); frame(x, a - 3, b - 3, w + 6, h + 6, 'rgba(60,60,60,.45)', 2); x.fillStyle = '#d8d8d4'; x.fillRect(C / 2 - 2, b, 4, h); glow(a, b, w, h);
    },
    flat(x, r, i, j, glow) { // マンション: ベランダ
      x.fillStyle = '#7d8588'; x.fillRect(0, 14, C, 66); glass(x, r, 14, 20, 98, 60); frame(x, 14, 20, 98, 60, '#d5d8d8', 4); x.fillStyle = '#d5d8d8'; x.fillRect(62, 20, 4, 60);
      const s = x.createLinearGradient(0, 14, 0, 44); s.addColorStop(0, 'rgba(15,18,22,.6)'); s.addColorStop(1, 'rgba(15,18,22,0)'); x.fillStyle = s; x.fillRect(0, 14, C, 30);
      x.fillStyle = '#fff'; x.fillRect(0, 76, C, C - 76); x.fillStyle = 'rgba(70,70,70,.55)'; x.fillRect(0, 74, C, 4); x.fillStyle = 'rgba(60,60,60,.18)'; x.fillRect(0, C - 8, C, 8);
      if (i % 2 === 0) { x.fillStyle = '#eceae5'; x.fillRect(0, 0, 9, C); } if (r() < 0.25) { x.fillStyle = ['#d8dfe6', '#e6cfcf', '#d9e3cf'][Math.floor(r() * 3)]; x.fillRect(24 + r() * 40, 58, 26, 22); }
      glow(16, 22, 94, 50);
    },
    ribbon(x, r, i, j, glow) { // 横長の窓が続くオフィス
      for (let k = 0; k < 4; k++) glass(x, r, k * 32, 30, 32, 62); x.fillStyle = '#596064'; for (let k = 0; k < 4; k++) x.fillRect(k * 32, 30, 2, 62);
      x.fillStyle = 'rgba(40,45,50,.6)'; x.fillRect(0, 26, C, 5); x.fillStyle = 'rgba(255,255,255,.7)'; x.fillRect(0, 92, C, 4); x.fillStyle = 'rgba(80,80,80,.2)'; x.fillRect(0, C - 2, C, 2); glow(0, 31, C, 60);
    },
    grid(x, r, i, j, glow) { // 四角い窓が並ぶビル
      x.strokeStyle = 'rgba(80,72,62,.16)'; x.lineWidth = 1; for (let y = 0; y < C; y += 16) { x.beginPath(); x.moveTo(0, y); x.lineTo(C, y); x.stroke(); }
      for (const a of [12, 70]) { glass(x, r, a, 28, 46, 64); frame(x, a, 28, 46, 64, '#4d5458', 4); x.fillStyle = 'rgba(20,20,20,.35)'; x.fillRect(a, 28, 46, 6); x.fillStyle = 'rgba(255,255,255,.6)'; x.fillRect(a - 3, 92, 52, 4); glow(a, 32, 46, 58); }
    },
    glass(x, r, i, j, glow) { // ガラス張りの高層ビル
      for (const a of [0, 64]) { glass(x, r, a, 0, 64, 98); x.fillStyle = '#4c5d69'; x.fillRect(a, 98, 64, 30); x.fillStyle = '#c9d2d6'; x.fillRect(a, 0, 3, C); }
      x.fillStyle = 'rgba(210,218,222,.8)'; x.fillRect(0, 96, C, 3); x.fillRect(0, C - 3, C, 3); glow(3, 4, 58, 88); if (r() < 0.6) glow(67, 4, 58, 88);
    },
    public(x, r, i, j, glow) { // 校舎・公共施設: 柱と大きな窓
      for (let k = 0; k < 3; k++) glass(x, r, 16 + k * 34, 26, 34, 68); frame(x, 16, 26, 102, 68, '#e2e4e2', 5); x.fillStyle = '#e2e4e2'; x.fillRect(48, 26, 4, 68); x.fillRect(82, 26, 4, 68); x.fillRect(16, 50, 102, 3);
      x.fillStyle = 'rgba(70,65,55,.16)'; x.fillRect(0, 0, 3, C); x.fillRect(9, 0, 4, C); x.fillStyle = 'rgba(90,85,75,.3)'; x.fillRect(0, C - 10, C, 4); glow(18, 28, 98, 64);
    },
  };
  const paint = (style) => {
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = C * N; return c; }, day = mk(), lit = mk(), x = day.getContext('2d'), y = lit.getContext('2d'), r = RA.random(style.length * 31 + style.charCodeAt(0));
    x.fillStyle = '#fff'; x.fillRect(0, 0, C * N, C * N); y.fillStyle = '#000'; y.fillRect(0, 0, C * N, C * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      x.save(); x.translate(i * C, j * C); x.beginPath(); x.rect(0, 0, C, C); x.clip();
      DRAW[style](x, r, i, j, (a, b, w, h) => { if (r() < (style === 'public' ? 0.2 : 0.42)) { const v = 150 + r() * 105; y.fillStyle = `rgb(${v},${v * 0.86},${v * 0.62})`; y.fillRect(i * C + a, j * C + b, w, h); } }); x.restore();
    }
    return [day, lit].map((c) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
  };

  function grain() { // 壁の細かいむらと、ごく薄い目地。中間の明るさを基準に、写真へ掛け合わせる
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), r = RA.random(23);
    x.fillStyle = '#808080'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) { const v = r() < 0.5 ? 60 : 200, a = r() * S, b = r() * S, w = 6 + r() * 34; x.fillStyle = `rgba(${v},${v},${v},.05)`; for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { x.beginPath(); x.ellipse(a + dx, b + dy, w, w * (0.5 + r() * 0.2), 0, 0, 6.3); x.fill(); } }
    const d = x.getImageData(0, 0, S, S); for (let i = 0; i < d.data.length; i += 4) { const n = (r() - 0.5) * 46; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0);
    x.fillStyle = 'rgba(40,40,40,.22)'; for (const q of [0, 128]) { x.fillRect(0, q, S, 1.5); x.fillRect(q, 0, 1.2, S); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  }

  // 航空写真の色の補正。日陰は青く暗く写るので、暗い所ほど青みを抜いて明るくする。明るい所と、看板や屋根などの鮮やかな色は残す。
  // 建物と地面の両方で使い、色調を揃える
  RA.photoTone = `
    vec3 photoTone(vec3 c) {
      c *= vec3(1.045, 1.0, 0.945);
      float l = dot(c, vec3(0.3, 0.59, 0.11)), hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), sat = (hi - lo) / max(hi, 0.001);
      float shade = 1.0 - smoothstep(0.02, 0.32, l), cool = smoothstep(0.0, 0.05, c.b - c.r + 0.02) * (1.0 - smoothstep(0.65, 0.9, sat));
      c = mix(c, l * vec3(1.05, 1.0, 0.93), cool * (0.12 + 0.34 * shade));
      l = dot(c, vec3(0.3, 0.59, 0.11)); c = max(mix(vec3(l), c, 1.22), 0.0); // 補正で薄くなった色を戻す
      return pow(max(c, 0.0), vec3(mix(1.0, 0.85, shade)));
    }`;

  RA.Facades = class {
    constructor(env, renderer) {
      this.bc1 = !!renderer && renderer.extensions.has('WEBGL_compressed_texture_s3tc') && renderer.extensions.has('WEBGL_compressed_texture_s3tc_srgb'); this.grain = grain();
      this.styles = Object.keys(DRAW); this.photos = env.time !== 'night'; this.photoGlow = env.time === 'dusk' ? 0.25 : env.weather === 'rain' ? 0.35 : 0.68; // 夜は写真が暗いだけなので、窓明かりのある模様を使う
      this.mats = this.styles.map((s) => {
        const [map, lit] = paint(s), m = new THREE.MeshLambertMaterial({ vertexColors: true, map, side: THREE.DoubleSide });
        if (env.time !== 'day') { m.emissive.set(0xffffff); m.emissiveMap = lit; m.emissiveIntensity = env.time === 'night' ? 0.85 : 0.45; }
        return m;
      });
      this.roof = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    }
    // 航空写真の壁。そのまま貼ると「日陰が青暗い」「近くでぼやける」ので、写真の内容は変えずに見え方だけを整える:
    // 日陰を明るく自然な色に戻し、輪郭を少し立て、近づいたときだけ壁の細かい凹凸を足す
    photo(map) {
      const m = new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveIntensity: this.photoGlow, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        s.uniforms.grain = { value: this.grain };
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal; uniform sampler2D grain;' + RA.photoTone)
          .replace('#include <map_fragment>', `
            vec3 pc = texture2D(map, vMapUv).rgb, soft = texture2D(map, vMapUv, 2.0).rgb;
            pc = max(pc + (pc - soft) * 0.3, pc * 0.5);
            pc = photoTone(pc);
            float far = length(vViewPosition), close = 1.0 - smoothstep(25.0, 130.0, far);
            if (close > 0.0) {
              vec3 fn = normalize(cross(dFdx(vLocal), dFdy(vLocal))); vec2 wall = abs(fn.y) > 0.6 ? vLocal.xz : vec2(dot(vLocal.xz, normalize(vec2(-fn.z, fn.x))), vLocal.y);
              float g1 = texture2D(grain, wall / 3.2).r, g2 = texture2D(grain, wall / 11.0 + 0.37).r;
              pc *= 1.0 + ((g1 - 0.5) * 0.42 + (g2 - 0.5) * 0.3) * close;
            }
            diffuseColor.rgb *= pc;`)
          .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= pc;');
      };
      m.customProgramCacheKey = () => 'photo-wall';
      return m;
    }
    // 高さ(m)・広さ(m2)から種類、壁の色、屋根の色を決める。同じ建物はいつも同じになる
    pick(h, area, seed) {
      const r = RA.random(seed)(), s = h < 11 && area < 450 ? 'house' : h > 75 ? (r < 0.6 ? 'glass' : 'ribbon') : h < 26 && area > 900 ? (r < 0.75 ? 'public' : 'ribbon') : h < 48 && area < 1100 ? (r < 0.55 ? 'flat' : r < 0.8 ? 'grid' : 'ribbon') : r < 0.3 ? 'flat' : r < 0.55 ? 'grid' : r < 0.8 ? 'ribbon' : 'glass';
      const t = TINT[s], f = s === 'house' ? TILE : FLATROOF;
      return { style: this.styles.indexOf(s), wall: t[seed % t.length], roof: f[(seed >> 3) % f.length] };
    }
  };
})(window.RA = window.RA || {});
