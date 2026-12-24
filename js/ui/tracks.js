// 線路と駅の編集(路線の詳細の中と、駅の断面の画面)
(function (RA) {
  const NAMES = { 1: '単線', 2: '複線', 3: '3線', 4: '複々線' }, nm = (n) => NAMES[n] || n + '線';
  const PRESETS = [['PTTP', '相対式(外側にホーム)'], ['TPT', '島式'], ['TPTTPT', '島式2面4線(待避できる)'], ['PTTTTP', '通過線つき'], ['PT', '単線・片側'], ['TPTTP', '3線']];
  const seg = (g, l, i) => { const a = l.stops[i], b = l.stops[i + 1], key = RA.edgeKey(a, b, l.mode); return { a, b, key, e: g.edges[key], along: a < b }; };
  // その駅の断面(指定がなければ自動)と、前後の線路の本数
  RA.layoutOf = (g, l, i) => { const id = l.stops[i], n = Math.max(...[i - 1, i].filter((k) => k >= 0 && k < l.stops.length - 1).map((k) => seg(g, l, k).e.tracks || 2)); return { layout: (l.layouts && l.layouts[id]) || RA.defaultLayout(n), auto: !(l.layouts && l.layouts[id]), n }; };

  RA.trackPanel = function (g, l, open) {
    const segs = l.stops.slice(1).map((s, i) => seg(g, l, i)), most = Math.max(...segs.map((q) => q.e.tracks || 2)), loop = RA.isLoop(l.stops), cross = RA.crossings(g, l), name = (id) => RA.esc(g.station(id).name), own = RA.ownIndex(most);
    const lanes = Array.from({ length: own + 1 }, (_, k) => k).map((k) => `<option value="${-k}" ${!l.run && (l.lane || 0) === -k ? 'selected' : ''}>${k === 0 ? '一番内側' : k === own ? '一番外側' : '内側から' + (k + 1) + '番目'}</option>`).join('');
    return `<details id="track-panel" ${open ? 'open' : ''}><summary><b>線路の本数・渡り線・立体交差</b></summary>
      <div class="row"><label>全区間を <input type="number" data-t="all" min="1" max="16" value="${segs.every((q) => (q.e.tracks || 2) === (segs[0].e.tracks || 2)) ? segs[0].e.tracks || 2 : ''}" placeholder="混在"> 線にする</label></div>
      ${most > 2 ? `<div class="row"><label>走る線路 <select data-t="lane">${l.run ? '<option value="" selected>読み込んだ記録どおり</option>' : ''}${l.pair ? Array.from({ length: most - 1 }, (_, k) => `<option value="${k - own}" ${!l.run && (l.lane || 0) === k - own ? 'selected' : ''}>左から${k + 1}・${k + 2}番目</option>`).join('') : lanes}</select></label><label><select data-t="pair" aria-label="並べ方"><option value="" ${l.pair ? '' : 'selected'}>方向別(左半分が同じ向き)</option><option value="1" ${l.pair ? 'selected' : ''}>線路別(隣の2本で上り下り)</option></select></label></div>` : ''}
      <table><tr><th>区間</th><th class="num">本数</th><th class="num">間隔 m</th></tr>${segs.map((q, i) => `<tr><td>${name(q.a)} – ${name(q.b)}${(q.e.cross || []).map((c, k) => { const n = q.e.tracks || 2, f = (v) => (q.along ? v : n - 1 - v) + 1; return `<div class="sub">渡り線 ${f(c.a)}${c.x ? '×' : '→'}${f(c.b)}番目・${Math.round((q.along ? c.t : 1 - c.t) * 100)}% の所 <button data-t="uncross" data-i="${i}" data-k="${k}">×</button></div>`; }).join('')}</td>
        <td class="num"><input type="number" data-t="tracks" data-i="${i}" min="1" max="16" value="${q.e.tracks || 2}" style="width:52px" aria-label="本数"></td><td class="num"><input type="number" data-t="spacing" data-i="${i}" min="3.8" max="20" step="0.1" value="${q.e.spacing || 3.8}" style="width:58px" aria-label="間隔"></td></tr>
        ${(q.e.tracks || 2) > 1 ? `<tr><td colspan="3"><button data-t="cross" data-i="${i}">渡り線を足す</button></td></tr>` : ''}`).join('')}</table>
      ${loop ? '' : `<h3>折り返し線(終点の先の引き上げ線)</h3><div class="row"><label><input type="checkbox" data-t="tail-start" ${l.tail && l.tail.start ? 'checked' : ''}> ${name(l.stops[0])}</label><label><input type="checkbox" data-t="tail-end" ${l.tail && l.tail.end ? 'checked' : ''}> ${name(l.stops[l.stops.length - 1])}</label></div>`}
      <h3>ほかの線路との交差</h3>${cross.length ? `<table>${cross.map((c, i) => `<tr><td>${RA.esc(c.name)}<div class="sub">${RA.esc(c.near)}の近く・${c.flat ? '<span class="bad">平面交差</span>' : (c.diff > 0 ? '上' : '下') + 'を通る立体交差'}</div></td><td class="num"><button data-t="over" data-i="${i}">上へ</button> <button data-t="under" data-i="${i}">下へ</button></td></tr>`).join('')}</table>` : '<p class="sub">交差はありません。</p>'}</details>`;
  };
  // 編集の入力。処理したら true
  RA.trackInput = function (app, l, t, value) {
    const g = app.game, d = t.dataset, q = d.i !== undefined && ['tracks', 'spacing', 'cross', 'uncross'].includes(d.t) ? seg(g, l, +d.i) : null, id = l.id;
    if (d.t === 'all') return value ? app.do('trackCount', { id, tracks: value }) : true;
    if (d.t === 'tracks') return app.do('trackCount', { id, key: q.key, tracks: value }); if (d.t === 'spacing') return app.do('trackCount', { id, key: q.key, spacing: value });
    if (d.t === 'lane') return app.do('lineLane', { id, lane: value }); if (d.t === 'pair') return app.do('lineLane', { id, pair: !!value, lane: value ? -RA.ownIndex(4) : 0 });
    if (d.t === 'tail-start' || d.t === 'tail-end') return app.do('lineTail', { id, end: d.t.slice(5), on: t.checked });
    if (d.t === 'uncross') return app.do('dropCross', { key: q.key, index: +d.k }); if (d.t === 'cross') return crossDialog(app, l, q);
    if (d.t === 'over' || d.t === 'under') { const c = RA.crossings(g, l)[+d.i], base = Math.round(RA.edgeLevel(g.edges[c.otherKey], c.ot)); return app.do('flyover', { key: c.key, t: c.t, level: RA.clearLevel(base, d.t === 'over') }); }
    return false;
  };
  function dialog(html, done) { const d = document.createElement('dialog'); d.className = 'wide'; d.innerHTML = html; document.body.append(d); d.addEventListener('close', () => { d.remove(); if (done) done(d); }); d.showModal(); return d; }
  function crossDialog(app, l, q) {
    const g = app.game, n = q.e.tracks || 2, opt = (s) => Array.from({ length: n }, (_, i) => `<option value="${i}" ${i === s ? 'selected' : ''}>左から${i + 1}番目</option>`).join('');
    dialog(`<form method="dialog"><h2>渡り線を足す</h2><p class="sub">${RA.esc(g.station(q.a).name)} から ${RA.esc(g.station(q.b).name)} に向かって見た並びです。</p><div class="row"><label>軌道 <select name="a">${opt(RA.ownIndex(n))}</select></label>から<label><select name="b">${opt(Math.min(n - 1, RA.ownIndex(n) + 1))}</select></label></div>
      <div class="row"><label>位置 <input type="range" name="t" min="5" max="95" value="50"></label><label><input type="checkbox" name="x" checked> 両方向に渡れる(シーサス)</label></div><div class="row"><button class="primary" value="go">置く</button><button value="">やめる</button></div></form>`, (d) => {
      if (d.returnValue !== 'go') return; const f = new FormData(d.querySelector('form')), fix = (v) => (q.along ? +v : n - 1 - v), t = f.get('t') / 100; app.do('addCross', { key: q.key, t: q.along ? t : 1 - t, a: fix(f.get('a')), b: fix(f.get('b')), x: !!f.get('x') });
    }); return true;
  }

  // 駅の断面を編集する画面。line の i 番目の停車駅
  RA.editStation = function (app, lineId, i) {
    const g = app.game, l = () => g.line(lineId), id = l().stops[i], st = g.station(id); let cur = RA.layoutOf(g, l(), i).layout, auto = RA.layoutOf(g, l(), i).auto;
    const plat = () => { const p = (l().plat && l().plat[id]) || {}; return { out: p.out, back: p.back }; }, pick = plat();
    const d = dialog(`<h2>${RA.esc(st.name)}の線路とホーム</h2><p class="sub">${RA.esc(l().name)}の進む向き(${RA.esc(g.station(l().stops[l().stops.length - 1]).name)}方面)に見た断面です。線路を押すと番線を選べ、ホームを押すと消えます。「+」で足せます。</p><div id="sec"></div><div class="row" id="pre"></div><p class="bad" id="err"></p><div id="pick"></div>
      <div class="row" style="margin-top:12px"><button class="primary" data-k="save">この形にする</button><button data-k="auto">自動に戻す</button><button data-k="no">やめる</button></div>`);
    const draw = () => {
      const c = RA.checkLayout(cur), sh = c.error ? null : RA.layoutShape(cur), W = 560, T = [...cur], w = T.map((x, k) => (x === 'P' ? (k && k < T.length - 1 ? 46 : 34) : 26)), sum = w.reduce((a, b) => a + b, 0) + (T.length + 1) * 16, z = Math.min(1, W / sum); let x = (W - sum * z) / 2, n = 0, svg = '';
      const plus = (k) => { const s = `<g class="hot" data-add="${k}" tabindex="0" role="button" aria-label="ここに足す"><rect x="${x}" y="20" width="${16 * z}" height="80" fill="transparent"/><text x="${x + 8 * z}" y="66" text-anchor="middle" font-size="${15 * z}" fill="#1b6ec2">+</text></g>`; x += 16 * z; return s; };
      T.forEach((t, k) => { svg += plus(k); const q = w[k] * z;
        if (t === 'P') svg += `<g class="hot" data-del="${k}" tabindex="0" role="button" aria-label="ホームを消す"><rect x="${x}" y="58" width="${q}" height="30" rx="2" fill="#c9c6bd" stroke="#17232e"/><text x="${x + q / 2}" y="78" text-anchor="middle" font-size="${11 * z}">ホーム</text></g>`;
        else { const me = n++, o = pick.out === me, b = pick.back === me; svg += `<g class="hot" data-track="${me}" data-del="${k}" tabindex="0" role="button" aria-label="${me + 1}番目の線路"><rect x="${x}" y="28" width="${q}" height="66" rx="3" fill="${o ? '#7f2c2b' : b ? '#1b6ec2' : '#fffdf8'}" stroke="#17232e"/><path d="M${x + q * 0.3} 88V80M${x + q * 0.7} 88V80M${x + q * 0.15} 90H${x + q * 0.85}" stroke="${o || b ? '#fff' : '#17232e'}" stroke-width="2"/><text x="${x + q / 2}" y="54" text-anchor="middle" font-size="${13 * z}" fill="${o || b ? '#fff' : '#17232e'}">${me + 1}</text></g>`; }
        x += q; }); svg += plus(T.length);
      d.querySelector('#sec').innerHTML = `<svg viewBox="0 0 ${W} 110" width="100%">${svg}</svg>`; d.querySelector('#err').textContent = c.error || ''; d.querySelector('[data-k=save]').disabled = !!c.error;
      d.querySelector('#pre').innerHTML = PRESETS.map(([k, t]) => `<button data-pre="${k}" class="${k === cur ? 'on' : ''}">${t}</button>`).join('');
      const opt = (v) => `<option value="">自動</option>` + Array.from({ length: sh ? sh.n : 0 }, (_, k) => `<option value="${k}" ${v === k ? 'selected' : ''} ${RA.hasFace(sh, k) ? '' : 'disabled'}>${k + 1}番目${RA.hasFace(sh, k) ? '' : '(ホームなし)'}</option>`).join('');
      d.querySelector('#pick').innerHTML = `<div class="row"><label>番線　往路 <select data-dir="out">${opt(pick.out)}</select></label><label>復路 <select data-dir="back">${opt(pick.back)}</select></label></div>`;
    };
    const put = (s) => { const c = RA.checkLayout(s); cur = c.layout || s.replace(/P+/g, 'P'); auto = false; const n = RA.layoutTracks(cur); for (const k of ['out', 'back']) if (pick[k] >= n) pick[k] = undefined; draw(); };
    d.addEventListener('click', (e) => {
      const h = e.target.closest('.hot'), b = e.target.closest('button');
      if (h && h.dataset.add !== undefined) { const k = +h.dataset.add, m = document.createElement('div'); m.className = 'row'; m.innerHTML = `ここに足す: <button data-ins="P" data-at="${k}">ホーム</button><button data-ins="T" data-at="${k}">線路</button>`; draw(); d.querySelector('#pre').before(m); setTimeout(() => m.remove(), 6000); return; }
      if (h && h.dataset.track !== undefined) { const k = +h.dataset.del, m = document.createElement('div'), t = +h.dataset.track; m.className = 'row'; m.innerHTML = `${t + 1}番目の線路: <button data-use="out" data-n="${t}">往路の番線にする</button><button data-use="back" data-n="${t}">復路の番線にする</button><button class="danger" data-cut="${k}">この線路を消す</button>`; draw(); d.querySelector('#pre').before(m); setTimeout(() => m.remove(), 8000); return; }
      if (h) return put(cur.slice(0, +h.dataset.del) + cur.slice(+h.dataset.del + 1)); if (!b) return; const q = b.dataset;
      if (q.ins) { b.parentNode.remove(); put(cur.slice(0, +q.at) + q.ins + cur.slice(+q.at)); } else if (q.cut) { b.parentNode.remove(); put(cur.slice(0, +q.cut) + cur.slice(+q.cut + 1)); }
      else if (q.use) { b.parentNode.remove(); const c = RA.checkLayout(cur); if (!c.error && RA.hasFace(RA.layoutShape(cur), +q.n)) pick[q.use] = +q.n; else app.toast('ホームのない線路には停車できません'); draw(); } else if (q.pre) put(q.pre);
      else if (q.k === 'no') d.close(); else if (q.k === 'auto') { app.do('stationLayout', { id: lineId, station: id, layout: null }); d.close(); }
      else if (q.k === 'save') { if (!auto && !app.do('stationLayout', { id: lineId, station: id, layout: cur })) return; for (const k of ['out', 'back']) if (pick[k] !== plat()[k]) app.do('platformFor', { id: lineId, station: id, dir: k, track: pick[k] === undefined ? null : pick[k] }); d.close(); }
    });
    d.addEventListener('change', (e) => { const k = e.target.dataset.dir; if (k) { pick[k] = e.target.value === '' ? undefined : +e.target.value; draw(); } });
    d.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.hot')) { e.preventDefault(); e.target.closest('.hot').dispatchEvent(new MouseEvent('click', { bubbles: true })); } });
    draw();
  };
})(window.RA = window.RA || {});
