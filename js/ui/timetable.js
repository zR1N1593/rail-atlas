// 時刻表とダイヤの画面: 駅の時刻表 / 列車の時刻表 / ダイヤグラム / 自動生成
(function (RA) {
  const TABS = [['board', '駅の時刻表'], ['trains', '列車の時刻表'], ['graph', 'ダイヤグラム'], ['auto', '自動生成']], T = RA.clockText;
  RA.openTimetable = function (app, { line, station, tab = 'board' } = {}) {
    const g = app.game, esc = RA.esc, sname = (id) => esc((g.station(id) || { name: '' }).name); if (!g.lines.length) return app.toast('路線がありません');
    const first = g.line(line) || g.lines.find((l) => l.stops.includes(station)) || g.lines[0], S = { tab, line: first.id, station: station || first.stops[0], weekend: RA.isWeekend(g.time), dir: 1, hour: RA.clamp(Math.floor(g.time % 1440 / 60), 6, 23), span: 2, train: null, target: 120, keep: false, note: null };
    const d = document.createElement('dialog'); d.className = 'tt'; document.body.append(d);
    const groups = () => { const seen = new Set(), out = []; for (const l of g.lines) { const all = RA.services(g, l); if (seen.has(all[0].id)) continue; seen.add(all[0].id); const q = l.group && g.groups.find((x) => x.id === l.group); out.push({ id: all[0].id, name: q ? q.name : l.name, lines: all }); } return out; };
    const cur = () => groups().find((q) => q.lines.some((l) => l.id === S.line)) || groups()[0], dia = () => RA.diagram(g, S.weekend);
    const base = () => [...cur().lines].sort((a, b) => b.stops.length - a.stops.length)[0]; // 縦に並べる駅は、駅が一番多い種別に合わせる
    const mark = (l) => (l.kind ? l.kind[0] : l.symbol || l.name[0]), end = (q) => sname(q.stops[q.stops.length - 1]);
    const toward = (dir) => { const b = base(), s = dir > 0 ? b.stops : [...b.stops].reverse(); return RA.isLoop(b.stops) ? (dir > 0 ? '右の並び順まわり(次は ' : '逆まわり(次は ') + sname(s[(s.indexOf(+S.station) + 1) % s.length]) + ')' : sname(s[s.length - 1]) + '方面'; };

    const views = {
      board() {
        const L = cur().lines, stops = [...new Set(base().stops.concat(...L.map((l) => l.stops)))].filter((x) => !RA.isNode(g, x)); if (!stops.includes(+S.station)) S.station = stops[0];
        const all = RA.stationBoard(g, +S.station, L.map((l) => l.id), S.weekend), col = [1, -1].map((dir) => all.filter((x) => x.train.dir === dir)), hours = []; for (let h = 4; h < 31; h++) if (all.some((x) => Math.floor(x.min / 60) === h)) hours.push(h);
        const dest = new Map(); all.forEach((x) => { const k = x.to; dest.set(k, (dest.get(k) || 0) + 1); }); const usual = [1, -1].map((dir, i) => { const c = {}; col[i].forEach((x) => { c[x.to] = (c[x.to] || 0) + 1; }); return +Object.keys(c).sort((a, b) => c[b] - c[a])[0]; });
        const cell = (x, i) => { const l = g.line(x.train.line); return `<button class="tt-m" data-train="${dia().trains.indexOf(x.train)}" style="--c:${l.color}" title="${esc(l.name)} ${sname(x.to)}行">${L.length > 1 ? `<i>${esc(mark(l))}</i>` : ''}${String(Math.floor(x.min + 1e-6) % 60).padStart(2, '0')}${x.to !== usual[i] ? `<small>${sname(x.to).slice(0, 2)}</small>` : ''}</button>`; };
        return `<div class="row"><label>駅 <select data-s="station">${stops.map((s) => `<option value="${s}" ${s === +S.station ? 'selected' : ''}>${sname(s)}</option>`).join('')}</select></label><span class="sub">1日 ${all.length}本${all.length ? `・初発 ${T(all[0].min)}・終発 ${T(all[all.length - 1].min)}` : ''}</span></div>
          ${all.length ? `<div class="tt-scroll"><table class="tt-board"><thead><tr><th>時</th>${col.map((c, i) => (c.length ? `<th>${toward(i ? -1 : 1)}</th>` : '')).join('')}</tr></thead><tbody>${hours.map((h) => `<tr class="${Math.floor(g.time % 1440 / 60) === h % 24 ? 'now' : ''}"><th>${h % 24}</th>${col.map((c, i) => (c.length ? `<td>${c.filter((x) => Math.floor(x.min / 60) === h).map((x) => cell(x, i)).join('')}</td>` : '')).join('')}</tr>`).join('')}</tbody></table></div>` : '<p>この駅に停まる列車はありません。</p>'}
          ${legend(L)}`;
      },
      trains() {
        const b = base(), rows = (S.dir > 0 ? [...b.stops] : [...b.stops].reverse()).filter((x) => !RA.isNode(g, x)), list = dia().trains.filter((q) => cur().lines.some((l) => l.id === q.line) && q.dir === S.dir && q.arr[q.arr.length - 1] >= S.hour * 60 && q.dep[0] < (S.hour + 1) * 60).slice(0, 60), loop = RA.isLoop(b.stops);
        return `<div class="row"><label>方向 <select data-s="dir"><option value="1" ${S.dir > 0 ? 'selected' : ''}>${toward(1)}</option><option value="-1" ${S.dir < 0 ? 'selected' : ''}>${toward(-1)}</option></select></label>${hourPick()}<span class="sub">レ = 通過、‖ = 別の線路か区間の外　列車を押すと詳しく見られます</span></div>
          ${list.length ? `<div class="tt-scroll"><table class="tt-grid"><thead><tr><th>列車</th>${list.map((q) => { const l = g.line(q.line); return `<th><button data-train="${dia().trains.indexOf(q)}" style="--c:${l.color}">${esc(mark(l))}${q.no}</button></th>`; }).join('')}</tr></thead><tbody>${rows.map((s, r) => `<tr><th>${sname(s)}</th>${list.map((q) => { const k = loop && r === rows.length - 1 ? q.stops.length - 1 : q.stops.indexOf(s); return `<td>${k < 0 ? '‖' : q.pass[k] ? 'レ' : k === q.stops.length - 1 ? T(q.arr[k]) + '着' : (q.wait[k] >= 2 ? `<b title="${q.wait[k]}分待ち合わせ">${T(q.dep[k])}</b>` : T(q.dep[k]))}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : '<p>この時間に走る列車はありません。</p>'}`;
      },
      graph() { return `<div class="row">${hourPick()}<label>表示する長さ <select data-s="span">${[1, 2, 4, 8].map((h) => `<option value="${h}" ${h === S.span ? 'selected' : ''}>${h}時間</option>`).join('')}</select></label><span class="sub">横が時刻、縦が駅。線を押すとその列車の時刻が出ます</span></div><canvas id="tt-graph" role="img" aria-label="ダイヤグラム"></canvas>${legend(cur().lines)}`; },
      auto() {
        const D = dia(), L = cur().lines, mine = D.trains.filter((q) => L.some((l) => l.id === q.line)), slow = L.map((l) => [l, D.slow[l.id]]).filter(([, q]) => q && q.min / q.n > 1);
        const most = (l) => Math.max(...g.edgeKeys(l.stops, l.mode).map((k) => (g.edges[k] || {}).tracks || 2));
        const where = (q) => Object.entries(q.at).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => sname(+s)).join('、'), wait = mine.filter((q) => q.wait.some((w, k) => w && q.hold[k])).length;
        return `<p>混雑に合わせて時間帯ごとの間隔を決め、同じ線路を走る列車が重ならないように時刻を組みます。待避線のある駅では、各駅停車が速い列車を先に行かせます。</p>
          <div class="row"><label>目標の混雑率 <input type="number" id="tt-target" min="30" max="300" step="10" value="${S.target}"> %</label><label><input type="checkbox" id="tt-keep" ${S.keep ? 'checked' : ''}> 間隔は変えず、時刻だけ整える</label></div>
          <div class="row"><button class="primary" data-auto="group">「${esc(cur().name)}」だけ作る</button><button data-auto="all">全路線を作る</button></div>
          ${S.note ? `<p role="status"><b>${esc(S.note.text)}</b></p>${S.note.list.map((x) => `<p class="sub">${esc(x)}</p>`).join('')}` : ''}
          <h3>今のダイヤ(${S.weekend ? '休日' : '平日'})</h3><table class="tt-sum"><tr><th>路線・種別</th>${RA.PERIODS.map((p) => `<th class="num">${p.name}</th>`).join('')}<th class="num">1日の本数</th><th class="num">端から端まで</th><th class="num">混雑</th></tr>${L.map((l) => { const t = mine.filter((q) => q.line === l.id), p = (S.weekend && l.weekend) || l.periods, m = t.length ? t.reduce((a, q) => a + q.arr[q.arr.length - 1] - q.dep[0], 0) / t.length : 0, x = g.result && g.result.lines[l.id]; return `<tr><td>${RA.badge(l)}${esc(l.name)}</td>${RA.PERIODS.map((_, i) => { const h = p ? p.headway[i] : i < 4 ? l.headway : 0; return `<td class="num">${h ? Math.round(h * 10) / 10 + '分' : '–'}</td>`; }).join('')}<td class="num">${t.length}</td><td class="num">${Math.round(m)}分</td><td class="num ${x && x.maxCrowd > 1.5 ? 'bad' : ''}">${x ? Math.round(x.maxCrowd * 100) + '%' : ''}</td></tr>`; }).join('')}</table>
          <p class="sub">待避して先に行かせる列車 1日${wait}本${D.dropped ? `・線路が空いていないため走れない列車 ${D.dropped}本(全路線)` : ''}</p>
          ${slow.map(([l, q]) => `<p>${esc(l.name)}は、前の列車につかえて平均${Math.round(q.min / q.n)}分遅くなっています。${where(q)}のあたりの駅を、路線の詳細の「ホーム」で${most(l) > 2 ? '線路 ' + (most(l) + 2) + '本以上' : '「島式2面4線」'}にすると、追い越せるようになります。${RA.hasQuad(g, l) ? '複々線の区間で、違うほうの線路を走らせる方法もあります。' : ''}</p>`).join('')}`;
      },
    };
    const hourPick = () => `<label>時刻 <select data-s="hour">${Array.from({ length: 25 }, (_, i) => i + 5).map((h) => `<option value="${h}" ${h === S.hour ? 'selected' : ''}>${h % 24}時から</option>`).join('')}</select></label>`;
    const legend = (L) => (L.length > 1 ? `<p class="tt-legend">${L.map((l) => `<span style="--c:${l.color}"><i>${esc(mark(l))}</i>${esc(l.name)}</span>`).join('')}</p>` : '');
    const detail = () => {
      const q = S.train; if (!q) return ''; const l = g.line(q.line), live = l && l.stops.join() === (q.dir > 0 ? q.stops : [...q.stops].reverse()).join();
      return `<aside><button data-close aria-label="列車の時刻を閉じる" class="tt-x">×</button><h3 style="margin-top:0"><i class="swatch" style="background:${l.color}"></i>${esc(l.name)}</h3><p class="sub">${q.no}列車・${end(q)}行・${Math.round(q.arr[q.arr.length - 1] - q.dep[0])}分</p>${live ? '<button class="primary" data-drive>この列車を運転する</button>' : ''}
        <table>${q.stops.map((s, k) => (q.pass[k] ? '' : `<tr><td>${sname(s)}${q.wait[k] && q.hold[k] ? `<div class="sub">通過列車を待つ ${q.wait[k]}分</div>` : ''}</td><td class="num">${k === q.stops.length - 1 ? T(q.arr[k]) + ' 着' : T(q.dep[k])}</td></tr>`)).join('')}</table></aside>`;
    };
    let hits = [];
    const graph = () => {
      const c = d.querySelector('#tt-graph'); if (!c) return; const b = base(), dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight, x = c.getContext('2d'); c.width = w * dpr; c.height = h * dpr; x.scale(dpr, dpr); hits = [];
      const L = 104, top = 22, from = S.hour * 60, to = from + S.span * 60, X = (m) => L + (m - from) / (to - from) * (w - L - 8), km = [0]; for (let i = 1; i < b.stops.length; i++) km.push(km[i - 1] + g.edgeKm(b.stops[i - 1], b.stops[i], b.mode));
      const Y = (i) => top + km[i] / km[km.length - 1] * (h - top - 10), row = new Map(b.stops.map((s, i) => [s, i])); if (RA.isLoop(b.stops)) row.set(b.stops[0], 0);
      x.font = '12px sans-serif'; x.textBaseline = 'middle'; x.fillStyle = '#17232e'; let last = -99;
      b.stops.forEach((s, i) => { if (RA.isNode(g, s)) return; x.strokeStyle = '#d9dee2'; x.lineWidth = 1; x.beginPath(); x.moveTo(L, Y(i)); x.lineTo(w - 8, Y(i)); x.stroke(); if (Y(i) - last > 13) { x.textAlign = 'right'; x.fillText(g.station(s).name.slice(0, 8), L - 6, Y(i)); last = Y(i); } });
      const step = S.span > 4 ? 60 : S.span > 1 ? 10 : 5; for (let m = from; m <= to; m += step) { const full = m % 60 === 0; x.strokeStyle = full ? '#8b959d' : '#e6eaed'; x.beginPath(); x.moveTo(X(m), top); x.lineTo(X(m), h - 10); x.stroke(); if (full || (S.span <= 2 && m % 30 === 0)) { x.textAlign = m === to ? 'right' : 'center'; x.fillText(T(m), X(m), 10); } }
      x.save(); x.beginPath(); x.rect(L, top - 2, w - L - 6, h - top - 6); x.clip(); x.lineJoin = 'round';
      const n = b.stops.length - 1; for (const q of dia().trains) {
        const l = cur().lines.find((y) => y.id === q.line); if (!l || q.dep[0] > to || q.arr[q.arr.length - 1] < from) continue; const p = [], loop = RA.isLoop(b.stops);
        q.stops.forEach((s, k) => { let i = row.get(s); if (i === undefined) return; if (loop && s === b.stops[0]) i = (k === 0) === (q.dir > 0) ? 0 : n; p.push([X(q.arr[k]), Y(i)]); if (k < q.stops.length - 1 && q.dep[k] - q.arr[k] > 0.01) p.push([X(q.dep[k]), Y(i)]); });
        x.strokeStyle = l.color; x.lineWidth = q === S.train ? 4 : 1.6; x.beginPath(); p.forEach(([a, e], i) => (i ? x.lineTo(a, e) : x.moveTo(a, e))); x.stroke(); hits.push([q, p]);
      }
      const now = g.time % 1440, m = now < from ? now + 1440 : now; if (m >= from && m <= to) { x.strokeStyle = '#d0342c'; x.lineWidth = 1.5; x.setLineDash([4, 3]); x.beginPath(); x.moveTo(X(m), top); x.lineTo(X(m), h); x.stroke(); } x.restore();
    };
    const draw = () => {
      const old = d.querySelector('.tt-scroll'), top = old ? old.scrollTop : 0;
      d.innerHTML = `<header><h2>時刻表とダイヤ</h2><label>路線 <select data-s="line">${groups().map((q) => `<option value="${q.id}" ${q.id === cur().id ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></label><div class="row">${[[false, '平日'], [true, '休日']].map(([v, t]) => `<button data-day="${v ? 1 : 0}" class="${S.weekend === v ? 'on' : ''}">${t}</button>`).join('')}</div><button data-shut>閉じる</button></header>
        <nav>${TABS.map(([k, t]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${t}</button>`).join('')}</nav><div class="tt-body"><main>${views[S.tab]()}</main>${detail()}</div>`;
      const now = d.querySelector('.tt-scroll'); if (now) now.scrollTop = top; graph();
    };
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'), q = b ? b.dataset : {};
      if (e.target.id === 'tt-graph') { const r = e.target.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; let best = null, bd = 9; for (const [t, p] of hits) for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i], dx = bx - ax, dy = by - ay, k = RA.clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1), v = Math.hypot(ax + dx * k - px, ay + dy * k - py); if (v < bd) { bd = v; best = t; } } S.train = best; return draw(); }
      if (!b) return; if ('shut' in q) return d.close(); if ('close' in q) { S.train = null; return draw(); }
      if (q.tab) { S.tab = q.tab; return draw(); } if (q.day) { S.weekend = q.day === '1'; S.train = null; return draw(); } if (q.train) { S.train = dia().trains[+q.train]; return draw(); }
      if ('drive' in q) { const t = S.train, h = t.dep[0] % 1440 / 60; d.close(); return app.drive.start(g.line(t.line), { reverse: t.dir < 0, time: h >= 6 && h < 16.5 ? 'day' : h >= 16.5 && h < 18.5 ? 'dusk' : 'night', weather: 'clear', leader: false, auto: false, train: t }); }
      if (q.auto) {
        S.target = RA.clamp(+d.querySelector('#tt-target').value || 120, 30, 300); S.keep = d.querySelector('#tt-keep').checked; const err = g.do('autoDiagram', { ...(q.auto === 'group' ? { lines: cur().lines.map((l) => l.id) } : {}), target: S.target / 100, headway: !S.keep });
        S.train = null; S.note = err ? { text: err, list: [] } : { text: 'ダイヤを作りました。「元に戻す」で前のダイヤに戻せます', list: g.diagramNote || [] }; draw();
      }
    });
    d.addEventListener('change', (e) => { const k = e.target.dataset.s; if (!k) return; S[k] = +e.target.value; if (k === 'line') { S.train = null; S.station = g.line(S.line).stops[0]; } draw(); });
    const size = () => graph(); window.addEventListener('resize', size); d.addEventListener('close', () => { window.removeEventListener('resize', size); d.remove(); });
    d.showModal(); draw();
  };
})(window.RA = window.RA || {});
