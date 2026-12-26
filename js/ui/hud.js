// 上部バー、下部の道具、設計図の費用と着工ボタン
(function (RA) {
  const $ = (id) => document.getElementById(id);
  const LABEL = ['停止', '1x', '10x', '60x', '240x'];
  const options = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v.name}</option>`).join('');

  RA.Hud = class {
    constructor(app) {
      this.app = app;
      $('topbar').innerHTML = `<div class="stat"><span class="sub" id="h-day"></span><b id="h-time"></b></div><div id="speed"></div>
        <div class="stat"><span class="sub">資金</span><b id="h-cash"></b></div><div class="stat hide-s"><span class="sub">差引/日</span><b id="h-profit"></b></div>
        <div class="stat"><span class="sub">利用者/日</span><b id="h-riders"></b></div>
        <div class="right"><button data-a="undo">元に戻す</button><button data-a="redo">やり直す</button></div>`;
      $('topbar').addEventListener('click', (e) => {
        const d = e.target.dataset;
        if (d.speed) app.setSpeed(+d.speed);
        if (d.a) app.history(d.a);
      });
      $('tools').addEventListener('click', (e) => {
        const d = e.target.dataset;
        if (d.tool) app.tools.toggle(d.tool); if (d.level) { app.tools.track.level = +d.level; this.render(); } if (d.tracks) { app.tools.track.tracks = +d.tracks; this.render(); } if (d.a === 'keys') RA.keysDialog();
        if (d.a === 'finish') app.tools.finish(); if (d.a === 'back') app.tools.back(); if (d.a === 'stop') app.tools.set('select'); if (d.a === 'netmap') RA.openNetmap(app); if (d.a === 'show') RA.toggleShow(app);
      });
      $('tools').addEventListener('change', (e) => {
        const f = e.target.dataset.f;
        if (f === 'demand') app.view.setDemand(app.demand, e.target.value); else if (f === 'follow') app.tools.follow = e.target.checked; else if (f === 'len') app.tools.stationLen = RA.clamp(+e.target.value || 200, 30, 420); else if (f && f.startsWith('t.')) RA.trackOption(app.tools, f.slice(2), e.target); else if (f) app.tools[f] = e.target.value;
        e.target.blur(); this.render();
      });
      $('blueprint').addEventListener('click', (e) => { const a = e.target.dataset.a; if (a === 'bp') { this.bpOpen = !this.bpOpen; this.render(); } if (a === 'construct') app.construct(); if (a === 'clear-plans' && app.do('clearPlans')) { app.select(null); app.toast('設計図を消しました。「元に戻す」で取り消せます'); } });
    }
    tick() { // 毎フレーム更新する軽い部分
      const g = this.app.game, c = RA.clock(g.time);
      $('h-day').textContent = RA.dateOf(g.time) + ' ' + c.day + '日目'; $('h-time').textContent = c.time;
      $('h-cash').textContent = g.mode === 'normal' ? RA.money(g.cash) : '制限なし';
      $('h-cash').className = g.cash < 0 ? 'bad' : '';
    }
    demand() { const v = this.app.view, o = ['none', 'homes', 'jobs']; v.setDemand(this.app.demand, o[(o.indexOf(v.demandMode) + 1) % 3]); this.render(); }
    render() {
      const { game: g, tools: t, view } = this.app, r = g.result;
      $('h-profit').textContent = RA.money(r ? r.profit : 0); $('h-profit').className = r && r.profit < 0 ? 'bad' : '';
      $('h-riders').textContent = g.calc ? '計算中…' : RA.num(r ? r.riders : 0);
      $('speed').innerHTML = LABEL.map((l, i) => `<button data-speed="${i}" class="${i === this.app.speed ? 'on' : ''}">${l}</button>`).join('');
      document.querySelector('[data-a=undo]').disabled = !g.undoStack.length;
      document.querySelector('[data-a=redo]').disabled = !g.redoStack.length;
      const b = (k, n, key, title) => `<button data-tool="${k}" class="${t.tool === k ? 'on' : ''}" title="${title} (${key})" aria-pressed="${t.tool === k}">${n}<kbd>${key}</kbd></button>`;
      const demand = { none: { name: '需要: 非表示' }, homes: { name: '需要: 住む人' }, jobs: { name: '需要: 働く場所' } };
      const more = RA.toolOptions(t, options); $('tools').innerHTML = (t.hint ? `<div id="hint">${RA.esc(t.hint)}</div>` : '') + (more ? `<div class="tool-more">${more}</div>` : '') + '<div class="tool-row">' + b('track', '線路', 'T', '線路を引く') + b('station', '駅', 'P', '駅を置く') + b('range', '選択', 'V', '線路と駅を選んで、まとめて変える') + b('erase', '消す', 'X', '線路と駅を消す')
        + `<span class="gap"></span><button data-a="show" class="${RA.showOpen ? 'on' : ''}">表示</button><button data-a="netmap">路線図</button><select data-f="demand" aria-label="需要の表示">${options(demand, view.demandMode)}</select><button data-a="keys" title="操作の一覧 (F1)" aria-label="操作の一覧">?</button></div>`; RA.renderShow(this.app); RA.renderBuilder(this.app);
      const est = RA.estimate(g), changed = est.total > 0 || est.waiting > 0 || est.lines > 0 || g.edges && Object.values(g.edges).some((e) => !e.built) || g.stations.some((s) => !s.built);
      $('blueprint').hidden = !changed;
      const lack = g.mode === 'normal' && est.total > g.cash;
      if (changed) $('blueprint').innerHTML = `<div class="bp-bar"><button data-a="bp" aria-expanded="${!!this.bpOpen}" title="内訳">設計図 ${this.bpOpen ? '▾' : '▸'}</button><b class="${lack ? 'bad' : ''}">${RA.money(est.total)}</b><button data-a="clear-plans" title="まだ着工していないものを、すべてやめる">消す</button><button class="primary" data-a="construct" ${lack ? 'disabled' : ''}>${lack ? '資金不足' : '着工'}</button></div>${this.bpOpen ? `<table>
        <tr><td>線路 ${est.count.km.toFixed(1)} km</td><td class="num">${RA.money(est.items.track)}</td></tr><tr><td>駅 ${est.count.stations}</td><td class="num">${RA.money(est.items.stations)}</td></tr>
        <tr><td>車両 ${est.count.cars}両</td><td class="num">${RA.money(est.items.trains)}</td></tr>${est.count.extra ? `<tr><td>通路・駅舎 ${est.count.extra}</td><td class="num">${RA.money(est.items.extra)}</td></tr>` : ''}</table>` : ''}
        ${est.waiting ? `<p class="sub bad">${est.waiting}路線は、着工から外した区間があるため開業しません</p>` : ''}`;
    }
  };
})(window.RA = window.RA || {});
