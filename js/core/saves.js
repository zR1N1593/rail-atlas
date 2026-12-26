// セーブ。ブラウザ内(localStorage)に複数保存し、ファイル書き出し/読み込みもできる。
(function (RA) {
  const KEY = 'rail-atlas.saves';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  RA.saves = {
    list() { return Object.values(read()).sort((a, b) => b.savedAt - a.savedAt); },
    put(game) {
      const all = read();
      all[game.id] = { id: game.id, city: game.city.name, mode: game.mode, day: RA.clock(game.time).day, savedAt: Date.now(), data: game.toJSON() };
      try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
    },
    data(id) { return read()[id].data; },
    load(id) { return RA.Game.fromJSON(read()[id].data); },
    remove(id) { const all = read(); delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); },
    download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
    exportFile(game) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(game)], { type: 'application/json' }));
      a.download = 'rail-atlas-' + game.id + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
  };
})(window.RA = window.RA || {});
