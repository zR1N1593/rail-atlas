// 俯瞰の視点。地図のようにつかんで動かし、寄る・引く・回す・傾ける。カメラの位置の計算だけで、描画は view.js。
// at = 見ている地点。null のあいだは列車を追いかける
(function (RA) {
  const MIN = 15, LOW = 0.12, TOP = 1.55; // 距離(m)と、見下ろす角度(ラジアン)
  RA.Bird = class {
    constructor(yaw = 0) { this.at = null; this.yaw = yaw; this.pitch = 0.75; this.dist = 420; this.max = 3000; // max: 引ける距離。描画距離に合わせて view.js が決める
      this.eye = { x: 0, y: 0, z: 0 }; this.focus = null; }
    get free() { return !!this.at; }
    // train = 列車の位置, height(x, z) = 地面の高さ。見ている地点を返す
    aim(train, height) {
      const p = this.at || train; this.focus = { x: p.x, z: p.z, y: this.at ? height(p.x, p.z) : Math.max(train.y, height(p.x, p.z)) };
      const f = this.focus, c = Math.cos(this.pitch) * this.dist; this.eye = { x: f.x + Math.sin(this.yaw) * c, y: f.y + Math.sin(this.pitch) * this.dist, z: f.z + Math.cos(this.yaw) * c };
      this.eye.y = Math.max(this.eye.y, height(this.eye.x, this.eye.z) + 3); return f;
    }
    // ray = { x, y, z }(目から画面の1点への向き)が、見ている高さの面と交わる所。地平線の近くは遠すぎるので null
    hit(ray) { if (!this.focus || ray.y > -0.02) return null; const t = (this.focus.y - this.eye.y) / ray.y; return t > 0 && t < this.dist * 12 ? { x: this.eye.x + ray.x * t, z: this.eye.z + ray.z * t } : null; }
    drag(from, to) { // つかんだ地点が指について来るように動かす
      const a = this.hit(from), b = this.hit(to); if (!a || !b) return; let x = a.x - b.x, z = a.z - b.z; const l = Math.hypot(x, z), most = this.dist * 0.6; if (l > most) { x *= most / l; z *= most / l; }
      const p = this.at || this.focus; this.at = { x: p.x + x, z: p.z + z };
    }
    zoom(k, ray) { // k > 1 で引く。列車を追っていないときは、指した地点に向かって寄る
      const d = RA.clamp(this.dist * k, MIN, this.max), q = d / this.dist; this.dist = d; const h = this.at && ray && this.hit(ray); if (h) this.at = { x: h.x + (this.at.x - h.x) * q, z: h.z + (this.at.z - h.z) * q };
    }
    turn(dx, dy) { this.yaw -= dx; this.pitch = RA.clamp(this.pitch + dy, LOW, TOP); }
    follow() { this.at = null; }
  };
})(window.RA = window.RA || {});
