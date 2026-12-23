// 種別(各駅停車・快速など)。同じ系統の路線として持ち、線路と駅は元の路線と共有する。
(function (RA) {
  RA.kinds = [['各駅停車', '#5b7f95'], ['準急', '#2e8b57'], ['快速', '#e2701a'], ['急行', '#c8373a'], ['特急', '#8a3a8f']];
  const TAIL = /[\s　]*(各駅停車|各停|普通|準急|区間快速|通勤快速|快速|急行|特急)$/;
  RA.serviceName = (l, kind) => (l.name.replace(TAIL, '') || l.name) + kind;
  RA.services = (g, l) => (l.group ? g.lines.filter((x) => x.group === l.group) : [l]);
  RA.stopCount = (l) => { const s = RA.isLoop(l.stops) ? l.stops.slice(1) : l.stops; return s.filter((id) => !(l.pass || []).includes(id)).length; };
  const edge = (g, l, i) => g.edges[RA.edgeKey(l.stops[i], l.stops[i + 1], l.mode)];
  RA.hasQuad = (g, l) => l.stops.slice(1).some((s, i) => (edge(g, l, i).tracks || 2) === 4);
  // 複々線の区間で、元の路線が使っていないほうの線路へ移す。
  // 方向別(往復とも同じ番目)なら外側と内側を、線路別なら2本ずつの組を入れかえる。番号は、進む向きに見て左から
  RA.useOtherTracks = function (g, l) {
    const run = { ...(l.run || {}) }, own = RA.ownIndex(4), n4 = (i) => (edge(g, l, i).tracks || 2) === 4, idx = (a, b, back) => {
      const v = l.run && l.run[a + '>' + b]; if (v !== undefined) return v; if (l.run) return own; if (!l.pair) return RA.clamp(own + (l.lane || 0), 0, own);
      const out = RA.clamp(own + (l.lane || 0), 0, 2); return back ? 2 - out : out;
    };
    const lay = { ...(l.layouts || {}) }, plat = { ...(l.plat || {}) };
    // lane・pair で決めていた路線は、4線以外の区間もふくめて番号に書き直す
    const plan = l.stops.slice(1).map((b, i) => { const a = l.stops[i], n = edge(g, l, i).tracks || 2; if (n !== 4) return null; const x = idx(a, b, false), y = idx(b, a, true), swap = x === y ? (v) => (v === 0 ? 1 : v === 1 ? 0 : v) : (v) => (v + 2) % 4; return { a, b, x: swap(x), y: swap(y) }; });
    plan.forEach((p) => { if (p) { run[p.a + '>' + p.b] = p.x; run[p.b + '>' + p.a] = p.y; } });
    l.stops.forEach((id, i) => {
      const p = plan[i - 1] || plan[i]; if (!p) return; let t = lay[id] || RA.defaultLayout(4); if (RA.layoutTracks(t) !== 4) return;
      const out = p.x, back = 3 - p.y; if (!(l.pass || []).includes(id)) for (const j of [out, back]) if (!RA.hasFace(RA.layoutShape(t), j)) { let m = -1, at = 0; for (; at < t.length; at++) if (t[at] === 'T' && ++m === j) break; t = RA.checkLayout(j < 2 ? t.slice(0, at) + 'P' + t.slice(at) : t.slice(0, at + 1) + 'P' + t.slice(at + 1)).layout; } // 停車する線路にホームがなければ足す
      lay[id] = t; plat[id] = { out, back };
    });
    l.run = run; l.layouts = lay; l.plat = plat; delete l.lane; delete l.pair;
  };
})(window.RA = window.RA || {});
