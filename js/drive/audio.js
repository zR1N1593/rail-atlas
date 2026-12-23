// 音はすべて WebAudio で合成(音声ファイルなし)
(function (RA) {
  RA.DriveAudio = class {
    constructor(sim) {
      this.sim = sim; const c = this.c = new (window.AudioContext || window.webkitAudioContext)(), out = this.out = c.createGain(); out.gain.value = 0.5; out.connect(c.destination);
      const osc = (type) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; g.gain.value = 0; o.connect(g).connect(out); o.start(); return { o, g }; };
      this.motor = osc('sawtooth'); this.motor2 = osc('triangle'); this.buzz = osc('square'); this.horn = [osc('sawtooth'), osc('sawtooth')]; this.horn[0].o.frequency.value = 370; this.horn[1].o.frequency.value = 466; this.buzz.o.frequency.value = 880;
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = b; n.loop = true; this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.roll = c.createGain(); this.roll.gain.value = 0; n.connect(this.lp).connect(this.roll).connect(out); n.start();
      sim.events.on('door', (open) => this.chime(open ? [784, 659] : [659, 784, 659, 784]));
      sim.events.on('ats', (e) => { if (e.state === 'warn') this.chime([1050, 1050]); });
      sim.events.on('boarded', () => this.chime([523, 659, 784, 1047]));
    }
    chime(notes) { notes.forEach((f, i) => { const o = this.c.createOscillator(), g = this.c.createGain(), t = this.c.currentTime + i * 0.28; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6); o.connect(g).connect(this.out); o.start(t); o.stop(t + 0.7); }); }
    update(paused, horn) {
      const t = this.sim.train, now = this.c.currentTime, set = (p, v) => p.setTargetAtTime(v, now, 0.06), k = t.kmh, on = paused ? 0 : 1;
      const load = Math.max(t.traction, t.handle < 0 && k > 8 && !t.emergency ? t.brake * 0.7 : 0), f = k < 25 ? 180 + k * 9 : k < 50 ? 120 + k * 7 : 60 + k * 5; // 段階的に変わるインバータ音
      set(this.motor.o.frequency, f); set(this.motor.g.gain, on * load * 0.035); set(this.motor2.o.frequency, f * 2.01); set(this.motor2.g.gain, on * load * 0.05);
      set(this.lp.frequency, 150 + k * 14); set(this.roll.gain, on * Math.min(0.4, k / 200));
      set(this.buzz.g.gain, on && (this.sim.safety.vigilance || this.sim.safety.state === 'emergency') ? 0.03 : 0); this.horn.forEach((h) => set(h.g.gain, on && horn ? 0.09 : 0));
    }
    close() { this.c.close(); }
  };
})(window.RA = window.RA || {});
