// 右側: 選んだ路線・駅の詳細
(function (RA) {
  const row = (k, v, cls = '') => `<tr><td>${k}</td><td class="num ${cls}">${v}</td></tr>`;
  RA.Inspector = class {
    constructor(app) {
      this.app = app; this.el = document.getElementById('inspector');
      this.el.addEventListener('click', (e) => this._click(e));
      this.el.addEventListener('change', (e) => this._change(e));
      // 停車駅の順番をドラッグで変える
      const li = (e) => e.target.closest && e.target.closest('li[data-m]'), clear = () => this.el.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); this.el.addEventListener('dragstart', (e) => { const x = li(e); if (!x) return; this.drag = x.dataset.m; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.dataset.m); });
      this.el.addEventListener('dragover', (e) => { const x = li(e); if (!this.drag || !x) return; e.preventDefault(); clear(); x.classList.add('over'); }); this.el.addEventListener('dragend', () => { this.drag = null; clear(); this.render(true); });
      this.el.addEventListener('drop', (e) => { const x = li(e), from = this.drag; this.drag = null; if (!x || from === null || from === undefined) return; e.preventDefault(); if (from !== x.dataset.m) app.do('moveStop', { id: app.selection.id, from: +from, to: +x.dataset.m, follow: app.tools.follow }); this.render(true); });
    }
    render(force) {
      const box = document.getElementById('track-panel'); if (box) this.trackOpen = box.open; const sp = document.getElementById('speed-panel'); if (sp) this.speedOpen = sp.open; const top = this.el.scrollTop;
      const sel = this.app.selection, g = this.app.game;
      this.el.hidden = !sel;
      if (!sel) return;
      if (!force && this.el.contains(document.activeElement) && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) return;
      if (this.drag) return; const s = sel.type === 'station' ? g.station(sel.id) : null;
      this.el.innerHTML = sel.type === 'line' ? this._line(g, g.line(sel.id)) : sel.type === 'tracks' ? RA.tracksPanel(g, sel) : sel.type === 'hall' ? RA.hallPanel(g, g.halls.find((h) => h.id === sel.id)) : sel.type === 'group' ? RA.groupPanel(g, g.groups.find((q) => q.id === sel.id)) : s.node ? RA.nodePanel(g, s) : this._station(g, s); this.el.scrollTop = top; if (sel.type === 'line') RA.drawLevels(g, g.line(sel.id));
    }
    _line(g, l) {
      const x = g.result && g.result.lines[l.id], m = RA.modes[l.mode], H = RA.balance.headway;
      const planned = l.stops.join() !== l.builtStops.join(), tt = RA.timetable(g, l, l.stops);
      return `<div class="row"><input type="color" data-f="color" value="${l.color}" aria-label="路線の色"><input data-f="symbol" value="${RA.esc(l.symbol || '')}" maxlength="4" placeholder="記号" aria-label="路線記号" style="width:52px"><input data-f="name" value="${RA.esc(l.name)}" maxlength="40" aria-label="路線名" style="flex:1"></div>
        <button class="primary" data-a="drive" style="width:100%;padding:9px">この路線を運転する</button>
        <p class="sub">${m.name}・${g.lineKm(l).toFixed(1)} km・${l.periods ? Math.max(...l.periods.trains) : tt.trains}編成${planned ? '・未着工の区間あり' : ''}</p>
        <table>${x ? row('利用者/日', RA.num(x.riders)) + row('運賃収入/日', RA.money(x.revenue)) + row('最混雑区間(ラッシュ時)', Math.round(x.maxCrowd * 100) + '%', x.maxCrowd > 1 ? 'bad' : '') : ''}
          ${row('輸送力/時・片道', RA.num(60 / RA.peakHeadway(l) * RA.trainCapacity(l)) + '人')}${x && x.green ? row('グリーン車の利用者/日', RA.num(x.green)) : ''}${row('端から端まで', Math.round(tt.oneWay) + '分')}</table>
        ${RA.servicePanel(g, l)}
        <h3>運行</h3><div class="row"><button data-a="timetable">時刻表・ダイヤ</button><button data-a="auto-diagram">ダイヤを自動生成</button></div><div class="row">${l.periods ? '' : `<label>間隔 <input type="number" data-f="headway" min="${H.min}" max="${H.max}" value="${l.headway}"> 分</label>`}
</div>
        <h3>車両</h3>${RA.trainPanel(g, l)}
        ${this._periods(l)}${RA.lineEdit(g, l)}
        <div class="row"><label>未着工区間の構造 <select data-f="level">${Object.entries(RA.levels).map(([k, v]) => `<option value="${k}" ${k === l.level ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label></div>
        ${this._track(g, l)}${RA.speedPanel(g, l, this.speedOpen)}${RA.trackPanel(g, l, this.trackOpen)}
        <h3>停車駅</h3>${RA.isLoop(l.stops) ? '' : '<button data-a="extend-start">この先へ延ばす</button>'}
        <ul class="stops" style="--c:${l.color}">${l.stops.map((id, i) => (RA.isNode(g, id) ? '' : `<li ${(l.pass || []).includes(id) || (RA.isLoop(l.stops) && i === l.stops.length - 1) ? '' : `draggable="true" data-m="${RA.stopsOf(l).indexOf(id)}"`} class="${(l.pass || []).includes(id) ? 'pass' : ''}"><span>${RA.esc(g.station(id).name)}${(l.pass || []).includes(id) ? ' <i class="sub">通過</i>' : ''}${l.only && l.only[id] ? ` <i class="sub">${l.only[id] === 'on' ? '乗車だけ' : '降車だけ'}</i>` : ''}</span><select class="act" data-act="${id}" aria-label="${RA.esc(g.station(id).name)}の操作"><option value="">…</option><option value="begin">ここから始める</option><option value="end">ここで終える</option><option value="on">乗車だけにする</option><option value="off">降車だけにする</option><option value="both">乗り降りできるようにする</option></select>${i && i < l.stops.length - 1 ? `<button data-pass="${id}" title="停車と通過を切り替える">${(l.pass || []).includes(id) ? '停車にする' : '通過'}</button>` : ''}<button data-plat="${i}" title="線路とホームの形、番線">ホーム</button><button data-drop="${i}" title="この駅を路線から外す" aria-label="${RA.esc(g.station(id).name)}を路線から外す">×</button></li>`)).join('')}</ul>
        ${RA.isLoop(l.stops) ? `<div class="row"><label>環状線の終点 <select data-f="loop-end">${RA.loopEnds(g, l).map((id) => `<option value="${id}" ${id === l.stops[0] ? 'selected' : ''}>${RA.esc(g.station(id).name)}</option>`).join('')}</select></label><button data-a="loop-auto">おまかせ</button></div><p class="sub">1周の区切りの駅です。時刻表の列車はここで始まり、ここで終わります。</p>` : '<button data-a="extend-end">この先へ延ばす</button>'}
        <div class="row" style="margin-top:14px"><button class="danger" data-a="remove">路線を廃止</button><button data-a="close">閉じる</button></div>`;
    }
    _periods(l) {
      if (!l.periods) return '<button data-a="periods-on">時間帯別のダイヤにする</button>';
      const cell = (p, i, w) => `<td class="num"><input type="number" data-f="${w ? 'weekend' : 'period'}" data-i="${i}" min="0" max="${RA.balance.headway.max}" value="${Math.round(p.headway[i] * 10) / 10}" aria-label="${RA.PERIODS[i].name}の間隔(分)" style="width:58px"><div class="sub">${p.trains[i]}編成</div></td>`;
      return `<table><tr><th>時間帯</th><th class="num">平日(分)</th>${l.weekend ? '<th class="num">休日(分)</th>' : ''}</tr>${RA.PERIODS.map((p, i) => `<tr><td>${p.name}<div class="sub">${p.from % 24}〜${p.to % 24}時</div></td>${cell(l.periods, i)}${l.weekend ? cell(l.weekend, i, true) : ''}</tr>`).join('')}</table>
        <p class="sub">0 は運転なし</p><div class="row"><button data-a="${l.weekend ? 'weekend-off' : 'weekend-on'}">${l.weekend ? '休日も平日と同じにする' : '休日ダイヤを作る'}</button><button data-a="periods-off">1日同じ間隔に戻す</button></div>`;
    }
    _track(g, l) { // 線路の本数と高さの内訳
      const sum = {}; let lo = Infinity, hi = -Infinity;
      l.stops.slice(1).forEach((s, i) => { const e = g.edges[RA.edgeKey(l.stops[i], s, l.mode)], n = e.tracks || 2; sum[n] = (sum[n] || 0) + g.edgeKm(l.stops[i], s, l.mode); for (const [, v] of e.lv || []) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
      const N = { 1: '単線', 2: '複線', 3: '3線', 4: '複々線' }; if (Object.keys(sum).length === 1 && sum[2] && hi === -Infinity) return '';
      return `<p class="sub">線路: ${Object.entries(sum).map(([n, k]) => (N[n] || n + '線') + ' ' + k.toFixed(1) + 'km').join('、')}${hi > -Infinity ? `　高さ ${lo > 0 ? '+' : ''}${lo} 〜 ${hi > 0 ? '+' : ''}${hi} 段` : ''}</p>`;
    }
    _station(g, s) {
      const lines = g.lines.filter((l) => l.stops.includes(s.id)), n = g.result && g.result.stations[s.id];
      return `<div class="row"><input data-f="name" value="${RA.esc(s.name)}" maxlength="40" aria-label="駅名" style="flex:1"></div>
        <table>${s.built ? row('乗車/日', RA.num(n || 0)) : row('建設費', RA.money(g.stationCost(s)))}</table>
        ${lines.length ? '<button data-a="timetable">この駅の時刻表</button>' : ''}${RA.stationEdit(g, s, this.app)}<h3>路線</h3>${lines.length ? `<table>${lines.map((l) => `<tr class="pick" data-line="${l.id}"><td><i class="swatch" style="background:${l.color}"></i>${RA.esc(l.name)}</td></tr>`).join('')}</table>` : '<p class="sub">まだ路線が通っていません。</p>'}
        <div class="row" style="margin-top:14px"><button class="danger" data-a="remove">駅を撤去</button><button data-a="close">閉じる</button></div>`;
    }
    _click(e) {
      const t = e.target.closest('button,[data-line]'); if (!t) return;
      const app = this.app, sel = app.selection, d = t.dataset;
      if (d.station) return app.select({ type: 'station', id: +d.station }, true); if (d.e && t.tagName === 'BUTTON') { this._edit(t, false); return this.render(true); } if (d.cell) { app.do('toggleStop', { id: +d.id, station: +d.cell, follow: app.tools.follow }); return this.render(true); }
      if (d.t && t.tagName === 'BUTTON') { RA.trackInput(app, app.game.line(sel.id), t); return this.render(true); }
      if (d.pass) return app.do('passStop', { id: sel.id, station: +d.pass }); if (d.plat) return RA.editStation(app, sel.id, +d.plat);
      if (d.line) app.select({ type: 'line', id: +d.line });
      else if (d.drop) app.do('dropStop', { id: sel.id, index: +d.drop });
      else if (d.a === 'timetable' || d.a === 'auto-diagram') RA.openTimetable(app, { [sel.type]: sel.id, tab: d.a === 'timetable' ? 'board' : 'auto' });
      else if (d.a === 'train') RA.trainDialog(app, sel.id);
      else if (d.a === 'add-service') RA.addServiceDialog(app, sel.id);
      else if (d.a === 'close') app.select(null);
      else if (d.a === "drive") app.drive.ask(app.game.line(sel.id));
      else if (d.a === 'remove') app.do(sel.type === 'line' ? 'removeLine' : 'removeStation', { id: sel.id });
      else if (d.a && /^(periods|weekend)-/.test(d.a)) { app.do('linePeriod', { id: sel.id, ...{ 'periods-on': {}, 'periods-off': { off: true }, 'weekend-on': { weekend: true }, 'weekend-off': { weekend: 'off' } }[d.a] }); this.render(true); }
      else if (d.a === 'loop-auto') { app.do('loopEnd', { id: sel.id }); this.render(true); }
      else if (d.a === 'extend-start') app.tools.extend(sel.id, true);
      else if (d.a === 'extend-end') app.tools.extend(sel.id, false);
    }
    _edit(t, change) { const app = this.app, sel = app.selection; if (!sel) return; const f = { line: RA.lineInput, tracks: RA.tracksInput, hall: RA.hallInput, group: RA.groupInput, station: sel.type === 'station' && RA.isNode(app.game, sel.id) ? RA.nodeInput : RA.stationInput }[sel.type]; f(app, t, change); }
    _change(e) {
      if (e.target.dataset.act) { const id = this.app.selection.id, station = +e.target.dataset.act, v = e.target.value; if (v === 'begin' || v === 'end') this.app.do('endLine', { id, station, start: v === 'begin' }); else this.app.do('stopUse', { id, station, use: v }); return this.render(true); }
      if (e.target.dataset.e) { this._edit(e.target, true); return this.render(true); }
      if (e.target.dataset.v) { RA.speedInput(this.app, this.app.game.line(this.app.selection.id), e.target); return this.render(true); }
      if (e.target.dataset.t) { RA.trackInput(this.app, this.app.game.line(this.app.selection.id), e.target, e.target.value); return this.render(true); }
      const f = e.target.dataset.f, v = e.target.value, app = this.app, sel = app.selection;
      if (sel.type === 'station') app.do('renameStation', { id: sel.id, name: v });
      else if (f === 'loop-end') app.do('loopEnd', { id: sel.id, station: +v });
      else if (f === 'level') app.do('lineLevel', { id: sel.id, level: v });
      else if (f === 'period' || f === 'weekend') app.do('linePeriod', { id: sel.id, period: +e.target.dataset.i, headway: v, weekend: f === 'weekend' });
      else if (f === 'name' || f === 'color' || f === 'symbol') app.do('styleLine', { id: sel.id, [f]: v });
      else app.do('lineService', { id: sel.id, [f]: +v });
      this.render(true);
    }
  };
})(window.RA = window.RA || {});
