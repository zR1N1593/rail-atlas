// 線路の編集で使う地図の層: 路線のない線路、分岐点、選んだ線路、通路、駅舎、注意の印、実在の鉄道、航空写真
(function (RA) {
  const fc = (features) => ({ type: 'FeatureCollection', features }), pt = (lon, lat, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lon, lat] } }), ln = (coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
  RA.mapSources = ['demand', 'lines', 'vias', 'draft', 'stations', 'tracks', 'picked', 'nodes', 'links', 'halls', 'corners', 'marks', 'ghost'];
  const LEVEL = { up: '#1b6ec2', flat: '#59656f', down: '#8a5a2b' };
  const icon = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 44; const x = c.getContext('2d'); x.lineCap = x.lineJoin = 'round'; draw(x); return x.getImageData(0, 0, 44, 44); };
  const ICONS = { // 注意の印
    cross: (x) => { x.fillStyle = '#b3261e'; x.beginPath(); x.arc(22, 22, 18, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 5; x.beginPath(); x.moveTo(14, 14); x.lineTo(30, 30); x.moveTo(30, 14); x.lineTo(14, 30); x.stroke(); },
    fork: (x) => { x.fillStyle = '#c67a00'; x.beginPath(); x.arc(22, 22, 18, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 4.5; x.beginPath(); x.moveTo(22, 34); x.lineTo(22, 23); x.lineTo(13, 12); x.moveTo(22, 23); x.lineTo(31, 12); x.stroke(); },
    ramp: (x) => { x.fillStyle = '#fff'; x.strokeStyle = '#1b6ec2'; x.lineWidth = 4; x.beginPath(); x.moveTo(22, 7); x.lineTo(37, 35); x.lineTo(7, 35); x.closePath(); x.fill(); x.stroke(); },
    tight: (x) => { x.fillStyle = '#fff'; x.strokeStyle = '#c67a00'; x.lineWidth = 4; x.beginPath(); x.arc(22, 22, 17, 0, 7); x.fill(); x.stroke(); x.beginPath(); x.moveTo(15, 32); x.quadraticCurveTo(15, 15, 32, 15); x.stroke(); },
  };
  RA.editLayers = function (m, when) {
    const round = { 'line-cap': 'round', 'line-join': 'round' }, off = { visibility: 'none' };
    if (when === 'under') {
      const base = m.getStyle().layers.find((l) => l['source-layer'] === 'transportation'), first = (m.getStyle().layers.find((l) => l.type === 'symbol') || {}).id;
      m.addSource('photo', { type: 'raster', tiles: ['https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg'], tileSize: 256, minzoom: 2, maxzoom: 18, attribution: '航空写真: <a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>' }); m.addLayer({ id: 'photo', type: 'raster', source: 'photo', layout: off, paint: { 'raster-saturation': -0.25, 'raster-opacity': 0.9 } }, first);
      if (base) { const f = (c) => ['all', ['==', '$type', 'LineString'], ['in', 'class', ...c]]; m.addLayer({ id: 'real-rail', type: 'line', source: base.source, 'source-layer': 'transportation', filter: f(['rail', 'transit']), layout: { ...round, ...off }, paint: { 'line-color': '#7a4fa3', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 15, 2.6], 'line-opacity': 0.75 } }); m.addLayer({ id: 'real-stations', type: 'circle', source: base.source, 'source-layer': 'poi', minzoom: 12, filter: ['all', ['==', '$type', 'Point'], ['==', 'class', 'railway']], layout: off, paint: { 'circle-radius': 4, 'circle-color': '#fff', 'circle-stroke-color': '#7a4fa3', 'circle-stroke-width': 2 } }); }
      m.addLayer({ id: 'halls', type: 'fill', source: 'halls', paint: { 'fill-color': ['case', ['get', 'built'], '#8a7a5c', '#1b6ec2'], 'fill-opacity': ['case', ['get', 'selected'], 0.55, 0.32] } }); m.addLayer({ id: 'halls-line', type: 'line', source: 'halls', paint: { 'line-color': '#17232e', 'line-width': ['case', ['get', 'selected'], 2.5, 1] } });
      m.addLayer({ id: 'links', type: 'line', source: 'links', layout: round, paint: { 'line-color': ['case', ['get', 'built'], '#17232e', '#1b6ec2'], 'line-width': 4, 'line-dasharray': [0.1, 1.8] } });
      m.addLayer({ id: 'tracks-edge', type: 'line', source: 'tracks', layout: round, paint: { 'line-color': '#fff', 'line-width': ['+', 3, ['get', 'width']] } });
      m.addLayer({ id: 'tracks', type: 'line', source: 'tracks', filter: ['get', 'built'], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] } }); m.addLayer({ id: 'tracks-plan', type: 'line', source: 'tracks', filter: ['!', ['get', 'built']], paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-dasharray': [1.6, 0.9], 'line-opacity': ['case', ['get', 'off'], 0.35, 1] } });
      m.addLayer({ id: 'track-pick', type: 'line', source: 'tracks', paint: { 'line-width': 16, 'line-opacity': 0 } }); RA.railLayers(m);
      return;
    }
    for (const k in ICONS) m.addImage('mk-' + k, icon(ICONS[k]), { pixelRatio: 2 });
    m.addLayer({ id: 'picked', type: 'line', source: 'picked', maxzoom: 12.5, layout: round, paint: { 'line-color': '#ffb02e', 'line-width': 9, 'line-opacity': 0.75 } }, 'vias');
    m.addLayer({ id: 'ghost', type: 'line', source: 'ghost', layout: round, filter: ['==', '$type', 'LineString'], paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': 0.8 } }, 'vias'); m.addLayer({ id: 'ghost-end', type: 'circle', source: 'ghost', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 6, 'circle-color': '#fff', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 3 } });
    m.addLayer({ id: 'nodes', type: 'circle', source: 'nodes', minzoom: 11, paint: { 'circle-radius': ['case', ['get', 'selected'], 7, 4.5], 'circle-color': ['case', ['get', 'selected'], '#ffb02e', '#fff'], 'circle-stroke-color': '#59656f', 'circle-stroke-width': 2 } }, 'stations');
    m.addLayer({ id: 'corners', type: 'circle', source: 'corners', paint: { 'circle-radius': ['case', ['get', 'mid'], 4, 6], 'circle-color': ['case', ['get', 'mid'], '#fff', '#ffd400'], 'circle-stroke-color': '#17232e', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'marks', type: 'symbol', source: 'marks', minzoom: 10.5, layout: { 'icon-image': ['concat', 'mk-', ['get', 'kind']], 'icon-allow-overlap': true, 'icon-rotate': ['get', 'turn'], 'icon-rotation-alignment': 'map', 'icon-size': 0.8 } });
  };
  const at = (sh, s) => { const r = RA.trackPoint(sh, s), q = sh.proj.toLonLat(r.p); return { lon: q[0], lat: q[1], turn: Math.atan2(r.h.x, -r.h.z) * 180 / Math.PI }; };
  // 注意の印の一覧 [{ kind, lon, lat, turn, text }]
  RA.trackMarks = function (g) {
    const out = []; for (const c of RA.edgeCrossings(g)) if (c.flat) out.push({ kind: 'cross', lon: c.lon, lat: c.lat, turn: 0, text: '平面交差。列車どうしが互いに待ちます' });
    for (const [key, e] of Object.entries(g.edges)) {
      const p = e.lv, ups = []; if (p) for (let i = 1; i < p.length; i++) if (Math.abs(p[i][1] - p[i - 1][1]) > 0.3) ups.push([(p[i][0] + p[i - 1][0]) / 2, p[i][1] - p[i - 1][1], Math.abs(p[i][0] - p[i - 1][0])]); const m = RA.parseEdge(key).mode, bad = e.rad && Math.min(...e.rad.filter((r) => r > 1), Infinity) < RA.aimRadius(m, e.aim || 0) * 0.8 && e.aim; if (!ups.length && !bad) continue; const sh = RA.trackShape(g, key);
      for (const [t, d, w] of ups) { const q = at(sh, sh.len * t); if (sh.len * w > 20) out.push({ kind: 'ramp', ...q, turn: d > 0 ? q.turn : q.turn + 180, text: '坂。三角の先のほうが高くなっています' }); }
      if (bad) for (const s of sh.segs) if (s.arc && s.R < RA.aimRadius(m, e.aim) * 0.8 && Math.abs(s.th) > 0.03) out.push({ kind: 'tight', ...at(sh, (s.s0 + s.s1) / 2), turn: 0, text: `目標の速度より きつい曲線(半径${Math.round(s.R)}m・${RA.radiusKmh(m, s.R)}km/hまで)` });
    }
    for (const s of g.stations) if (s.node && RA.edgesAt(g, s.id).length > 2) out.push({ kind: 'fork', lon: s.lon, lat: s.lat, turn: 0, text: '平面で分かれる分岐点' }); return out;
  };
  RA.levelColor = (v) => (v > 0.5 ? LEVEL.up : v < -0.5 ? LEVEL.down : LEVEL.flat);
  RA.renderEdit = function (view, g, sel) {
    const m = view.map, set = (id, f) => m.getSource(id).setData(fc(f)); if (!g.edges) { for (const id of ['tracks', 'picked', 'nodes', 'links', 'halls', 'corners', 'marks', 'ghost', 'rails', 'real', 'plats', 'railghost']) set(id, []); RA.railView = null; view.railForms = null; return; }
    const used = new Set(); for (const l of g.lines) if (!view.hidden(g, l)) for (const S of [l.stops, l.builtStops]) for (const k of g.edgeKeys(S, l.mode)) used.add(k); const all = RA.railEditing(view, sel), T = [], R = [], shapes = new Map(), shape = (k) => { if (!shapes.has(k)) shapes.set(k, RA.trackLine(RA.trackShape(g, k))); return shapes.get(k); };
    for (const [key, e] of Object.entries(g.edges)) { if (!all && used.has(key)) continue; const v = RA.mainLevel(e); if (view.hide.levels.has(Math.round(v)) || view.hide.modes.has(RA.parseEdge(key).mode)) continue; if (!all && !e.keep) continue; R.push(key); T.push(ln(shape(key), { edge: key, built: !!e.built, off: !!e.off, color: RA.levelColor(v), width: 1.6 + (e.tracks || 2) * 0.9 })); } set('tracks', T); RA.renderRails(view, g, sel, R, all, shape);
    const pick = sel.type === 'tracks' ? sel.keys.filter((k) => g.edges[k]) : []; set('picked', pick.map((k) => ln(shape(k)))); if (pick.length && pick.length < 40) set('vias', pick.flatMap((key) => (g.edges[key].via || []).map(([lon, lat], index) => pt(lon, lat, { key, index })))); const S = new Set(sel.type === 'tracks' ? sel.stations : sel.type === 'station' ? [sel.id] : []);
    set('nodes', g.stations.filter((s) => s.node).map((s) => pt(s.lon, s.lat, { id: s.id, selected: S.has(s.id) }))); set('links', (g.links || []).map((x) => { const a = g.station(x.a), b = g.station(x.b); return ln([[a.lon, a.lat], [b.lon, b.lat]], { id: x.id, built: !!x.built }); }));
    const H = (g.halls || []).filter((h) => h.pts); set('halls', H.map((h) => ({ type: 'Feature', properties: { id: h.id, built: !!h.built, selected: sel.type === 'hall' && sel.id === h.id }, geometry: { type: 'Polygon', coordinates: [[...h.pts, h.pts[0]]] } }))); const h = sel.type === 'hall' && H.find((x) => x.id === sel.id); set('corners', h ? h.pts.flatMap((p, i) => { const q = h.pts[(i + 1) % h.pts.length]; return [pt(...p, { hall: h.id, i, mid: false }), pt((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, { hall: h.id, i: i + 1, mid: true })]; }) : []);
    if (view.show.marks) { set('marks', RA.trackMarks(g).map((q) => pt(q.lon, q.lat, { kind: q.kind, turn: q.turn, text: q.text }))); } else set('marks', []);
  };
  RA.setShow = function (view, k, on) { view.show[k] = on; const v = (id) => { if (view.map.getLayer(id)) view.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }; if (k === 'photo') v('photo'); if (k === 'real') { v('real-rail'); v('real-stations'); } };
  RA.pickEdit = function (view, p, box, edit) { // 分岐点・駅舎の角
    const q = (layers, b = box) => view.map.queryRenderedFeatures(b, { layers })[0]; const c = edit && q(['corners']); if (c) return { type: 'corner', hall: c.properties.hall, index: c.properties.i, mid: c.properties.mid }; const n = q(['nodes']); return n ? { type: 'station', id: n.properties.id, node: true } : null;
  };
  RA.pickTrack = function (view, p) { const t = view.map.queryRenderedFeatures(p, { layers: ['track-pick'] })[0]; if (t) return { type: 'track', edge: t.properties.edge }; const h = view.map.queryRenderedFeatures(p, { layers: ['halls'] })[0]; return h ? { type: 'hall', id: h.properties.id } : null; };
  RA.ghost = (view, pts, { bad = false, width = 5, ends = [] } = {}) => view.map.getSource('ghost').setData(fc([...(pts && pts.length > 1 ? [ln(pts, { color: bad ? '#b3261e' : '#1b6ec2', width })] : []), ...ends.map((q) => pt(q.lon, q.lat, { color: bad ? '#b3261e' : '#1b6ec2' }))]));
})(window.RA = window.RA || {});
