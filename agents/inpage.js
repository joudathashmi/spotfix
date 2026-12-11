// Detectors that run inside the tested page (passed to page.evaluate). Everything a detector needs is defined
// inside the function, because Playwright sends only the function's text to the browser.
// Returns raw observations in viewport coordinates; the engine turns them into findings.
function scan(opts) {
  const W = innerWidth, H = innerHeight, out = { occluded: [], stacked: [], strayLines: [], clipped: [], overflow: [], empty: [], taps: [], smallText: [], brokenImages: [], hygiene: [], language: null, deadLinks: [], links: [], meta: null };
  const css = el => getComputedStyle(el);
  const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return c && c !== 'transparent' ? 1 : 0; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
  const own = el => { let t = ''; for (const n of el.childNodes) if (n.nodeType === 3) t += n.nodeValue; return t.replace(/\s+/g, ' ').trim(); };
  const visible = (el, s) => { s = s || css(el); if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || parseFloat(s.opacity) < 0.05) return false; const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const fullyVisible = el => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = css(e); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return false; if (e.getAttribute('aria-hidden') === 'true' && e !== document.body) return false; } return true; };
  const R = r => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  const positioned = el => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const p = css(e).position; if (p === 'fixed' || p === 'sticky') return e; } return null; };
  const CAROUSEL = /swiper|slick|carousel|slider|marquee|embla|splide|glide|keen|flickity|ticker|scroller/i;
  const inCarousel = el => { for (let e = el, i = 0; e && e.nodeType === 1 && i < 12; e = e.parentElement, i++) if (CAROUSEL.test((e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className) + ' ' + (e.id || '') + ' ' + (e.getAttribute('aria-roledescription') || ''))) return true; return false; };
  const cls = el => String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || '').split(/\s+/).filter(c => c && !/[:[\]/]/.test(c) && c.length < 40);
  const sel = el => {
    if (!el || el.nodeType !== 1) return '';
    const parts = [];
    for (let e = el, i = 0; e && e.nodeType === 1 && e !== document.documentElement && i < 5; e = e.parentElement, i++) {
      if (e.id && /^[a-zA-Z][\w-]{1,40}$/.test(e.id) && !/\d{3,}/.test(e.id) && document.querySelectorAll('#' + CSS.escape(e.id)).length === 1) { parts.unshift('#' + CSS.escape(e.id)); break; }
      let s = e.tagName.toLowerCase(); const c = cls(e).slice(0, 2); if (c.length) s += '.' + c.map(x => CSS.escape(x)).join('.');
      const par = e.parentElement; if (par) { const same = [...par.children].filter(x => x.tagName === e.tagName); if (same.length > 1) s += ':nth-of-type(' + (same.indexOf(e) + 1) + ')'; }
      parts.unshift(s);
    }
    return parts.join(' > ');
  };
  // A stable key for grouping the same element across pages and screen sizes (no positions).
  const key = el => { const parts = []; for (let e = el, i = 0; e && e.nodeType === 1 && e !== document.body && i < 3; e = e.parentElement, i++) parts.unshift(e.tagName.toLowerCase() + (e.id && !/\d{3,}/.test(e.id) ? '#' + e.id : '') + (cls(e).slice(0, 2).map(c => '.' + c).join(''))); return parts.join('>'); };
  const NAMES = [['header', 'Header'], ['banner', 'Header'], ['subnav', 'Sub-menu'], ['sub-nav', 'Sub-menu'], ['submenu', 'Sub-menu'], ['tab', 'Tab bar'], ['breadcrumb', 'Breadcrumb'], ['nav', 'Menu'], ['menu', 'Menu'], ['hero', 'Hero section'], ['footer', 'Footer'], ['cookie', 'Cookie banner'], ['consent', 'Cookie banner'], ['modal', 'Pop-up'], ['dialog', 'Pop-up'], ['chat', 'Chat widget'], ['toast', 'Notification'], ['card', 'Card'], ['button', 'Button'], ['btn', 'Button']];
  const name = el => {
    for (let e = el, i = 0; e && e.nodeType === 1 && i < 6; e = e.parentElement, i++) {
      const t = e.tagName.toLowerCase(), role = e.getAttribute('role') || '', hay = (t + ' ' + role + ' ' + cls(e).join(' ') + ' ' + (e.id || '')).toLowerCase();
      if (t === 'header' || role === 'banner') return 'Header'; if (t === 'footer' || role === 'contentinfo') return 'Footer';
      if (role === 'tablist') return 'Tab bar'; if (t === 'nav' || role === 'navigation') return i === 0 ? 'Menu' : 'Menu';
      if (role === 'dialog' || e.getAttribute('aria-modal') === 'true') return 'Pop-up';
      for (const [k, v] of NAMES) if (hay.includes(k)) return v;
    }
    return { a: 'Link', button: 'Button', img: 'Image', input: 'Input field', h1: 'Heading', h2: 'Heading', h3: 'Heading', p: 'Paragraph', li: 'List item', span: 'Text', div: 'Box', svg: 'Icon' }[el.tagName.toLowerCase()] || el.tagName.toLowerCase();
  };
  const label = el => (own(el) || el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || (el.innerText || '').replace(/\s+/g, ' ').trim()).slice(0, 80);
  const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=link],[role=menuitem],summary';
  // Visible part of an element after every ancestor that clips its content (overflow other than visible).
  const clipRect = el => {
    const r = el.getBoundingClientRect(); let L = r.left, T = r.top, Rr = r.right, B = r.bottom, by = null, scroller = false;
    for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const s = css(e);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.overflow === 'clip') {
        const pr = e.getBoundingClientRect(), ox = s.overflowX !== 'visible', oy = s.overflowY !== 'visible';
        const nL = ox ? Math.max(L, pr.left) : L, nR = ox ? Math.min(Rr, pr.right) : Rr, nT = oy ? Math.max(T, pr.top) : T, nB = oy ? Math.min(B, pr.bottom) : B;
        if ((nL > L + 1 || nR < Rr - 1 || nT > T + 1 || nB < B - 1) && !by) { by = e; scroller = /auto|scroll/.test(s.overflowX + s.overflowY); }
        L = nL; Rr = nR; T = nT; B = nB;
      }
      if (s.position === 'fixed') break;
    }
    return { left: L, top: T, right: Rr, bottom: B, width: Math.max(0, Rr - L), height: Math.max(0, B - T), by, scroller };
  };
  const opaque = e => { const s = css(e); return alpha(s.backgroundColor) > 0.35 || (s.backgroundImage && s.backgroundImage !== 'none') || /^(img|svg|video|canvas|iframe|picture)$/i.test(e.tagName) || own(e).length > 0 || (s.backdropFilter && s.backdropFilter !== 'none'); };

  // Candidates: elements that carry their own text, plus interactive elements and icons.
  const all = [...document.body.querySelectorAll('*')];
  const cands = [];
  for (const el of all) {
    if (/^(script|style|noscript|template|svg|path|g|br|option|head|meta|link)$/i.test(el.tagName) && el.tagName.toLowerCase() !== 'svg') continue;
    const t = own(el), inter = el.matches(INTERACTIVE);
    if (!t && !inter) continue;
    const s = css(el); if (!visible(el, s)) continue;
    cands.push({ el, t, inter, s, r: el.getBoundingClientRect() });
    if (cands.length > 4000) break;
  }

  // ----- 1. Covered elements: something drawn on top of text or a control -----
  if (opts.occlusion) {
    const groups = new Map();
    for (const c of cands) {
      const r = c.r; if (r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) continue;
      if (opts.stickyOnly && !positioned(c.el)) continue;
      if (inCarousel(c.el) || !fullyVisible(c.el)) continue;
      const vr = clipRect(c.el); if (vr.width < 4 || vr.height < 4) continue;
      const ix = Math.min(6, vr.width * 0.25), iy = Math.min(5, vr.height * 0.25);
      // Text that wraps over several lines is tested line by line: its outer box also covers its neighbours' words.
      const lines = c.el.getClientRects();
      let pts;
      if (lines.length > 1) pts = [...lines].slice(0, 4).filter(l => l.width > 6 && l.height > 4).map(l => [(Math.max(l.left, vr.left) + Math.min(l.right, vr.right)) / 2, (l.top + l.bottom) / 2]).filter(([x, y]) => y >= vr.top && y <= vr.bottom);
      else pts = [[(vr.left + vr.right) / 2, vr.top + iy], [(vr.left + vr.right) / 2, (vr.top + vr.bottom) / 2], [(vr.left + vr.right) / 2, vr.bottom - iy], [vr.left + ix, (vr.top + vr.bottom) / 2], [vr.right - ix, (vr.top + vr.bottom) / 2]];
      pts = pts.filter(([x, y]) => x >= 0 && y >= 0 && x < W && y < H);
      const blockOf = e => { while (e && e.nodeType === 1 && /^inline/.test(css(e).display) && e.parentElement) e = e.parentElement; return e; };
      const myBlock = blockOf(c.el);
      if (!pts.length) continue;
      let hit = 0, cover = null;
      for (const [x, y] of pts) {
        const top = document.elementFromPoint(x, y); if (!top || top === c.el || c.el.contains(top) || top.contains(c.el)) continue;
        if (blockOf(top) === myBlock && myBlock !== c.el) continue; // a neighbour in the same line of text
        // Walk up from what is on top until the shared ancestor; anything opaque on the way covers the element.
        let coverer = null, root = top;
        for (let e = top; e && e.nodeType === 1 && !e.contains(c.el); e = e.parentElement) { if (!coverer && opaque(e)) coverer = e; root = e; }
        if (coverer) { hit++; if (!cover) { let cv = coverer; for (let e = coverer; e && e !== root.parentElement; e = e.parentElement) { const ps = css(e).position; if (ps === 'fixed' || ps === 'sticky' || ps === 'absolute') cv = e; } cover = (cv.getBoundingClientRect().width > 0 ? cv : coverer); } }
      }
      if (!hit) continue;
      const frac = hit / pts.length;
      if (frac < 0.2) continue;
      const k = key(cover);
      if (!groups.has(k)) groups.set(k, { cover, targets: [] });
      groups.get(k).targets.push({ el: c.el, frac, inter: c.inter });
    }
    for (const g of groups.values()) {
      const cs = css(g.cover), coverFixed = !!positioned(g.cover);
      const overlay = /cookie|consent|gdpr|modal|popup|pop-up|dialog|chat|intercom|drift|whatsapp|toast|onetrust/i.test(cls(g.cover).join(' ') + ' ' + g.cover.id + ' ' + (g.cover.getAttribute('role') || '')) || g.cover.getAttribute('aria-modal') === 'true';
      const tr = g.targets.map(t => t.el.getBoundingClientRect());
      const u = { left: Math.min(...tr.map(r => r.left)), top: Math.min(...tr.map(r => r.top)), right: Math.max(...tr.map(r => r.right)), bottom: Math.max(...tr.map(r => r.bottom)) };
      // Lowest shared container of the covered elements, to name what is being covered.
      let box = g.targets[0].el; while (box && !g.targets.every(t => box.contains(t.el))) box = box.parentElement;
      const crr = g.cover.getBoundingClientRect();
      const pc = positioned(g.cover), pt = positioned(g.targets[0].el), sameBar = !!pc && pc === pt, targetBar = !!pt && pt.getBoundingClientRect().height < H * 0.45;
      out.occluded.push({ coverName: name(g.cover), coverSel: sel(g.cover), coverKey: key(g.cover), coverFixed, overlay, sameBar, targetBar, coverRect: R(crr), z: cs.zIndex,
        targetName: box ? name(box) : 'content', targetKey: box ? key(box) : '', targetSel: box ? sel(box) : '', count: g.targets.length,
        samples: g.targets.slice(0, 6).map(t => label(t.el)).filter(Boolean), maxFrac: Math.max(...g.targets.map(t => t.frac)), interactive: g.targets.some(t => t.inter),
        rect: R({ left: u.left, top: u.top, width: u.right - u.left, height: u.bottom - u.top }) });
    }
  }

  // Fixed and sticky bars on screen now (headers, menus, sub-menus). A bar's visible box is the painted part:
  // a transparent full-width wrapper around a floating header is measured by the header inside it.
  const paintedBox = el => {
    const s = css(el); if (alpha(s.backgroundColor) > 0.35 || (s.backgroundImage && s.backgroundImage !== 'none' && /url\(/.test(s.backgroundImage))) return el.getBoundingClientRect();
    let best = null, area = 0;
    for (const d of [...el.querySelectorAll('*')].slice(0, 300)) { const ds = css(d); if (!(alpha(ds.backgroundColor) > 0.35) || ds.pointerEvents === 'none') continue; if (!visible(d, ds)) continue; const r = d.getBoundingClientRect(); const a = r.width * r.height; if (a > area) { area = a; best = r; } }
    return best && area > 0.25 * el.getBoundingClientRect().width * el.getBoundingClientRect().height ? best : el.getBoundingClientRect();
  };
  const bars = all.filter(el => { const s = css(el); if (s.position !== 'fixed' && s.position !== 'sticky') return false; if (!visible(el, s)) return false; const r = el.getBoundingClientRect(); return r.width > W * 0.5 && r.width > r.height * 4 && r.height < H * 0.45 && r.bottom > 0 && r.top < H && s.pointerEvents !== 'none' && !/cookie|consent/i.test((el.innerText || '').slice(0, 400)); })
    .filter((el, i, arr) => !arr.some(o => o !== el && o.contains(el)));
  const barBox = new Map(bars.map(el => [el, paintedBox(el)]));

  // ----- 2. Stacked bars: a header and a sub-menu that overlap or do not line up -----
  if (opts.stacked) {
    const solid = el => { for (const e of [el, ...el.querySelectorAll('*')].slice(0, 60)) { const es = css(e); if (es.pointerEvents !== 'none' && alpha(es.backgroundColor) > 0.35) return true; } return false; };
    const rs = bars.map(el => ({ el, r: barBox.get(el) })).sort((a, b) => a.r.top - b.r.top);
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j]; if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const hOverlap = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left); if (hOverlap < 40) continue;
      const vOverlap = Math.min(a.r.bottom, b.r.bottom) - b.r.top;
      if (vOverlap > 2 && b.r.top >= a.r.top && b.r.bottom > a.r.bottom && solid(a.el) && solid(b.el)) {
        out.stacked.push({ kind: 'overlap', px: Math.round(vOverlap), a: { name: name(a.el), sel: sel(a.el), key: key(a.el), rect: R(a.r), z: css(a.el).zIndex }, b: { name: name(b.el), sel: sel(b.el), key: key(b.el), rect: R(b.r), z: css(b.el).zIndex } });
      } else if (vOverlap > -24 && vOverlap <= 2) {
        const dl = Math.abs(a.r.left - b.r.left), dr = Math.abs(a.r.right - b.r.right);
        if ((dl > 24 || dr > 24) && a.r.width < W * 0.98 && b.r.width < W * 0.98) out.stacked.push({ kind: 'misaligned', dl: Math.round(dl), dr: Math.round(dr), a: { name: name(a.el), sel: sel(a.el), key: key(a.el), rect: R(a.r) }, b: { name: name(b.el), sel: sel(b.el), key: key(b.el), rect: R(b.r) } });
      }
    }
  }

  // ----- 3. Stray lines: a thin line or border that runs past a floating header -----
  if (opts.strayLines) {
    const floating = bars.filter(el => { const r = barBox.get(el); return r.width < W * 0.97 && r.left > 4; });
    const lines = [];
    for (const el of all) {
      const s = css(el); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect(); if (r.width < W * 0.5 || r.bottom < 0 || r.top > H) continue;
      if (r.height <= 3 && r.height > 0 && (alpha(s.backgroundColor) > 0.15 || el.tagName === 'HR')) lines.push({ el, y: r.top + r.height / 2, l: r.left, r: r.right });
      const bt = parseFloat(s.borderTopWidth), bb = parseFloat(s.borderBottomWidth);
      if (bt >= 1 && s.borderTopStyle !== 'none' && alpha(s.borderTopColor) > 0.15) lines.push({ el, y: r.top, l: r.left, r: r.right, border: 'top' });
      if (bb >= 1 && s.borderBottomStyle !== 'none' && alpha(s.borderBottomColor) > 0.15) lines.push({ el, y: r.bottom, l: r.left, r: r.right, border: 'bottom' });
      const bs = s.boxShadow; if (bs && bs !== 'none' && /0px 1px 0px|0px -1px 0px|0 1px 0|inset 0px -1px/.test(bs)) lines.push({ el, y: r.bottom, l: r.left, r: r.right, border: 'shadow' });
    }
    for (const f of floating) {
      const fr = barBox.get(f);
      for (const ln of lines) {
        if (ln.el === f || ln.el.contains(f)) { if (ln.el === f) continue; }
        if (f.contains(ln.el) && ln.r - ln.l <= fr.width + 16) continue;
        if (ln.y < fr.top - 2 || ln.y > fr.bottom + 6) continue;
        const outL = fr.left - ln.l, outR = ln.r - fr.right;
        if (outL > 12 || outR > 12) out.strayLines.push({ header: name(f), headerSel: sel(f), headerKey: key(f), lineSel: sel(ln.el), lineKey: key(ln.el), y: Math.round(ln.y), outL: Math.round(outL), outR: Math.round(outR), border: ln.border || 'element',
          rect: R({ left: Math.max(0, ln.l), top: ln.y - 3, width: Math.min(W, ln.r) - Math.max(0, ln.l), height: 6 }) });
      }
    }
    // keep one per header + line
    const seen = new Set(); out.strayLines = out.strayLines.filter(x => { const k = x.headerKey + '|' + x.lineKey + '|' + x.border; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // ----- 4. Text cut off: inside its own box, or by a parent that hides overflow -----
  if (opts.clipping) {
    const groups = new Map();
    for (const c of cands) {
      if (!c.t || c.t.length < 2 || inCarousel(c.el) || !fullyVisible(c.el)) continue;
      const r = c.r; if (r.bottom < 0 || r.top > H * 3) continue;
      const s = c.s;
      const selfX = c.el.scrollWidth > c.el.clientWidth + 2 && /hidden|clip/.test(s.overflowX) && s.textOverflow !== 'ellipsis';
      const clamp = s.webkitLineClamp && s.webkitLineClamp !== 'none';
      const selfY = c.el.scrollHeight > c.el.clientHeight + 3 && /hidden|clip/.test(s.overflowY) && !clamp && c.el.clientHeight > 0;
      let parentCut = false, vr = null;
      if (!selfX && !selfY) {
        vr = clipRect(c.el);
        const frac = (vr.width * vr.height) / Math.max(1, r.width * r.height);
        if (vr.by && frac > 0.05 && frac < 0.9 && r.width > 8) {
          const bs = css(vr.by);
          // A partly hidden item in a scrollable strip is normal only if the strip can actually scroll.
          if (vr.scroller) { const can = vr.by.scrollWidth > vr.by.clientWidth + 2 || vr.by.scrollHeight > vr.by.clientHeight + 2; parentCut = !can; }
          else parentCut = true;
          if (bs.textOverflow === 'ellipsis') parentCut = false;
        }
      }
      if (!selfX && !selfY && !parentCut) continue;
      const box = parentCut && vr ? vr.by : c.el, k = key(box) + (parentCut ? '|parent' : '|self');
      if (!groups.has(k)) groups.set(k, { box, how: parentCut ? 'parent' : (selfX ? 'width' : 'height'), items: [], scroller: vr && vr.scroller });
      groups.get(k).items.push(c.el);
    }
    for (const g of groups.values()) {
      const r = g.items[0].getBoundingClientRect();
      out.clipped.push({ how: g.how, boxName: name(g.box), boxSel: sel(g.box), boxKey: key(g.box), count: g.items.length, samples: g.items.slice(0, 5).map(label), rect: R(r), scroller: !!g.scroller });
    }
  }

  // ----- 5. Page wider than the screen -----
  if (opts.overflow) {
    const sw = document.documentElement.scrollWidth;
    if (sw > W + 2) {
      const rtl = css(document.documentElement).direction === 'rtl';
      const culprits = [];
      for (const el of all) {
        const s = css(el); if (!visible(el, s)) continue;
        const r = el.getBoundingClientRect(); const over = rtl ? r.left < -2 : r.right > W + 2; if (!over) continue;
        let contained = false; for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const ps = css(e); if (ps.overflowX !== 'visible' || ps.position === 'fixed') { contained = true; break; } }
        if (contained) continue;
        const par = el.parentElement, pr = par && par.getBoundingClientRect(); if (par && par !== document.body && (rtl ? pr.left < -2 : pr.right > W + 2)) continue; // report the outermost one
        culprits.push({ name: name(el), sel: sel(el), key: key(el), by: Math.round(rtl ? -r.left : r.right - W), rect: R(r) });
        if (culprits.length >= 5) break;
      }
      out.overflow.push({ pageWidth: sw, screen: W, culprits });
    }
  }

  // ----- 6. Large empty areas (measured on the whole page, page coordinates) -----
  if (opts.empty) {
    const docH = document.documentElement.scrollHeight, spans = [];
    for (const el of all) {
      const s = css(el); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) continue;
      const media = /^(img|svg|video|canvas|iframe|picture|input|textarea|select|button)$/i.test(el.tagName), bg = s.backgroundImage && s.backgroundImage !== 'none' && /url\(/.test(s.backgroundImage);
      if (!media && !bg && !own(el)) continue;
      const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) continue;
      if (bg && !media && !own(el) && (r.width < 150 || r.height < 150)) continue;
      spans.push([r.top + scrollY, r.bottom + scrollY]);
    }
    spans.sort((a, b) => a[0] - b[0]);
    let reach = 0; const minGap = Math.max(H * 0.85, 520);
    for (const [t, b] of spans) { if (t - reach > minGap && reach > 0) out.empty.push({ top: Math.round(reach), height: Math.round(t - reach), docH }); reach = Math.max(reach, b); }
  }

  // ----- 7. Phone checks: small tap targets and small text -----
  if (opts.mobile) {
    // Fixed or sticky bars that take a big part of a phone screen leave little room for content.
    out.stickyTall = []; for (const el of document.querySelectorAll('header,nav,[class*="header" i],[class*="banner" i],[class*="bar" i],div')) { if (out.stickyTall.length) break; const st = css(el); if (!/fixed|sticky/.test(st.position) || !visible(el, st)) continue; const r = el.getBoundingClientRect(); if (r.width >= W * 0.9 && r.height > H * 0.25 && (r.top <= 1 || r.bottom >= H - 1) && r.height < H * 0.95) out.stickyTall.push({ share: Math.round(r.height / H * 100), sel: sel(el), rect: R(r), where: r.top <= 1 ? 'top' : 'bottom' }); }
    const seen = new Set();
    for (const el of document.querySelectorAll(INTERACTIVE)) {
      const s = css(el); if (!visible(el, s) || !fullyVisible(el)) continue;
      const r = el.getBoundingClientRect(); if (r.width >= 24 && r.height >= 24) continue;
      if (s.display === 'inline' && el.parentElement && own(el.parentElement).length > 20) continue; // a link inside a sentence is exempt
      const k = key(el); if (seen.has(k)) continue; seen.add(k);
      out.taps.push({ sel: sel(el), key: k, label: label(el), w: Math.round(r.width), h: Math.round(r.height), rect: R(r), absTop: Math.round(r.top + scrollY) });
    }
    const st = new Map();
    for (const c of cands) { if (!c.t || c.t.length < 3) continue; const fs = parseFloat(c.s.fontSize); if (fs >= 12 || !fullyVisible(c.el)) continue; const k = key(c.el); if (!st.has(k)) st.set(k, { sel: sel(c.el), key: k, size: fs, label: label(c.el), rect: R(c.r), absTop: Math.round(c.r.top + scrollY) }); }
    out.smallText = [...st.values()].slice(0, 30);
  }

  // ----- 8. Broken, stretched and blurry images -----
  if (opts.images) {
    out.stretched = []; out.blurry = [];
    for (const img of document.images) {
      if (!img.complete || !img.naturalWidth || !visible(img) || /\.svg(\?|$)/i.test(img.currentSrc || img.src)) continue;
      const r = img.getBoundingClientRect(), s2 = css(img); if (r.width < 80 || r.height < 60) continue;
      const nat = img.naturalWidth / img.naturalHeight, shown = r.width / r.height;
      if (/fill|none/.test(s2.objectFit) && s2.objectFit !== 'none' && Math.abs(nat - shown) / nat > 0.18 && out.stretched.length < 10) out.stretched.push({ src: (img.currentSrc || img.src).slice(0, 300), sel: sel(img), key: key(img), nat: Math.round(nat * 100) / 100, shown: Math.round(shown * 100) / 100, rect: R(r), absTop: Math.round(r.top + scrollY) });
      if (img.naturalWidth < r.width * 0.7 && r.width > 200 && out.blurry.length < 10) out.blurry.push({ src: (img.currentSrc || img.src).slice(0, 300), sel: sel(img), key: key(img), file: img.naturalWidth + '×' + img.naturalHeight, shownW: Math.round(r.width), rect: R(r), absTop: Math.round(r.top + scrollY) });
    }
    // Images that were never uploaded: a placeholder file, an empty or 1-pixel image shown in a real image slot.
    out.placeholders = []; out.dupImages = [];
    const PH = /placeholder|no[-_]?image|noimage|default[-_]?(img|image|thumb|cover|banner)|image[-_]?coming|coming[-_]?soon|dummy|sample[-_]?image|via\.placeholder|placehold\.(co|it)|picsum\.photos|lorempixel|fakeimg|dummyimage|blank\.(png|gif|jpe?g)|spacer\.gif|missing[-_]?image/i;
    const seenSrc = new Map();
    for (const img of document.images) {
      const src = img.currentSrc || img.src || img.getAttribute('src') || '', r = img.getBoundingClientRect();
      if (!visible(img) || r.width < 80 || r.height < 60) continue;
      const empty = !img.getAttribute('src') && !img.srcset && !img.currentSrc, tiny = img.complete && img.naturalWidth > 0 && img.naturalWidth <= 2 && img.naturalHeight <= 2 && !/lazy/i.test(img.className + ' ' + (img.getAttribute('loading') || ''));
      if ((PH.test(src) || empty || tiny) && out.placeholders.length < 15) out.placeholders.push({ src: (src || '(no file)').slice(0, 300), sel: sel(img), key: key(img), alt: img.alt || '', why: empty ? 'empty' : tiny ? 'tiny' : 'placeholder', rect: R(r), absTop: Math.round(r.top + scrollY) });
      // The same picture shown more than once in the page's content (logos, icons, header and footer left out).
      if (src && !/^data:/.test(src) && r.width >= 120 && r.height >= 80 && !img.closest('header,footer,nav,[role=banner],[role=contentinfo],[class*="logo" i],[class*="partner" i],[class*="marquee" i],[class*="carousel" i] [aria-hidden="true"],[aria-hidden="true"]') && !/logo|icon|sprite/i.test(src)) {
        const k = src.split('?')[0].replace(/-\d+x\d+(?=\.\w+$)/, ''); const e = seenSrc.get(k) || { src: src.split('?')[0].slice(0, 300), n: 0, sel: sel(img), key: key(img), rect: R(r), absTop: Math.round(r.top + scrollY), alts: [] }; e.n++; if (img.alt && e.alts.length < 4 && !e.alts.includes(img.alt)) e.alts.push(img.alt); seenSrc.set(k, e);
      }
    }
    out.dupImages = [...seenSrc.values()].filter(e => e.n > 1).sort((a, b) => b.n - a.n).slice(0, 8);
    for (const img of document.images) { if (!img.complete || img.naturalWidth > 0) continue; const s = css(img); if (!visible(img, s)) continue; const src = img.currentSrc || img.src; if (!src || (!img.getAttribute('src') && !img.srcset)) continue; // an empty slot is reported as a picture never uploaded
      const r = img.getBoundingClientRect(); out.brokenImages.push({ src: src.slice(0, 300), sel: sel(img), key: key(img), alt: img.alt || '', rect: R(r), absTop: Math.round(r.top + scrollY) }); if (out.brokenImages.length > 20) break; }
  }

  // ----- 9. Text quality and language -----
  if (opts.content) {
    const lang = (document.documentElement.lang || '').toLowerCase(), dir = (document.documentElement.dir || css(document.documentElement).direction || '').toLowerCase();
    const AR = /[؀-ۿݐ-ݿࢠ-ࣿ]/, LAT = /[A-Za-z]/g;
    const PATTERNS = [[/lorem ipsum|dolor sit amet/i, 'Placeholder text (lorem ipsum)'], [/\[object Object\]/, 'Programming value shown on the page ([object Object])'], [/(^|\s)(undefined|NaN)(\s|$)/, 'Programming value shown on the page (undefined or NaN)'], [/^null$/i, 'Programming value shown on the page (null)'],
      [/\{\{[^}]*\}\}|\{%[^%]*%\}|%[a-z_]+%/i, 'Template placeholder shown on the page'], [/\b(TODO|FIXME|TBD|XXX)\b/, 'Unfinished marker (TODO or TBD) on the page'], [/\b(test page|new page test|dummy text|sample text|placeholder)\b/i, 'Test or dummy content on the page'], [/\blorem ipsum\b|\bdolor sit amet\b/i, 'Dummy text (lorem ipsum) on the page'], [/\[object Object\]|^\s*(undefined|null|NaN)\s*$|\bNaN\b(?=\s*(%|SAR|USD|\$))/, 'Program error text shown on the page'], [/\b(asdf|qwerty|test123|testing testing)\b/i, 'Test or dummy content on the page'],
      [/\s+[?!:;,](?=\s|$)/, 'Space before punctuation'], [/\b(\w{3,})\s+\1\b/i, 'Repeated word']];
    const seen = new Set(), untranslated = [], wrongScript = [];
    for (const c of cands) {
      const t = c.t; if (!t || t.length < 2) continue;
      if (c.el.closest('script,style,code,pre,[contenteditable]')) continue;
      for (const [re, what] of PATTERNS) {
        if (!re.test(t)) continue;
        if (what === 'Space before punctuation' && (AR.test(t) || /\s[:;]\s*\d/.test(t))) continue;
        if (what === 'Repeated word' && /\b(\d+|that|had|very|bye|so|no|yes|ha)\s+\1\b/i.test(t)) continue;
        const k = what + '|' + t.slice(0, 60); if (seen.has(k)) continue; seen.add(k);
        out.hygiene.push({ what, text: t.slice(0, 140), sel: sel(c.el), key: key(c.el), rect: R(c.r), absTop: Math.round(c.r.top + scrollY) });
      }
      if (c.el.closest('[lang]') && c.el.closest('[lang]') !== document.documentElement) continue;
      if (c.el.closest('[class*="lang" i],[class*="locale" i],[hreflang]')) continue;
      if (/@|https?:|www\.|\.com|\.sa\b/i.test(t)) continue;
      const latin = (t.match(LAT) || []).length, words = t.split(/\s+/).filter(w => /[A-Za-z]{2,}/.test(w)).length;
      if (lang.startsWith('ar') && !AR.test(t) && words >= 2 && latin >= 8 && !/^[A-Z0-9 &.-]+$/.test(t)) untranslated.push({ text: t.slice(0, 100), sel: sel(c.el), key: key(c.el), rect: R(c.r), absTop: Math.round(c.r.top + scrollY) });
      if (lang.startsWith('en') && AR.test(t) && latin < 3 && t.length > 3) wrongScript.push({ text: t.slice(0, 100), sel: sel(c.el), key: key(c.el), rect: R(c.r), absTop: Math.round(c.r.top + scrollY) });
    }
    out.language = { lang, dir, untranslated: untranslated.slice(0, 40), untranslatedCount: untranslated.length, wrongScript: wrongScript.slice(0, 20), wrongScriptCount: wrongScript.length };
    // Words for the spelling check (English pages): lower-case words only, so names and brands are left alone.
    const words = {};
    if (lang.startsWith('en')) for (const c of cands) {
      if (!c.t || c.el.closest('script,style,code,pre,[translate=no],[class*="lang" i]')) continue;
      for (const w of c.t.replace(/https?:\/\/\S+|\S+@\S+/g, ' ').match(/(?:^|[\s(“"'])([a-z][a-z]{3,}(?:'[a-z]+)?)(?=[\s.,;:!?)”"']|$)/g) || []) {
        const word = w.trim().replace(/^[(“"']/, ''); if (!words[word]) words[word] = { n: 0, sel: sel(c.el), text: c.t.slice(0, 120) }; words[word].n++;
        if (Object.keys(words).length > 4000) break;
      }
    }
    // Design signals: fonts, text sizes and button styles in use.
    const fonts = {}, sizes = {}, buttons = {};
    for (const c of cands) { if (!c.t) continue; const f = (c.s.fontFamily || '').split(',')[0].replace(/["']/g, '').trim().toLowerCase(); if (f && !/icon|awesome|material|glyph|symbol/.test(f)) fonts[f] = (fonts[f] || 0) + 1; sizes[Math.round(parseFloat(c.s.fontSize))] = 1; }
    for (const b of document.querySelectorAll('button,a[class*="btn" i],a[class*="button" i],[role=button]')) { if (!visible(b)) continue; const s2 = css(b); if (alpha(s2.backgroundColor) < 0.2 && parseFloat(s2.borderTopWidth) < 1) continue; const k = s2.backgroundColor + '|' + Math.round(parseFloat(s2.borderTopLeftRadius)) + '|' + Math.round(b.getBoundingClientRect().height / 4) * 4; if (!buttons[k]) buttons[k] = { label: label(b), sel: sel(b), n: 0 }; buttons[k].n++; }
    const navEl = document.querySelector('header nav, [role=banner] nav, nav');
    const navSig = navEl ? [...navEl.querySelectorAll('a,button')].filter(x => { const r = x.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.top < 260; }).map(x => ((x.innerText || '').trim().split('\n')[0] || '').trim()).filter(t => t.length > 1).slice(0, 16).join(' | ') : '';
    const counts = { h2: document.querySelectorAll('h2').length, h3: document.querySelectorAll('h3').length, img: [...document.images].filter(i => visible(i)).length, links: document.querySelectorAll('main a[href], a[href]').length, sections: document.querySelectorAll('section,article').length, buttons: document.querySelectorAll('button').length, forms: document.forms.length };
    // Offensive or abusive words (English and Arabic), matched as whole words only.
    const BAD_EN = /\b(fuck\w*|shit\w*|bitch\w*|bastard\w*|asshole\w*|cunt\w*|whore\w*|slut\w*|dickhead|motherfucker\w*|nigger\w*|faggot\w*|retard(ed)?|wanker\w*|bollocks|crap)\b/i;
    const BAD_AR = /(^|[\s.,،!؟])(شرموط\S*|منيوك\S*|قحب\S*|عاهر\S*|كس\s?امك|كسمك|زب\S*|خول|ابن\s?الكلب|يلعن\s?\S+|حقير|تفو)(?=$|[\s.,،!؟])/;
    out.offensive = [];
    for (const c of cands) { if (!c.t || out.offensive.length >= 10) continue; if (c.el.closest('script,style,code,pre')) continue; const m = BAD_EN.exec(c.t) || BAD_AR.exec(c.t); if (m) out.offensive.push({ word: (m[2] || m[1] || m[0]).trim(), text: c.t.slice(0, 140), sel: sel(c.el), key: key(c.el), rect: R(c.r), absTop: Math.round(c.r.top + scrollY) }); }
    // Capitalised words (names of people, places and organisations) for the site-wide spelling consistency check.
    const names = {};
    if (lang.startsWith('en')) for (const c of cands) { if (!c.t || c.el.closest('script,style,code,pre,nav,[translate=no]')) continue;
      for (const m of c.t.replace(/https?:\/\/\S+|\S+@\S+/g, ' ').matchAll(/(?:^|[^\w'’-])([A-Z][a-z]+(?:['’][a-z]+)?(?:-[A-Z][a-z]+)?)(?=$|[^\w'’])/g)) { const w = m[1]; if (w.length < 4) continue; if (!names[w]) { if (Object.keys(names).length > 2500) break; names[w] = { n: 0, text: c.t.slice(0, 120), sel: sel(c.el) }; } names[w].n++; } }
    out.properNames = names;
    // ----- launch polish: text hierarchy, readability, Arabic layout and translation quality, page basics -----
    const q = {};
    // Visual hierarchy: a lower heading level should never look bigger than a higher one.
    const hs = { 1: [], 2: [], 3: [], 4: [] };
    for (const h of document.querySelectorAll('h1,h2,h3,h4')) { if (!visible(h) || !(h.innerText || '').trim()) continue; hs[+h.tagName[1]].push({ fs: parseFloat(css(h).fontSize), t: (h.innerText || '').trim().slice(0, 60), el: h }); }
    const med = a => { if (!a.length) return 0; const v = a.map(x => x.fs).sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
    q.hierarchy = [];
    for (const [hi, lo] of [[1, 2], [2, 3], [3, 4]]) { const m = med(hs[hi]); if (!m) continue; const big = hs[lo].filter(x => x.fs > m * 1.08); if (big.length && q.hierarchy.length < 4) q.hierarchy.push({ upper: 'H' + hi, lower: 'H' + lo, upperSize: Math.round(m), lowerSize: Math.round(big[0].fs), text: big[0].t, count: big.length, sel: sel(big[0].el), rect: R(big[0].el.getBoundingClientRect()) }); }
    // Readability: lines that are too long, and lines packed too tightly.
    q.longLines = []; q.tight = [];
    for (const c of cands) { if (!/^(P|LI|DD|BLOCKQUOTE)$/.test(c.el.tagName) || !c.t || c.t.length < 220) continue; const fs = parseFloat(c.s.fontSize) || 16, lh = parseFloat(c.s.lineHeight) || fs * 1.4;
      const perLine = c.r.width / (fs * (AR.test(c.t) ? 0.45 : 0.5)); if (perLine > 115 && q.longLines.length < 6) q.longLines.push({ chars: Math.round(perLine), text: c.t.slice(0, 80), sel: sel(c.el), rect: R(c.r) });
      if (lh / fs < 1.25 && q.tight.length < 6) q.tight.push({ ratio: Math.round(lh / fs * 100) / 100, text: c.t.slice(0, 80), sel: sel(c.el), rect: R(c.r) }); }
    // Arabic: text aligned left, or written left to right, inside the Arabic page.
    q.rtlAlign = []; q.arPunct = []; q.arBroken = []; q.arMixed = [];
    if (lang.startsWith('ar')) for (const c of cands) {
      if (!c.t || c.el.closest('code,pre,[dir=ltr] input,script,style')) continue; const t = c.t;
      if (AR.test(t) && t.length > 30 && /^(P|LI|H[1-6]|DD|TD|SPAN|DIV|A)$/.test(c.el.tagName) && c.r.width > 200 && (c.s.direction === 'ltr' || c.s.textAlign === 'left') && q.rtlAlign.length < 8) q.rtlAlign.push({ text: t.slice(0, 80), how: c.s.direction === 'ltr' ? 'written left to right' : 'aligned left', sel: sel(c.el), rect: R(c.r) });
      // English punctuation inside Arabic sentences: "?" instead of "؟", "," instead of "،".
      const pm = /[ء-ي][ً-ْ]*\s?([?,;])(\s|$)/.exec(t); if (pm && !/\d[,.]\d/.test(t) && q.arPunct.length < 8) q.arPunct.push({ mark: pm[1], text: t.slice(0, 90), sel: sel(c.el), rect: R(c.r) });
      // Broken Arabic: letters shown in their separate (unjoined) forms, or letters spaced apart one by one, typical of copied PDFs and bad machine output.
      if ((/[ﭐ-﷿ﹰ-ﻼ]{2,}/.test(t) || /(?:^|\s)(?:[ء-ي]\s){4,}/.test(t)) && q.arBroken.length < 8) q.arBroken.push({ text: t.slice(0, 90), sel: sel(c.el), rect: R(c.r) });
      // Latin letters glued inside an Arabic word.
      const mm = /[ء-ي][a-z]{1,3}[ء-ي]|(?:^|\s)[ء-ي]{2,}[a-z]+(?=\s|$)/.exec(t); /* lower-case Latin inside an Arabic word; a prefix such as و before an acronym (وESG) is normal */ if (mm && q.arMixed.length < 8) q.arMixed.push({ text: t.slice(0, 90), bit: mm[0].trim(), sel: sel(c.el), rect: R(c.r) });
    }
    // Basics: links to a section of the page that does not exist, and insecure (http) files on a secure page.
    q.anchors = []; const seenA = new Set();
    for (const a of document.querySelectorAll('a[href^="#"]')) { const id = decodeURIComponent((a.getAttribute('href') || '').slice(1)); if (!id || /^(top|main|content|!|\/)/i.test(id) || seenA.has(id) || !visible(a)) continue; if (a.closest('nav,[role=tablist],[role=tab],[aria-controls],[data-tab],[class*="tab" i],[class*="card" i]') || a.hasAttribute('aria-controls') || (a.innerText || '').includes('\n')) continue; /* script-driven tabs and cards */ seenA.add(id); if (!document.getElementById(id) && !document.getElementsByName(id).length && q.anchors.length < 8) q.anchors.push({ id, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 60), sel: sel(a) }); }
    q.mixed = location.protocol === 'https:' ? [...document.querySelectorAll('img[src^="http:"],script[src^="http:"],link[rel=stylesheet][href^="http:"],iframe[src^="http:"],video[src^="http:"],source[src^="http:"]')].slice(0, 8).map(e => (e.getAttribute('src') || e.getAttribute('href')).slice(0, 200)) : [];
    q.favicon = !!document.querySelector('link[rel~="icon"],link[rel="shortcut icon"],link[rel="apple-touch-icon"]');
    out.polish = q;
    out.words = words; out.design = { fonts, sizes: Object.keys(sizes).map(Number), buttons }; out.navSig = navSig; out.counts = counts;
    const h1 = [...document.querySelectorAll('h1')].filter(h => visible(h));
    out.meta = { title: document.title, h1: h1.length, h1Text: h1.map(h => h.innerText.trim().slice(0, 100)), textLength: (document.body.innerText || '').length, domSize: all.length,
      alternates: [...document.querySelectorAll('link[rel=alternate][hreflang]')].map(l => ({ lang: l.hreflang, href: l.href })) };
  }

  // ----- 10. Links on the page, and visible links that go nowhere -----
  if (opts.links) {
    const seen = new Set();
    for (const a of document.querySelectorAll('a')) {
      const raw = (a.getAttribute('href') || '').trim(), s = css(a), vis = visible(a, s) && fullyVisible(a);
      if (vis && (raw === '' || raw === '#' || /^javascript:/i.test(raw)) && !a.getAttribute('role') && !a.onclick && !a.hasAttribute('aria-controls') && !a.hasAttribute('data-toggle') && !a.hasAttribute('aria-expanded')) {
        const k = key(a); if (!seen.has('d' + k)) { seen.add('d' + k); const r = a.getBoundingClientRect(); out.deadLinks.push({ label: label(a), href: raw, sel: sel(a), key: k, rect: R(r), absTop: Math.round(r.top + scrollY) }); }
      }
      if (!a.href || !/^https?:/i.test(a.href)) continue;
      const h = a.href.split('#')[0]; if (seen.has(h)) continue; seen.add(h);
      out.links.push({ href: h, text: label(a).slice(0, 60), nav: !!a.closest('header,nav,footer,[role=navigation]') });
    }
  }
  // ----- 11. What the page shows at this width: headings and large media, to compare screen sizes -----
  if (opts.inventory) {
    const heads = [], media = [];
    const ctxHead = el => { let e = el; for (let i = 0; e && i < 8; i++, e = e.parentElement) { const h = e.querySelector && e.querySelector('h1,h2,h3'); if (h && (h.innerText || '').trim()) return (h.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60); } return ''; };
    for (const h of document.querySelectorAll('h1,h2,h3')) { if (!fullyVisible(h)) continue; const r = h.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue; const t = (h.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 80); if (t) heads.push({ t, sel: sel(h), top: Math.round(r.top + scrollY) }); }
    for (const m of document.querySelectorAll('svg,canvas,iframe,video,img,picture')) {
      if (m.closest('header,nav,footer,button,a')) continue; if (m.tagName === 'IMG' && m.closest('picture')) continue;
      const r = m.getBoundingClientRect(); if (r.width < 220 || r.height < 140 || !fullyVisible(m)) continue;
      const kind = m.tagName === 'svg' ? (m.querySelectorAll('path').length > 8 ? 'map or chart' : 'graphic') : m.tagName === 'CANVAS' ? 'map or chart' : m.tagName === 'IFRAME' ? 'embedded frame' : m.tagName === 'VIDEO' ? 'video' : 'image';
      const name = (m.getAttribute('aria-label') || m.getAttribute('alt') || m.getAttribute('title') || '').trim().slice(0, 50);
      media.push({ k: kind + (name ? ' "' + name + '"' : '') + ' in "' + ctxHead(m) + '"', kind, sel: sel(m), top: Math.round(r.top + scrollY) });
    }
    out.inventory = { heads, media };
  }
  // ----- 12. Reference names: regions of Saudi Arabia shown on maps and lists -----
  if (opts.names) {
    const norm = t => String(t).toLowerCase().normalize('NFKC').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const strip = t => norm(t).replace(/^(al |al-|el |ال)/, '').replace(/^(the )/, '').replace(/ (region|province|منطقه)$/, '').replace(/^(منطقه )/, '').trim();
    const ref = opts.names.map(g => ({ id: g.id, en: g.en[0], ar: g.ar[0], all: new Set(g.en.concat(g.ar).map(strip)) }));
    const labels = [];
    for (const el of document.querySelectorAll('body *')) {
      let t = ''; for (const c of el.childNodes) if (c.nodeType === 3) t += c.nodeValue; t = t.trim();
      if (!t && /^(path|g|polygon|a|button)$/i.test(el.tagName)) t = (el.getAttribute('aria-label') || el.getAttribute('data-name') || el.getAttribute('title') || '').trim();
      if (!t || t.length > 32 || /\d{3,}/.test(t)) continue;
      const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect(); if (r.width < 1 && r.height < 1) continue;
      const k = strip(t), hit = ref.find(g => g.all.has(k));
      labels.push({ el, t, k, id: hit ? hit.id : null });
    }
    // Containers that list several regions (a map or a list): the smallest element holding five or more.
    const hits = labels.filter(l => l.id);
    const groups = new Map();
    for (const h of hits) { let e = h.el.parentElement; for (let i = 0; e && i < 10; i++, e = e.parentElement) { const n = new Set(hits.filter(x => e.contains(x.el)).map(x => x.id)).size; if (n >= 5) { if (!groups.has(e)) groups.set(e, n); break; } } }
    const tops = [...groups.keys()].filter(e => ![...groups.keys()].some(o => o !== e && e.contains(o)));
    out.names = [];
    for (const box of tops.slice(0, 4)) {
      const inBox = labels.filter(l => box.contains(l.el)), found = new Set(inBox.filter(l => l.id).map(l => l.id));
      const missing = ref.filter(g => !found.has(g.id)).map(g => ({ en: g.en, ar: g.ar }));
      // A short label among region names that matches none of them is probably a misspelled or wrong region.
      const dist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
      const GENERIC = /^(region|regions|city|cities|map|all|المنطقه|المناطق|المدينه|المدن|الكل|منطقه|مدينه|خريطه|zoom|in|out)$/;
      const odd = inBox.filter(l => !l.id && l.k.length >= 3 && !GENERIC.test(l.k) && /^[\p{L} ]+$/u.test(l.k)).map(l => { let best = null, bd = 9; for (const g of ref) { if (found.has(g.id)) continue; for (const v of g.all) { if (v[0] !== l.k[0] || v[v.length - 1] !== l.k[l.k.length - 1] || Math.abs(v.length - l.k.length) > 1) continue; const dd = dist(l.k, v); if (dd < bd) { bd = dd; best = g; } } } return { t: l.t, best: best && bd <= 2 && l.k.length >= 4 ? { en: best.en, ar: best.ar, d: bd } : null }; }).filter(x => x.best);
      const r = box.getBoundingClientRect();
      out.names.push({ found: found.size, total: ref.length, missing, odd: odd.slice(0, 6), sel: sel(box), rect: R(r), absTop: Math.round(r.top + scrollY), kind: box.querySelector('svg path') ? 'map' : 'list' });
    }
  }
  // ----- registers for the audit workbook (main screen only): every image, and every numeric claim with its sentence -----
  if (opts.registers) {
    const heading = el => { let n = el; for (let k = 0; n && k < 12; k++) { let p = n.previousElementSibling; while (p) { if (/^H[1-4]$/.test(p.tagName)) return (p.innerText || '').trim().slice(0, 80); const h = p.querySelector && p.querySelector('h1,h2,h3,h4'); if (h) return (h.innerText || '').trim().slice(0, 80); p = p.previousElementSibling; } n = n.parentElement; } return ''; };
    out.imageList = [];
    for (const img of document.images) { if (out.imageList.length >= 120) break; const src = img.currentSrc || img.src || ''; if (!src || /^data:image\/(gif|svg)/.test(src)) continue; const r = img.getBoundingClientRect();
      out.imageList.push({ src: src.slice(0, 400), alt: img.getAttribute('alt'), nw: img.naturalWidth, nh: img.naturalHeight, rw: Math.round(r.width), rh: Math.round(r.height), loaded: img.complete && img.naturalWidth > 0, visible: r.width > 0 && r.height > 0, lazy: img.loading === 'lazy', section: heading(img), sel: sel(img) }); }
    for (const el of document.querySelectorAll('*')) { if (out.imageList.length >= 140) break; const bg = getComputedStyle(el).backgroundImage; if (!bg || bg === 'none' || !/url\(/.test(bg)) continue; const r = el.getBoundingClientRect(); if (r.width < 120 || r.height < 80) continue; const m = /url\(["']?([^"')]+)/.exec(bg); if (m && !/^data:/.test(m[1])) out.imageList.push({ src: m[1].slice(0, 400), alt: null, nw: 0, nh: 0, rw: Math.round(r.width), rh: Math.round(r.height), loaded: null, visible: true, lazy: false, background: true, section: heading(el), sel: sel(el) }); }
    // Numeric claims: a number with a unit or currency, kept with its sentence and section so a person can verify it.
    out.claims = []; const seenC = new Set(), NUM = /((?:SAR|SR|USD|US\$|\$|€|£|ر\.?س\.?)\s?\d[\d,.]*\s?(?:trillion|billion|million|thousand|bn|mn|m|k)?|\d[\d,.]*\s?(?:%|percent|per cent|trillion|billion|million|thousand|bn|mn|km2|km²|sq\.? ?km|square kilometres|kilometres|km|hectares|ha|tonnes|tons|mw|gw|twh|barrels|years?|months?|days?|hours?|jobs|companies|projects|investors|opportunities|ترليون|مليار|مليون|ألف|٪|كم))/gi;
    const blocks = [...document.querySelectorAll('p,li,h1,h2,h3,h4,h5,td,th,dd,figcaption,[class*="stat" i],[class*="number" i],[class*="counter" i],[class*="kpi" i]')];
    for (const el of blocks) { if (out.claims.length >= 120) break; if (!visible(el) || el.closest('nav,footer,script,style')) continue; const t = (el.innerText || '').replace(/\s+/g, ' ').trim(); if (!t || t.length > 400) continue;
      let card = t; if (t.length < 25 && el.parentElement) card = (el.parentElement.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
      for (const m of t.matchAll(NUM)) { if (/^(19|20)\d\d$/.test(m[0].trim())) continue; const k = m[0] + '|' + card.slice(0, 60); if (seenC.has(k)) continue; seenC.add(k);
        out.claims.push({ value: m[0].trim(), text: card.slice(0, 260), section: heading(el), sel: sel(el) }); if (out.claims.length >= 120) break; } }
  }
  return out;
}

// Draws highlight boxes on the page (fixed position, viewport coordinates) for a screenshot, then removes them.
function highlight(boxes) {
  document.querySelectorAll('[data-spotfix-hl]').forEach(e => e.remove());
  for (const b of boxes || []) {
    const d = document.createElement('div'); d.setAttribute('data-spotfix-hl', '1');
    d.style.cssText = `position:fixed;left:${b.x - 4}px;top:${b.y - 4}px;width:${b.w + 8}px;height:${b.h + 8}px;border:3px solid #ff2d55;border-radius:6px;box-shadow:0 0 0 9999px rgba(10,10,20,.18),0 0 18px rgba(255,45,85,.6);z-index:2147483647;pointer-events:none`;
    if (b.label) { const t = document.createElement('div'); t.textContent = b.label; t.style.cssText = 'position:absolute;left:-3px;top:-26px;background:#ff2d55;color:#fff;font:600 12px/18px system-ui,sans-serif;padding:2px 8px;border-radius:5px;white-space:nowrap;direction:ltr'; if (b.y < 30) t.style.top = (b.h + 10) + 'px'; d.appendChild(t); }
    document.body.appendChild(d);
  }
}
function clearHighlight() { document.querySelectorAll('[data-spotfix-hl]').forEach(e => e.remove()); }

module.exports = { scan, highlight, clearHighlight };
