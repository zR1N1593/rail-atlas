// 保安装置: ATS(速度照査)と EB装置(無操作検知)
(function (RA) {
  const CREEP = 10, MARGIN = 5, IDLE = 60, GRACE = 5;
  RA.Safety = class {
    constructor(sim) {
      Object.assign(this, { sim, state: 'ok', reason: '', patternKmh: Infinity, limitKmh: sim.route.spec.maxKmh, idle: 0, passed: undefined });
      sim.events.on('handle', () => { this.idle = 0; });
    }
    get vigilance() { return this.idle > IDLE; }
    step(dt) {
      const { train, route, signalling, events } = this.sim, kmh = train.kmh;
      const last = signalling.lastBefore(train.s), idx = last ? signalling.signals.indexOf(last) : -1;
      const sig = last ? (last.aspect === 0 ? 15 : route.spec.signalKmh[last.aspect]) : Infinity;
      this.limitKmh = Math.min(route.limitAt(train.s), sig, route.spec.maxKmh);
      this.patternKmh = Infinity;
      for (const c of RA.constraintsAhead(this.sim)) {
        const v = c.kmh / 3.6;
        this.patternKmh = Math.min(this.patternKmh, Math.max(CREEP, Math.sqrt(v * v + 2 * Math.max(0.2, 0.8 * route.spec.serviceBrake + Math.min(0, c.g)) * c.d) * 3.6));
      }
      if (this.passed !== undefined && idx > this.passed && last.aspect === 0) this.trip('停止信号冒進');
      this.passed = idx;
      this.idle = kmh > 5 ? this.idle + dt : 0;
      if (this.idle > IDLE + GRACE) this.trip('EB装置');
      if (this.state === 'emergency') return;
      const before = this.state, ceiling = Math.min(this.patternKmh, this.limitKmh + MARGIN);
      if (kmh > ceiling || (before === 'brake' && train.v !== 0 && kmh > ceiling - MARGIN)) this.state = 'brake';
      else this.state = train.v !== 0 && kmh > this.patternKmh - MARGIN ? 'warn' : 'ok';
      train.penalty = this.state === 'brake' ? 'service' : 'none';
      if (this.state !== before) events.emit('ats', { state: this.state });
    }
    trip(reason) {
      if (this.state === 'emergency') return;
      this.state = 'emergency'; this.reason = reason; this.sim.train.penalty = 'emergency';
      this.sim.events.emit('ats', { state: 'emergency', reason });
    }
    acknowledge() { // 確認ボタン
      this.idle = 0;
      if (this.state !== 'emergency') return;
      const { train, events } = this.sim;
      if (train.v !== 0) return events.emit('message', '停車してから復帰してください');
      if (train.handle > 0) return events.emit('message', 'ハンドルをブレーキ位置に戻してください');
      this.state = 'ok'; train.penalty = 'none'; events.emit('message', '非常ブレーキを復帰しました');
    }
  };
})(window.RA = window.RA || {});
