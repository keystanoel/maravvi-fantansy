// Loading feedback for every tap: a bar across the top of the screen, and the button or link that was tapped shows
// it is working (a spinner on buttons) until the data it asked for has arrived. Only requests that follow a tap, a
// form, a choice or a page change count, so live updates in the background never flash the bar.
// Shared by Maravvi Score and Maravvi Fantasy. Pages can also call window.loading.start() / .stop() themselves.
(() => {
  const css = document.createElement('style');
  css.textContent = `
#loadbar { position: fixed; top: 0; left: 0; right: 0; height: 3px; z-index: 9999; pointer-events: none; opacity: 0; transition: opacity .2s; overflow: hidden; }
#loadbar::before { content: ""; position: absolute; top: 0; bottom: 0; width: 40%; background: var(--load-color, #f5a623); border-radius: 0 2px 2px 0; animation: loadbar 1.1s ease-in-out infinite; }
html.loading #loadbar { opacity: 1; }
@keyframes loadbar { 0% { left: -40%; } 100% { left: 100%; } }
.is-busy { cursor: progress !important; }
a.is-busy, [role=tab].is-busy, .chips .is-busy, nav .is-busy { opacity: .6; }
button.is-busy, .btn.is-busy { position: relative; color: transparent !important; pointer-events: none; }
button.is-busy > *, .btn.is-busy > * { visibility: hidden; }
button.is-busy::after, .btn.is-busy::after { content: ""; position: absolute; inset: 0; margin: auto; width: 18px; height: 18px; border-radius: 50%;
  border: 2.5px solid var(--load-spin, currentColor); border-right-color: transparent; animation: loadspin .7s linear infinite; visibility: visible; }
.btn.is-busy::after, button.is-busy::after { border-color: var(--load-spin, #888); border-right-color: transparent; }
@keyframes loadspin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { #loadbar::before { animation: none; left: 0; width: 100%; opacity: .7; } button.is-busy::after, .btn.is-busy::after { animation-duration: 2s; } }`;
  document.head.append(css);
  const bar = document.createElement('div');
  bar.id = 'loadbar'; bar.setAttribute('aria-hidden', 'true');
  const status = document.createElement('div'); // announced to screen readers
  status.setAttribute('role', 'status'); status.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
  const mount = () => document.body.append(bar, status);
  if (document.body) mount(); else addEventListener('DOMContentLoaded', mount);

  let pending = 0, armedUntil = Date.now() + 3000, target = null, timer = null; // the first page load counts too
  const arm = (el) => { armedUntil = Date.now() + 900; target = el || null; };
  addEventListener('click', (e) => { const el = e.target.closest && e.target.closest('a[href], button, [role=button], [role=tab], summary'); if (el) arm(el); }, true);
  addEventListener('submit', (e) => arm(e.submitter || e.target.querySelector('[type=submit], button:not([type=button])')), true);
  addEventListener('change', (e) => arm(e.target), true);
  addEventListener('popstate', () => arm(null));
  addEventListener('hashchange', () => arm(null));

  function start() {
    if (++pending > 1) return;
    clearTimeout(timer);
    // Quick answers (under 0.15 s) show nothing, so the screen doesn't flicker
    timer = setTimeout(() => {
      document.documentElement.classList.add('loading');
      status.textContent = 'Loading';
      if (target && target.isConnected && Date.now() < armedUntil + 3000 && target.tagName !== 'SELECT' && target.tagName !== 'INPUT') { target.classList.add('is-busy'); target.setAttribute('aria-busy', 'true'); }
    }, 150);
  }
  function stop() {
    if (pending === 0 || --pending > 0) return;
    clearTimeout(timer);
    document.documentElement.classList.remove('loading');
    status.textContent = '';
    document.querySelectorAll('.is-busy').forEach((el) => { el.classList.remove('is-busy'); el.removeAttribute('aria-busy'); });
  }
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (Date.now() > armedUntil || /\/api\/live/.test(url)) return real(input, init);
    start();
    return real(input, init).finally(stop);
  };
  window.loading = { start, stop };
})();
