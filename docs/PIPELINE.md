# The role pipeline

Every night a scraper reads employers' own job sites and six job boards, keeps the strategy,
transformation and analysis roles in Poland, checks that known roles are still
open, and saves it all to a database. A page ranks the roles.

```
GitHub Actions, 01:17 UTC        Vercel                        Morning head-hunt
bin/pipeline.mjs scrape   --->   Postgres   <--->   api/*  <---  reads the shortlist,
  src/platforms, src/scrape                           |          posts scores back
                                              public/index.html
```

| Where | What |
|---|---|
| `src/boards.js` | The employers, and which are read nightly (`core`) or one night in four (`wide`) |
| `src/jobboards.js` | The job boards that list many employers, and matching a role found in two places |
| `src/scoring/eligibility.js` | Who a posting will accept: people already in Poland only, work permit, relocation |
| `src/platforms/readers.js` | One reader per job-board platform |
| `src/platforms/posting.js` | Is one posting still open, and what does it say |
| `src/http.js` | Polite requests: spacing per platform, retries, a named reason for each failure |
| `src/filters.js` | Which titles and places are kept |
| `src/scrape.js` | The nightly run. `decideState` holds the open/closed rule |
| `src/scoring/` | The automatic estimate, role types and resume keywords |
| `src/view.js` | Ranking and grouping, shared by the page, the CLI and the head-hunt |
| `src/schema.sql`, `src/store.js` | The database |

## Open, closed or unconfirmed

- **Open**: on the employer's board on the last read, or its platform says the posting is live. Shown with the date.
- **Closed**: the platform or the page says so, the link is gone, or two complete reads of the board did not have it.
- **Unconfirmed**: none of these. Usually the site refused the request. Never shown as open.

A board that fails, or whose list may be cut short, never counts against a role.

## Sixty days

Nothing posted more than 60 days ago is listed, scored or emailed (`MAX_AGE_DAYS`
in `src/view.js`). The employer's date counts; without one, the day the role was
first found. A role he already flagged or applied to stays under that tab.

## Who a posting will accept

He would be relocating, so this decides whether applying is worth it.

| The posting says | What happens |
|---|---|
| Only people already in Poland ("we are looking for Poland based candidates") | Excluded, with the sentence shown |
| Written in Polish, or needs Polish or another language he does not speak | Excluded |
| EU work permit needed, or no visa offered | Kept, with the sentence on the card |
| Freelance (B2B) contract only | Kept, and flagged: there is no employer to sponsor a visa |
| The application form asks where you live now | Kept, with the question on the card |
| Nothing, or that it helps with a visa or relocation | Kept |

"Based in Warsaw" or "remote within Poland" says where the job is, not where the
applicant must be today, and excludes nothing. The rules were written from about
1,700 real postings; every sentence in `tests/eligibility.test.mjs` is a real one.

## Which titles are kept

`src/filters.js`. Consulting, transformation, project and business analysis roles,
and strategy and operations roles however they are worded ("Strategy & Ops
Associate", "Strategic Initiatives Manager", "Office of the CEO"). A plain
"Operations Manager" is kept only at the banks, payments firms and consultancies
in `OPS_EMPLOYERS`; elsewhere it usually runs a warehouse or a call centre.

## Employers with their own kind of site

| Employer | Read from |
|---|---|
| Bending Spoons | Its own careers page, which carries every posting. No dates |
| Klarna | Deel's job list for automated readers |
| Deloitte | Its Avature site; dates from the site's feed |
| KPMG, BLIK, UNIQA | eRecruiter, the list they embed in their own page. No dates |

Without a date, the sixty days run from the day the role was first found.

Not read: Revolut. Its careers site answers with a bot check, and it advertises on
none of the job boards below.

## Job boards

| Board | What is read |
|---|---|
| Just Join IT, Rocket Jobs, SOLID.Jobs | Every live job, from the list each publishes for robots |
| No Fluff Jobs, Himalayas, Michael Page | The matching categories or searches; a partial list |

Not read: Pracuj.pl, theProtocol and eFinancialCareers answer with a bot check,
LinkedIn and Indeed do not allow it, and EURES had 1 fitting role in 795.

When a role is on a job board and on the employer's own site, only the employer's
is shown. Otherwise the card links to the employer's form if the board gives it.

## Workday

Most Workday employers' sites sit behind Cloudflare, which answers HTTP 429 to
this scraper from GitHub's servers whatever the pace: on 23 December 2026, 49
of 54 refused three requests each, minutes apart. The scraper does not disguise
itself, so roles at those employers stay **unconfirmed** and new ones there are
not found. Two things to try:

- `node bin/pipeline.mjs scrape --platform workday` from a home computer, with
  `DATABASE_URL` set. Not tested yet. `probe --platform workday` shows first
  whether it helps, and saves nothing.
- The employers' own job alerts by email.

## Command line

`node bin/pipeline.mjs --help` lists everything. The common ones:

```bash
npm install
node bin/pipeline.mjs probe --platform workday     # what does each board answer? saves nothing
node bin/pipeline.mjs probe --candidates           # employers not in use yet
node bin/pipeline.mjs discover --days 7             # score what is listed now; saves nothing
export DATABASE_URL=...                            # the rest need the database
node bin/pipeline.mjs scrape --board citi
node bin/pipeline.mjs status                       # which boards are failing, and why
node bin/pipeline.mjs export --format csv --group apply --out roles.csv
node bin/pipeline.mjs headhunt pull --new --brief --out shortlist.json
node bin/pipeline.mjs headhunt push scores.json
```

## Setting it up

1. In Vercel, open the project's **Storage** tab, create a **Neon** Postgres database and connect it to the project. This sets `DATABASE_URL` in Vercel.
2. In GitHub, go to **Actions → Role pipeline → Run workflow** and choose **scrape every board**. The first run copies the old pipeline's roles and scores into the database, so do this while the old site is still live.

GitHub needs no secret. The scrape saves through `/api/ingest`, which accepts
only a token GitHub signs for this repository's own `pipeline.yml`, on the
branches named in `src/ingest.js`, started by the schedule or by hand. It can
only call the operations listed at the end of `src/store.js`.

| Vercel variable | For |
|---|---|
| `DATABASE_URL` | The database |
| `PIPELINE_EDIT_KEY` | Tracking, head-hunt and outreach endpoints |
| `APOLLO_API_KEY` | Recruiter search on `/outreach` |

A preview deployment without a database shows the old site's data, read-only.

## API

| Endpoint | Key | |
|---|---|---|
| `GET /api/jobs`, `?id=` | no | Ranked list; one role in full |
| `GET /api/status` | no | Last run, and failing boards with reasons |
| `GET`, `POST /api/tracking` | yes | Status, notes, dates applied, corrected types |
| `GET`, `POST /api/headhunt` | yes | Shortlist with posting text; scores back |
| `POST /api/ingest` | GitHub's token | Where the scrape on GitHub saves |
| `/api/outreach` | yes | Recruiter search. Spends Apollo credits |

The key goes in an `Authorization: Bearer` header.
