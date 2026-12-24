// 種別の一覧(路線の詳細の中)と、種別を足す画面
(function (RA) {
  RA.servicePanel = function (g, l) {
    const all = RA.services(g, l);
    return `<h3>種別</h3>${all.length > 1 ? `<table>${all.map((x) => `<tr class="pick ${x.id === l.id ? 'on' : ''}" data-line="${x.id}"><td>${RA.badge(x)}${RA.esc(x.name)}</td><td class="num sub">${RA.stopCount(x)}駅に停車</td></tr>`).join('')}</table>` : ''}
      <div class="row"><button data-a="add-service">種別を追加</button></div>`;
  };
  RA.addServiceDialog = function (app, id) {
    const g = app.game, b = g.line(id), loop = RA.isLoop(b.stops), n = b.stops.length, name = (x) => RA.esc(g.station(x).name), quad = RA.hasQuad(g, b), peak = Math.round(RA.peakHeadway(b)), C = ((c) => [c.min, c.max])(RA.carLimit(g, b)), H = RA.balance.headway;
    const free = RA.kinds.find(([k]) => k === '快速' && !RA.services(g, b).some((x) => x.kind === k || x.name.endsWith(k))) || RA.kinds.find(([k]) => !RA.services(g, b).some((x) => x.kind === k || x.name.endsWith(k))) || RA.kinds[2];
    const stop = new Set(b.stops.filter((x) => !(b.pass || []).includes(x))), opt = (sel) => b.stops.map((x, i) => (RA.isNode(g, x) ? '' : `<option value="${i}" ${i === sel ? 'selected' : ''}>${name(x)}</option>`)).join('');
    const d = document.createElement('dialog'); d.className = 'wide'; let from = 0, to = n - 1, named = false;
    d.innerHTML = `<form method="dialog"><h2>${RA.esc(b.name)}に種別を追加</h2><p class="sub">線路と駅は同じものを使い、停車駅とダイヤだけを変えた列車を走らせます。</p>
      <div class="row">${RA.kinds.map(([k, c]) => `<button type="button" data-kind="${k}" data-color="${c}">${k}</button>`).join('')}</div>
      <div class="row"><label>種別 <input id="sv-kind" maxlength="12" value="${free[0]}" style="width:110px"></label><label>表示名 <input id="sv-name" maxlength="40" value="${RA.esc(RA.serviceName(b, free[0]))}" style="width:200px"></label><label>記号 <input id="sv-symbol" maxlength="4" style="width:52px"></label><input type="color" id="sv-color" value="${free[1]}" aria-label="色"></div>
      ${loop ? '' : `<div class="row"><label>区間 <select id="sv-from">${opt(0)}</select></label><label>から <select id="sv-to">${opt(n - 1)}</select></label></div>`}
      <div class="row"><label>ラッシュ時の間隔 <input type="number" id="sv-headway" min="${H.min}" max="${H.max}" value="${peak}"> 分</label><label><input type="number" id="sv-cars" min="${C[0]}" max="${C[1]}" value="${b.cars}"> 両</label></div>
      ${quad ? `<div class="row"><label><input type="checkbox" id="sv-other"> 複々線の区間では、元の路線と違うほうの線路を走る</label></div>` : ''}
      <h3>停車駅</h3><div class="row"><button type="button" data-set="all">すべて停車</button><button type="button" data-set="main">乗り換え・利用の多い駅</button><button type="button" data-set="base">元の路線と同じ</button></div>
      <div id="sv-stops"></div><p id="sv-sum" class="sub" role="status"></p><p id="sv-err" class="bad" role="alert"></p>
      <div class="row"><button type="button" class="primary" data-a="make">追加する</button><button value="no">やめる</button></div></form>`;
    const $ = (k) => d.querySelector('#sv-' + k), inner = () => b.stops.map((x, i) => [x, i]).filter(([, i]) => i > from && i < to), passing = () => inner().filter(([x]) => !stop.has(x) && x !== b.stops[from]).map(([x]) => x);
    const draw = () => {
      $('stops').innerHTML = b.stops.map((x, i) => [x, i]).filter(([x, i]) => i >= from && i <= to && !(loop && i === n - 1) && !RA.isNode(g, x)).map(([x, i]) => { const end = i === from || i === to; return `<label class="${end || stop.has(x) ? 'on' : ''}"><input type="checkbox" data-stop="${x}" ${end || stop.has(x) ? 'checked' : ''} ${end ? 'disabled' : ''}>${name(x)}</label>`; }).join(''); sum();
    };
    const sum = () => {
      if (to <= from) { $('sum').textContent = ''; return; } const stops = b.stops.slice(from, to + 1), t = (pass) => Math.round(RA.timetable(g, { ...b, pass }, stops).oneWay), pass = passing(), all = t([]), me = t(pass);
      $('sum').textContent = `${stops.length - (loop ? 1 : 0) - pass.length}駅に停車・${pass.length}駅を通過　所要 約${me}分${all > me ? `(各駅停車より${all - me}分早い)` : ''}`;
    };
    const pickKind = (k, c) => { $('kind').value = k; if (c) $('color').value = c; if (!named) $('name').value = RA.serviceName(b, k); d.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('on', x.dataset.kind === k)); };
    d.addEventListener('click', (e) => {
      const q = e.target.dataset; if (!q) return; if (q.kind) pickKind(q.kind, q.color);
      if (q.set) {
        stop.clear(); const r = (g.result && g.result.stations) || {}, order = [...new Set(b.stops)].sort((x, y) => (r[y] || 0) - (r[x] || 0)), top = new Set(order.slice(0, Math.ceil(order.length / 4)));
        const change = (x) => new Set(g.lines.filter((l) => l !== b && (!b.group || l.group !== b.group) && l.stops.includes(x)).map((l) => l.group || l.id)).size > 0;
        for (const x of b.stops) if (q.set === 'all' || (q.set === 'base' ? !(b.pass || []).includes(x) : change(x) || (g.result && top.has(x)))) stop.add(x); draw();
      }
      if (q.a === 'make') {
        const err = g.do('addService', { id, kind: $('kind').value, name: $('name').value, color: $('color').value, symbol: $('symbol').value, pass: passing(), from, to, other: quad && $('other').checked, headway: $('headway').value, cars: $('cars').value });
        if (err) { $('err').textContent = err; return; } const made = g.line(g.lastAdded); d.close(); app.select({ type: 'line', id: made.id }); app.toast(`「${made.name}」を追加しました`);
      }
    });
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
    d.addEventListener('input', (e) => { if (e.target.id === 'sv-name') named = true; if (e.target.id === 'sv-kind') pickKind(e.target.value.trim()); });
    d.addEventListener('change', (e) => {
      const t = e.target; if (t.dataset.stop) { const x = +t.dataset.stop; if (t.checked) stop.add(x); else stop.delete(x); t.parentNode.classList.toggle('on', t.checked); sum(); }
      if (t.id === 'sv-from' || t.id === 'sv-to') { from = +$('from').value; to = +$('to').value; $('err').textContent = to <= from ? '始発駅より先にある終着駅を選んでください' : ''; draw(); }
    });
    d.addEventListener('close', () => d.remove()); document.body.append(d); pickKind(free[0], free[1]); draw(); d.showModal();
  };
})(window.RA = window.RA || {});
