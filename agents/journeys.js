'use strict';
// Journey agent: walks realistic visitor paths (this pack: investment-promotion sites) from the home page, one step at a time, by finding the link whose words
// match the step (menus included, even when folded away) and opening it. Each step records what was looked for, the link used, the
// page reached and its status. A step whose link cannot be found is "Requires verification" (the site may name it differently);
// a step whose link leads to an error is a broken journey. The last step must reach a real next action (contact, apply, register).

const JOURNEYS = [
  { id: 'J-A', persona: 'First-time foreign investor', objective: 'Discover Saudi Arabia and reach a next action', steps: [
    ['Why Saudi', 'Why Invest', 'Why Saudi Arabia'], ['Economy', 'Competitiveness', 'National Investment Strategy', 'Vision 2030', 'Investment Climate'], ['Sectors', 'Sector'], ['Opportunities', 'Opportunity'], ['Contact', 'Get in touch', 'Enquire', 'Talk to', 'Register', 'Apply', 'Get started'] ] },
  { id: 'J-B', persona: 'Manufacturing or technology investor', objective: 'Explore a sector down to an opportunity and act', steps: [
    ['Sectors'], ['@sector'], ['Opportunities', 'Opportunity', 'Explore opportunities'], ['@opportunity'], ['Contact', 'Enquire', 'Express interest', 'Apply', 'Register', 'Get in touch'] ] },
  { id: 'J-C', persona: 'Investor exploring opportunities', objective: 'Open an opportunity and reach its contact or application', steps: [
    ['Opportunities', 'Investment Opportunities', 'Opportunity Marketplace', 'Explore the Opportunities'], ['@opportunity'], ['Contact', 'Enquire', 'Express interest', 'Apply', 'Register', 'Request'] ] },
  { id: 'J-D', persona: 'Investor evaluating a region or city', objective: 'Go from regions to a region, its sectors and opportunities', steps: [
    ['Regions', 'Regional', 'Explore the Regions', 'Locations'], ['@region'], ['Sectors', 'Opportunities', 'Opportunity'], ['Contact', 'Get in touch', 'Enquire', 'Register'] ] },
  { id: 'J-E', persona: 'Investor establishing a business', objective: 'Find how to set up, licensing and the next action', steps: [
    ['How to Invest', 'Investor Journey', 'Set up', 'Setup', 'Start a Business', 'Establish'], ['License', 'Licence', 'Licensing', 'Register', 'Requirements'], ['Contact', 'Apply', 'Get started', 'Start', 'Register'] ] },
  { id: 'J-F', persona: 'Existing investor seeking expansion', objective: 'Find how to expand an existing investment', steps: [
    ['Expand', 'Expansion', 'Grow your business', 'Investor Journey'], ['Incentives', 'Services', 'Support'], ['Contact', 'Get in touch', 'Apply', 'Register'] ] },
  { id: 'J-G', persona: 'Investor seeking incentives', objective: 'Find incentives and how to apply', steps: [
    ['Incentives', 'Incentive', 'Programs'], ['Eligib', 'Apply', 'Learn more', 'Details'], ['Contact', 'Apply', 'Register', 'Get in touch'] ] },
  { id: 'J-H', persona: 'Investor bringing an existing project', objective: 'Find "bring your own project" and its intake', steps: [
    ['Bring Your Own', 'Bring your project', 'Submit a project', 'Propose'], ['Apply', 'Submit', 'Register', 'Contact', 'Start'] ] },
];
const SPECIAL = { '@sector': /\/(sector-master|sectors?)\/[^/]+/i, '@opportunity': /\/opportunit(y|ies)\/[^/?#]+/i, '@region': /\/regions?\/[^/]+/i };

async function runJourneys(browserCtx, start, origin, opts) {
  const results = [], page = await browserCtx.newPage();
  try {
    for (const j of JOURNEYS) {
      if (opts && opts.stop && opts.stop()) break;
      const steps = []; let status = 'Completed', at = start;
      const r0 = await page.goto(start, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null);
      if (!r0 || r0.status() >= 400) { results.push({ id: j.id, persona: j.persona, objective: j.objective, status: 'Blocked', steps: [{ want: 'Home page', status: 'Blocked', note: 'The home page did not open.' }] }); continue; }
      await page.waitForTimeout(1500);
      for (let k = 0; k < j.steps.length; k++) {
        const want = j.steps[k], last = k === j.steps.length - 1;
        const link = await page.evaluate(({ want, special, origin, current }) => {
          const norm = s => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
          const links = [...document.querySelectorAll('a[href]')].map(a => ({ a, text: norm(a.innerText || a.textContent || a.getAttribute('aria-label') || a.title), href: a.href })).filter(x => x.href && !/^(mailto|tel|javascript):/i.test(x.href) && x.href.split('#')[0] !== current.split('#')[0]);
          if (special) { const re = new RegExp(special.source, special.flags); const hit = links.find(x => re.test(x.href) && x.href.startsWith(origin)); return hit ? { text: hit.text.slice(0, 80) || hit.href, href: hit.href } : null; }
          for (const w of want) { const lw = w.toLowerCase(); const hit = links.find(x => x.text === lw) || links.find(x => x.text.startsWith(lw)) || links.find(x => x.text.includes(lw) && x.text.length < 60); if (hit) return { text: hit.text.slice(0, 80), href: hit.href, matched: w }; }
          return null;
        }, { want: want.filter(w => !w.startsWith('@')), special: want[0].startsWith('@') ? { source: SPECIAL[want[0]].source, flags: SPECIAL[want[0]].flags } : null, origin, current: page.url() }).catch(() => null);
        const label = want[0].startsWith('@') ? ({ '@sector': 'a sector page', '@opportunity': 'an opportunity page', '@region': 'a region page' })[want[0]] : want.slice(0, 3).join(' / ');
        if (!link) { steps.push({ want: label, status: 'Not found', note: 'No link matching "' + label + '" on ' + page.url() }); status = last ? 'Incomplete: no next action found' : 'Requires verification'; break; }
        if (last && /^(mailto|tel):/i.test(link.href)) { steps.push({ want: label, status: 'Passed', link: link.text, url: link.href }); break; }
        const resp = await page.goto(link.href, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(e => null);
        const code = resp ? resp.status() : 0; await page.waitForTimeout(1200);
        const ok = code > 0 && code < 400;
        steps.push({ want: label, status: ok ? 'Passed' : 'Failed', link: link.text, url: link.href, http: code || 'no answer', from: at });
        at = link.href;
        if (!ok) { status = 'Broken'; break; }
      }
      results.push({ id: j.id, persona: j.persona, objective: j.objective, status, steps });
    }
  } finally { await page.close().catch(() => {}); }
  // This journey pack is for investment-promotion sites. On a site where none of its starting links exist, it does not apply.
  if (results.length && results.every(r => r.steps.length === 1 && r.steps[0].status === 'Not found')) return [];
  return results;
}

module.exports = { runJourneys, JOURNEYS };
