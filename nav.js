// Page numbers for the prototypes. Add a file here to add a page.
// Kept almost invisible so they stay out of screen recordings until hovered.
(() => {
  if (new URLSearchParams(location.search).has('rec')) return;   // ?rec hides the page numbers for recordings
  const PAGES = ['index.html', '2.html', '3.html', '4.html'];
  const file = location.pathname.split('/').pop();
  const here = Math.max(0, PAGES.indexOf(file));

  const style = document.createElement('style');
  style.textContent = `
    .pager { position: fixed; z-index: 100; display: flex; gap: 6px;
      right: max(10px, env(safe-area-inset-right, 0px)); bottom: max(8px, env(safe-area-inset-bottom, 0px));
      padding: 10px 12px; opacity: .06; transition: opacity .5s ease; mix-blend-mode: difference; }
    .pager:hover, .pager:focus-within { opacity: .85; }
    .pager a { font: 500 12px/1 ui-sans-serif, system-ui, sans-serif; letter-spacing: .04em;
      color: #fff; text-decoration: none; padding: 6px 7px; border-radius: 6px; }
    .pager a:hover, .pager a:focus-visible { background: rgba(255,255,255,.1); outline: none; }
    .pager a[aria-current] { text-decoration: underline; text-underline-offset: 4px; }`;
  document.head.append(style);

  const nav = document.createElement('nav');
  nav.className = 'pager';
  nav.setAttribute('aria-label', 'Prototypes');
  PAGES.forEach((href, i) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = i + 1;
    if (i === here) a.setAttribute('aria-current', 'page');
    nav.append(a);
  });
  document.body.append(nav);
})();
