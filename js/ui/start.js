// 開始画面
(function (RA) {
  RA.StartScreen = class {
    constructor(app) {
      this.app = app; this.el = document.getElementById('start');
      this.mode = "sandbox"; this.city = RA.cities[0]; this.picking = false;
      this.el.addEventListener('click', (e) => this._click(e));
      this.el.addEventListener('dragover', (e) => e.preventDefault());
      this.el.addEventListener('drop', (e) => { e.preventDefault(); RA.openFile(app, e.dataTransfer.files[0]); });
      app.view.map.on('click', (e) => { if (this.picking) { this.city = RA.genericCity(e.lngLat.lng, e.lngLat.lat); this.picking = false; this.show(); } });
    }
    show() {
      this.el.hidden = false;
      this.el.classList.toggle('picking', this.picking);
      if (this.picking) { this.el.innerHTML = '<div class="card"><p>開始地点を地図でクリック</p><button data-a="back">戻る</button></div>'; return; }
      const saves = RA.saves.list();
      this.el.innerHTML = `<div class="card"><h1>Rail Atlas</h1><p>実在の街に線路を引いて、その路線を3Dで運転する。</p>${RA.installPanel()}
        ${saves.length ? '<h3>続きから</h3><table>' + saves.map((s) => `<tr><td>${RA.esc(s.city)} ${s.day}日目<div class="sub">${RA.esc((s.data.lines || []).slice(0, 4).map((l) => l.name).join('、')) || '路線なし'}${(s.data.lines || []).length > 4 ? ' ほか' + (s.data.lines.length - 4) + '路線' : ''}</div><div class="sub">${s.mode === 'normal' ? "経営あり" : '自由に作る'}・${new Date(s.savedAt).toLocaleString('ja-JP')}</div></td>
          <td class="num"><button data-load="${RA.esc(s.id)}">開く</button></td></tr>`).join('') + '</table>' : ''}
        <h3>Trainsworld の路線で遊ぶ</h3><div class="row"><label class="filebtn" for="import">保存ファイル(.save)を選ぶ</label></div><p class="sub">この画面にファイルを落としても読み込めます。このゲームの書き出し(.json)も選べます。</p><input type="file" accept=".json,.save" id="import" class="hidden-file">
        <h2 class="part">新しく作る</h2>
        <h3>遊び方</h3><div class="row">
          <button data-mode="sandbox" class="${this.mode === "sandbox" ? "on" : ""}">自由に作る</button>
          <button data-mode="normal" class="${this.mode === "normal" ? "on" : ""}">経営あり</button>
          <span class="sub">${this.mode === "normal" ? "資金 " + RA.money(RA.balance.startCash) + " から" : "資金の制限なし"}</span></div>
        <h3>開始地点</h3><div class="row">
          ${RA.cities.map((c) => `<button data-city="${c.id}" class="${this.city.id === c.id ? 'on' : ''}">${c.name}</button>`).join('')}
          <button data-a="pick" class="${this.city.id === 'custom' ? 'on' : ''}">地図で選ぶ</button></div>
        <div class="row" style="margin-top:18px"><button class="primary" data-a="go">${this.city.name}で始める</button></div>
        ${this.app.view.offline ? '<p class="bad">背景地図を読み込めませんでした。無地の地図で遊べます。</p>' : ''}</div>`;
      this.el.querySelector('#import').addEventListener('change', (e) => { RA.openFile(this.app, e.target.files[0]); e.target.value = ''; });
    }
    _click(e) {
      const d = (e.target.closest('button') || { dataset: {} }).dataset;
      if (d.mode) this.mode = d.mode;
      else if (d.city) this.city = RA.cities.find((c) => c.id === d.city);
      else if (d.a === 'install') return RA.install();
      else if (d.a === 'update') return RA.updateApp();
      else if (d.a === 'pick') this.picking = true;
      else if (d.a === 'back') this.picking = false;
      else if (d.a === 'go') return this.app.start(RA.Game.create(this.city, this.mode));
      else if (d.load) { const id = d.load; return void RA.loadSave(this.app, () => RA.saves.data(id)).catch((err) => RA.loadFailed(this.app, err, { stage: 'セーブを開く' })); }
      else return;
      this.show();
    }
  };
})(window.RA = window.RA || {});
