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
        if (d.tool) app.tools.set(d.tool);
        if (d.a === 'finish') app.tools.finish();
      });
      $('tools').addEventListener('change', (e) => {
        const f = e.target.dataset.f;
        if (f === 'demand') app.view.setDemand(app.demand, e.target.value); else app.tools[f] = e.target.value;
        e.target.blur();
      });
      $('blueprint').addEventListener('click', (e) => { if (e.target.dataset.a === 'construct') app.construct(); });
    }
    tick() { // 毎フレーム更新する軽い部分
      const g = this.app.game, c = RA.clock(g.time);
      $('h-day').textContent = RA.dateOf(g.time) + ' ' + c.day + '日目'; $('h-time').textContent = c.time;
      $('h-cash').textContent = g.mode === 'normal' ? RA.money(g.cash) : '制限なし';
      $('h-cash').className = g.cash < 0 ? 'bad' : '';
    }
    render() {
      const { game: g, tools: t, view } = this.app, r = g.result;
      $('h-profit').textContent = RA.money(r ? r.profit : 0); $('h-profit').className = r && r.profit < 0 ? 'bad' : '';
      $('h-riders').textContent = RA.num(r ? r.riders : 0);
      $('speed').innerHTML = LABEL.map((l, i) => `<button data-speed="${i}" class="${i === this.app.speed ? 'on' : ''}">${l}</button>`).join('');
      document.querySelector('[data-a=undo]').disabled = !g.undoStack.length;
      document.querySelector('[data-a=redo]').disabled = !g.redoStack.length;
      const b = (k, n) => `<button data-tool="${k}" class="${t.tool === k ? 'on' : ''}">${n}</button>`;
      const demand = { none: { name: '需要: 非表示' }, homes: { name: '需要: 住む人' }, jobs: { name: '需要: 働く場所' } };
      $('tools').innerHTML = (t.hint ? `<div id="hint">${t.hint}</div>` : '') + b('select', '選択') + b('station', '駅を置く') + b('line', '路線を引く')
        + (t.tool === 'line' && !t.extending ? `<select data-f="mode" aria-label="種類">${options(RA.modes, t.mode)}</select><select data-f="level" aria-label="構造">${options(RA.levels, t.level)}</select>` : '')
        + (t.tool === 'line' && (t.path.length > 1 || t.extending) ? '<button data-a="finish" class="primary">完成</button>' : '')
        + `<select data-f="demand" aria-label="需要の表示">${options(demand, view.demandMode)}</select>`;
      const est = RA.estimate(g), changed = est.total > 0 || g.lines.some((l) => l.stops.join() !== l.builtStops.join());
      $('blueprint').hidden = !changed;
      const lack = g.mode === 'normal' && est.total > g.cash;
      if (changed) $('blueprint').innerHTML = `<h2>設計図</h2><table>
        <tr><td>線路 ${est.count.km.toFixed(1)} km</td><td class="num">${RA.money(est.items.track)}</td></tr><tr><td>駅 ${est.count.stations}</td><td class="num">${RA.money(est.items.stations)}</td></tr>
        <tr><td>車両 ${est.count.cars}両</td><td class="num">${RA.money(est.items.trains)}</td></tr></table>
        <div class="row" style="justify-content:space-between"><b class="${lack ? 'bad' : ''}">${RA.money(est.total)}</b><button class="primary" data-a="construct" ${lack ? 'disabled' : ''}>${lack ? '資金不足' : '着工'}</button></div>`;
    }
  };
})(window.RA = window.RA || {});
