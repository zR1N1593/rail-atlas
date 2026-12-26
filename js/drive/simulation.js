// 運転シミュレーション全体。描画には依存しない。
(function (RA) {
  RA.Simulation = class {
    // options: start(秒), weather, leader(先行列車), timetable, from(出発する駅。route.stations の番号), diagram(その日の時刻表。あれば、対向列車を時刻表どおりに走らせる)
    constructor(route, { start = 36000, weather = 'clear', leader = false, timetable = null, from = 0, diagram = null, plan = null } = {}) { // plan: 自分が運転する時刻表の列車
      this.route = route; this.from = from; this.events = new RA.Events(); this.time = start;
      this.train = new RA.Train(route.spec, route.trainLength, route.stations[from].s, this.events);
      if (weather === 'rain') this.train.adhesion = 0.88;
      this.signalling = new RA.Signalling(route);
      this.safety = new RA.Safety(this);
      this.service = new RA.Service(this, timetable);
      this.autopilot = new RA.Autopilot(this);
      this.leader = leader && timetable && route.stations.length > from + 2 ? new RA.OtherTrain(route, 1, from + 1, timetable.map((t) => (t.dep === null ? 0 : t.dep - 110))) : null;
      const all = diagram ? RA.planTrains(diagram, route) : []; this.diagram = diagram; this.oncoming = all.filter((t) => t.dir < 0);
      // 同じ路線を同じ向きに走る、前と後ろの列車。先行列車を選んだときは、すぐ前の列車のかわりにそれを走らせる
      const k = route.stations[from].i + (route.first || 0); this.mates = plan ? all.filter((t) => t.dir > 0 && t.plan !== plan) : []; for (const t of this.mates) t.ahead = t.plan.dep[k] < plan.dep[k]; if (this.leader) this.mates = this.mates.filter((t) => !t.ahead || t.plan.dep[k] < plan.dep[k] - 8);
      const n = diagram || route.plan.segs.some((q) => q.n < 2) ? 0 : route.stations.filter((x) => !x.tail).length - 1; // 時刻表がないとき。単線区間がある路線では出さない
      for (let i = 0; i < n; i += Math.max(1, Math.ceil(n / 5))) this.oncoming.push(new RA.OtherTrain(route, -1, i));
      for (const o of this.oncoming) o.step(0, this.time);
      this._mates(0); this._signals();
    }
    get traffic() { return this.mates.length ? [...this.oncoming, ...this.mates] : this.oncoming; } // 自分の路線の、ほかの列車すべて
    // 自分の列車が時刻からずれても重ならないように、近づきすぎた列車は出さない
    _mates(dt) { const s = this.train.s, rear = s - this.route.trainLength; for (const t of this.mates) { t.step(dt, this.time); if (t.active && (t.ahead ? t.s - t.length < s + 5 : t.s > rear - 60)) t.active = false; } }
    _signals() { const L = this.leader, on = this.mates.filter((t) => t.active && t.ahead); if (L && L.active) on.push(L); this.signalling.update(on.map((t) => ({ front: t.s, rear: t.s - t.length }))); }
    step(dt) {
      this.time += dt;
      if (this.leader) this.leader.step(dt, this.time);
      for (const o of this.oncoming) o.step(dt, this.time);
      this._mates(dt); this._signals();
      this.autopilot.step(dt); this.safety.step(dt); this.train.step(dt, this.route); this.service.step(dt);
    }
  };
  // ダイヤの自動作成: 自動運転で一度走らせ、実際の所要時間に余裕を足す
  RA.makeTimetable = function (route, start, from = 0) {
    const sim = new RA.Simulation(route, { start: 0, from }), S = sim.service, out = route.stations.slice(0, from).map(() => ({ arr: null, dep: null })); // 出発駅より前は走らない
    out[from] = { arr: null, dep: start + 30 };
    sim.oncoming = []; sim.autopilot.enabled = true;
    let left = 0, t = start + 30;
    sim.events.on('depart', () => { left = sim.time; });
    sim.events.on('arrive', (st) => {
      t += Math.ceil(((sim.time - left) * 1.06 + 5) / 5) * 5;
      const arr = t; t += 30;
      out[st.index] = { arr, dep: st.index === route.stations.length - 1 ? null : t };
    });
    for (let i = 0; i < 200000 && !S.finished; i++) sim.step(0.1);
    // 走りきれない路線(駅間が短すぎる等)は距離から見積もる
    for (let i = from + 1; i < route.stations.length; i++) if (!out[i]) { const arr = out[i - 1].dep + 40 + Math.round((route.stations[i].c - route.stations[i - 1].c) / 8); out[i] = { arr, dep: i === route.stations.length - 1 ? null : arr + 30 }; }
    return out;
  };
  // 出発できる駅の一覧(進む順。通過駅と終点は除く)。from は route.stations の番号。
  // 環状線も同じ: 途中の駅から出たら、終点(並びの最初で最後の駅)まで走る。時刻表の列車と同じ区切り方
  RA.departures = function (line, reverse = false) {
    const stops = reverse ? [...line.stops].reverse() : line.stops, end = stops.length - 1, pass = new Set(line.pass || []);
    return stops.slice(0, end).filter((id, i) => i === 0 || !pass.has(id)).map((id, from) => ({ id, from, i: stops.indexOf(id), line }));
  };
})(window.RA = window.RA || {});
