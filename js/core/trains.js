// 路線(種別)ごとの車両。line.train に、標準と違う所だけを持つ:
//   accel・decel(km/h/s)、max(最高速度 km/h)、body(車体)、band(帯の形)、color(帯の色。なければ路線の色)、face(前面)、doors(片側の扉の数)、green(グリーン車の両数)、fee(グリーン料金 円)
(function (RA) {
  const deg = (v) => Math.round(v * 3.6 * 10) / 10;
  // 種類ごとの選べる範囲 [最小, 最大]
  RA.trainRange = { tram: { accel: [2, 4.5], decel: [3, 5], max: [40, 80] }, metro: { accel: [2, 4], decel: [2.8, 4.5], max: [60, 130] }, rail: { accel: [1.4, 4], decel: [2.6, 4.5], max: [80, 160] }, hsr: { accel: [1.4, 3], decel: [2.4, 3.6], max: [200, 320] } };
  RA.trainBodies = { steel: 'ステンレス', alumi: 'アルミ', white: '白塗装', cream: 'クリーム塗装', black: '黒塗装', line: '全体を帯の色で塗る', two: '上は白・下は帯の色' };
  RA.trainBands = { normal: '標準', wide: '太い帯', double: '二重の帯', low: 'すその帯', window: '窓まわり', none: 'なし' };
  RA.trainFaces = { two: '左右で大きさの違う窓', door: '非常扉つき', wide: '大きな一枚窓', slant: '傾いた前面' };
  const DEF = { tram: { body: 'cream', face: 'wide', doors: 2 }, metro: { body: 'alumi', face: 'door', doors: 4 }, rail: { body: 'steel', face: 'two', doors: 4 }, hsr: { body: 'white', face: 'two', doors: 2 } };
  // ひな形(名前は架空)
  RA.trainModels = {
    tram: [['標準形', {}], ['高加速の低床車', { accel: 4, decel: 4.5, max: 60, body: 'white', band: 'wide' }], ['昔ながらの電車', { accel: 2.4, max: 45, body: 'two', band: 'none' }]],
    metro: [['標準形', {}], ['高加速形', { accel: 3.8, decel: 4, body: 'steel', band: 'double' }], ['郊外直通形', { accel: 3.2, max: 110, face: 'wide', band: 'wide' }]],
    rail: [['標準の通勤形', {}], ['高加速の通勤形', { accel: 3.5, decel: 4.2, face: 'wide', band: 'double' }], ['グリーン車つき近郊形', { accel: 2.5, max: 120, green: 2, band: 'wide' }], ['速達形', { accel: 2.3, max: 130, body: 'white', band: 'window', face: 'slant', doors: 2 }], ['昔ながらの電車', { accel: 1.8, decel: 3, max: 95, body: 'line', band: 'none', face: 'door' }]],
    hsr: [['標準形', {}], ['最速形', { accel: 2.4, max: 320, band: 'wide' }], ['グリーン車つき', { green: 2, band: 'double' }]],
  };
  const std = (mode) => { const v = RA.vehicles[mode]; return { accel: deg(v.startAccel), decel: deg(v.serviceBrake), max: v.maxKmh, band: 'normal', green: 0, fee: 800, color: null, ...DEF[mode] }; };
  RA.trainDefault = std;
  // 路線の車両(標準で補ったもの)。greenCars = グリーン車の号車(0から)。編成の中ほどに入れる
  RA.trainOf = function (l) {
    const t = { ...std(l.mode), ...(l.train || {}) }, n = l.mode === 'tram' ? 0 : RA.clamp(t.green, 0, Math.max(0, Math.min(3, l.cars - 2))), a = Math.floor((l.cars - n) / 2);
    return { ...t, green: n, greenCars: Array.from({ length: n }, (_, i) => a + i) };
  };
  // 性能を、運転と所要時間の計算で使う形にする
  RA.specOf = function (l) {
    const v = RA.vehicles[l.mode], t = l.train; if (!t || (t.accel === undefined && t.decel === undefined && t.max === undefined)) return v;
    const max = t.max || v.maxKmh, b = t.decel ? t.decel / 3.6 : v.serviceBrake; return { ...v, startAccel: t.accel ? t.accel / 3.6 : v.startAccel, serviceBrake: b, emergencyBrake: b * v.emergencyBrake / v.serviceBrake, maxKmh: max, baseKmh: v.baseKmh * Math.sqrt(max / v.maxKmh), weakFieldKmh: v.weakFieldKmh * max / v.maxKmh, signalKmh: v.signalKmh.map((k) => (k === Infinity ? k : Math.min(k, max))) };
  };
  RA.GREEN_CAP = 0.6; // グリーン車の定員は、ふつうの車両の6割
  RA.trainCapacity = (l) => { const n = RA.trainOf(l).green; return (l.cars - n * (1 - RA.GREEN_CAP)) * RA.modes[l.mode].carCap; };
  // 標準の車両を1としたときの、値段と維持費
  RA.trainPrice = (l) => { const t = RA.trainOf(l), s = std(l.mode); return Math.max(0.7, 1 + 0.35 * (t.accel / s.accel - 1) + 0.15 * (t.decel / s.decel - 1) + 0.6 * (t.max / s.max - 1) + 0.3 * t.green / l.cars); };
  RA.trainUpkeep = (l) => { const t = RA.trainOf(l), s = std(l.mode); return Math.max(0.7, 1 + 0.3 * (t.accel / s.accel - 1) + 0.6 * (t.max / s.max - 1) + 0.15 * t.green / l.cars); };
  // グリーン料金の収入(1日。億円)。riders = その路線の1日の利用者
  RA.greenIncome = function (l, riders, trips) {
    const t = RA.trainOf(l); if (!t.green) return { riders: 0, revenue: 0 }; const seats = trips * t.green * RA.modes[l.mode].carCap * RA.GREEN_CAP * 1.5, want = riders * 0.06 * RA.clamp(1.7 - t.fee / 1150, 0, 1.5), n = Math.min(seats, want); return { riders: n, revenue: n * t.fee / 1e8 };
  };
  // 何両まで停まれるか。停車駅のうち一番短いホームで決まる(長さが分からない駅は制限なし)
  RA.carLimit = function (g, l) {
    const C = RA.modes[l.mode].cars, L = RA.vehicles[l.mode].carLength, pass = new Set(l.pass || []), st = [...new Set(l.stops)].filter((x) => !pass.has(x)).map((x) => g.station(x)).filter((s) => s && s.len); let best = null; for (const s of st) if (!best || s.len < best.len) best = s;
    const fit = best ? Math.floor(best.len / L + 0.01) : C[1]; return { max: RA.clamp(fit, C[0], C[1]), min: C[0], top: C[1], short: best && fit < C[1] ? st.filter((s) => Math.floor(s.len / L + 0.01) < C[1]) : [] };
  };
  RA.cleanTrain = function (mode, t) { // 入力を範囲に収め、標準と同じ値は省く
    const R = RA.trainRange[mode], s = std(mode), out = {}, num = (k, step) => { if (t[k] === undefined || t[k] === null || t[k] === '') return; const v = RA.clamp(Math.round(+t[k] / step) * step, ...R[k]); if (Number.isFinite(v) && Math.abs(v - s[k]) > 1e-6) out[k] = Math.round(v * 10) / 10; }; num('accel', 0.1); num('decel', 0.1); num('max', 5);
    for (const [k, list] of [['body', RA.trainBodies], ['band', RA.trainBands], ['face', RA.trainFaces]]) if (t[k] in list && t[k] !== s[k]) out[k] = t[k];
    if (/^#[0-9a-f]{6}$/i.test(t.color || '')) out.color = t.color; const d = Math.round(+t.doors); if (d >= 2 && d <= 4 && d !== s.doors && mode !== 'hsr') out.doors = d;
    const n = Math.round(+t.green) || 0; if (n > 0 && mode !== 'tram') out.green = Math.min(3, n); if (out.green && t.fee !== undefined && Number.isFinite(+t.fee) && +t.fee !== s.fee) out.fee = RA.clamp(Math.round(+t.fee / 10) * 10, 0, 5000); return Object.keys(out).length ? out : null;
  };
})(window.RA = window.RA || {});
