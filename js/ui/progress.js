// 読み込みの進み具合の表示。段階の一覧と、全体の割合を出す
//   const p = RA.progress('題', [['読む', 重み], …]); await p.go(0); await p.go(1, 0.5, '3 / 7路線'); p.close();
(function (RA) {
  // 画面を描き直す間をあける。裏のタブでは描画が止まるので、時間でも先へ進む
  const paint = () => new Promise((ok) => { let done = false; const f = () => { if (!done) { done = true; ok(); } }; requestAnimationFrame(() => setTimeout(f, 0)); setTimeout(f, 80); });
  RA.progress = function (title, stages) {
    const d = document.createElement('dialog'), all = stages.reduce((a, s) => a + s[1], 0); d.className = 'prog'; d.setAttribute('aria-label', title);
    d.innerHTML = `<h2>${RA.esc(title)}</h2><div class="pg-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><u></u></div><div class="pg-num"><span aria-live="polite"></span><b></b></div><ol>${stages.map(([n]) => `<li><i></i><span>${RA.esc(n)}</span><em></em></li>`).join('')}</ol>`;
    d.addEventListener('cancel', (e) => e.preventDefault()); document.body.append(d); d.showModal(); const li = [...d.querySelectorAll('li')], q = (s) => d.querySelector(s); let top = 0, last = 0;
    const show = (k, part, note) => { const v = (stages.slice(0, k).reduce((a, s) => a + s[1], 0) + (k < stages.length ? stages[k][1] * RA.clamp(part, 0, 1) : 0)) / all; top = Math.max(top, v); const pc = Math.round(top * 100); q('u').style.width = pc + '%'; q('.pg-num b').textContent = pc + '%'; q('[role]').setAttribute('aria-valuenow', pc); if (k < stages.length && q('.pg-num span').textContent !== stages[k][0]) q('.pg-num span').textContent = stages[k][0]; li.forEach((x, i) => { x.className = i < k ? 'ok' : i === k ? 'on' : ''; }); if (k < stages.length && note !== undefined) li[k].querySelector('em').textContent = note; };
    return {
      async go(k, part = 0, note) { show(k, part, note); last = performance.now(); await paint(); },
      async step(k, part, note) { if (performance.now() - last < 30) return; await this.go(k, part, note); }, // 細かく呼んでも、描き直すのは30msごと
      note(k, text) { li[k].querySelector('em').textContent = text; }, close() { d.close(); d.remove(); },
    };
  };
  // 地図の絵がそろうまで待つ。通信が遅いときは limit で先へ進む
  RA.mapReady = async function (view, limit = 6000, each) { const t0 = performance.now(), m = view.map; while (performance.now() - t0 < limit) { await new Promise((ok) => setTimeout(ok, 100)); let ok = true; try { ok = m.loaded() && m.areTilesLoaded(); } catch (e) { /* 準備中 */ } if (ok) return true; if (each) each((performance.now() - t0) / limit); } return false; };
  // 大きい路線網では、利用者の計算が裏で進む(app.calc)。終わるまで割合を出す
  RA.calcReady = async function (app, each) { let on = !!(app.calc && app.game.calc !== null && app.game.calc !== undefined); if (!on) return; const end = Promise.resolve(app.calc).catch(() => {}).then(() => { on = false; }); while (on) { await Promise.race([end, new Promise((ok) => setTimeout(ok, 100))]); if (on) await each(app.game.calc || 0); } };
  // このゲームの保存を開く。read = 保存の中身を返す関数
  RA.loadSave = async function (app, read) {
    const p = RA.progress('セーブを読み込んでいます', [['保存の中身を読む', 2], ['路線網を組み立て、利用者を計算する', 5], ['地図を描く', 3]]);
    try { await p.go(0); const g = RA.Game.fromJSON(await read()); p.note(0, `${RA.realStations(g).length}駅・${g.lines.length}路線`); await p.go(1); app.start(g); await RA.calcReady(app, (v) => p.go(1, v, Math.round(v * 100) + '%')); p.note(1, g.result ? RA.num(g.result.riders) + '人/日' : ''); await p.go(2); await RA.mapReady(app.view, 6000, (v) => p.step(2, v)); await p.go(3); } finally { p.close(); }
  };
})(window.RA = window.RA || {});
