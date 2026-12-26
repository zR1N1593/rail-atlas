// 左側のタブとパネル(路線・駅・収支・目標・保存)
(function (RA) {
  const TABS = { lines: '路線', stations: '駅', money: '収支', goals: '目標', saves: '保存' };
  const row = (k, v, cls = '') => `<tr><td>${k}</td><td class="num ${cls}">${v}</td></tr>`;
  const none = (t) => `<p class="sub">${t}</p>`;

  const views = {
    lines(g, r) {
      if (!g.lines.length) return '<div class="row"><button data-a="new-line" class="primary">＋ 新しい路線</button></div>' + none('まだ路線がありません。「新しい路線」で駅をつなぐと、すぐに運転できます。');
      const one = (l) => {
        const x = r && r.lines[l.id], n = l.stops.length - (RA.isLoop(l.stops) ? 1 : 0);
        return `<tr class="pick" data-line="${l.id}" draggable="true"><td>${RA.badge(l)}${RA.esc(l.name)}<div class="sub">${RA.modes[l.mode].name}・${l.pass && l.pass.length ? RA.stopCount(l) + '駅に停車(全' + n + '駅)' : n + '駅'}</div></td>
          <td class="num">${x ? RA.num(x.riders) : l.builtStops.length > 1 && !r ? '計算中' : '設計中'}</td><td class="num ${x && x.maxCrowd > 1 ? 'bad' : ''}">${x ? Math.round(x.maxCrowd * 100) + '%' : ''}</td></tr>`;
      }, seen = new Set(), rows = [];
      const by = RA.lineSort(g, r); if (by) return RA.lineBar(g) + `<table><tr><th>路線</th><th class="num">利用者/日</th><th class="num">混雑</th></tr>${by.map(one).join('')}</table>`;
      for (const l of g.lines) { // 系統に入っている路線は、見出しの下にまとめる
        const q = l.group && g.groups.find((x) => x.id === l.group); if (!q) { rows.push(one(l)); continue; }
        if (seen.has(q.id)) continue; seen.add(q.id); const m = g.lines.filter((x) => x.group === q.id), sum = m.reduce((a, x) => a + ((r && r.lines[x.id] && r.lines[x.id].riders) || 0), 0);
        rows.push(`<tr class="group pick" data-group="${q.id}"><td>${q.symbol ? RA.badge({ color: m[0].color, symbol: q.symbol, name: q.name, shape: q.shape }) : ''}${RA.esc(q.name)}<span class="sub">　${m.some((x) => x.kind) ? '種別 ' + m.length : '系統・' + m.length + '路線'}</span></td><td class="num">${RA.num(sum)}</td><td></td></tr>` + m.map(one).join(''));
      }
      return RA.lineBar(g) + `<table><tr><th>路線</th><th class="num">利用者/日</th><th class="num">混雑</th></tr>${rows.join('')}</table><p class="sub">ドラッグで並べ替え。路線の上に重ねて落とすと、1つの系統にまとまります。見出しを押すと、系統をまとめて編集できます。</p>`;
    },
    stations(g, r) {
      if (!g.stations.length) return none('まだ駅がありません。');
      const n = (s) => (r && r.stations[s.id]) || 0;
      const odd = RA.interchanges(g).filter((x) => x.names.length > 1).length;
      return `<div class="row"><input id="find" type="search" placeholder="駅・地名を探す" aria-label="駅・地名を探す" style="flex:1"></div><div id="found"></div>${odd ? `<div class="row"><button data-a="interchange">乗換駅の名前をそろえる(${odd}か所)</button></div>` : ''}<table><tr><th>駅</th><th class="num">乗車/日</th></tr>${RA.realStations(g).sort((a, b) => n(b) - n(a)).map((s) =>
        `<tr class="pick" data-station="${s.id}"><td>${RA.esc(s.name)}</td><td class="num">${s.built ? RA.num(n(s)) : '設計中'}</td></tr>`).join('')}</table>`;
    },
    money(g, r) {
      const last = g.history[g.history.length - 1], u = r ? r.upkeepParts : { track: 0, stations: 0, trains: 0 };
      return `<h3>1日の見込み</h3><table>${row('運賃収入', RA.money(r ? r.revenue : 0))}${row('線路の維持', RA.money(-u.track))}${row('駅の維持', RA.money(-u.stations))}${row('列車の運行', RA.money(-u.trains))}
          ${row('<b>差引</b>', '<b>' + RA.money(r ? r.profit : 0) + '</b>', r && r.profit < 0 ? 'bad' : '')}</table>
        <h3>実績</h3><table><tr><th></th><th class="num">今日</th><th class="num">昨日</th></tr>${[['収入', 'revenue'], ['維持費', 'upkeep'], ['建設・車両', 'construction'], ['利息', 'interest']].map(([n, k]) =>
          `<tr><td>${n}</td><td class="num">${RA.money(g.today[k])}</td><td class="num">${last ? RA.money(last[k]) : '–'}</td></tr>`).join('')}</table>
        ${g.history.length > 1 ? `<h3>これまでの収支(${g.history.length}日)</h3><canvas id="money-chart" style="width:100%;height:90px"></canvas>` : ''}
        <h3>運賃(全線共通)</h3><div class="row"><label>初乗り <input type="number" id="fare-base" min="0" max="2000" step="10" value="${g.fare.base}"> 円</label></div>
        <div class="row"><label>1kmごと <input type="number" id="fare-km" min="0" max="200" step="0.1" value="${g.fare.perKm}"> 円</label></div>
        ${(g.fare.steps || []).map((s, i) => `<div class="row"><label><input type="number" class="fare-step-km" min="1" max="1000" value="${s.km}"> km から先は <input type="number" class="fare-step-yen" min="0" max="200" step="0.1" value="${s.perKm}"> 円/km</label><button data-step="${i}">削除</button></div>`).join('')}
        <div class="row"><button data-step="add">距離の区切りを足す</button><span class="sub">10km ${Math.round(g.farePer(10))}円・30km ${Math.round(g.farePer(30))}円</span></div>
        <h3>融資</h3><p>借入残高 ${RA.money(g.loan)} <span class="sub">/ 上限 ${RA.money(RA.balance.loanMax)}</span></p>
        <div class="row"><button data-loan="${RA.balance.loanStep}">${RA.money(RA.balance.loanStep)}借りる</button><button data-loan="-${RA.balance.loanStep}">返す</button></div>`;
    },
    goals(g, r) {
      const goal = RA.goals[g.goal], now = r ? r.riders : 0;
      return (goal ? `<h3>次の目標</h3><p>1日の利用者 ${RA.num(goal)} 人</p><div class="meter"><i style="width:${RA.clamp(now / goal * 100, 0, 100)}%"></i></div><p class="sub">現在 ${RA.num(now)} 人(日付が変わるときに判定)</p>` : '<p>すべての目標を達成しました。</p>')
        + (g.extra && g.extra.achievements.length ? `<h3>${RA.esc(g.extra.source)} で達成した実績</h3><table>${g.extra.achievements.map((a) => `<tr><td>${RA.esc(a.label)}</td><td class="num">${a.day}日目</td></tr>`).join('')}</table>` : '')
        + `<h3>実績</h3><table>${RA.achievements.map((a) => `<tr><td>${a.name}<div class="sub">${a.rule}</div></td><td class="num">${g.achieved[a.id] ? g.achieved[a.id] + '日目' : '未達成'}</td></tr>`).join('')}</table>`;
    },
    saves(g) {
      return `<p>${RA.esc(g.city.name)}・${g.mode === 'normal' ? '経営あり' : '自由に作る'}</p><p class="sub">ゲーム内の1日ごとに自動保存します。保存先はこのブラウザです。</p>
        <div class="row"><button class="primary" data-a="save">保存</button><button data-a="export">ファイルに書き出す</button></div>
        <h3>Trainsworld の路線</h3><p class="sub">Trainsworld の「セーブデータ」からダウンロードした .save を選ぶと、路線をこのゲームに加えます。逆に、このゲームの路線を Trainsworld で開ける .save にもできます。</p><div class="row"><button data-a="import">読み込む</button><button data-a="export-tw">Trainsworld 用に書き出す</button></div>
        <div class="row"><button data-a="clear">路線の一斉削除・やり直し</button></div>
        <div class="row"><button data-a="menu">保存して開始画面へ</button></div>
        <h3>保存済み</h3><table>${RA.saves.list().map((s) => `<tr><td>${RA.esc(s.city)} ${s.day}日目<div class="sub">${new Date(s.savedAt).toLocaleString('ja-JP')}</div></td>
          <td class="num">${s.id === g.id ? '<span class="sub">このゲーム</span>' : `<button class="danger" data-delete="${RA.esc(s.id)}">削除</button>`}</td></tr>`).join('')}</table>`;
    },
  };

  function chart(c, h) { // 日ごとの差引(収入−維持費−建設)
    const d = window.devicePixelRatio || 1, w = c.clientWidth, H = c.clientHeight, x = c.getContext('2d'); c.width = w * d; c.height = H * d; x.scale(d, d);
    const v = h.map((q) => q.revenue - q.upkeep - q.construction), s = [...v].sort((a, b) => a - b), top = Math.max(1, s[Math.floor(s.length * 0.98)]), low = Math.min(0, s[Math.floor(s.length * 0.05)]), Y = (q) => 6 + (top - RA.clamp(q, low, top)) / (top - low || 1) * (H - 12), bw = w / v.length;
    v.forEach((q, i) => { x.fillStyle = q < 0 ? '#b3261e' : '#5f7a55'; const a = Y(0), b = Y(q); x.fillRect(i * bw, Math.min(a, b), Math.max(1, bw - 0.6), Math.max(1, Math.abs(a - b))); }); x.fillStyle = '#5b6b78'; x.fillRect(0, Y(0), w, 1);
  }
  // 路線記号
  RA.badge = (l) => `<i class="badge ${l.shape && RA.badgeShapes[l.shape] ? 'bs-' + l.shape : ''}" style="--c:${l.color};background:${l.color};color:${dark(l.color) ? '#fff' : '#17232e'}">${RA.esc(l.symbol || l.name.slice(0, 1))}</i>`;
  const dark = (c) => { const n = parseInt(c.slice(1), 16); return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 150; };

  RA.Panels = class {
    constructor(app) {
      this.app = app; this.tab = 'lines';
      this.el = document.getElementById('panel'); this.tabs = document.getElementById('tabs');
      this.tabs.addEventListener('click', (e) => { const t = e.target.dataset.tab; if (t) { this.tab = t; this.render(true); } });
      this.el.addEventListener('click', (e) => this._click(e)); RA.dragLines(this); this.el.addEventListener('input', (e) => { if (e.target.id === 'find') RA.findPlace(app, e.target.value); });
      this.el.addEventListener('change', (e) => { if (e.target.dataset.sort) { RA.lineOrder = e.target.value; e.target.blur(); return this.render(true); }
        const base = document.getElementById('fare-base');
        if (base) app.do('fare', { base: base.value, perKm: document.getElementById('fare-km').value, steps: this._steps() });
      });
    }
    render(force) {
      if (this.drag) return; const find = document.getElementById('find'); if (find && find.value && !force) return; if (!force && this.el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // 入力中は書き換えない
      this.tabs.innerHTML = Object.entries(TABS).map(([k, n]) => `<button data-tab="${k}" class="${k === this.tab ? 'on' : ''}">${n}</button>`).join('');
      this.el.innerHTML = `<h2>${TABS[this.tab]}</h2>` + views[this.tab](this.app.game, this.app.game.result);
      const c = document.getElementById('money-chart'); if (c) chart(c, this.app.game.history);
    }
    _steps() { const km = [...this.el.querySelectorAll('.fare-step-km')], y = [...this.el.querySelectorAll('.fare-step-yen')]; return km.map((k, i) => ({ km: k.value, perKm: y[i].value })); }
    _click(e) {
      const t = e.target.closest('[data-line],[data-group],[data-place],[data-station],[data-loan],[data-step],[data-a],[data-delete]');
      if (!t) return;
      const d = t.dataset, app = this.app;
      if (d.line) app.select({ type: 'line', id: +d.line }, true); else if (d.group) app.select({ type: 'group', id: +d.group }); else if (d.place) { const [lon, lat] = d.place.split(','); app.view.map.easeTo({ center: [+lon, +lat], zoom: Math.max(13, app.view.map.getZoom()) }); }
      else if (d.station) app.select({ type: 'station', id: +d.station }, true);
      else if (d.step) { const s = this._steps(), f = app.game.fare; if (d.step === 'add') s.push({ km: s.length ? +s[s.length - 1].km + 20 : 20, perKm: f.perKm }); else s.splice(+d.step, 1); app.do('fare', { base: f.base, perKm: f.perKm, steps: s }); this.render(true); }
      else if (d.loan) app.do('loan', { amount: +d.loan });
      else if (d.delete) { if (confirm('このセーブを削除しますか?')) { RA.saves.remove(d.delete); this.render(true); } }
      else if (d.a === 'save') { app.save(true); this.render(true); }
      else if (d.a === 'export') RA.saves.exportFile(app.game); else if (d.a === 'export-tw') RA.exportTrainsworld(app);
      else if (d.a === 'new-line') RA.newLine(app); else if (d.a === 'timetable') RA.openTimetable(app);
      else if (d.a === 'interchange') RA.interchangeDialog(app);
      else if (d.a === 'clear') RA.clearDialog(app);
      else if (d.a === 'import') { const f = document.createElement('input'); f.type = 'file'; f.accept = '.save'; f.onchange = () => RA.openFile(app, f.files[0], app.game); f.click(); }
      else if (d.a === 'menu') app.exit();
    }
  };
})(window.RA = window.RA || {});
