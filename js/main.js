// 全体のつなぎ役。操作 → Game.do → 'changed' → 旅客配分の再計算 → 再描画
(function (RA) {
  RA.App = class {
    constructor() {
      this.view = new RA.MapView('map');
      this.trains = new RA.TrainLayer(document.getElementById('trains'), this.view);
      this.game = null; this.demand = null; this.selection = null; this.speed = 1;
      this.view.ready.then(() => this._ready());
    }
    _ready() {
      this.tools = new RA.Tools(this);
      this.hud = new RA.Hud(this); this.panels = new RA.Panels(this); this.inspector = new RA.Inspector(this);
      this.drive = new RA.Drive(this);
      this.startScreen = new RA.StartScreen(this);
      this.startScreen.show();
      window.addEventListener('pagehide', () => this.saveOnLeave());
      window.addEventListener('keydown', (e) => this._key(e));
      setInterval(() => { if (this.game && !this.drive.running) this.panels.render(); }, 1000);
      setInterval(() => { if (document.hidden && this.drive.running && this.drive.wait) this.drive.frame(0); }, 1000); // 別のタブを見ている間も、運転前の読み込みは進める
      let last = performance.now();
      // どこかでエラーが起きても、次のコマは必ず続ける(止まると、運転前の読み込みも進まなくなる)
      const frame = (now) => { requestAnimationFrame(frame); try { step(now); } catch (e) { if (this._told !== e.message) { this._told = e.message; console.error(e); } } };
      const step = (now) => {
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (this.drive.running) return this.drive.frame(dt); // 運転中は地図側を止める
        if (this.game) { RA.advance(this.game, dt * RA.balance.speeds[this.speed]); this.hud.tick(); }
        this.trains.draw(this.game);
      };
      requestAnimationFrame(frame);
      const demo = new URLSearchParams(location.search).get('demo'); // 確認用: ?demo=tokyo で路線つきで開始
      if (demo) this._demo(demo);
    }
    start(game) {
      this.demand = new RA.Demand(game.city);
      this.game = game; this.selection = null; this.speed = 1;
      game.events.on('changed', (op) => this._changed(op));
      game.events.on('notice', (t) => this.toast(t));
      game.events.on('day', () => { this.save(false); });
      document.getElementById('start').hidden = true;
      document.getElementById('game').hidden = false;
      this.view.map.jumpTo({ center: [game.city.lon, game.city.lat], zoom: game.city.zoom });
      this.view._stay = true; this.tools.set('select'); this.view._stay = false; // 描き直しは、次の1回にまとめる
      this._changed();
    }
    exit() {
      this.save(false);
      this.tools.cancel(); this.game = null;
      this.view.render({ lines: [], stations: [] }); this.view.setDemand(null, 'none');
      document.getElementById('game').hidden = true;
      this.startScreen.show();
    }
    // 操作の入口。成功したら true
    do(op, args) {
      const err = this.game.do(op, args);
      if (err) this.toast(err); else if (this.game.editNote) { this.toast(this.game.editNote); this.game.editNote = ''; }
      return !err;
    }
    construct() { if (this.do('construct')) this.toast('開業しました'); }
    history(dir) { const t = this.tools; if (dir === 'undo' && t.tool === 'track' && t.pieces.length) return t.back(); t.cancel(); this.game[dir](); }
    // 旅客の計算。大きい路線網では画面を止めずに進め、終わるまでは前の結果を使う。calc = 終わったら解決する約束, g.calc = 進み具合(0〜1。計算中でなければ null)
    _calculate(op) {
      const g = this.game; if (g.result && !g.calc && RA.looksOnly.has(op) && op !== 'fare') return; const my = this._calcNo = (this._calcNo || 0) + 1; if (!RA.isBig(g)) { g.calc = null; g.result = RA.assign(g, this.demand); this.calc = Promise.resolve(); return; }
      g.calc = 0.001; const stop = () => my !== this._calcNo || this.game !== g; this.calc = new Promise((ok) => setTimeout(ok, 30)).then(() => RA.assignSlowly(g, this.demand, stop, (v) => { g.calc = v; })).then((r) => { if (!r) return stop() && this.game === g ? this.calc : undefined; g.result = r; g.calc = null; this.hud.render(); this.panels.render(); this.inspector.render(); });
    }
    _changed(op) {
      const g = this.game;
      this._calculate(op);
      const s = this.selection;
      if (s && s.type === 'tracks') { s.keys = s.keys.filter((k) => g.edges[k]); s.stations = s.stations.filter((x) => g.station(x)); if (s.rails) for (const k in s.rails) { const n = g.edges[k] ? RA.railCount(g.edges[k]) : 0; s.rails[k] = s.rails[k].filter((i) => i < n); if (!s.rails[k].length) delete s.rails[k]; } if (!s.keys.length && !s.stations.length) this.selection = null; }
      else if (s && !(s.type === 'line' ? g.line(s.id) : s.type === 'hall' ? g.halls.some((h) => h.id === s.id) : s.type === 'group' ? g.groups.some((q) => q.id === s.id) : g.station(s.id))) this.selection = null; if (this.tools && ['stops', 'via'].includes(this.tools.tool) && !g.line(this.tools.lineId)) this.tools.set('select');
      this.refresh();
    }
    refresh() {
      if (!this.game) return;
      this.view.render(this.game, this.selection);
      this.hud.render(); this.panels.render(); this.inspector.render();
    }
    select(sel, fly) {
      this.selection = sel;
      if (sel && (sel.type === 'track' || (sel.edge && sel.type !== 'line'))) sel = { type: 'tracks', keys: [sel.edge], stations: [] };
      if (this.selection !== sel) this.selection = sel; if (fly && sel && ['station', 'line'].includes(sel.type)) {
        const s = this.game.station(sel.type === 'station' ? sel.id : this.game.line(sel.id).stops[0]);
        this.view.map.easeTo({ center: [s.lon, s.lat] });
      }
      this.refresh(); this.inspector.render(true);
    }
    setSpeed(i) { this.speed = i; this.hud.render(); }
    uniqueName(base) {
      const used = new Set(this.game.stations.map((s) => s.name));
      if (!base) base = '駅';
      let n = base;
      for (let i = 2; used.has(n); i++) n = base + i;
      return n;
    }
    // 画面を閉じる・開き直すときも保存する(見本の表示中と、路線がないときはしない)
    saveOnLeave() { if (this.game && (this.game.lines.length || RA.saves.list().some((s) => s.id === this.game.id)) && !/[?&]demo=/.test(location.search)) RA.saves.put(this.game); }
    save(say) {
      const ok = RA.saves.put(this.game);
      if (!ok) this.toast('保存できませんでした。ファイルに書き出してください'); else if (say) this.toast('保存しました');
    }
    toast(text) {
      const el = document.getElementById('toast');
      el.textContent = text; el.classList.add('show');
      clearTimeout(this._toast); this._toast = setTimeout(() => el.classList.remove('show'), 2600);
    }
    _key(e) {
      if (!this.game || this.drive.running || this.drive.loading || document.querySelector("dialog[open]") || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') { e.preventDefault(); this.history(e.shiftKey ? 'redo' : 'undo'); }
        if (k === 'y') { e.preventDefault(); this.history('redo'); }
        if (k === 's') { e.preventDefault(); this.save(true); }
        if (k === 'k' || k === 'f') { e.preventDefault(); this._find(); }
        return;
      }
      if (e.key === 'CapsLock') { this.tools.track.keep = e.getModifierState('CapsLock'); return this.hud.render(); }
      if (e.shiftKey && this.tools.tool === 'track' && /^Digit[1-7]$/.test(e.code)) { this.tools.track.level = 4 - +e.code[5]; return this.hud.render(); }
      if (k === 'escape') { if (this.tools.tool === 'select') this.select(null); else if (this.tools.tool === 'track' && this.tools.from) RA.toolModes.track.stop(this.tools); else if (this.tools.place) RA.toolModes.station.right(this.tools); else if (this.tools.tool === 'stops') this.tools.finish(); else this.tools.set('select'); }
      else if (k === 'enter' && e.target.tagName !== 'BUTTON') this.tools.finish();
      else if (k === ' ') { e.preventDefault(); if (this.speed) { this._resume = this.speed; this.setSpeed(0); } else this.setSpeed(this._resume || 1); }
      else if (k >= '1' && k <= '4') this.setSpeed(+k);
      else if (k === ',' || k === '.') this.setSpeed(RA.clamp(this.speed + (k === '.' ? 1 : -1), 0, 4));
      else if ({ t: 1, p: 1, v: 1, b: 1, x: 1 }[k]) this.tools.toggle({ t: 'track', p: 'station', v: 'range', b: 'range', x: 'erase' }[k]);
      else if (k === 'n' || k === 'l') RA.newLine(this);
      else if (k === 's') { const s = this.selection; if (this.tools.tool === 'stops') this.tools.finish(); else if (s && s.type === 'line') this.tools.set('stops', { lineId: s.id }); else this.toast('停車駅を編集する路線を、先に選んでください'); }
      else if (k === 'e') { if (this.selection && this.selection.type === 'tracks') RA.tracksInput(this, { dataset: { e: 'off' } }, false); }
      else if (k === 'd') this.hud.demand(); else if (k === 'r') { const n = document.querySelector('#inspector [data-f=name]'); if (n) { e.preventDefault(); n.focus(); n.select(); } }
      else if (k === '/') { e.preventDefault(); this._find(); } else if (k === '?' || k === 'f1') { e.preventDefault(); RA.keysDialog(); } else if (k === 'm') RA.openNetmap(this); else if (k === 'h' || k === 'f2') RA.hideUi(!document.getElementById('game').classList.contains('bare'));
      else if (k === 'backspace' && this.tools.back()) e.preventDefault();
      else if ((k === 'pageup' || k === 'pagedown') && this.tools.tool === 'track') { e.preventDefault(); this.tools.track.level = RA.clamp(this.tools.track.level + (k === 'pageup' ? 1 : -1), -3, 3); this.hud.render(); }
      else if ((k === 'delete' || k === 'backspace') && this.selection) { const s = this.selection; if (s.type === 'tracks') RA.dropSelection(this); else if (s.type === 'hall') this.do('dropHall', { id: s.id }); else if (s.type === 'line' || s.type === 'station') { if (this.game.station(s.id) && s.type === 'station' && this.game.station(s.id).node) this.do('dropTracks', { keys: [], stations: [s.id] }); else this.do(s.type === 'line' ? 'removeLine' : 'removeStation', { id: s.id }); } }
    }
    _find() { if (this.tools.tool === 'line' || this.tools.tool === 'stops') return; this.panels.tab = 'stations'; this.panels.render(true); const f = document.getElementById('find'); if (f) f.focus(); else this.toast('まだ駅がありません'); }
    _demo(cityId) {
      const city = RA.cities.find((c) => c.id === cityId) || RA.cities[0];
      this.start(RA.Game.create(city, 'sandbox'));
      const ids = city.centres.map(([name, lon, lat]) => { this.do('addStation', { name, lon, lat }); return this.game.lastAdded; });
      const add = (idx, mode, level = "elevated") => this.do('addLine', { stops: idx.map((i) => ids[i]), mode, level });
      if (city.demo) add(city.demo.stops, city.demo.mode, city.demo.level);
      else {
        add([3, 1, 2, 5, 0, 4, 3], 'rail'); add([8, 1, 0, 7], 'metro'); add([6, 4, 0], 'metro');
      }
      this.game.time = 8 * 60; this.construct();
      if (!city.demo) add([5, 0, 2], "tram");
      this.select({ type: "line", id: this.game.lines[0].id });
      const q = new URLSearchParams(location.search); // &drive=路線番号 で運転も開始(確認用)
      if (q.has("drive")) { this.drive.start(this.game.lines[+q.get("drive")], { reverse: false, from: +q.get("from") || 0, time: q.get("time") || "day", weather: q.get("weather") || "clear", leader: false, auto: true }).then(() => this.drive.view.setCamera(+q.get("cam") || 0)); }
    }
  };
  window.addEventListener('DOMContentLoaded', () => { window.app = new RA.App(); });
})(window.RA = window.RA || {});
