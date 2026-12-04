// Which backend this page talks to. If a BlunderFree server answers (self-hosted), use it;
// otherwise everything runs in the browser (the website). Add ?browser to the address to
// force the browser version on a self-hosted install.
import browser from './browser.js';
import server from './server.js';

let chosen;
export function backend() {
  chosen ??= (async () => {
    const forceBrowser = new URLSearchParams(location.search).has('browser') || sessionStorage.getItem('blunderfree.browser');
    if (forceBrowser) { sessionStorage.setItem('blunderfree.browser', '1'); return browser; }
    try {
      const r = await fetch('/api/me');
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
        const me = await r.json();
        if (me.mode === 'server') return server(me);
      }
    } catch {}
    return browser;
  })();
  return chosen;
}
