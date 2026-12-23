// 3D部品の共通処理: 線路に沿った押し出し、箱のまとめ描き、文字の板
(function (RA) {
  const mats = {};
  RA.mat = (color, opt = {}) => {
    const { basic, ...rest } = opt, k = color + JSON.stringify(opt);
    return mats[k] || (mats[k] = basic ? new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...rest }) : new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, flatShading: true, ...rest }));
  };
  // profile(s, 線路の高さ) → [[右へのずれ, レール面からの高さ], ...] を s0〜s1 で押し出す
  RA.ribbon = function (route, s0, s1, profile, mat, o, step = 10) {
    const n = Math.max(1, Math.ceil((s1 - s0) / step)), pos = [], idx = []; let m = 0;
    for (let i = 0; i <= n; i++) {
      const s = s0 + (s1 - s0) * i / n, c = route.at(s), pr = profile(s, c.y); m = pr.length;
      for (const [off, h] of pr) pos.push(c.x + Math.cos(c.h) * off - o.x, c.y + h, c.z + Math.sin(c.h) * off - o.z);
      if (i) for (let k = 0; k < m - 1; k++) { const a = (i - 1) * m + k, b = i * m + k; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat); mesh.position.set(o.x, 0, o.z);
    return mesh;
  };
  const cube = new THREE.BoxGeometry(1, 1, 1);
  RA.Boxes = class { // 同じ材質の箱をまとめて1回で描く
    constructor(route, o) { this.route = route; this.o = o; this.sets = new Map(); this.d = new THREE.Object3D(); }
    add(mat, s, off, y, sx, sy, sz) { // sx=横 sy=高さ sz=進行方向、y=箱の中心(レール面から)
      const p = this.route.at(s, off), d = this.d;
      d.position.set(p.x - this.o.x, p.y + y, p.z - this.o.z); d.rotation.y = -p.h; d.scale.set(sx, sy, sz); d.updateMatrix();
      if (!this.sets.has(mat)) this.sets.set(mat, []);
      this.sets.get(mat).push(d.matrix.clone());
    }
    flush(group) {
      for (const [mat, list] of this.sets) {
        const m = new THREE.InstancedMesh(cube, mat, list.length);
        list.forEach((x, i) => m.setMatrixAt(i, x));
        m.position.set(this.o.x, 0, this.o.z); m.computeBoundingSphere(); group.add(m);
      }
    }
  };
  RA.board = function (w, h, draw) { // canvas に描いた板
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
    draw(c.getContext('2d'), c.width, c.height);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
  };
  RA.disposeGroup = (g) => { g.traverse((m) => { if (m.geometry && m.geometry !== cube) m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); if (m.material && m.material.map && m.userData.own) { m.material.map.dispose(); m.material.dispose(); } }); if (g.parent) g.parent.remove(g); };
})(window.RA = window.RA || {});
