// 地図に線路を1本ずつ描く。
//   編集中(線路の道具を持つか、線路を選んでいる間)は、ZOOM から見分けられる間隔に広げて描く(rails)。
//   もっと拡大すると(REAL から)、いつでも実際の間隔・ホーム・渡り線を描く(real)。その間は、路線の線と束の線を消す
(function (RA) {
  const ZOOM = 12.5, REAL = 16, NEAR = 5, FAR = 10, fc = (features) => ({ type: 'FeatureCollection', features }), line = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
  RA.mapSources.push('rails', 'real', 'plats', 'railghost');
  const half = Array.from({ length: 31 }, (_, i) => (i - 15) / 2), spread = ['interpolate', ['linear'], ['zoom'], ZOOM, ['*', ['get', 'o'], NEAR], REAL, ['*', ['get', 'o'], FAR]], meters = (m, min) => ['interpolate', ['exponential', 2], ['zoom'], REAL, Math.max(min, m * 1.01), 20, Math.max(min, m * 16.2)]; // m → 画素(日本の緯度での近似)
  const arrow = (two, back) => { const c = document.createElement('canvas'); c.width = 28; c.height = 20; const x = c.getContext('2d'); if (back) { x.translate(28, 0); x.scale(-1, 1); } x.fillStyle = '#fff'; x.strokeStyle = '#2b2925'; x.lineWidth = 2; x.lineJoin = 'round'; const tip = (a, b) => { x.beginPath(); x.moveTo(a, 10); x.lineTo(b, 3); x.lineTo(b, 17); x.closePath(); x.stroke(); x.fill(); }; if (two) { tip(26, 16); tip(2, 12); } else tip(23, 8); return x.getImageData(0, 0, 28, 20); };
  RA.railLayers = function (m) {
    const round = { 'line-cap': 'butt', 'line-join': 'round' }, dash = ['literal', [1.6, 0.9]]; m.addImage('way-go', arrow(false, false), { pixelRatio: 2 }); m.addImage('way-back', arrow(false, true), { pixelRatio: 2 }); m.addImage('way-both', arrow(true, false), { pixelRatio: 2 }); void dash;
    for (const id of ['tracks-edge', 'tracks', 'tracks-plan']) m.setLayerZoomRange(id, 0, ZOOM);
    m.addLayer({ id: 'plats', type: 'fill', source: 'plats', minzoom: REAL, paint: { 'fill-color': '#cfc7b6', 'fill-outline-color': '#6d675c' } });
    const sch = { source: 'rails', type: 'line', minzoom: ZOOM, maxzoom: REAL }, re = { source: 'real', type: 'line', minzoom: REAL };
    m.addLayer({ ...sch, id: 'rails-sel', filter: ['get', 'sel'], layout: round, paint: { 'line-color': '#ffb02e', 'line-width': 9, 'line-offset': spread } }); m.addLayer({ ...re, id: 'real-sel', filter: ['get', 'sel'], layout: round, paint: { 'line-color': '#ffb02e', 'line-width': meters(4.4, 9) } });
    m.addLayer({ ...re, id: 'real-bed', layout: round, paint: { 'line-color': '#b9b2a4', 'line-width': meters(2.7, 4) } });
    m.addLayer({ ...sch, id: 'rails-edge', layout: round, paint: { 'line-color': ['get', 'edgeColor'], 'line-width': 4.4, 'line-offset': spread } });
    for (const [a, id, w, off] of [[sch, 'rails', 2.4, spread], [re, 'real', meters(1.2, 2.2), 0]]) { m.addLayer({ ...a, id: id + '-built', filter: ['get', 'built'], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': w, 'line-offset': off } }); m.addLayer({ ...a, id: id + '-plan', filter: ['!', ['get', 'built']], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': w, 'line-offset': off, 'line-dasharray': [2.4, 1.2], 'line-opacity': ['case', ['get', 'off'], 0.35, 1] } }); m.addLayer({ ...a, id: id + '-pick', paint: { 'line-width': id === 'rails' ? ['interpolate', ['linear'], ['zoom'], ZOOM, NEAR, REAL, FAR] : meters(3.8, 7), 'line-opacity': 0, 'line-offset': off } }); }
    const icon = { 'symbol-placement': 'line', 'icon-image': ['match', ['get', 'dir'], 1, 'way-go', 2, 'way-back', 'way-both'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-keep-upright': false }, shift = (k) => ['match', ['to-string', ['get', 'o']], ...half.flatMap((o) => [String(o), ['literal', [0, o * k]]]), ['literal', [0, 0]]];
    m.addLayer({ id: 'rails-way', type: 'symbol', source: 'rails', minzoom: ZOOM + 0.5, maxzoom: REAL, filter: ['>', ['get', 'dir'], 0], layout: { ...icon, 'symbol-spacing': 130, 'icon-size': 0.6, 'icon-offset': ['interpolate', ['linear'], ['zoom'], ZOOM, shift(NEAR / 0.6), REAL, shift(FAR / 0.6)] } });
    m.addLayer({ id: 'real-way', type: 'symbol', source: 'real', minzoom: REAL + 0.7, filter: ['>', ['get', 'dir'], 0], layout: { ...icon, 'symbol-spacing': 160, 'icon-size': ['interpolate', ['linear'], ['zoom'], 16.7, 0.55, 18, 0.95] } });
    m.addLayer({ id: 'railghost', type: 'line', source: 'railghost', minzoom: ZOOM, maxzoom: REAL, paint: { 'line-color': '#b3261e', 'line-width': 5, 'line-offset': spread } });
    m.on('moveend', () => { if (RA.railView) realDraw(RA.railView); });
  };
  const EDITING = ['track', 'erase', 'range', 'via'];
  RA.railsShown = (view) => { const z = view.map.getZoom(); return z >= REAL ? 'real' : z >= ZOOM && view.railEdit ? 'rails' : null; };
  // 描く線路の一覧を作る。edges は、路線の線で見えていないものだけか、編集中なら全部
  RA.renderRails = function (view, g, sel, edges, editing, shape) {
    view.railEdit = editing; const use = RA.railUse(g), out = [], partial = sel.rails || {}, chosen = new Set(sel.type === 'tracks' ? sel.keys : []), shade = (v) => (v > 0.5 ? '#1b6ec2' : v < -0.5 ? '#8a5a2b' : '#fff');
    const one = (key, i, n) => { const e = g.edges[key], u = use.get(key + '#' + i) || [], lv = RA.mainLevel(e), set = RA.rail(e, i).dir; return { edge: key, rail: i, o: i - (n - 1) / 2, color: u.length ? u[0].line.color : '#6b665d', edgeColor: shade(lv), built: !!e.built, off: !!e.off, dir: set || u.reduce((d, x) => d | x.dirs, 0), sel: chosen.has(key) && (!partial[key] || partial[key].includes(i)) }; };
    for (const key of edges) { const n = RA.railCount(g.edges[key]), c = shape(key); for (let i = 0; i < n; i++) out.push(line(c, one(key, i, n))); }
    view.map.getSource('rails').setData(fc(out)); RA.railView = { view, g, one, forms: new Map() }; view.railForms = RA.railView.forms; realDraw(RA.railView);
    const hide = editing ? ZOOM : REAL; if (view._hideAt !== hide) { view._hideAt = hide; for (const id of ['line-built', 'line-plan', 'line-halo']) view.map.setPaintProperty(id, 'line-opacity', ['step', ['zoom'], 1, hide, 0]); }
  };
  RA.railFormOf = (view, g, key) => { if (!view.railForms.has(key)) view.railForms.set(key, RA.railForm(g, key)); return view.railForms.get(key); };
  // 拡大しているときだけ、見えている範囲の線路を実際の間隔で作る
  function realDraw({ view, g, one }) {
    const m = view.map, src = m.getSource('real'); if (!src) return; if (m.getZoom() < REAL - 0.3 || !g.edges) { if (view._real) { src.setData(fc([])); m.getSource('plats').setData(fc([])); view._real = false; } return; } view._real = true;
    const b = m.getBounds(), px = (b.getEast() - b.getWest()) * 0.4, py = (b.getNorth() - b.getSouth()) * 0.4, W = b.getWest() - px, E = b.getEast() + px, S = b.getSouth() - py, N = b.getNorth() + py, out = [], plats = [], H = view.hide;
    for (const [key, e] of Object.entries(g.edges)) {
      const k = RA.parseEdge(key), P = [g.station(k.a), g.station(k.b), ...(e.via || []).map(([lon, lat]) => ({ lon, lat }))]; if (Math.max(...P.map((p) => p.lon)) < W || Math.min(...P.map((p) => p.lon)) > E || Math.max(...P.map((p) => p.lat)) < S || Math.min(...P.map((p) => p.lat)) > N) continue; if (H.modes.has(k.mode) || H.levels.has(Math.round(RA.mainLevel(e)))) continue;
      const F = RA.railFormOf(view, g, key), n = F.n; for (let i = 0; i < n; i++) out.push(line(RA.railLine(F, i), one(key, i, n))); const D = RA.stationDraw(F); for (const p of D.plats) plats.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [p] } });
      const plain = { edge: '', color: '#6b665d', built: !!e.built, off: !!e.off, dir: 0, sel: false }; for (const t of D.tracks) out.push(line(t, plain));
      for (const c of e.cross || []) for (const [x, y] of c.x ? [[c.a, c.b], [c.b, c.a]] : [[c.a, c.b]]) { const mid = F.L * c.t, h = Math.max(35, 11 * Math.abs(x - y) * 3.8), T = []; for (let q = 0; q <= 10; q++) { const s = RA.clamp(mid - h + 2 * h * q / 10, 0, F.L), u = RA.smooth(q / 10); T.push(RA.beside(F.sh, s, F.off(x, s) * (1 - u) + F.off(y, s) * u)); } out.push(line(T, plain)); }
    }
    src.setData(fc(out)); m.getSource('plats').setData(fc(plats));
  }
  // 押した所の線路 1本
  RA.pickRail = function (view, p) {
    const w = RA.railsShown(view); if (!w) return null; for (const r of [0, 2, 5]) { const q = view.map.queryRenderedFeatures(r ? [[p.x - r, p.y - r], [p.x + r, p.y + r]] : p, { layers: [w + '-pick'] }).filter((f) => f.properties.edge); if (q.length) return { type: 'track', edge: q[0].properties.edge, rail: q[0].properties.rail }; } return null;
  };
  RA.railGhost = function (view, g, h) { // 消す前の見本
    const src = view.map.getSource('railghost'), shown = RA.railsShown(view); if (!h || h.rail === undefined || !shown) { src.setData(fc([])); return false; } const n = RA.railCount(g.edges[h.edge]); if (shown === 'real') { src.setData(fc([])); RA.ghost(view, RA.railLine(RA.railFormOf(view, g, h.edge), h.rail), { bad: true, width: 5 }); } else { RA.ghost(view, null); src.setData(fc([line(RA.trackLine(RA.trackShape(g, h.edge)), { o: h.rail - (n - 1) / 2 })])); } return true;
  };
  // 列車を描く横位置(画素)。路線の線ではなく線路を描いているときだけ。それ以外は null
  RA.railShift = function (view, g, l, x, y, back, t) {
    const w = RA.railsShown(view), key = RA.edgeKey(x, y, l.mode), e = g.edges[key]; if (!w || !e || !view.railForms) return null; const i = RA.railOf(g, l, x, y, back), z = view.map.getZoom(); if (w === 'rails') return (i - (RA.railCount(e) - 1) / 2) * (NEAR + (FAR - NEAR) * (z - ZOOM) / (REAL - ZOOM)); const F = RA.railFormOf(view, g, key); return F.off(i, F.L * t) * 2 ** z * 512 / (40075016 * Math.cos(view.map.getCenter().lat * Math.PI / 180));
  };
  RA.railEditing = (view, sel, tools) => sel.type === 'tracks' || !!view.show.levelsAlways || (!!tools && EDITING.includes(tools.tool)) || view.show.levels;
})(window.RA = window.RA || {});
