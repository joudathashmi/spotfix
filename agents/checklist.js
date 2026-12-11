// Pre-launch checklist. Each item is marked by what the agents found: Failed (with findings), Passed (checked,
// nothing found), Partly checked (some of it can be automated) or Needs a person (cannot be automated safely).
const C = [
  ['Functionality And Forms', [
    ['All navigation links resolve to the correct destination with no 404s', 'auto', ['page-error', 'broken-link', 'menu-link-broken', 'dead-link', 'menu-dead-item', 'menu-dropdown-broken', 'menu-dead-child'], 'links'],
    ['Forms submit successfully and trigger confirmation messages', 'manual', [], null, 'The agents never submit forms, so test data is not created. Test each form by hand.'],
    ['Form validation catches empty fields, invalid emails and special characters', 'partial', ['form-email-type'], 'a11y', 'Email field types are checked; submitting with bad input needs a person.'],
    ['Error states display helpful, not generic, messages', 'manual', [], null],
    ['CTAs link to correct pages or trigger the correct modals', 'partial', ['broken-link', 'dead-link'], 'links', 'Broken and empty links are checked; whether the destination is the right one needs a person.'],
    ['Redirects from old URLs to new URLs return 301, not 302', 'partial', ['redirect-temporary', 'redirect-chain'], 'links', 'Redirects met while crawling are checked; the full old-URL list needs a run against the redirect map.'],
    ['Login, account creation and password reset work end to end', 'manual', [], null, 'The agents do not sign in or create accounts.'],
    ['Third-party integrations (CRM, chat, analytics) receive data', 'partial', ['analytics-missing', 'console-error', 'failed-request'], 'links', 'Analytics tags loading and script errors are checked; data arriving in the CRM needs a person.'],
  ]],
  ['Cross-Browser And Cross-Device', [
    ['Tested on Chrome, Firefox, Safari and Edge on desktop', 'partial', ['covered', 'horizontal-scroll', 'text-clipped', 'stacked-overlap'], 'visual', 'Chrome (also Edge\'s engine) always; Firefox and Safari when selected for the run.'],
    ['Tested on iOS Safari and Android Chrome on real devices', 'partial', [], 'visual', 'Phone sizes are emulated (and Safari\'s engine when selected); real devices still need a person.'],
    ['Layout does not break at 320, 768, 1280 and 1440 px', 'auto', ['horizontal-scroll', 'covered', 'stacked-overlap', 'text-clipped', 'items-cut-off', 'screen-parity', 'empty-area'], 'visual'],
    ['Images, fonts and icons render correctly across browsers', 'auto', ['broken-image', 'image-stretched', 'image-blurry', 'failed-request', 'image-placeholder', 'image-duplicate'], 'visual'],
    ['Videos and embedded media play without errors', 'partial', ['video-broken'], 'visual', 'Videos that fail to load are checked; playing through needs a person.'],
    ['Touch targets are at least 44 x 44 px on phones', 'auto', ['axe-target-size', 'tap-target', 'menu-mobile-small'], 'a11y', 'Checked against the WCAG 2.2 minimum of 24 px; 44 px is the recommended size.'],
  ]],
  ['Performance', [
    ['Lighthouse performance score is 80 or above on phones', 'partial', ['lcp', 'cls', 'page-weight', 'html-size'], 'perf', 'The same measures are taken directly; run PageSpeed Insights for the official score.'],
    ['Core Web Vitals: LCP under 2.5 s, INP under 200 ms, CLS under 0.1', 'partial', ['lcp', 'cls'], 'perf', 'LCP and CLS are measured; INP needs real visitor data.'],
    ['Images are compressed and served as WebP or AVIF', 'auto', ['image-format', 'big-image'], 'perf'],
    ['JavaScript and CSS are minified; non-critical scripts deferred', 'auto', ['unminified'], 'perf'],
    ['Caching headers are configured correctly', 'auto', ['cache-missing'], 'perf'],
    ['CDN is active and serving assets from edge nodes', 'auto', ['cdn-missing', 'compression-missing'], 'perf'],
  ]],
  ['Accessibility', [
    ['Automated scan (axe) returns zero critical violations', 'auto', ['axe-*'], 'a11y'],
    ['All images have descriptive alt text', 'auto', ['axe-image-alt', 'axe-role-img-alt', 'axe-svg-img-alt'], 'a11y'],
    ['Heading hierarchy is logical (one H1, then H2, H3 in order)', 'auto', ['h1-missing', 'h1-multiple', 'axe-heading-order'], 'seo'],
    ['Colour contrast meets WCAG AA', 'auto', ['axe-color-contrast'], 'a11y'],
    ['Keyboard navigation works for all interactive elements', 'auto', ['keyboard-none', 'keyboard-trap', 'axe-scrollable-region-focusable', 'axe-nested-interactive'], 'a11y'],
    ['Focus indicators are visible on all interactive elements', 'auto', ['focus-invisible'], 'a11y'],
    ['Form fields have associated labels', 'auto', ['axe-label', 'axe-select-name'], 'a11y'],
    ['Content works with "reduce motion" turned on', 'auto', ['reduced-motion'], 'a11y'],
  ]],
  ['SEO And Metadata', [
    ['Every page has a unique title of 50 to 60 characters', 'auto', ['title-missing', 'title-length', 'title-duplicate'], 'seo'],
    ['Every page has a unique meta description of 120 to 155 characters', 'auto', ['description-missing', 'description-length', 'description-duplicate'], 'seo'],
    ['H1 is present on every page', 'auto', ['h1-missing'], 'seo'],
    ['Canonical tags are set and point to the correct address', 'auto', ['canonical-missing', 'canonical-mismatch'], 'seo'],
    ['XML sitemap is valid and its addresses open', 'auto', ['sitemap-missing', 'sitemap-broken'], 'seo', 'Submitting it to Google Search Console needs a person.'],
    ['robots.txt does not block important pages or AI crawlers', 'auto', ['robots-blocks-all', 'robots-blocks-ai'], 'seo'],
    ['Staging noindex tags are removed', 'auto', ['noindex'], 'seo'],
    ['Open Graph and Twitter Card tags are set', 'auto', ['social-tags-missing'], 'seo'],
    ['Structured data (schema) is present and valid', 'auto', ['schema-missing', 'schema-invalid'], 'seo'],
    ['Content is in the HTML search engines and AI crawlers receive', 'auto', ['csr-only', 'llms-missing', 'llms-test-content', 'hreflang-missing'], 'seo'],
  ]],
  ['Design And Readability', [
    ['Headings follow a clear visual order (H1 largest, then H2, then H3)', 'auto', ['heading-hierarchy', 'h1-missing', 'h1-multiple'], 'visual'],
    ['Paragraphs are comfortable to read (line length and line spacing)', 'auto', ['line-length', 'line-height', 'small-text'], 'visual'],
    ['Fixed bars do not crowd the phone screen', 'auto', ['sticky-tall', 'overlay-large', 'covered-scroll'], 'visual'],
    ['Visual consistency (fonts, sizes, button styles) matches the design system', 'partial', ['design-fonts', 'design-sizes', 'design-buttons'], 'visual', 'Counted automatically; a designer should review against the design system.'],
  ]],
  ['Security And Basics', [
    ['Every http:// address moves to https://', 'auto', ['https-redirect'], 'links'],
    ['No insecure (http) files on secure pages', 'auto', ['mixed-content'], 'links'],
    ['Unknown addresses show a proper "page not found" (404)', 'auto', ['soft-404'], 'seo'],
    ['In-page links jump to sections that exist', 'auto', ['anchor-missing'], 'links'],
    ['Browser tab icon (favicon) is set', 'auto', ['favicon-missing'], 'seo'],
  ]],
  ['Content And Copy', [
    ['No placeholder or test text anywhere', 'auto', ['content-placeholder', 'llms-test-content', 'image-placeholder'], 'content'],
    ['No offensive or abusive words', 'auto', ['offensive-word'], 'content', 'English and Arabic word lists; the AI review catches subtler cases.'],
    ['Names are spelled the same way on every page', 'partial', ['name-inconsistent'], 'content', 'Region names and repeated proper names are compared across pages; a person should confirm the official spelling.'],
    ['No spelling mistakes', 'partial', ['spelling', 'repeated-word', 'punctuation-spacing', 'ai-content'], 'content', 'English spelling is checked by dictionary; Arabic spelling needs the AI review or a person.'],
    ['Arabic pages are fully translated and right-to-left', 'auto', ['untranslated', 'wrong-script', 'menu-untranslated', 'rtl-dir', 'lang-attr', 'missing-translation', 'lang-parity', 'menu-parity', 'rtl-align', 'ar-broken', 'ar-mixed'], 'content'],
    ['Arabic translation is accurate and reads naturally', 'partial', ['ai-translation', 'ar-punctuation', 'ar-broken', 'ar-mixed'], 'content', 'Joined letters, punctuation and mixed letters are checked always; meaning against the English is checked when the AI review is on. A native reviewer should still read key pages.'],
    ['Official names (regions, entities) are correct and complete', 'partial', ['reference-missing', 'reference-wrong'], 'content', 'The 13 regions are checked; other official names need a list or a person.'],
    ['Legal pages present: privacy policy, terms, cookie notice', 'auto', ['legal-missing'], 'content'],
    ['Copyright year is correct', 'auto', ['copyright-year'], 'content'],
    ['Images are final and licensed (no comps or watermarks)', 'manual', [], null, 'The AI vision review can flag obvious watermarks; licences need a person.'],
    ['Phone numbers, emails and addresses are accurate', 'partial', ['contact-invalid'], 'content', 'Formats are checked and every number and address found is listed for a person to confirm.'],
    ['Social media links open the correct profiles', 'partial', ['social-generic', 'broken-link-external'], 'content', 'Broken and generic links are checked; the right account needs a person.'],
    ['All pages have final approved copy', 'manual', [], null],
  ]],
];
const SEV = ['critical', 'high', 'medium', 'low'];
// Marks every item for one run's findings and the agents it used.
function evaluate(findings, lenses) {
  const open = (findings || []).filter(f => f.state !== 'ignored');
  const match = (rule, pat) => pat.endsWith('*') ? rule.startsWith(pat.slice(0, -1)) : rule === pat;
  return C.map(([cat, items]) => ({ category: cat, items: items.map(([text, how, rules, lens, note]) => {
    const hits = how === 'manual' ? [] : open.filter(f => rules.some(r => match(f.rule, r)));
    const ran = !lens || (lenses || []).includes(lens);
    const worst = hits.length ? SEV.find(s => hits.some(h => h.severity === s)) : null;
    const status = how === 'manual' ? 'Needs a person' : !ran ? 'Not checked' : hits.length ? 'Failed' : how === 'partial' ? 'Partly checked' : 'Passed';
    return { text, status, how, worst, count: hits.length, findings: hits.slice(0, 8).map(h => h.title), note: note || '' };
  }) }));
}
module.exports = { CHECKLIST: C, evaluate };
