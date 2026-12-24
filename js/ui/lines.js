// 路線の一覧の並べ替え・系統のまとめ・系統の詳細・駅と地名の検索
(function (RA) {
  const esc = RA.esc, ORDER = [['own', '自分で決めた順'], ['name', '名前'], ['riders', '利用者'], ['trains', '編成の数'], ['mode', '種類'], ['near', '画面の中心に近い順']];
  RA.lineOrder = 'own';
  RA.lineBar = () => `<div class="row"><button data-a="new-line" class="primary" title="新しい路線を作る (N)">＋ 新しい路線</button><button data-a="timetable">ダイヤ</button><button data-a="clear">整理</button></div><div class="row"><label class="sub">並び <select data-sort="1">${ORDER.map(([k, n]) => `<option value="${k}" ${k === RA.lineOrder ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>`;
  RA.lineSort = function (g, r) {
    const k = RA.lineOrder; if (k === 'own') return null; const L = [...g.lines], q = (l) => (r && r.lines[l.id] ? r.lines[l.id].riders : -1), c = window.app && window.app.view.map.getCenter(), M = Object.keys(RA.modes), near = new Map(k === 'near' && c ? L.map((l) => [l.id, Math.min(...l.stops.map((s) => RA.dist(g.station(s), { lon: c.lng, lat: c.lat })))]) : []);
    return L.sort({ name: (a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }), riders: (a, b) => q(b) - q(a), trains: (a, b) => g.trainsFor(b, b.stops) - g.trainsFor(a, a.stops), mode: (a, b) => M.indexOf(b.mode) - M.indexOf(a.mode), near: (a, b) => near.get(a.id) - near.get(b.id) }[k]);
  };
  // 一覧のドラッグ: 行の上のほう=その前へ、下のほう=その後ろへ、真ん中=同じ系統にまとめる
  RA.dragLines = function (panel) {
    const el = panel.el, app = panel.app, rowOf = (e) => e.target.closest && e.target.closest('tr[data-line],tr[data-group]'), clear = () => el.querySelectorAll('.d-up,.d-in,.d-down').forEach((x) => x.classList.remove('d-up', 'd-in', 'd-down')); const zone = (x, e) => { if (x.dataset.group) return 'd-in'; const b = x.getBoundingClientRect(), t = (e.clientY - b.top) / b.height; return t < 0.28 ? 'd-up' : t > 0.72 ? 'd-down' : 'd-in'; };
    el.addEventListener('dragstart', (e) => { const x = rowOf(e); if (!x || !x.dataset.line) return; panel.drag = +x.dataset.line; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.dataset.line); });
    el.addEventListener('dragover', (e) => { const x = rowOf(e); if (!panel.drag || !x || +x.dataset.line === panel.drag) return; e.preventDefault(); clear(); x.classList.add(zone(x, e)); }); el.addEventListener('dragend', () => { panel.drag = null; clear(); panel.render(true); });
    el.addEventListener('drop', (e) => {
      const x = rowOf(e), id = panel.drag; panel.drag = null; clear(); if (!x || !id || +x.dataset.line === id) return; e.preventDefault(); const g = app.game; if (x.dataset.group) { app.do('arrangeLine', { id, group: +x.dataset.group }); return panel.render(true); }
      const o = g.line(+x.dataset.line), z = zone(x, e); if (z === 'd-in') app.do('arrangeLine', { id, group: 'with:' + o.id }); else { const rest = g.lines.filter((l) => l.id !== id), i = rest.indexOf(o) + (z === 'd-down' ? 1 : 0); app.do('arrangeLine', { id, group: o.group || null, before: rest[i] ? rest[i].id : null }); } panel.render(true);
    });
  };
  // 系統: 名前・色・記号と、停車駅の表
  RA.groupPanel = function (g, q) {
    const L = g.lines.filter((l) => l.group === q.id), base = [...L].sort((a, b) => b.stops.length - a.stops.length)[0], rows = [...new Set([...base.stops, ...L.flatMap((l) => l.stops)])].filter((id) => !RA.isNode(g, id)), one = L.every((l) => l.color === L[0].color) ? L[0].color : '#888888';
    return `<h2>系統</h2><div class="row"><input type="color" data-e="g-color" value="${one}" aria-label="系統の色(全路線にそろえる)" title="全路線の色をそろえる"><input data-e="g-symbol" value="${esc(q.symbol || '')}" maxlength="4" placeholder="記号" aria-label="系統の記号" style="width:52px"><input data-e="g-name" value="${esc(q.name)}" maxlength="40" aria-label="系統の名前" style="flex:1"></div>
      <h3>停車駅</h3><div style="overflow-x:auto"><table class="grid"><tr><th></th>${L.map((l) => `<th class="pick" data-line="${l.id}" title="${esc(l.name)}">${RA.badge(l)}</th>`).join('')}</tr>${rows.map((id) => `<tr><td>${esc(g.station(id).name)}</td>${L.map((l) => { const i = l.stops.indexOf(id), p = (l.pass || []).includes(id); return `<td><button data-cell="${id}" data-id="${l.id}" class="cell ${i < 0 ? 'none' : p ? 'thru' : 'halt'}" style="--c:${l.color}" aria-label="${esc(l.name)} ${esc(g.station(id).name)} ${i < 0 ? '通らない' : p ? '通過' : '停車'}"></button></td>`; }).join('')}</tr>`).join('')}</table></div><p class="sub">丸=停車、縦線=通過、空白=通らない。押すと切り替わります。</p>
      <h3>路線</h3>${L.map((l) => `<div class="row"><span style="flex:1">${RA.badge(l)}${esc(l.name)}</span><button data-e="g-copy" data-id="${l.id}">写し</button><button data-e="g-out" data-id="${l.id}">外す</button></div>`).join('')}<div class="row" style="margin-top:14px"><button data-e="g-break">系統を解く</button><button data-a="close">閉じる</button></div>`;
  };
  RA.groupInput = function (app, t, change) { const k = t.dataset.e, id = app.selection.id, g = app.game; if (change) { app.do('styleGroup', { id, [k.slice(2)]: t.value }); return true; } if (k === 'g-copy') app.do('copyLine', { id: +t.dataset.id }); if (k === 'g-out') app.do('arrangeLine', { id: +t.dataset.id, group: null }); if (k === 'g-break') { app.do('breakGroup', { id }); app.select(null); } return true; };
  RA.gameOps.breakGroup = (g, { id }) => { for (const l of g.lines) if (l.group === id) { delete l.group; delete l.kind; } g.groups = g.groups.filter((q) => q.id !== id); };
  // 駅・都市の中心・地図に出ている地名から探す(外部の検索サービスは使わない)
  RA.findPlace = function (app, text) {
    const el = document.getElementById('found'), q = text.trim().toLowerCase(); if (!q) { el.innerHTML = ''; return app.panels.render(true); } const g = app.game, out = RA.realStations(g).filter((s) => s.name.toLowerCase().includes(q)).slice(0, 12).map((s) => `<tr class="pick" data-station="${s.id}"><td>${esc(s.name)}</td><td class="sub">駅</td></tr>`), seen = new Set(), add = (n, lon, lat, k) => { if (!n || seen.has(n) || !n.toLowerCase().includes(q) || seen.size > 14) return; seen.add(n); out.push(`<tr class="pick" data-place="${lon},${lat}"><td>${esc(n)}</td><td class="sub">${k}</td></tr>`); };
    for (const c of g.city.centres) add(c[0], c[1], c[2], '地名'); for (const f of app.snap.query('place')) if (f.geometry.type === 'Point') add(f.properties['name:ja'] || f.properties.name, ...f.geometry.coordinates, '地名'); for (const s of app.snap.stations({ lon: g.city.lon, lat: g.city.lat }, 200)) add(s.name, s.lon, s.lat, '実在の駅'); el.innerHTML = out.length ? `<table>${out.join('')}</table>` : '<p class="sub">見つかりません。地名は、地図に読み込まれている範囲だけを探します。</p>';
  };
})(window.RA = window.RA || {});
