# Spotfix Agents Worker

Autonomous website testing for Spotfix. The worker asks Spotfix for the next sweep, opens the website in a real
Chromium browser at four screen sizes (desktop, laptop, tablet, phone) and in each language (English and Arabic),
runs the checks, and sends back findings with highlighted screenshots.

## Agents (checks)

| Agent | What it checks |
|---|---|
| Visual and responsive | Elements covered by others (also while scrolling, for sticky bars), header and sub-menu overlap, bars that do not line up, stray lines past a floating header, text and items cut off, page wider than the screen, large empty areas, broken images, oversized cookie banners |
| Arabic, RTL and content | English left on Arabic pages, Arabic on English pages, `lang` and `dir="rtl"`, missing language counterpart pages, placeholder and test text, space before punctuation, repeated words |
| Links and errors | Pages that do not open, broken internal and external links, links that go nowhere, redirect chains, JavaScript errors, files that fail to load |
| Search and AI discoverability | robots.txt (all crawlers and AI crawlers), sitemap and a sample of its addresses, llms.txt, titles, descriptions, H1, canonical, hreflang, JSON-LD schema in the raw HTML, content that needs JavaScript, noindex |
| Accessibility | axe-core with WCAG 2.2 AA rules, text under 12 px on phones |
| Speed | Largest Contentful Paint, layout shift, HTML size, page weight, large images, server response time (measured without throttling) |
| Vision and language (optional) | When an AI service is set up in Spotfix Settings: a vision review of screenshots and a bilingual editor review of the page text |

Cookie banners are always declined (never accepted). The same problem on many pages and screens is reported once,
with the list of pages, screens and languages.

## Run

    AGENT_TOKEN=... SPOTFIX_URL=https://spot-fix.com node worker.js

One-off audit without Spotfix (writes `report.html`):

    node cli.js https://example.com/en 10 out desktop,mobile

On Railway the worker is its own service built from this folder's Dockerfile, with `AGENT_TOKEN` and `SPOTFIX_URL` set.
