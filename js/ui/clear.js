// 路線をまとめて削除する画面と、ゲームを最初からやり直す操作
(function (RA) {
  RA.clearDialog = function (app) {
    const g = app.game, d = document.createElement('dialog'), n = g.lines.length;
    d.innerHTML = `<form method="dialog"><h2>路線をまとめて削除</h2>
      ${n ? `<div class="row"><button type="button" data-all="1">すべて選ぶ</button><button type="button" data-all="">すべて外す</button></div>
      <div style="max-height:40vh;overflow:auto"><table>${g.lines.map((l) => `<tr><td><label style="display:block;cursor:pointer"><input type="checkbox" name="l" value="${l.id}" checked> ${RA.badge(l)}${RA.esc(l.name)}</label></td><td class="num sub">${RA.stopCount(l)}駅</td></tr>`).join('')}</table></div>` : '<p>路線はありません。</p>'}
      <label style="display:block;margin-top:12px;cursor:pointer"><input type="checkbox" id="cl-st" checked> どの路線も通っていない駅も削除する</label>
      <p class="sub">資金と日付はそのままです。「元に戻す」で取り消せます。</p>
      <div class="row"><button type="button" class="danger" data-a="clear"></button><button value="no">やめる</button></div>
      <h3>ゲームを最初からやり直す</h3><p class="sub">路線・駅・資金・日付をすべて初期状態に戻し、このゲームの保存も消します。取り消せません。.save ファイルそのものは消えません。</p>
      <div class="row"><button type="button" class="danger" data-a="reset">最初からやり直す</button></div></form>`;
    const go = d.querySelector('[data-a=clear]'), st = d.querySelector('#cl-st'), picked = () => [...d.querySelectorAll('[name=l]:checked')].map((c) => +c.value);
    const sum = () => { const p = new Set(picked()), left = new Set(g.lines.filter((l) => !p.has(l.id)).flatMap((l) => [...l.stops, ...l.builtStops])), s = st.checked ? g.stations.filter((x) => !left.has(x.id)).length : 0; go.textContent = `${p.size}路線${s ? `と${s}駅` : ''}を削除`; go.disabled = !p.size && !s; };
    let sure = false;
    d.addEventListener('change', sum);
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'), q = b ? b.dataset : {};
      if (q.all !== undefined) { d.querySelectorAll('[name=l]').forEach((c) => { c.checked = !!q.all; }); sum(); }
      if (q.a === 'clear') { const p = picked(), err = g.do('clearLines', { ids: p, stations: st.checked }); if (err) return app.toast(err); d.close(); app.select(null); app.toast('削除しました。「元に戻す」で取り消せます'); }
      if (q.a === 'reset') { if (!sure) { sure = true; b.textContent = '本当にやり直す(取り消せません)'; return; } d.close(); RA.saves.remove(g.id); app.select(null); app.start(RA.Game.create(g.city, g.mode)); app.toast('最初の状態に戻しました'); }
    });
    d.addEventListener('close', () => d.remove()); document.body.append(d); sum(); d.showModal();
  };
})(window.RA = window.RA || {});
