// 自動運転。プレイヤーと同じ操作だけを使う(所要時間の計測とテストにも使う)。
(function (RA) {
  RA.Autopilot = class {
    constructor(sim) { this.sim = sim; this.enabled = false; this.wait = 0; }
    step(dt) {
      if (!this.enabled || (this.wait -= dt) > 0) return;
      this.wait = 0.2;
      const { train, service, safety, signalling, time } = this.sim, spec = train.spec, full = -spec.brakeNotches, decel = 0.55 * spec.serviceBrake;
      if (service.finished) return train.setHandle(-5);
      if (safety.vigilance || safety.state === 'emergency') { if (train.v === 0) train.setHandle(full); safety.acknowledge(); }
      const st = service.current;
      if (train.doorTarget === 1) {
        train.setHandle(full);
        if (st.state === 'ready' && (st.dep === null || time >= st.dep - 3)) service.toggleDoors();
        return;
      }
      if (!train.doorsClosed) return;
      if (train.v === 0 && st.state === 'pending' && !st.tail && Math.abs(service.distance) < 2.95) return service.toggleDoors();
      if (st.state === 'ready' && st.dep !== null && time < st.dep) return;
      const v = train.v, lag = v * 0.5; // ブレーキの遅れを見込む
      let vt = (safety.limitKmh - 3) / 3.6, need = 0;
      const consider = (d, w, g) => {
        d = Math.max(d, 0);
        const p = Math.sqrt(w * w + 2 * Math.max(0.18, decel + 0.8 * Math.min(0, g)) * d);
        if (p < vt) { vt = p; need = v > w ? (v * v - w * w) / (2 * Math.max(d, 0.2)) : 0; }
      };
      for (const c of RA.constraintsAhead(this.sim)) if (c.kmh === 0) consider(c.d - 14 - lag, 0, c.g); else consider(c.d - 10 - lag, (c.kmh - 3) / 3.6, c.g);
      if (st.state === 'pending') consider(service.distance - lag * 0.4 - 1.6, 0, 9.81 * (this.sim.route.at(st.s).y - this.sim.route.at(train.s).y) / Math.max(20, service.distance));
      const err = vt - v, sig = signalling.nextAfter(train.s);
      if (v === 0 && ((sig && sig.aspect === 0 && sig.s - train.s < 18 && st.state !== 'pending') || vt < 0.3)) return train.setHandle(full);
      if (need > 0.25 && err < 0.8) {
        const grade = 9.81 * (train.grade || 0) / 1000;
        train.setHandle(-RA.clamp(Math.round((need - grade) * spec.brakeNotches / train.adhesion / spec.serviceBrake - err), 1, 7));
      } else if (err > 1.5) train.setHandle(5); else if (err > 0.5) train.setHandle(3); else if (err > -0.4) train.setHandle((train.grade || 0) > 8 ? 2 : 0);
      else train.setHandle(-RA.clamp(Math.round(-err * 2 - Math.min(0, train.grade || 0) * 9.81 / 1000 * 7), 1, 7));
    }
  };
})(window.RA = window.RA || {});
