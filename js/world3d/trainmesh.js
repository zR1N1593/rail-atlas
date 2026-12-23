// 列車の配置と扉。見た目は carbody.js(RA.CarBody)
(function (RA) {
  RA.TrainMesh = class {
    constructor(scene, route, env) {
      this.route = route; this.L = route.spec.carLength; this.body = new RA.CarBody(scene, route, env); this.cars = this.body.cars; // 先頭から順
    }
    // s=先頭位置, dir=-1 は対向列車(右の線路を逆向き)
    place(s, dir = 1) { // 対向列車は、その地点の対向線へ。線路がない所では隠す
      this.cars.forEach((g, i) => {
        const at = s - dir * (i + 0.5) * this.L, off = dir < 0 ? this.route.opposite(at) : 0; if (off === null) { g.visible = false; return; } const p = this.route.at(at, off);
        g.position.set(p.x, p.y, p.z); g.rotation.set(dir * Math.atan(p.g / 1000), -p.h + (dir < 0 ? Math.PI : 0), 0, 'YXZ');
      });
    }
    setDoors(open, side = -1) { this.body.setDoors(open, side); }
    visible(v) { this.cars.forEach((g) => { g.visible = v; }); }
  };
})(window.RA = window.RA || {});
