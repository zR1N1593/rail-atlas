// Trainsworld(anita.garden)の保存ファイル(.save)を読む。
// 形式は、自分で作った保存データを調べて分かったもの。公式の仕様ではないので、合わないデータはエラーにする。
//   gzip( 'TWG1' + 見出しの長さ(u32) + 見出しJSON + 線路網 )
//   線路網 = 'TWT6' + 基準点(f64×2) + 点の一覧 + 線路の一覧 + 路線の一覧 + 目印つきの追加情報
//   数は可変長整数。座標は前の点との差(mm)。地球の半径を6371008.8mとしたメルカトル図法
(function (RA) {
  const R = 6371008.8, D = 180 / Math.PI;
  const lonLat = (x, y) => ({ lon: x / 1000 / R * D, lat: 2 * Math.atan(Math.exp(y / 1000 / R)) * D - 90 });

  class Reader {
    constructor(b, p = 0) { this.b = b; this.p = p; this.parts = []; this.odds = []; }
    u() { let r = 0, m = 1, c; do { if (this.p >= this.b.length) throw new Error('途中で終わっています'); c = this.b[this.p++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; }
    s() { const v = this.u(); return v % 2 ? -(v + 1) / 2 : v / 2; }
    str() { const n = this.u(); if (n > 400 || this.p + n > this.b.length) throw new Error('名前を読めません'); const t = new TextDecoder().decode(this.b.subarray(this.p, this.p + n)); this.p += n; return t; }
    tag() { return String.fromCharCode(...this.b.subarray(this.p, this.p + 4)); }
    count(max = 200000) { const n = this.u(); if (n > max) throw new Error('数が大きすぎます'); return n; }
    // 一覧を1件ずつ読む。失敗したとき、どの一覧の何件目かを出せるように覚えておく
    list(name, each, max) { const s = { name, i: 0, from: this.p, at: this.p }; this.parts.push(s); s.n = this.count(max); for (; s.i < s.n; s.i++) { s.at = this.p; each(s.i); } s.to = this.p; }
    odd(text) { const s = this.parts[this.parts.length - 1]; if (this.odds.length < 20) this.odds.push(`${s.name} ${s.i + 1}件目: ${text}`); }
  }

  // → { header, nodes:[{lon,lat,level,name|null}], edges:[{a,b,tracks,tram,flags,pts:[{lon,lat,level}]}], lines:[{name,color,stops,path}] }
  RA.parseTrainsworld = async function (buffer, unpacked, info = {}) { // unpacked: 圧縮をほどき終えたら呼ぶ。info: 失敗の記録に使う見出しなどを入れる
    let raw = new Uint8Array(buffer);
    if (raw[0] === 0x1f && raw[1] === 0x8b) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const tag = (o) => String.fromCharCode(...raw.subarray(o, o + 4));
    if (tag(0) !== 'TWG1') throw new Error('Trainsworld の保存ファイルではありません');
    const n = new DataView(raw.buffer, raw.byteOffset).getUint32(4, true), header = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + n)));
    Object.assign(info, { unpacked: raw.length, track: tag(8 + n), header });
    if (!['TWT6', 'TWT7'].includes(tag(8 + n))) throw new Error('この版の保存データには対応していません(' + tag(8 + n) + ')。Trainsworld で開いて保存し直すと読めることがあります');
    if (unpacked) await unpacked(raw.length); return { header, ...RA.parseTrainsworldTrack(raw.subarray(8 + n)) };
  };
  RA.parseTrainsworldTrack = function (bytes) {
    const r = new Reader(bytes, 20);
    try { return String.fromCharCode(...bytes.subarray(0, 4)) === 'TWT7' ? RA.parseTWT7(r, lonLat) : parse6(r); } catch (e) { e.reader = r; throw e; } // 原因の記録(js/ui/faillog.js)に使う
  };
  function parse6(r) {
    const nodes = [], edges = [], lines = [];
    r.u();
    let x = 0, y = 0;
    r.list('点の一覧', () => {
      x += r.s(); y += r.s();
      const nd = { ...lonLat(x, y), x, y, level: r.s(), name: null }, tracks = r.u();
      if (tracks) { nd.platform = r.u(); nd.name = r.str(); }
      nodes.push(nd);
    });
    let a = 0;
    r.list('線路の一覧', () => {
      a += r.s(); const b = a + r.s(), flags = r.u(), pts = [];
      if (!nodes[a] || !nodes[b]) throw new Error('線路のつながりを読めません');
      let px = nodes[a].x, py = nodes[a].y;
      for (let k = r.count(); k > 0; k--) { px += r.s(); py += r.s(); const radius = r.u() / 1000; pts.push({ ...lonLat(px, py), radius, level: r.s() }); }
      edges.push({ a, b, tracks: flags & 3 || 2, tram: !!(flags & 512), flags, pts });
    });
    lines.push(...RA._twLines(r, nodes, edges));
    return { nodes, edges, lines, rest: r };
  }
  RA._twLines = function (r, nodes, edges) {
    const lines = [];
    r.list('路線の一覧', () => {
      const l = { name: r.str(), color: '#' + r.u().toString(16).padStart(6, '0').slice(-6), info: [] };
      for (let k = 0; k < 10; k++) l.info.push(r.u()); // 列車数や運転間隔など(使わない)
      const list = () => { const o = []; let v = 0; for (let k = r.count(); k > 0; k--) o.push(v += r.s()); return o; };
      l.stops = list(); l.path = list(); // path は 線路番号×2+向き
      if (l.stops.some((s) => !nodes[s]) || l.path.some((p) => !edges[p >> 1])) throw new Error('路線「' + l.name + '」を読めません');
      lines.push(l);
    }, 5000);
    // 路線のあとには必ず目印(LUI1 など)が続く。ずれて読んでいればここで気づける
    if (r.p < r.b.length && !/^L[A-Z0-9]{3}$/.test(String.fromCharCode(...r.b.subarray(r.p, r.p + 4)))) throw new Error('路線の一覧を正しく読めませんでした');
    return lines;
  };

  // 解読した内容 → このゲームの路線。[{ name, color, mode, km, stops:[{key,name,lon,lat}], vias:[[lon,lat]...], levels }]
  RA.convertTrainsworld = function (tw) { const it = steps(tw); let q; do q = it.next(); while (!q.done); return q.value; };
  // 1路線ごとに each(済んだ数, 全体) を待ちながら変換する(進み具合の表示用)
  RA.convertTrainsworldSlowly = async function (tw, each) { const it = steps(tw); let q; while (!(q = it.next()).done) await each(q.value, tw.lines.length); return q.value; };
  function* steps(tw) {
    if (tw.stations) return yield* convert7(tw); let nth = 0;
    const { nodes, edges } = tw, out = [], G = (y) => 1 / Math.cosh(y / 1000 / R); // その緯度での、図法のmm → 実際の長さの比
    for (const l of tw.lines) {
      yield nth++;
      let stops = l.stops.filter((s, i, a) => s !== a[i - 1]); if (stops.length < 2) continue;
      // 通る線路を順にたどって点の列にする
      const pts = []; let tram = 0;
      for (const p of l.path) {
        const e = edges[p >> 1], rev = p & 1, a = rev ? e.b : e.a, b = rev ? e.a : e.b; if (e.tram) tram++;
        if (!pts.length) pts.push({ ...nodes[a], node: a });
        const from = pts[pts.length - 1]; if (from.node !== a) { pts.length = 0; break; } // つながっていない
        const mid = corner([nodes[e.a], ...e.pts.map((q) => ({ ...q, ...xy(q) })), nodes[e.b]], G(nodes[e.a].y));
        pts.push(...(rev ? mid.reverse() : mid), { ...nodes[b], node: b });
      }
      const last = pts[pts.length - 1]; if (last && last.node === stops[0] && stops[stops.length - 1] !== stops[0]) stops.push(stops[0]); // 環状
      const n = stops.length; // 同じ道を戻る往復の書き方なら、片道にする
      if (n > 3 && n % 2 && stops.every((s, i) => s === stops[n - 1 - i])) stops = stops.slice(0, (n + 1) / 2);
      const vias = [], levels = []; let at = pts.findIndex((p) => p.node === stops[0]), km = 0;
      for (let i = 1; i < stops.length; i++) {
        let to = -1; if (at >= 0) for (let k = at + 1; k < pts.length; k++) if (pts[k].node === stops[i]) { to = k; break; }
        const A = nodes[stops[i - 1]], B = nodes[stops[i]], seg = to > 0 ? pts.slice(at, to + 1) : [A, B], g = G(A.y);
        const slim = simplify(seg, (tram ? 4 : 8) * 1000 / g, (tram ? 18 : 45) * 1000 / g), lv = seg.reduce((s, p) => s + (p.level || 0), 0) / seg.length;
        for (let k = 1; k < slim.length; k++) km += Math.hypot(slim[k].x - slim[k - 1].x, slim[k].y - slim[k - 1].y) * g / 1e6;
        vias.push(slim.slice(1, -1).map((p) => { const q = lonLat(p.x, p.y); return [q.lon, q.lat]; })); levels.push(lv > 0.5 ? 'elevated' : lv < -0.5 ? 'tunnel' : 'ground');
        if (to > 0) at = to;
      }
      const gap = km / (stops.length - 1), mode = tram > l.path.length / 2 ? 'tram' : gap > 15 ? 'hsr' : gap < 1.6 ? 'metro' : 'rail';
      out.push({ name: l.name, color: l.color, mode, km, vias, levels, stops: stops.map((s) => ({ key: s, name: nodes[s].name || '駅' + (s + 1), lon: nodes[s].lon, lat: nodes[s].lat })) });
    }
    return out;
  };
  RA.twTools = () => ({ corner, simplify, lonLat, G: (y) => 1 / Math.cosh(y / 1000 / R) });
  // 0.5 の線路網 → 路線
  function* convert7(tw) {
    const G = (y) => 1 / Math.cosh(y / 1000 / R), shapes = RA.twShape(tw, corner, G), out = [];
    for (const s of tw.stations.values()) if (s.platforms && shapes[s.edge]) { const p = RA.twAt(shapes[s.edge], s.at); Object.assign(s, p, lonLat(p.x, p.y)); }
    const seq = (tw.order || tw.lines.map((l, i) => i)).map((i) => tw.lines[i]);
    // 路線ごとに、実際に通る軌道を読む
    const ways = new Map(), good = (a) => (a || []).filter((s, i, b) => s !== b[i - 1] && tw.stations.get(s).x !== undefined);
    for (const l of seq) { const w = { out: RA.twWalk(tw, shapes, good(l.stops), l.path), back: RA.twWalk(tw, shapes, good(l.back), l.backPath) }; ways.set(l, w); }
    const stopped = new Map(); // 駅ごとの、列車が停まる線路(線路の端 a から見て左から何本目か)
    for (const l of seq) for (const [w, ids] of [[ways.get(l).out, good(l.stops)], [ways.get(l).back, good(l.back)]]) if (w) w.stops.forEach((s, i) => { if (!stopped.has(ids[i])) stopped.set(ids[i], new Set()); stopped.get(ids[i]).add(s.d ? s.lane : s.n - 1 - s.lane); });
    let nth = 0; for (const l of seq) {
      yield nth++; const ids = l.stops.filter((s, i, a) => s !== a[i - 1] && tw.stations.get(s).x !== undefined); if (ids.length < 2) continue;
      const vias = [], levels = [], profiles = [], tracks = [], lens = [], rads = [], rails = [], way = ways.get(l), run = {}; let km = 0, arrive, tram = 0, missing = 0;
      for (let i = 1; i < ids.length; i++) {
        const A = tw.stations.get(ids[i - 1]), B = tw.stations.get(ids[i]), path = way.out ? way.out.segs[i - 1] : RA.twPath(tw, shapes, A, B, arrive), g = G(A.y); let pts = [A, B], len = RA.dist(A, B) * 1000, ctl = null;
        const quad = {}, use = {};
        if (path) {
          arrive = path.dir; len = path.length; pts = []; ctl = [];
          for (const q of path.legs) {
            const mine = shapes[q.e].ctl.filter((c) => c.s >= Math.min(q.from, q.to) && c.s <= Math.max(q.from, q.to)); if (ctl.length || q !== path.legs[0]) { const N = tw.nodes[q.d ? tw.edges[q.e].a : tw.edges[q.e].b]; ctl.push({ x: N.x, y: N.y, r: 0 }); } ctl.push(...(q.d ? mine : [...mine].reverse()));
            const sh = shapes[q.e], lo = Math.min(q.from, q.to), hi = Math.max(q.from, q.to), mid = sh.p.filter((p, k) => sh.cum[k] > lo + 0.5 && sh.cum[k] < hi - 0.5), leg = [RA.twAt(sh, lo), ...mid, RA.twAt(sh, hi)];
            pts.push(...(q.d ? leg : leg.reverse())); const n = tw.edges[q.e].tracks; quad[n] = (quad[n] || 0) + hi - lo; if (tw.edges[q.e].tram) tram += hi - lo;
          }
        } else { arrive = undefined; missing++; }
        pts = pts.filter((p, k) => !k || Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) > 500);
        let d = 0; const cum = pts.map((p, k) => (d += k ? Math.hypot(p.x - pts[k - 1].x, p.y - pts[k - 1].y) : 0)), prof = []; // 高さの変わり目だけ残す
        pts.forEach((p, k) => { const v = Math.round((p.level || 0) * 5) / 5, last = prof[prof.length - 1]; if (!last || last[1] !== v || k === pts.length - 1 || (pts[k + 1] && Math.round((pts[k + 1].level || 0) * 5) / 5 !== v)) prof.push([Math.round(cum[k] / (d || 1) * 1000) / 1000, v]); });
        const avg = pts.reduce((s, p) => s + (p.level || 0), 0) / pts.length;
        ctl = ctl || []; vias.push(ctl.map((p) => { const q = lonLat(p.x, p.y); return [q.lon, q.lat]; })); rads.push(path ? ctl.map((p) => Math.round(p.r * 10) / 10) : null); levels.push(avg > 0.5 ? 'elevated' : avg < -0.5 ? 'tunnel' : 'ground'); profiles.push(prof);
        const main = +Object.entries(quad).sort((a, b) => b[1] - a[1]).map((e) => e[0])[0] || 2; tracks.push(main);
        const big = path && path.legs.filter((q) => tw.edges[q.e].tracks === main).sort((p, q) => Math.abs(q.to - q.from) - Math.abs(p.to - p.from))[0], dirs = big && tw.edges[big.e].dirs, own1 = dirs && dirs.length === main ? dirs.map((d) => (d ? { dir: d } : {})) : null; rails.push(own1 && (big.d ? own1 : RA.flipRails(own1))); // 線路1本ずつの向き
        // この区間で走る線路(進む向きに見て左から何本目か)。標準と違うときだけ残す
        const laneIn = (p) => { const w = {}; for (const q of p.legs) if (q.n === main) w[q.lane] = (w[q.lane] || 0) + Math.abs(q.to - q.from); return +Object.entries(w).sort((a, b) => b[1] - a[1])[0][0]; }, std = RA.ownIndex(main);
        if (main === 1 && way.out && way.back) { const B2 = good(l.back), k = B2.findIndex((s, j) => s === ids[i] && B2[j + 1] === ids[i - 1]), mine = new Set(path.legs.filter((q) => q.n === 1).map((q) => q.e)); if (k >= 0 && !way.back.segs[k].legs.some((q) => q.n === 1 && mine.has(q.e))) { tracks[tracks.length - 1] = 2; rails[rails.length - 1] = null; } } // 往路と復路が別々の1線を通るなら、あわせて複線とみなす
        if (way.out && laneIn(path) !== std) run[ids[i - 1] + '>' + ids[i]] = laneIn(path);
        if (way.back) { const B2 = good(l.back), k = B2.findIndex((s, j) => s === ids[i] && B2[j + 1] === ids[i - 1]); if (k >= 0) { const p = way.back.segs[k], ok = p.legs.some((q) => q.n === main); if (ok && laneIn(p) !== std) run[ids[i] + '>' + ids[i - 1]] = laneIn(p); } } lens.push(Math.round(len)); km += len / 1000;
      }
      // 駅のホームが付く軌道から、断面と番線を決める(向こうの記録: ホームは軌道の左(2)か右(3))
      const layouts = {}, plat = {};
      ids.forEach((k, i) => {
        const s = tw.stations.get(k), n = tw.edges[s.edge].tracks; if (!s.platforms) return;
        const fwd = way.out ? way.out.stops[i].d === 1 : (() => { const p = RA.twPath(tw, shapes, tw.stations.get(ids[i ? i - 1 : 0]), tw.stations.get(ids[i || 1])); return p ? p.legs[i ? p.legs.length - 1 : 0].d === 1 : true; })();
        // ホームが線路の左右どちらにあるかの記録から並びを決める。記録がなければ、どの線路に列車が停まるかで決める
        const used = stopped.get(k) || new Set(s.platforms.map((q) => q.track)), t = RA.platformsOf(n, s.faces) || RA.platformsFor(n, used), c = RA.checkLayout(fwd ? t : [...t].reverse().join('')); if (c.error) return;
        const lane = (w, st, x) => { const j = w ? st.indexOf(k) : -1; return j < 0 ? undefined : x ? n - 1 - w.stops[j].lane : w.stops[j].lane; }, out = way.out ? way.out.stops[i].lane : undefined, back = lane(way.back, good(l.back), true);
        if (n >= 3 || c.layout !== RA.defaultLayout(n)) layouts[k] = c.layout; if (out === undefined && back === undefined) return;
        if (n >= 3 || out > 0 || back === 0) plat[k] = { ...(out === undefined ? {} : { out }), ...(back === undefined ? {} : { back }) };
      });
      const gap = km / (ids.length - 1), deep = levels.reduce((a, v, i) => a + (v === 'tunnel' ? lens[i] : 0), 0) / 1000, mode = tram > km * 500 ? 'tram' : gap > 15 ? 'hsr' : deep > km * 0.6 ? 'metro' : 'rail', group = tw.groups.find((q) => q.id === l.group);
      out.push({ name: l.name, color: l.color, mode, km, vias, levels, profiles, tracks, rails, lens, rads, missing, layouts, plat, run, symbol: l.symbol || l.name.slice(0, 1), group: group ? group.name : null, cars: l.cars,
        periods: l.headway.some(Boolean) ? { trains: l.trains, headway: l.headway } : null, weekend: l.weekend || null,
        stops: ids.map((k) => { const s = tw.stations.get(k); return { key: k, name: s.name, lon: s.lon, lat: s.lat, ...(s.length ? { len: s.length } : {}) }; }) });
    }
    return out;
  }
  const xy = (q) => ({ x: q.lon / D * R * 1000, y: Math.log(Math.tan(Math.PI / 4 + q.lat / D / 2)) * R * 1000 });
  // 折れ点を曲線にして、曲線上の点を返す(両端の駅・点は含まない)。半径0は「入るだけ大きく」
  function corner(p, g) {
    const out = [], len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    for (let i = 1; i < p.length - 1; i++) {
      const a = p[i - 1], c = p[i], b = p[i + 1], la = len(a, c) || 1, lb = len(c, b) || 1, ux = (c.x - a.x) / la, uy = (c.y - a.y) / la, vx = (b.x - c.x) / lb, vy = (b.y - c.y) / lb;
      const th = Math.acos(RA.clamp(ux * vx + uy * vy, -1, 1)), room = Math.min(i > 1 ? la / 2 : la, i < p.length - 2 ? lb / 2 : lb);
      if (th < 0.01) { out.push(c); continue; }
      const t = c.radius ? Math.min(room, c.radius * 1000 / g * Math.tan(th / 2)) : room;
      for (const k of [0, 0.25, 0.5, 0.75, 1]) { const q = 1 - k; out.push({ x: c.x - ux * t * q * q + vx * t * k * k, y: c.y - uy * t * q * q + vy * t * k * k, level: c.level }); }
    }
    return out;
  }
  function simplify(p, tol, gap) { // 形をほとんど変えずに点を減らす
    const keep = new Set([0, p.length - 1]), stack = [[0, p.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop(), a = p[i], b = p[j], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1; let far = 0, at = -1;
      for (let k = i + 1; k < j; k++) { const t = RA.clamp(((p[k].x - a.x) * dx + (p[k].y - a.y) * dy) / l2, 0, 1), d = Math.hypot(a.x + dx * t - p[k].x, a.y + dy * t - p[k].y); if (d > far) { far = d; at = k; } }
      if (far > tol) { keep.add(at); stack.push([i, at], [at, j]); }
    }
    const q = [...keep].sort((a, b) => a - b).map((i) => p[i]), end = q[q.length - 1];
    return q.filter((c, i) => i === 0 || c === end || (Math.hypot(c.x - q[i - 1].x, c.y - q[i - 1].y) > gap && Math.hypot(c.x - end.x, c.y - end.y) > gap));
  }
  // 見出し(JSON)にある経営の状態 → このゲームの値。金額は向こうの内部単位(百万ドル)を、画面の表示と同じ1ドル150円で億円にする
  RA.twState = function (tw, lines) {
    const h = tw.header || {}, Y = 1.5, s = lines[0].stops[0], tz = Math.round(s.lon / 15) + 5, clock = (+h.clock || 0) / 60 + (tz > 12 ? tz - 24 : tz) * 60, time = Math.max(0, clock), f = h.fares || {}, nodes = Array.isArray(f.nodes) ? f.nodes : [];
    const fare = { base: Math.round((+f.base || 1.2) * 150), perKm: Math.round((+f.perKm || 0.1) * 1500) / 10 };
    const steps = nodes.slice(1, -1).map((n, i) => ({ km: n[0], perKm: Math.round((nodes[i + 2][1] - n[1]) / (nodes[i + 2][0] - n[0] || 1) * 1500) / 10 })); if (steps.length) fare.steps = steps;
    const history = (h.ledger || []).map((d) => ({ riders: +d.rides || 0, revenue: (+d.fares || 0) * Y, upkeep: ((+d.running || 0) + (+d.upkeep || 0)) * Y, construction: ((+d.build || 0) + (+d.trains || 0)) * Y, interest: 0 })), today = history.pop();
    const N = (v) => RA.num(+v), label = (k, a) => { const [t, n] = k.split(':'); return { circle: `環状線をつくる(${a.of || ''})`, line: `1路線で1日 ${N(n)} 人(${a.of || ''})`, station: `1駅で1日 ${N(n)} 人(${a.of || ''})`, trips: `全体で1日 ${N(n)} 人`, money: `よく稼ぐ路線(${a.of || ''})` }[t] || k; };
    const achievements = Object.entries(h.achievements || {}).map(([k, a]) => ({ label: label(k, a), day: Math.floor((+a.at || 0) / 86400) + 1 })).sort((a, b) => a.day - b.day);
    const mode = h.mode === 'sandbox' ? 'sandbox' : 'normal', cash = (+h.cash || 0) * Y;
    return { mode, cars: +h.fleet || 0, text: `${RA.dateOf(time)} ${Math.floor(time / 1440) + 1}日目・資金 ${RA.money(cash)}・初乗り ${fare.base}円・車両 ${N(h.fleet || 0)}両`,
      values: { time, cash, loan: (+h.loan || 0) * Y, fare, history: history.slice(-365), ...(today ? { today } : {}), extra: { source: 'Trainsworld', platforms: 2, release: String(h.release || ''), achievements } } };
  };
  // 読み込む路線に合う開始地点。既存の都市の外まで路線が延びていれば、沿線の駅を拠点として足す(人口は仮の値)
  RA.cityFor = function (lines) {
    const every = lines.flatMap((l) => l.stops), s = lines[0].stops, mid = s[s.length >> 1], near = RA.cities.map((c) => ({ c, d: RA.dist(c, mid) })).sort((a, b) => a.d - b.d)[0];
    const city = near.d < 25 ? near.c : { ...RA.genericCity(mid.lon, mid.lat), name: mid.name + '周辺' }, centres = [...city.centres]; let far = 0;
    for (const p of every) { const d = RA.dist(city, p); if (d > 60) continue; far = Math.max(far, d); if (centres.every(([, lon, lat]) => RA.dist({ lon, lat }, p) > 4.5)) centres.push([p.name, p.lon, p.lat, 32, 9, 2.8]); }
    return centres.length === city.centres.length ? city : { ...city, centres, radius: Math.ceil(Math.max(22, far + 4)) };
  };
})(window.RA = window.RA || {});
