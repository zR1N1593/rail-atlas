// アプリとしての追加(PWA)と、新しい版への切り替え。公開サイトで開いたときだけ働く(file:// や手元のサーバーでは何もしない)
(function (RA) {
  const app = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, local = /^(localhost|127\.|\[::1\])/.test(location.hostname) && !/[?&]pwa\b/.test(location.search);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), mac = !ios && /Macintosh.*Version\/(1[7-9]|[2-9]\d).*Safari/.test(navigator.userAgent), on = 'serviceWorker' in navigator && location.protocol.startsWith('http') && !local;
  let ask = null, next = null, going = false;
  const redraw = () => { const s = window.app && window.app.startScreen; if (s && !s.el.hidden && !s.picking) s.show(); };
  // 開始画面に出す欄
  RA.installPanel = () => {
    if (!on) return ''; if (next) return '<div class="get"><p>新しい版があります。セーブデータはそのまま残ります。</p><button class="primary" data-a="update">更新する</button></div>';
    if (app()) return ''; if (ask) return '<div class="get"><p>この端末にアプリとして追加できます。</p><button data-a="install">アプリを追加</button></div>';
    return ios ? '<div class="get"><p>アプリとして追加するには、共有ボタンから「ホーム画面に追加」を選びます。</p></div>' : mac ? '<div class="get"><p>アプリとして追加するには、「ファイル」メニューから「Dockに追加」を選びます。</p></div>' : '';
  };
  RA.install = async () => { if (!ask) return; const q = ask; ask = null; q.prompt(); await q.userChoice; redraw(); };
  RA.updateApp = () => { if (!next) return; going = true; next.postMessage('update'); };
  if (!on) return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; redraw(); });
  window.addEventListener('appinstalled', () => { ask = null; redraw(); });
  if (app() && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // セーブデータを自動で消されにくくする
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (going) location.reload(); });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => {
    const found = (w) => { if (w && navigator.serviceWorker.controller) { next = w; redraw(); } }; found(r.waiting);
    r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') found(w); }); });
    r.update().catch(() => {}); // 起動のたびに、新しい版がないか調べる(ネットがなければ何もしない)
  }).catch((e) => console.warn('アプリの保存に失敗しました', e)));
})(window.RA = window.RA || {});
