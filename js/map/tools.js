// 地図上の道具: 選択 / 駅を置く / 路線を引く
(function (RA) {
  RA.Tools = class {
    constructor(app) {
      this.app = app; this.tool = 'select';
      this.mode = 'metro'; this.level = 'elevated';
      this.path = [];        // 引いている途中の駅ID
      this.extending = null; // 延伸中の {id, atStart}
      const map = app.view.map;
      map.on('click', (e) => { if (app.game) this._click(e); });
      map.on('dblclick', () => this.finish());
      map.on("contextmenu", (e) => { const v = app.game && this.tool === "select" && app.view.pick(e.point, true); if (v && v.type === "via") app.do("dropVia", { key: v.key, index: v.index }); });
      map.on('mousemove', (e) => { if (app.game) this._move(e); });
      map.on('mousedown', (e) => { if (app.game) this._down(e); });
      map.on('mouseup', (e) => this._up(e));
    }
    set(tool) {
      this.cancel();
      this.tool = tool;
      this.app.view.map.getCanvas().style.cursor = tool === 'select' ? '' : 'crosshair';
      this.app.refresh();
    }
    extend(id, atStart) { this.set('line'); this.extending = { id, atStart }; this.app.refresh(); }
    cancel() { this.path = []; this.extending = null; if (this.app.game) this.app.view.draft([]); }
    get hint() {
      if (this.tool === "select" && this.app.selection && this.app.selection.type === "line") return "線路をドラッグで曲げる。黄色い点は右クリックで削除";
      if (this.tool === 'station') return '地図をクリックして駅を置く';
      if (this.tool !== 'line') return '';
      if (this.extending) return '延ばす先の駅か地図をクリック。Esc で終了';
      return this.path.length ? '次の駅をクリック。ダブルクリックか Enter で完成、始発駅で環状線' : '始発駅をクリック(何もない場所なら駅も作ります)';
    }
    _place(e) {
      const name = this.app.uniqueName(this.app.view.placeName(e.point) || this.app.demand.nearestName({ lon: e.lngLat.lng, lat: e.lngLat.lat }));
      if (!this.app.do('addStation', { lon: e.lngLat.lng, lat: e.lngLat.lat, name })) return null;
      return this.app.game.lastAdded;
    }
    _click(e) {
      if (this._dragged) { this._dragged = false; return; }
      const hit = this.app.view.pick(e.point);
      if (this.tool === 'select') return this.app.select(hit);
      const existing = hit && hit.type === 'station' ? hit.id : null;
      if (this.tool === 'station') return existing ? this.app.select(hit) : this._place(e);
      // 路線を引く
      if (e.originalEvent.detail > 1) return; // ダブルクリックの2打目
      const id = existing || this._place(e);
      if (id === null) return;
      if (this.extending) { if (this.app.do('appendStop', { ...this.extending, station: id })) this.app.refresh(); return; }
      if (this.path[this.path.length - 1] === id) return;
      const closes = id === this.path[0] && this.path.length > 2;
      if (this.path.includes(id) && !closes) return this.app.toast('この駅はすでに含まれています');
      this.path.push(id);
      if (closes) return this.finish();
      this.app.refresh();
    }
    finish() {
      if (this.tool !== 'line') return;
      if (this.extending) return this.set('select');
      const stops = this.path.filter((id) => this.app.game.station(id));
      this.cancel();
      if (stops.length > 1 && this.app.do('addLine', { stops, mode: this.mode, level: this.level })) this.app.select({ type: 'line', id: this.app.game.lastAdded });
      else this.app.refresh();
    }
    _move(e) {
      const here = { lon: e.lngLat.lng, lat: e.lngLat.lat }, g = this.app.game;
      if (this._drag) { this._dragged = true; this._drag.to = here; return this.app.view.draft(this._drag.type === "station" ? [g.station(this._drag.id), here] : this._bend(here)); }
      const st = (id) => g.station(id);
      if (this.extending) {
        const l = g.line(this.extending.id);
        if (l) this.app.view.draft([st(this.extending.atStart ? l.stops[0] : l.stops[l.stops.length - 1]), here]);
      } else if (this.path.length) this.app.view.draft([...this.path.map(st).filter(Boolean), here]);
    }
    _down(e) { // 駅と、選んだ路線の線路はドラッグで動かせる
      this._dragged = false;
      if (this.tool !== 'select') return;
      const g = this.app.game, hit = this.app.view.pick(e.point, true), sel = this.app.selection;
      if (!hit) return;
      if (hit.type === "station" ? g.locked(g.station(hit.id)) : hit.type === "line" && !(sel && sel.type === "line" && sel.id === hit.id)) return;
      if (hit.type !== "station" && g.locked(g.edges[hit.type === "via" ? hit.key : hit.edge])) return;
      e.preventDefault();
      this._drag = { ...hit };
      if (hit.type === "line") { // 線路の途中をつかんだ: どの点の間かを調べて経由点を足す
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
    _up() {
      const d = this._drag; this._drag = null;
      if (!d) return;
      this.app.view.draft([]);
      if (!d.to) return;
      if (d.type === "station") this.app.do("moveStation", { id: d.id, ...d.to });
      else this.app.do(d.type === "via" ? "moveVia" : "addVia", { key: d.key, index: d.index, ...d.to });
    }
  };
})(window.RA = window.RA || {});
