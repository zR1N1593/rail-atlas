// 乗換駅の名前をそろえる画面
(function (RA) {
  RA.interchangeDialog = function (app) {
    const g = app.game, all = RA.interchanges(g).filter((x) => x.names.length > 1), d = document.createElement('dialog'); d.className = 'wide'; if (!all.length) return app.toast('名前が違う乗換駅はありません');
    d.innerHTML = `<form method="dialog"><h2>乗換駅の名前をそろえる</h2><p class="sub">100m以内にあるのに、名前が違う駅です。新しい名前は書き換えられます。そろえたくない駅はチェックを外してください。</p>
      <div style="max-height:56vh;overflow:auto"><table><tr><th></th><th>今の名前</th><th>新しい名前</th></tr>${all.map((x, i) => `<tr><td><input type="checkbox" data-i="${i}" checked aria-label="そろえる"></td><td>${x.stations.map((s) => `<div>${RA.esc(s.name)} ${g.lines.filter((l) => l.stops.includes(s.id)).map(RA.badge).join('')}</div>`).join('')}</td><td><input data-n="${i}" value="${RA.esc(x.best)}" maxlength="40" list="ic-${i}" aria-label="新しい名前" style="width:180px"><datalist id="ic-${i}">${x.names.map((n) => `<option value="${RA.esc(n)}">`).join('')}</datalist></td></tr>`).join('')}</table></div>
      <div class="row" style="margin-top:14px"><button class="primary" value="go">そろえる</button><button value="no">やめる</button></div></form>`;
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
    d.addEventListener('close', () => { if (d.returnValue === 'go') { const list = all.flatMap((x, i) => (d.querySelector(`[data-i="${i}"]`).checked ? x.stations.map((s) => ({ id: s.id, name: d.querySelector(`[data-n="${i}"]`).value })) : [])); if (list.length) { const e = app.do('renameStations', { list }); if (e !== false) app.toast('駅名をそろえました。「元に戻す」で戻せます'); } } d.remove(); });
    document.body.append(d); d.showModal();
  };
})(window.RA = window.RA || {});
