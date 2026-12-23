// 標高と水面を読み込んで運転用の路線を作る。断面図もここ。
(function (RA) {
  RA.kindNames = { ground: '地平・盛土', cut: '切土', viaduct: '高架', bridge: '橋', tunnel: 'トンネル' };
  const COLORS = { ground: '#6f8558', cut: '#b0832e', viaduct: '#1b6ec2', bridge: '#00a0a8', tunnel: '#5a5f66' };
  RA.prepareRoute = async function (game, line, reverse, onProgress, onBuild = () => {}) {
    const stops = reverse ? [...line.stops].reverse() : line.stops, half = line.cars * RA.vehicles[line.mode].carLength / 2 + 10;
    const al = RA.alignment(game, stops, line.mode, half, half + 80), pts = [];
    let next = 0; al.pts.forEach((p, i) => { // 100m以内の間隔の点列にする
      if (i) { const q = al.pts[i - 1], l = al.cum[i] - al.cum[i - 1]; for (; next < al.cum[i]; next += 100) { const t = (next - al.cum[i - 1]) / l; pts.push({ x: q.x + (p.x - q.x) * t, z: q.z + (p.z - q.z) * t }); } }
    });
    const terrain = new RA.Terrain(al.proj);
    const [, water] = await Promise.all([terrain.prepare(pts, onProgress), RA.loadWater(al.proj, pts).catch(() => null)]);
    const paint = () => new Promise((ok) => setTimeout(ok)); onBuild(0, 1); await paint(); // 図を描き直す間をあける
    const route = new RA.Route(game, line, { reverse, terrain, water });
    // 近くを通るほかの路線も、同じ座標と地形で用意する(景色と立体交差のため)
    const S = route.all.map((x) => route.at(x.c)); route.neighbors = [];
    let n = 0; const all = game.lines.length; for (const l of game.lines) { onBuild(++n, all + 1); if (l.id === line.id || route.neighbors.length >= 8 || !l.stops.some((id) => { const q = game.station(id), p = al.proj.toXZ(q.lon, q.lat); return S.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < 3000); })) continue; route.neighbors.push(new RA.Route(game, l, { terrain, water, proj: al.proj }).follow(route)); await paint(); }
    onBuild(1, 1);
    return route;
  };
  RA.drawProfile = function (canvas, route) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight, x = canvas.getContext('2d'); canvas.width = w * dpr; canvas.height = h * dpr; x.scale(dpr, dpr);
    const P = route.pts, g = P.map((p) => p.y - p.d), lo = Math.min(...g, ...P.map((p) => p.y)) - 5, hi = Math.max(...g, ...P.map((p) => p.y)) + 5, L = 34, X = (i) => L + i / (P.length - 1) * (w - L - 6), Y = (v) => 8 + (hi - v) / Math.max(40, hi - lo) * (h - 30);
    x.fillStyle = '#e4eadd'; x.beginPath(); x.moveTo(L, h - 20); g.forEach((v, i) => x.lineTo(X(i), Y(v))); x.lineTo(X(P.length - 1), h - 20); x.fill();
    x.lineWidth = 2.5;
    for (const z of route.zones) { x.strokeStyle = COLORS[z.kind]; x.beginPath(); for (let i = z.from / 5; i <= z.to / 5; i++) if (i === z.from / 5) x.moveTo(X(i), Y(P[i].y)); else x.lineTo(X(i), Y(P[i].y)); x.stroke(); }
    x.fillStyle = '#17232e'; x.font = '11px sans-serif'; x.textAlign = 'right'; for (const v of [hi - 5, lo + 5]) x.fillText(Math.round(v) + 'm', L - 4, Y(v) + 4);
    let edge = -99; for (const s of route.stations) { const q = X(s.c / 5), tw = x.measureText(s.name).width; x.fillRect(q - 1, Y(P[Math.round(s.c / 5)].y) - 4, 2, 8); x.textAlign = 'center'; const at = RA.clamp(q, tw / 2, w - tw / 2); if (at - tw / 2 > edge) { x.fillText(s.name, at, h - 6); edge = at + tw / 2 + 4; } }
  };
  RA.profileLegend = (route) => { const sum = {}; for (const z of route.zones) sum[z.kind] = (sum[z.kind] || 0) + z.to - z.from; return Object.entries(sum).map(([k, v]) => `<span><i class="swatch" style="background:${COLORS[k]}"></i>${RA.kindNames[k]} ${(v / 1000).toFixed(1)}km</span>`).join('') + `<span>最急勾配 ${Math.round(Math.max(...route.pts.map((p) => Math.abs(p.g))))}‰</span>`; };
})(window.RA = window.RA || {});
