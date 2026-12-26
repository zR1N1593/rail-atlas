// 地図の表示。ゲーム状態を GeoJSON に変換して MapLibre に渡すだけで、状態は変更しない。
(function (RA) {
  const STYLE = 'https://tiles.openfreemap.org/styles/positron'; // OpenStreetMap ベースの無料タイル(キー不要)
  const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  const EMPTY = { version: 8, glyphs: GLYPHS, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e9eeec' } }] };
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const point = (p, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });

  // 背景の地図を生成り色に寄せる(文字はそのまま)。元の色は、運転中の地図で使うので取っておく
  const warm = (style) => {
    const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), tone = (c) => { x.clearRect(0, 0, 1, 1); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, g, b, a] = x.getImageData(0, 0, 1, 1).data; if (!a) return c; const L = (r + g + b) / 3, k = L / 255, t = [L + 5 * k, L + 1 * k, L - 11 * k + (b - (r + g) / 2) * 0.25].map((v) => Math.round(RA.clamp(v, 0, 255))); return `rgba(${t.join()},${Math.round(a / 2.55) / 100})`; }, deep = (v) => (typeof v === 'string' ? (/^(#|rgb|hsl)/.test(v) ? tone(v) : v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, deep(w)])) : v), was = {};
    for (const l of style.layers) if (['background', 'fill', 'line'].includes(l.type) && l.paint) { was[l.id] = l.paint; l.paint = deep(l.paint); } return was;
  };

  RA.MapView = class {
    constructor(el) {
      this.map = new maplibregl.Map({ container: el, style: EMPTY, center: [60, 30], zoom: 1.6, attributionControl: false, dragRotate: false, doubleClickZoom: false });
      this.map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-left');
      this.map.touchZoomRotate.disableRotation();
      this.demandMode = 'none';
      this.offsets = {};
      this.ready = this._init();
    }
    async _init() {
      let style = EMPTY;
      try {
        const r = await fetch(STYLE, { signal: AbortSignal.timeout(8000) });
        if (!r.ok) throw new Error(r.status);
        style = await r.json();
      } catch (e) { this.offline = true; } // 地図が取れなくても無地の背景で遊べる
      this.plainPaint = warm(style);
      await new Promise((done) => {
        this.map.setStyle(style, { diff: false });
        const poll = () => { try { if (this.map.getStyle() && this.map.style._loaded) return done(); } catch (e) { /* 読込中 */ } setTimeout(poll, 50); };
        poll();
      });
      this._addLayers();
    }
    _addLayers() {
      const m = this.map;
      this.hide = { lines: new Set(), groups: new Set(), modes: new Set(), levels: new Set() }; this.show = { marks: false, real: false, photo: false, levels: false };
      for (const id of RA.mapSources) m.addSource(id, { type: 'geojson', data: fc([]) });
      m.addLayer({ id: 'demand', type: 'circle', source: 'demand', paint: {
        'circle-color': ['match', ['get', 'kind'], 'homes', '#1b6ec2', '#e07a1f'], 'circle-opacity': 0.4,
        'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 8, ['*', 0.02, ['sqrt', ['get', 'n']]], 14, ['*', 0.35, ['sqrt', ['get', 'n']]]] } });
      const offset = ['get', 'offset'], round = { 'line-cap': 'round', 'line-join': 'round' }; RA.editLayers(m, 'under');
      m.addLayer({ id: 'line-pick', type: 'line', source: 'lines', paint: { 'line-width': 16, 'line-opacity': 0, 'line-offset': offset } });
      m.addLayer({ id: 'line-halo', type: 'line', source: 'lines', filter: ['get', 'selected'], layout: round, paint: { 'line-color': '#17232e', 'line-width': ['+', 5, ['get', 'width']], 'line-offset': offset } });
      m.addLayer({ id: 'line-built', type: 'line', source: 'lines', filter: ['get', 'built'], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-offset': offset } });
      m.addLayer({ id: 'line-plan', type: 'line', source: 'lines', filter: ['!', ['get', 'built']], paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-offset': offset, 'line-dasharray': [1.4, 1] } });
      m.addLayer({ id: 'draft', type: 'line', source: 'draft', paint: { 'line-color': '#1b6ec2', 'line-width': 3, 'line-dasharray': [2, 1.5] } });
      m.addLayer({ id: "vias", type: "circle", source: "vias", minzoom: 11.5, paint: { "circle-radius": 5, "circle-color": "#ffd400", "circle-stroke-color": "#17232e", "circle-stroke-width": 1.5 } });
      m.addLayer({ id: 'stations', type: 'circle', source: 'stations', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['+', 2.5, ['get', 'n']], 13, ['+', 5.5, ['*', 1.5, ['get', 'n']]]],
        'circle-color': ['case', ['get', 'built'], '#ffffff', '#cfe3f7'], 'circle-stroke-width': ['case', ['get', 'selected'], 4, 2],
        'circle-stroke-color': ['case', ['get', 'built'], '#17232e', '#1b6ec2'] } });
      m.addLayer({ id: 'station-names', type: 'symbol', source: 'stations', minzoom: 10, layout: {
        'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-optional': true },
        paint: { 'text-color': '#17232e', 'text-halo-color': '#fff', 'text-halo-width': 1.8 } }); RA.editLayers(m, 'over');
    }
    hidden(game, l) { const H = this.hide; return H.lines.has(l.id) || (l.group && H.groups.has(l.group)) || H.modes.has(l.mode); }
    render(game, selection) {
      if (this._stay) return;
      const sel = selection || {}, lines = [], vias = [];
      this.offsets = {}; this.paths = {};
      // 線路の形は、変わった路線だけを計算し直す。並びの計算も、形が前と同じなら前の結果を使う
      const old = this._forms || new Map(), forms = this._forms = new Map(), coordsOf = (l, stops, half) => {
        const key = l.mode + half + stops.map((id, i) => { const s = game.station(id), e = i ? game.edges[RA.edgeKey(stops[i - 1], id, l.mode)] : null; return [id, s.lon, s.lat, s.dir === undefined ? '' : s.dir, s.free ? 1 : 0, s.node ? 1 : 0, e ? (e.via || []).join() + '/' + (e.rad || []).join() : ''].join(); }).join(';');
        let q = forms.get(key) || old.get(key); if (!q) { const al = RA.alignment(game, stops, l.mode, half); q = { al, list: [] }; } forms.set(key, q); return q;
      };
      for (const l of game.lines) {
        if (game.stations.length && this.hidden(game, l)) continue; const built = new Set(this._pairs(l.builtStops)), width0 = RA.modes[l.mode].width, half = l.cars * RA.vehicles[l.mode].carLength / 2 + 10, selected = sel.type === 'line' && sel.id === l.id;
        for (const stops of [l.stops, l.builtStops]) {
          if (stops.length < 2) continue;
          const form = coordsOf(l, stops, half), al = form.al;
          this._pairs(stops).forEach((k, i) => {
            const id = l.id + ':' + k;
            if (this.paths[id]) return; if (this.hide.levels.size && this.hide.levels.has(Math.round(RA.mainLevel(game.edges[k + '|' + l.mode])))) return;
            let coords = form.list[i]; if (!coords) { coords = al.pts.slice(al.stationIndex[i], al.stationIndex[i + 1] + 1).map(al.proj.toLonLat); if (stops[i] > stops[i + 1]) coords.reverse(); form.list[i] = coords; } // 向きをそろえる(駅IDの小さい側から)
            const width = width0 + Math.max(0, ((game.edges[k + '|' + l.mode] || {}).tracks || 2) - 2) * 0.9; // 本数が多い線路は太く
            
            this.paths[id] = coords;
            lines.push({ type: 'Feature', properties: { id: l.id, edge: k + '|' + l.mode, color: l.color, width, offset: 0, built: built.has(k), selected }, geometry: { type: 'LineString', coordinates: coords } });
          });
        }
        if (selected) for (const key of new Set(game.edgeKeys(l.stops, l.mode))) (game.edges[key].via || []).forEach(([lon, lat], index) => vias.push(point({ lon, lat }, { key, index })));
      }
      this._sideBySide(game, lines);
      this.map.getSource('lines').setData(fc(lines));
      this.map.getSource('vias').setData(fc(vias));
      RA.renderEdit(this, game, sel); const picked = new Set(sel.type === 'tracks' ? sel.stations : []);
      const count = new Map(); for (const l of game.lines) for (const id of new Set(l.stops)) count.set(id, (count.get(id) || 0) + 1);
      this.map.getSource('stations').setData(fc(game.stations.filter((s) => !s.node).map((s) => point(s, {
        id: s.id, name: s.name, built: s.built, selected: (sel.type === 'station' && sel.id === s.id) || picked.has(s.id),
        n: Math.min(3, Math.max(0, (count.get(s.id) || 0) - 1)),
      }))));
    }
    // 同じ線路を通る路線は横に並べる。停車駅が違う路線どうし(快速と各駅停車など)も、線の位置で見つける
    _sideBySide(game, feats) {
      const o = game.stations[0]; if (!o) return; const was = this._beside; // 線の形と路線の順番が前と同じなら、並びも同じ
      if (was && was.list.length === feats.length && feats.every((f, i) => was.list[i][0] === f.geometry.coordinates && was.list[i][1] === f.properties.id)) { feats.forEach((f, i) => { f.properties.offset = this.offsets[f.properties.id + ':' + f.properties.edge.split('|').slice(0, 2).join('|')] = was.list[i][2]; }); return; }
      const kx = 111320 * Math.cos(o.lat * Math.PI / 180), ky = 110570, C = 40, grid = new Map(), rank = new Map(game.lines.map((l, i) => [l.id, i]));
      const walk = (coords, step, fn) => { let left = step / 2; for (let i = 1; i < coords.length; i++) { const ax = (coords[i - 1][0] - o.lon) * kx, ay = (coords[i - 1][1] - o.lat) * ky, dx = (coords[i][0] - o.lon) * kx - ax, dy = (coords[i][1] - o.lat) * ky - ay, L = Math.hypot(dx, dy); if (!L) continue; for (; left <= L; left += step) fn(ax + dx * left / L, ay + dy * left / L, dx / L, dy / L); left -= L; } };
      for (const f of feats) walk(f.geometry.coordinates, 25, (x, y, dx, dy) => { const k = Math.floor(x / C) * 1000003 + Math.floor(y / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, y, dx, dy, f.properties.id]); });
      for (const f of feats) {
        const me = f.properties.id, seen = new Map(); let n = 0;
        walk(f.geometry.coordinates, 120, (x, y, dx, dy) => {
          n++; const hit = new Map(), a = Math.floor(x / C), b = Math.floor(y / C);
          for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) { const cell = grid.get(i * 1000003 + j); if (cell) for (const q of cell) { const u = q[0] - x, w = q[1] - y; if (q[4] === me || u * u + w * w >= 400) continue; const dot = dx * q[2] + dy * q[3]; if (dot > 0.94 || dot < -0.94) hit.set(q[4], Math.sign(dot)); } }
          for (const [id, s] of hit) { const v = seen.get(id) || [0, 0]; v[0]++; v[1] += s; seen.set(id, v); }
        });
        const all = [me, ...[...seen].filter(([, v]) => v[0] >= n * 0.6).map(([id]) => id)].sort((a, b) => rank.get(a) - rank.get(b)), first = seen.get(all[0]);
        f.properties.offset = this.offsets[me + ':' + f.properties.edge.split('|').slice(0, 2).join('|')] = (all.indexOf(me) - (all.length - 1) / 2) * 6 * (all[0] === me || !first || first[1] >= 0 ? 1 : -1); // 左右は、最初の路線の向きにそろえる
      }
      this._beside = { list: feats.map((f) => [f.geometry.coordinates, f.properties.id, f.properties.offset]) };
    }
    _pairs(stops) { return stops.slice(1).map((s, i) => Math.min(s, stops[i]) + '|' + Math.max(s, stops[i])); }
    draft(points) {
      this.map.getSource('draft').setData(fc(points.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map((p) => [p.lon, p.lat]) } }] : []));
    }
    setDemand(demand, mode) {
      this.demandMode = mode;
      this.map.getSource('demand').setData(fc(mode === 'none' ? [] : demand.cells.map((c) => point(c, { kind: mode, n: Math.round(c[mode]) }))));
    }
    pick(pt, withVia) { // クリック位置の駅 → 経由点 → 路線の順に探す
      const box = [[pt.x - 8, pt.y - 8], [pt.x + 8, pt.y + 8]];
      const near = this.map.queryRenderedFeatures(box, { layers: ['stations'] });
      if (near.length) {
        const d = (f) => { const q = this.map.project(f.geometry.coordinates); return Math.hypot(q.x - pt.x, q.y - pt.y); };
        near.sort((a, b) => d(a) - d(b));
        return { type: 'station', id: near[0].properties.id };
      }
      const v = withVia && this.map.queryRenderedFeatures(box, { layers: ["vias"] })[0];
      if (v) return { type: "via", key: v.properties.key, index: v.properties.index };
      const more = RA.pickEdit(this, pt, box, withVia); if (more) return more;
      const r = RA.pickRail(this, pt); if (r && this.railEdit) return r;
      const l = this.map.queryRenderedFeatures(pt, { layers: ["line-pick"] })[0];
      return l ? { type: "line", id: l.properties.id, edge: l.properties.edge, ...(r && r.edge === l.properties.edge ? { rail: r.rail } : {}) } : r || RA.pickTrack(this, pt);
    }
    // 画面上で一番近い地名を駅名の候補にする
    placeName(pt) {
      const layers = this.map.getStyle().layers.filter((l) => l['source-layer'] === 'place').map((l) => l.id);
      if (!layers.length) return null;
      let best = null, bd = 140;
      for (const f of this.map.queryRenderedFeatures([[pt.x - 140, pt.y - 140], [pt.x + 140, pt.y + 140]], { layers })) {
        if (f.geometry.type !== 'Point' || ['country', 'state', 'continent'].includes(f.properties.class)) continue;
        const q = this.map.project(f.geometry.coordinates), d = Math.hypot(q.x - pt.x, q.y - pt.y);
        if (d < bd) { bd = d; best = f.properties['name:ja'] || f.properties.name; }
      }
      return best;
    }
  };
})(window.RA = window.RA || {});
