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
    const near = RA.linesNear(game, line, route); let n = 0; route.neighbors = [];
    for (const l of near) { onBuild(++n, near.length + 2); route.neighbors.push(new RA.Route(game, l, { terrain, water, proj: al.proj })); await paint(); }
    { let t = performance.now(), last = 0; for (const v of route.arranging(route.neighbors)) if (performance.now() - t > 40) { if (v > last) { last = v; onBuild(near.length + 1 + v, near.length + 2); } await paint(); t = performance.now(); } } // 画面を止めないよう、少しずつ進める
    route.riders = (game.result && game.result.stations) || {}; // 駅ごとの乗降客数(駅舎の規模に使う)
    { const tie = new Set(); for (const x of game.links || []) if (x.built) tie.add(x.a + '|' + x.b).add(x.b + '|' + x.a); route.tied = (a, b) => tie.has(a + '|' + b); route.halls = (game.halls || []).filter((h) => h.built); } // 自分で置いた連絡通路と駅舎
    onBuild(1, 1);
    return route;
  };
  // とても長い路線は、進む順で a 番目の駅から約250km先の停車駅までを切り出す(全体を3Dにすると、メモリーが足りなくなる)。
  // → { line, first: 切り出しの始まりが元の何番目の駅か, cut: 先を省いたか }
  RA.cutLine = function (game, line, reverse, a = 0, km = 250) {
    if (RA.isLoop(line.stops) || game.lineKm(line) <= km * 1.3) return { line, first: 0, cut: false };
    const S = reverse ? [...line.stops].reverse() : line.stops, pass = new Set(line.pass || []), end = S.length - 1; let b = a, sum = 0;
    for (let i = a + 1; i <= end; i++) { sum += game.edgeKm(S[i - 1], S[i], line.mode); if (i < end && pass.has(S[i])) continue; if (sum > km && b > a) break; b = i; if (sum > km) break; }
    const part = S.slice(a, b + 1), stops = reverse ? part.reverse() : part, tail = line.tail ? { start: line.tail.start && (reverse ? b === end : a === 0), end: line.tail.end && (reverse ? a === 0 : b === end) } : undefined;
    return { line: { ...line, stops, builtStops: stops, pass: (line.pass || []).filter((x) => stops.slice(1, -1).includes(x)), tail }, first: a, cut: b < end };
  };
  // 景色として描く路線を選ぶ。線路から1.5km以内を通る路線のうち、まだ選んでいない線路を長く通るものから順に
  RA.linesNear = function (game, line, route, max = 12) {
    const C = 100, T = 4000003, key = (x, z) => x * T + z, seen = new Set(), list = [], base = new Map(), done = new Set(), memo = new Map(), B = 16;
    route.pts.forEach((p, i) => { const a = Math.floor(p.x / C), b = Math.floor(p.z / C), k = key(a, b); if (i % 20) { seen.add(k); return; } if (done.has(k)) return; done.add(k); const c = key(Math.floor(a / B), Math.floor(b / B)); if (!base.has(c)) base.set(c, []); base.get(c).push([a, b]); });
    const near = { has(k, a, b) { let v = memo.get(k); if (v === undefined) { v = false; const p = Math.floor(a / B), q = Math.floor(b / B); for (let i = p - 1; i <= p + 1 && !v; i++) for (let j = q - 1; j <= q + 1 && !v; j++) { const l = base.get(key(i, j)); if (l) for (const [x, y] of l) if (Math.abs(x - a) <= 15 && Math.abs(y - b) <= 15) { v = true; break; } } memo.set(k, v); } return v; } }; // 自分の線路から縦横1.5km以内のマス目か
    let room = Math.max(60000, 260000 - route.pts.length); // 点(5mおき)の数の上限。とても長い路線では、一緒に描く路線を減らす
    for (const l of game.lines) {
      if (l.id === line.id || l.stops.length < 2) continue; const al = RA.alignment(game, l.stops, l.mode, 60, 0, 0, route.proj), on = new Set(), long = al.length / 5;
      al.pts.forEach((p, i) => { const q = al.pts[i - 1] || p, n = Math.ceil(Math.hypot(p.x - q.x, p.z - q.z) / 50) || 1; for (let k = 1; k <= n; k++) { const u = Math.floor((q.x + (p.x - q.x) * k / n) / C), w = Math.floor((q.z + (p.z - q.z) * k / n) / C), c = key(u, w); if (near.has(c, u, w)) on.add(c); } });
      if (on.size) list.push({ l, on, long });
    }
    const out = []; while (list.length && out.length < max) { let best = 0, top = -1; list.forEach((x, i) => { let v = 0; for (const c of x.on) v += seen.has(c) ? 0.01 : 1; if (v > top) { top = v; best = i; } }); const [x] = list.splice(best, 1); if (x.long > room) continue; room -= x.long; for (const c of x.on) seen.add(c); out.push(x.l); }
    return out;
  };
  RA.drawProfile = function (canvas, route) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight, x = canvas.getContext('2d'); canvas.width = w * dpr; canvas.height = h * dpr; x.scale(dpr, dpr);
    const P = route.pts, g = P.map((p) => p.y - p.d), lo = Math.min(RA.least(g), RA.least(P, (p) => p.y)) - 5, hi = Math.max(RA.most(g), RA.most(P, (p) => p.y)) + 5, L = 34, X = (i) => L + i / (P.length - 1) * (w - L - 6), Y = (v) => 8 + (hi - v) / Math.max(40, hi - lo) * (h - 30);
    x.fillStyle = '#e4eadd'; x.beginPath(); x.moveTo(L, h - 20); g.forEach((v, i) => x.lineTo(X(i), Y(v))); x.lineTo(X(P.length - 1), h - 20); x.fill();
    x.lineWidth = 2.5;
    for (const z of route.zones) { x.strokeStyle = COLORS[z.kind]; x.beginPath(); for (let i = z.from / 5; i <= z.to / 5; i++) if (i === z.from / 5) x.moveTo(X(i), Y(P[i].y)); else x.lineTo(X(i), Y(P[i].y)); x.stroke(); }
    x.fillStyle = '#17232e'; x.font = '11px sans-serif'; x.textAlign = 'right'; for (const v of [hi - 5, lo + 5]) x.fillText(Math.round(v) + 'm', L - 4, Y(v) + 4);
    let edge = -99; for (const s of route.stations) { const q = X(s.c / 5), tw = x.measureText(s.name).width; x.fillRect(q - 1, Y(P[Math.round(s.c / 5)].y) - 4, 2, 8); x.textAlign = 'center'; const at = RA.clamp(q, tw / 2, w - tw / 2); if (at - tw / 2 > edge) { x.fillText(s.name, at, h - 6); edge = at + tw / 2 + 4; } }
  };
  RA.profileLegend = (route) => { const sum = {}; for (const z of route.zones) sum[z.kind] = (sum[z.kind] || 0) + z.to - z.from; return Object.entries(sum).map(([k, v]) => `<span><i class="swatch" style="background:${COLORS[k]}"></i>${RA.kindNames[k]} ${(v / 1000).toFixed(1)}km</span>`).join('') + `<span>最急勾配 ${Math.round(RA.most(route.pts, (p) => Math.abs(p.g)))}‰</span>`; };
})(window.RA = window.RA || {});
