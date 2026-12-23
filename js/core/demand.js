// 移動需要: 都市圏を1kmマスに分け、居住者と就業地から「どこからどこへ何人」を求める。
(function (RA) {
  const MAX_CELLS = 900;

  RA.Demand = class {
    constructor(city) {
      const RADIUS = city.radius || 22, LIMIT = city.radius > 22 ? MAX_CELLS * 2 : MAX_CELLS;
      this.city = city;
      const kx = 111.32 * Math.cos(city.lat * Math.PI / 180), ky = 110.57;
      const cells = [];
      for (let x = -RADIUS; x <= RADIUS; x++) for (let y = -RADIUS; y <= RADIUS; y++) {
        const c = { lon: city.lon + x / kx, lat: city.lat + y / ky, homes: 0, jobs: 0 };
        for (const [, lon, lat, homes, jobs, sigma] of city.centres) {
          const d2 = ((c.lon - lon) * kx) ** 2 + ((c.lat - lat) * ky) ** 2;
          const w = Math.exp(-d2 / (2 * sigma * sigma)) / (2 * Math.PI * sigma * sigma) * 10000;
          c.homes += homes * w; c.jobs += jobs * w;
        }
        if (c.homes + c.jobs > 500) cells.push(c);
      }
      cells.sort((a, b) => b.homes + b.jobs - a.homes - a.jobs);
      this.cells = cells.slice(0, LIMIT);
      // 各マスから見た「就業地の引力」の合計(発生量を配分する分母)
      for (const a of this.cells) {
        a.pull = 0;
        for (const b of this.cells) a.pull += this._attraction(a, b);
      }
    }
    _attraction(a, b) { return b.jobs * Math.exp(-RA.dist(a, b) / RA.behaviour.decayKm); }
    // a に住む人の a→b の移動(片道/日)
    trips(a, b) { return a.homes * RA.behaviour.tripsPerResident * this._attraction(a, b) / a.pull; }
    nearestName(p) {
      let best = null, bd = Infinity;
      for (const c of this.city.centres) { const d = RA.dist(p, { lon: c[1], lat: c[2] }); if (d < bd) { bd = d; best = c[0]; } }
      return bd < 1.2 ? best : null;
    }
  };
})(window.RA = window.RA || {});
