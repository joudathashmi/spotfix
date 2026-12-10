// Catalog of checks. Each finding the agents report carries the lens, a default severity, why it matters and how to fix it.
// Lenses: visual (layout and responsive), content (text, Arabic and RTL), links, seo (search and AI discoverability),
// a11y (accessibility), perf (speed). Severity: critical, high, medium, low.
const R = (lens, severity, why, fix, ref) => ({ lens, severity, why, fix, ref: ref || '' });
const RULES = {
  // ----- visual -----
  'covered': R('visual', 'high', 'Visitors cannot read or press something that another element is drawn on top of.', 'Fix the stacking order (z-index) or the spacing so nothing sits on top of the covered text or control. Check again while scrolling.'),
  'covered-scroll': R('visual', 'medium', 'Content layers overlap while the page scrolls, so text is partly hidden at some scroll positions.', 'Check the sticky and pinned sections at this scroll position; give the next section a solid background or adjust the pin end point.'),
  'overlay-covers': R('visual', 'low', 'A banner or pop-up covers page content when the page first opens.', 'Make the banner smaller or place it so it does not hide the main content and controls.'),
  'overlay-large': R('visual', 'medium', 'A large banner on first visit hides a big part of the screen before the visitor sees any content.', 'Reduce the banner height, for example a single row with the choices, and keep it under about 25% of the screen.'),
  'stacked-overlap': R('visual', 'high', 'Two fixed or sticky bars overlap, so the lower bar is cut off under the upper one.', 'Set the lower bar\'s sticky offset (top) to the height of the bar above it, and recheck at every screen size.'),
  'bars-misaligned': R('visual', 'low', 'Bars stacked on top of each other start and end at different points, which looks unfinished.', 'Use the same container width and side padding for both bars.'),
  'stray-line': R('visual', 'high', 'A line or border runs past the edges of the floating header and cuts across the page.', 'Remove the border from the full-width wrapper, or limit it to the header\'s own width.'),
  'text-clipped': R('visual', 'medium', 'Text is cut off inside its box, so part of the label or sentence cannot be read.', 'Let the box grow with its content, allow wrapping, or use an ellipsis with the full text available on hover.'),
  'items-cut-off': R('visual', 'medium', 'Items are cut off at the edge of their container and cannot be scrolled into view.', 'Make the container scrollable, add working scroll arrows, or let the items wrap.'),
  'horizontal-scroll': R('visual', 'high', 'The page is wider than the screen, so visitors can scroll sideways and the layout shifts.', 'Find the element that is wider than the screen (listed in the evidence) and limit its width, usually with max-width: 100%.'),
  'empty-area': R('visual', 'medium', 'A large blank area appears where content is expected; often a section or image that did not load.', 'Check that the section\'s content and images load, and reduce oversized spacing.'),
  'broken-image': R('visual', 'high', 'An image failed to load and shows as empty or as a broken icon.', 'Fix the image address or upload the missing file.'),
  'ai-visual': R('visual', 'medium', 'The vision agent spotted a visual defect a person would notice on this screen.', 'Review the highlighted area and correct the layout or styling.'),
  // ----- content -----
  'content-placeholder': R('content', 'high', 'Test, placeholder or programming text is visible to visitors.', 'Replace it with the final content, or remove the element.'),
  'punctuation-spacing': R('content', 'low', 'A space before a punctuation mark looks like a typing mistake.', 'Remove the space before the punctuation mark.'),
  'repeated-word': R('content', 'low', 'The same word appears twice in a row.', 'Remove the repeated word.'),
  'untranslated': R('content', 'high', 'English text appears on the Arabic page, so Arabic visitors see a mixed-language page.', 'Translate the listed text in the content system, or fix the component that falls back to English.'),
  'wrong-script': R('content', 'medium', 'Arabic text appears on the English page.', 'Provide the English version of the listed text.'),
  'lang-attr': R('content', 'medium', 'The page language is missing or wrong, which affects screen readers, search engines and translation tools.', 'Set <html lang="ar"> on Arabic pages and <html lang="en"> on English pages.'),
  'rtl-dir': R('content', 'high', 'The Arabic page is not set to right-to-left, so the layout and text order may be wrong.', 'Set dir="rtl" on the <html> element of Arabic pages.'),
  'missing-translation': R('content', 'high', 'The page exists in one language but its counterpart in the other language does not open.', 'Publish the counterpart page or point the language switch to an existing page.'),
  'ai-content': R('content', 'medium', 'The language agent found a spelling, grammar or wording problem.', 'Correct the text as suggested.'),
  // ----- links -----
  'page-error': R('links', 'critical', 'This page does not open (error page), so visitors and search engines hit a dead end.', 'Fix the page, or redirect its address to the right page.'),
  'broken-link': R('links', 'high', 'A link on the site leads to a page that does not exist or does not open.', 'Point the link to the correct address, or remove it.'),
  'broken-link-external': R('links', 'medium', 'A link to another website does not open.', 'Update or remove the link.'),
  'dead-link': R('links', 'medium', 'A visible link goes nowhere (empty or # address), so clicking it does nothing.', 'Give the link a real destination, or make it a button that does something.'),
  'redirect-chain': R('links', 'low', 'This address redirects more than once before reaching the page, which is slower and weakens search ranking.', 'Redirect straight to the final address in one step.'),
  'console-error': R('links', 'medium', 'The page shows a JavaScript error, which often means a feature on it does not work.', 'Share the error with the developers; the message is in the evidence.'),
  'failed-request': R('links', 'medium', 'A file the page needs (script, style, image, font or data) failed to load.', 'Fix the address of the listed file or restore the file.'),
  // ----- seo -----
  'title-missing': R('seo', 'high', 'The page has no title, which search engines show as the headline in results.', 'Add a unique, descriptive title.'),
  'title-length': R('seo', 'low', 'The page title is too short or too long for search results.', 'Keep titles between about 15 and 65 characters.'),
  'title-duplicate': R('seo', 'medium', 'Several pages share the same title, so search engines cannot tell them apart.', 'Give each page its own title.'),
  'description-missing': R('seo', 'medium', 'The page has no meta description, the text search engines and AI tools use to summarise it.', 'Add a meta description of about 120 to 160 characters.'),
  'h1-missing': R('seo', 'medium', 'The page has no main heading (H1).', 'Add one H1 that says what the page is about.'),
  'h1-multiple': R('seo', 'low', 'The page has more than one main heading (H1).', 'Keep one H1 and use H2 for the other headings.'),
  'canonical-missing': R('seo', 'low', 'The page does not state its preferred address (canonical), which can split search ranking between copies.', 'Add <link rel="canonical"> with the page\'s own address.'),
  'hreflang-missing': R('seo', 'medium', 'The page does not link its other-language version (hreflang), so search engines may show the wrong language.', 'Add <link rel="alternate" hreflang> for English, Arabic and x-default.'),
  'schema-missing': R('seo', 'low', 'No structured data (JSON-LD schema) is in the page\'s HTML, so search engines and AI tools get less context.', 'Add JSON-LD schema that fits the page (Organization, WebPage, FAQPage, BreadcrumbList).'),
  'csr-only': R('seo', 'high', 'Most of the page\'s text appears only after JavaScript runs, so search engines and AI crawlers may see an almost empty page.', 'Render the content on the server so it is in the first HTML response.'),
  'noindex': R('seo', 'high', 'The page tells search engines not to index it.', 'Remove the noindex tag before go-live, unless the page should stay hidden.'),
  'robots-blocks-all': R('seo', 'critical', 'robots.txt blocks all crawlers from the whole site.', 'Allow crawling on the live site. Blocking is normal on a development site but must change at go-live.'),
  'robots-blocks-ai': R('seo', 'high', 'robots.txt blocks AI crawlers, so AI assistants cannot learn from the site.', 'Allow GPTBot, ClaudeBot, PerplexityBot and Google-Extended unless blocking them is a deliberate decision.'),
  'sitemap-missing': R('seo', 'medium', 'No XML sitemap was found, so search engines may miss pages.', 'Publish /sitemap.xml and list it in robots.txt.'),
  'sitemap-broken': R('seo', 'medium', 'The sitemap lists addresses that do not open.', 'Remove or fix the listed addresses in the sitemap.'),
  'llms-missing': R('seo', 'low', 'No llms.txt file was found to guide AI assistants.', 'Publish /llms.txt with the key pages.'),
  'llms-test-content': R('seo', 'medium', 'The llms.txt file lists test pages, which AI assistants may learn from.', 'Remove test pages from llms.txt and from the content system.'),
  // ----- accessibility -----
  'tap-target': R('a11y', 'medium', 'Buttons and links are too small to tap reliably on a phone (under 24 by 24 pixels).', 'Make each tap area at least 24 by 24 pixels, ideally 44 by 44.', 'WCAG 2.2 SC 2.5.8'),
  'small-text': R('a11y', 'low', 'Text is smaller than 12 pixels on a phone and hard to read.', 'Use at least 12 pixels, ideally 14 or more, for body text on phones.'),
  'axe': R('a11y', 'medium', 'The page fails an accessibility rule, which makes it hard or impossible to use for some visitors.', 'Follow the fix in the evidence for each listed element.'),
  // ----- speed -----
  'lcp': R('perf', 'medium', 'The main content takes too long to appear (Largest Contentful Paint).', 'Compress and resize the hero image, preload it, and reduce scripts that run before it.', 'Core Web Vitals: good under 2.5 s'),
  'cls': R('perf', 'medium', 'The layout jumps while loading (Cumulative Layout Shift), which causes misclicks.', 'Reserve space for images, banners and fonts before they load.', 'Core Web Vitals: good under 0.1'),
  'html-size': R('perf', 'medium', 'The page\'s HTML is very large, which slows the first view, especially on phones.', 'Avoid embedding large data in the page HTML; load it when needed.'),
  'page-weight': R('perf', 'medium', 'The page downloads a lot of data in total.', 'Compress images (WebP or AVIF), remove unused scripts, and load below-the-fold content later.'),
  'big-image': R('perf', 'low', 'Images are much larger in file size than needed.', 'Resize to the displayed size and compress (WebP or AVIF).'),
  'slow-response': R('perf', 'medium', 'The server takes long to send the first byte of the page.', 'Check server caching and the CDN for this page.'),
};
const LENSES = { visual: 'Visual and responsive', content: 'Arabic, RTL and content', links: 'Links and errors', seo: 'Search and AI discoverability', a11y: 'Accessibility', perf: 'Speed' };
const SEV = ['critical', 'high', 'medium', 'low'];
const rule = id => RULES[id] || (id.startsWith('axe-') ? RULES.axe : { lens: 'visual', severity: 'medium', why: '', fix: '' });
module.exports = { RULES, LENSES, SEV, rule };
