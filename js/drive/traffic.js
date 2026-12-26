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
  // 時刻表(diagram.js)の列車。時刻から位置が決まるので、早送りしてもずれない。q = 時刻表の1本, dir = route の進む向きなら1
  RA.PlanTrain = class {
    constructor(route, q, dir, first = 0) { // first: route の端が、列車の何番目の駅にあたるか(路線の一部だけを走るとき)
      Object.assign(this, { route, dir, length: route.trainLength, plan: q, active: false, u: 0, v: 0, dwell: 0 }); const all = route.all, n = all.length;
      this.keys = []; for (let j = 0; j < n; j++) { const k = first + j; if (q.pass[k]) continue; const c = all[dir > 0 ? j : n - 1 - j].c; this.keys.push({ u: (dir > 0 ? c : route.length - c) + this.length / 2, a: q.arr[k] * 60, d: q.dep[k] * 60 }); } // 停車駅ごとの、先頭の位置と着発の時刻(秒)
      this.from = this.keys[0].d - 60; this.to = this.keys[this.keys.length - 1].a + 40; this.keys[0].a = this.from;
    }
    get s() { return this.dir > 0 ? this.u : this.route.length - this.u; }
    step(dt, time) {
      if (time < this.from - 60) time += 86400; // 前の日の深夜の列車
      if (!(this.active = time >= this.from && time <= this.to)) return; const K = this.keys; let i = 0; while (i < K.length - 1 && time >= K[i + 1].a) i++; const p = K[i], q = K[i + 1];
      if (!q || time <= p.d) { const el = time - p.a, stay = (q ? p.d : this.to) - p.a; this.u = p.u; this.v = 0; this.dwell = el < stay / 2 ? el : 25 - (stay - el); return; }
      const D = q.u - p.u, T = q.a - p.d, t = time - p.d, a = Math.max(0.65, 4 * D / (T * T) * 1.0001), v = (a * T - Math.sqrt(Math.max(0, a * a * T * T - 4 * a * D))) / 2, r = v / a; // 加速 → 一定の速さ → 減速
      this.dwell = 0; if (t < r) { this.u = p.u + a * t * t / 2; this.v = Math.max(0.01, a * t); } else if (t > T - r) { this.u = q.u - a * (T - t) ** 2 / 2; this.v = Math.max(0.01, a * (T - t)); } else { this.u = p.u + v * r / 2 + v * (t - r); this.v = v; }
    }
  };
  // その路線を走る、時刻表の列車すべて
  RA.planTrains = function (diagram, route) {
    const ids = route.all.map((x) => x.id), fwd = ids.join(), back = [...ids].reverse().join(), out = [], known = new Map();
    const find = (S, want) => { if (S.join() === want) return 0; for (let i = 0; i + ids.length <= S.length; i++) if (S.slice(i, i + ids.length).join() === want) return i; return -1; }; // 路線の一部だけを走るときは、列車の停車順の中から同じ並びを探す
    for (const q of diagram.trains) { if (q.line !== route.lineId) continue; let w = known.get(q.stops); if (!w) { const a = find(q.stops, fwd); known.set(q.stops, w = a >= 0 ? [1, a] : [-1, find(q.stops, back)]); } if (w[1] >= 0) out.push(new RA.PlanTrain(route, q, w[0], w[1])); } return out;
  };
})(window.RA = window.RA || {});
