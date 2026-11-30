/* static pages: draw the figures (from qb/data/figs/, the files the app uses) and the maths (KaTeX) */
(function () {
  'use strict';
  var root = document.body.getAttribute('data-root') || '';
  var slots = Array.prototype.slice.call(document.querySelectorAll('[data-fig]'));
  var files = {};
  slots.forEach(function (el) {
    var key = el.getAttribute('data-fig'), file = key.replace(/#\d+$/, '').replace(/[^A-Za-z0-9-]+/g, '_');
    (files[file] = files[file] || []).push(el);
  });
  /* figures are fetched as they come near the screen, so a long page stays light */
  function load(file) {
    if (!files[file] || files[file].done) return; files[file].done = true;
    fetch(root + 'qb/data/figs/' + file + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (m) {
      files[file].forEach(function (el) {
        var f = m[el.getAttribute('data-fig')]; if (!f || !f.svg) { el.remove(); return; }
        var q = el.closest('.q'), t = q && q.querySelector('.qt p'), img = new Image();
        img.alt = 'Diagram for IGCSE Physics question ' + el.getAttribute('data-fig').replace(/#\d+$/, '') + (t ? ': ' + t.textContent.slice(0, 100) : '');
        img.width = Math.min(480, Math.round(f.w * 1.2)); img.height = Math.round(img.width * f.h / f.w); img.decoding = 'async';
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(f.svg);
        el.replaceChildren(img);
      });
    }).catch(function () { files[file].done = false; files[file].forEach(function (el) { el.firstChild && (el.firstChild.textContent = 'Diagram could not load. Open the question in the question bank.'); }); });
  }
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); load(e.target.getAttribute('data-fig').replace(/#\d+$/, '').replace(/[^A-Za-z0-9-]+/g, '_')); } }); }, { rootMargin: '800px 0px' });
    slots.forEach(function (el) { io.observe(el); });
  } else Object.keys(files).forEach(load);

  /* maths: only pages that have some load KaTeX */
  if (!/\\\(|\\\[/.test(document.getElementById('main').textContent)) return;
  var K = 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/';
  var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = K + 'katex.min.css'; document.head.appendChild(css);
  function js(src, cb) { var s = document.createElement('script'); s.src = src; s.onload = cb; document.head.appendChild(s); }
  js(K + 'katex.min.js', function () { js(K + 'contrib/auto-render.min.js', function () {
    window.renderMathInElement(document.getElementById('main'), { delimiters: [{ left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }], throwOnError: false });
  }); });
})();
