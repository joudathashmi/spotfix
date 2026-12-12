'use strict';
// Skills: what each role knows how to check, written as short expert playbooks.
// A role's skills go into the AI instructions for its page reviews and its tasks (only the skills a task uses),
// and are shown on the role's card, in the live view and in the reports.
// Custom roles can use any of these and add their own (name, one-line summary, what to check).
// Several finance checks (normal balances, bank reconciliation, close, variance analysis, controls testing, journal anomalies)
// draw on the finance-super-skill pack (get-zeked, MIT), rewritten for IFRS as endorsed by SOCPA and Saudi practice.

const SKILLS = [
  // ----- accounting -----
  { id: 'double-entry', name: 'Double-Entry Bookkeeping', area: 'Accounting', summary: 'Every entry has equal debits and credits, and the books stay in balance.',
    checks: ['Debits equal credits on every journal entry; an entry that does not balance must be refused.', 'Total debits equal total credits in the trial balance for any period.', 'Each line goes to a real account in the chart of accounts.', 'A posted entry is corrected by a reversing entry, never by editing or deleting it.', 'Assets and expenses carry debit balances; liabilities, equity and income carry credit balances; a balance on the wrong side needs explaining.'],
    tasks: ['journal-balanced', 'journal-unbalanced', 'trial-balance'], rules: ['acct-*'] },
  { id: 'vat-ksa', name: 'Saudi VAT', area: 'Tax', summary: 'Applies the right VAT category to each line (standard 15%, zero rated, exempt) and gets the arithmetic right to the halala.',
    checks: ['The standard rate is 15%; zero-rated lines (such as exports outside the GCC) and exempt lines (such as residential rent) carry no VAT.', 'Line VAT is the line amount before VAT times the rate, rounded to two decimals; the invoice VAT is the sum of the lines.', 'Subtotal before VAT plus VAT equals the total with VAT, in SAR.', 'Zero-rated and exempt lines show their category, not just 0%.'],
    tasks: ['tax-invoice', 'mixed-vat', 'simplified-qr', 'credit-note', 'vat-ties'], rules: ['acct-*'] },
  { id: 'zatca-einvoice', name: 'ZATCA E-Invoicing', area: 'Tax', summary: 'Knows what a tax invoice and a simplified tax invoice must show, and that issued invoices are never edited.',
    checks: ['A tax invoice for a business customer shows the title Tax Invoice, a unique sequential number, the issue date, seller and buyer names, both VAT numbers, each line with quantity, price, VAT rate and VAT amount, and totals in SAR.', 'A simplified tax invoice for a consumer carries a ZATCA QR code; the buyer VAT number is not needed.', 'A Saudi VAT number has 15 digits and starts and ends with 3.', 'An issued invoice cannot be changed or deleted; it is corrected only by a credit or debit note that refers to it.', 'Invoice content is in Arabic; other languages may appear alongside.'],
    tasks: ['tax-invoice', 'edit-posted', 'simplified-qr'], rules: ['acct-zatca'] },
  { id: 'receivables', name: 'Receivables And Collections', area: 'Accounting', summary: 'Records customer payments against the right invoice and keeps balances due correct.',
    checks: ['A part payment lowers the balance due by exactly the amount paid.', 'Amount paid plus balance due equals the invoice total.', 'Payments without an invoice, and overpayments, stay visible as customer credit.'],
    tasks: ['payment'], rules: ['acct-*'] },
  { id: 'reconciliation', name: 'Reconciliation', area: 'Accounting', summary: 'Proves that sub-ledgers and reports agree with the general ledger.',
    checks: ['The receivables aging total equals the accounts receivable balance in the trial balance.', 'Sub-ledger totals (receivables, payables, VAT) equal their control accounts for the same date.', 'Differences are explained to the halala, not rounded away.', 'Bank reconciliation: the book and bank balances agree once timing items (deposits in transit, cheques not yet cleared), bank charges and errors are listed.', 'Reconciling items older than 90 days are investigated, not carried forward.'],
    tasks: ['ar-ties', 'vat-ties'], rules: ['acct-*'] },
  { id: 'accruals-revenue', name: 'Accruals And Revenue Recognition (IFRS 15)', area: 'Accounting', summary: 'Income and costs land in the period they belong to.',
    checks: ['Revenue is recognised when control of the goods or service passes to the customer (IFRS 15), not when cash arrives.', 'Cash received before delivery is deferred revenue, a liability, until it is earned.', 'Costs incurred but not yet invoiced are accrued at period end, and usually reversed at the start of the next period.', 'Prepaid costs are an asset expensed over the months they cover; fixed assets are depreciated over their useful life.'],
    tasks: [], rules: ['acct-*'] },
  { id: 'document-control', name: 'Document Control', area: 'Accounting', summary: 'Every document shows its state clearly and posted documents are protected.',
    checks: ['It is always clear whether a document is draft, posted, paid or cancelled.', 'Drafts can be changed; posted documents cannot, only reversed or corrected by a note.', 'Document numbers are unique and follow one sequence.', 'Amounts show their currency and two decimals.'],
    tasks: ['edit-posted', 'delete-posted'], rules: ['acct-*'] },
  // ----- finance leadership and controls -----
  { id: 'financial-statements', name: 'Financial Statements (IAS 1)', area: 'Finance Leadership', summary: 'The profit and loss and the balance sheet add up and agree with each other.',
    checks: ['Net profit equals total income minus total expenses.', 'Total assets equal total liabilities plus total equity, with the current year profit inside equity.', 'The profit in the profit and loss equals the current year profit in the balance sheet.', 'Figures for the previous period are shown and labelled.'],
    tasks: ['reports-tie', 'bs-balances'], rules: ['acct-*'] },
  { id: 'segregation-of-duties', name: 'Segregation Of Duties', area: 'Controls', summary: 'No one can both create and approve the same entry, and each role can only do its own job.',
    checks: ['The person who creates an entry cannot approve it.', 'Viewers and executives can see figures but cannot post.', 'Approvals, period close and user rights are limited to named roles.'],
    tasks: ['self-approve', 'read-only'], rules: ['acct-*', 'task-*'] },
  { id: 'period-close', name: 'Period Close', area: 'Controls', summary: 'Closed periods stay closed: nothing can be posted, changed or deleted in them.',
    checks: ['Posting with a date in a closed period is refused with a clear message.', 'Reopening a period needs a separate, recorded authorization.', 'Back-dated entries in open periods are visible in the reports.', 'Sub-ledgers (receivables, payables, inventory, fixed assets) close before the general ledger, after accruals, depreciation and prepaid costs are posted.', 'A common target is closing within 10 working days, with every reconciliation signed off.'],
    tasks: ['closed-period'], rules: ['acct-*', 'task-*'] },
  { id: 'controls-testing', name: 'Controls Testing', area: 'Controls', summary: 'Tests a control the way an auditor would and keeps the evidence.',
    checks: ['A control is tested by trying to get past it; the system\'s own message or screen is kept as evidence.', 'An automated control can be tested with one to three tries when the system\'s general controls are sound; a manual control that runs daily needs a sample of about 25 items or more.', 'Each failure is rated: a control deficiency, a significant deficiency or a material weakness.', 'A common materiality benchmark is 5% of profit before tax.'],
    tasks: ['self-approve', 'closed-period', 'delete-posted', 'audit-trail', 'read-only'], rules: ['acct-control', 'task-*'] },
  { id: 'journal-anomalies', name: 'Journal Anomaly Review', area: 'Controls', summary: 'Spots entries that deserve a second look.',
    checks: ['Round amounts, amounts just below an approval limit, and the same amount posted twice.', 'Entries posted at weekends, at night or just after a period closed.', 'Manual entries to revenue, cash or suspense accounts with a vague description.', 'First digits of many amounts that stray far from Benford\'s law.'],
    tasks: [], rules: ['acct-*'] },
  { id: 'audit-trail', name: 'Audit Trail', area: 'Controls', summary: 'Every change can be traced: who did what, when, and what it was before.',
    checks: ['Each posted entry records the user and the date and time.', 'Edits and reversals keep the original values visible.', 'Posted entries are reversed, never deleted.', 'A report figure can be traced to the documents behind it.'],
    tasks: ['audit-trail', 'delete-posted', 'drill-down'], rules: ['acct-*', 'task-*'] },
  { id: 'investor-figures', name: 'Investor-Grade Figures', area: 'Finance Leadership', summary: 'Figures shown to investors are consistent, dated, sourced and in clear units.',
    checks: ['The same figure is the same on every page.', 'Each figure has a date and a source.', 'Currency and units are explicit (SAR or USD; millions or billions).', 'Nothing contradicts the official statistics or overstates results.'],
    tasks: [], rules: ['claim-*', 'ai-claim*'] },
  { id: 'variance-analysis', name: 'Budget Versus Actual', area: 'Finance Leadership', summary: 'Variances against budget are worked out, labelled and explained the right way.',
    checks: ['Variance is actual minus budget; the percentage is the variance divided by budget.', 'Income above budget is favourable; costs above budget are unfavourable.', 'A revenue variance splits into volume, price and mix effects that add up to the total.', 'Variances above a set threshold (an amount or a share of budget) carry an explanation.'],
    tasks: [], rules: [] },
  // ----- tax -----
  { id: 'zatca-qr', name: 'ZATCA QR Code', area: 'Tax', summary: 'Reads the invoice QR code tag by tag and checks that it matches the invoice.',
    checks: ['Tags 1 to 5 hold the seller name, seller VAT number, time stamp, total with VAT and VAT total, each equal to what the invoice shows.', 'Phase 2 adds the invoice hash, the signature and the public key (tags 6 to 9).', 'The QR code can be scanned on screen and on the printed invoice.'],
    tasks: ['simplified-qr'], rules: ['acct-zatca'] },
  { id: 'credit-debit-notes', name: 'Credit And Debit Notes', area: 'Tax', summary: 'Issued invoices are corrected only by notes that refer to the original and reverse VAT correctly.',
    checks: ['A credit note refers to the original invoice number, states a reason and shows its own VAT.', 'The credit note uses the same VAT rate as the original line.', 'The original invoice balance due goes down by the credit note total.'],
    tasks: ['credit-note'], rules: ['acct-*'] },
  { id: 'vat-return', name: 'VAT Return', area: 'Tax', summary: 'The VAT return agrees with the books for the same period.',
    checks: ['Output VAT in the VAT return equals the VAT payable (output VAT) account.', 'Standard-rated, zero-rated and exempt sales are reported separately.', 'Credit notes lower output VAT in the period they are issued.'],
    tasks: ['vat-ties'], rules: ['acct-*'] },
  // ----- management -----
  { id: 'management-reporting', name: 'Management Reporting', area: 'Management', summary: 'The executive dashboard tells the same story as the accounting reports.',
    checks: ['Dashboard revenue, profit, cash and receivables equal the reports they come from.', 'Each dashboard figure states its period.', 'A figure opens the transactions behind it.'],
    tasks: ['dashboard-ties', 'drill-down'], rules: ['acct-wrong'] },
  { id: 'business-health', name: 'Business Health', area: 'Management', summary: 'Reads the health of the business from the numbers: margin, cash, collection, concentration and cost growth.',
    checks: ['Net margin is net profit divided by revenue.', 'Current ratio is current assets divided by current liabilities.', 'Days to collect is receivables divided by revenue, times the days in the period.', 'Customer concentration is the largest customer revenue divided by total revenue.', 'Costs growing faster than revenue is a warning sign.', 'Quick ratio is current assets minus inventory, divided by current liabilities.', 'Debt to equity, and interest cover (operating profit divided by interest), show how much the business leans on debt.'],
    tasks: ['business-health'], rules: ['biz-risk'] },
  { id: 'growth-math', name: 'Growth Calculations', area: 'Management', summary: 'Growth percentages are worked out the right way round.',
    checks: ['Growth is (this period minus the previous period) divided by the previous period.', 'A fall is negative growth; growth from zero cannot be shown as a percentage.', 'Both periods have the same length and are labelled.'],
    tasks: ['growth'], rules: [] },
  { id: 'executive-credibility', name: 'Executive Credibility', area: 'Management', summary: 'Would a minister or an investor trust this page within ten seconds?',
    checks: ['The purpose of the page and the next step are clear within ten seconds.', 'The main message is specific and backed by figures.', 'Nothing looks unfinished, out of date or embarrassing.'],
    tasks: [], rules: ['claim-*', 'offensive-word', 'name-inconsistent'] },
  // ----- technology -----
  { id: 'web-performance', name: 'Web Performance', area: 'Technology', summary: 'Pages load fast on phones and desktops and stay still while loading.',
    checks: ['Core Web Vitals: largest content shown within 2.5 s, response to a tap within 200 ms, layout shift up to 0.1.', 'Images are sized and compressed; text files are compressed and cached.', 'No heavy script holds back the first view.'],
    tasks: [], rules: ['perf-*', 'cwv-*', 'tech-*'] },
  { id: 'reliability', name: 'Production Reliability', area: 'Technology', summary: 'No errors, timeouts or failed requests that point to a fragile build.',
    checks: ['No server errors, timeouts or pages that answer differently on reload.', 'No script errors in the browser console.', 'Every request a page makes succeeds, fonts and images included.'],
    tasks: [], rules: ['page-error', 'console-*', 'failed-request*', 'server-unstable', 'down-*', 'soft-404'] },
  // ----- data -----
  { id: 'data-accuracy', name: 'Data Accuracy', area: 'Data', summary: 'Every figure is sourced, dated and the same wherever it appears.',
    checks: ['Each statistic names its source and its date.', 'The same figure has the same value, unit and definition on every page.', 'Official figures match the official source, such as GASTAT.', 'A figure older than the latest official release is out of date.'],
    tasks: [], rules: ['claim-*', 'ai-claim*', 'name-inconsistent', 'data-*'] },
  { id: 'data-governance', name: 'Data Governance (NDMO)', area: 'Data', summary: 'Definitions, units and owners of data are consistent, following the national data management standards.',
    checks: ['Each measure has one definition and one unit everywhere.', 'Downloads and open data state their owner, date and licence.', 'Personal or classified data is never published by mistake.'],
    tasks: [], rules: ['data-*', 'privacy-*'] },
  { id: 'pdpl-privacy', name: 'Personal Data Protection (PDPL)', area: 'Data', summary: 'Personal data is collected only for a clear purpose, with a privacy notice and consent where needed.',
    checks: ['A privacy notice is available wherever personal data is collected.', 'Forms ask only for the data the purpose needs.', 'Tracking that is not essential waits for consent.', 'Personal data never travels over an unencrypted connection.'],
    tasks: [], rules: ['privacy-*', 'consent-*'] },
  // ----- security -----
  { id: 'secure-configuration', name: 'Secure Headers And Encryption', area: 'Security', summary: 'The site enforces HTTPS and sends the security headers browsers rely on.',
    checks: ['HTTPS everywhere with a valid certificate; plain HTTP redirects to HTTPS; Strict-Transport-Security is set.', 'Content-Security-Policy, X-Content-Type-Options, protection against framing and a Referrer-Policy are present.', 'Session cookies are Secure, HttpOnly and SameSite.'],
    tasks: [], rules: ['sec-*', 'mixed-content', 'https-redirect'] },
  { id: 'exposure', name: 'Information Exposure', area: 'Security', summary: 'Nothing an attacker could use is left in public view.',
    checks: ['No backup files, configuration files, source maps or admin pages open to the public.', 'Error pages and headers do not reveal server versions or stack traces.', 'Directory listings are off.'],
    tasks: [], rules: ['sec-*'] },
  { id: 'nca-ecc', name: 'NCA Essential Cybersecurity Controls', area: 'Security', summary: 'Ties what is found to the national baseline controls for Saudi organisations.',
    checks: ['Each security finding is tied to its ECC area, such as web application security, cryptography, or identity and access management.', 'Only passive checks are run; active testing needs written authorization.'],
    tasks: [], rules: ['sec-*'] },
  // ----- design -----
  { id: 'visual-hierarchy', name: 'Visual Hierarchy And Consistency', area: 'Design', summary: 'One clear message and action per page, with consistent spacing, type and components.',
    checks: ['One main heading and one obvious main action per page.', 'The same component looks and behaves the same everywhere.', 'Spacing and alignment follow one grid.'],
    tasks: [], rules: ['design-*', 'heading-hierarchy', 'line-*', 'sticky-tall', 'ai-visual', 'image-*'] },
  { id: 'wcag', name: 'Accessibility (WCAG 2.2 AA)', area: 'Design', summary: 'Everyone can use the site, including with a keyboard or a screen reader.',
    checks: ['Text contrast is at least 4.5 to 1 (3 to 1 for large text and controls).', 'Every image has a text alternative and every field a label.', 'Everything works with the keyboard, with a visible focus.', 'Touch targets are at least 24 by 24 CSS pixels.'],
    tasks: [], rules: ['axe-*', 'small-text', 'tap-target'] },
  { id: 'arabic-rtl', name: 'Arabic And Right-To-Left', area: 'Design', summary: 'Arabic pages are mirrored and read naturally.',
    checks: ['The page is set to Arabic and right to left; layout, menus and arrows are mirrored.', 'Numbers, codes and English words keep their left-to-right order inside Arabic text.', 'Arabic text is never letter-spaced and lines have enough height.', 'Arabic and English pages carry the same content.'],
    tasks: [], rules: ['rtl-*', 'screen-parity'] },
  { id: 'responsive', name: 'Responsive Layout', area: 'Design', summary: 'Every page reads well from a phone to a large screen.',
    checks: ['No sideways scrolling at 320 CSS pixels wide.', 'Text and images never overlap or get cut off.', 'Tables and long content stay readable on a phone.'],
    tasks: [], rules: ['overlap*', 'overflow*', 'clip*'] },
  // ----- engineering -----
  { id: 'defect-reproduction', name: 'Defect Reproduction', area: 'Engineering', summary: 'Turns every problem into exact steps a developer can repeat.',
    checks: ['Each problem states the page, the screen size, the language and the steps.', 'Console errors and failed requests are captured with their address and status.', 'The expected and the actual result are both written down.'],
    tasks: [], rules: ['*'] },
  { id: 'html-http', name: 'HTML And HTTP Hygiene', area: 'Engineering', summary: 'Clean markup and correct server answers.',
    checks: ['Every link works, or redirects once; no broken links or pages that say not found with a success code.', 'Each page has one title, one main heading and a description.', 'Correct status codes and one canonical address per page.'],
    tasks: [], rules: ['broken-*', 'soft-404', 'seo-*', 'heading-hierarchy'] },
];

// Which skills each built-in role has.
const ROLE_SKILLS = {
  accountant: ['double-entry', 'vat-ksa', 'zatca-einvoice', 'receivables', 'reconciliation', 'document-control'],
  cfo: ['financial-statements', 'accruals-revenue', 'variance-analysis', 'segregation-of-duties', 'period-close', 'audit-trail', 'controls-testing', 'investor-figures'],
  auditor: ['controls-testing', 'audit-trail', 'segregation-of-duties', 'period-close', 'journal-anomalies', 'reconciliation'],
  tax: ['vat-ksa', 'zatca-einvoice', 'zatca-qr', 'credit-debit-notes', 'vat-return'],
  ceo: ['management-reporting', 'business-health', 'growth-math', 'variance-analysis', 'segregation-of-duties', 'executive-credibility'],
  cto: ['web-performance', 'reliability', 'secure-configuration'],
  cdo: ['data-accuracy', 'data-governance', 'pdpl-privacy'],
  security: ['secure-configuration', 'exposure', 'pdpl-privacy', 'nca-ecc'],
  designer: ['visual-hierarchy', 'wcag', 'arabic-rtl', 'responsive'],
  developer: ['defect-reproduction', 'html-http', 'reliability', 'wcag'],
};

const byId = id => SKILLS.find(s => s.id === id) || null;
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

// Where a skill is used. Built-in skills go to page reviews and to the tasks they name; your own skills say where they go.
const USES = ['reviews', 'tasks', 'books'];
const txt = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) : '';
// One skill of your own for the skills library: name, area, summary, what an expert checks, where it is used, and where it came from.
function cleanOwn(x) {
  if (!x || typeof x !== 'object') return { error: 'The skill is empty.' };
  const name = txt(x.name, 60); if (!name) return { error: 'Give the skill a name.' };
  const checks = (Array.isArray(x.checks) ? x.checks : typeof x.checks === 'string' ? x.checks.split('\n') : []).map(c => txt(String(c), 300)).filter(Boolean).slice(0, 10);
  if (!checks.length) return { error: 'Write at least one thing an expert checks.' };
  const use = (Array.isArray(x.use) ? x.use : USES).filter(u => USES.includes(u));
  let src = null; if (x.source && typeof x.source === 'object') { const u = txt(x.source.url, 300); src = { url: /^https:\/\//.test(u) ? u : '', note: txt(x.source.note, 200) }; if (!src.url && !src.note) src = null; }
  return { skill: { id: 'own-' + (slug(String(x.id || '').replace(/^own-/, '')) || slug(name) || 'skill'), name, area: txt(x.area, 40) || 'Own Skills', summary: txt(x.summary, 240), checks, use: use.length ? use : ['reviews'], source: src || undefined, own: true } };
}
// A role's skill list with the library's own skills filled in: built-in ids stay ids, "own-..." ids become the skill itself.
function resolve(list, lib) {
  const own = new Map((lib || []).map(k => [k.id, k])), out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    if (typeof x === 'string') { if (seen.has(x)) continue; if (byId(x)) { seen.add(x); out.push(x); } else if (own.has(x)) { seen.add(x); out.push(Object.assign({}, own.get(x))); } continue; }
    if (x && x.name && !seen.has(x.id)) { seen.add(x.id); out.push(x); }
  }
  return out;
}

// Check and clean a role's skills: ids of the skills above or of the library's own skills ("own-..."), or the role's own skills { name, summary, checks }.
function clean(list) {
  const s = txt;
  const out = [], seen = new Set();
  for (const x of (Array.isArray(list) ? list : []).slice(0, 24)) {
    if (typeof x === 'string') { const id = x.trim(), k = byId(id); if (k && !seen.has(k.id)) { seen.add(k.id); out.push(k.id); } else if (!k && /^own-[a-z0-9-]{1,44}$/.test(id) && !seen.has(id)) { seen.add(id); out.push(id); } continue; }
    if (!x || typeof x !== 'object') continue;
    const name = s(x.name, 60); if (!name) continue;
    const checks = (Array.isArray(x.checks) ? x.checks : typeof x.checks === 'string' ? x.checks.split(/\n|;\s+/) : []).map(c => s(String(c), 220)).filter(Boolean).slice(0, 6);
    const id = 'own-' + (slug(x.id && String(x.id).replace(/^own-/, '')) || slug(name) || 'skill');
    if (seen.has(id)) continue; seen.add(id);
    const use = Array.isArray(x.use) ? x.use.filter(u => USES.includes(u)) : undefined;
    out.push({ id, name, area: s(x.area, 40) || 'Own Skills', summary: s(x.summary, 240), checks, tasks: (Array.isArray(x.tasks) ? x.tasks : []).map(t => s(String(t), 40)).filter(Boolean).slice(0, 25), use: use && use.length ? use : undefined, source: x.source && x.source.url ? { url: s(x.source.url, 300) } : undefined, own: true });
  }
  return out;
}

// A role's skills as full objects (its own list, or the built-in list for its id).
function forRole(p) {
  if (!p) return [];
  const list = Array.isArray(p.skills) ? p.skills : (ROLE_SKILLS[p.id] || []);
  return list.map(x => typeof x === 'string' ? byId(x) : x && x.name ? x : null).filter(Boolean);
}
// The skills a task uses: those that name the task, and your own skills that are used in every task.
function forTask(p, t) { return forRole(p).filter(k => (k.tasks || []).includes(t && t.id) || (k.own && (k.use || []).includes('tasks'))); }
// The skills for page reviews (your own skills can leave reviews out), and your own skills used while preparing the books.
const forReview = p => forRole(p).filter(k => !k.use || k.use.includes('reviews'));
const forBooks = p => forRole(p).filter(k => k.own && (k.use || []).includes('books'));
// Short text for AI instructions.
function brief(list, max) {
  const lines = (list || []).map(k => '- ' + k.name + ': ' + (k.summary || '') + ((k.checks || []).length ? ' Checks: ' + k.checks.join(' ') : ''));
  let txt = lines.join('\n'); if (max && txt.length > max) txt = txt.slice(0, max - 1) + '…'; return txt;
}
// What the screens show: name, area and summary (no instructions).
const card = list => (list || []).map(k => ({ id: k.id, name: k.name, area: k.area, summary: k.summary, own: !!k.own }));

// A SKILL.md (an Anthropic-style skill: a name and description up top, then sections in Markdown) as a draft skill for the
// library. The person reviews the draft before saving it. What an expert checks comes from the bullet points, preferring
// sections about checks, rules and controls.
function fromSkillMd(text, url) {
  const t = String(text || '').replace(/\r/g, '').slice(0, 300000), fm = {}, m = /^---\n([\s\S]*?)\n---\n?/.exec(t);
  if (m) for (const line of m[1].split('\n')) { const k = /^([A-Za-z_-]+):\s*(.*)$/.exec(line); if (k) fm[k[1].toLowerCase()] = k[2].replace(/^["']|["']$/g, '').trim(); }
  const body = m ? t.slice(m[0].length) : t;
  const plain = s => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`>#]+/g, '').replace(/\s+/g, ' ').trim();
  const title = plain((/^#\s+(.+)$/m.exec(body) || [])[1] || '');
  const nice = s => s.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const name = (fm.name ? nice(fm.name) : title || 'Imported Skill').slice(0, 60);
  const firstPara = plain((body.replace(/^#.*$/gm, '').split(/\n\s*\n/).find(p => p.trim() && !/^\s*[-*\d|]/.test(p)) || ''));
  // The summary: whole sentences up to 240 characters, or the first 240 cut at a word.
  const full = plain(fm.description || firstPara).replace(/^(use (this|when)[^.]*\.\s*)/i, '');
  let summary = ''; for (const sen of full.match(/[^.!?]+[.!?]+/g) || [full]) { if ((summary + sen).length > 240) break; summary += sen; }
  summary = summary.trim() || (full.length > 240 ? full.slice(0, full.lastIndexOf(' ', 238)) + '…' : full);
  // Bullets by section; sections about checks, rules and controls first.
  const sections = []; let cur = { head: '', items: [] }; sections.push(cur);
  for (const line of body.split('\n')) {
    const h = /^#{1,6}\s+(.+)$/.exec(line); if (h) { cur = { head: plain(h[1]), items: [] }; sections.push(cur); continue; }
    const b = /^\s{0,3}(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line); if (b) cur.items.push(plain(b[1]));
  }
  // Each bullet is scored: a rule-like sentence in a section about checks scores highest; "when to use" lines, steps to run a
  // tool and template placeholders are left out.
  const good = /check|verif|rule|control|test|review|must|always|never|principle|standard|red flag|validat|reconcil|audit|guardrail|pitfall/i;
  const normative = /\b(must|should|never|always|ensure|verify|check|confirm|reconcile|agree|match|balance|equal|tie|investigate|flag|document|approve|support|test|review|compare|validate)\b/i;
  const usage = /^(when|use|for|preparing|running|calculating|building|organizing|organising|planning|creating|generating|current)\b/i;
  const cand = [], seen = new Set(); let i = 0;
  for (const sct of sections) for (const it of sct.items) {
    const c = it.replace(/:$/, ''), k = c.toLowerCase(); i++;
    if (c.length < 25 || c.length > 300 || seen.has(k) || /\[[^\]]*\]|\{[^}]*\}|\$\[/.test(c) || /^(see|read|run|install|cd|npm|pip|python|look for)\b/i.test(c) || /\b[\w-]+\.(csv|py|md|json|xlsx|txt|sh|js|ipynb)\b|[\w-]+\/(\s|\.|$)/i.test(c)) continue;
    seen.add(k); cand.push({ c: /[.!?]$/.test(c) ? c : c + '.', score: (good.test(sct.head) ? 2 : 0) + (normative.test(c) ? 3 : 0) - (usage.test(c) ? 4 : 0), i });
  }
  const checks = cand.filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 10).map(x => x.c);
  if (checks.length < 3) for (const x of cand) { if (checks.length >= 10) break; if (!checks.includes(x.c) && x.score > -4) checks.push(x.c); }
  const words = (name + ' ' + summary + ' ' + checks.join(' ')).toLowerCase(), hits = re => (words.match(re) || []).length;
  const scores = { Tax: hits(/\bvat\b|zatca|\btax(es)? (invoice|return)/g), Accounting: hits(/ledger|journal|reconcil|financial statement|balance sheet|close|audit|revenue|debit|credit/g), Security: hits(/secur|privacy|encrypt|vulnerab/g), Design: hits(/design|accessib|layout|wcag/g) };
  const top = Object.entries(scores).sort((a, b) => b[1] - a[1])[0], area = top[1] ? top[0] : 'Own Skills';
  return { name, area, summary, checks, use: USES.slice(), source: url ? { url: String(url).slice(0, 300) } : undefined };
}

module.exports = { SKILLS, ROLE_SKILLS, USES, byId, clean, cleanOwn, resolve, forRole, forTask, forReview, forBooks, brief, card, fromSkillMd };
