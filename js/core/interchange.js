// 乗換駅: 近くにある駅のまとまり。同じ名前なら400m、違う名前でも100m以内を1つの乗換駅とみなす(駅舎・車内LCDと同じ基準)
(function (RA) {
  const AUTO = /^(地下|地上)?\d+(階|番線|番ホーム|番のりば)$|(通路|階段|改札|出口|交番|商店街|小路|通り|街道|道路|号線|号)$|^[\x20-\x7e]+$/; // 地図から自動で付いたような名前
  RA.interchanges = function (game) {
    const S = RA.realStations(game), root = S.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i]; return i; };
    const C = 0.005, cell = new Map(), key = (a, b) => a * 100003 + b, at = S.map((s) => [Math.floor(s.lon / C), Math.floor(s.lat / C)]); S.forEach((s, i) => { // 近くのマス目にある駅だけを比べる
      const nx = Math.ceil(0.4 / (111 * C * Math.max(0.1, Math.cos(s.lat * Math.PI / 180)))), [a, b] = at[i], near = []; for (let u = a - nx; u <= a + nx; u++) for (let v = b - 1; v <= b + 1; v++) for (const j of cell.get(key(u, v)) || []) near.push(j);
      for (const j of near.sort((p, q) => p - q)) { const d = RA.dist(s, S[j]); if (d < 0.1 || (d < 0.4 && s.name === S[j].name)) root[find(i)] = find(j); } const k = key(a, b); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(i);
    });
    const no = new Map(S.map((s, i) => [s.id, i])), tie = (a, b) => { if (no.has(a) && no.has(b)) root[find(no.get(a))] = find(no.get(b)); }; for (const x of game.links || []) tie(x.a, x.b); for (const h of game.halls || []) { const m = RA.hallStations(game, h); m.slice(1).forEach((s) => tie(m[0].id, s.id)); }
    const sets = new Map(), order = new Map(S.map((s, i) => [s, i])); S.forEach((s, i) => { const k = find(i); if (!sets.has(k)) sets.set(k, []); sets.get(k).push(s); }); const on = new Map(); for (const l of game.lines) for (const id of new Set(l.stops)) { if (!on.has(id)) on.set(id, []); on.get(id).push(l); } const lines = (s) => on.get(s.id) || [];
    return [...sets.values()].filter((v) => v.length > 1).map((stations) => { // 名前の案: 何度も使われている名前、自動らしくない名前、乗り入れの多い駅、先に作った駅の順
      const names = [...new Set(stations.map((s) => s.name))], score = (n) => { const q = stations.filter((s) => s.name === n); return (AUTO.test(n) ? 0 : 100) + q.length * 10 + q.reduce((a, s) => a + lines(s).length, 0) - Math.min(...q.map((s) => order.get(s))) / 1e4; };
      return { stations, names: names.sort((a, b) => score(b) - score(a)), best: names[0], lines: [...new Set(stations.flatMap(lines))] };
    });
  };
})(window.RA = window.RA || {});
