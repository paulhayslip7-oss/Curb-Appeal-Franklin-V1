# Curb Appeal admin portal — CRM, proposals and signing

The private business portal lives at **/admin** (curbappealfranklin.com/admin). Customers open proposals at **/proposal/&lt;secure-link&gt;**. The public website is unchanged; the older residential estimate console is still at `/admin.html` ("Residential estimates (classic)" in the portal sidebar).

## Sidebar

Overview and Notifications sit at the top. Everything else is grouped:

- **Sales:** Prospects, Sales Pipeline, Quotes & Proposals, Contracts
- **Clients:** Active Customers, Companies, Contacts, Properties
- **Operations:** Tasks & Follow-Ups, Service Catalog
- **Finance:** Revenue & Reporting, Expenses
- **Marketing:** Marketing Materials
- **Admin:** Settings

Click a section heading to fold it away. A folded section shows the total of its counts, the browser remembers what you folded, and a section opens again when you go to one of its pages. The groups are set in `NAV_GROUPS` at the top of `public/admin/js/main.js`.

## How it is built

It extends the existing site instead of replacing it: plain HTML/CSS/JavaScript in `public/`, one Node API (`src/app.js`) that runs as a Netlify Function, and Netlify Blobs for storage. No new paid services.

| Piece | Where |
| --- | --- |
| Portal pages | `public/admin/` (no build step) |
| Customer proposal page | `public/proposal.html`, `public/js/proposal-view.js` |
| Pricing engine (integer cents, shared by server and browser) | `public/js/proposal-calc.js` |
| CRM API, proposals, customer API, DocuSign webhook | `src/crm/routes.js` |
| Validation of every record | `src/crm/model.js` |
| Database (atomic, migrated, backed up daily) | `src/crm/db.js`, starting data in `src/crm/seed.js` |
| Owner security (lockout, 2FA, sessions, reset) | `src/crm/security.js` |
| PDF generation (site fonts embedded) | `src/crm/pdf.js`, `src/crm/fonts.js` |
| DocuSign eSignature API | `src/crm/docusign.js` |
| Email (Resend) and templates | `src/crm/email.js` |
| Every-15-minutes job (email retries, missed webhooks, renewals) | `netlify/functions/crm-cron.mjs` |
| Tests | `test/crm.test.js` (`npm test`) |

**Database.** All CRM tables (companies, contacts, properties, neighborhoods, deals, stages, activities, services, proposals with versions and line items, agreements, signature envelopes, tasks, email events, audit log, settings) live in one JSON document in Netlify Blobs. Every change is a compare-and-swap write, so it is all-or-nothing and two writers can never overwrite each other. Records use ids and foreign keys exactly like relational tables, migrations are versioned, and a full copy is saved daily under `crm/backups/YYYY-MM-DD`. *Settings → Import & export → Full backup* downloads everything as JSON. This comfortably handles hundreds of accounts; moving to PostgreSQL later is a straight copy of the same tables.

## Environment variables (Netlify → Site configuration → Environment variables)

| Variable | Needed for | Notes |
| --- | --- | --- |
| `ADMIN_EMAIL` | Sign-in | The one owner account (`paul@curbappealfranklin.com`). Changing it starts a fresh one-time setup and signs out every admin session. |
| `ADMIN_PASSWORD` | Sign-in | Temporary password for the first sign-in only. The portal then makes you choose your own (stored hashed) and the temporary one stops working. |
| `SESSION_SECRET` | Sessions, signing tickets | Optional; best left unset. Without it the site generates a random key and keeps it in private Blobs storage. If you set it, mark it secret in Netlify (a paid feature for all-scope secrets). |
| `SITE_URL` | Links in emails and the scheduled job | `https://curbappealfranklin.com` |
| `RESEND_API_KEY` | Email | From resend.com (see below). |
| `EMAIL_FROM` | Email | `Curb Appeal <paul@curbappealfranklin.com>` |
| `DOCUSIGN_ENV` | DocuSign | `demo` while testing, then `production` |
| `DOCUSIGN_INTEGRATION_KEY` | DocuSign | App's integration key |
| `DOCUSIGN_USER_ID` | DocuSign | API Username (a GUID) |
| `DOCUSIGN_ACCOUNT_ID` | DocuSign | API Account ID (a GUID) |
| `DOCUSIGN_PRIVATE_KEY` | DocuSign | The RSA private key for the integration key. Paste the PEM; `\n` line breaks or base64 of the whole PEM also work. |
| `DOCUSIGN_CONNECT_HMAC_KEY` | DocuSign webhooks | Connect HMAC secret; several comma-separated for rotation |
| `ANTHROPIC_API_KEY` | AI voice notes | From console.anthropic.com → API keys. Optional: without it voice notes save as plain notes. |

Never commit any of these. Redeploy after changing them.

## Setting up DocuSign (real integration, not a simulation)

The app uses DocuSign's eSignature REST API v2.1 with JWT Grant authentication, embedded (in-session) signing, and Connect webhooks signed with HMAC.

1. **Developer account.** Create a free account at developers.docusign.com. This is the *demo* environment; envelopes there are not legally binding.
2. **App and keys.** In the developer account: *Settings → Apps and Keys → Add App and Integration Key*. Under *Authentication*, choose **Generate RSA** and copy the private key. Add the redirect URI `https://curbappealfranklin.com/admin/`. From the same page, copy the **Integration Key**, the **API Username** (`DOCUSIGN_USER_ID`) and the **API Account ID**.
3. **Connect HMAC.** *Settings → Connect → Connect Keys → Add Secret Key*. Copy it into `DOCUSIGN_CONNECT_HMAC_KEY`. Each envelope sends its own events to `https://curbappealfranklin.com/api/docusign/connect` with HMAC turned on.
4. **Set the variables** above in Netlify with `DOCUSIGN_ENV=demo` and redeploy.
5. **One-time consent.** In the portal, *Settings → Integrations → Test connection*. The first time, it shows a **Grant consent** link; open it, sign in as the API user and allow. Test again: it should say *Connected*.
6. **Test end to end with your own email**, never a customer's: finalize a test proposal addressed to yourself, open its link, choose *Review and Sign*, sign in DocuSign, and confirm the proposal turns **Signed**, the deal moves to **Confirmed**, and the two emails arrive.
7. **Production.** After testing, request DocuSign's **go-live** review for the integration key (Apps and Keys). Production access normally requires a DocuSign plan that includes API access (an eSignature API plan); confirm with DocuSign that your plan includes **API access, embedded signing and Connect**. Then copy the production Integration Key, User ID, Account ID and a production RSA key, set `DOCUSIGN_ENV=production`, redeploy, and grant consent once more (the production consent link appears on *Test connection*).

**How signing works.** When a proposal is finalized, that exact version is locked and its PDF and SHA-256 fingerprint are stored. When the customer chooses *Review and Sign*, they confirm their email (and, with email set up, a 6-digit code). The server then creates an envelope containing that exact PDF, with signature, name, title and date fields placed on hidden markers in the signature block, and requests a fresh, single-use embedded signing URL. Signing URLs are never stored or emailed. When DocuSign reports completion (Connect webhook, verified by HMAC, de-duplicated), the server asks DocuSign's API for the envelope, checks it is complete and belongs to this proposal version and recipient, downloads the signed PDF and certificate of completion, and only then marks the proposal **Signed**. The browser returning from DocuSign is never treated as proof. Declined, voided and expired envelopes are handled. Revising a proposal voids its open envelope. If a webhook is missed, the 15-minute job checks open envelopes with DocuSign.

**Manual workflow (available now).** Until DocuSign is connected: finalize the proposal, *Download* the PDF, send it from your own DocuSign account, and when it comes back signed use *Record manually signed agreement* (upload the completed PDF and the certificate). These are labelled **Manual** everywhere, separate from DocuSign-verified signings.

## Setting up email (Resend)

1. Create an account at resend.com, then *Domains → Add domain* → `curbappealfranklin.com`.
2. Add the DNS records Resend shows (an SPF TXT record and an MX record on the `send` subdomain, and the DKIM TXT record `resend._domainkey`) wherever the domain's DNS is managed. They do not affect your existing inbox for paul@curbappealfranklin.com. Optionally add a DMARC record (`_dmarc`, `v=DMARC1; p=none;`).
3. When the domain shows *Verified*, create an API key with sending access and set `RESEND_API_KEY` and `EMAIL_FROM` in Netlify; redeploy.

Every email is queued with a unique key, so a repeated webhook can never send the same confirmation twice. Failed sends retry with back-off (up to 6 attempts), and the log is in *Settings → Email log*. Nothing is sent to a customer without you confirming it in the send preview, except the automatic thank-you after a DocuSign-verified signature and the signing verification code.

## First sign-in (one-time setup)

1. In Netlify set `ADMIN_EMAIL` to `paul@curbappealfranklin.com` and `ADMIN_PASSWORD` to a temporary password, then redeploy.
2. Open `/admin/` (or the footer *Admin* link), sign in with that email and the temporary password.
3. You must choose your own password (12+ characters) before the portal opens. The temporary password stops working.
4. Next, turn on sign-in codes: scan or tap the setup link into an authenticator app and enter the 6-digit code (or skip and do it later in *Settings → Security*).

A password set in the portal belongs to the email it was set for, so changing `ADMIN_EMAIL` later repeats this setup. Two-step codes stay on across that change.

## Expenses

*Expenses* in the portal sidebar is the bookkeeping for money going out. Each expense has a date, who was paid, what it was for, a category, how it was paid, the order or receipt number, subtotal, shipping, sales tax and total (worked out from the lines unless you type a different total), notes, and the receipt itself (PDF or photo, up to 4 MB, stored privately in Netlify Blobs under `crm-files/receipts/`).

- **Add from receipt** uploads a receipt and, when `ANTHROPIC_API_KEY` is set, has Claude read it and fill in the form for you to check before saving. Without the key the form opens blank with the receipt attached.
- Categories follow the IRS Schedule C lines (advertising, car and truck, supplies, equipment, insurance and so on), so the year's totals by category are what a tax preparer needs.
- The page shows the year's total, this month, sales tax paid, missing receipts, totals by category and by month, and the full ledger with search and filters. *Export CSV* downloads every expense for a CPA or spreadsheet.
- Expenses stay on their own page; they do not change revenue figures elsewhere in the portal.

## Voice notes (phone app)

Install the portal on your phone: open `https://curbappealfranklin.com/admin/` in Safari, sign in, tap **Share → Add to Home Screen**. It opens full screen like an app; long-pressing the icon (Android) offers a *Voice note* shortcut.

Tap the green microphone button (bottom right on every screen, or *Create → Voice note*) and talk. Where the browser supports live speech recognition (Chrome, Android, recent Safari) the mic button transcribes as you speak; on any iPhone you can also tap the text box and use the keyboard's microphone. The draft is kept on the phone until it is saved, so a dropped signal loses nothing.

**Organize & log** sends the transcript, your account and contact names and the deal stage list to Claude (Anthropic API, model `claude-opus-5-5`), which returns a structured plan: the customer it matched, a clean note, activity type, any new contact or property you mentioned, follow-up tasks with dates, next follow-up, stage change and monthly estimate. You review and edit it, then **Save to CRM**. The server checks every id against the database before writing, and Claude is told never to invent prices, emails, phone numbers or addresses. With *Auto-save* on, a note is logged without the review step only when it matched an existing customer and Claude had no questions. Each note costs roughly a cent or two of API usage. Anthropic does not train on API data by default.

**Save as plain note** logs the text as-is to the customer you pick, with no AI.

## Marketing collateral

*Marketing* in the portal makes print-ready PDFs on demand: a half-page flyer (5.5 × 8.5 in), a two-sided door hanger (4.25 × 11 in), a two-sided quote card to hand over in person (4 × 9 in rack card) and two-sided business cards (3.5 × 2 in). Pick a campaign (Franklin neighbors, Brentwood, General) and an optional offer line. Phone, email and website come from *Settings → Business*.

- **Print shop PDF**: final size plus 0.125 in bleed (trim and bleed boxes set), for Vistaprint, Staples or a local printer. Order door hangers as the printer's standard door hanger product so the hole and slit match.
- **Home print sheet**: flyers 2 per letter sheet; cards 10 per sheet on Avery 8371-style stock (backs mirrored for double-sided printing).
- QR codes open `/get-started.html?src=<piece>-<campaign>`; the source is kept on the lead ("came from the QR code on door hanger franklin").

Artwork is the website's hero illustrations and the About photos (`src/crm/marketing-art.js`). After changing the designs in `src/crm/marketing.js`, refresh the preview images with `node scripts/render-marketing-previews.mjs` (needs poppler's `pdftoppm`).

The 3.5 × 8.5 in *Franklin neighbor quote* door hanger is a fixed design rather than a generated one. The front is an instant quote: a monthly blank for basic lawn servicing (weekly mow, edge, blow; March through November, weather permitting), or a monthly blank for Proactive Year-Round Care with its services listed. The back has the family photo, Paul's Franklin story and his phone number. Its source is HTML in `brand/door-hangers/`; the print-shop PDF (with bleed), the guide PDF (with the hole and slit), one PNG per side for Vistaprint's upload (300 dpi, 3.75 × 8.75 in with 1/8 in bleed, laid out for Vistaprint's keyhole die-cut) and the previews live in `public/admin/marketing/`. After editing it, rebuild them with `node scripts/render-door-hangers.cjs` (needs Playwright with Chromium). It does not change with the campaign, offer line or Settings, so the phone number is written into the HTML.

*Apparel* cards hold the Custom Ink art: the traditional logo (with Franklin · Brentwood · Nashville) for a quarter zip (left chest, 4 in, embroidery) and a sweatshirt left chest (3.75 in, screen print), the logo with Franklin, TN for a hat front (4 in, embroidery) and a sweatshirt back (11 in: the Bernese over the script logo, Franklin · Brentwood · Nashville, the services and contact line). Each comes as a transparent 600 dpi PNG (what Custom Ink's uploader takes most reliably) and a vector PDF, both at actual size, every letter converted to outlines and only solid colours (logo green #1C4229; the back adds black, rust and cream for the dog). Every design also has a white-logo copy for dark garments (`-white` files). Rebuild them with `node scripts/render-apparel.cjs`; it also writes the SVG sources to `brand/apparel/`.

## Quote numbers

Quotes are numbered `CA-<year>-<number>`, continuing from 1894 (`QUOTE_START` in `src/crm/db.js`). When this started, drafts that had never been finalized were renumbered into the new sequence; finalized or sent quotes kept the number already on their PDF and link.

## Simple one-page quotes

Every quote has a format, chosen when you create it (Simple is the default) and switchable at the top of the editor while it is a draft:

- **Simple one-page quote:** the executive summary, then start and end dates, visit frequency, the scope of work (each line and its description) and the per-visit price. No monthly payment, contract value, terms or signature page. The **Footer** box (section 04 in the editor) is printed at the bottom of the PDF and the customer page; leave it blank for none. The PDF is always one page; long text steps the type down until it fits.
- **Full proposal:** the complete ten-section proposal with payments, contract value, terms and DocuSign signing.

How the simple quote is worked out from the lines (`simpleQuote` in `public/js/proposal-calc.js`): the per-visit price is the sum of the unit prices of the lines billed "In program price" that share a frequency (included lines add nothing; a percent discount comes off; a dollar discount gets its own line). Lines with different frequencies each get their own price row, one-time lines show as "One time", and optional lines are left off. The customer's email address is optional, since you can text the PDF. A simple quote has no signature page: when the customer says yes, move the deal to Confirmed (it never triggers the "unsigned proposal" warning). To get a signature, choose Revise and switch to Full proposal.

## Drafts and updates

- **Every form keeps what you type.** New prospect, new or edited records, activities and new quotes are saved as a draft in your browser while you type. If the form closes, an error appears or the page reloads, reopen the same form: it shows "Restored what you typed" with a *Start over* option. A draft is cleared once the form saves, and drafts older than 14 days are dropped. If saving a new prospect fails partway, press Save again: steps that already saved are not repeated, so no duplicates are created.
- **Old tabs update themselves.** Each deploy writes `/admin/version.txt`. When the admin is open in a tab from before a deploy, it reloads itself the next time you switch pages or return to the tab, and drafts carry over. If a page still fails to load because of an update, it reloads automatically.

## Estimate follow-ups

1. Finalize the estimate, then use **Download estimate PDF** and send it to the customer yourself by text or email.
2. Check **Sent to customer** on the estimate. The date and time are logged, and a follow-up task is created for 3 days later. Uncheck it to undo; that also removes the reminder.
3. Move the deal as the customer answers:
   - **Verbal Yes**: replaces the reminder with "confirm start" in 2 days.
   - **Confirmed**: replaces it with "schedule first service" in 3 days.
   - **No**: asks which reason applies (price, another company, doing it themselves, timing, stopped responding, services we don't offer, other), plus optional details. Open follow-ups are cleared.
4. **Notifications** (sidebar, and the bell at the top) shows a red count of what needs attention:
   - follow-ups due today or overdue;
   - estimates finalized more than a day ago but never marked sent;
   - a week-ahead list;
   - open deals with no next step.

   Each item has **Call**, **Text**, **Snooze** (tomorrow, 3 days or next week) and **Done**. No email is sent.
5. *Revenue & Reporting* shows **Why they said no** (a count by reason) and the most recent no's.

## Invoices and PDF export

*Contracts → Agreements → New invoice* creates an invoice numbered `INV-YYYY-####`, with the amount defaulted from the agreement's payment schedule for the month you pick (editable). Drafts can be previewed, then **Issue**d; issued invoices can be **Mark paid** (recorded as a payment against the agreement, so it counts as collected revenue) or **Void**ed. Paid invoices cannot be voided. **Export PDF** downloads the invoice; a paid invoice shows a PAID stamp and $0 due. Issuing does not email the customer; send the PDF yourself.

Finalized quotes have **Export PDF** in the Quotes & Proposals list and builder; signed ones export the executed agreement.

---

# Checklist

## Completed and tested (automated tests and in-browser checks)

- **Security:** single owner account, no registration, server-side checks on every private endpoint (401/403 tested), 12-hour sessions, persistent brute-force lockout (tested), optional authenticator two-factor with replay protection (tested), password change, emailed reset link, "sign out everywhere", no indexing (`noindex` headers and robots.txt), the portal can't be framed.
- **CRM:** prospects, contacts, companies, properties (with photos and map links), deals, activities, tasks; filters by city, neighborhood, classification, stage, service interest and value; global search; quick create; duplicate detection by email, phone, company and address; CSV import with duplicate preview, and CSV export. Data persistence was tested across reloads.
- **Markets and neighborhoods:** Franklin, Brentwood, Nashville and Other, with the requested neighborhoods, all editable and kept separate from official addresses.
- **Pipeline:** four stages, **Prospect → Verbal Yes → Confirmed**, plus **No**. It has drag and drop (tested), a table view, stage totals, days in stage, and an audit trail of every move. "Show No's" reveals lost deals with their reason. Automatic moves: a DocuSign envelope moves a deal to Verbal Yes. A deal moves to Confirmed once every required agreement on it is signed (tested). Deals from the old 14-stage pipeline were mapped automatically: Awaiting Signature became Verbal Yes, Closed Won became Confirmed, Closed Lost became No, and everything else became Prospect.
- **Proposal builder:** multiple programs per proposal; seasonal, annual, monthly, retainer, hourly, one-time and per-service pricing; weekly visits calculated from dates (Mar 1–Oct 31 = 35, tested); total divided by contract months with exact cents (final payment absorbs the remainder, tested); itemized or one-price display; discounts and tax; optional services; private costs and margin; blockers that must be cleared before sending; autosave; preview, PDF download, finalize/lock, revise, duplicate, combine, archive, and void.
- **PDF:** branded, paginated, with your fonts and the 10 sections in order, and no orphaned headings (checked visually).
- **Customer page:** secure, revocable, expiring links (tested); phone layout (no sideways scroll, checked); PDF download; contact button; agreement status; no internal data in what the browser receives (tested); view tracking that ignores email link scanners (tested).
- **DocuSign:** built against the official v2.1 API. Tested end to end against a local fake of the DocuSign API: JWT signature, envelope creation with the exact locked PDF, embedded signing URL, bad and missing HMAC rejected, duplicate webhooks ignored, verification of the completed envelope, signed document and certificate stored, exactly one owner email and one customer email.
- **Email:** templates, preview before sending, idempotent queue, and retries (tested against a fake Resend).
- **Dashboard and reports:** all requested metrics. Contracted revenue (from actual payment schedules) is kept separate from collected revenue (payments you record), so an 8-month agreement counts 8 payments, never 12.
- **Seed data:** Luken Wealth (commercial, Brentwood), the deal *Luken Wealth — Commercial Property Maintenance* in *Quote In Progress*, and two draft proposals: the 8-month lawn and landscape program, and the handyman retainer with its own duration. All prices, contact, email and address are left blank, and sending is blocked until they are filled in.

## Required from you

1. Netlify variables: `ADMIN_EMAIL`, a temporary `ADMIN_PASSWORD`, and `SITE_URL`.
2. DocuSign developer (demo) account details for sandbox testing, then production go-live and plan confirmation (steps above).
3. Resend account, the DNS records for SPF and DKIM, `RESEND_API_KEY` and `EMAIL_FROM`.
4. Luken Wealth details: contact name and email, the exact service address, dates and prices.
5. An attorney's review of the default terms and conditions.
6. Optional: `ANTHROPIC_API_KEY` for AI voice-note organizing.
7. Payment instructions for invoices (*Settings → Business*) if you want them printed on each invoice.

## Production deployment

- Merging to `main` deploys automatically (Netlify is linked to the repository).
- This release upgrades `@netlify/blobs` to version 11, which expects the Node 22 function runtime (Netlify's current default). After deploying, check that the classic console and `/admin` both load; if not, restore the previous deploy in Netlify (*Deploys → previous → Publish deploy*) and set `AWS_LAMBDA_JS_RUNTIME=nodejs22.x`.
- The scheduled function `crm-cron` is picked up automatically.

## Known limitations and next steps

- **DocuSign has not been tested against DocuSign's real sandbox yet.** It needs your developer credentials. Treat online signing as not production-ready until step 6 of the DocuSign setup passes.
- **Email delivery tracking** records Resend's acceptance and retries failures. Bounce and open tracking would use Resend webhooks (a next step).
- **Payments** are recorded by hand. Online payments (for example Stripe) would fill in *collected revenue* automatically.
- **Two-factor setup** shows a setup key to type in, not a QR code.
- **Map of prospects and customers:** not built yet. Properties already carry markets, neighborhoods and map links.
- **Route and visit scheduling for commercial accounts:** agreements have a schedule note. Visit reports with photos are in the residential console today and could be brought into the new portal.
- **Database:** one transactional JSON document is right for this size. Move to PostgreSQL if the business grows to many thousands of records or more users.

## Backups

*Settings → Import & export → Download full backup* saves one `.zip` to your computer: `data/admin.json` (everything in the admin portal), `data/customer-portal.json` (customer portal properties, visit logs and accounts, without passwords), CSV copies, and every stored file (receipts, proposal and signed PDFs, property and visit photos). The browser fetches the files one at a time and zips them, so no single download hits Netlify's size limit. Passwords, sign-in secrets and keys are never included. The page shows when the last full backup was taken.

Save the zip into a folder synced by Google Drive for desktop to keep a copy on your computer and in Drive. The daily automatic copies (`crm/backups/…`) live in the same Netlify Blobs store as the data, so they protect against mistakes, not against losing the account.

