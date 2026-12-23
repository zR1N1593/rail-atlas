// 運転シミュレーション全体。描画には依存しない。
(function (RA) {
  RA.Simulation = class {
    // options: start(秒), weather, leader(先行列車), timetable, from(出発する駅。route.stations の番号)
    constructor(route, { start = 36000, weather = 'clear', leader = false, timetable = null, from = 0 } = {}) {
      this.route = route; this.from = from; this.events = new RA.Events(); this.time = start;
      this.train = new RA.Train(route.spec, route.trainLength, route.stations[from].s, this.events);
      if (weather === 'rain') this.train.adhesion = 0.88;
      this.signalling = new RA.Signalling(route);
      this.safety = new RA.Safety(this);
      this.service = new RA.Service(this, timetable);
      this.autopilot = new RA.Autopilot(this);
      this.leader = leader && timetable && route.stations.length > from + 2 ? new RA.OtherTrain(route, 1, from + 1, timetable.map((t) => (t.dep === null ? 0 : t.dep - 110))) : null;
      this.oncoming = [];
      const n = route.plan.segs.some((q) => q.n < 2) ? 0 : route.stations.filter((x) => !x.tail).length - 1; // 単線区間がある路線では、対向列車は出さない
      for (let i = 0; i < n; i += Math.max(1, Math.ceil(n / 5))) this.oncoming.push(new RA.OtherTrain(route, -1, i));
      this._signals();
    }
    _signals() { const L = this.leader; this.signalling.update(L && L.active ? [{ front: L.s, rear: L.s - L.length }] : []); }
    step(dt) {
      this.time += dt;
      if (this.leader) this.leader.step(dt, this.time);
      for (const o of this.oncoming) o.step(dt, this.time);
      this._signals();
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
  // 環状線はどの駅からでも1周できるように、その駅で始まり、その駅で終わる並びの line を返す
  RA.departures = function (line, reverse = false) {
    const stops = reverse ? [...line.stops].reverse() : line.stops, end = stops.length - 1, pass = new Set(line.pass || []), loop = RA.isLoop(stops);
    return stops.slice(0, end).filter((id, i) => i === 0 || !pass.has(id)).map((id, from) => {
      if (!loop || from === 0) return { id, from, line };
      const k = line.stops.indexOf(id);
      return { id, from: 0, line: { ...line, stops: [...line.stops.slice(k, -1), ...line.stops.slice(0, k), id] } };
    });
  };
})(window.RA = window.RA || {});
