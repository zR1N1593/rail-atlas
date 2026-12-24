// 車内LCD: ドアの上にある案内画面。次の駅、所要時間、乗り換え、開くドアの側、路線図を出す。見た目は style.css の #d-lcd
(function (RA) {
  const esc = RA.esc;
  // その駅で乗り換えられる路線。同じ駅、100m以内の駅、同じ名前で400m以内の駅を通る、別の路線(同じ線路を走る種別は除く)
  RA.transferLines = function (game, id, line) {
    const s = game.station(id); if (!s) return []; const me = game.line(line.id) || line, keys = new Set(game.edgeKeys(me.stops, me.mode)), own = new Set(RA.services(game, me).filter((l) => game.edgeKeys(l.stops, l.mode).some((k) => keys.has(k))).map((l) => l.id)); own.add(line.id);
    const near = new Set(game.stations.filter((x) => { if (x.id === id) return true; const d = RA.dist(s, x); return d < 0.1 || (x.name === s.name && d < 0.4) || (d < 0.6 && RA.joined(game, id, x.id, true)); }).map((x) => x.id));
    return game.lines.filter((l) => !own.has(l.id) && l.stops.some((x) => near.has(x) && !(l.pass || []).includes(x)));
  };
  // 今の案内の中身(画面によらない)。phase: stop=停車中, next=走行中, soon=まもなく, end=終点
  RA.lcdInfo = function (sim) {
    const S = sim.service, st = S.current, i = S.index, t = sim.train, at = ['boarding', 'ready'].includes(st.state), last = S.stops.reduce((a, x, k) => (x.tail ? a : k), 0), run = st.arr !== null && st.dep !== undefined ? st.arr - sim.time : null;
    const soon = !at && (S.distance < Math.max(500, t.v * 28)), here = st.tail ? S.stops[i - 1] : st, phase = st.tail || (at && i === last) || S.finished ? 'end' : at ? 'stop' : soon ? 'soon' : 'next';
    const late = at ? 0 : Math.max(0, sim.time + Math.max(0, S.distance) / Math.max(8, sim.route.spec.maxKmh / 3.6 * 0.6) - st.arr), mins = (x) => (x.arr === null ? 0 : Math.max(1, Math.round((x.arr + late - sim.time) / 60)));
    return { phase, here, index: Math.min(i, last), last, late: Math.floor(late / 60), right: sim.route.doorsRight(here), dest: S.stops[last], ahead: S.stops.slice(st.tail ? last : i, last + 1).map((x, k) => ({ name: x.name, id: x.id, min: at && !k ? 0 : mins(x) })), run };
  };
  const JA = { stop: 'ただいま', soon: 'まもなく', next: '次は', end: '終点' }, EN = { stop: 'Now stopping at', soon: 'Arriving at', next: 'Next', end: 'Terminal' };
  RA.Lcd = class {
    // mode: 0=なし, 1=小さく, 2=大きく(2画面)
    constructor(parent, game, sim, line) {
      Object.assign(this, { game, sim, line, mode: 0, at: 0 }); const el = this.el = document.createElement('div'); el.id = 'd-lcd'; el.hidden = true;
      el.innerHTML = '<div class="l-case"><div class="l-scr l-map"></div><div class="l-scr l-main"></div></div><div class="l-ctl"><button data-l="size"></button><button data-l="off">閉じる</button></div>'; parent.append(el);
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-l]'); if (!b) return; e.stopPropagation(); b.blur(); this.set(b.dataset.l === 'off' ? 0 : this.mode === 1 ? 2 : 1); });
      const l = game.line(line.id) || line, known = /(各駅停車|各停|普通|区間快速|通勤快速|準急|快速|急行|特急)$/.exec(l.name); this.kind = l.kind || (known ? known[1] : (l.pass || []).length ? '' : '各駅停車'); this.trans = new Map(); this.loop = RA.isLoop(l.stops);
    }
    next() { this.set((this.mode + 1) % 3); }
    set(mode) { this.mode = mode; this.el.hidden = !mode; this.el.className = mode === 2 ? 'big' : 'small'; this.el.querySelector('[data-l=size]').textContent = mode === 2 ? '小さく' : '大きく'; this.at = 0; this.update(); }
    _transfers(id) { if (!this.trans.has(id)) this.trans.set(id, RA.transferLines(this.game, id, this.line)); return this.trans.get(id); }
    update() {
      if (!this.mode) return; const now = performance.now(); if (now - this.at < 250) return; this.at = now;
      const I = RA.lcdInfo(this.sim), tr = this._transfers(I.here.id), pages = ['name', 'line']; if (tr.length) pages.push('trans'); if (I.phase === 'soon' || I.phase === 'stop') pages.push('door'); const page = this.page || pages[Math.floor(now / 5500) % pages.length];
      this._put('.l-main', this._head(I) + { name: () => this._name(I), line: () => this._strip(I), trans: () => this._trans(I, tr), door: () => this._door(I) }[pages.includes(page) ? page : 'name']() + this._foot(I)); if (this.mode === 2) this._put('.l-map', this._route(I));
    }
    _put(q, html) { const e = this.el.querySelector(q); if (e._h !== html) { e.innerHTML = html; e._h = html; } }
    _head(I) {
      const to = this.loop ? this._toward(I) : esc(I.dest.name) + ' 行', en = Math.floor(performance.now() / 5500) % 4 === 3;
      return `<header style="--c:${this.line.color}">${this.kind ? `<b>${esc(this.kind)}</b>` : ''}<span>${to}</span><time>${RA.hms(this.sim.time).slice(0, 5)}</time></header><div class="l-now"><i>${en ? EN[I.phase] : JA[I.phase]}</i><strong style="--n:${Math.max(4, I.here.name.length)}">${esc(I.here.name)}</strong></div>`;
    }
    _toward(I) { const a = I.ahead.filter((x, k) => k && k % Math.max(3, Math.ceil(I.ahead.length / 3)) === 0).slice(0, 2); return `${esc(this.line.name)}　${(a.length ? a : [{ name: I.dest.name }]).map((x) => esc(x.name)).join('・')}方面`; }
    _name(I) { const x = I.ahead[1]; return `<div class="l-body l-big">${I.phase === 'end' ? '<p>ご乗車ありがとうございました</p>' : x ? `<p>その次は <b>${esc(x.name)}</b>　約${x.min}分</p>` : '<p>次の駅が終点です</p>'}${this._green()}</div>`; }
    _green() { const c = this.sim.route.look ? this.sim.route.look.greenCars : []; return c.length ? `<p class="l-green">グリーン車は ${c.map((i) => i + 1).join('・')}号車です</p>` : ''; }
    _strip(I) {
      const a = I.ahead.slice(0, 7); return `<div class="l-body l-strip" style="--c:${this.line.color};--k:${a.length}">${a.map((x, k) => `<div class="${k ? '' : I.phase === 'stop' || I.phase === 'end' ? 'here' : 'go'}"><u>${k === 0 && I.phase === 'stop' ? '' : x.min + '<small>分</small>'}</u><s></s><span style="--n:${Math.max(4, x.name.length)}">${esc(x.name)}</span></div>`).join('')}</div>`;
    }
    _trans(I, tr) { return `<div class="l-body l-trans"><p>乗り換えのご案内</p>${tr.slice(0, 6).map((l) => `<div>${RA.badge(l)}<span>${esc(l.name)}</span></div>`).join('')}${tr.length > 6 ? `<div>ほか ${tr.length - 6}路線</div>` : ''}</div>`; }
    _door(I) { const s = I.right; return `<div class="l-body l-door"><svg viewBox="0 0 120 64" aria-hidden="true"><rect x="40" y="4" width="40" height="56" rx="5" fill="#dfe5e8" stroke="#5a6770" stroke-width="2"/><path d="M60 14l8 11h-5v12h-6V25h-5z" fill="#5a6770"/><rect x="${s ? 82 : 32}" y="16" width="6" height="32" fill="#e8772e"/><path d="${s ? 'M94 32h16m-6-6l6 6-6 6' : 'M26 32H10m6-6l-6 6 6 6'}" stroke="#e8772e" stroke-width="4" fill="none"/></svg><p><b>${s ? '右側' : '左側'}</b>のドアが開きます<small>進行方向に向かって</small></p></div>`; }
    _foot(I) { return `<footer>${I.late >= 1 ? `この電車は、約${I.late}分遅れて運転しています` : I.phase === 'soon' ? 'お忘れ物のないよう、ご注意ください' : `${esc(this.line.name)}をご利用いただき、ありがとうございます`}</footer>`; }
    _route(I) { // 路線全体の図。長い路線は、折り返しながら何段かに分ける
      const all = this.sim.route.all.filter((x) => !x.node), S = this.sim.service, cur = I.here.i, n = all.length, per = n > 36 ? 13 : n > 22 ? 11 : 9, rows = []; for (let i = 0; i < n; i += per) rows.push(all.slice(i, i + per)); const moving = I.phase === 'next' || I.phase === 'soon', from = moving ? (S.stops[S.index - 1] || { i: cur }).i : cur;
      return `<header style="--c:${this.line.color}"><span>${esc(this.line.name)}</span></header><div class="l-route" style="--c:${this.line.color};--k:${per}">${rows.map((r) => `<div>${r.map((x) => `<span class="${x.i < from || (x.i < cur && !moving) ? 'past' : ''} ${x.pass ? 'pass' : ''} ${x.i === cur ? (moving ? 'to' : 'at') : ''}"><s></s><em>${esc(x.name)}</em></span>`).join('')}</div>`).join('')}</div>`;
    }
    close() { this.el.remove(); }
  };
})(window.RA = window.RA || {});
