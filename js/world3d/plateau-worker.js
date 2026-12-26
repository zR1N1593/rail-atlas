// PLATEAU のタイル(3D Tiles: b3dm / glb、Draco 圧縮)を読む処理。別スレッドで動かす。
// この関数は文字列にして Worker に渡すので、外の変数は使えない。
(function (RA) {
  RA.plateauWorker = function (dracoFactory) {
    const D2R = Math.PI / 180, GRID = 4;
    const draco = new Promise((ok) => dracoFactory({ onModuleLoaded: (m) => ok(m) }));

    const geodetic = (x, y, z) => { // 地心直交座標 → 緯度経度(GRS80)
      const a = 6378137, e2 = 0.00669438002290, p = Math.hypot(x, y); let lat = Math.atan2(z, p * (1 - e2)), N = a;
      for (let i = 0; i < 5; i++) { N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2); lat = Math.atan2(z + e2 * N * Math.sin(lat), p); }
      return { lon: Math.atan2(y, x), lat, N, M: a * (1 - e2) / Math.pow(1 - e2 * Math.sin(lat) ** 2, 1.5), h: p / Math.cos(lat) - N };
    };
    const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
    const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const nodeMatrix = (n) => {
      if (n.matrix) return n.matrix;
      const [x, y, z, w] = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
      return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
    };

    // b3dm は大半が属性表(防災情報など)なので、先頭だけ読んで形状の位置を調べ、そこだけ取り寄せる
    async function load(url, photos) {
      const get = async (range) => { const r = await fetch(url, { headers: range ? { Range: 'bytes=' + range } : {}, signal: AbortSignal.timeout(60000) }); // 返事のない通信で読み込み全体が止まらないように
        if (!r.ok) throw new Error('HTTP ' + r.status); return { part: r.status === 206, buf: await r.arrayBuffer() }; };
      let head; try { head = await get('0-1023'); } catch (e) { return { buf: (await get()).buf }; }
      if (!head.part) return { buf: head.buf };
      const dv = new DataView(head.buf); if (head.buf.byteLength < 28 || dv.getUint32(0, true) !== 0x6d643362) return { buf: (await get()).buf };
      const a = dv.getUint32(12, true), off = 28 + a + dv.getUint32(16, true) + dv.getUint32(20, true) + dv.getUint32(24, true), end = dv.getUint32(8, true);
      if (a > 990) return { buf: (await get()).buf };
      const ft = a ? JSON.parse(new TextDecoder().decode(new Uint8Array(head.buf, 28, a))) : {}, center = Array.isArray(ft.RTC_CENTER) ? ft.RTC_CENTER : null;
      if (end - off > (photos ? 24e6 : 6e5)) { // 写真が大きすぎる、または不要: 写真より前(形状)だけを読む
        const h = await get(off + '-' + (off + 65535)), d = new DataView(h.buf), jl = d.getUint32(12, true);
        if (h.part && 20 + jl <= h.buf.byteLength) {
          const g = JSON.parse(new TextDecoder().decode(new Uint8Array(h.buf, 20, jl))), views = new Set((g.images || []).map((i) => i.bufferView)); let need = 0;
          g.bufferViews.forEach((v, i) => { if (!views.has(i)) need = Math.max(need, (v.byteOffset || 0) + v.byteLength); });
          return { buf: (await get(off + '-' + (off + 28 + jl + need - 1))).buf, rtc: center };
        }
      }
      const body = await get(off + '-' + (end - 1));
      return body.part ? { buf: body.buf, rtc: center } : { buf: body.buf };
    }

    // 写真を GPU 用の圧縮形式(BC1、1画素0.5バイト)に変える。元の解像度のまま使っても画像メモリーは縮小版より小さい
    function compress(img, w, h) {
      const bw = w >> 2, bh = h >> 2, out = new Uint8Array(bw * bh * 8), dv = new DataView(out.buffer), px = img.data; let o = 0;
      for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++, o += 8) {
        const base = (by * 4 * w + bx * 4) * 4; let r0 = 255, g0 = 255, b0 = 255, r1 = 0, g1 = 0, b1 = 0, mr = 0, mg = 0, mb = 0;
        for (let y = 0; y < 4; y++) for (let x = 0, p = base + y * w * 4; x < 4; x++, p += 4) { const r = px[p], g = px[p + 1], b = px[p + 2]; if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (b < b0) b0 = b; if (b > b1) b1 = b; mr += r; mg += g; mb += b; }
        mr /= 16; mg /= 16; mb /= 16; let cr = 0, cb = 0; // 緑に対する赤と青の増減の向き
        for (let y = 0; y < 4; y++) for (let x = 0, p = base + y * w * 4; x < 4; x++, p += 4) { const g = px[p + 1] - mg; cr += (px[p] - mr) * g; cb += (px[p + 2] - mb) * g; }
        const ir = (r1 - r0) >> 4, ig = (g1 - g0) >> 4, ib = (b1 - b0) >> 4; r0 += ir; r1 -= ir; g0 += ig; g1 -= ig; b0 += ib; b1 -= ib;
        if (cr < 0) { const t = r0; r0 = r1; r1 = t; } if (cb < 0) { const t = b0; b0 = b1; b1 = t; }
        let hi = ((r1 * 31 + 127) / 255 | 0) << 11 | ((g1 * 63 + 127) / 255 | 0) << 5 | ((b1 * 31 + 127) / 255 | 0), lo = ((r0 * 31 + 127) / 255 | 0) << 11 | ((g0 * 63 + 127) / 255 | 0) << 5 | ((b0 * 31 + 127) / 255 | 0);
        let ar = r1, ag = g1, ab = b1, zr = r0, zg = g0, zb = b0; if (hi < lo) { const t = hi; hi = lo; lo = t; ar = r0; ag = g0; ab = b0; zr = r1; zg = g1; zb = b1; }
        dv.setUint16(o, hi, true); dv.setUint16(o + 2, lo, true); if (hi === lo) continue;
        const dr = ar - zr, dg = ag - zg, db = ab - zb, k = 3 / (dr * dr + dg * dg + db * db || 1); let bits = 0;
        for (let y = 3; y >= 0; y--) for (let x = 3; x >= 0; x--) { const p = base + (y * w + x) * 4, t = ((px[p] - zr) * dr + (px[p + 1] - zg) * dg + (px[p + 2] - zb) * db) * k; bits = bits << 2 | (t > 2.5 ? 0 : t > 1.5 ? 2 : t > 0.5 ? 3 : 1); }
        dv.setUint32(o + 4, bits >>> 0, true);
      }
      return out;
    }
    function mipmaps(bitmap, limit) {
      let w = bitmap.width, h = bitmap.height; while (Math.max(w, h) > limit) { w >>= 1; h >>= 1; }
      let src = bitmap; const out = [], pow2 = (n) => (n & (n - 1)) === 0;
      if (!pow2(w) || !pow2(h) || w < 4 || h < 4) return null;
      for (;;) {
        const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
        const iw = Math.max(4, w), ih = Math.max(4, h); let data;
        if (w >= 4 && h >= 4) data = x.getImageData(0, 0, w, h); else { const p = new OffscreenCanvas(iw, ih).getContext('2d'); p.drawImage(c, 0, 0, iw, ih); data = p.getImageData(0, 0, iw, ih); }
        out.push({ data: compress(data, iw, ih), width: w, height: h });
        if (w === 1 && h === 1) return out;
        src = c; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      }
    }

    async function parse({ buf, rtc: center }, tileTransform, photos, bc1) { // → { P: 地心座標(三角形の羅列), B: 三角形ごとの建物番号, U: 写真の座標, H: 写真つきか, image }
      const dv = new DataView(buf), dec = new TextDecoder(); let at = 0, rtc = center || [0, 0, 0];
      if (dv.getUint32(0, true) === 0x6d643362) { // b3dm
        const a = dv.getUint32(12, true), b = dv.getUint32(16, true), c = dv.getUint32(20, true), d = dv.getUint32(24, true), ft = a ? JSON.parse(dec.decode(new Uint8Array(buf, 28, a))) : {};
        if (Array.isArray(ft.RTC_CENTER)) rtc = ft.RTC_CENTER;
        at = 28 + a + b + c + d;
      }
      if (dv.getUint32(at, true) !== 0x46546c67) throw new Error('glTF ではありません');
      const jl = dv.getUint32(at + 12, true), g = JSON.parse(dec.decode(new Uint8Array(buf, at + 20, jl))), bin = at + 20 + jl + 8;
      const ext = (g.extensions && g.extensions.CESIUM_RTC) || null; if (ext) rtc = ext.center;
      const T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, SZ = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
      const read = (i) => {
        const a = g.accessors[i], v = g.bufferViews[a.bufferView]; if (v.extensions) throw new Error('未対応の圧縮');
        const C = T[a.componentType], n = SZ[a.type], stride = v.byteStride || n * C.BYTES_PER_ELEMENT, off = bin + (v.byteOffset || 0) + (a.byteOffset || 0), out = new C(a.count * n), src = new DataView(buf);
        const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
        for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = src[get](off + k * stride + c * C.BYTES_PER_ELEMENT, true);
        return out;
      };
      // 写真はふつう1タイルに1枚。まれに2枚以上あるので、あとで1枚に並べる
      const images = []; const photoOf = (p) => {
        const m = p.material === undefined ? null : g.materials[p.material], t = m && m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture; if (!photos || !t || p.attributes.TEXCOORD_0 === undefined) return -1;
        const x = g.textures[t.index], i = x.extensions && x.extensions.EXT_texture_webp ? x.extensions.EXT_texture_webp.source : x.source, im = g.images && g.images[i];
        if (!im || im.bufferView === undefined || !/webp|jpeg|png/.test(im.mimeType || '')) return -1;
        const v = g.bufferViews[im.bufferView]; if (bin + (v.byteOffset || 0) + v.byteLength > buf.byteLength) return -1; // 大きすぎて写真を省いたタイル
        if (!images.includes(i)) images.push(i); return images.indexOf(i);
      };
      const parts = [];
      const prim = async (p, m) => {
        if (p.mode !== undefined && p.mode !== 4) return;
        const idName = ['_BATCHID', '_FEATURE_ID_0'].find((k) => p.attributes[k] !== undefined), dx = p.extensions && p.extensions.KHR_draco_mesh_compression; let pos, ids = null, idx = null, uvs = null; const sheet = photoOf(p), photo = sheet >= 0;
        if (dx) {
          const M = await draco, v = g.bufferViews[dx.bufferView], data = new Int8Array(buf, bin + (v.byteOffset || 0), v.byteLength), d = new M.Decoder(), mesh = new M.Mesh(), st = d.DecodeArrayToMesh(data, data.length, mesh);
          if (!st.ok()) throw new Error('Draco の復号に失敗');
          const n = mesh.num_points(), attr = (id, size) => { const at2 = d.GetAttributeByUniqueId(mesh, id), a = new M.DracoFloat32Array(); d.GetAttributeFloatForAllPoints(mesh, at2, a); const o = new Float32Array(n * size); for (let i = 0; i < o.length; i++) o[i] = a.GetValue(i); M.destroy(a); return o; };
          pos = attr(dx.attributes.POSITION, 3); if (idName && dx.attributes[idName] !== undefined) ids = attr(dx.attributes[idName], 1); if (photo) uvs = attr(dx.attributes.TEXCOORD_0, 2);
          const f = mesh.num_faces(), a = new M.DracoInt32Array(); idx = new Uint32Array(f * 3);
          for (let i = 0; i < f; i++) { d.GetFaceFromMesh(mesh, i, a); idx[i * 3] = a.GetValue(0); idx[i * 3 + 1] = a.GetValue(1); idx[i * 3 + 2] = a.GetValue(2); }
          M.destroy(a); M.destroy(mesh); M.destroy(d);
        } else { pos = read(p.attributes.POSITION); if (idName) ids = read(p.attributes[idName]); if (photo) uvs = read(p.attributes.TEXCOORD_0); if (p.indices !== undefined) idx = read(p.indices); }
        parts.push({ pos, ids, idx, uvs, m, sheet });
      };
      const walk = async (i, m) => { const n = g.nodes[i], w = mul(m, nodeMatrix(n)); if (n.mesh !== undefined) for (const p of g.meshes[n.mesh].primitives) await prim(p, w); for (const c of n.children || []) await walk(c, w); };
      for (const i of g.scenes[g.scene || 0].nodes) await walk(i, ID);
      let tris = 0; for (const p of parts) tris += (p.idx ? p.idx.length : p.pos.length / 3) / 3;
      const P = new Float64Array(tris * 9), B = new Uint32Array(tris), U = new Float32Array(tris * 6), H = new Uint8Array(tris); let o = 0, base = 0;
      const cols = Math.min(2, images.length) || 1, rows = images.length > 2 ? 2 ** Math.ceil(Math.log2(images.length / 2)) : 1; // 写真の並べ方
      for (const { pos, ids, idx, uvs, m, sheet } of parts) {
        const n = idx ? idx.length : pos.length / 3; let top = 0;
        for (let k = 0; k < n; k++) {
          const v = idx ? idx[k] : k, a = pos[v * 3], b = pos[v * 3 + 1], c = pos[v * 3 + 2];
          const x = m[0] * a + m[4] * b + m[8] * c + m[12], y = m[1] * a + m[5] * b + m[9] * c + m[13], z = m[2] * a + m[6] * b + m[10] * c + m[14];
          const X = x + rtc[0], Y = -z + rtc[1], Z = y + rtc[2], t = tileTransform; // glTF は y が上なので起こす
          P[o * 3] = t[0] * X + t[4] * Y + t[8] * Z + t[12]; P[o * 3 + 1] = t[1] * X + t[5] * Y + t[9] * Z + t[13]; P[o * 3 + 2] = t[2] * X + t[6] * Y + t[10] * Z + t[14];
          if (k % 3 === 0) { const id = ids ? Math.round(ids[v]) : 0; top = Math.max(top, id); B[o / 3] = base + id; H[o / 3] = uvs ? 1 : 0; }
          if (uvs) { U[o * 2] = (uvs[v * 2] + (images.length > 1 ? sheet % 2 : 0)) / cols; U[o * 2 + 1] = (uvs[v * 2 + 1] + (sheet >> 1)) / rows; }
          o++;
        }
        if (!ids) base += top + 1; // 番号がないデータは部品ごとに1棟とみなす
      }
      let bitmap = null, mips = null;
      if (images.length) { // 圧縮形式が使えない端末では、長辺2048までに縮める
        const open = (i) => { const im = g.images[i], v = g.bufferViews[im.bufferView]; return createImageBitmap(new Blob([new Uint8Array(buf, bin + (v.byteOffset || 0), v.byteLength)], { type: im.mimeType })); };
        if (images.length === 1) bitmap = await open(images[0]);
        else {
          const all = await Promise.all(images.map(open)), fit = (n, k) => Math.min(2 ** Math.ceil(Math.log2(n)), 4096 / k), w = fit(Math.max(...all.map((b) => b.width)), cols), h = fit(Math.max(...all.map((b) => b.height)), rows), c = new OffscreenCanvas(w * cols, h * rows), x = c.getContext('2d');
          all.forEach((b, i) => { x.drawImage(b, i % 2 * w, (i >> 1) * h, w, h); b.close(); }); bitmap = c.transferToImageBitmap();
        }
        if (bc1) { mips = mipmaps(bitmap, bc1); if (mips) { bitmap.close(); bitmap = null; } }
        const big = bitmap ? Math.max(bitmap.width, bitmap.height) : 0;
        if (big > 2048) { const small = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * 2048 / big), resizeHeight: Math.round(bitmap.height * 2048 / big), resizeQuality: 'medium' }); bitmap.close(); bitmap = small; }
      }
      return { P, B, U, H, bitmap, mips };
    }

    function convert({ P, B, U, H, bitmap, mips }, proj) {
      const nt = B.length; if (!nt) return null;
      let cx = 0, cy = 0, cz = 0; for (let i = 0; i < nt; i++) { cx += P[i * 9]; cy += P[i * 9 + 1]; cz += P[i * 9 + 2]; }
      cx /= nt; cy /= nt; cz /= nt;
      // タイルの中心で東・北・上の向きを決めて、路線の座標(m)へ変える
      const g = geodetic(cx, cy, cz), sl = Math.sin(g.lon), cl = Math.cos(g.lon), sp = Math.sin(g.lat), cp = Math.cos(g.lat);
      const ox = (g.lon / D2R - proj.lon0) * proj.kx, oz = -(g.lat / D2R - proj.lat0) * proj.kz, fx = proj.kx / D2R / ((g.N + g.h) * cp), fz = proj.kz / D2R / (g.M + g.h);
      const order = [...B.keys()].sort((a, b) => B[a] - B[b] || H[a] - H[b]), pos = new Float32Array(nt * 9);
      order.forEach((t, i) => { for (let k = 0; k < 3; k++) { const x = P[t * 9 + k * 3] - cx, y = P[t * 9 + k * 3 + 1] - cy, z = P[t * 9 + k * 3 + 2] - cz; pos[i * 9 + k * 3] = (-sl * x + cl * y) * fx; pos[i * 9 + k * 3 + 1] = cp * cl * x + cp * sl * y + sp * z; pos[i * 9 + k * 3 + 2] = (sp * cl * x + sp * sl * y - cp * z) * fz; } });
      const nor = new Float32Array(nt * 9), uv = new Float32Array(nt * 6), face = new Uint8Array(nt), list = [], cells = [];
      for (let a = 0; a < nt;) {
        const id = B[order[a]]; let b = a; while (b < nt && B[order[b]] === id) b++;
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (let i = a * 9; i < b * 9; i += 3) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); y0 = Math.min(y0, pos[i + 1]); y1 = Math.max(y1, pos[i + 1]); z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]); }
        const used = new Set(); let area = 0, photoAt = b;
        for (let t = a; t < b; t++) {
          const q = t * 9, ux = pos[q + 3] - pos[q], uy = pos[q + 4] - pos[q + 1], uz = pos[q + 5] - pos[q + 2], vx = pos[q + 6] - pos[q], vy = pos[q + 7] - pos[q + 1], vz = pos[q + 8] - pos[q + 2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
          const isWall = Math.abs(ny) < 0.3, hl = Math.hypot(nx, nz) || 1, photo = H[order[t]]; if (photo && photoAt === b) photoAt = t; face[t] = photo ? 2 : isWall ? 0 : 1;
          if (ny > 0.3) area += l * ny / 2;
          for (let k = 0; k < 3; k++) {
            const i = q + k * 3; nor[i] = nx; nor[i + 1] = ny; nor[i + 2] = nz;
            const j = t * 6 + k * 2; if (photo) { uv[j] = U[order[t] * 6 + k * 2]; uv[j + 1] = U[order[t] * 6 + k * 2 + 1]; } else if (isWall) { uv[j] = (pos[i] * nz - pos[i + 2] * nx) / hl / 12; uv[j + 1] = (pos[i + 1] - y0) / 13.2; } else uv[j] = uv[j + 1] = 0.01;
          }
          if (ny > 0.3) { // 屋根が覆うマス(重複の判定に使う)
            const X = [pos[q], pos[q + 3], pos[q + 6]].map((v) => (v + ox) / GRID), Z = [pos[q + 2], pos[q + 5], pos[q + 8]].map((v) => (v + oz) / GRID), area = (X[1] - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (Z[1] - Z[0]);
            for (let k = 0; k < 3; k++) used.add(Math.floor(X[k]) + ',' + Math.floor(Z[k]));
            for (let i = Math.floor(Math.min(...X)); i <= Math.max(...X); i++) for (let j = Math.floor(Math.min(...Z)); j <= Math.max(...Z); j++) {
              const px = i + 0.5, pz = j + 0.5, e = (m, n) => ((X[n] - X[m]) * (pz - Z[m]) - (px - X[m]) * (Z[n] - Z[m])) * Math.sign(area);
              if (e(0, 1) >= 0 && e(1, 2) >= 0 && e(2, 0) >= 0) used.add(i + ',' + j);
            }
          }
        }
        const c0 = cells.length / 2; for (const s of used) { const [i, j] = s.split(','); cells.push(+i, +j); }
        list.push({ start: a * 3, count: (b - a) * 3, photo: photoAt * 3, area, y0, h: y1 - y0, x0: x0 + ox, x1: x1 + ox, z0: z0 + oz, z1: z1 + oz, c0, c1: cells.length / 2 });
        a = b;
      }
      return { ox, oz, alt: g.h, pos, nor, uv, face, bitmap, mips, list, cells: new Int32Array(cells) };
    }

    self.onmessage = async ({ data }) => {
      try {
        const out = convert(await parse(await load(data.url, data.photos), data.transform || ID, data.photos, data.bc1), data.proj);
        self.postMessage({ id: data.id, out }, out ? [out.pos.buffer, out.nor.buffer, out.uv.buffer, out.face.buffer, out.cells.buffer, ...(out.bitmap ? [out.bitmap] : []), ...(out.mips || []).map((m) => m.data.buffer)] : []);
      } catch (e) { self.postMessage({ id: data.id, error: String(e.message || e) }); }
    };
  };
})(window.RA = window.RA || {});
