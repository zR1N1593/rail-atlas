// 描画距離。どこまで描くか(m)を1か所で持ち、city・ground・plateau・railway・neighbors・view が毎コマ読む。
// 遠い地面は粗い絵で作り、近づいたら細かく作り直す(ground.js)。
(function (RA) {
  const KEY = 'rail-atlas.range';
  RA.ranges = [
    { name: '標準', city: 1150, ground: 1500, plateau: 1000, rail: 1700, near: 800, trains: 1600 },
    { name: '遠い', city: 2200, ground: 2500, plateau: 1300, rail: 2700, near: 1700, trains: 2600 },
    { name: 'とても遠い', city: 3600, ground: 3900, plateau: 1600, rail: 4000, near: 2600, trains: 3800 },
  ];
  let i = 0; try { i = RA.clamp(Math.round(+localStorage.getItem(KEY)) || 0, 0, RA.ranges.length - 1); } catch (e) { /* 保存できない環境では毎回標準 */ }
  RA.range = RA.ranges[i];
  RA.setRange = (n) => { RA.range = RA.ranges[RA.clamp(n, 0, RA.ranges.length - 1)]; try { localStorage.setItem(KEY, RA.ranges.indexOf(RA.range)); } catch (e) { /* 同上 */ } return RA.range; };
  // 雨や夜は遠くがかすんで見えないので、その先は作らない
  RA.rangeFor = (env) => { const r = RA.range, cap = env.weather === 'rain' ? 1500 : env.time === 'night' ? 2600 : Infinity; return cap === Infinity ? r : { ...r, city: Math.min(r.city, Math.max(1150, cap)), ground: Math.min(r.ground, Math.max(1500, cap)), rail: Math.min(r.rail, Math.max(1700, cap)), near: Math.min(r.near, Math.max(800, cap)), trains: Math.min(r.trains, Math.max(1600, cap)) }; };
})(window.RA = window.RA || {});
