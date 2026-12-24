// 地図で輪郭を描いた駅舎。線路の上にかかるときは、柱で持ち上げて線路をまたぐ
(function (RA) {
  const CLEAR = 7.3, FLOOR = 4.4;
  // 形の計画(描画なし) → [{ pts:[{x,z}], y0: 床の高さ, y1: 屋根, over: 線路の上か, legs }]
  RA.planHalls = function (route) {
    return (route.halls || []).map((h) => {
      const pts = h.pts.map(([lon, lat]) => route.proj.toXZ(lon, lat)), ring = pts.map((p) => [p.x, p.z]), land = pts.map((p) => route.terrain.height(p.x, p.z)), lo = Math.min(...land), hi = Math.max(...land), cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cz = pts.reduce((a, p) => a + p.z, 0) / pts.length; let top = -Infinity; const rails = [];
      for (const r of [route, ...(route.neighbors || [])]) for (let s = 0; s <= r.length; s += 5) { const e = r.extent(s); for (const o of [e.l, (e.l + e.r) / 2, e.r]) { const p = r.at(s, o); if (p.y < lo - 6 || Math.hypot(p.x - cx, p.z - cz) > 420) continue; if (RA.inside(ring, p.x, p.z)) top = Math.max(top, p.y); if (Math.hypot(p.x - cx, p.z - cz) < 420) rails.push([p.x, p.z, p.y]); } }
      const over = top > -Infinity, y0 = over ? Math.max(hi + 0.3, top + CLEAR) : lo - 0.5, sites = []; const box = [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.z)), Math.max(...pts.map((p) => p.z))]; for (let x = box[0]; x <= box[1] + 8; x += 8) for (let z = box[2]; z <= box[3] + 8; z += 8) if (RA.inside(ring, x, z)) sites.push({ x, z }); sites.push(...pts);
      const legs = []; if (over) pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], L = Math.hypot(q.x - p.x, q.z - p.z), n = Math.max(1, Math.round(L / 14)); for (let k = 0; k < n; k++) { const x = p.x + (q.x - p.x) * k / n, z = p.z + (q.z - p.z) * k / n; if (!rails.some((r) => Math.hypot(r[0] - x, r[1] - z) < 3.2)) legs.push({ x, z, y: route.terrain.height(x, z) - 1 }); } });
      return { id: h.id, pts, x: cx, z: cz, y0, y1: (over ? y0 : hi) + h.floors * FLOOR, floors: h.floors, over, legs, sites };
    });
  };
  RA.Halls = class {
    constructor(scene, route, env) {
      this.group = new THREE.Group(); scene.add(this.group); this.plans = RA.planHalls(route); if (!this.plans.length) return; route.sites = (route.sites || []).concat(this.plans.flatMap((p) => p.sites));
      const paint = (lit) => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.fillStyle = lit ? '#000' : '#d3cfc6'; x.fillRect(0, 0, 256, 128); for (let i = 0; i < 4; i++) { x.fillStyle = lit ? '#ffe9b8' : '#4c6472'; x.fillRect(i * 64 + 5, 22, 54, 74); if (!lit) { x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(i * 64 + 5, 22, 54, 26); } } if (!lit) { x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(0, 122, 256, 6); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }, glow = { day: 0, dusk: 0.6, night: 1 }[env.time] || 0;
      const wall = new THREE.MeshLambertMaterial({ map: paint(false), side: THREE.DoubleSide, ...(glow ? { emissive: 0xffffff, emissiveMap: paint(true), emissiveIntensity: glow } : {}) }), roof = new THREE.MeshLambertMaterial({ color: 0xa9aaa5, side: THREE.DoubleSide }), leg = new THREE.MeshLambertMaterial({ color: 0xb5b3ac });
      for (const P of this.plans) {
        const g = new THREE.Group(), pos = [], uv = [], nor = [], tri = [], area = P.pts.reduce((a, p, i) => { const q = P.pts[(i + 1) % P.pts.length]; return a + p.x * q.z - q.x * p.z; }, 0) > 0 ? 1 : -1; let u = 0;
        P.pts.forEach((p, i) => { const q = P.pts[(i + 1) % P.pts.length], L = Math.hypot(q.x - p.x, q.z - p.z), n = pos.length / 3, nx = (q.z - p.z) / L * area, nz = -(q.x - p.x) / L * area; for (const [a, y, w] of [[p, P.y0, u], [q, P.y0, u + L / 12], [q, P.y1, u + L / 12], [p, P.y1, u]]) { pos.push(a.x - P.x, y, a.z - P.z); uv.push(w, (y - P.y0) / FLOOR); nor.push(nx, 0, nz); } tri.push(n, n + 1, n + 2, n, n + 2, n + 3); u += L / 12; });
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(tri); g.add(new THREE.Mesh(geo, wall));
        const sh = new THREE.Shape(P.pts.map((p) => new THREE.Vector2(p.x - P.x, -(p.z - P.z)))); for (const y of [P.y1, P.y0]) { const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), roof); m.rotation.x = -Math.PI / 2; m.position.y = y; g.add(m); }
        for (const q of P.legs) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, P.y0 - q.y, 1), leg); m.position.set(q.x - P.x, (P.y0 + q.y) / 2, q.z - P.z); g.add(m); } g.position.set(P.x, 0, P.z); this.group.add(g); P.mesh = g;
      }
    }
    update(p, far, deep) { this.group.visible = !deep; for (const P of this.plans) if (P.mesh) P.mesh.visible = Math.hypot(P.x - p.x, P.z - p.z) < far + 200; }
  };
})(window.RA = window.RA || {});
