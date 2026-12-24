// 地図上の道具: ふだんの状態(select: 押して選ぶ・ドラッグで地図を動かす) / 路線を作る(line)。線路・駅・選択(range)・消す などは edit.js(RA.toolModes)
(function (RA) {
  RA.Tools = class {
    constructor(app) {
      this.app = app; this.tool = 'select';
      this.mode = 'metro'; this.level = 'elevated'; this.follow = true; // follow: 今ある線路があれば、その上を通る
      this.track = RA.trackDefaults(); this.stationLen = 200; this.pieces = []; this.pts = []; this.info = '';
      app.snap = new RA.Snap(app.view); app.view.ghost = (p, o) => RA.ghost(app.view, p, o);
      this.levels = {}; this.cars = null; this.placed = []; // 新しい路線の、区間ごとの構造・両数・この路線のために置いた駅(builder.js)
      this.path = [];        // 引いている途中の駅ID
      this.extending = null; // 延伸中の {id, atStart}
      const map = app.view.map; map.boxZoom.disable();
      map.on('click', (e) => { if (app.game) this._click(e); });
      map.on('dblclick', (e) => { const m = this.now; if (!app.game) return; if (m) { if (m.dbl) m.dbl(this, e); return; } if (this.tool === 'select') return this._double(e); this.finish(); });
      map.on("contextmenu", (e) => { if (app.game && !this._rightDown) this._right(e); }); this._panByRight(map);
      const flip = (e) => { if (e.key !== 'Control' || !app.game || this.tool !== 'track') return; this.flip = e.type === 'keydown'; if (this._last) this.now.move(this, this._last); }; addEventListener('keydown', flip); addEventListener('keyup', flip); addEventListener('blur', () => { this.flip = false; });
      map.on('mousemove', (e) => { if (app.game) this._move(e); });
      map.on('mousedown', (e) => { if (app.game && (!e.originalEvent || !e.originalEvent.button)) this._down(e); });
      map.on('mouseup', (e) => { if (app.game && (!e.originalEvent || !e.originalEvent.button)) this._up(e); });
    }
    // 右クリック: 引いている途中なら1つ戻す。何もなければ道具をしまう
    _right(e) {
      const { app } = this, m = this.now; if (m) { if (m.right) m.right(this, e); else this.set('select'); return; }
      if (this.tool === 'line') { if (!this.back()) { const id = this.extending && this.extending.id; this.set('select'); if (id) app.select({ type: 'line', id }); } return; }
      const v = app.view.pick(e.point, true); if (v && v.type === "via") app.do("dropVia", { key: v.key, index: v.index }); if (v && v.type === 'corner' && !v.mid) { const h = app.game.halls.find((x) => x.id === v.hall); app.do('setHall', { id: h.id, pts: h.pts.filter((_, i) => i !== v.index) }); }
    }
    // 右ドラッグ: どの道具のときも地図を動かす。動かさずに離したら右クリック
    _panByRight(map) {
      map.getCanvasContainer().addEventListener('mousedown', (e) => {
        if (e.button !== 2 || !this.app.game) return; this._rightDown = true; let x = e.clientX, y = e.clientY, moved = false; const x0 = x, y0 = y;
        const move = (q) => { if (!moved && Math.hypot(q.clientX - x0, q.clientY - y0) < 5) return; moved = true; map.panBy([x - q.clientX, y - q.clientY], { duration: 0 }); x = q.clientX; y = q.clientY; };
        const up = (q) => {
          if (q.type === 'mouseup' && q.button !== 2) return; removeEventListener('mousemove', move); removeEventListener('mouseup', up); removeEventListener('blur', up); setTimeout(() => { this._rightDown = false; }, 60);
          if (moved || q.type === 'blur' || !this.app.game) return; const b = map.getCanvas().getBoundingClientRect(), point = new maplibregl.Point(q.clientX - b.left, q.clientY - b.top); this._right({ point, lngLat: map.unproject(point), originalEvent: q });
        };
        addEventListener('mousemove', move); addEventListener('mouseup', up); addEventListener('blur', up);
      });
    }
    get now() { return RA.toolModes[this.tool]; }
    set(tool, more = {}) {
      this.cancel(); Object.assign(this, more);
      this.tool = tool;
      this.app.view.map.getCanvas().style.cursor = tool === 'select' ? '' : 'crosshair'; this.app.view.show.levels = tool === 'track' || tool === 'erase' || tool === 'range' || tool === 'via' || !!this.app.view.show.levelsAlways;
      this.app.refresh();
    }
    toggle(tool) { this.set(this.tool === tool ? 'select' : tool); } // もう一度押すと、道具をしまう
    extend(id, atStart) { this.set('line'); this.extending = { id, atStart }; this.app.refresh(); }
    cancel() { const m = this.now; if (this.app.game && m && m.leave) m.leave(this); this.path = []; this.levels = {}; this.placed = []; this.extending = null; this._drag = null; if (this.app.game) this.app.view.draft([]); }
    // 地図を動かしている間の案内だけを書き換える
    say(bad) { const h = document.getElementById('hint'); if (h) { h.textContent = this.hint; h.classList.toggle('bad', !!bad); } }
    get hint() {
      if (this.now) return this.now.hint(this);
      if (this.tool === "select" && this.app.selection && ["line", "tracks"].includes(this.app.selection.type)) return "線路をドラッグで曲げる。黄色い点は右クリックで削除";
      if (this.tool === 'select' && this.app.selection && this.app.selection.type === 'hall') return '角をドラッグで動かす。白い点で角を足す。右クリックで角を消す';
      if (this.tool !== 'line') return '';
      if (this.extending) return '延ばす先の駅か地図を押す。Enter か右クリックで終わり';
      return this.path.length ? '次の駅を押す。もう一度押すと外れる。右クリックで1つ戻す、始発駅で環状線、Enter で完成' : '始発駅を押す(何もない所なら駅も作る)';
    }
    _place(e) {
      const pos = { lon: e.lngLat.lng, lat: e.lngLat.lat }, name = this.app.uniqueName(this.app.snap.stations(pos, 0.3).map((x) => x.name.replace(/駅$/, ''))[0] || this.app.view.placeName(e.point) || this.app.demand.nearestName(pos));
      if (!this.app.do('addStation', { ...pos, name })) return null;
      return this.app.game.lastAdded;
    }
    _click(e) {
      if (this._dragged) { this._dragged = false; return; }
      if (this.now) return this.now.click && this.now.click(this, e);
      const hit = this.app.view.pick(e.point), sel = this.app.selection;
      if (this.tool === 'select') { // 選んである路線の線路をもう一度押すと、その区間を選ぶ。Shift で足していく
        if (e.originalEvent.detail > 1) return; const key = hit && hit.edge; if (key && e.originalEvent.shiftKey) { const s = sel && sel.type === 'tracks' ? sel : { keys: [], stations: [] }; return RA.pickTracks(this.app, s.keys.includes(key) ? s.keys.filter((k) => k !== key) : [...s.keys, key], s.stations); }
        if (hit && (hit.type === 'track' || (hit.type === 'line' && sel && sel.type === 'line' && sel.id === hit.id))) return RA.pickTracks(this.app, [key]); return this.app.select(hit);
      }
      const existing = hit && hit.type === 'station' ? hit.id : null;
      // 路線を引く
      if (e.originalEvent.detail > 1) return; // ダブルクリックの2打目
      if (existing && this.app.game.station(existing).node) return this.app.toast('分岐点には停まれません。「駅を置く」で駅にできます');
      const id = existing || this._place(e);
      if (id === null) return; if (!existing) this.placed.push(id);
      if (this.extending) { if (this.app.do('appendStop', { ...this.extending, station: id, follow: this.follow })) this.app.refresh(); return; }
      if (this.path[this.path.length - 1] === id) return this.dropStop(id);
      const closes = id === this.path[0] && this.path.length > 2;
      if (this.path.includes(id) && !closes) return this.dropStop(id);
      this.path.push(id);
      if (closes || (e.originalEvent.shiftKey && this.path.length > 1)) return this.finish();
      this.app.refresh();
    }
    _double(e) { // 線路のダブルクリック: 設計中なら曲げるための点を足す。開業した線路は分岐点までまとめて選ぶ
      const g = this.app.game, h = this.app.view.pick(e.point, true); if (!h || !h.edge) return; if (g.locked(g.edges[h.edge])) return RA.pickTracks(this.app, RA.trackRun(g, h.edge));
      if (this.app.do('addVia', { key: h.edge, index: this._segment(h.edge, e.point), lon: e.lngLat.lng, lat: e.lngLat.lat })) RA.pickTracks(this.app, [h.edge]);
    }
    // 作っている路線から駅を外す。この路線のために置いた駅なら、地図からも消す
    dropStop(id) {
      const g = this.app.game; this.path = this.path.filter((x) => x !== id); this.app.view.draft(this.path.map((x) => g.station(x)));
      if (this.placed.includes(id) && !g.lines.some((l) => l.stops.includes(id)) && !RA.edgesAt(g, id).length) { this.placed = this.placed.filter((x) => x !== id); g.do('removeStation', { id }); } else this.app.refresh();
    }
    finish() {
      if (this.now) return this.now.enter && this.now.enter(this);
      if (this.tool !== 'line') return;
      if (this.extending) return this.set('select');
      const a = this.newLine; if (a.stops.length < 2 || !this.app.do('addLine', a)) return this.app.refresh();
      const id = this.app.game.lastAdded; this.set('select'); this.app.select({ type: 'line', id });
    }
    get newLine() { const stops = this.path.filter((id) => this.app.game.station(id)), mode = this.follow && stops.length > 1 ? RA.modeFor(this.app.game, stops, this.mode) : this.mode; return { stops, mode, level: this.level, follow: this.follow, levels: this.levels, ...(this.cars ? { cars: this.cars } : {}) }; }
    // 新しい路線をやめる。このために置いた駅も片づける
    discard() { const ids = this.placed.filter((id) => this.app.game.station(id) && !this.app.game.lines.some((l) => l.stops.includes(id)) && !RA.edgesAt(this.app.game, id).length); this.set('select'); for (const id of ids) this.app.game.do('removeStation', { id }); }
    // 1つ戻す(Backspace)。引いている途中でなければ false
    back() { if (this.now) return this.now.back ? this.now.back(this) : false; if (this.tool === 'line' && this.path.length) { this.dropStop(this.path[this.path.length - 1]); return true; } return false; }
    _move(e) {
      const here = { lon: e.lngLat.lng, lat: e.lngLat.lat }, g = this.app.game;
      if (this._drag) { this._dragged = true; this._drag.to = here; return this.app.view.draft(this._drag.type === "station" ? [g.station(this._drag.id), here] : this._drag.type === 'corner' ? this._corner(here).map(([lon, lat]) => ({ lon, lat })) : this._bend(here)); }
      this._last = e; if (this.box) return RA.toolModes.range.move(this, e);
      if (this.now) { if (this.now.move) this.now.move(this, e); return; }
      const st = (id) => g.station(id);
      if (this.extending) {
        const l = g.line(this.extending.id);
        if (l) this.app.view.draft([st(this.extending.atStart ? l.stops[0] : l.stops[l.stops.length - 1]), here]);
      } else if (this.path.length) this.app.view.draft([...this.path.map(st).filter(Boolean), here]);
      else if (this.tool === 'select' && this.app.view.show.marks) { const f = this.app.view.map.queryRenderedFeatures(e.point, { layers: ['marks'] })[0]; this.app.view.map.getCanvas().title = f ? f.properties.text : ''; }
    }
    _down(e) { // 駅・分岐点・駅舎の角と、選んだ路線の線路はドラッグで動かせる
      this._dragged = false;
      if (this.now) { if (this.now.down && this.now.down(this, e)) this._dragged = false; return; }
      if (this.tool !== 'select') return;
      if (e.originalEvent.shiftKey) return void RA.toolModes.range.down(this, e); // Shift+ドラッグ: 道具を替えずに囲んで選ぶ
      const g = this.app.game, hit = this.app.view.pick(e.point, true), sel = this.app.selection;
      if (!hit || hit.type === 'hall') return;
      if (hit.type === 'corner') { e.preventDefault(); this._drag = { ...hit }; return; }
      if (hit.type === "station" ? g.locked(g.station(hit.id)) : (hit.type === "line" && !(sel && sel.type === "line" && sel.id === hit.id) && !(sel && sel.type === 'tracks' && sel.keys.includes(hit.edge))) || (hit.type === 'track' && !(sel && sel.type === 'tracks' && sel.keys.includes(hit.edge)))) return;
      if (hit.type !== "station" && g.locked(g.edges[hit.type === "via" ? hit.key : hit.edge])) return;
      e.preventDefault();
      this._drag = { ...hit };
      if (hit.edge) { // 線路の途中をつかんだ: どの点の間かを調べて経由点を足す
        this._drag.index = this._segment(hit.edge, e.point); this._drag.key = hit.edge;
      }
    }
    // 画面の位置 p が、線路のどの点の間にあるか
    _segment(key, p) {
      const c = this._controls(key).map((q) => this.app.view.map.project(q)); let bd = Infinity, index = 0;
      for (let i = 1; i < c.length; i++) {
        const a = c[i - 1], b = c[i], dx = b.x - a.x, dy = b.y - a.y, t = RA.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
        if (d < bd) { bd = d; index = i - 1; }
      }
      return index;
    }
    _controls(key) { const g = this.app.game, k = RA.parseEdge(key), A = g.station(k.a), B = g.station(k.b); return [[A.lon, A.lat], ...(g.edges[key].via || []), [B.lon, B.lat]]; }
    _bend(to) { const d = this._drag, c = this._controls(d.key); c.splice(d.index + 1, d.type === "via" ? 1 : 0, [to.lon, to.lat]); return c.map(([lon, lat]) => ({ lon, lat })); }
    _corner(to) { const d = this._drag, P = [...this.app.game.halls.find((x) => x.id === d.hall).pts]; P.splice(d.index, d.mid ? 0 : 1, [to.lon, to.lat]); return P; }
    _up(e) {
      if (this.box && !this.now) return RA.toolModes.range.up(this, e);
      if (this.now) { if (this.now.up) { const placing = !!this.place; this.now.up(this, e); if (placing) this._dragged = true; } return; }
      const d = this._drag; this._drag = null;
      if (!d) return;
      this.app.view.draft([]);
      if (!d.to) return;
      if (d.type === 'corner') { this._drag = d; const pts = this._corner(d.to); this._drag = null; return void this.app.do('setHall', { id: d.hall, pts }); }
      if (d.type === "station") this.app.do("moveStation", { id: d.id, ...d.to });
      else this.app.do(d.type === "via" ? "moveVia" : "addVia", { key: d.key, index: d.index, ...d.to });
    }
  };
})(window.RA = window.RA || {});
