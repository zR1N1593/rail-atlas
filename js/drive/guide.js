// 運転の案内: 制限速度の予告と停止位置。RA.guideInfo は計算だけ(画面に依存しない)、RA.Guide が表示。見た目は style.css の #d-guide
(function (RA) {
  const COMFORT = 0.55, REACT = 3, FULL = 400, OVER = 20; // 予告に使う減速の割合と反応時間(秒)、目盛りの範囲(m)
  // d m 先で kmh まで落とす時の余裕: now=いまブレーキ, soon=まもなく, ''=まだ
  const urgency = (sim, d, kmh, s = sim.train.s + d) => {
    const { train: t, route: r } = sim, v = t.v, w = Math.max(0, kmh - 1) / 3.6; if (v <= Math.max(w, 0.1)) return '';
    const slope = 9.81 * (r.at(s).y - r.at(t.s).y) / Math.max(20, d), a = Math.max(0.18, COMFORT * r.spec.serviceBrake * t.adhesion + Math.min(0, slope)), need = (v * v - w * w) / (2 * a) + v * REACT;
    return d < need ? 'now' : d < need + v * 6 ? 'soon' : '';
  };
  // いまのハンドルのまま止まるまでの距離(ブレーキの効き始めの遅れも含む)。ブレーキをかけていなければ null
  RA.brakingDistance = function (t) {
    const k = t.spec, goal = (t.emergency ? k.emergencyBrake : t.penalty === 'service' ? k.serviceBrake : t.handle < 0 ? k.serviceBrake * -t.handle / k.brakeNotches : 0) * t.adhesion, slope = 9.81 * (t.grade || 0) / 1000, dt = 0.1; let v = t.v, b = t.brake, d = 0;
    if (goal === 0 || v <= 0) return null;
    for (let i = 0; i < 2400; i++) { const c = b + RA.clamp(goal - b, -k.brakeRate * dt, k.brakeRate * dt), a = (b + c) / 2; b = c; const w = v - (a + k.davis[0] + k.davis[1] * v + k.davis[2] * v * v + slope) * dt; if (w <= 0) return d + v * v / 2 / ((v - w) / dt); d += (v + w) / 2 * dt; v = w; }
    return null;
  };
  RA.guideInfo = function (sim) {
    const { train: t, route: r, service: S, signalling: G } = sim, s = t.s, L = r.limits, st = S.current, pending = st.state === 'pending', reach = Math.max(500, t.v * t.v / r.spec.serviceBrake + 400), ahead = [];
    // 下がる制限と、進行以外の信号。停車駅より先の信号は、停車のほうが先なので出さない
    for (let i = 1; i < L.length; i++) if (L[i].s > s && L[i].kmh < L[i - 1].kmh && !(pending && L[i].s > st.s)) ahead.push({ kind: 'limit', d: L[i].s - s, kmh: L[i].kmh });
    for (const g of G.signals) if (g.s > s && g.aspect < 3 && !(pending && g.s > st.s)) ahead.push({ kind: 'signal', aspect: g.aspect, d: g.s - s, kmh: r.spec.signalKmh[g.aspect] });
    ahead.sort((a, b) => a.d - b.d);
    const near = ahead.filter((x) => x.d < reach).slice(0, 2); for (const x of near) x.state = urgency(sim, x.d, x.kmh);
    // 制限の解除: 最後尾が抜けた所で上がる
    let release = null; const now = r.limitAt(s);
    if (sim.safety.limitKmh >= now) for (let i = 1; i < L.length && !release; i++) { const d = L[i].s + r.trainLength - s; if (d <= 0 || L[i].kmh <= L[i - 1].kmh) continue; const k = r.limitAt(s + d + 0.01); if (k > now) release = { d, kmh: k }; }
    if (release && (release.d > 600 || (near[0] && near[0].d < release.d))) release = null;
    let stop = null;
    if (pending) {
      const d = S.distance, win = st.tail ? 5 : 3, state = urgency(sim, d, 0, st.s);
      if (d < FULL || state) stop = { d, win, name: st.name, tail: !!st.tail, state: d > 0 ? state : '', stopped: t.v === 0, run: RA.brakingDistance(t), inside: Math.abs(d) <= win };
    }
    return { limits: near, release, stop };
  };

  const dist = (d) => (d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.max(0, d >= 100 ? Math.round(d / 10) * 10 : Math.round(d)) + ' m');
  const at = (d) => 80 * (1 - Math.sign(d) * Math.sqrt(Math.min(Math.abs(d), d > 0 ? FULL : OVER) / FULL)); // 目盛り: 近いほど拡大する。停止位置が80%の所
  RA.Guide = class {
    constructor(parent, sim) {
      this.sim = sim;
      const el = this.el = document.createElement('div'); el.id = 'd-guide';
      const w = sim.route.spec, band = (m) => `left:${at(m)}%;width:${at(-m) - at(m)}%`;
      el.innerHTML = `<div class="g-limit" hidden><b class="g-sign"></b><div><div class="g-head"></div><div class="g-dist"></div><div class="g-more"></div></div></div>
        <div class="g-stop" hidden><div class="g-row"><span class="g-name"></span><b class="g-left"></b></div>
        <div class="g-scale" aria-hidden="true"><i class="g-win"></i><i class="g-best" style="${band(0.5)}"></i>${[300, 200, 100, 50, 20].map((m) => `<u style="left:${at(m)}%"><span>${m}</span></u>`).join('')}<i class="g-mark"></i><i class="g-pred"></i><i class="g-train"></i></div><div class="g-note"></div></div>`;
      parent.insertBefore(el, parent.querySelector("#d-msg")); this.q = {}; for (const k of ['limit', 'sign', 'head', 'dist', 'more', 'stop', 'name', 'left', 'win', 'pred', 'train', 'note']) this.q[k] = el.querySelector('.g-' + k); this.band = band;
    }
    _text(k, v) { const e = this.q[k]; if (e._v !== v) { e._v = v; e.textContent = v; } }
    update() {
      const { sim, q } = this, t = sim.train, I = RA.guideInfo(sim);
      const a = I.limits[0], b = I.limits[1], up = I.release;
      q.limit.hidden = !a && !up;
      if (a) {
        this._text('sign', a.kmh === 0 ? '停止' : String(a.kmh)); this._text('head', a.kind === 'limit' ? 'この先 制限' : '信号 ' + RA.aspectNames[a.aspect]); this._text('dist', dist(a.d));
        this._text('more', a.state === 'now' ? 'ブレーキ' : a.state === 'soon' ? 'まもなくブレーキ' : b ? `その先 ${b.kmh === 0 ? '停止' : b.kmh}　${dist(b.d)}` : '');
        q.limit.className = 'g-limit ' + (a.state || 'far');
      } else if (up) { this._text('sign', String(up.kmh)); this._text('head', '制限の解除まで'); this._text('dist', dist(up.d)); this._text('more', ''); q.limit.className = 'g-limit up'; }
      const p = I.stop; q.stop.hidden = !p; if (!p) return;
      this._text('name', p.tail ? '停止位置 ' + p.name : p.name + ' 停止位置'); this._text('left', p.d < 0 ? '+' + (-p.d).toFixed(1) + ' m' : p.d < 30 ? p.d.toFixed(1) + ' m' : dist(p.d));
      if (q.win._w !== p.win) { q.win._w = p.win; q.win.style.cssText = this.band(p.win); }
      q.train.style.left = at(p.d) + '%';
      // いまのブレーキのまま止まる位置。err: +は行き過ぎ
      const braking = !p.stopped && p.run !== null, err = braking ? p.run - p.d : 0, m = Math.abs(err), show = braking && p.d > 0;
      q.pred.hidden = !show; if (show) q.pred.style.left = at(-err) + '%';
      const good = p.stopped ? p.inside : show && m <= p.win;
      this._text('note', p.stopped ? (p.inside ? (p.tail ? '停止位置よし' : '停止位置よし　ドアを開けられます') : p.d > 0 ? `あと ${p.d.toFixed(1)} m 前へ` : `${(-p.d).toFixed(1)} m 行き過ぎ`)
        : p.d < 0 ? (p.inside ? '停車' : '行き過ぎ') : show && p.d < FULL ? (m <= 0.5 ? 'このまま停車: ぴったり' : `このまま停車: ${m < 10 ? m.toFixed(1) : Math.round(m)} m ${err > 0 ? '行き過ぎ' : '手前'}`) : p.state === 'now' ? 'ブレーキ' : p.state === 'soon' ? 'まもなくブレーキ' : '');
      q.stop.className = 'g-stop ' + (good ? 'good' : p.d < -p.win || (show && err > p.win) || (!show && p.state === 'now') ? 'now' : !show && p.state === 'soon' ? 'soon' : '');
    }
  };
})(window.RA = window.RA || {});
