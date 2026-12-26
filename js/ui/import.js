// ファイルの読み込み: このゲームの保存(.json)と Trainsworld の保存(.save)
(function (RA) {
  // game があればそこへ路線を加え、なければ新しいゲームを始める
  RA.openFile = async function (app, file, game) {
    if (!file) return; const size = (n) => (n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(1) + ' MB'); let p = null; const info = { name: file.name, size: file.size, stage: 'ファイルを開く' };
    try {
      p = RA.progress('ファイルを読み込んでいます', [['ファイルを開く', 1], ['圧縮をほどく', 2], ['線路と駅を読む', 2], ['路線に直す', 5]]); await p.go(0, 0, size(file.size)); const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
      const tw = (b[0] === 0x1f && b[1] === 0x8b) || String.fromCharCode(...b.subarray(0, 4)) === 'TWG1';
      if (!tw) {
        p.close(); p = null; if (game) return app.toast('Trainsworld の .save ファイルを選んでください'); info.stage = 'セーブを開く';
        return await RA.loadSave(app, () => JSON.parse(new TextDecoder().decode(b)));
      }
      info.stage = '圧縮をほどく'; await p.go(1); const data = await RA.parseTrainsworld(buf, (n) => { info.stage = '線路と駅を読む'; p.note(1, size(n)); return p.go(2); }, info); p.note(2, `線路 ${data.edges.length}`);
      info.stage = '路線に直す'; await p.go(3); const lines = await RA.convertTrainsworldSlowly(data, (i, n) => { const l = data.lines[data.order ? data.order[i] : i]; info.line = l && l.name; return p.step(3, i / n, `${i} / ${n}路線`); }), skipped = data.lines.length - lines.length; await p.go(4); p.close(); p = null;
      info.line = null; if (!lines.length) { info.lines = data.lines; throw new Error('電車の路線が見つかりませんでした。Trainsworld で路線に停車駅を設定してから保存してください'); }
      info.stage = '資金や日付を読む'; choose(app, lines, skipped, game, { state: RA.twState(data, lines), info });
    } catch (e) { if (p) p.close(); p = null; await RA.loadFailed(app, e, info); } finally { if (p) p.close(); }
  };
  // Trainsworld で開ける .save に書き出す
  RA.exportTrainsworld = async function (app) {
    const g = app.game; if (!Object.keys(g.edges).length) return app.toast('書き出す線路がありません'); const p = RA.progress('Trainsworld 用に書き出しています', [['路線網を変換する', 6], ['圧縮する', 3], ['保存する', 1]]); let T;
    try { await p.go(0); T = await RA.toTrainsworld(g); p.note(0, `${T.stations}駅・${T.lines}路線`); await p.go(1); await p.go(2); RA.saves.download(T.file, 'rail-atlas-' + new Date().toISOString().slice(0, 10) + '.save'); await p.go(3); } catch (e) { console.warn(e); return app.toast('書き出せません: ' + e.message); } finally { p.close(); }
    const lost = [T.many ? '3線以上の線路(複線になります)' : '', T.rails ? '線路1本ずつの向き・制限と、どの線路を走るか' : '', T.slope ? '1段より細かい高さ(近い段に丸めます)' : '', T.hsr ? '高速鉄道の種類(普通の線路になります)' : '', '駅舎・通路・ホームの形・時間帯の細かいダイヤ・車両の性能'].filter(Boolean), d = document.createElement('dialog');
    d.innerHTML = `<h2>書き出しました</h2><p>${T.stations}駅・${T.lines}路線・線路${T.edges}区間を .save にしました。Trainsworld の「セーブデータ」の画面で、「ファイルを開く」から読み込んでください。${T.planned ? '着工前の線路と駅は、向こうでも設計図のまま入ります。' : ''}</p><h3>入っていないもの</h3><ul>${lost.map((x) => `<li>${x}</li>`).join('')}</ul><form method="dialog" class="row"><button class="primary">閉じる</button></form>`; d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
  };
  function choose(app, lines, skipped, game, data) {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog"><h2>Trainsworld の路線を読み込む</h2><p class="sub">${game ? '今のゲームに加えます。' : '新しいゲームを始めます。'}${skipped ? `バス・船と、停車駅が2つ未満の路線 ${skipped}件は除きました。` : ''}</p>
      <div class="row"><button type="button" data-all="1">すべて選ぶ</button><button type="button" data-all="">すべて外す</button></div>
      <div style="max-height:46vh;overflow:auto"><table>${lines.map((l, i) => `<tr><td><label style="display:block;cursor:pointer"><input type="checkbox" name="l" value="${i}" checked> ${RA.badge(l)}${RA.esc(l.name)}<div class="sub">${l.group ? RA.esc(l.group) + '・' : ''}${RA.modes[l.mode].name}・${RA.esc(l.stops[0].name)} → ${RA.esc(l.stops[l.stops.length - 1].name)}</div></label></td><td class="num">${l.stops.length - (l.stops[0].key === l.stops[l.stops.length - 1].key ? 1 : 0)}駅<div class="sub">${l.km.toFixed(1)}km</div></td></tr>`).join('')}</table></div>
      ${game ? '' : `<label style="display:block;margin-top:12px;cursor:pointer"><input type="checkbox" name="state" checked> 資金・日付・運賃・収支の記録も引き継ぐ<div class="sub">${data.state.text}</div></label>`}
      <div class="row" style="margin-top:14px"><button class="primary" value="go">読み込む</button><button value="no">やめる</button></div></form>`;
    d.addEventListener('click', (e) => { const a = e.target.dataset && e.target.dataset.all; if (a !== undefined) d.querySelectorAll('[name=l]').forEach((c) => { c.checked = !!a; }); });
    d.addEventListener('close', async () => {
      const all = d.querySelector('[name=state]'), pick = [...d.querySelectorAll('[name=l]:checked')].map((c) => lines[+c.value]); d.remove();
      if (d.returnValue !== 'go') return; if (!pick.length) return app.toast('路線が選ばれていません');
      const p = RA.progress(game ? '路線を加えています' : '新しいゲームを作っています', [['駅と線路を置き、利用者を計算する', 6], ['地図を描く', 3], ['保存する', 1]]); try { await p.go(0, 0, `${pick.length}路線`);
      const state = !game && all && all.checked ? data.state : null, g = game || RA.Game.create(RA.cityFor(pick), state ? state.mode : 'sandbox');
      if (state) Object.assign(g, state.values);
      if (!game) app.start(g);
      const err = app.game.do('importLines', { lines: pick, built: g.mode !== 'normal' || !!state, keepNames: true }); if (err) throw new Error(err);
      if (!game) { g.undoStack = []; if (state) for (const m in g.fleet) if (m === Object.keys(g.fleet)[0]) g.fleet[m] += Math.max(0, state.cars - Object.values(g.fleet).reduce((a, b) => a + b, 0)); app.refresh(); }
      const every = pick.flatMap((l) => l.stops), lon = every.map((s) => s.lon), lat = every.map((s) => s.lat);
      app.select({ type: 'line', id: app.game.lines[app.game.lines.length - pick.length].id });
      app.view.map.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], { padding: { top: 90, bottom: 110, left: 390, right: 340 }, maxZoom: 14, animate: false });
      await RA.calcReady(app, (v) => p.go(0, v, `利用者 ${Math.round(v * 100)}%`)); p.note(0, `${pick.length}路線`); await p.go(1); await RA.mapReady(app.view, 6000, (v) => p.step(1, v)); await p.go(2); app.save(); await p.go(3); const odd = RA.interchanges(g).filter((x) => x.names.length > 1).length; if (odd) setTimeout(() => RA.interchangeDialog(app), 400); app.toast(pick.length + '路線を読み込みました。次からは開始画面の「続きから」で開けます'); } catch (e) { p.close(); await RA.loadFailed(app, e, { ...data.info, stage: '路線網に加える' }); } finally { p.close(); }
    });
    document.body.append(d); d.showModal();
  }
})(window.RA = window.RA || {});
