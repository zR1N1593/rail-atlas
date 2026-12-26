(function (RA) {
  RA.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // 長い並びでも使える最小・最大(Math.min(...並び) は、十数万個を超えるとエラーになる)
  RA.least = (a, f = (x) => x) => { let m = Infinity; for (let i = 0; i < a.length; i++) { const v = f(a[i]); if (v < m) m = v; } return m; };
  RA.most = (a, f = (x) => x) => { let m = -Infinity; for (let i = 0; i < a.length; i++) { const v = f(a[i]); if (v > m) m = v; } return m; };
  RA.smooth = (t) => { t = RA.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  // 2点間の距離(km)
  RA.dist = (a, b) => {
    const r = Math.PI / 180, dy = (b.lat - a.lat) * r, dx = (b.lon - a.lon) * r;
    const h = Math.sin(dy / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dx / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  RA.isLoop = (stops) => stops.length > 3 && stops[0] === stops[stops.length - 1];
  RA.esc = (t) => String(t).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  RA.num = (n) => Math.round(n).toLocaleString('ja-JP');
  RA.money = (n) => (Math.abs(n) >= 100 ? RA.num(n) : (Math.round(n * 10) / 10).toLocaleString('ja-JP')) + '億円';
  RA.clock = (min) => {
    const d = Math.floor(min / 1440) + 1, m = Math.floor(min % 1440);
    return { day: d, time: String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') };
  };
  RA.Events = class {
    constructor() { this.h = {}; }
    on(type, fn) { (this.h[type] = this.h[type] || []).push(fn); }
    emit(type, data) { (this.h[type] || []).forEach((fn) => fn(data)); }
  };
  RA.Heap = class { // 最小ヒープ [key, value]
    constructor() { this.a = []; }
    push(k, v) {
      const a = this.a; let i = a.push([k, v]) - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
    }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0; ;) {
          let m = i; const l = 2 * i + 1, r = l + 1;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
    get size() { return this.a.length; }
  };
})(window.RA = window.RA || {});
(function (RA) {
  RA.hms = (sec) => [sec / 3600 % 24, sec / 60 % 60, sec % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
  // 毎回同じ景色になるように、種つき乱数を使う
  RA.random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
})(window.RA);
