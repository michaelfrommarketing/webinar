/*
 * The site's Cloudflare Worker.
 *
 * Every page and file is served straight from the static assets (see wrangler.jsonc).
 * Only /api/* reaches this script, and the only route is the Stripe webhook below.
 *
 * Stripe webhook (/api/stripe-webhook): put the monthly plan on the program's payment dates.
 *
 * Payment 1 is taken by Stripe Checkout when someone enrols. When Stripe then reports
 * the new subscription on the monthly-plan price, this:
 *   - moves the next payment to SECOND_PAYMENT_AT (the first day of program month two),
 *     with nothing charged in between, so payment 3 falls a month after that; and
 *   - sets the subscription to cancel just before a further payment would be taken.
 * Stripe then charges on those dates and stops on its own.
 *
 * For the next intake, change SECOND_PAYMENT_AT below (or set it in Cloudflare).
 *
 * Cloudflare → Workers & Pages → webinar → Settings → Variables and Secrets
 * (add the first two as type "Secret"):
 *   STRIPE_SECRET_KEY       restricted key with "Subscriptions: write" (rk_live_…)
 *   STRIPE_WEBHOOK_SECRET   the endpoint's signing secret (whsec_…)
 *   INSTALMENT_PRICE_ID     the monthly plan's price ID (price_…)
 *   INSTALMENT_PAYMENTS     optional, defaults to 3
 *   SECOND_PAYMENT_AT       optional, overrides the date below (ISO, e.g. 2027-02-21T09:00:00+11:00)
 *
 * Stripe → Developers → Webhooks → Add endpoint:
 *   URL    https://michaelfrommarketing.com.au/api/stripe-webhook
 *   Event  customer.subscription.created
 */

// January 2027 intake: kickoff 21 January, so month two starts 21 February (9am AEDT).
const SECOND_PAYMENT_AT = "2027-02-21T09:00:00+11:00";

const STRIPE_API_VERSION = "2024-06-20";
const SIGNATURE_TOLERANCE_SECONDS = 300;
const SAFETY_MARGIN_SECONDS = 3600; // cancel an hour before the next renewal would run

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/stripe-webhook") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
      }
      return handleStripeWebhook(request, env);
    }
    // Anything else under /api/ that isn't a real route: hand it to the static assets (a 404).
    return env.ASSETS.fetch(request);
  }
};

async function handleStripeWebhook(request, env) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET || !env.INSTALMENT_PRICE_ID) {
    console.error("stripe-webhook: missing STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET or INSTALMENT_PRICE_ID");
    return new Response("Not configured", { status: 500 });
  }

  const body = await request.text();
  const valid = await verifySignature(body, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET);
  if (!valid) return new Response("Bad signature", { status: 400 });

  const event = JSON.parse(body);
  if (event.type !== "customer.subscription.created") {
    return new Response("Ignored", { status: 200 });
  }

  const sub = event.data.object;
  const items = (sub.items && sub.items.data) || [];
  const onPlan = items.some((item) => item.price && item.price.id === env.INSTALMENT_PRICE_ID);
  if (!onPlan) return new Response("Not the instalment plan", { status: 200 });

  if (sub.cancel_at) return new Response("Already has an end date", { status: 200 });

  const recurring = items.find((item) => item.price.id === env.INSTALMENT_PRICE_ID).price.recurring || {};
  if (recurring.interval !== "month" || (recurring.interval_count || 1) !== 1) {
    console.error("stripe-webhook: instalment price is not billed monthly", recurring);
    return new Response("Unexpected billing interval", { status: 500 });
  }

  const payments = parseInt(env.INSTALMENT_PAYMENTS || "3", 10);
  const update = { proration_behavior: "none" };
  const secondAt = Math.floor(Date.parse(env.SECOND_PAYMENT_AT || SECOND_PAYMENT_AT) / 1000);
  const now = Math.floor(Date.now() / 1000);

  if (secondAt > now + SAFETY_MARGIN_SECONDS) {
    // Payment 1 is done. Charge nothing more until secondAt (Stripe treats the gap as a
    // free trial), then monthly from there: payments 2..N on secondAt, +1 month, ...
    update.trial_end = String(secondAt);
    update.cancel_at = String(addMonthsLikeStripe(secondAt, payments - 1) - SAFETY_MARGIN_SECONDS);
  } else {
    // Past the date (shouldn't happen once enrolment has closed): plain monthly from enrolment.
    console.warn("stripe-webhook: SECOND_PAYMENT_AT has passed, billing monthly from enrolment");
    update.cancel_at = String(addMonthsLikeStripe(sub.billing_cycle_anchor, payments) - SAFETY_MARGIN_SECONDS);
  }

  const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(sub.id)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": STRIPE_API_VERSION,
      "Idempotency-Key": `instalment-schedule-${sub.id}`
    },
    body: new URLSearchParams(update).toString()
  });

  if (!res.ok) {
    // A non-2xx reply makes Stripe retry the event for up to three days.
    console.error("stripe-webhook: Stripe update failed", res.status, await res.text());
    return new Response("Stripe update failed", { status: 502 });
  }

  console.log(`stripe-webhook: ${sub.id} next payment ${update.trial_end ? new Date(update.trial_end * 1000).toISOString() : "monthly"}, ends ${new Date(update.cancel_at * 1000).toISOString()}`);
  return new Response("OK", { status: 200 });
}

// Stripe bills on the anchor's day of the month, or the month's last day when it is
// shorter (31 Jan → 28 Feb → 31 Mar). Same rule here, in UTC, time of day kept.
function addMonthsLikeStripe(anchorSeconds, months) {
  const a = new Date(anchorSeconds * 1000);
  const year = a.getUTCFullYear();
  const month = a.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(a.getUTCDate(), lastDay);
  return Math.floor(Date.UTC(year, month, day, a.getUTCHours(), a.getUTCMinutes(), a.getUTCSeconds()) / 1000);
}

async function verifySignature(payload, header, secret) {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("="));
  const timestamp = (parts.find(([k]) => k === "t") || [])[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!timestamp || !signatures.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
  return signatures.some((sig) => timingSafeEqual(sig, expected));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
