// Share buttons for tables, line-ups and teams: makes a picture of the view (with the app name, a title and the link)
// and opens the phone's share menu with the picture and the link. Where pictures can't be shared, the picture is saved
// and the link copied. Shared by Maravvi Score and Maravvi Fantasy; each app sets window.shareConfig:
//   { brand, logo, background, note?(), targets: [{ sel, title?(el), link?(el) }], toast?(msg) }
(() => {
  const cfg = () => window.shareConfig || {};
  let lib = null;
  const loadLib = () => (lib ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = '/vendor/html-to-image.js';
    s.onload = () => ok(window.htmlToImage); s.onerror = () => { lib = null; no(new Error('Could not load')); };
    document.head.append(s);
  }));
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>';
  const css = document.createElement('style');
  css.textContent = `
.share-row { display: flex; justify-content: flex-end; margin: 0 0 6px; }
.share-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border-radius: 99px; border: 1px solid var(--share-line, #8885); background: var(--share-bg, transparent); color: inherit; font: 600 .85rem/1 system-ui, sans-serif; cursor: pointer; }
.share-btn:hover { background: #8881; } .share-btn:focus-visible { outline: 3px solid var(--load-color, #f5a623); outline-offset: 2px; }
.shot-frame { position: fixed; left: -12000px; top: 0; padding: 18px; box-sizing: content-box; font-family: system-ui, sans-serif; }
.shot-h { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; } .shot-h img { width: 34px; height: 34px; border-radius: 8px; }
.shot-h b { display: block; font-size: 1.05rem; } .shot-h span { display: block; font-size: .9rem; opacity: .8; }
.shot-frame .table-wrap, .shot-frame .scroll, .shot-frame [class*=scroll] { overflow: visible !important; max-height: none !important; }
.shot-f { margin-top: 12px; font-size: .8rem; opacity: .85; display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.share-sheet-back { position: fixed; inset: 0; background: #0008; z-index: 9998; display: flex; align-items: flex-end; justify-content: center; }
.share-sheet { background: var(--share-sheet, #fff); color: var(--share-ink, #111); width: min(440px, 100%); border-radius: 16px 16px 0 0; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); display: grid; gap: 8px; font: 15px system-ui, sans-serif; }
@media (min-width: 600px) { .share-sheet-back { align-items: center; } .share-sheet { border-radius: 16px; } }
.share-sheet b { font-size: 1.05rem; margin-bottom: 4px; }
.share-opt { min-height: 46px; border-radius: 10px; border: 1px solid #8885; background: #8881; color: inherit; font: 600 15px system-ui, sans-serif; cursor: pointer; } .share-opt.cancel { background: none; }
@media print { .share-row { display: none; } }`;
  document.head.append(css);

  function toast(msg) {
    if (cfg().toast) return cfg().toast(msg);
    const t = document.createElement('div'); t.textContent = msg; t.setAttribute('role', 'status');
    t.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#111;color:#fff;padding:10px 16px;border-radius:10px;z-index:9999;font:14px system-ui';
    document.body.append(t); setTimeout(() => t.remove(), 3500);
  }
  /** The nearest heading before the element, with the page heading in front if different. */
  function titleFor(el) {
    const hs = [...document.querySelectorAll('h1, h2, h3')].filter((h) => h.offsetParent !== null && (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    const near = hs.at(-1), page = hs.find((h) => h.tagName === 'H1');
    const t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : '');
    return page && near && page !== near && !t(near).includes(t(page)) ? `${t(page)} · ${t(near)}` : t(near) || t(page) || document.title;
  }

  /* Lists of players: top 10, or all in pictures of 10 (at most 10 pictures) */
  const PER = 10, MAX_PICS = 10;
  function sheet(heading, options) {
    return new Promise((done) => {
      const back = document.createElement('div'); back.className = 'share-sheet-back';
      back.innerHTML = `<div class="share-sheet" role="dialog" aria-modal="true" aria-label="${esc(heading)}"><b>${esc(heading)}</b>${options.map((o, i) => `<button type="button" data-i="${i}" class="share-opt">${esc(o)}</button>`).join('')}<button type="button" data-i="-1" class="share-opt cancel">Cancel</button></div>`;
      const close = (v) => { back.remove(); removeEventListener('keydown', key); done(v); };
      const key = (e) => { if (e.key === 'Escape') close(-1); };
      back.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) close(Number(b.dataset.i)); else if (e.target === back) close(-1); });
      addEventListener('keydown', key); document.body.append(back); back.querySelector('.share-opt').focus();
    });
  }

  async function share(el, target, btn) {
    const rowSel = el.dataset.shotRows || target.rows;
    const n = rowSel ? el.querySelectorAll(rowSel).length : 0;
    let parts = [null];
    if (n > PER) {
      const pics = Math.min(MAX_PICS, Math.ceil(n / PER)), shown = Math.min(n, pics * PER);
      const pick = await sheet('Share this list', ['Top 10', `All ${shown}, in ${pics} pictures of 10`]);
      if (pick < 0) return;
      parts = pick === 0 ? [[0, PER]] : Array.from({ length: pics }, (_, i) => [i * PER, Math.min(n, (i + 1) * PER)]);
    }
    return render(el, target, btn, parts, rowSel);
  }

  async function render(el, target, btn, parts, rowSel) {
    const c = cfg(), title0 = el.dataset.shotTitle || (target.title && target.title(el)) || titleFor(el), url = (target.link && target.link(el)) || location.href;
    window.loading?.start();
    btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true');
    let frame; const files = []; let title = title0;
    try {
      const h2i = await loadLib();
      for (const part of parts) {
      title = part ? `${title0} · ${part[0] + 1}–${part[1]}` : title0;
      // Full width, so a table that scrolls sideways on a phone is pictured whole
      const w = Math.round(Math.min(900, Math.max(340, el.getBoundingClientRect().width, el.scrollWidth, ...[...el.querySelectorAll('table')].map((t) => t.scrollWidth))));
      frame = document.createElement('div'); frame.className = 'shot-frame';
      frame.style.width = `${w}px`; frame.style.background = c.background || '#fff'; frame.style.color = c.color || '#111';
      const copy = el.cloneNode(true); copy.querySelectorAll('.share-row, [data-noshot]').forEach((x) => x.remove());
      if (part) [...copy.querySelectorAll(rowSel)].forEach((r, i) => { if (i < part[0] || i >= part[1]) r.remove(); });
      copy.style.width = `${w}px`; copy.style.margin = '0';
      const note = c.note ? c.note() : '';
      frame.innerHTML = `<div class="shot-h">${c.logo ? `<img src="${esc(c.logo)}" alt="">` : ''}<div><b>${esc(c.brand || document.title)}</b><span>${esc(title)}</span></div></div>`;
      frame.append(copy);
      frame.insertAdjacentHTML('beforeend', `<div class="shot-f"><span>${esc(url.replace(/^https?:\/\//, ''))}</span>${note ? `<span>${esc(note)}</span>` : ''}</div>`);
      document.body.append(frame);
      const blob = await h2i.toBlob(frame, { pixelRatio: 2, backgroundColor: c.background || '#fff', cacheBust: false, style: { position: 'static', left: '0', top: '0', margin: '0' }, // drawn in place, not off-screen
        imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', filter: (n) => !(n.classList && n.classList.contains('share-btn')) });
      const name = `${(c.brand || 'maravvi').toLowerCase().replace(/\W+/g, '-')}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'share'}.png`;
      files.push(new File([blob], name, { type: 'image/png' }));
      frame.remove(); frame = null;
      }
      const text = `${title0}\n${url}`, many = files.length > 1;
      const send = async () => { await navigator.share({ files, title: title0, text }); };
      if (navigator.canShare && navigator.canShare({ files })) {
        try { await send(); return; } catch (e) {
          if (e.name === 'AbortError') return;
          // Several pictures can take longer than the browser waits after a tap: ask for one more tap
          if (e.name === 'NotAllowedError' && (await sheet(`${files.length} pictures ready`, ['Share now'])) === 0) { try { await send(); } catch { /* cancelled */ } return; }
        }
      }
      for (const f of files) {
        const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.addEventListener('click', (e) => e.stopPropagation()); // keep the page's own link router out of it
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
      try { await navigator.clipboard.writeText(url); toast(`${many ? `${files.length} pictures` : 'Picture'} saved and link copied.`); } catch { toast(`${many ? `${files.length} pictures` : 'Picture'} saved.`); }
    } catch (e) {
      console.error('[share]', e);
      try { await navigator.clipboard.writeText(url); toast('Could not make the picture. The link was copied.'); } catch { toast('Could not make the picture.'); }
    } finally {
      frame?.remove(); btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); window.loading?.stop();
    }
  }

  function decorate() {
    for (const t of cfg().targets || []) {
      document.querySelectorAll(t.sel).forEach((el) => {
        if (el.dataset.shareReady || !el.offsetParent) return;
        el.dataset.shareReady = '1';
        const row = document.createElement('div'); row.className = 'share-row';
        const b = document.createElement('button'); b.type = 'button'; b.className = 'share-btn'; b.innerHTML = `${ICON}<span>Share</span>`;
        b.setAttribute('aria-label', 'Share as a picture and link');
        b.addEventListener('click', () => share(el, t, b));
        row.append(b); el.before(row);
        if ('requestIdleCallback' in window) requestIdleCallback(() => loadLib().catch(() => {})); // ready before the tap
      });
    }
  }
  const start = () => { decorate(); new MutationObserver(() => decorate()).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
})();
