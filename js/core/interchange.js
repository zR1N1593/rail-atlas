// 乗換駅: 近くにある駅のまとまり。同じ名前なら400m、違う名前でも100m以内を1つの乗換駅とみなす(駅舎・車内LCDと同じ基準)
(function (RA) {
  const AUTO = /^(地下|地上)?\d+(階|番線|番ホーム|番のりば)$|(通路|階段|改札|出口|交番|商店街|小路|通り|街道|道路|号線|号)$|^[\x20-\x7e]+$/; // 地図から自動で付いたような名前
  RA.interchanges = function (game) {
    const S = RA.realStations(game), root = S.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i]; return i; };
    for (let i = 0; i < S.length; i++) for (let j = 0; j < i; j++) { const d = RA.dist(S[i], S[j]); if (d < 0.1 || (d < 0.4 && S[i].name === S[j].name)) root[find(i)] = find(j); }
    const no = new Map(S.map((s, i) => [s.id, i])), tie = (a, b) => { if (no.has(a) && no.has(b)) root[find(no.get(a))] = find(no.get(b)); }; for (const x of game.links || []) tie(x.a, x.b); for (const h of game.halls || []) { const m = RA.hallStations(game, h); m.slice(1).forEach((s) => tie(m[0].id, s.id)); }
    const sets = new Map(); S.forEach((s, i) => { const k = find(i); if (!sets.has(k)) sets.set(k, []); sets.get(k).push(s); }); const lines = (s) => game.lines.filter((l) => l.stops.includes(s.id));
    return [...sets.values()].filter((v) => v.length > 1).map((stations) => { // 名前の案: 何度も使われている名前、自動らしくない名前、乗り入れの多い駅、先に作った駅の順
      const names = [...new Set(stations.map((s) => s.name))], score = (n) => { const q = stations.filter((s) => s.name === n); return (AUTO.test(n) ? 0 : 100) + q.length * 10 + q.reduce((a, s) => a + lines(s).length, 0) - Math.min(...q.map((s) => S.indexOf(s))) / 1e4; };
      return { stations, names: names.sort((a, b) => score(b) - score(a)), best: names[0], lines: [...new Set(stations.flatMap(lines))] };
    });
  };
})(window.RA = window.RA || {});
