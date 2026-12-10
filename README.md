# webinar

Landing page for the free webinar "Why your ads are attracting the wrong leads".

A plain static site: open `index.html` to view it locally. It is hosted on Cloudflare Workers (Workers Builds deploys every push to `main`). `wrangler.jsonc` serves the folder as static assets, with the files in `.assetsignore` left out. Only `/api/*` runs code, in `worker/index.js`.

Don't add a `functions/` folder: Cloudflare reads that as a Pages project and the deploy fails.

- Fonts: Mulish from Google Fonts. The licensed Aeonik files are fallback only and kept out of this repo (`fonts/` is gitignored).
- Bad lead calculator: `calculator.html` with `js/calculator.js`. Runs entirely in the browser, shows results straight away and sends nothing anywhere. It links to the registration form on `index.html`.
- Registration form: posts to a GoHighLevel inbound webhook. See [GHL-SETUP.md](GHL-SETUP.md) and set the URL in `js/register.js`.
- Offer page: `offer.html` (served at `/offer`) with `js/offer.js`. Kept out of search by `robots.txt`, a `noindex` meta tag and `_headers`. Email plus three qualifying questions, then the agreement tickbox and the Stripe Payment Links. The $4,500 upfront option hides itself after `UPFRONT_DEADLINE`. Answers and agreement records go to `OFFER_ANSWERS_WEBHOOK_URL` once it's set.
- Program agreement: `offer-agreement.html` (served at `/offer-agreement`, also kept out of search). Its version date must match `AGREEMENT_VERSION` in `js/offer.js`.
- Monthly plan end date: `worker/index.js` (the Worker route `/api/stripe-webhook`) moves each new monthly-plan subscription onto the program payment dates (enrolment, then 21 Feb and 21 Mar 2027) and stops it after 3 payments. Setup steps are in the comment at the top of that file.
