// 旅客営業: ダイヤ、停車判定、ドア、乗降、採点
(function (RA) {
  const WINDOW = 3, MISS = 40;
  RA.BOARDING = 20;
  RA.Service = class {
    constructor(sim, timetable) {
      this.sim = sim;
      this.stops = sim.route.stations.map((st, i) => ({ ...st, arr: timetable ? timetable[i].arr : null, dep: timetable ? timetable[i].dep : null,
        state: 'pending', boarding: 0, waiting: 1, actualArr: null, error: null, points: 0 }));
      this.first = this.index = sim.from; this.finished = false; this.penalties = {}; this.over = 0;
      for (const x of this.stops.slice(0, this.first)) x.state = 'departed'; // 途中の駅から始めるとき、手前の駅は扱わない
      this.stops[this.first].state = 'boarding'; sim.train.door = sim.train.doorTarget = 1; // 始発はドアが開いた状態から
      sim.events.on('ats', (e) => { if (e.state === 'brake') this.penalize('ATSブレーキ', 30); if (e.state === 'emergency') this.penalize('非常ブレーキ(' + e.reason + ')', 80); });
      sim.events.on('handle', (n) => { if (n === sim.train.ebHandle && sim.train.v !== 0) this.penalize('非常ブレーキ使用', 40); });
      sim.events.on('stopped', (e) => { if (e.shock > 0.65 * sim.train.spec.serviceBrake) this.penalize('停車時の衝動', 10); });
    }
    get current() { return this.stops[this.index]; }
    get distance() { return this.current.s - this.sim.train.s; }
    get maxScore() { return (this.stops.length - 1 - this.first) * 200; }
    get score() { return Math.max(0, Math.round(this.stops.reduce((a, x) => a + x.points, 0) - Object.values(this.penalties).reduce((a, x) => a + x.points, 0))); }
    penalize(reason, points) {
      const p = this.penalties[reason] = this.penalties[reason] || { count: 0, points: 0 };
      p.count++; p.points += points; this.sim.events.emit('penalty', { reason, points });
    }
    toggleDoors() {
      const { train, events, time } = this.sim, st = this.current, say = (m) => events.emit('message', m);
      if (train.doorTarget === 1) {
        if (st.state === 'boarding') return say('乗降中です');
        train.doorTarget = 0; return events.emit('door', false);
      }
      if (train.v !== 0) return say('走行中はドアを開けられません');
      if (Math.abs(this.distance) > WINDOW) return say('停止位置から外れています(' + Math.abs(this.distance).toFixed(1) + ' m)');
      train.doorTarget = 1; events.emit('door', true);
      if (st.state !== 'pending') return;
      st.state = 'boarding'; st.actualArr = time; st.error = -this.distance; // +は行き過ぎ
      const diff = st.arr === null ? 0 : time - st.arr, late = diff > 0 ? diff : Math.max(0, -diff - 30); // 30秒までの早着は減点しない
      st.points = 100 * RA.clamp(1 - (Math.abs(st.error) - 0.5) / WINDOW, 0, 1) + 100 * RA.clamp(1 - (late - 15) / 105, 0, 1);
      events.emit('arrive', st);
    }
    step(dt) {
      if (this.finished) return;
      const { train, time, safety, events } = this.sim, st = this.current, last = this.index === this.stops.length - 1;
      if (st.state === 'boarding' && train.door === 1) {
        st.boarding += dt; st.waiting = Math.max(0, 1 - st.boarding / RA.BOARDING);
        if (st.boarding >= RA.BOARDING) { st.state = 'ready'; events.emit('boarded', st); }
      }
      if (st.tail && st.state === 'pending' && train.v === 0 && Math.abs(this.distance) < 5) { // 引き上げ線: 止まれば乗務終了
        st.state = 'ready'; st.actualArr = time; st.error = -this.distance; st.points = 100 * RA.clamp(1 - (Math.abs(st.error) - 1) / 5, 0, 1) + 100; events.emit('arrive', st);
      }
      if (st.state === 'ready' && last) { this.finished = true; events.emit('finished', this); }
      else if (st.state === 'ready' && train.doorsClosed && train.v > 0.3) {
        if (st.dep !== null && time < st.dep - 5) this.penalize('早発', 30);
        st.state = 'departed'; this.index++; events.emit('depart', this.current);
      } else if (st.state === 'pending' && this.distance < -MISS) {
        st.state = 'missed'; this.penalize('停車駅通過', 100);
        if (last) { this.finished = true; events.emit('finished', this); } else this.index++;
      }
      if (train.kmh > safety.limitKmh + 2) { this.over += dt; if (this.over >= 1) { this.over--; this.penalize('速度超過', 3); } }
    }
  };
})(window.RA = window.RA || {});
