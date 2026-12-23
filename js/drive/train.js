// 車両の運動。ハンドル: +1..+5=力行P, 0=N, -1..-7=ブレーキB, -8=非常EB
(function (RA) {
  RA.Train = class {
    constructor(spec, length, s, events) {
      Object.assign(this, { spec, length, s, events, v: 0, a: 0, handle: -spec.brakeNotches, reverser: 1, traction: 0, brake: spec.serviceBrake,
        penalty: 'none', adhesion: 1, doorTarget: 0, door: 0 });
    }
    get kmh() { return Math.abs(this.v) * 3.6; }
    get ebHandle() { return -this.spec.brakeNotches - 1; }
    get doorsClosed() { return this.door === 0 && this.doorTarget === 0; }
    get emergency() { return this.handle === this.ebHandle || this.penalty === 'emergency'; }
    label(n = this.handle) { return n === this.ebHandle ? 'EB' : n > 0 ? 'P' + n : n < 0 ? 'B' + -n : 'N'; }
    setHandle(n) {
      n = RA.clamp(n, this.ebHandle, this.spec.powerNotches);
      if (n !== this.handle) { this.handle = n; this.events.emit('handle', n); }
    }
    maxAccel() { // その速度で出せる加速度(P5)
      const k = this.spec, v = this.kmh;
      if (v >= k.maxKmh) return 0;
      return k.startAccel * Math.min(1, k.baseKmh / Math.max(v, 1)) * Math.min(1, k.weakFieldKmh / Math.max(v, 1));
    }
    step(dt, route) {
      const k = this.spec, near = (x, t, d) => x + RA.clamp(t - x, -d, d);
      const power = this.handle > 0 && this.reverser !== 0 && this.doorsClosed && this.penalty === 'none';
      this.traction = near(this.traction, power ? this.handle / k.powerNotches : 0, k.tractionRate * dt * (power ? 1 : 3));
      const cmd = this.emergency ? k.emergencyBrake : this.penalty === 'service' ? k.serviceBrake : this.handle < 0 ? k.serviceBrake * -this.handle / k.brakeNotches : 0;
      this.brake = near(this.brake, cmd * this.adhesion, k.brakeRate * dt);
      this.grade = (route.at(this.s).g + route.at(this.s - this.length).g) / 2;
      const sp = Math.abs(this.v), prev = this.v;
      const drive = this.reverser * this.traction * this.maxAccel() - 9.81 * this.grade / 1000;
      const resist = this.brake + k.davis[0] + k.davis[1] * sp + k.davis[2] * sp * sp;
      if (prev === 0) this.v = Math.abs(drive) > resist ? (drive - Math.sign(drive) * resist) * dt : 0;
      else {
        this.v = prev + (drive - Math.sign(prev) * resist) * dt;
        if (this.v * prev < 0 && Math.abs(drive) <= resist) this.v = 0;
      }
      this.a = (this.v - prev) / dt;
      this.s += (prev + this.v) / 2 * dt;
      if (prev !== 0 && this.v === 0) this.events.emit('stopped', { shock: this.brake });
      this.door = near(this.door, this.doorTarget, dt / k.doorTime);
    }
  };
})(window.RA = window.RA || {});
