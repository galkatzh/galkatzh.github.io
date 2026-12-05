/*
 * Builds the publications list from papers.bib and the news list from news.md.
 * Settings come from window.SITE in index.html. Nothing here needs editing.
 */
(function () {
  'use strict';

  var SITE = Object.assign({
    me: [],
    coauthors: {},
    newsLimit: 5,
    bib: 'papers.bib',
    news: 'news.md'
  }, window.SITE || {});

  /* ------------------------------------------------------------ helpers */

  function escapeText(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escapeAttr(s) {
    return escapeText(s).replace(/"/g, '&quot;');
  }
  // Lower case, no accents, letters only: for comparing names.
  function fold(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  }
  function isTrue(v) {
    return /^\s*(true|yes|1)\s*$/i.test(v || '');
  }
  function load(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
      return r.text();
    });
  }
  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  function externalize(root) {
    root.querySelectorAll('a[href^="http"]').forEach(function (a) {
      a.target = '_blank';
      a.rel = 'noopener';
    });
  }
  function loadError(container, file, err) {
    var hint = location.protocol === 'file:'
      ? ' Browsers block this for files opened directly; preview with <code>python3 -m http.server</code> instead.'
      : '';
    container.innerHTML = '<p class="muted">Could not load <a href="' + file + '">' + file + '</a>.' + hint + '</p>';
    console.error(err);
  }

  /* ------------------------------------------------------------ TeX to HTML */

  var ACCENTS = {
    "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄',
    '.': '̇', u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊'
  };
  var LETTERS = {
    ss: 'ß', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ',
    l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ', ldots: '…', dots: '…', LaTeX: 'LaTeX', TeX: 'TeX'
  };
  var FORMATS = [
    [/\\(?:emph|textit|textsl)\s*\{([^{}]*)\}/g, '<em>$1</em>'],
    [/\\textbf\s*\{([^{}]*)\}/g, '<strong>$1</strong>'],
    [/\\texttt\s*\{([^{}]*)\}/g, '<code>$1</code>'],
    [/\\textsc\s*\{([^{}]*)\}/g, '<span class="sc">$1</span>'],
    [/\\href\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, function (_, u, t) { return '<a href="' + u.replace(/"/g, '%22') + '">' + t + '</a>'; }],
    [/\\url\s*\{([^{}]*)\}/g, function (_, u) { return '<a href="' + u.replace(/"/g, '%22') + '">' + u + '</a>'; }],
    [/\{\\(?:em|it|itshape|sl)\s+([^{}]*)\}/g, '<em>$1</em>'],
    [/\{\\(?:bf|bfseries)\s+([^{}]*)\}/g, '<strong>$1</strong>'],
    [/\{\\(?:tt|ttfamily)\s+([^{}]*)\}/g, '<code>$1</code>'],
    [/\{\\(?:sc|scshape)\s+([^{}]*)\}/g, '<span class="sc">$1</span>'],
    [/\\[A-Za-z]+\*?\s*\{([^{}]*)\}/g, '$1'], // any other command: keep its argument
    [/\{([^{}]*)\}/g, '$1']                    // plain {group}
  ];

  function texText(s) {
    s = escapeText(s)
      .replace(/\\\\/g, ' ')
      .replace(/\\&amp;/g, '&amp;')
      .replace(/\\([%#_])/g, '$1')
      .replace(/\\\{/g, '&#123;')
      .replace(/\\\}/g, '&#125;')
      .replace(/\\([`'^"~=.])\s*(?:\{\s*\\?([A-Za-z])\s*\}|\\?([A-Za-z]))/g, function (_, a, b, c) {
        return (b || c) + ACCENTS[a];
      })
      .replace(/\\([uvHckr])(?:\s*\{\s*\\?([A-Za-z])\s*\}|\s+([A-Za-z]))/g, function (_, a, b, c) {
        return (b || c) + ACCENTS[a];
      })
      .replace(/\\(ss|aa|AA|ae|AE|oe|OE|ldots|dots|LaTeX|TeX|o|O|l|L|i|j)(?![A-Za-z])(?:\{\}|\s*)/g, function (_, l) {
        return LETTERS[l];
      })
      .replace(/(^|[^/:])~/g, '$1&nbsp;')
      .replace(/---/g, '—')
      .replace(/--/g, '–')
      .replace(/``/g, '“')
      .replace(/''/g, '”');
    for (var pass = 0; pass < 10; pass++) {
      var before = s;
      FORMATS.forEach(function (f) { s = s.replace(f[0], f[1]); });
      if (s === before) break;
    }
    return s
      .replace(/\\[A-Za-z]+\*?\s*/g, '') // drop commands we do not know
      .replace(/[{}]/g, '')
      .replace(/\s+/g, ' ')
      .normalize('NFC');
  }

  // Math ($...$, $$...$$, \(...\), \[...\]) is kept as TeX for KaTeX; the rest is converted.
  function texToHtml(s) {
    if (!s) return '';
    s = String(s).replace(/\\\$/g, '\u0000');
    var re = /\$\$([\s\S]+?)\$\$|\$([^$]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
    var out = '';
    var last = 0;
    var m;
    while ((m = re.exec(s))) {
      var display = m[1] !== undefined || m[4] !== undefined;
      var tex = m[1] || m[2] || m[3] || m[4];
      out += texText(s.slice(last, m.index));
      out += '<span class="math" data-display="' + (display ? 1 : 0) + '" data-tex="' + escapeAttr(tex) + '">' +
        escapeText(m[0]) + '</span>';
      last = re.lastIndex;
    }
    out += texText(s.slice(last));
    return out.trim().replace(/\u0000/g, '$');
  }

  var katexReady;
  function renderMath(root) {
    var nodes = root.querySelectorAll('.math[data-tex]');
    if (!nodes.length) return;
    if (!katexReady) {
      var base = 'https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/';
      katexReady = new Promise(function (resolve, reject) {
        var css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = base + 'katex.min.css';
        document.head.appendChild(css);
        var js = document.createElement('script');
        js.src = base + 'katex.min.js';
        js.onload = function () { resolve(window.katex); };
        js.onerror = reject;
        document.head.appendChild(js);
      });
    }
    katexReady.then(function (katex) {
      nodes.forEach(function (n) {
        try {
          katex.render(n.getAttribute('data-tex'), n, { displayMode: n.getAttribute('data-display') === '1', throwOnError: false });
          n.removeAttribute('data-tex');
        } catch (e) { /* leave the TeX source showing */ }
      });
    }).catch(function () { /* offline: TeX source stays visible */ });
  }

  /* ------------------------------------------------------------ authors */

  // Splits on a separator that is outside {braces}.
  function splitTop(s, sep) {
    var parts = [];
    var depth = 0;
    var start = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (depth === 0) {
        sep.lastIndex = 0;
        var m = sep.exec(s.slice(i));
        if (m && m.index === 0) {
          parts.push(s.slice(start, i));
          i += m[0].length - 1;
          start = i + 1;
        }
      }
    }
    parts.push(s.slice(start));
    return parts.map(function (p) { return p.trim(); }).filter(Boolean);
  }

  function parseAuthors(s) {
    if (!s) return [];
    var names = splitTop(s.replace(/\s+/g, ' '), /^\sand\s/i);
    // Some sources write "First Last, First Last" instead of using "and".
    if (names.length === 1) {
      var bits = splitTop(names[0], /^,/);
      if (bits.length > 1 && bits.every(function (b) { return /\s/.test(b); }) && !/^[a-z]/.test(bits[0])) {
        names = bits;
      }
    }
    return names.map(function (n) {
      if (/^others$/i.test(n)) return 'et al.';
      var p = splitTop(n, /^,/);
      if (p.length === 2) return p[1] + ' ' + p[0];
      if (p.length === 3) return p[2] + ' ' + p[0] + ', ' + p[1];
      return n;
    });
  }

  var MY_NAMES = SITE.me.map(fold);
  var COAUTHORS = {};
  Object.keys(SITE.coauthors).forEach(function (k) { COAUTHORS[fold(k)] = SITE.coauthors[k]; });

  function authorsHtml(s) {
    var names = parseAuthors(s).map(function (n) {
      var html = texToHtml(n).replace(/ (?![^<]*>)/g, '&nbsp;'); // keep each name on one line
      var key = fold(texToHtml(n).replace(/<[^>]+>/g, ''));
      if (MY_NAMES.indexOf(key) >= 0) return '<span class="me">' + html + '</span>';
      if (COAUTHORS[key]) return '<a href="' + escapeAttr(COAUTHORS[key]) + '">' + html + '</a>';
      return html;
    });
    if (names.length <= 2) return names.join(' and ');
    return names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
  }

  /* ------------------------------------------------------------ publications */

  var LINK_FIELDS = [
    ['code', 'code'], ['slides', 'slides'], ['poster', 'poster'], ['video', 'video'],
    ['website', 'website'], ['html', 'website'], ['blog', 'blog']
  ];
  var BIBTEX_HIDDEN = [
    'abstract', 'selected', 'hidden', 'pdf', 'code', 'slides', 'poster', 'video', 'website',
    'html', 'blog', 'venue', 'preview', 'timestamp', 'biburl', 'bibsource'
  ];
  var MONTH_MACROS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i;

  function arxivId(f) {
    if (f.arxiv) return f.arxiv.replace(/^arxiv:/i, '').trim();
    var prefix = (f.archiveprefix || f.eprinttype || '').toLowerCase();
    var e = (f.eprint || '').trim();
    if (e && (prefix === 'arxiv' || /^\d{4}\.\d{4,5}(v\d+)?$/.test(e))) return e;
    return '';
  }

  function venueOf(f) {
    return f.venue || f.journal || f.booktitle ||
      (arxivId(f) ? 'arXiv preprint' : '') ||
      f.howpublished || f.school || f.institution || f.publisher || '';
  }

  function bibtexOf(entry) {
    var kept = {};
    entry.raw.forEach(function (r) {
      if (BIBTEX_HIDDEN.indexOf(r.name.toLowerCase()) < 0) kept[r.name.toLowerCase()] = r;
    });
    var rows = Object.keys(kept).map(function (k) { return kept[k]; });
    var width = rows.reduce(function (w, r) { return Math.max(w, r.name.length); }, 0);
    var body = rows.map(function (r) {
      var src = r.source;
      var plain = /^(\{|"|\d)/.test(src) && src.indexOf('#') < 0;
      if (!plain && !MONTH_MACROS.test(src)) src = '{' + entry.fields[r.name.toLowerCase()] + '}';
      return '  ' + (r.name + ' '.repeat(width)).slice(0, width) + ' = ' + src;
    });
    return '@' + entry.type + '{' + entry.key + ',\n' + body.join(',\n') + '\n}';
  }

  function pubHtml(entry) {
    var f = entry.fields;
    var id = entry.domId;
    var arxiv = arxivId(f);
    var arxivUrl = arxiv ? 'https://arxiv.org/abs/' + arxiv : '';
    var doiUrl = f.doi ? 'https://doi.org/' + f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '') : '';
    var main = f.url || arxivUrl || doiUrl || f.pdf || '';

    var links = [];
    if (f.abstract) {
      links.push('<button type="button" class="tag" data-c="yellow" aria-expanded="false" aria-controls="' + id + '-abs">abstract</button>');
    }
    function link(label, url, color) {
      links.push('<a class="tag" data-c="' + color + '" href="' + escapeAttr(url) + '">' + label + '</a>');
    }
    if (f.pdf) link('pdf', f.pdf, 'red');
    if (arxivUrl) link('arxiv', arxivUrl, 'blue');
    if (doiUrl) link('doi', doiUrl, 'paper');
    LINK_FIELDS.forEach(function (lf) { if (f[lf[0]]) link(lf[1], f[lf[0]], 'paper'); });
    if (f.url && !(arxiv && f.url.indexOf(arxiv) >= 0) && !(f.doi && f.url.indexOf(f.doi) >= 0) && f.url !== f.pdf) {
      link('link', f.url, 'paper');
    }
    links.push('<button type="button" class="tag" data-c="ink" aria-expanded="false" aria-controls="' + id + '-bib">bibtex</button>');

    var venue = venueOf(f);
    var title = texToHtml(f.title || '(untitled)');

    return '<article class="pub' + (entry.selected ? ' is-selected' : '') + '" id="' + id + '">' +
      '<h4 class="pub-title">' + (main ? '<a href="' + escapeAttr(main) + '">' + title + '</a>' : title) + '</h4>' +
      (f.author ? '<p class="pub-authors">' + authorsHtml(f.author) + '</p>' : '') +
      (venue ? '<p class="pub-venue">' + texToHtml(venue) + (f.note ? ' · ' + texToHtml(f.note) : '') + '</p>' : '') +
      '<div class="pub-links">' + links.join('') + '</div>' +
      (f.abstract ? '<div class="pub-abstract" id="' + id + '-abs" hidden><p>' + texToHtml(f.abstract) + '</p></div>' : '') +
      '<div class="pub-bibtex" id="' + id + '-bib" hidden><pre>' + escapeText(bibtexOf(entry)) + '</pre>' +
      '<button type="button" class="copy">copy</button></div>' +
      '</article>';
  }

  function renderPubs(entries) {
    var list = document.getElementById('pub-list');
    var filter = document.getElementById('pub-filter');
    if (!list) return;

    var usedIds = {};
    var pubs = entries
      .filter(function (e) { return !isTrue(e.fields.hidden); })
      .map(function (e, i) {
        e.index = i;
        e.domId = 'pub-' + (slug(e.key) || 'entry');
        if (usedIds[e.domId]) e.domId += '-' + i;
        usedIds[e.domId] = true;
        e.year = parseInt(e.fields.year, 10) || 0;
        e.month = parseInt(e.fields.month, 10) || 0;
        e.selected = isTrue(e.fields.selected);
        return e;
      })
      .sort(function (a, b) { return (b.year - a.year) || (b.month - a.month) || (a.index - b.index); });

    if (!pubs.length) {
      list.innerHTML = '<p class="muted">No publications yet.</p>';
      return;
    }

    var selectedCount = pubs.filter(function (p) { return p.selected; }).length;
    var state = selectedCount ? 'selected' : 'all';

    function draw() {
      var shown = pubs.filter(function (p) { return state === 'all' || p.selected; });
      var groups = [];
      shown.forEach(function (p) {
        var g = groups[groups.length - 1];
        if (!g || g.year !== p.year) groups.push(g = { year: p.year, items: [] });
        g.items.push(p);
      });
      list.setAttribute('data-filter', state);
      list.innerHTML = groups.map(function (g) {
        return '<section class="year-group"><h3 class="year">' + (g.year || '—') + '</h3>' +
          '<div class="year-items">' + g.items.map(pubHtml).join('') + '</div></section>';
      }).join('');
      externalize(list);
      renderMath(list);
    }

    if (filter && selectedCount && selectedCount < pubs.length) {
      filter.innerHTML =
        '<button type="button" data-filter="selected">selected <span class="count">' + selectedCount + '</span></button>' +
        '<button type="button" data-filter="all">all <span class="count">' + pubs.length + '</span></button>';
      filter.setAttribute('role', 'group');
      filter.setAttribute('aria-label', 'Show publications');
      var sync = function () {
        filter.querySelectorAll('button').forEach(function (b) {
          b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === state));
        });
      };
      filter.addEventListener('click', function (ev) {
        var b = ev.target.closest('button[data-filter]');
        if (!b || b.getAttribute('data-filter') === state) return;
        state = b.getAttribute('data-filter');
        sync();
        draw();
      });
      sync();
    }

    list.addEventListener('click', function (ev) {
      var toggle = ev.target.closest('button[aria-controls]');
      if (toggle) {
        var panel = document.getElementById(toggle.getAttribute('aria-controls'));
        var open = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(open));
        panel.hidden = !open;
        return;
      }
      var copy = ev.target.closest('button.copy');
      if (copy) {
        var text = copy.parentNode.querySelector('pre').textContent;
        navigator.clipboard.writeText(text).then(function () {
          copy.textContent = 'copied';
          setTimeout(function () { copy.textContent = 'copy'; }, 1500);
        });
      }
    });

    draw();
  }

  /* ------------------------------------------------------------ markdown (news) */

  function inlineMd(s) {
    var stash = [];
    function keep(html) { stash.push(html); return '\u0001' + (stash.length - 1) + '\u0002'; }

    s = s
      .replace(/`([^`]+)`/g, function (_, c) { return keep('<code>' + escapeText(c) + '</code>'); })
      .replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, function (_, alt, src, t) {
        return keep('<img src="' + escapeAttr(src) + '" alt="' + escapeAttr(alt) + '"' + (t ? ' title="' + escapeAttr(t) + '"' : '') + '>');
      })
      .replace(/\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, function (_, text, href, t) {
        return keep('<a href="' + escapeAttr(href) + '"' + (t ? ' title="' + escapeAttr(t) + '"' : '') + '>') + text + keep('</a>');
      })
      .replace(/<(https?:\/\/[^>\s]+)>/g, function (_, u) { return keep('<a href="' + escapeAttr(u) + '">' + escapeText(u) + '</a>'); })
      .replace(/<\/?[A-Za-z][^>]*>|<!--[\s\S]*?-->/g, function (tag) { return keep(tag); }) // inline HTML passes through
      .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, function (u) { return keep('<a href="' + escapeAttr(u) + '">' + escapeText(u) + '</a>'); });

    s = s
      .replace(/&(?!#?\w+;)/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
      .replace(/\*(?=\S)([^*]*?\S)\*/g, '<em>$1</em>')
      .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
      .replace(/ {2,}\n|\\\n/g, '<br>');

    return s.replace(/\u0001(\d+)\u0002/g, function (_, i) { return stash[+i]; });
  }

  function markdown(md) {
    var blocks = md.replace(/\r\n?/g, '\n').split(/\n\s*\n/);
    return blocks.map(function (b) {
      b = b.replace(/^\n+|\s+$/g, '');
      if (!b) return '';
      if (/^\s*<(p|div|ul|ol|figure|img|iframe|video|table|blockquote)[\s>]/i.test(b)) return b;
      var lines = b.split('\n');
      if (lines.every(function (l) { return /^\s*([-*+]|\d+[.)])\s+/.test(l) || /^\s{2,}\S/.test(l); }) &&
          /^\s*([-*+]|\d+[.)])\s+/.test(lines[0])) {
        var ordered = /^\s*\d/.test(lines[0]);
        var items = [];
        lines.forEach(function (l) {
          if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) items.push(l.replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
          else items[items.length - 1] += '\n' + l.trim();
        });
        var tag = ordered ? 'ol' : 'ul';
        return '<' + tag + '>' + items.map(function (i) { return '<li>' + inlineMd(i) + '</li>'; }).join('') + '</' + tag + '>';
      }
      var h = /^(#{3,6})\s+(.*)$/.exec(b);
      if (h && lines.length === 1) return '<h4>' + inlineMd(h[2]) + '</h4>';
      if (lines.every(function (l) { return /^>/.test(l); })) {
        return '<blockquote>' + markdown(lines.map(function (l) { return l.replace(/^>\s?/, ''); }).join('\n')) + '</blockquote>';
      }
      return '<p>' + inlineMd(b) + '</p>';
    }).join('');
  }

  var MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  function parseNews(md) {
    md = md.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
    var items = [];
    var current = null;
    md.split('\n').forEach(function (line) {
      var h = /^##\s+(.+?)\s*#*\s*$/.exec(line);
      if (h && !/^###/.test(line)) {
        current = { heading: h[1], body: [] };
        items.push(current);
      } else if (current) {
        current.body.push(line);
      }
    });
    return items.map(function (it, i) {
      var d = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(it.heading.trim());
      var label = it.heading;
      var sortKey = '';
      var iso = '';
      if (d) {
        var y = d[1];
        var mo = d[2] ? +d[2] : 0;
        var day = d[3] ? +d[3] : 0;
        label = (day ? day + ' ' : '') + (mo ? MONTH_NAMES[mo - 1] + ' ' : '') + y;
        iso = y + (mo ? '-' + ('0' + mo).slice(-2) : '') + (day ? '-' + ('0' + day).slice(-2) : '');
        sortKey = y + ('0' + mo).slice(-2) + ('0' + day).slice(-2);
      }
      return { label: label, iso: iso, sortKey: sortKey, index: i, html: markdown(it.body.join('\n')) };
    }).sort(function (a, b) {
      if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? 1 : -1;
      return a.index - b.index;
    });
  }

  function renderNews(md) {
    var box = document.getElementById('news-list');
    if (!box) return;
    var items = parseNews(md);
    if (!items.length) {
      box.innerHTML = '<p class="muted">Nothing yet.</p>';
      return;
    }
    var limit = SITE.newsLimit || items.length;
    box.innerHTML = '<ol>' + items.map(function (it, i) {
      return '<li' + (i >= limit ? ' class="extra" hidden' : '') + '>' +
        '<time' + (it.iso ? ' datetime="' + it.iso + '"' : '') + '>' + escapeText(it.label) + '</time>' +
        '<div class="news-body">' + it.html + '</div></li>';
    }).join('') + '</ol>' +
      (items.length > limit ? '<button type="button" class="tag more" data-c="yellow">show all ' + items.length + '</button>' : '');
    var more = box.querySelector('.more');
    if (more) {
      more.addEventListener('click', function () {
        box.querySelectorAll('.extra').forEach(function (li) { li.hidden = false; });
        more.remove();
      });
    }
    externalize(box);
  }

  /* ------------------------------------------------------------ page bits */

  // Email links are assembled here to keep the address away from simple scrapers.
  document.querySelectorAll('a[data-email]').forEach(function (a) {
    a.href = 'mailto:' + a.getAttribute('data-email') + '@' + a.getAttribute('data-domain');
  });

  document.querySelectorAll('[data-year]').forEach(function (n) {
    n.textContent = new Date().getFullYear();
  });

  // The colour blocks cycle through the palette when clicked.
  var PALETTE = ['red', 'yellow', 'blue', 'paper'];
  document.querySelectorAll('.swatch').forEach(function (s) {
    s.addEventListener('click', function () {
      var i = PALETTE.indexOf(s.getAttribute('data-c'));
      s.setAttribute('data-c', PALETTE[(i + 1) % PALETTE.length]);
    });
  });

  externalize(document.querySelector('.hero') || document);
  externalize(document.querySelector('.about') || document);

  /* ------------------------------------------------------------ go */

  if (document.getElementById('pub-list')) {
    load(SITE.bib).then(function (text) {
      var result = BibTeX.parse(text);
      result.problems.forEach(function (p) { console.warn(SITE.bib + ':' + p.line + ': ' + p.message); });
      renderPubs(result.entries);
    }).catch(function (err) { loadError(document.getElementById('pub-list'), SITE.bib, err); });
  }

  if (document.getElementById('news-list')) {
    load(SITE.news).then(renderNews)
      .catch(function (err) { loadError(document.getElementById('news-list'), SITE.news, err); });
  }

  // Exposed for testing.
  window.__site = { renderMath: renderMath, texToHtml: texToHtml, parseAuthors: parseAuthors, markdown: markdown, parseNews: parseNews };
})();
