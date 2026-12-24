// 地図上の道具: 選択 / 路線を引く。線路を引く・駅を置く・範囲で選ぶ・消す などは edit.js(RA.toolModes)
(function (RA) {
  RA.Tools = class {
    constructor(app) {
      this.app = app; this.tool = 'select';
      this.mode = 'metro'; this.level = 'elevated'; this.follow = true; // follow: 今ある線路があれば、その上を通る
      this.track = RA.trackDefaults(); this.stationLen = 200; this.pieces = []; this.pts = []; this.info = '';
      app.snap = new RA.Snap(app.view); app.view.ghost = (p, o) => RA.ghost(app.view, p, o);
      this.path = [];        // 引いている途中の駅ID
      this.extending = null; // 延伸中の {id, atStart}
      const map = app.view.map; map.boxZoom.disable();
      map.on('click', (e) => { if (app.game) this._click(e); });
      map.on('dblclick', (e) => { const m = this.now; if (!app.game) return; if (m) { if (m.dbl) m.dbl(this, e); return; } if (this.tool === 'select') return this._double(e); this.finish(); });
      map.on("contextmenu", (e) => { if (!app.game) return; const m = this.now; if (m) { if (m.right) m.right(this, e); return; } if (this.tool !== 'select') return; const v = app.view.pick(e.point, true); if (v && v.type === "via") app.do("dropVia", { key: v.key, index: v.index }); if (v && v.type === 'corner' && !v.mid) { const h = app.game.halls.find((x) => x.id === v.hall); app.do('setHall', { id: h.id, pts: h.pts.filter((_, i) => i !== v.index) }); } });
      map.on('mousemove', (e) => { if (app.game) this._move(e); });
      map.on('mousedown', (e) => { if (app.game && (!e.originalEvent || !e.originalEvent.button)) this._down(e); });
      map.on('mouseup', (e) => { if (app.game) this._up(e); });
    }
    get now() { return RA.toolModes[this.tool]; }
    set(tool, more = {}) {
      this.cancel(); Object.assign(this, more);
      this.tool = tool;
      this.app.view.map.getCanvas().style.cursor = tool === 'select' ? '' : 'crosshair'; this.app.view.show.levels = tool === 'track' || tool === 'erase' || tool === 'range' || tool === 'via' || !!this.app.view.show.levelsAlways;
      this.app.refresh();
    }
    extend(id, atStart) { this.set('line'); this.extending = { id, atStart }; this.app.refresh(); }
    cancel() { const m = this.now; if (this.app.game && m && m.leave) m.leave(this); this.path = []; this.extending = null; this._drag = null; if (this.app.game) this.app.view.draft([]); }
    // 地図を動かしている間の案内だけを書き換える
    say(bad) { const h = document.getElementById('hint'); if (h) { h.textContent = this.hint; h.classList.toggle('bad', !!bad); } }
    get hint() {
      if (this.now) return this.now.hint(this);
      if (this.tool === "select" && this.app.selection && ["line", "tracks"].includes(this.app.selection.type)) return "線路をドラッグで曲げる。黄色い点は右クリックで削除";
      if (this.tool === 'select' && this.app.selection && this.app.selection.type === 'hall') return '角をドラッグで動かす。白い点で角を足す。右クリックで角を消す';
      if (this.tool !== 'line') return '';
      if (this.extending) return '延ばす先の駅か地図をクリック。Esc で終了';
      return this.path.length ? '次の駅をクリック。ダブルクリックか Enter で完成、始発駅で環状線' : '始発駅をクリック(何もない場所なら駅も作ります)';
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
      if (id === null) return;
      if (this.extending) { if (this.app.do('appendStop', { ...this.extending, station: id, follow: this.follow })) this.app.refresh(); return; }
      if (this.path[this.path.length - 1] === id) return;
      const closes = id === this.path[0] && this.path.length > 2;
      if (this.path.includes(id) && !closes) return this.app.toast('この駅はすでに含まれています');
      this.path.push(id);
      if (closes) return this.finish();
      this.app.refresh();
    }
    _double(e) { // 線路のダブルクリック: 分岐点までまとめて選ぶ
      const h = this.app.view.pick(e.point); if (h && h.edge) RA.pickTracks(this.app, RA.trackRun(this.app.game, h.edge));
    }
    finish() {
      if (this.now) return this.now.enter && this.now.enter(this);
      if (this.tool !== 'line') return;
      if (this.extending) return this.set('select');
      const stops = this.path.filter((id) => this.app.game.station(id));
      this.cancel();
      if (stops.length > 1 && this.app.do('addLine', { stops, mode: this.follow ? RA.modeFor(this.app.game, stops, this.mode) : this.mode, level: this.level, follow: this.follow })) this.app.select({ type: 'line', id: this.app.game.lastAdded });
      else this.app.refresh();
    }
    // 1つ戻す(Backspace)。引いている途中でなければ false
    back() { if (this.now) return this.now.back ? this.now.back(this) : false; if (this.tool === 'line' && this.path.length) { this.path.pop(); this.app.view.draft([]); this.app.refresh(); return true; } return false; }
    _move(e) {
      const here = { lon: e.lngLat.lng, lat: e.lngLat.lat }, g = this.app.game;
      if (this._drag) { this._dragged = true; this._drag.to = here; return this.app.view.draft(this._drag.type === "station" ? [g.station(this._drag.id), here] : this._drag.type === 'corner' ? this._corner(here).map(([lon, lat]) => ({ lon, lat })) : this._bend(here)); }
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
      const g = this.app.game, hit = this.app.view.pick(e.point, true), sel = this.app.selection;
      if (!hit || hit.type === 'hall') return; if (e.originalEvent.shiftKey) return;
      if (hit.type === 'corner') { e.preventDefault(); this._drag = { ...hit }; return; }
      if (hit.type === "station" ? g.locked(g.station(hit.id)) : (hit.type === "line" && !(sel && sel.type === "line" && sel.id === hit.id) && !(sel && sel.type === 'tracks' && sel.keys.includes(hit.edge))) || (hit.type === 'track' && !(sel && sel.type === 'tracks' && sel.keys.includes(hit.edge)))) return;
      if (hit.type !== "station" && g.locked(g.edges[hit.type === "via" ? hit.key : hit.edge])) return;
      e.preventDefault();
      this._drag = { ...hit };
      if (hit.edge) { // 線路の途中をつかんだ: どの点の間かを調べて経由点を足す
        const c = this._controls(hit.edge).map((q) => this.app.view.map.project(q)), p = e.point; let bd = Infinity;
        for (let i = 1; i < c.length; i++) {
          const a = c[i - 1], b = c[i], dx = b.x - a.x, dy = b.y - a.y, t = RA.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
          if (d < bd) { bd = d; this._drag.index = i - 1; }
        }
        this._drag.key = hit.edge;
      }
    }
    _controls(key) { const g = this.app.game, k = RA.parseEdge(key), A = g.station(k.a), B = g.station(k.b); return [[A.lon, A.lat], ...(g.edges[key].via || []), [B.lon, B.lat]]; }
    _bend(to) { const d = this._drag, c = this._controls(d.key); c.splice(d.index + 1, d.type === "via" ? 1 : 0, [to.lon, to.lat]); return c.map(([lon, lat]) => ({ lon, lat })); }
    _corner(to) { const d = this._drag, P = [...this.app.game.halls.find((x) => x.id === d.hall).pts]; P.splice(d.index, d.mid ? 0 : 1, [to.lon, to.lat]); return P; }
    _up(e) {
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
