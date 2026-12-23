// 区間ごとの最高速度の設定欄(路線の詳細の中)
(function (RA) {
  const options = (max, now, auto) => `<option value="">${auto}</option>` + Array.from({ length: Math.floor((max - 25) / 5) + 1 }, (_, i) => max - i * 5).map((v) => `<option value="${v}" ${v === now ? 'selected' : ''}>${v}</option>`).join('');
  RA.speedPanel = function (g, l, open) {
    const max = RA.vehicles[l.mode].maxKmh, { sections: Q, at } = RA.lineSpeeds(g, l), name = (id) => RA.esc(g.station(id).name), time = (m) => { const s = Math.round(m * 60 / 5) * 5; return Math.floor(s / 60) + '分' + String(s % 60).padStart(2, '0'); }, same = Q.every((q) => q.set === Q[0].set) ? Q[0].set : undefined;
    return `<details id="speed-panel" ${open ? 'open' : ''}><summary><b>区間の最高速度</b></summary>
      <div class="row"><label>全区間を <select data-v="all">${same === undefined ? '<option value="mixed" selected disabled>区間ごと</option>' : ''}${options(max, same, '自動')}</select> km/h にする</label></div>
      <table><tr><th>区間</th><th class="num">最高 km/h</th><th class="num">所要</th></tr>${Q.map((q, i) => `<tr><td>${name(l.stops[i])} – ${name(l.stops[i + 1])}<div class="sub">${((q.to - q.from) / 1000).toFixed(1)} km${q.curve && q.curve < q.kmh ? '・曲線で ' + q.curve + ' まで落ちる' : ''}</div></td><td class="num"><select data-v="${i}" aria-label="最高速度">${options(max, q.set, '自動 ' + q.auto)}</select></td><td class="num">${time(at[i + 1] - at[i])}</td></tr>`).join('')}</table>
      <p class="sub">自動は、曲線のきつさに見合う速度です。上げても、曲線では曲線の制限まで落とします。所要時間とダイヤ、運転時の制限に反映されます。同じ線路を通る路線には共通です。</p></details>`;
  };
  RA.speedInput = (app, l, t) => app.do('sectionSpeed', { id: l.id, kmh: t.value === '' ? null : +t.value, ...(t.dataset.v === 'all' ? {} : { key: RA.edgeKey(l.stops[+t.dataset.v], l.stops[+t.dataset.v + 1], l.mode) }) });
})(window.RA = window.RA || {});
