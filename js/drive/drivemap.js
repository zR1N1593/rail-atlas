// 運転中の地図: 自分の列車の位置を、隅の小さい地図か全画面の地図で見る。路線図と同じ地図を使う。見た目は style.css の #d-map
(function (RA) {
  const OWN = RA.mapSources, fc = (features) => ({ type: 'FeatureCollection', features }), line = (coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
  // 列車が今いる範囲の線(先頭 → 最後尾)。off = 横のずれ
  RA.trainShape = function (route, s, length, dir = 1, off = () => 0) {
    const out = [], n = Math.max(1, Math.ceil(length / 20));
    for (let i = 0; i <= n; i++) { const q = RA.clamp(s - dir * length * i / n, 0, route.length), o = off(q); if (o === null) return null; out.push(route.proj.toLonLat(route.at(q, o))); }
    return out;
  };
  RA.DriveMap = class {
    // mode: 0=なし, 1=小さい地図, 2=全画面
    constructor(parent, app, sim, line, others = () => []) {
      Object.assign(this, { app, sim, line, others, mode: 0, follow: true, zoom: [0, 13.2, 14], at: 0 });
      const el = this.el = document.createElement('div'); el.id = 'd-map'; el.hidden = true;
      el.innerHTML = '<div class="m-view"></div><button class="m-open" data-m="full" aria-label="地図を全画面にする"></button><div class="m-ctl"><button data-m="in" aria-label="拡大">＋</button><button data-m="out" aria-label="縮小">−</button><button data-m="me">現在地</button><button data-m="all">路線全体</button><button data-m="small">小さく</button><button data-m="off">閉じる</button></div>';
      parent.querySelector('canvas').after(el);
      el.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; e.stopPropagation(); b.blur(); this.act(b.dataset.m); });
    }
    act(k) {
      if (k === 'full') return this.set(2); if (k === 'small') return this.set(1); if (k === 'off') return this.set(0); if (!this.map) return;
      if (k === 'in' || k === 'out') { const z = this.map.getZoom() + (k === 'in' ? 1 : -1); if (this.follow) { this.zoom[2] = z; this.at = 0; } else this.map.easeTo({ zoom: z, duration: 200 }); }
      else if (k === 'me') { this.follow = true; this.zoom[2] = Math.max(this.map.getZoom(), 13); this.at = 0; }
      else if (k === 'all') { this.follow = false; this.map.fitBounds(this.bounds, { padding: { top: 90, bottom: 90, left: 240, right: 90 }, duration: 400, maxZoom: 14 }); }
    }
    next() { this.set((this.mode + 1) % 3); }
    set(mode) {
      this.mode = mode; const el = this.el; el.hidden = !mode; el.className = mode === 2 ? 'full' : 'small'; this.follow = true; this.at = 0; this.placed = false;
      if (!mode) return; if (!this.map) this._make();
      const m = this.map; for (const h of ['dragPan', 'scrollZoom', 'touchZoomRotate']) m[h][mode === 2 ? 'enable' : 'disable'](); m.touchZoomRotate.disableRotation(); m.resize(); this.update();
    }
    _make() { // 路線図の背景だけを借り、路線と列車を重ねる
      const base = this.app.view.map.getStyle(), r = this.sim.route, g = this.app.game, style = { ...base, sources: {}, layers: base.layers.filter((l) => !OWN.includes(l.source)).map((l) => (this.app.view.plainPaint[l.id] ? { ...l, paint: this.app.view.plainPaint[l.id] } : l)) }; // 運転中の地図は、元の色のまま
      for (const k in base.sources) if (!OWN.includes(k)) style.sources[k] = base.sources[k];
      const track = []; for (let i = 0; i < r.pts.length; i += 4) track.push(r.proj.toLonLat(r.pts[i])); track.push(r.proj.toLonLat(r.pts[r.pts.length - 1]));
      const paths = this.app.view.paths, other = g.lines.filter((l) => l.id !== this.line.id).flatMap((l) => Object.entries(paths).filter(([k]) => k.startsWith(l.id + ':')).map(([, c]) => line(c, { color: l.color })));
      const mine = new Set(r.all.map((x) => x.id)), stop = (name, coordinates, kind) => ({ type: 'Feature', properties: { name, kind }, geometry: { type: 'Point', coordinates } });
      const S = [...g.stations.filter((x) => !x.node && !mine.has(x.id)).map((x) => stop(x.name, [x.lon, x.lat], 'other')), ...r.all.filter((x) => !x.node).map((x) => stop(x.name, r.proj.toLonLat(r.at(x.c)), x.pass ? 'pass' : 'stop'))];
      const src = (data) => ({ type: 'geojson', data }), round = { 'line-cap': 'round', 'line-join': 'round' }, kind = (a, b, c) => ['match', ['get', 'kind'], 'stop', a, 'pass', b, c];
      Object.assign(style.sources, { m_other: src(fc(other)), m_track: src(line(track)), m_stops: src(fc(S)), m_trains: src(fc([])) });
      style.layers.push({ id: 'm_other', type: 'line', source: 'm_other', layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-opacity': 0.55 } },
        { id: 'm_halo', type: 'line', source: 'm_track', layout: round, paint: { 'line-color': '#fff', 'line-width': 9 } }, { id: 'm_track', type: 'line', source: 'm_track', layout: round, paint: { 'line-color': this.line.color, 'line-width': 5.5 } },
        { id: 'm_stops', type: 'circle', source: 'm_stops', paint: { 'circle-radius': kind(5.5, 3.5, 3), 'circle-color': '#fff', 'circle-stroke-width': kind(2.5, 1.5, 1), 'circle-stroke-color': kind('#17232e', '#17232e', '#7d8a94') } },
        { id: 'm_trains', type: 'line', source: 'm_trains', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#17232e', 'line-width': 9 } }, { id: 'm_trains2', type: 'line', source: 'm_trains', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 6 } });
      if (style.glyphs) style.layers.push({ id: 'm_names', type: 'symbol', source: 'm_stops', filter: ['!=', ['get', 'kind'], 'other'], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-optional': true }, paint: { 'text-color': '#17232e', 'text-halo-color': '#fff', 'text-halo-width': 1.8 } });
      const m = this.map = new maplibregl.Map({ container: this.el.querySelector('.m-view'), style, center: track[0], zoom: 13, attributionControl: false, dragRotate: false, pitchWithRotate: false, keyboard: false, doubleClickZoom: false, fadeDuration: 0 });
      this.bounds = track.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(track[0], track[0]));
      const pin = document.createElement('div'); pin.className = 'm-me'; pin.innerHTML = '<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><circle cx="20" cy="20" r="13" fill="#17232e" stroke="#fff" stroke-width="3"/><path d="M20 10l7 17-7-4-7 4z" fill="#ffb02e"/></svg>';
      this.pin = new maplibregl.Marker({ element: pin, rotationAlignment: 'map' }).setLngLat(track[0]).addTo(m);
      m.on('dragstart', () => { this.follow = false; }); m.on('wheel', () => { this.wheel = performance.now(); }); m.on('zoomend', () => { if (this.mode === 2 && this.follow && performance.now() - (this.wheel || 0) < 1500) this.zoom[2] = m.getZoom(); });
      m.on('error', () => { /* 背景が取れなくても、路線と列車は出す */ });
    }
    _trains() {
      const { sim } = this, r = sim.route, out = [], add = (route, t, color) => { if (!t.active) return; const c = RA.trainShape(route, t.s, t.length, t.dir, (q) => route.lane(q, t.dir)); if (c) out.push(line(c, { color })); };
      for (const n of this.others()) for (const t of n.trains) add(n.route, t, '#dfe5e9');
      for (const t of sim.traffic) add(r, t, '#ffffff'); if (sim.leader) add(r, sim.leader, '#ffffff');
      out.push(line(RA.trainShape(r, sim.train.s, sim.train.length), { color: '#ffb02e' })); return fc(out);
    }
    update() { // 毎コマ呼ばれる。地図の描き直しは重いので、小さい地図では矢印だけを動かし、端に寄ったら地図をずらす
      if (!this.mode || !this.map) return; const now = performance.now(); if (now - this.at < (this.mode === 2 ? 50 : 125)) return; this.at = now;
      const { sim, map } = this, p = sim.route.at(sim.train.s), at = sim.route.proj.toLonLat(p), wheel = now - (this.wheel || 0) < 400; this.pin.setLngLat(at).setRotation(p.h * 180 / Math.PI);
      const small = this.mode === 1, el = this.el, off = () => { const q = map.project(at); return Math.abs(q.x / el.clientWidth - 0.5) > 0.22 || Math.abs(q.y / el.clientHeight - 0.5) > 0.22; };
      if (this.follow && !wheel && (!small || !this.placed || off())) { map.jumpTo({ center: at, zoom: this.zoom[this.mode] }); this.placed = true; }
      if (now - (this.drawn || 0) > (small ? 1000 : 250)) { const s = map.getSource('m_trains'); if (s) { s.setData(this._trains()); this.drawn = now; } }
      this.el.querySelector('[data-m=me]').className = this.follow ? 'on' : '';
    }
    close() { if (this.map) { this.map.remove(); this.map = null; } this.el.remove(); }
  };
})(window.RA = window.RA || {});
