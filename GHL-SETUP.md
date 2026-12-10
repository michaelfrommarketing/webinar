# Connecting the registration form to GoHighLevel

The form on `index.html` posts each registration to a GoHighLevel **Inbound Webhook**. That starts a workflow, which creates the contact and sends the confirmation email. One URL needs pasting in, and that's the only code change.

## 1. Create the workflow in GHL

1. **Automation → Workflows → Create Workflow → Start from scratch.**
2. **Add New Trigger → Inbound Webhook.** Copy the webhook URL it shows you.
3. Paste that URL into `js/register.js`, replacing `PASTE_YOUR_GHL_INBOUND_WEBHOOK_URL_HERE`.
4. Publish the site (or run it locally), submit one test registration, then click **Fetch Sample Request** on the trigger in GHL. GHL needs this sample before it can map the fields.

## 2. Map the fields (Create/Update Contact action)

Add a **Create Contact** (or **Create/Update Contact**) action and map:

| Webhook field   | GHL contact field                          |
|-----------------|--------------------------------------------|
| `first_name`    | First Name                                 |
| `last_name`     | Last Name                                  |
| `email`         | Email                                      |
| `phone`         | Phone                                      |
| `state`         | State                                      |
| `who_runs_ads`  | Custom field: *Who runs your ads*          |
| `monthly_spend` | Custom field: *Monthly spend on paid ads* (Under $4K / $4K - $10K / $10K - $20K / Over $20K) |

Every request also sends `source`, `page_url`, `referrer`, `submitted_at` and any UTM/click IDs from the landing URL (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `gclid`, `fbclid`, `li_fat_id`). Map these too if you want attribution.

Create any custom fields you don't have yet under **Settings → Custom Fields** before mapping.

## 3. Finish the workflow

Suggested steps after the contact action:

- **Add Tag:** `webinar-registered`. There's one session: Friday 11 December 2026, 10am to 11am AEDT.
- **Send Email:** the confirmation email. The page promises it includes **the calendar link and the worksheet**.
- Reminder emails/SMS before the session (Wait until date → Send).
- Optionally add the contact to an opportunity pipeline.

## Offer page (/offer)

The offer page sends two records to a second Inbound Webhook, matched by `reference`. Both are sent as JSON, which is the only format the Inbound Webhook reads. If a browser blocks that, the page falls back to a form-encoded POST.

1. **Answers** (`record_type` = `answers`): sent when someone finishes "Check it's a fit", whether or not they fit.
   Fields: `reference`, `first_name`, `last_name`, `email`, `monthly_spend`, `monthly_spend_number`, `channels`, `channels_other`, `website`, `fit` (`yes`/`no`), `not_fit_reasons` (e.g. `no website`), `page_url`, `submitted_at`.
2. **Agreement** (`record_type` = `agreement`): sent when they tick the agreement box and click to pay, just before Stripe opens. It does not mean they paid.
   Fields: `reference`, `first_name`, `last_name`, `email`, `agreed`, `agreed_at`, `agreement_wording`, `agreement_version`, `agreement_url`, `plan`, `page_url`, `user_agent`.

Setup:

1. **Automation → Workflows → Create Workflow → Start from scratch.** Name it "Offer: Leads Worth Calling".
2. **Add New Trigger → Inbound Webhook.** Copy the URL into `OFFER_ANSWERS_WEBHOOK_URL` in `js/offer.js` and push.
3. On the live `/offer`, go through the form and click to pay, then close the Stripe page without paying. That sends one of each record. Click **Fetch Sample Request** on the trigger.
4. If a field is missing from the pickers, open the trigger and choose a JSON request as the **Mapping Reference** (it shows the fields as separate keys), then save.
5. Create these custom fields under **Settings → Custom Fields** (single line text, or multi line for the wording): Offer fit, Offer not-fit reasons, Offer monthly spend, Offer channels, Offer website, Offer reference, Agreement accepted at, Agreement version, Agreement wording, Agreement plan.
6. Add an **If/Else** where `record_type` **is** `answers`:
   - **Answers branch:** **Create Contact** with first name, last name and email, plus Offer fit (`fit`), Offer not-fit reasons (`not_fit_reasons`), Offer monthly spend (`monthly_spend`), Offer channels (`channels`), Offer website (`website`) and Offer reference (`reference`). Then **Add Contact Tag** `offer-fit-check`.
   - **Else branch (agreement):** **Create Contact** with first name, last name and email, plus Agreement accepted at (`agreed_at`), Agreement version (`agreement_version`), Agreement wording (`agreement_wording`), Agreement plan (`plan`) and Offer reference (`reference`). Then **Add Contact Tag** `offer-agreed`.
7. Publish the workflow.

Create Contact updates the existing contact when the email matches, so both records land on the same person.

Keep these records. The agreement says acceptance happens by ticking the box, so they are the evidence of who agreed and when.

## Notes

- **Spam:** the form has a hidden honeypot field. Bots that fill it in see the success message, but nothing gets sent.
- **CORS:** the script first sends JSON. If the browser blocks that, it falls back to a form-encoded request that always reaches GHL. The success message only shows once the request has gone out. If submissions aren't arriving, check the workflow's **Execution Logs**.
- **Until the URL is set,** submitting shows an inline message saying registration isn't switched on yet, so nobody gets a false confirmation.
- **Tracking:** if Google Tag Manager or the Meta Pixel is on the page, a successful registration also fires `webinar_registration` (dataLayer) and `CompleteRegistration` (Pixel).
- **Copy:** the page still has `[START TIME] AEDT` placeholders, and the "Book Melbourne", "Book Sydney" and "Terms and privacy" links still point to `#`.
