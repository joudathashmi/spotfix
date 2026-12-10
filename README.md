# Spotfix

Spotfix is a web tool for testing, feedback and data collection. People open any website through Spotfix, click an element, and log an issue with a screenshot. Administrators review, assign, track and export. Nothing is installed on the website under test or on the tester's device.

## What It Does

- **Test any website:** add a website by address and name; the testing toolbar is added on the fly.
- **Issue workflow:** statuses, owners, priority, due dates by severity, comments, retest, board and dashboard.
- **Assignments:** test tasks and data collection forms sent to people, groups or whole departments, with reminders.
- **Automation rules:** route, assign, prioritise and escalate issues automatically.
- **Alerts:** in-app bell, email, and optional WhatsApp.
- **Separate organizations:** each organization has its own people, websites, data and settings.
- **Exports:** Word and Excel.
- **PDFs and videos:** upload a PDF (up to 40 MB) and comment on any page by dragging a box, or a video (MP4, MOV or WebM, up to 100 MB) and comment on the exact moment, with an optional box on the frame. Each comment keeps a screenshot of the page or frame. Videos stream in parts, so long files seek quickly.
- **Workshop Mode:** run a one-day testing workshop with people seated at tables. Each page goes through the same loop: everyone pins issues on the live page and checks every listed figure (correct, wrong, no source); each table leader builds one response card with a co-designed fix; everyone votes on the other tables' fixes; data owners confirm, correct or park each figure. A room screen shows it live, and the results download as Excel.

## Run It Locally (Demo Mode)

Needs Node.js 20 or later. No Docker and no database install.

    npm install
    npm run demo

Open `http://localhost:3000/__review/login`. Sign in as `admin` with the password written to `demo-admin-password.txt`.

## Run It For A Team

Needs Node.js 20+ and PostgreSQL 14+ (or Docker with Compose).

1. Copy `.env.example` to `.env` and set `DATABASE_URL` (or `DB_PASSWORD` for Compose) and `TARGET_URL` (the first website).
2. Start with `docker compose up -d --build`, or `npm install --omit=optional && node server.js`.
3. Open `/__review/setup` to create the first administrator.

Tables are created and upgraded automatically at start-up.

## A Separate Address For Each Tested Website

Recommended for any real use. Point a wildcard domain (`*.example.com`) and the main domain at the service, then set:

    APP_DOMAIN=example.com
    SITE_HOSTS=1

Spotfix then lives on the main address and each tested website is shown on its own address (`s<website>o<organization>.example.com`). A tested page can no longer reach admin screens, people, settings, exports or passwords; it can only do what the testing toolbar does, for that one website.

## Project Layout

| Path | Purpose |
|---|---|
| `server.js` | Gateway, sessions, organizations, API, schema, background jobs |
| `netguard.js` | Checks that website addresses are public |
| `assist.js` | Duplicate detection and optional AI suggestions |
| `channels.js` | Email and WhatsApp sending |
| `report.js` | Word and Excel exports |
| `workshop.js` | Workshop Mode: tables, figures, response cards, votes, room screen and Excel results |
| `public/` | Pages, shared styles and the testing toolbar (`widget.js`) |
| `scripts/demo.js` | Demo mode with an embedded database |
| `tests/` | API and browser (Playwright) test suites and their stand-in servers |
| `docs/` | Low level design document and the script that builds it |

## Tests

Suites run against demo mode on port 3300 with a fresh database each (`tests/fresh.sh`). API suites are plain Node scripts (`api1.js` to `api8.js`); browser suites need Playwright (`ux*.js`). Some suites need the stand-in servers in `tests/` (`demosite.js`, `mailsink.js`, `aimock.js`) and `ALLOW_PRIVATE=1`, which must never be set in production. Paths inside the test scripts assume the layout they were written in and may need adjusting.

## Known Limits

- Without a separate address per website (see below), a proxied website shares Spotfix's web address, so only trusted websites should be added.
- Some websites do not work through a proxy (strict sign-in flows, some single-page apps).
- Organizations are separated by database schema, not by separate databases.
- Email and WhatsApp sending are tested against stand-in servers only.

See `docs/Spotfix-Low-Level-Design.docx` for the full design.

## Workshop Mode

Open **Workshops** from the home page (administrators set them up; everyone else sees the workshops they can join).

1. **Create** a workshop: name, website, pages in order (title and path) and tables with an investor persona each.
2. **List the figures** for each page, one per line: `Label | Value | Source` (pasting from a spreadsheet works).
3. **Seat people**: pick their table and role (participant, leader, data owner). People can also seat themselves from the participant link.
4. **Run it**: set the workshop to Live, choose the page and the phase (Brief, Review And Data, Co-Design, Present And Vote, Sign Off, Results). Phones follow along by themselves.
5. **Room screen** (`/__review/room?w=<id>`): hot spots on the page, data check totals, table progress, live votes, then results by page.
6. **Download the results** as Excel: summary, figures with sign-off, response cards and every issue logged during the workshop.

Issues pinned with the normal toolbar during a live workshop are tagged with the workshop page and the person's table, so the leader sees them grouped by the part of the page they point at. Severity agreed on a published card is carried onto the issues behind it.
