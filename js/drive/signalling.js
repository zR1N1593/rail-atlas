// 閉そくと信号現示。0=停止, 1=注意, 2=減速, 3=進行
(function (RA) {
  RA.aspectNames = ['停止', '注意', '減速', '進行'];
  RA.Signalling = class {
    constructor(route) { this.signals = route.signals.map((s) => ({ ...s, aspect: 0 })); }
    update(others) { // others: 自列車以外の在線 [{front, rear}]
      let next = 0;
      for (let i = this.signals.length - 1; i >= 0; i--) {
        const sig = this.signals[i], end = i + 1 < this.signals.length ? this.signals[i + 1].s : Infinity;
        next = sig.aspect = sig.terminus || others.some((o) => o.front >= sig.s && o.rear < end) ? 0 : Math.min(3, next + 1);
      }
    }
    nextAfter(s) { return this.signals.find((x) => x.s > s) || null; }
    lastBefore(s) { let r = null; for (const x of this.signals) if (x.s <= s) r = x; return r; }
  };
  // 前方の速度制約。ATS・自動運転が共用する。
  RA.constraintsAhead = function (sim) {
    // slope: そこまでの平均勾配による減速度(下りは負)
    const y0 = sim.route.at(sim.train.s).y, slope = (to) => 9.81 * (sim.route.at(to).y - y0) / Math.max(20, to - sim.train.s);
    const s = sim.train.s, end = s + Math.max(800, sim.train.v ** 2 * 1.3), out = [];
    for (const l of sim.route.limits) if (l.s > s && l.s < end) out.push({ d: l.s - s, kmh: l.kmh, g: slope(l.s) });
    for (const g of sim.signalling.signals) if (g.s > s && g.s < end && g.aspect < 3) out.push({ d: g.s - s, kmh: sim.route.spec.signalKmh[g.aspect], g: slope(g.s) });
    return out;
  };
})(window.RA = window.RA || {});
