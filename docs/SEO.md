# Local SEO: how the site is set up

Everything SEO-related on the public site is generated from one file,
`scripts/site-data.mjs`, by `npm run site` (`scripts/build-site.mjs`).
After editing either, run `npm run site` and commit the changed pages.
`npm test` fails if a page is out of date, a link is broken, or SEO rules
below are broken.

## What the build manages

| Piece | Where |
| --- | --- |
| Business details (name, phone, logo, service areas, hours, Google Business Profile link) | `BUSINESS` in `scripts/site-data.mjs` |
| Service landing pages `/services/<slug>/` | `SERVICES` in `scripts/site-data.mjs` |
| Location pages `/lawn-care-franklin-tn/`, `/lawn-care-brentwood-tn/` | `LOCATIONS` in `scripts/site-data.mjs` |
| Titles, meta descriptions, canonical, Open Graph per page | `PAGES` in `scripts/build-site.mjs` (generated pages take theirs from `site-data.mjs`) |
| LocalBusiness / WebSite / Service / BreadcrumbList JSON-LD | `jsonld()` in `scripts/build-site.mjs` |
| Shared header and footer (service menu, location links, Admin link) | `header()` / `footer()` |
| `public/sitemap.xml` (a page's `lastmod` changes only when its content does) | `sitemap()`; state in `scripts/sitemap-state.json` |

Hand-written pages (home, `/services/`, commercial, calendar, request forms)
keep their own body copy; only the marked blocks (`<!-- seo:head -->`,
`<!-- seo:jsonld -->`, `<!-- partial:header -->`, `<!-- partial:footer -->`,
`<!-- seo:gbp -->`) are rewritten.

## Adding the Google Business Profile link or hours

Set `googleBusinessProfileUrl` (and `hours`, if you want them published) in
`BUSINESS`, run `npm run site`, and deploy. The link then appears:

- in the structured data (`hasMap` and `sameAs`),
- as a "View Curb Appeal Franklin on Google" button in the home page hero and
  the Franklin and Brentwood page heroes,
- as "Find us on Google" in the footer of every page.

Hours must match the hours on the Google Business Profile exactly.

## Rules the tests enforce

- The business name is "Curb Appeal Franklin" everywhere (titles, JSON-LD,
  `og:site_name`, footer) to match the Google Business Profile.
- Each indexable page: unique title containing the business name, unique
  description of 70–160 characters, one `<h1>`, and a canonical URL equal to
  its sitemap URL.
- No review or rating markup until real reviews exist.
- No street address in structured data (service-area business).
- Private pages (`/admin/`, `/admin.html`, `/portal.html`, `/estimate.html`,
  `/proposal/...`, `/thanks.html`) carry `noindex` (meta tag and
  `X-Robots-Tag` header) and are not in the sitemap. robots.txt blocks only
  `/api/`, so Google can see those noindex tags.
- Every internal link on a public page resolves.
