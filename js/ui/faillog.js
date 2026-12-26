// 読み込みに失敗したときの、原因の表示と記録(ログ)。記録は画面に出すだけで、どこにも送らない
//   info = { name, size, stage(どの段階か), unpacked, track, header, line, lines } のうち、わかっているもの
(function (RA) {
  const KNOWN = ['17.2.0', '17.2.1']; // 読めることを確かめた TWT7 の版
  // 利用者に見せる、原因の一文
  RA.failCause = function (e, info = {}) {
    if (info.stage === '圧縮をほどく' && e instanceof TypeError) return 'ファイルが壊れているか、途中で切れています';
    if (e instanceof SyntaxError) return 'ファイルの形式が違います';
    if (e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError) return '読み込みの途中で、予期しないエラーが起きました';
    return e.message;
  };
  const where = (r) => { const s = r && r.parts[r.parts.length - 1]; return !s ? '' : s.to !== undefined ? `「${s.name}」を読み終えたあと` : s.n === undefined ? `「${s.name}」の件数` : `「${s.name}」の ${s.n}件中 ${s.i + 1}件目`; };
  const newer = (r) => !!(r && r.version && !KNOWN.includes(r.version.join('.')));
  RA.failText = function (e, info = {}, app = '') {
    const r = e.reader, h = info.header || {}, out = ['Rail Atlas 読み込みの記録', `日時: ${new Date().toISOString()}`, `Rail Atlas の版: ${app || '不明'}`, `ブラウザ: ${navigator.userAgent}`, '',
      `ファイル: ${info.name || '(ブラウザ内のセーブ)'}${info.size === undefined ? '' : ` / ${info.size} バイト`}${info.unpacked ? ` / ほどいた後 ${info.unpacked} バイト` : ''}`];
    if (info.header) out.push(`Trainsworld の版: ${h.release || '不明'} / format ${h.format} / level ${h.level}`);
    if (info.track) out.push(`線路網の形式: ${info.track}${r && r.version ? ' ' + r.version.join('.') + (newer(r) ? ' (確かめていない版)' : '') : ''}`);
    out.push('', `原因: ${RA.failCause(e, info)}`, `段階: ${info.stage || '不明'}`); if (info.line) out.push(`路線: ${info.line}`);
    if (r) {
      const s = r.parts[r.parts.length - 1]; out.push(`場所: ${where(r) || '先頭'} / 位置 ${r.p} / 全体 ${r.b.length}`, '', '読んだ一覧:', ...r.parts.map((q) => `  ${q.name}: ${q.n === undefined ? '件数を読めない' : q.n + '件'} / 位置 ${q.from}〜${q.to === undefined ? '(失敗)' : q.to}`));
      out.push('', '見慣れない値(原因の手がかり。失敗した場所より前にあることが多い):', ...(r.odds.length ? r.odds.map((t) => '  ' + t) : ['  なし']));
      const hex = (a, b) => [...r.b.subarray(Math.max(0, a), Math.max(0, b))].map((v) => v.toString(16).padStart(2, '0')).join(' '), at = s ? s.at : r.p; out.push('', `失敗した件の前のデータ: ${hex(at - 48, at)}`, `失敗した件からのデータ: ${hex(at, at + 48)}`);
    }
    if (info.lines) out.push('', `路線の内訳(${info.lines.length}件、先頭から50件まで):`, ...info.lines.slice(0, 50).map((l) => `  ${l.name}: 停車駅 ${l.stops.length}`));
    out.push('', `エラー: ${e.name}: ${e.message}`, String(e.stack || '').split('\n').filter((t) => /^\s*at |@/.test(t)).slice(0, 8).join('\n')); return out.join('\n').trimEnd() + '\n';
  };
  // 動いている版。公開版では、保存したファイルのまとまりの名前からわかる
  const version = async () => { try { const k = (await caches.keys()).filter((n) => n.startsWith('rail-atlas-')); return k.map((n) => n.slice(11)).join(', ') || '手元のファイル'; } catch (e) { return ''; } };
  RA.loadFailed = async function (app, e, info = {}) {
    console.warn(e); const text = RA.failText(e, info, await version()), r = e.reader, d = document.createElement('dialog'), at = where(r); d.className = 'wide fail';
    d.innerHTML = `<h2>読み込めませんでした</h2>${info.name ? `<p class="sub">${RA.esc(info.name)}</p>` : ''}<p><b>原因:</b> ${RA.esc(RA.failCause(e, info))}</p>
      <p class="sub">${RA.esc([info.stage && `「${info.stage}」の段階で止まりました。`, info.line && `路線「${info.line}」を直しているところです。`, at && `場所は${at}です。`].filter(Boolean).join(''))}</p>
      ${newer(r) || (info.track && !['TWT6', 'TWT7'].includes(info.track)) ? '<p>Trainsworld の新しい版で形式が変わり、まだ対応していない可能性があります。</p>' : ''}
      <details><summary>ログを見る</summary><textarea readonly rows="14" aria-label="ログ" style="width:100%;box-sizing:border-box;font:11px/1.5 monospace;white-space:pre;margin-top:8px"></textarea></details>
      <p class="sub">不具合を知らせるときは、このログを添えてください。ファイル名と、路線や駅の名前の一部が入ることがあります。自動では送られません。</p>
      <div class="row"><button class="primary" type="button" data-f="save">ログを保存</button><button type="button" data-f="copy">コピー</button><button type="button" data-f="close">閉じる</button></div>`;
    const box = d.querySelector('textarea'); box.value = text;
    d.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-f]'); if (!b) return; if (b.dataset.f === 'close') return d.close();
      if (b.dataset.f === 'save') { RA.saves.download(new Blob([text], { type: 'text/plain;charset=utf-8' }), 'rail-atlas-log-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.txt'); b.textContent = '保存しました'; return; }
      try { await navigator.clipboard.writeText(text); b.textContent = 'コピーしました'; } catch (x) { d.querySelector('details').open = true; box.focus(); box.select(); b.textContent = '選んだ文字をコピーしてください'; }
    });
    d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal();
  };
})(window.RA = window.RA || {});
