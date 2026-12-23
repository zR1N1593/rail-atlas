// 路線の車両を選ぶ画面。3Dの車両(carbody.js)をそのまま試し見できる
(function (RA) {
  const f1 = (v) => v.toFixed(1);
  RA.trainPanel = function (g, l) {
    const t = RA.trainOf(l), c = RA.carLimit(g, l);
    return `<table><tr><td>編成</td><td class="num">${l.cars}両${t.green ? `(グリーン車 ${t.green}両)` : ''}</td></tr><tr><td>加速 / 減速</td><td class="num">${f1(t.accel)} / ${f1(t.decel)} km/h/s</td></tr><tr><td>最高速度</td><td class="num">${t.max} km/h</td></tr><tr><td>ホームの上限</td><td class="num">${c.max}両</td></tr></table><div class="row"><button data-a="train">車両を選ぶ</button></div>`;
  };
  // 試し見用の小さな3D画面
  class Preview {
    constructor(canvas) {
      this.canvas = canvas; this.yaw = -0.78; this.pitch = 0.13; this.r = new THREE.WebGLRenderer({ canvas, antialias: true }); this.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); this.r.setClearColor(0xdfe7ec); this.cam = new THREE.PerspectiveCamera(26, 1, 1, 900);
      let drag = null; canvas.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }; canvas.onpointerup = () => { drag = null; }; canvas.onpointermove = (e) => { if (!drag) return; this.yaw += (e.clientX - drag[0]) * 0.008; this.pitch = RA.clamp(this.pitch + (e.clientY - drag[1]) * 0.006, 0.02, 1.2); drag = [e.clientX, e.clientY]; this.draw(); };
    }
    show(line) { // 材質は画面ごとに作られるので、設定を変えるたびに場面を作り直す
      this.clear(); const s = this.scene = new THREE.Scene(), spec = RA.specOf(line), look = RA.trainOf(line), n = Math.min(line.cars, look.green ? 4 : 3), sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
      if (look.green) look.greenCars = [1]; s.add(new THREE.HemisphereLight(0xffffff, 0x9a968c, 1.9)); sun.position.set(-40, 60, -50); s.add(sun); const floor = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshLambertMaterial({ color: 0xc3cbc8 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.15; s.add(floor); // 先頭・グリーン車・中間車・最後尾だけを並べる
      const body = this.body = new RA.CarBody(s, { mode: line.mode, name: line.name, color: line.color, cars: n, spec, look, terrain: { height: () => 0 } }, { time: 'day', weather: 'clear' }); body.cars.forEach((g, i) => { g.position.set(0, 0, i * spec.carLength); }); this.len = n * spec.carLength; for (let i = 0; i < n; i++) body.setDoors(0); this.draw();
    }
    draw() {
      if (!this.scene) return; const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
      const d = 36, at = new THREE.Vector3(0, 1.9, 6); this.cam.position.set(at.x + Math.sin(this.yaw) * Math.cos(this.pitch) * d, at.y + Math.sin(this.pitch) * d, at.z - Math.cos(this.yaw) * Math.cos(this.pitch) * d); this.cam.lookAt(at); this.scene.updateMatrixWorld(); this.r.render(this.scene, this.cam);
    }
    clear() { if (!this.scene) return; this.scene.traverse((m) => { if (m.isMesh && !(m.geometry.userData || {}).shared) m.geometry.dispose(); }); if (this.body) for (const set of Object.values(this.body.kit.mats)) for (const m of Object.values(set)) { for (const k of ['map', 'emissiveMap', 'roughnessMap', 'bumpMap', 'envMap']) if (m[k]) m[k].dispose(); m.dispose(); } this.scene = this.body = null; }
    close() { this.clear(); this.r.dispose(); this.r.forceContextLoss(); }
  }
  RA.trainDialog = function (app, id) {
    const g = app.game, l = g.line(id), R = RA.trainRange[l.mode], s = RA.trainDefault(l.mode), mates = RA.services(g, l).filter((x) => x.mode === l.mode && x !== l), M = RA.trainModels[l.mode], tram = l.mode === 'tram', hsr = l.mode === 'hsr';
    let t = { ...s, ...(l.train || {}) }, cars = l.cars, sure = null; const d = document.createElement('dialog'); d.className = 'tr';
    const range = (k, label, step, unit) => `<label>${label}<input type="range" data-n="${k}" min="${R[k][0]}" max="${R[k][1]}" step="${step}"><output data-o="${k}" data-u="${unit}"></output></label>`, pick = (k, label, list) => `<label>${label}<select data-n="${k}">${Object.entries(list).map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select><span></span></label>`;
    d.innerHTML = `<h2>${RA.esc(l.name)}の車両</h2><canvas class="tr-view" aria-label="車両の試し見。ドラッグで回せます"></canvas>
      <div class="row" id="tr-models">${M.map(([n], i) => `<button data-m="${i}">${n}</button>`).join('')}</div>
      <div class="tr-cols"><div><h3>性能</h3>${range('accel', '加速', 0.1, 'km/h/s')}${range('decel', '減速', 0.1, 'km/h/s')}${range('max', '最高速度', 5, 'km/h')}
        <h3>編成</h3><label>両数<input type="range" data-n="cars" step="1"><output data-o="cars" data-u="両"></output></label><div id="tr-limit" class="sub"></div>${tram ? '' : '<label>グリーン車<select data-n="green"><option value="0">なし</option><option value="1">1両</option><option value="2">2両</option><option value="3">3両</option></select><span></span></label><label>グリーン料金<input type="number" data-n="fee" min="0" max="5000" step="50"><span class="sub">円</span></label>'}</div>
      <div><h3>デザイン</h3>${pick('body', '車体', RA.trainBodies)}${pick('band', '帯', RA.trainBands)}<label>帯の色<input type="color" data-n="color"><button data-a="line-color">路線の色</button></label>${hsr ? '' : pick('face', '前面', RA.trainFaces) + pick('doors', '片側の扉', { 2: '2か所', 3: '3か所', 4: '4か所' })}</div></div>
      <div class="tr-foot"><div class="tr-sum" role="status"></div><p class="bad" id="tr-err" role="alert"></p>
      <div class="row">${mates.length ? `<label><input type="checkbox" id="tr-all"> 同じ系統のほかの種別(${mates.length}つ)も同じ車両にする</label>` : ''}</div><div class="row"><button class="primary" data-a="ok">この車両にする</button><button data-a="no">やめる</button></div></div>`;
    document.body.append(d); d.showModal(); const view = (() => { try { return new Preview(d.querySelector('canvas')); } catch (e) { d.querySelector('canvas').hidden = true; return null; } })(), q = (k) => d.querySelector(`[data-n=${k}]`);
    const trial = () => { const x = { ...l, cars }; const c = RA.cleanTrain(l.mode, t); if (c) x.train = c; else delete x.train; return x; };
    let wait = 0; const draw = () => {
      const c = RA.carLimit(g, l), x = trial(), o = RA.trainOf(x), before = RA.timetable(g, l, l.stops).oneWay, after = RA.timetable(g, x, x.stops).oneWay, dt = Math.round((after - before) * 60);
      q('cars').min = c.min; q('cars').max = Math.max(c.max, c.min); cars = RA.clamp(cars, c.min, c.max); for (const k of ['accel', 'decel', 'max', 'cars', 'green', 'fee', 'body', 'band', 'face', 'doors']) if (q(k)) q(k).value = k === 'cars' ? cars : t[k]; q('color').value = t.color || l.color; if (q('fee')) q('fee').disabled = !+t.green;
      d.querySelectorAll('[data-o]').forEach((e) => { const k = e.dataset.o, v = k === 'cars' ? cars : t[k]; e.textContent = (k === 'cars' || k === 'max' ? v : f1(+v)) + (k === 'cars' ? '両' : k === 'max' ? ' km/h' : ''); });
      d.querySelector('#tr-limit').innerHTML = c.max < c.top ? `ホームの長さで${c.max}両まで(一番短い駅: ${c.short.sort((a, b) => a.len - b.len).slice(0, 2).map((z) => RA.esc(z.name) + ' ' + Math.round(z.len) + 'm').join('、')}${c.short.length > 2 ? ` ほか${c.short.length - 2}駅` : ''})<div class="row"><button data-a="longer">全駅のホームを${c.max + 1}両分に延ばす</button></div>` : `この種類の上限の${c.max}両まで選べます`;
      const need = l.builtStops.length > 1 ? g.trainsFor(l, l.builtStops) : 0, buy = Math.max(0, RA.trainPrice(x) - RA.trainPrice(l)) * RA.modes[l.mode].carCost * need * cars;
      d.querySelector('.tr-sum').innerHTML = `<span>1編成の定員 <b>${RA.num(RA.trainCapacity(x))}</b>人</span><span>端から端まで <b>${Math.round(after)}</b>分${Math.abs(dt) >= 5 ? `(${dt < 0 ? '−' : '+'}${Math.floor(Math.abs(dt) / 60) ? Math.floor(Math.abs(dt) / 60) + '分' : ''}${Math.abs(dt) % 60}秒)` : ''}</span>${o.green ? `<span>グリーン車 <b>${o.greenCars.map((i) => i + 1).join('・')}</b>号車</span>` : ''}<span>維持費 標準の<b>${RA.trainUpkeep(x).toFixed(2)}</b>倍</span>${g.mode === 'normal' ? `<span>入れ替え <b>${RA.money(buy)}</b></span>` : ''}`;
      clearTimeout(wait); wait = setTimeout(() => { if (view && d.open) view.show(trial()); }, 60);
    };
    d.addEventListener('input', (e) => { const k = e.target.dataset.n; if (!k) return; if (k === 'cars') cars = +e.target.value; else t = { ...t, [k]: ['body', 'band', 'face', 'color'].includes(k) ? e.target.value : +e.target.value }; if (k !== 'fee') draw(); });
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button'), p = b ? b.dataset : {}; if (p.m !== undefined) { t = { ...s, ...M[+p.m][1] }; d.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === b)); draw(); }
      if (p.a === 'line-color') { t = { ...t, color: null }; draw(); }
      if (p.a === 'longer') { const c = RA.carLimit(g, l), err = g.do('platformLength', { stations: c.short.map((x) => x.id), len: (c.max + 1) * RA.vehicles[l.mode].carLength }); d.querySelector('#tr-err').textContent = err || ''; if (!err) { cars = c.max + 1; draw(); } }
      if (p.a === 'no') d.close(); if (p.a === 'ok') { const all = d.querySelector('#tr-all'), err = g.do('lineTrain', { id, train: t, cars, all: !!all && all.checked }); if (err) { d.querySelector('#tr-err').textContent = err; return; } d.close(); app.toast('車両を替えました'); app.select({ type: 'line', id }); } void sure;
    });
    const size = () => view && view.draw(); window.addEventListener('resize', size); d.addEventListener('close', () => { clearTimeout(wait); window.removeEventListener('resize', size); if (view) view.close(); d.remove(); }); draw();
  };
})(window.RA = window.RA || {});
