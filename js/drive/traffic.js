// 他列車。u = その列車の進行方向に測った距離(対向列車は u = 全長 - s)
(function (RA) {
  RA.OtherTrain = class {
    constructor(route, dir, index, deps) {
      this.route = route; this.dir = dir; this.length = route.trainLength; this.deps = deps || null;
      const S = route.stations.filter((x) => !x.tail);
      this.stops = dir > 0 ? S.map((x) => x.s) : [...S].reverse().map((x) => route.length - x.c + this.length / 2);
      this.index = index; this.u = this.stops[index]; this.v = 0; this.dwell = 0; this.active = true;
    }
    get s() { return this.dir > 0 ? this.u : this.route.length - this.u; } // 先頭の位置
    step(dt, time) {
      if (!this.active) return;
      const d = this.stops[this.index] - this.u;
      if (this.v === 0 && d < 0.5) {
        this.dwell += dt;
        if (this.dwell < 25 || (this.deps && time < this.deps[this.index])) return;
        this.dwell = 0;
        if (++this.index < this.stops.length) return;
        if (this.dir > 0) this.active = false; else { this.index = 0; this.u = this.stops[0]; } // 対向は始発駅から再登場
        return;
      }
      const lim = this.dir > 0 ? this.route.limitAt(this.s) : this.route.limitAt(this.s + this.length);
      const target = Math.min(Math.max(15, lim - 8) / 3.6, Math.sqrt(1.2 * Math.max(d, 0)));
      this.v = Math.max(0.3, this.v + RA.clamp(target - this.v, -1.2 * dt, 0.6 * dt));
      this.u += this.v * dt;
      if (this.stops[this.index] - this.u < 0.1) { this.u = this.stops[this.index]; this.v = 0; }
    }
  };
})(window.RA = window.RA || {});
