// 運転前の読み込みの進み具合。路線の形を描き、進んだ分だけ線に色がつき、電車が進む。
(function (RA) {
  // 路線の図。set(0〜1) で進める
  RA.LineProgress = class {
    constructor(el, game, line, reverse) {
      const stops = reverse ? [...line.stops].reverse() : line.stops, al = RA.alignment(game, stops, line.mode, 60), W = 640, H = 240, P = 26;
      const xs = al.pts.map((p) => p.x), zs = al.pts.map((p) => p.z), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...zs) - z0);
      // 縦に長い路線は横に倒して、図を大きく使う
      const turn = h > w * 1.2, a = turn ? h : w, b = turn ? w : h, k = Math.min((W - P * 2) / a, (H - P * 2 - 14) / b), ox = (W - a * k) / 2, oy = (H - 14 - b * k) / 2;
      const at = (p) => (turn ? [ox + (p.z - z0) * k, oy + (w - (p.x - x0)) * k] : [ox + (p.x - x0) * k, oy + (p.z - z0) * k]).map((v) => Math.round(v * 10) / 10);
      const step = Math.max(1, Math.floor(al.pts.length / 900)), pts = al.pts.filter((p, i) => i % step === 0 || i === al.pts.length - 1).map((p) => at(p).join(',')).join(' ');
      const real = stops.map((id) => !game.station(id).node), S = al.stationIndex.filter((_, k) => real[k]).map((i) => at(al.pts[i])), r = S.length > 30 ? 2.2 : 3.4, named = stops.filter((_, k) => real[k]), name = (i) => RA.esc(game.station(named[i]).name), n = S.length - 1;
      const label = (i) => `<text x="${RA.clamp(S[i][0], 40, W - 40)}" y="${Math.min(H - 4, S[i][1] + 20)}" text-anchor="middle">${name(i)}</text>`;
      el.innerHTML = `<svg class="lp" viewBox="0 0 ${W} ${H}" role="img" aria-label="${RA.esc(line.name)}の形"><polyline class="lp-base" points="${pts}"/><polyline class="lp-done" points="${pts}" pathLength="1" style="stroke:${line.color}"/>${S.map(([x, y]) => `<circle class="lp-st" cx="${x}" cy="${y}" r="${r}"/>`).join('')}<g class="lp-train"><circle r="9" style="fill:${line.color}"/><rect x="-4" y="-5" width="8" height="8" rx="1.5"/><path d="M-3 5h6"/></g>${label(0)}${RA.isLoop(stops) ? '' : label(n)}</svg>`;
      this.done = el.querySelector('.lp-done'); this.train = el.querySelector('.lp-train'); this.total = this.done.getTotalLength(); this.p = 0; this.set(0);
    }
    set(p) { // 後戻りはさせない
      if (!this.done.isConnected) return; // 画面を閉じた後
      this.p = Math.max(this.p, RA.clamp(p, 0, 1)); this.done.style.strokeDasharray = this.p + ' 2';
      const q = this.done.getPointAtLength(this.total * this.p); this.train.setAttribute('transform', `translate(${q.x} ${q.y})`);
    }
  };

  // 読み込みの画面。項目ごとの重みで全体の割合を出す
  const ITEMS = [['terrain', '地形', 35], ['route', '線路', 10], ['map', '街の地図', 15], ['photo', '地面', 20], ['building', '建物', 20]];
  RA.LoadingScreen = class {
    constructor(game, line, reverse, { onSkip, onCancel }) {
      const el = this.el = document.createElement('div'); el.id = 'd-wait'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '運転の準備');
      el.innerHTML = `<div class="ld"><p class="ld-name">${RA.esc(line.name)}</p><div class="ld-map"></div><div class="ld-num"><b>0</b><span>%</span></div><div class="ld-now" role="status">運転の準備をしています</div>
        <ul>${ITEMS.map(([k, t]) => `<li data-i="${k}"><span>${t}</span><i><u></u></i><em>待機中</em></li>`).join('')}</ul><div class="ld-btn"><button data-l="skip" disabled>読み込みを待たずに出発</button><button data-l="cancel">地図に戻る</button></div></div>`;
      document.body.append(el); this.line = new RA.LineProgress(el.querySelector('.ld-map'), game, line, reverse); this.part = {}; this.since = null;
      el.addEventListener('click', (e) => { const k = e.target.dataset.l; if (k === 'skip') onSkip(); if (k === 'cancel') onCancel(); });
    }
    set(key, done, total) {
      const v = total ? RA.clamp(done / total, 0, 1) : 1, li = this.el.querySelector(`[data-i=${key}]`); this.part[key] = Math.max(this.part[key] || 0, v);
      li.className = done >= total ? 'ok' : 'on'; li.querySelector('u').style.width = (done >= total ? 1 : this.part[key]) * 100 + '%'; li.querySelector('em').textContent = done >= total ? '完了' : `${Math.floor(done)} / ${total}`;
      this.line.set(ITEMS.reduce((a, [k, , w]) => a + (this.part[k] || 0) * w, 0) / 100); this.el.querySelector('.ld-num b').textContent = Math.floor(this.line.p * 100);
      const now = ITEMS.find(([k]) => (this.part[k] || 0) < 1); this.el.querySelector('.ld-now').textContent = now ? now[1] + 'を読み込んでいます' : '出発します';
    }
    note(t) { this.el.querySelector('.ld-now').textContent = t; }
    // 3D の街の読み込み。そろったら true。8秒進まない項目は待たず、全体でも30秒で出発する(残りは運転しながら読む)
    scene(status, limit = 30000, stuck = 8000) {
      const t = performance.now(); if (this.since === null) { this.since = t; this.el.querySelector('[data-l=skip]').disabled = false; }
      let all = true; this.step = this.step || {}; for (const [k, [a, b]] of Object.entries(status)) {
        this.set(k, a, b); const q = this.step[k] || (this.step[k] = { a: -1, t }); if (q.a !== a) { q.a = a; q.t = t; } if (a >= b) continue;
        if (t - q.t < stuck) all = false; else this.el.querySelector(`[data-i=${k}] em`).textContent = 'あとで読む';
      }
      if (!all) this.full = null; else if (!this.full) this.full = t; // 続きの読み込みが始まることがあるので、少しだけ様子を見る
      return (all && t - this.full > 500 && t - this.since > 800) || t - this.since > limit;
    }
    close() { this.el.remove(); }
  };
})(window.RA = window.RA || {});
