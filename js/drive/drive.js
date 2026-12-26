// 運転モードの画面: 出発前の設定、操作、計器、結果
(function (RA) {
  const HOURS = { day: 10, dusk: 17.5, night: 21 };
  const KEYS = '<b>W / ↑</b> 力行側　<b>S / ↓</b> ブレーキ側　<b>X</b> ノッチを切る　<b>Space</b> 非常ブレーキ　<b>O</b> ドア　<b>H</b> 警笛　<b>Enter</b> ATS確認　<b>C</b> 視点(<b>4</b> 俯瞰)　<b>+ / −</b> ズーム　<b>M</b> 地図　<b>L</b> 車内LCD　<b>K</b> 自動運転　<b>T</b> 早送り　<b>V</b> 描画距離　<b>P</b> 一時停止';
  RA.Drive = class {
    constructor(app) { this.app = app; this.el = document.getElementById('drive'); this.running = false; }

    async ask(line) { // 出発前の設定
      if (RA.isBig(this.app.game)) { if (this.asking) return; this.asking = true; this.app.toast('時刻表を準備しています…'); try { await RA.diagramWait(this.app.game); } finally { this.asking = false; } if (!this.app.game || this.running) return; line = this.app.game.line(line.id); if (!line) return; } const g = this.app.game, name = (id) => RA.esc(g.station(id).name), a = name(line.stops[0]), b = name(line.stops[line.stops.length - 1]);
      const d = this.dialog = document.createElement('dialog');
      const opt = (n, list) => `<div class="row">${list.map(([v, t], i) => `<label class="opt"><input type="radio" name="${n}" value="${v}" ${i ? '' : 'checked'}>${t}</label>`).join('')}</div>`;
      d.innerHTML = `<form method="dialog"><h2><i class="swatch" style="background:${line.color}"></i>${RA.esc(line.name)}を運転</h2>
        <div id="q-load"></div><canvas id="q-profile" hidden></canvas><div id="q-legend" class="sub">地形を読み込んでいます…</div>
        <h3>方向</h3>${opt('dir', RA.isLoop(line.stops) ? [['0', '次は ' + name(line.stops[1]) + ' の向き'], ['1', '次は ' + name(line.stops[line.stops.length - 2]) + ' の向き']] : [['0', a + ' → ' + b], ['1', b + ' → ' + a]])}
        <h3><label for="q-from">出発する駅</label></h3><select id="q-from" name="from"></select>${RA.isLoop(line.stops) ? `<p class="sub">環状線の終点は ${a} です。途中の駅から出ると ${a} まで、${a} から出ると1周します。</p>` : ''}
        <h3><label for="q-train">時刻表の列車</label></h3><select id="q-train" name="train"></select><p class="sub" id="q-note"></p>
        <h3>空の明るさ</h3>${opt('time', [['day', '昼'], ['dusk', '夕方'], ['night', '夜']])}<h3>天気</h3>${opt('weather', [['clear', '晴れ'], ['rain', '雨']])}
        <h3>描画距離</h3>${opt('range', RA.ranges.map((x, i) => [String(i), x.name]))}<p class="sub">遠くするほど、読み込みが増えて動きが重くなります。</p><h3>先行列車</h3>${opt('leader', [['', 'なし'], ['1', 'あり(信号に注意)']])}<h3>運転</h3>${opt('auto', [['', '自分で運転'], ['1', '自動運転を眺める']])}
        <div class="row" style="margin-top:16px"><button class="primary" value="go">乗務開始</button><button value="no">やめる</button></div></form>`;
      const from = d.querySelector('#q-from'), fill = () => { // 方向を変えても、選んだ駅はできるだけ残す
        const list = RA.departures(line, new FormData(d.querySelector('form')).get('dir') === '1'), keep = from.selectedIndex > 0 ? from.selectedOptions[0].dataset.id : null;
        from.innerHTML = list.map((x, i) => `<option value="${i}" data-id="${x.id}">${name(x.id)}${i ? '' : '(始発)'}</option>`).join('');
        from.selectedIndex = Math.max(0, list.findIndex((x) => String(x.id) === keep));
      };
      // 時刻表の列車を選ぶ。はじめは、ゲームの今の時刻の次に出る列車
      const pick = d.querySelector('#q-train'), weekend = RA.isWeekend(g.time), dia = RA.driveDiagram(g, weekend), skyOf = (q, k) => { const h = q.dep[k] / 60 % 24; return h >= 6 && h < 16.5 ? 'day' : h >= 16.5 && h < 18.5 ? 'dusk' : 'night'; }; let trains = [], stopAt = 0, aim = (g.time % 1440) + (g.time % 1440 < 240 ? 1440 : 0);
      const sky = () => { const q = trains[+pick.value]; if (q) d.querySelector(`[name=time][value=${skyOf(q, stopAt)}]`).checked = true; }, list = () => {
        const rev = new FormData(d.querySelector('form')).get('dir') === '1', dep = RA.departures(line, rev)[from.selectedIndex]; stopAt = dep ? dep.i : 0; trains = RA.lineTrains(g, line, rev, stopAt, dia);
        pick.innerHTML = trains.map((q, i) => `<option value="${i}">${RA.clockText(q.dep[stopAt])} 発</option>`).join('') || '<option value="">この日は列車がありません</option>'; pick.disabled = !trains.length; const n = trains.findIndex((q) => q.dep[stopAt] >= aim); if (trains.length) pick.selectedIndex = n < 0 ? trains.length - 1 : n; sky();
        d.querySelector('#q-note').textContent = trains.length ? `${weekend ? '休日' : '平日'}ダイヤ・${trains.length}本${line.builtStops.length > 1 && line.stops.join() !== line.builtStops.join() ? '。着工前の変更をふくめた時刻です' : ''}` : '時刻は、走れる速さから自動で決めます';
      };
      fill(); list(); d.querySelectorAll('[name=dir]').forEach((x) => x.addEventListener('change', () => { fill(); list(); })); from.addEventListener('change', list); pick.addEventListener('change', () => { aim = trains[+pick.value].dep[stopAt]; sky(); });
      d.querySelector(`[name=range][value="${RA.ranges.indexOf(RA.range)}"]`).checked = true;
      document.body.append(d); d.showModal();
      const legend = d.querySelector("#q-legend"), map = new RA.LineProgress(d.querySelector("#q-load"), g, RA.cutLine(g, line, false).line, false);
      const part = RA.cutLine(g, line, false); if (part.cut) d.querySelector('#q-from').insertAdjacentHTML('afterend', '<p class="sub">とても長い路線なので、出発する駅から約250km先の停車駅までを運転します。</p>');
      RA.prepareRoute(g, part.line, false, (a, b) => { map.set(a / b); legend.textContent = "地形を読み込んでいます… " + Math.round(a / b * 100) + "%(" + a + "/" + b + ")"; }).then((r) => { if (!d.open) return; d.querySelector("#q-load").remove(); d.querySelector("#q-profile").hidden = false; RA.drawProfile(d.querySelector("#q-profile"), r); legend.innerHTML = RA.profileLegend(r); }).catch((e) => { console.error(e); legend.textContent = "地形を読み込めませんでした"; });
      d.addEventListener('close', () => { if (d.returnValue === 'go') { const f = Object.fromEntries(new FormData(d.querySelector('form'))); RA.setRange(+f.range); this.start(line, { reverse: f.dir === '1', from: +f.from, time: f.time, weather: f.weather, leader: !!f.leader, auto: !!f.auto, train: trains[+f.train] || null }); } d.remove(); });
    }

    async start(line, o) {
      if (this.loading) return; this.loading = true;
      this.args = [line, o];
      const list = RA.departures(line, o.reverse), dep = list[o.from] || list[0], whole = dep.line, cutting = RA.cutLine(this.app.game, whole, o.reverse, dep.i), from = cutting.line === whole ? dep.from : 0; line = cutting.line; // とても長い路線は、出発する駅から先の一部だけを用意する
      let cancelled = false; const wait = new RA.LoadingScreen(this.app.game, line, o.reverse, { onSkip: () => this.depart(), onCancel: () => { cancelled = true; this.loading = false; if (this.running) this.stop(); else wait.close(); } });
      let route; try { route = await RA.prepareRoute(this.app.game, line, o.reverse, (a, b) => wait.set('terrain', a, b), (a, b) => wait.set('route', a, b)); }
      catch (e) { console.error(e); wait.close(); if (!cancelled) this.app.toast('路線を読み込めませんでした。通信を確かめて、もう一度お試しください'); return; } finally { if (!cancelled) this.loading = false; }
      if (RA.isBig(this.app.game)) { wait.note('時刻表を準備しています'); await RA.diagramWait(this.app.game); } if (cancelled) return; wait.note('3Dの画面を組み立てています'); await new Promise((ok) => setTimeout(ok, 40)); if (cancelled) return; this.wait = wait;
      route.first = cutting.first; try { this._open(line, o, route, from, whole); } catch (e) { // 組み立てられなければ、止まったままにせず地図へ戻す
        console.error(e); wait.close(); this.wait = null; this.running = false; try { if (this.view) this.view.dispose(); } catch (x) { /* 途中までしかできていない */ } this.view = null; this.el.hidden = true; this.el.innerHTML = ''; document.getElementById('game').hidden = false; if (this._key) window.removeEventListener('keydown', this._key, true); if (this._up) window.removeEventListener('keyup', this._up);
        this.app.toast((/WebGL/i.test(e.message) ? '3Dを表示できません。ブラウザの「ハードウェア アクセラレーション」を有効にしてください' : '運転を始められませんでした: ' + e.message)); }
    }
    _open(line, o, route, from, whole) {
      // 時刻表の列車を運転する。指定がなければ、その時間帯で次に出る列車
      const k = route.stations[from].i + route.first, plan = o.train || RA.nextTrain(this.app.game, whole, o.reverse, HOURS[o.time] * 60, k), start = plan ? Math.max(0, Math.round(plan.dep[k] * 60) - 30) : HOURS[o.time] * 3600, base = RA.makeTimetable(route, start, from);
      const G = this.app.game, off = !!o.train && RA.diagram(G, true).trains.includes(o.train), sim = this.sim = new RA.Simulation(route, { start, weather: o.weather, leader: o.leader, from, plan, diagram: RA.driveDiagram(G, off || RA.isWeekend(G.time)), /* 他の列車も、選んだ列車と同じ日のダイヤで走らせる */ timetable: plan ? RA.trainTimetable(route, plan, base, from) : base });
      sim.autopilot.enabled = o.auto;
      this.el.hidden = false; document.getElementById('game').hidden = true;
      this.el.innerHTML = `<canvas id="d-canvas"></canvas><div id="d-top"><div><b id="d-line"></b><span id="d-clock"></span></div><div id="d-next"></div><button data-k="exit">地図に戻る</button></div>
        <div id="d-strip"><i id="d-pos"></i></div><div id="d-left"><div id="d-speed"></div><div id="d-limit"></div><table id="d-info"></table></div><div id="d-notch"></div>
        <div id="d-ctl"><button data-k="s" aria-label="ブレーキ側へ">ブレーキ ▼</button><button data-k="w" aria-label="力行側へ">力行 ▲</button><button data-k="o">ドア</button><button data-k="enter">確認</button><button data-k="p" id="d-pause">一時停止</button><button data-k="c" id="d-cam">視点</button><button data-k="m" id="d-mapbtn">地図</button><button data-k="l" id="d-lcdbtn">車内LCD</button><button data-k="k" id="d-auto">自動運転</button><button data-k="v" id="d-range">描画距離</button><button data-k="t" id="d-fast">1倍速</button><button data-k=" " class="danger">非常</button><button data-k="help">操作</button></div>
        <div id="d-zoom" hidden><button data-k="+" aria-label="寄る">＋</button><button data-k="-" aria-label="引く">−</button><button data-k="top">真上から</button><button data-k="follow">列車に戻る</button></div><div id="d-paused" hidden><b>一時停止中</b><button data-k="p" class="primary">再開</button></div>
        <div id="d-msg" role="status"></div><div id="d-help" hidden>${KEYS}</div><div id="d-credit">© OpenMapTiles © OpenStreetMap contributors ／ 標高: Mapzen Terrain Tiles (SRTM ほか)</div><div id="d-result" hidden></div>`;
      this.view = new RA.View3D(this.$('canvas'), sim, o);
      this.guide = new RA.Guide(this.el, sim);
      this.map = new RA.DriveMap(this.el, this.app, sim, line, () => (this.view.neighbors ? this.view.neighbors.list : [])); this.lcd = new RA.Lcd(this.el, this.app.game, sim, line); this.rest = this.skip = 0;
      try { this.audio = new RA.DriveAudio(sim); } catch (e) { this.audio = null; }
      this.warned = this.credited = this.creditedPhoto = false; this.warp = 1; this.paused = false; this.horn = false; this.acc = 0;
      const S = sim.service; this.$('line').textContent = line.name + ' ' + route.stations[route.stations.length - 1].name + '行';
      this.$('strip').insertAdjacentHTML('beforeend', S.stops.map((x) => `<span style="left:${x.s / route.length * 100}%" title="${RA.esc(x.name)}"></span>`).join(''));
      const n = []; for (let i = sim.train.spec.powerNotches; i >= sim.train.ebHandle; i--) n.push(`<div data-n="${i}">${sim.train.label(i)}</div>`); this.$('notch').innerHTML = n.join('');
      const e = sim.events;
      e.on('message', (m) => this.say(m)); e.on('penalty', (p) => this.say(p.reason + '  −' + p.points));
      e.on('arrive', (st) => this.say(`${st.name} 到着　停止位置 ${Math.abs(st.error) < 0.05 ? 'ぴったり' : Math.abs(st.error).toFixed(1) + 'm' + (st.error > 0 ? ' 行き過ぎ' : ' 手前')}　+${Math.round(st.points)}`));
      e.on('boarded', (st) => { if (st.dep !== null) this.say('乗降完了。発車時刻になったらドアを閉めて発車'); });
      e.on('finished', () => setTimeout(() => this.running && this.sim === sim && this.result(), 1200));
      this._key = (ev) => this.key(ev); this._up = (ev) => { if (ev.key.toLowerCase() === 'h') this.horn = false; };
      window.addEventListener('keydown', this._key, true); window.addEventListener('keyup', this._up);
      this.el.onclick = (ev) => { const b = ev.target.closest('[data-k]'); if (b) { b.blur(); this.act(b.dataset.k); } };
      this.running = true; this.hello = () => this.say(o.auto ? '自動運転中。K で手動に切り替え' : '発車時刻になったら O でドアを閉め、W で加速');
      if (route.terrain.failed) this.hello = () => this.say("標高データの一部を取得できませんでした。その場所は平らになります");
      if (!RA._drove) { this.$('help').hidden = o.auto; RA._drove = true; }
    }
    $(id) { return document.getElementById('d-' + id); }
    say(t) { const el = this.$('msg'); el.textContent = t; el.classList.add('show'); clearTimeout(this._t); this._t = setTimeout(() => el.classList.remove('show'), 4000); }
    key(e) {
      const map = { arrowup: 'w', arrowdown: 's', ';': '+', '=': '+', '_': '-' }; let k = e.key.toLowerCase(); k = map[k] || k;
      if (e.ctrlKey || e.metaKey || !['w', 's', 'x', ' ', 'o', 'h', 'enter', 'c', 'm', 'l', 'k', 'v', 't', 'p', '1', '2', '3', '4', '+', '-'].includes(k)) return;
      if (this.wait) { if (e.key !== 'Enter' && e.key !== ' ') e.preventDefault(); return; }
      if (!this.$('result').hidden) return;
      e.preventDefault(); e.stopPropagation();
      if (e.repeat && !['w', 's', '+', '-'].includes(k)) return;
      this.act(k);
    }
    act(k) {
      const { sim } = this, t = sim.train, manual = () => { if (sim.autopilot.enabled) { sim.autopilot.enabled = false; this.say('手動運転に切り替えました'); } };
      if (k === 'w') { manual(); t.setHandle(t.handle + 1); this.$('help').hidden = true; } else if (k === 's') { manual(); if (t.handle > -t.spec.brakeNotches) t.setHandle(t.handle - 1); }
      else if (k === 'x') { manual(); t.setHandle(0); } else if (k === ' ') { manual(); t.setHandle(t.ebHandle); } else if (k === 'o') sim.service.toggleDoors();
      else if (k === 'h') this.horn = true; else if (k === 'enter') sim.safety.acknowledge(); else if (k === 'c') this.camera((this.view.mode + 1) % 4); else if (k === 'm') this.map.next(); else if (k === 'l') this.lcd.next(); else if (k >= '1' && k <= '4') this.camera(+k - 1);
      else if (k === '+' || k === '-') this.view.zoom(k === '+' ? 0.8 : 1.25); else if (k === 'top') this.view.bird.pitch = 1.55; else if (k === 'follow') this.view.bird.follow();
      else if (k === 'k') { sim.autopilot.enabled = !sim.autopilot.enabled; this.say(sim.autopilot.enabled ? '自動運転' : '手動運転'); } else if (k === 't') this.warp = { 1: 3, 3: 8, 8: 1 }[this.warp];
      else if (k === 'v') { const r = RA.setRange((RA.ranges.indexOf(RA.range) + 1) % RA.ranges.length); this.say('描画距離: ' + r.name + '(建物は約' + (RA.rangeFor(this.view.env).city / 1000).toFixed(1) + 'kmまで)'); }
      else if (k === 'p') { this.paused = !this.paused; if (!this.paused) this.say('再開'); } else if (k === 'help') this.$('help').hidden = !this.$('help').hidden;
      else if (k === 'exit') this.stop(); else if (k === 'again') { const a = this.args; this.stop(); this.start(...a); }
    }
    camera(i) { this.view.setCamera(i); this.say(['運転台', '外観: ドラッグで回す、ホイールで寄る・引く', '沿線', '俯瞰: ドラッグで移動、ホイールで寄る・引く、右ドラッグで回転'][i]); }
    depart() { if (!this.wait || !this.running) return; this.wait.close(); this.wait = null; this.acc = 0; this.hello(); if (this.mapMode) this.map.set(this.mapMode); if (this.lcdMode) this.lcd.set(this.lcdMode); }
    // 1コマ進める。途中でエラーが起きても画面の更新を止めない。何が起きたかは1度だけ知らせる
    frame(dt) {
      try { this._frame(dt); this.bad = 0; } catch (e) {
        this.bad = (this.bad || 0) + 1; if (this.bad === 1) console.error(e); if (!this.running) return; if (this.wait && this.bad > 5) this.depart();
        if (this.told !== e.message) { this.told = e.message; this.say('表示の一部でエラーが起きました: ' + e.message); }
      }
    }
    _frame(dt) {
      const DT = 1 / 60;
      if (this.wait) { // 街がそろうまで、時計を止めて待つ
        this.view.update(0, true); this.hud(); if (this.wait.scene(this.view.progress())) this.depart(); return;
      }
      if (!this.paused) { this.acc = Math.min(this.acc + dt * this.warp, 1.5); while (this.acc >= DT) { this.sim.step(DT); this.acc -= DT; } }
      this.rest += this.paused ? 0 : dt * this.warp; // 全画面の地図の間は3Dが見えないので、たまにだけ描く
      if (this.map.mode !== 2 || ++this.skip % 15 === 0) { this.view.update(this.rest); this.rest = 0; } this.map.update(); this.hud();
      if (this.view.city.plateau.used && !this.credited) { this.credited = true; this.$("credit").prepend("建物: 国土交通省 PLATEAU を加工して作成 ／ "); }
      if (this.view.ground.photo.used && !this.creditedPhoto) { this.creditedPhoto = true; this.$("credit").prepend("航空写真: 国土地理院 ／ "); }
      if (this.view.city.src.failed && !this.warned) { this.warned = true; this.say("沿線の建物データを取得できませんでした。線路だけで運転できます"); }
      if (this.audio) this.audio.update(this.paused, this.horn);
    }
    hud() {
      const { sim } = this, t = sim.train, S = sim.service, st = S.current, sig = sim.signalling.nextAfter(t.s), set = (id, h) => { const e = this.$(id); if (e._h !== h) { e.innerHTML = h; e._h = h; } }, clock = (x) => RA.hms(x);
      set('clock', clock(sim.time)); set('speed', `${Math.floor(t.kmh)}<small>km/h</small>`);
      const lim = sim.safety.limitKmh; set('limit', '制限 ' + lim); this.$('limit').className = t.kmh > lim ? 'over' : '';
      const waiting = ['boarding', 'ready'].includes(st.state);
      set('next', waiting ? `<b>${RA.esc(st.name)}</b> ${st.dep !== null ? clock(st.dep) + ' 発' + (sim.time < st.dep ? '　あと' + Math.ceil(st.dep - sim.time) + '秒' : '　発車できます') : '終点'}` : `次は <b>${RA.esc(st.name)}</b> ${S.distance >= 1000 ? (S.distance / 1000).toFixed(1) + ' km' : S.distance.toFixed(S.distance < 30 ? 1 : 0) + ' m'}　${clock(st.arr)} 着`);
      const row = (a, b, c = '') => `<tr><td>${a}</td><td class="num ${c}">${b}</td></tr>`, A = { ok: '正常', warn: '接近', brake: 'ブレーキ動作', emergency: '非常停止' }[sim.safety.state];
      set('info', (sig ? row('信号 ' + Math.round((sig.s - t.s) / 10) * 10 + 'm', RA.aspectNames[sig.aspect], 'asp' + sig.aspect) : '') + row("勾配", Math.round(t.grade || 0) + " ‰") + row("標高", Math.round(sim.route.at(t.s).y) + " m") + row("構造", RA.kindNames[sim.route.kindAt(t.s)]) + row('ATS', sim.safety.vigilance ? 'EB 確認を押す' : A, sim.safety.state !== 'ok' || sim.safety.vigilance ? 'alert' : '') + row('ドア', t.doorsClosed ? '閉' : '開') + row('得点', S.score));
      for (const d of this.$('notch').children) d.className = +d.dataset.n === t.handle ? 'on' : '';
      this.$('pos').style.width = t.s / sim.route.length * 100 + '%'; this.$('auto').className = sim.autopilot.enabled ? 'on' : ''; set('fast', this.warp + '倍速'); this.guide.update(); const V = this.view, zoom = this.$('zoom'), full = this.map.mode === 2; zoom.hidden = full || (V.mode !== 1 && V.mode !== 3); zoom.className = V.mode === 3 ? (V.bird.free ? 'bird free' : 'bird') : ''; this.$('paused').hidden = !this.paused || !this.$('result').hidden; set('pause', this.paused ? '再開' : '一時停止'); this.$('pause').className = this.paused ? 'on' : ''; this.$('mapbtn').className = this.map.mode ? 'on' : ''; this.lcd.update(); this.$('lcdbtn').className = this.lcd.mode ? 'on' : '';
    }
    result() {
      const S = this.sim.service, p = S.score / S.maxScore, el = this.$('result'); el.hidden = false; this.paused = true;
      el.innerHTML = `<div class="card"><h2>乗務終了</h2><p class="big">${S.score} <small>/ ${S.maxScore}</small>　${p >= 0.9 ? 'S' : p >= 0.75 ? 'A' : p >= 0.5 ? 'B' : 'C'}</p><table><tr><th>駅</th><th class="num">停止位置</th><th class="num">時刻</th></tr>${S.stops.slice(S.first + 1).map((x) => `<tr><td>${RA.esc(x.name)}</td><td class="num">${x.error === null ? '通過' : (x.error > 0 ? '+' : '') + x.error.toFixed(1) + 'm'}</td><td class="num">${x.actualArr === null ? '' : (x.actualArr - x.arr >= 0 ? '+' : '') + Math.round(x.actualArr - x.arr) + '秒'}</td></tr>`).join('')}</table>
        ${Object.entries(S.penalties).map(([k, v]) => `<p class="sub">${k} ×${v.count}　−${v.points}</p>`).join('')}<div class="row"><button class="primary" data-k="again">もう一度</button><button data-k="exit">地図に戻る</button></div></div>`;
    }
    stop() {
      if (!this.running) return;
      this.running = false; if (this.wait) { this.wait.close(); this.wait = null; } window.removeEventListener('keydown', this._key, true); window.removeEventListener('keyup', this._up);
      if (this.audio) this.audio.close(); if (!this.wait) { this.mapMode = this.map.mode; this.lcdMode = this.lcd.mode; } this.map.close(); this.lcd.close(); this.view.dispose(); this.el.innerHTML = ''; this.el.hidden = true; document.getElementById('game').hidden = false; this.app.refresh();
    }
  };
})(window.RA = window.RA || {});
