// ほかの路線を景色として描く。立体交差で上下を通る線路や、並んで走る列車が見える。
// 自分の路線や、先に描いた路線と同じ線路を通る所は、二重にならないように描かない。
(function (RA) {
  const CELL = 40, TRAINS = 3;
  RA.Neighbors = class {
    constructor(scene, main, routes, env, railway, diagram = null) {
      this.env = env; this.planned = !!diagram; this.main = main; this.grid = new Map(); this._mark(main, 0); this.list = [];
      routes.forEach((route, i) => {
        const memo = new Map(), at = (k) => { if (!memo.has(k)) memo.set(k, this._covered(route, Math.min(route.length, k * 5), i + 1)); return memo.get(k); }, skip = (a, b) => [a + 1, (a + b) / 2, b - 1].some((s) => at(Math.round(s / 5)));
        skip.at = (s) => at(Math.round(s / 5)); skip.open = (a, b) => { // a〜b のうち、まだ描かれていない範囲。5m単位で調べ、つなぎ目に隙間ができないよう少し重ねる
          const out = []; let from = null; for (let k = Math.floor(a / 5); k * 5 <= b; k++) { const hid = at(k); if (!hid && from === null) from = Math.max(a, k * 5 - 15); if (hid && from !== null) { out.push([from, Math.min(b, k * 5 + 10)]); from = null; } } if (from !== null) out.push([from, b]); return out.filter(([x, y]) => y - x > 6); };
        const n = { route, skip, rail: new RA.Railway(scene, route, env, { scenery: railway, skip }), trains: [], meshes: null, s: null, wait: 0 };
        if (diagram) n.trains = RA.planTrains(diagram, route); else { const S = route.stations.filter((x) => !x.tail).length - 1, step = Math.max(2, Math.ceil(S / 12)); for (let k = 0; k < S; k += step) for (const d of route.plan.segs.some((q) => q.n < 2) ? [1] : [1, -1]) n.trains.push(new RA.OtherTrain(route, d, k)); }
        n.make = () => Array.from({ length: TRAINS }, () => new RA.TrainMesh(scene, route, env));
        this._mark(route, i + 1); this.list.push(n);
      });
    }
    _mark(route, id) { for (let i = 0; i < route.pts.length; i += 2) { const p = route.at(i * 5, (route.pts[i].L + route.pts[i].R) / 2), k = Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL), h = (route.pts[i].R - route.pts[i].L) / 2 + 2.4; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push([p.x, p.y, p.z, h, id, p.h]); } }
    _covered(route, s, id, cross = false) { // すでに描かれた線路と、同じ高さで重なるか。平面で交差するだけの所は、cross のときだけ数える
      const e = route.extent(s), p = route.at(s, (e.L + e.R) / 2), a = Math.floor(p.x / CELL), b = Math.floor(p.z / CELL), w = (e.R - e.L) / 2;
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const q of this.grid.get(i + ',' + j) || []) if (q[4] < id && (cross || Math.abs(Math.cos(q[5] - p.h)) > 0.95) && Math.abs(q[1] - p.y) < 4.5 && Math.hypot(q[0] - p.x, q[2] - p.z) < q[3] + w) return true;
      return false;
    }
    _clash(route, s, dir) { // 自分の列車と同じ軌道を走っているか(となりの軌道なら見せる)。時刻表がないときは、対向線も重なりとみなす
      const off = route.lane(s, dir); if (off === null) return true; const p = route.at(s, off), P = this.main.pts; if (!this._covered(route, s, 1, true)) return false;
      let k = -1, bd = 60; for (let i = 0; i < P.length; i += 4) { const d = Math.hypot(P[i].x - p.x, P[i].z - p.z); if (d < bd) { bd = d; k = i; } } if (k < 0) return false;
      const m = this.main.at(k * 5), x = (p.x - m.x) * Math.cos(m.h) + (p.z - m.z) * Math.sin(m.h), o = this.main.opposite(k * 5); return Math.abs(x) < 2.6 || (!this.planned && o !== null && Math.abs(x - o) < 2.6);
    }
    update(p, dt, deep) {
      const far = RA.rangeFor(this.env);
      for (const n of this.list) {
        if (performance.now() > n.wait) { // 自分の列車に一番近い地点を、ときどき探す
          n.wait = performance.now() + 600; let best = far.near + 400; n.s = null; const P = n.route.pts; for (let i = 0; i < P.length; i += 12) { const d = Math.hypot(P[i].x - p.x, P[i].z - p.z); if (d < best) { best = d; n.s = i * 5; } }
        }
        const on = n.s !== null && (!deep || Math.abs(n.route.at(n.s).y - p.y) < 6); n.rail.open.visible = n.rail.under.visible = on;
        for (const t of n.trains) t.step(dt, this.time || 0);
        if (on) n.rail.around(p, far.near + 400);
        const near = on ? n.trains.filter((t) => t.active).map((t) => { const q = n.route.at(t.s); return { t, d: Math.hypot(q.x - p.x, q.z - p.z) }; }).filter((x) => x.t.active && x.d < far.near).sort((a, b) => a.d - b.d).slice(0, TRAINS) : [];
        if (near.length && !n.meshes) n.meshes = n.make();
        (n.meshes || []).forEach((m, i) => { const q = near[i], show = q && ![0, 0.5, 1].some((k) => this._clash(n.route, RA.clamp(q.t.s - q.t.dir * k * q.t.length, 0, n.route.length), q.t.dir)); m.visible(!!show); if (show) { m.place(q.t.s, q.t.dir); m.setDoors(q.t.v === 0 ? RA.clamp(Math.min(q.t.dwell, 25 - q.t.dwell) / 2, 0, 1) : 0); } });
      }
    }
  };
})(window.RA = window.RA || {});
