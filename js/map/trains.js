// 列車の描画(地図に重ねた canvas)。位置は時刻から計算するので、早送りしてもずれない。
(function (RA) {
  RA.TrainLayer = class {
    constructor(canvas, view) { this.canvas = canvas; this.view = view; this.ctx = canvas.getContext('2d'); }
    draw(game) {
      const { canvas, ctx, view } = this, dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!game || !game.result || view.map.getZoom() < 8.5) return;
      if (!RA.diagramReady(game)) return; const px = {};
      const pathOf = (key) => { // 画面上の線路(折れ線)と累積長
        if (px[key] !== undefined) return px[key];
        const c = view.paths[key]; if (!c) return (px[key] = null);
        const p = c.map((q) => view.map.project(q)), cum = [0];
        for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
        return (px[key] = { p, cum });
      };
      const now = new Map(); for (const q of RA.trainsAt(game, game.time)) (now.get(q.line) || now.set(q.line, []).get(q.line)).push(q); // 時刻表どおりの位置
      for (const l of game.lines) {
        const r = game.result.lines[l.id];
        if (!r || r.tt.at.length !== l.builtStops.length) continue;
        const zoom = RA.clamp((view.map.getZoom() - 8.5) / 4, 0.3, 1), width = (RA.modes[l.mode].width + 2) * (0.5 + zoom * 0.5), len = (8 + l.cars) * zoom; // 広い範囲を見ているときは小さく
        for (const p of now.get(l.id) || []) {
          let a = l.builtStops[p.seg], b = l.builtStops[p.seg + 1], t = p.t;
          const key = l.id + ":" + Math.min(a, b) + "|" + Math.max(a, b), path = pathOf(key);
          if (!path || path.p.length < 2) continue; // 2つの駅が同じ場所にあると、線の長さがない
          const up = p.dir > 0, x0 = a, y0 = b; if (a > b) { [a, b] = [b, a]; t = 1 - t; } const rail = RA.railShift(view, game, l, up ? x0 : y0, up ? y0 : x0, !up, t), off = rail === null ? view.offsets[key] || 0 : rail;
          const d = t * path.cum[path.cum.length - 1]; let i = 1; while (i < path.cum.length - 1 && path.cum[i] < d) i++;
          const A = path.p[i - 1], B = path.p[i], k = (d - path.cum[i - 1]) / (path.cum[i] - path.cum[i - 1] || 1), ang = Math.atan2(B.y - A.y, B.x - A.x);
          const x = A.x + (B.x - A.x) * k - Math.sin(ang) * off, y = A.y + (B.y - A.y) * k + Math.cos(ang) * off;
          if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
          const crowd = Math.max(r.crowd[p.dir > 0 ? 0 : 1][p.seg], 0);
          ctx.save();
          ctx.translate(x, y); ctx.rotate(ang);
          ctx.fillStyle = crowd > 1 ? '#ffd2cc' : '#fff'; ctx.strokeStyle = '#17232e'; ctx.lineWidth = 1.5; // 満員の区間は赤み
          ctx.beginPath(); ctx.rect(-len / 2, -width / 2, len, width); ctx.fill(); ctx.stroke();
          ctx.restore();
        }
      }
    }
  };
})(window.RA = window.RA || {});
