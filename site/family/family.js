// The family blocks, shared by every product site. Load family.css and this script; the blocks draw themselves.
//   <div class="fam-bar" data-self="footfall"></div>         top bar: "X is now live" for one random sibling whose site answers
//   <nav class="fam-with" data-self="footfall"></nav>        "Works well with": the other products (data-shape="card" for a sidebar)
// The current product is never listed. Colours and type come from the page through --k-* variables (see family.css).
// Script attributes: data-root is where the sibling sites live (default "../", the GitHub Pages layout);
// data-base is where the marks live (default: this script's own folder).
(function () {
  'use strict';
  var CS = document.currentScript || { dataset: {}, src: '' };
  var BASE = CS.dataset.base || CS.src.replace(/[^/]*$/, '');
  var ROOT = CS.dataset.root || '../';
  var FAMILY = [
    { id: 'clonometer', name: 'Clonometer', line: 'Keeps a lifetime count of the clones of your repository.', job: 'repo', mark: 'marks/clonometer.svg' },
    { id: 'footfall', name: 'Footfall', line: 'Puts your repository numbers on your own site.', job: 'repo', mark: 'marks/footfall.svg' }
  ];
  function byId(id) { return FAMILY.filter(function (p) { return p.id === id; })[0]; }
  function href(p) { return ROOT + p.id + '/'; }
  // Matches escape in src/widget/render.js, except the apostrophe: the page text sits in double quotes.
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mark(p, size) { return '<img class="k-mark" src="' + BASE + p.mark + '" alt="" width="' + size + '" height="' + size + '">'; }
  var ARROW = '<svg class="k-arr" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9.5M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // The other products, closest in job first.
  function siblings(self) {
    var me = byId(self) || { job: '' };
    return FAMILY.filter(function (p) { return p.id !== self; }).sort(function (a, b) { return (b.job === me.job) - (a.job === me.job); });
  }

  // Top bar. It claims "live" only for a site that answers now, so there is no list to keep.
  function bar(el) {
    var pool = siblings(el.dataset.self).sort(function () { return Math.random() - 0.5; });
    if (el.dataset.pick) pool = [byId(el.dataset.pick)];
    el.hidden = true;
    (function next(k) {
      if (k >= pool.length) return;
      var p = pool[k];
      fetch(href(p), { method: 'HEAD' }).then(function (r) { if (!r.ok) throw 0; show(p); }).catch(function () { next(k + 1); });
    })(0);
    function show(p) {
      el.innerHTML = '<a href="' + href(p) + '">' + mark(p, 14) + '<span class="k-bar-name">' + esc(p.name) + ' is now live</span><span class="k-bar-line">' + esc(p.line) + '</span><span class="k-go">Visit ' + ARROW + '</span></a>';
      el.hidden = false;
    }
  }

  function withList(el) {
    var card = el.dataset.shape === 'card', h = '<p class="k-label">Works well with</p><ul>';
    siblings(el.dataset.self).forEach(function (p) {
      h += '<li><a href="' + href(p) + '">' + mark(p, card ? 22 : 18) + '<span class="k-n">' + esc(p.name) + '</span><span class="k-l">' + esc(p.line) + '</span>' + ARROW + '</a></li>';
    });
    el.innerHTML = h + '</ul>';
  }

  function all(sel, fn) { [].forEach.call(document.querySelectorAll(sel), fn); }
  all('.fam-bar', bar); all('.fam-with', withList);
})();
