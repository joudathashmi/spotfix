'use strict';
// Plain-language layer for Spotfix Agents findings. The agents record what they measured in technical terms
// ("Page returns 502: /en/giga-projects"). This file turns each finding into something a developer, a manager or a
// content editor can act on without decoding: the full page address, the page's name, how a visitor reaches it,
// what the problem means in plain words, who usually fixes it, and how to check it. It also groups findings that
// share one cause, and judges whether the run itself is trustworthy (a server that was down makes most results noise).
// Used by the run screen (agentsHub.js) and by the Word, PowerPoint and Excel exports (agentsReport.js).

const SEV = ['critical', 'high', 'medium', 'low'];
const AREA = { nav: 'Menu And Navigation', visual: 'Visual And Responsive', content: 'Arabic, RTL And Content', links: 'Links And Errors', seo: 'Search And AI Discoverability', a11y: 'Accessibility', perf: 'Speed', security: 'Security And Privacy', business: 'Business Workflows', accuracy: 'Content Accuracy' };
const OWNER = { mgmt: 'CEO and finance leadership', server: 'Server and hosting team', dev: 'Website developer', content: 'Content team', seo: 'SEO and marketing team', design: 'Design team', security: 'Security team', finance: 'Finance system developer and finance team', data: 'Data owner and content team', privacy: 'Data protection officer and website developer' };
const LANG_NAME = { en: 'English', ar: 'Arabic' };
// Arabic wording for every part below, used when a run is read in Arabic (makeCtx(run, 'ar')).
const AR = require('./explain-ar');

// What an HTTP status means, for people who do not know the numbers.
function statusText(s) {
  const n = +s;
  if (!n) { const t = String(s || ''); return /timeout|timed out/i.test(t) || !t ? 'did not respond in time (the server took too long and the browser gave up)' : 'could not be reached (' + t + ')'; }
  const M = { 400: 'was rejected by the server as a bad request (error 400), usually a broken file link or a missing parameter', 401: 'asks for a login (error 401)', 403: 'is blocked, access denied (error 403)', 404: 'does not exist, page not found (error 404)', 405: 'was refused by the server (error 405)', 408: 'timed out on the server (error 408)', 410: 'has been removed (error 410)', 429: 'was refused because of too many requests (error 429)',
    500: 'crashed on the server, internal server error (error 500)', 502: 'is down: the web server could not get the page from the application behind it (error 502, Bad Gateway). This usually means the website application or CMS has stopped or is overloaded', 503: 'is temporarily unavailable, the server is down or in maintenance (error 503)', 504: 'timed out: the application behind the web server took too long to answer (error 504)' };
  return M[n] || (n >= 500 ? 'failed on the server (error ' + n + ')' : 'failed (error ' + n + ')');
}
const isServerFail = s => !+s || +s >= 500;

const titleCase = s => String(s || '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, c => c.toUpperCase());
const langOfPath = p => { const m = /^\/(en|ar)(\/|$)/i.exec(p || ''); return m ? m[1].toLowerCase() : ''; };
const normPath = p => { let x = String(p || '/').split('#')[0].split('?')[0]; if (x.length > 1) x = x.replace(/\/+$/, ''); return x || '/'; };
const pathOf = u => { try { return normPath(new URL(u).pathname); } catch { return normPath(u); } };

// ---------------------------------------------------------------- context of a run
function makeCtx(run, lang) {
  const s = run.summary || {}, ar = lang === 'ar';
  let origin = ''; try { origin = new URL(run.start_url).origin; } catch {}
  const menuIndex = new Map(); // path -> { trail: 'Main menu (English) > Sectors > Automotive', label }
  for (const [lg, tree] of Object.entries(s.menu || {})) {
    if (lg.startsWith('mobile:')) { const L = lg.split(':')[1]; for (const l of (tree.links || [])) if (l.href && /^https?:/.test(l.href)) { const p = pathOf(l.href); if (!menuIndex.has(p)) menuIndex.set(p, { trail: (ar ? AR.trail(L, true) : 'Phone menu' + (LANG_NAME[L] ? ' (' + LANG_NAME[L] + ')' : '')) + ' > ' + l.label, label: l.label }); } continue; }
    const where = ar ? AR.trail(lg) : 'Main menu' + (LANG_NAME[lg] ? ' (' + LANG_NAME[lg] + ')' : '');
    for (const n of tree || []) {
      if (n.href && /^https?:/.test(n.href) && !/#$/.test(n.href)) { const p = pathOf(n.href); menuIndex.set(p, { trail: where + ' > ' + n.label, label: n.label }); }
      for (const c of n.children || []) if (c.href && /^https?:/.test(c.href) && !/#$/.test(c.href)) { const p = pathOf(c.href); if (!menuIndex.has(p) || /^(Phone|قائمة الهاتف)/.test(menuIndex.get(p).trail)) menuIndex.set(p, { trail: where + ' > ' + n.label + ' > ' + c.label, label: c.label }); }
    }
  }
  let host = ''; try { host = new URL(run.start_url).host; } catch {}
  const devHost = /(^|[.-])(env|dev|develop|staging|stage|stg|test|testing|uat|qa|preview|sandbox|demo)([.-]|\d|$)/i.test(host.split('.').slice(0, -2).join('.') || '') || /^(localhost|127\.)/.test(host);
  return { run, s, origin, host, devHost, menuIndex, pageInfo: s.pageInfo || {}, start: run.start_url ? pathOf(run.start_url) : '/', ar };
}
const full = (ctx, p) => /^\/\//.test(p || '') ? 'https:' + p : /^\/[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(p || '') ? 'https:/' + p : /^https?:/.test(p || '') ? p : (ctx.origin + (String(p || '/').startsWith('/') ? '' : '/') + (p || ''));

// The helpers the Arabic layer uses (it builds its sentences, explain.js keeps the logic).
const H = { full: (ctx, p) => full(ctx, p), normPath, langOfPath, pathOf, titleCase };

// A page's human name: its menu label when it has one, otherwise its address turned into words.
// Arabic pages are named after their English twin when there is one, so every reader can follow.
function pageName(ctx, p) {
  if (ctx.ar) return AR.pageName(ctx, p, H);
  const path = normPath(p), L = langOfPath(path);
  if (/^\/(en|ar)?$/i.test(path)) return (L === 'ar' ? 'Arabic' : L === 'en' ? 'English' : '') + ' home page';
  if (/\.(txt|xml)$/.test(path)) return path.slice(1);
  if (L === 'ar') { const en = path.replace(/^\/ar/i, '/en'); const m = ctx.menuIndex.get(en), me = ctx.menuIndex.get(path); if (m || !me) return baseName(ctx, en, m) + ' (Arabic version)'; return '"' + me.label + '" page (Arabic)'; }
  return baseName(ctx, path, ctx.menuIndex.get(path));
}
function baseName(ctx, path, m) {
  const parts = path.split('/').filter(Boolean).filter(x => !/^(en|ar)$/i.test(x));
  const last = parts[parts.length - 1] || 'page', parent = parts.length > 1 ? parts[parts.length - 2] : '';
  let name = m && m.label ? m.label.replace(/\s+\?$/, '?').trim() : titleCase(decodeURIComponent(last));
  if (/sector/i.test(parent)) name += ' sector page'; else if (/opportunit/i.test(parent)) name += ' opportunity page'; else if (/region|cit/i.test(parent)) name += ' region page'; else if (!/page$/i.test(name)) name += ' page';
  return name;
}

// How a visitor gets to a page: from the menu, from a link on another page, or by switching language.
function reachedFrom(ctx, p, f) {
  if (ctx.ar) return AR.reachedFrom(ctx, p, f, H);
  const path = normPath(p), m = ctx.menuIndex.get(path);
  if (/^\/(en|ar)?$/i.test(path)) return 'Home page: the address visitors type or click to enter the site';
  if (m) return m.trail;
  const ev = (f && f.evidence) || {};
  if (/^\/(en|ar)?$/i.test(path)) return 'Home page: the address visitors type or click to enter the site';
  const pi = ctx.pageInfo[path];
  if (pi && pi.from) return 'Link "' + (pi.text || 'link').slice(0, 60) + '" on ' + full(ctx, pi.from);
  const L = langOfPath(path);
  if (L && L !== 'en') { const en = path.replace(/^\/(ar)/i, '/en'); const me = ctx.menuIndex.get(en); return 'Language switch to Arabic from ' + full(ctx, en) + (me ? ' (' + me.trail + ')' : ''); }
  if (ev.foundOn && ev.foundOn.length) return 'Linked from ' + ev.foundOn.slice(0, 3).map(x => full(ctx, x)).join(', ');
  if (path === ctx.start) return 'Start address of the test';
  return 'Found by the agents while exploring the site (in a page link or the sitemap)';
}

// ---------------------------------------------------------------- one finding in plain words
const AXE = {
  'color-contrast': ['Text is too faint against its background', 'Some text or buttons do not stand out enough from the colour behind them, so people with weak eyesight, older visitors and anyone on a phone in sunlight cannot read them.', 'Darken the text or lighten the background until the contrast ratio is at least 4.5 to 1 (3 to 1 for large text). The design team can check colours with any contrast checker.', 'design'],
  'label-content-name-mismatch': ['Screen readers announce some buttons by a different name than the one shown', 'Blind visitors and voice-control users hear or must say a different word than the visible label, so they cannot find or press the button.', 'Make the accessible name (aria-label) start with the visible text, or remove the aria-label so the visible text is used.', 'dev'],
  'role-img-alt': ['Charts or images have no text description for blind visitors', 'Screen readers announce these graphics as nothing, so blind visitors miss the information they carry.', 'Add an aria-label or a short text summary describing what each chart or image shows.', 'dev'],
  'image-alt': ['Images have no text description (alt text)', 'Blind visitors and search engines cannot tell what these images show.', 'Add a short alt text describing each image; use alt="" only for decoration.', 'content'],
  'target-size': ['Buttons or links are too small to tap easily', 'On phones, visitors tap the wrong item or cannot press these controls at all.', 'Make each tappable item at least 24 by 24 px (44 px recommended), or leave space around it.', 'design'],
  'listitem': ['Lists are coded incorrectly', 'Screen readers do not announce these items as a list, which confuses blind visitors. Visitors with normal sight see no difference.', 'Put each <li> inside a <ul> or <ol>.', 'dev'],
  'document-title': ['Page has no title (blank browser tab)', 'The browser tab and search results show no name for the page; screen reader users cannot tell which page they are on.', 'Give every page a unique <title>.', 'dev'],
  'button-name': ['Buttons have no name for screen readers', 'Blind visitors hear only "button" and cannot tell what it does.', 'Add visible text or an aria-label to each button.', 'dev'],
  'link-name': ['Links have no name for screen readers', 'Blind visitors hear only "link" and cannot tell where it goes.', 'Add text or an aria-label to each link.', 'dev'],
  'nested-interactive': ['Clickable items are placed inside other clickable items', 'Keyboard and screen reader users cannot reach the inner control.', 'Do not put buttons or links inside other buttons or links.', 'dev'],
  'definition-list': ['A list of terms is coded incorrectly', 'Screen readers read the terms and their values out of order.', 'Only put <dt> and <dd> pairs (or <div> wrappers) inside <dl>.', 'dev'],
  'aria-required-children': ['Menus or lists are missing required parts in their code', 'Screen readers cannot announce these widgets correctly.', 'Give each ARIA role the child roles it needs (for example tabs inside a tablist).', 'dev'],
  'aria-required-parent': ['Tabs or list items are not inside the container they belong to', 'Screen readers cannot announce these widgets correctly.', 'Put each item inside its required parent role (for example role="tab" inside role="tablist").', 'dev'],
  'heading-order': ['Headings skip levels', 'Screen reader users navigate by headings; skipped levels make the page structure confusing.', 'Use headings in order: one H1, then H2, then H3.', 'dev'],
  'aria-hidden-focus': ['Hidden items can still be reached with the keyboard', 'Keyboard users land on things they cannot see.', 'Remove hidden items from the tab order (tabindex="-1") or unhide them.', 'dev'],
  'scrollable-region-focusable': ['Scrollable boxes cannot be scrolled with the keyboard', 'Keyboard users cannot read content inside these boxes.', 'Make scrollable areas focusable (tabindex="0").', 'dev'],
  'frame-title': ['Embedded frames have no title', 'Screen reader users cannot tell what an embedded frame contains.', 'Add a title attribute to each iframe.', 'dev'],
};
// Rule -> [plain headline builder or text, what it means, owner]. Rules not listed fall back to the agent's own wording.
const RULES = {
  'page-error': f => { const st = (f.evidence || {}).status || (/Timeout/i.test(f.detail || '') ? 0 : ''); return { head: (n) => n + ' does not open', what: n => 'The page ' + statusText(st) + '. Visitors see an error page instead of the content, and search engines drop the page.', owner: isServerFail(st) ? 'server' : 'dev', cause: isServerFail(st) ? 'down-server' : 'down-' + st }; },
  'missing-translation': f => { const st = (f.evidence || {}).status; return { head: n => n + ' does not open', what: () => 'The Arabic version of this page ' + statusText(st) + '. Visitors who switch to Arabic hit an error.', owner: isServerFail(st) ? 'server' : 'dev', cause: isServerFail(st) ? 'down-server' : 'down-' + st }; },
  'failed-request': (f, ctx) => { const e = f.evidence || {}; const kind = { image: 'An image', script: 'A program file (JavaScript)', stylesheet: 'A style file (CSS)', font: 'A font', fetch: 'Data the page asks for', xhr: 'Data the page asks for', document: 'A page', media: 'A video or audio file' }[e.type] || 'A file'; return { head: () => kind + ' fails to load on ' + plural((f.pages || []).length, 'page'), what: (n) => kind + ' at ' + full(ctx, String(e.url || '').split('?')[0]) + ' ' + statusText(e.status) + '. Whatever the page builds from it (images, sections, numbers) stays empty or broken.', owner: isServerFail(e.status) ? 'server' : 'dev', cause: 'files-' + (isServerFail(e.status) ? 'server' : e.status) }; },
  'broken-image': f => ({ head: () => 'Image does not appear' + ((f.title.match(/"(.+)"/) || [])[1] ? ': "' + f.title.match(/"(.+)"/)[1] + '"' : '') , what: () => 'An image on the page does not load, so visitors see an empty box or a broken image icon.' + ((f.evidence || {}).src ? ' File: ' + String(f.evidence.src).split('?')[0] : ''), owner: 'dev', cause: 'images' }),
  'broken-link': f => { const e = f.evidence || {}, slow = /did not respond/.test(f.title); return { head: () => 'Link "' + (e.linkText || '').slice(0, 50) + '" ' + (slow ? 'does not respond' : 'is broken'), what: () => 'The link "' + (e.linkText || '') + '" points to ' + (e.href || '') + ', which ' + statusText(slow ? 0 : e.status) + '. Visitors who click it hit a dead end.', owner: slow ? 'server' : 'content', cause: slow ? 'links-slow' : 'links-broken' }; },
  'broken-link-external': f => { const e = f.evidence || {}; return { head: () => 'Link to another website is broken: "' + (e.linkText || '').slice(0, 50) + '"', what: () => 'The link points to ' + (e.href || '') + ', which ' + statusText(e.status) + '.', owner: 'content', cause: 'links-external' }; },
  'menu-link-broken': f => { const e = f.evidence || {}; return { head: () => 'Menu link "' + (e.menu || '') + '" is broken', what: () => 'Clicking ' + (e.menu || 'this menu link') + ' opens ' + (e.href || '') + ', which ' + statusText(e.status) + '.', owner: 'dev' }; },
  'video-broken': f => ({ head: () => 'Video does not play: ' + ((f.evidence || {}).src ? String(f.evidence.src).split('?')[0].split('/').pop() : f.title.replace(/^Video does not play:\s*/, '')), what: () => 'The video file ' + ((f.evidence || {}).src || '') + ' does not load, so visitors see an empty player.', owner: 'dev' }),
  'console-error': () => ({ head: () => 'A program error occurs on the page', what: () => 'The page\'s JavaScript stops with an error. Parts of the page that depend on it (menus, sliders, forms, charts) may not work.', owner: 'dev' }),
  'reduced-motion': () => ({ what: () => 'Visitors who turned on "reduce motion" in their phone or computer settings (common for people who get dizzy from animation) get a broken experience.', owner: 'dev' }),
  'menu-dead-child': f => { const m = /^(English|Arabic) menu: .* under "([^"]+)"/.exec(f.title) || [], ex = (f.evidence || {}).samples || (f.evidence || {}).labels || []; return { head: () => (m[1] || 'Menu') + ' menu: links under "' + (m[2] || '') + '" have no real address', what: () => 'In the ' + (m[1] || '') + ' main menu, under "' + (m[2] || '') + '": ' + (ex.length ? ex.slice(0, 8).map(x => '"' + (typeof x === 'string' ? x : x.label || '') + '"').join(', ') : f.title.replace(/^.*e\.g\. /, '')) + '.', owner: 'dev', cause: 'menu-dead' }; },
  'menu-untranslated': f => ({ what: () => 'Arabic menu items still in English: ' + (((f.evidence || {}).samples) || []).slice(0, 6).map(x => '"' + x + '"').join(', ') + '.', what: () => 'Some items in the Arabic menu still show English text.', owner: 'content' }),
  untranslated: () => ({ what: () => 'English text was left on the Arabic page.', owner: 'content' }),
  'wrong-script': () => ({ what: () => 'Arabic text appears on the English page.', owner: 'content' }),
  spelling: () => ({ owner: 'content', cause: 'spelling' }),
  'image-placeholder': f => ({ what: () => ((f.evidence || {}).kind === 'placeholder' ? 'A placeholder picture is shown instead of the real one' : 'The picture slot is empty') + ((f.evidence || {}).alt ? ' for "' + f.evidence.alt + '"' : '') + ((f.evidence || {}).src && f.evidence.src !== '(no file)' ? '. File: ' + String(f.evidence.src).split('?')[0] : '') + '.', owner: 'content', cause: 'images-missing' }),
  'image-duplicate': f => ({ what: () => 'The picture ' + String((f.evidence || {}).src || '').split('?')[0] + ' appears ' + ((f.evidence || {}).times || 'several') + ' times on the page' + (((f.evidence || {}).alts || []).length > 1 ? ', for different items: ' + f.evidence.alts.map(a => '"' + a + '"').join(', ') : '') + '.', owner: 'content' }),
  'offensive-word': f => ({ what: () => 'The word "' + ((f.evidence || {}).word || '') + '" appears in: "' + ((f.evidence || {}).text || '').slice(0, 140) + '".', owner: 'content' }),
  'name-inconsistent': (f, ctx) => ({ what: () => (((f.evidence || {}).forms) || []).map(x => '"' + x.word + '" on ' + x.pages.length + ' page' + (x.pages.length === 1 ? '' : 's') + ' (for example ' + x.pages.slice(0, 2).map(p => full(ctx, p)).join(', ') + ')').join('; ') + '.', owner: 'content' }),
  'repeated-word': () => ({ owner: 'content', cause: 'spelling' }),
  covered: () => ({ owner: 'dev', cause: 'covered' }), 'covered-scroll': () => ({ owner: 'dev', cause: 'covered' }),
  lcp: () => ({ what: () => 'The main picture or heading takes long to appear, so the page feels slow and some visitors leave.', owner: 'dev' }),
  cls: () => ({ what: () => 'Content jumps around while the page loads, so visitors lose their place or tap the wrong thing.', owner: 'dev' }),
  'html-size': () => ({ what: () => 'The page code itself is very large, which slows the first view, especially on phones.', owner: 'dev' }),
  'page-weight': () => ({ what: () => 'The page downloads a lot of data, which is slow and costly on mobile networks.', owner: 'dev' }),
  'slow-response': () => ({ what: () => 'The server takes long to start sending the page.', owner: 'server' }),
  'title-missing': () => ({ what: () => 'These pages have no title, so the browser tab and Google results show no proper name.', owner: 'seo' }),
  noindex: () => ({ owner: 'seo' }), 'robots-blocks-all': () => ({ owner: 'seo' }),
  'reference-missing': () => ({ owner: 'content' }), 'contact-invalid': () => ({ owner: 'content' }), 'legal-missing': () => ({ owner: 'content' }),
};
// Replace bare addresses such as /en/opportunities in a sentence with the page's name.
const named = (ctx, t, url) => String(t || '').replace(/(^|[\s("'])(\/(?:en|ar)(?:\/[^\s,;)"']*)?)(?=$|[\s,;)"'.])/g, (m, a, p) => a + pageName(ctx, p) + (url ? ' (' + full(ctx, p) + ')' : ''));
// Replace every bare address (/en/..., /ar/..., /llms.txt) in a text with the full address.
const fullify = (ctx, t) => String(t || '').replace(/(^|[\s("'→:])(\/\/?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/[^\s,;)"']*)/gi, (m, a, p) => a + full(ctx, p)).replace(/(^|[\s("'→:])(\/(?:en|ar)(?:\/[^\s,;)"']*)?|\/[\w.-]+\.(?:txt|xml))(?=$|[\s,;)"'.])/g, (m, a, p) => a + full(ctx, p));
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const OWNER_RULE = { 'server-unstable': 'server', 'rtl-align': 'dev', 'ar-broken': 'content', 'ar-mixed': 'content', 'ar-punctuation': 'content', 'ai-translation': 'content', 'heading-hierarchy': 'design', 'line-length': 'design', 'line-height': 'design', 'sticky-tall': 'design', 'https-redirect': 'server', 'mixed-content': 'dev', 'soft-404': 'dev', 'favicon-missing': 'dev', 'anchor-missing': 'dev' };
const OWNER_BIZ = { 'biz-risk': 'mgmt' };
const ownerOfLens = { nav: 'dev', visual: 'dev', content: 'content', links: 'dev', seo: 'seo', a11y: 'dev', perf: 'dev', security: 'security', business: 'finance', accuracy: 'data' };


// What a check means, in words anyone can follow, before any "why it matters". Keyed by rule (axe rules by id).
const MEANING = {
  'sec-headers': 'Security headers are short instructions the server sends with every page, telling the browser how to protect the visitor: always use the encrypted connection, refuse scripts from unknown places, and do not let other sites show this site inside a frame.',
  'sec-exposed-file': 'Some files on a web server are for the server only: settings, passwords, source code history. They must never be downloadable. Here one of them answers to anyone who asks for its address.',
  'sec-cookies': 'Cookies are small notes the site stores in the visitor\'s browser, such as the login session. Three settings protect them: Secure (only sent over encryption), HttpOnly (scripts cannot read it) and SameSite (other sites cannot use it).',
  'sec-cert': 'The security certificate proves the site is who it says it is and makes the connection encrypted. Browsers block sites whose certificate is invalid or expired.',
  'consent-before-tracking': 'Analytics and advertising tools record what visitors do. Saudi Arabia\'s Personal Data Protection Law (PDPL) expects visitors to agree before non-essential tracking starts.',
  'privacy-notice-missing': 'A privacy notice tells visitors what personal data the site collects, why, and how to contact the organisation about it. PDPL requires it.',
  'claim-wrong': 'Super Bot looked up this figure on the internet, starting with official sources (Saudi government sites, GASTAT, SAMA, IMF, World Bank). The official source gives a different value for the same thing.',
  'claim-outdated': 'Super Bot found an official source for this figure, but a newer official value has since been published.',
  'claim-unverified': 'Super Bot searched for an official source for each of these figures and could not find one. That does not mean they are wrong, only that a person must confirm them.',
  'acct-wrong': 'Super Bot did this task as the role would, in the test environment, then compared what the system showed with the correct answer worked out by fixed accounting rules (not by AI).',
  'biz-risk': 'The CEO role read the key figures from the accounting system (revenue, costs, cash, receivables, current assets and liabilities, the largest customer) and code worked out the business ratios. A ratio outside the common management range is reported here as a business risk, separate from system problems.',
  'acct-zatca': 'Super Bot checked the invoice against Saudi e-invoicing (ZATCA) rules. The QR code was read by code, not by AI, and each of its fields was compared with the invoice: seller name, seller VAT number, date and time, total with VAT and VAT total. VAT numbers must be 15 digits starting and ending with 3, and credit notes must refer to the original invoice.',
  'acct-control': 'An accounting system must refuse some actions: entries where debits and credits differ, approving your own entry, or posting into a closed period. Super Bot tried one of these and the system allowed it.',
  'task-blocked': 'Super Bot tried to do a normal task for this role, step by step like a person, and could not finish it.',
  'ai-link-label': 'A link\'s label promises where it goes. Super Bot opened the link and compared the label with the title and heading of the page it actually opens.',
  'ai-image-relevance': 'Super Bot looked at the picture and the heading or text next to it, and the picture does not show what the section is about.',
  'ai-page-incomplete': 'Pages of this type should cover a standard set of parts (overview, key figures, opportunities, incentives, next step and so on). Super Bot checked the page against that list.',
  'page-error': 'When someone opens a web address, the website\'s server must send the page back. Here the server sent an error (or nothing) instead of the page.',
  'missing-translation': 'Every English page should have an Arabic twin at the same address with /ar instead of /en. Here the Arabic twin sends an error instead of the page.',
  'failed-request': 'A web page is built from many separate files: pictures, program files, style files and data. The page asks the server for each one. Here one of those files came back with an error.',
  'broken-image': 'A picture on the page points to an image file. Here that file could not be loaded, so the picture is missing.',
  'broken-link': 'A link takes the visitor to another address when clicked. Here the address it points to does not work.',
  'broken-link-external': 'A link takes the visitor to a page on another website. Here that page no longer works.',
  'menu-link-broken': 'Each menu item opens a page. Here the page it opens does not work.',
  'menu-dead-child': 'A normal menu link has a real web address behind it (for example https://site/en/economy). These items have none: they only react to a click through program code. They still look like links, but people cannot open them in a new tab, copy or share them, and Google cannot follow them.',
  'menu-dead-item': 'A menu item should open a page or a dropdown. This one does nothing when pointed at or clicked.',
  'menu-dropdown-broken': 'A menu item with a dropdown should show its list of links when pointed at or clicked. This dropdown does not open.',
  'menu-untranslated': 'On the Arabic site every menu item should be in Arabic. Some items still show the English text.',
  'menu-parity': 'The English and Arabic menus should offer the same items. They differ.',
  'menu-inconsistent': 'The main menu should be the same on every page. On some pages it is different.',
  untranslated: 'On the Arabic version of a page, all visible text should be in Arabic. Some text was left in English.',
  'wrong-script': 'On the English version of a page, all visible text should be in English. Some Arabic text appears.',
  'reduced-motion': '"Reduce motion" is a setting on phones and computers for people who feel dizzy from animations. When it is on, the site should still show everything, just without movement.',
  covered: 'Something that should be visible and clickable has another element (a sticky bar, a button, a banner) drawn on top of it.',
  'covered-scroll': 'While the visitor scrolls, a bar or button that stays fixed on screen slides over other content and hides it.',
  'stray-line': 'A border or divider line sticks out past the edge of the bar it belongs to. It looks like a drawing mistake.',
  'bars-misaligned': 'Two bars that sit on top of each other (for example the header and a menu bar) should line up at the edges. They are offset.',
  'horizontal-scroll': 'A page should fit the width of the screen. This one is wider, so visitors must scroll sideways.',
  'screen-parity': 'The same page should show the same content on every screen size. Some content is missing on one size.',
  'image-blurry': 'The image file is smaller than the space it is shown in, so the browser stretches it and it looks soft or pixelated.',
  'image-stretched': 'The image is shown in a different shape than the file, so it looks squashed or stretched.',
  'overlay-large': 'On the first visit, a cookie or notice banner appears. This one covers a large part of the screen.',
  'video-broken': 'The page has a video player, but the video file behind it cannot be loaded.',
  'console-error': 'Websites run program code (JavaScript) in the browser. This code stopped with an error on the page.',
  'image-placeholder': 'Every picture slot should show a real, uploaded picture. Here the slot shows a placeholder (a stand-in picture such as "no image") or nothing at all, which usually means the picture was never uploaded.',
  'image-duplicate': 'Each item on a page (a person, a project, a news story) normally has its own picture. Here one picture file is repeated several times on the same page.',
  'offensive-word': 'An offensive word is profanity, an insult or abusive language, in English or Arabic.',
  'name-inconsistent': 'A name of a place, person or organisation should be spelled the same way everywhere on the site. Here one name is spelled in different ways on different pages.',
  'content-placeholder': 'Placeholder text is temporary text left by designers or developers (for example "lorem ipsum", "TODO", "{{name}}" or "undefined") that should never reach visitors.',
  'server-unstable': 'A reliable website opens every page on the first try. Here some pages first returned an error or no answer, then opened when the agents tried again a little later.',
  'heading-hierarchy': 'Headings come in levels: H1 is the page title, H2 a main section, H3 a sub-section. Each level should look smaller than the one above it, so readers see what matters most.',
  'line-length': 'Line length is how many characters fit on one line of a paragraph. Around 60 to 90 is comfortable; much longer lines are hard to follow.',
  'line-height': 'Line height is the space between lines of a paragraph. About 1.5 times the text size is comfortable to read.',
  'sticky-tall': 'Some bars (header, menu, notices) stay fixed on screen while the visitor scrolls. On a phone they should take only a small part of the screen.',
  'rtl-align': 'Arabic is written and read from right to left, so Arabic paragraphs should start at the right edge.',
  'ar-punctuation': 'Arabic uses its own punctuation: ؟ for a question mark and ، for a comma.',
  'ar-broken': 'Arabic letters join to each other inside a word. When they show as separate letters, or with spaces between them, the word cannot be read properly.',
  'ar-mixed': 'An Arabic word should contain only Arabic letters. Here English letters are mixed into Arabic words.',
  'ai-translation': 'The Arabic page should say the same thing as the English page. The AI translator compared both and found a passage where the Arabic is wrong, missing or reads like a poor machine translation.',
  'anchor-missing': 'Some links jump to a section further down the same page (their address ends with #name). The section they point to must exist.',
  'mixed-content': 'A secure page (https) must load all its files securely too. Files loaded over plain http break the security of the page.',
  'https-redirect': 'Every site has an insecure address (http://) and a secure one (https://). Visitors who use the insecure one should be moved to the secure one automatically.',
  'soft-404': 'When someone opens an address that does not exist, the site should answer "page not found" (error 404). Here it shows a normal page instead.',
  'favicon-missing': 'A favicon is the small logo shown in the browser tab, bookmarks and history.',
  spelling: 'A word on the page is not in the dictionary. It may be a typing mistake, or a correct name the dictionary does not know.',
  'repeated-word': 'The same word appears twice in a row, for example "the the".',
  'punctuation-spacing': 'In English, there is no space before a question mark, comma or full stop.',
  'reference-missing': 'A list that should show all 13 regions of Saudi Arabia shows only some of them.',
  'reference-wrong': 'A region name on the page is not one of the 13 official regions.',
  lcp: 'This measures how long the biggest picture or heading takes to appear. Under 2.5 seconds is good.',
  cls: 'This measures how much the page jumps around while it loads. Things should stay where they first appear.',
  'html-size': 'Before a browser can show a page, it downloads the page\'s code. This code is very large.',
  'page-weight': 'This is the total amount of data a visitor downloads to see the page.',
  'big-image': 'Image files should be compressed for the web. These are very large files.',
  'image-format': 'Modern image formats (WebP, AVIF) are much smaller than JPEG or PNG for the same quality.',
  'slow-response': 'This is the time the server takes before it starts sending the page.',
  'title-missing': 'Every page has a title: the name shown in the browser tab and as the blue headline in Google results. These pages have none.',
  'title-length': 'The page title shows in Google results. Around 50 to 60 characters fits without being cut off.',
  'description-missing': 'The meta description is the short summary Google shows under the page title in search results.',
  'description-length': 'The meta description is the short summary under the title in Google results. About 120 to 155 characters fits.',
  'description-duplicate': 'Each page should have its own summary for Google. These pages share the same one.',
  'title-duplicate': 'Each page should have its own title. These pages share the same one.',
  'h1-missing': 'Every page should have one main heading (H1) saying what the page is about. Google and screen readers rely on it.',
  'h1-multiple': 'A page should have one main heading (H1). This page has several.',
  'canonical-missing': 'A canonical tag tells Google which address is the main one for a page, so copies are not counted separately.',
  noindex: 'A "noindex" tag tells Google not to list the page in search results.',
  'robots-blocks-all': 'robots.txt is a file that tells search engines which pages they may visit. This one blocks the whole site.',
  'social-tags-missing': 'These tags control the picture and text shown when a page is shared on LinkedIn, WhatsApp or X.',
  'redirect-temporary': 'When an address moves, the old one should forward permanently (code 301). These forward "temporarily" (302), which Google treats as not moved.',
  'legal-missing': 'Official sites should link to their privacy policy, terms and cookie notice, usually in the footer.',
  'contact-invalid': 'Phone numbers and email addresses on the page should be written in a format phones and email apps can use.',
  'social-generic': 'Social media icons should open the organisation\'s own profile, not the social network\'s home page.',
  'lang-parity': 'The English and Arabic versions of a page should carry the same content. One has noticeably less.',
  'analytics-missing': 'Analytics tags (for example Google Analytics) count visitors so the team can see how the site is used.',
  'small-text': 'Text on phones should be at least 12 px so it can be read without zooming.',
  'tap-target': 'On phones, buttons and links need to be big enough for a finger.',
};
const AXE_MEANING = {
  'color-contrast': 'Contrast is how much text stands out from its background. Light grey text on white, for example, has low contrast.',
  'label-content-name-mismatch': 'Screen readers (software that reads the page aloud for blind visitors) use a hidden name for each button. That hidden name should match the words on the button.',
  'role-img-alt': 'Blind visitors use screen readers that read the page aloud. Charts and images need a short text description for the reader to say.',
  'image-alt': 'Alt text is a short description of an image, read aloud to blind visitors and used by Google.',
  'target-size': 'Buttons and links must be big enough to hit with a finger: at least 24 by 24 pixels.',
  listitem: 'Lists in the page code have a fixed structure. Here list items sit outside a list, which only screen readers notice.',
  'document-title': 'Every page has a title, shown in the browser tab and read first by screen readers.',
  'button-name': 'Every button needs a name (text or a hidden label) so screen readers can say what it does.',
  'link-name': 'Every link needs text so screen readers can say where it goes.',
};

// Two transliterations of one Arabic name differ only in vowels or doubled letters (Aseer and Asir, Jubail and Jubayl); different consonants mean different names (Khalid and Khalil).
const skel = w => String(w).toLowerCase().replace(/^al-?/, '').replace(/[aeiouyw'’-]/g, '').replace(/(.)\1+/g, '$1');
const regionWord = w => /^(eastern|sharqia|sharqiya|ash sharqiyah)$/.test(w);
const NAME_DIFFERENT = new Set(['saudi|saudia', 'arabia|arabic', 'arabic|arabia', 'oman|omani', 'qatar|qatari']);
const WORDS_OK = new Set('capita per biometric biometrics inclusivity industrials matcher matchmaking geospatial upskilling reskilling onshoring nearshoring offtake offtaker greenfield brownfield localisation localised hydrogen electrolyser electrolysers desalination petrochemicals downstream upstream midstream logistics fintech proptech insurtech regtech agritech edtech medtech healthtech ecommerce omnichannel decarbonisation decarbonization circularity scalability interoperability cybersecurity datacenter datacentres hyperscale hyperscaler hyperscalers'.split(' '));
// Findings that are not real problems for the people who will read the report. They are kept, but listed apart
// with the reason, and left out of the counts. ctx.devHost: a test or staging address, where some things are normal.
function noiseReason(f, ctx, health) { const r = noiseReasonEn(f, ctx, health); return ctx.ar ? AR.noise(r) : r; }
function noiseReasonEn(f, ctx, health) {
  const ev = f.evidence || {}, dev = ctx.devHost;
  if (f.verify && f.verify.status === 'not-reproduced') return 'Did not happen again when Super Bot re-checked it: ' + (f.verify.how || 'not reproduced') ;
  if (f.review === 'rejected') return 'Rejected by a reviewer' + (f.review_note ? ': ' + f.review_note : '.');
  if (dev && ['robots-blocks-all', 'robots-blocks-ai', 'noindex', 'llms-test-content', 'analytics-missing', 'sitemap-missing', 'llms-missing'].includes(f.rule)) return 'Normal on a test site (' + ctx.host + '). Check it again on the live site.';
  if (['design-fonts', 'design-sizes', 'design-buttons'].includes(f.rule)) return 'A design consistency observation, not a fault visitors run into.';
  if (f.rule === 'contact-invalid') { const all = (ev.phones || []).concat(ev.emails || []); const t = all.length ? all : String(f.title).replace(/^.*?:\s*/, '').split(/,\s*/); if (t.every(x => /^\d{3,4}$/.test(String(x).trim()))) return 'These are short service numbers (for example 112, 999, 998 are Saudi emergency numbers), which are valid.'; }
  if (f.rule === 'spelling') { const w = ((/"([^"]+)"/.exec(f.title)) || [])[1] || '', ctxs = ((ev.samples || []).join(' ') + ' ' + (ev.sentence || '')); if (w && (new RegExp('[\\w.-]*' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\w-]*\\.(gov|com|sa|org|net)', 'i').test(ctxs) || /^[A-Z]{2,}$/.test(w) || /\d/.test(w))) return 'The word is part of a web address, an acronym or a code, not a spelling mistake.'; }
  if (f.rule === 'reduced-motion' && health && health.unstable && ev.reduced != null && ev.normal != null && ev.reduced >= ev.normal * 0.95) return 'Not reliable: the page showed all its text with reduce motion on, and the menu check ran while the server was failing.';
  if (f.rule === 'reduced-motion' && health && health.unstable && /menu does not open/.test(f.title) && /with reduce motion: (\d+)/.test(f.detail || '') && +RegExp.$1 >= +(/normal motion: (\d+)/.exec(f.detail || '') || [0, 1e9])[1]) return 'Not reliable: the page showed all its text with reduce motion on, and the menu check ran while the server was failing.';
  // Section links in tab bars and card grids are usually opened by script, so a missing id is not proof of a dead link.
  if (f.rule === 'anchor-missing') { const sl = String(f.selector || '') + ' ' + String(ev.sel || ''), tx = String(ev.text || ((/^Link "([\s\S]*)" jumps/.exec(f.title) || [])[1]) || ''); if (/tab|nav|section-nav|scroll|chip|pill|card|tile/i.test(sl) || /\n/.test(tx) || tx.length > 45) return 'Not confirmed: this link sits in a tab bar or card grid that scripts usually handle, so the missing section id alone does not prove the link is dead. Click it to confirm.'; }
  // Different words, not different spellings: Arabia and Arabian, Saudi and Saudia (the airline), Arabic.
  if (f.rule === 'name-inconsistent') { const fm = (ev.forms || []).map(x => String(x.word || '')); const t = fm.length ? fm : ((String(f.title).match(/"([^"]+)"/g) || []).map(x => x.slice(1, -1)));
    if (t.length === 2) { const [a, b] = t.map(x => x.toLowerCase()).sort((x, y) => x.length - y.length); const suf = b.startsWith(a) ? b.slice(a.length) : null;
      if ((suf !== null && /^(n|c|s|a|an|ns|ia|ian|ic|ese|i)$/.test(suf)) || (a.slice(0, -1) === b.slice(0, -1) && /^(a|i|c|n)$/.test(a.slice(-1)) && /^(a|i|c|n)$/.test(b.slice(-1))) || NAME_DIFFERENT.has(a + '|' + b) || (!regionWord(a) && skel(a) !== skel(b))) return 'These are different words (for example a country and its adjective, or a brand), not two spellings of one name.'; } }
  // An Arabic prefix letter (and, so, with) joined to an English acronym or brand, such as "وESG", is normal in Arabic writing.
  if (f.rule === 'ar-mixed') { const bit = ((/e\.g\. "([^"]+)"/.exec(f.title)) || [])[1] || ''; if (/^[\u0648\u0641\u0628\u0644\u0643\u0627\u0644]{1,2}[A-Z0-9][A-Za-z0-9]*$/.test(bit) || /^[\u0621-\u064A][A-Z0-9]{1,6}$/.test(bit)) return 'An Arabic prefix joined to an English acronym or brand (for example "وESG") is normal in Arabic writing, not a typing mistake.'; }
  // Real English words the dictionary does not know.
  if (f.rule === 'spelling') { const w = ((/"([^"]+)"/.exec(f.title)) || [])[1] || ''; if (WORDS_OK.has(w.toLowerCase())) return 'A correct English word that the spelling dictionary does not know.'; }
  if (f.source === 'ai' && (f.confidence || 0) < 0.6) return 'The AI reviewer was not confident enough (' + Math.round((f.confidence || 0) * 100) + '%).';
  return null;
}

function explain(f, ctx) {
  if (ctx.ar) return explainAr(f, ctx);
  const pages = (f.pages || []).map(normPath);
  const axeId = /^axe-/.test(f.rule) ? f.rule.slice(4) : null, ax = axeId && AXE[axeId];
  const r = (RULES[f.rule] || (() => ({})))(f, ctx);
  const first = pages[0] || pathOf(f.url || '/');
  const firstName = pageName(ctx, first);
  let head = r.head ? r.head(pages.length > 1 && /does not open/.test(r.head('x')) ? plural(pages.length, 'page') : firstName) : ax ? ax[0] + (pages.length > 1 ? ' (' + plural(pages.length, 'page') + ')' : '') : f.title;
  head = named(ctx, head); if (!/^\S+\.\w{2,4}\b/.test(head)) head = head.charAt(0).toUpperCase() + head.slice(1);
  const meaning = (axeId && AXE_MEANING[axeId]) || MEANING[f.rule] || '';
  const what = (r.what && r.what(firstName)) || (ax ? ax[1] : f.detail && !/^page\.goto/.test(f.detail) ? f.detail : f.why || f.title);
  const owner = OWNER[r.owner || (ax && ax[3]) || OWNER_BIZ[f.rule] || OWNER_RULE[f.rule] || ownerOfLens[f.lens] || 'dev'];
  const why = f.why || (ax ? ax[1] : '');
  const fix = (ax && ax[2]) || f.fix || '';
  // Where: every page as its full address, name and how to reach it.
  const screens = (f.viewports || []).join(', '), langs = (f.langs || []).filter(Boolean).map(l => LANG_NAME[l] || l.toUpperCase()).join(', ');
  const target = targetOf(f, ctx);
  const rows = (pages.length ? pages : [first]).slice(0, 60).map(p => ({ path: p, url: full(ctx, p), name: pageName(ctx, p), from: reachedFrom(ctx, p, f) }));
  const steps = stepsFor(f, ctx, rows[0], target, screens, langs);
  return { head, meaning, what: named(ctx, what, true), why, fix, owner, area: AREA[f.lens] || f.lens, target, rows, pageCount: pages.length, screens, langs, steps, cause: r.cause || null, technical: fullify(ctx, f.title + (f.detail ? '. ' + f.detail : '')), element: f.selector || '' };
}
// The same finding in Arabic: Arabic wording from explain-ar.js, the owner and the cause from the English tables.
// Anything the Arabic layer does not know keeps the agent's English words.
function explainAr(f, ctx) {
  const pages = (f.pages || []).map(normPath);
  const axeId = /^axe-/.test(f.rule) ? f.rule.slice(4) : null, ax = axeId && AXE[axeId], axa = axeId && AR.AXE[axeId];
  const r = (RULES[f.rule] || (() => ({})))(f, ctx), ra = (AR.RULES[f.rule] || (() => ({})))(f, ctx, H);
  const first = pages[0] || pathOf(f.url || '/');
  const firstName = pageName(ctx, first);
  let head = ra.head ? ra.head(pages.length > 1 && ra.many ? AR.PAGES_N(pages.length) : firstName) : axa ? axa[0] + (pages.length > 1 ? ' (' + AR.PAGES_N(pages.length) + ')' : '') : AR.title(f) || (axeId && AR.AXE_HEAD[axeId]) || f.title;
  head = named(ctx, head);
  const meaning = (axeId && AR.AXE_MEANING[axeId]) || AR.MEANING[f.rule] || '';
  const detailAr = f.detail && !/^page\.goto/.test(f.detail) ? (AR.detail(f) || f.detail) : '';
  const what = (ra.what && ra.what(firstName)) || (axa ? axa[1] : detailAr || AR.why(f) || f.why || AR.title(f) || f.title);
  const owner = AR.OWNER[r.owner || (ax && ax[3]) || OWNER_BIZ[f.rule] || OWNER_RULE[f.rule] || ownerOfLens[f.lens] || 'dev'];
  const why = AR.why(f) || f.why || (axa ? axa[1] : '');
  const fix = (axa && axa[2]) || (axeId ? (AR.ruleAr('axe') || [])[1] : '') || AR.fix(f) || f.fix || '';
  const screens = (f.viewports || []).map(AR.vp).join('، '), langs = (f.langs || []).filter(Boolean).map(l => AR.LANG_NAME[l] || l.toUpperCase()).join('، ');
  const target = AR.targetOf(f, ctx, H);
  const rows = (pages.length ? pages : [first]).slice(0, 60).map(p => ({ path: p, url: full(ctx, p), name: pageName(ctx, p), from: reachedFrom(ctx, p, f) }));
  const steps = AR.stepsFor(f, ctx, rows[0], target, screens, langs, H);
  // The technical details repeat the agent's record in Arabic. Raw browser messages and anything
  // the Arabic layer does not recognise stay in the agent's own English words.
  const tTitle = AR.title(f) || f.title, tDetail = f.detail ? (/^page\.goto/.test(f.detail) ? f.detail : (AR.detail(f) || f.detail)) : '';
  const technical = fullify(ctx, tTitle + (tDetail ? (/[.!?؟]$/.test(tTitle) ? ' ' : '. ') + tDetail : '')) + (axeId && !axa && f.fix ? '. ' + f.fix : '');
  return { head, meaning, what: named(ctx, what, true), why, fix, owner, area: AR.AREA[f.lens] || f.lens, target, rows, pageCount: pages.length, screens, langs, steps, cause: r.cause || null, technical, element: f.selector || '' };
}
// The broken thing itself, when it is not the page (a file, a link target, an image).
function targetOf(f, ctx) {
  const e = f.evidence || {};
  if (f.rule === 'failed-request' && e.url) return { label: 'File that fails', url: full(ctx, String(e.url).split('?')[0]), status: e.status };
  if (/broken-link|menu-link-broken/.test(f.rule) && e.href) return { label: 'Link points to', url: full(ctx, e.href), status: e.status, text: e.linkText || e.menu || '' };
  if (f.rule === 'broken-image' && e.src) return { label: 'Image file', url: full(ctx, String(e.src).split('?')[0]), text: e.alt ? 'Image "' + e.alt + '"' : '' };
  if (f.rule === 'image-placeholder' && e.src) return { label: 'Picture slot', url: e.src === '(no file)' ? '' : full(ctx, String(e.src).split('?')[0]), text: e.alt ? 'Picture "' + e.alt + '"' : '' };
  if (f.rule === 'video-broken' && e.src) return { label: 'Video file', url: full(ctx, e.src) };
  if ((f.rule === 'page-error' || f.rule === 'missing-translation')) return { label: 'Server answer', status: e.status || 0, url: '' };
  return null;
}
function stepsFor(f, ctx, row, target, screens, langs) {
  if (!row) return [];
  const scr = screens ? screens.split(', ')[0] : 'Desktop', out = [];
  if (/^Main menu|^Phone menu/.test(row.from)) out.push('Open ' + full(ctx, langOfPath(row.path) === 'ar' ? '/ar' : '/en') + ', then use ' + row.from + '.');
  else if (/^Link "/.test(row.from)) out.push('Open the page that links to it and click the ' + row.from.replace(/ on (https?:\S+)$/, ' ($1)') + '.');
  out.push('Or open ' + row.url + ' directly on a ' + scr.toLowerCase() + ' screen' + (langs ? ' (' + langs.split(', ')[0] + ')' : '') + '.');
  if (target && target.url && f.rule === 'failed-request') out.push('Open the browser developer tools, Network tab: ' + target.url + ' returns ' + (target.status || 'no answer') + '.');
  else if (target && target.url && /link/.test(f.rule)) out.push('Click "' + (target.text || 'the link') + '": it opens ' + target.url + ', which fails.');
  else if (f.rule === 'page-error' || f.rule === 'missing-translation') out.push('Expected: the page content. Actual: an error page (' + (+target.status ? 'error ' + target.status : 'no answer within 45 seconds') + ').');
  else if (f.selector) out.push('Look for the element the screenshot points at (technical locator in the details).');
  return out;
}

// ---------------------------------------------------------------- grouping by cause
const CAUSE = {
  'down-server': ['Pages that do not open (server down)', 'The server returned an error or no answer for these pages, so visitors see an error page instead of the content.', 'Check the website application and CMS behind the web server (logs, memory, restarts) and fix what stops it from answering. Then open each address below to confirm.', 'server'],
  'down-404': ['Pages that do not exist (not found)', 'These addresses are linked from the site but show "page not found".', 'Create the pages, fix the links that point to them, or redirect each address to the right page.', 'dev'],
  'files-server': ['Files and data that fail to load because the server errors', 'Pages ask the server for images, data or program files and get an error back, so parts of the pages stay empty.', 'Fix the server endpoints listed below (most share one cause). Re-run the test once the server answers.', 'server'],
  images: ['Images that do not appear', 'Images on these pages do not load, so visitors see empty boxes.', 'Check that each image file exists and that the image server or CMS media library answers.', 'dev'],
  'links-slow': ['Links whose target did not respond', 'The pages these links open did not answer within 30 seconds when the agents checked them.', 'Usually the same server problem as the pages that do not open. Fix the server, then re-check.', 'server'],
  'links-broken': ['Broken links', 'These links lead to pages that do not exist or fail.', 'Correct each link or create the missing page.', 'content'],
  'links-external': ['Broken links to other websites', 'These links send visitors to pages on other websites that no longer exist.', 'Update or remove each link.', 'content'],
  spelling: ['Possible spelling mistakes', 'Spelling mistakes look careless on an official site. Some may be names or technical words that are correct.', 'Review each word with the content team; correct real mistakes and ignore the rest in Spotfix.', 'content'],
  'images-missing': ['Pictures that were never uploaded', MEANING['image-placeholder'], 'Upload the real picture for each item listed below in the CMS, or remove the empty picture slots.', 'content'],
  'menu-dead': ['Menu links without a real web address', MEANING['menu-dead-child'], 'Give every menu link a real address (<a href="https://...">) instead of a click handler. Where an item should only open a section of the page, link to that section (#economy).', 'dev'],
  covered: ['Items covered by other elements', 'A sticky bar, button or banner is drawn on top of these items, so visitors cannot read or press them.', 'Fix the stacking order (z-index) or add space so nothing sits on top of the content.', 'dev'],
};
function groupFindings(findings, ctx) {
  const groups = [], byKey = new Map();
  for (const f of order(findings)) {
    const x = f.x || explain(f, ctx);
    const key = x.cause && CAUSE[x.cause.replace(/-\d+$/, '-404')] ? x.cause.replace(/^down-(4\d\d)$/, 'down-404').replace(/^files-\d+$/, 'files-' + (f.evidence && f.evidence.status)) : null;
    if (key && CAUSE[key]) {
      if (!byKey.has(key)) { const c = CAUSE[key], ca = ctx.ar ? AR.CAUSE[key] || c : c, g = { key, head: ca[0], what: ca[1], fix: ca[2], owner: (ctx.ar ? AR.OWNER : OWNER)[c[3]], why: ctx.ar ? x.why : f.why || '', severity: f.severity, lens: f.lens, area: ctx.ar ? AR.AREA[f.lens] || f.lens : AREA[f.lens], members: [] }; byKey.set(key, g); groups.push(g); }
      const g = byKey.get(key); g.members.push({ f, x }); if (SEV.indexOf(f.severity) < SEV.indexOf(g.severity)) g.severity = f.severity;
    } else groups.push({ key: 'one:' + (f.id || f.fp || groups.length), head: x.head, what: x.what, fix: x.fix, owner: x.owner, why: x.why, severity: f.severity, lens: f.lens, area: x.area, members: [{ f, x }] });
  }
  for (const g of groups) if (g.members.length > 1) g.head += ' (' + g.members.length + ')';
  return groups.sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || b.members.length - a.members.length);
}
function order(findings) { return findings.slice().sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || (b.pages || []).length - (a.pages || []).length); }

// ---------------------------------------------------------------- is this run trustworthy, and what is the verdict
function runHealth(findings, ctx) {
  const s = ctx.s, langs = (s.languages || []).filter(l => l && l !== 'default').length || 1, total = (s.pages || 0) * langs;
  const down = new Set(), notFound = new Set();
  for (const f of findings) if (f.rule === 'page-error' || f.rule === 'missing-translation') { const st = (f.evidence || {}).status; (isServerFail(st) ? down : notFound).add(normPath((f.pages || [])[0] || f.path)); }
  const side = findings.filter(f => (f.x ? /server|images|links-slow/.test(f.x.cause || '') : false) || (f.rule === 'failed-request' && isServerFail((f.evidence || {}).status)) || (f.rule === 'broken-link' && /did not respond/.test(f.title)) || ((f.rule === 'page-error' || f.rule === 'missing-translation') && isServerFail((f.evidence || {}).status)) || f.rule === 'broken-image');
  const unstable = down.size >= 5 || (total && down.size / total >= 0.15);
  const c = {}; SEV.forEach(x => c[x] = findings.filter(f => f.severity === x).length);
  let level, verdict, rec;
  if (unstable) { level = 'bad'; verdict = 'Not ready, and this test needs repeating. The website\'s server stopped answering for ' + down.size + ' of ' + total + ' page addresses during the test. About ' + side.length + ' of the ' + findings.length + ' findings (pages, files, images and links that failed) are side effects of that outage, not separate problems. Fix the server first, then run the test again to see the real picture.'; }
  else if ((rec = findings.find(f => f.rule === 'server-unstable')) && (rec.pages || []).length >= 5) { level = 'bad'; verdict = 'Not ready. The server is unreliable: ' + rec.pages.length + ' page addresses failed at first and only opened on a second, slower try. They were tested on the second try, so the results below are complete, but visitors would see these errors. Fix the server and load-test it before launch.' + (c.critical ? ' There are also ' + plural(c.critical, 'critical problem') + '.' : ''); }
  else if (c.critical) { level = 'bad'; verdict = 'Not ready for launch. ' + plural(c.critical, 'problem') + ' stop visitors from using parts of the site and must be fixed first.'; }
  else if (c.high) { level = 'warn'; verdict = 'Close to ready. ' + plural(c.high, 'serious problem') + ' should be fixed before launch.'; }
  else { level = 'ok'; verdict = 'Ready. Only minor polish was found.'; }
  if (ctx.ar) verdict = AR.verdict(verdict);
  return { unstable, level, verdict, down: [...down], notFound: [...notFound], sideEffects: side.length, total, langs, counts: c };
}

// ---------------------------------------------------------------- filters (the same ones as the run screen), for section exports
function filterFindings(findings, q) {
  q = q || {};
  const text = String(q.q || '').toLowerCase();
  return findings.filter(x => {
    if (q.lens && x.lens !== q.lens) return false;
    if (q.sev && x.severity !== q.sev) return false;
    if (q.state && q.state !== 'all' && x.state !== q.state) return false;
    if (!q.state && x.state === 'ignored') return false;
    if (q.trend && x.trend !== q.trend) return false;
    if (q.vp && (x.viewports || []).indexOf(q.vp) < 0) return false;
    if (q.lang && (x.langs || []).indexOf(q.lang) < 0) return false;
    if (text && (x.title + ' ' + x.detail + ' ' + (x.pages || []).join(' ') + ' ' + x.selector + ' ' + x.rule).toLowerCase().indexOf(text) < 0) return false;
    return true;
  });
}
function describeFilter(q, lang) {
  if (lang === 'ar') return AR.describeFilter(q);
  q = q || {}; const p = [];
  if (q.lens) p.push(AREA[q.lens] || q.lens); if (q.sev) p.push(titleCase(q.sev) + ' severity'); if (q.state && q.state !== 'open' && q.state !== 'all') p.push(q.state === 'filed' ? 'Filed to the board' : titleCase(q.state));
  if (q.trend) p.push(q.trend === 'new' ? 'New since last run' : 'Still there since last run'); if (q.vp) p.push(q.vp + ' screen'); if (q.lang) p.push(LANG_NAME[q.lang] || q.lang.toUpperCase()); if (q.q) p.push('matching "' + q.q + '"'); if (q.persona) p.push(q.persona + ' view'); if (q.review === 'approved') p.push('Approved only'); if (q.verified) p.push('Confirmed by re-check');
  return p.join(', ');
}

// Everything a report or the run screen needs, in one step: plain words for every finding, noise set apart,
// the run's verdict computed from the real findings only, and the requested section (filter) applied.
function prepare(run, findings, filter, lang) {
  const ctx = makeCtx(run, lang);
  for (const f of findings) f.x = explain(f, ctx);
  let health = runHealth(findings, ctx);
  for (const f of findings) f.noise = noiseReason(f, ctx, health);
  const real = findings.filter(f => !f.noise);
  health = runHealth(real, ctx);
  const list = filterFindings(real, filter), noise = filterFindings(findings.filter(f => f.noise), Object.assign({}, filter, { state: 'all' }));
  return { ctx, health, all: findings, real, list, noise, groups: groupFindings(list, ctx), section: describeFilter(filter, lang) };
}

module.exports = { fullify, full, prepare, noiseReason, MEANING, makeCtx, explain, groupFindings, runHealth, filterFindings, describeFilter, statusText, pageName, reachedFrom, AREA, OWNER, SEV, order, plural };
