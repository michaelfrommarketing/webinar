/*
 * /offer: name, email + three qualifying questions → agreement + Stripe payment.
 */

// Stripe Payment Links (Stripe Dashboard → Payment Links).
var STRIPE_PAYMENT_LINKS = {
  upfront: "https://buy.stripe.com/6oU4gBdEObkK6iM8VD0kE04", // $4,500 + GST, one-off (48-hour price)
  monthly: "https://buy.stripe.com/3cI7sN44efB0dLe7Rz0kE03"  // $2,000 + GST a month, 3 payments
};

// The $4,500 upfront option disappears at this moment (48 hours after the webinar).
var UPFRONT_DEADLINE = new Date("2026-12-13T11:00:00+11:00");

// Anyone who says they spend less than this a month, or ticks "I don't have one" for
// their website, sees the "not a fit" message with the reason.
var MIN_MONTHLY_SPEND = 2000;

// A GoHighLevel inbound webhook URL. It receives two records per visit, matched by "reference":
//   record_type "answers"   name, email and the qualifying answers (step 1)
//   record_type "agreement" who ticked the agreement box, when, and the wording they agreed to (step 2)
// Leave empty and neither record is sent anywhere (people can still pay).
var OFFER_ANSWERS_WEBHOOK_URL = "https://services.leadconnectorhq.com/hooks/E5IrRJ3JpBr6PkyQNSgi/webhook-trigger/c131876e-bc4d-4c5e-9f7c-039e6b2b2fe0";

// The program agreement page (offer-agreement.html).
// Change the version here AND on that page whenever the agreement text changes,
// so each record shows which version was agreed to.
var AGREEMENT_URL = "/offer-agreement";
var AGREEMENT_VERSION = "2026-12-10";

(function () {
  var qualifyForm = document.getElementById("qualify-form");
  var payForm = document.getElementById("pay-form");
  var stepQualify = document.getElementById("step-qualify");
  var stepNoFit = document.getElementById("step-nofit");
  var stepPay = document.getElementById("step-pay");
  var website = document.getElementById("website");
  var noWebsite = document.getElementById("no-website");

  // One reference per visit. It goes to Stripe as client_reference_id, so each payment
  // can be matched to the answers that were sent with the same reference.
  var REF = "offer-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

  function upfrontOpen() {
    return Date.now() < UPFRONT_DEADLINE.getTime();
  }

  function applyDeadline() {
    if (upfrontOpen()) return;
    var upfront = document.getElementById("option-upfront");
    if (!upfront) return;
    upfront.remove();
    var monthly = payForm.querySelector('input[name="plan"][value="monthly"]');
    if (monthly) monthly.checked = true;
  }

  function showErr(id, text) {
    var el = document.getElementById(id);
    el.textContent = text;
    el.hidden = !text;
  }

  // "5,000", "$5k", "5000/month", "1.5k" → number. Returns NaN if there's no number.
  function parseSpend(raw) {
    var s = String(raw || "").toLowerCase().replace(/[\s,$]/g, "");
    var m = s.match(/(\d+(?:\.\d+)?)(k|m)?/);
    if (!m) return NaN;
    var n = parseFloat(m[1]);
    if (m[2] === "k") n *= 1000;
    if (m[2] === "m") n *= 1000000;
    return n;
  }

  var email = "";
  var firstName = "";
  var lastName = "";
  var agreedAt = "";
  // The step 1 answers, repeated on the agreement record so one GoHighLevel action
  // can map every field without branching on record_type.
  var fitAnswers = {};

  // GoHighLevel's Inbound Webhook only reads JSON, so send JSON. If the browser blocks
  // that, fall back to a form-encoded "no-cors" POST, which always reaches the webhook.
  // Returns a promise that settles once the request has gone (or failed).
  // Adds the step 1 answers to a record.
  function withAnswers(record) {
    for (var k in fitAnswers) {
      if (Object.prototype.hasOwnProperty.call(fitAnswers, k)) record[k] = fitAnswers[k];
    }
    return record;
  }

  function sendAnswers(answers) {
    if (!/^https:\/\//.test(OFFER_ANSWERS_WEBHOOK_URL)) return Promise.resolve();
    return fetch(OFFER_ANSWERS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(answers)
    }).then(function (res) {
      if (!res.ok) throw new Error("Webhook returned " + res.status);
    }).catch(function () {
      return fetch(OFFER_ANSWERS_WEBHOOK_URL, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(answers).toString(),
        keepalive: true
      }).catch(function (err) { console.error(err); });
    });
  }

  // The pay button stays locked until the agreement box is ticked.
  var agree = document.getElementById("agree");
  var payBtn = document.getElementById("pay-btn");
  var needAgree = document.getElementById("need-agree");
  function syncAgree() {
    payBtn.disabled = !agree.checked;
    needAgree.hidden = agree.checked;
    if (agree.checked) showErr("agree-err", "");
  }
  agree.addEventListener("change", function () {
    agreedAt = agree.checked ? new Date().toISOString() : "";
    syncAgree();
  });

  // Always start unticked, including when someone comes back from Stripe with the Back
  // button (browsers like to restore ticked boxes).
  function resetAgree() {
    agree.checked = false;
    agreedAt = "";
    syncAgree();
  }
  resetAgree();
  window.addEventListener("pageshow", resetAgree);

  var agreementLink = document.getElementById("agreement-link");
  if (/^https?:\/\//.test(AGREEMENT_URL) || AGREEMENT_URL.charAt(0) === "/") {
    agreementLink.href = AGREEMENT_URL;
    agreementLink.target = "_blank";
    agreementLink.rel = "noopener";
  }

  noWebsite.addEventListener("change", function () {
    website.disabled = noWebsite.checked;
    if (noWebsite.checked) website.value = "";
    showErr("website-err", "");
  });

  // "Other" channel: show a text box to say which.
  var channelOther = document.getElementById("channel-other");
  var channelsOtherText = document.getElementById("channels-other");
  channelOther.addEventListener("change", function () {
    channelsOtherText.hidden = !channelOther.checked;
    if (channelOther.checked) channelsOtherText.focus();
    else channelsOtherText.value = "";
  });

  qualifyForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var ok = true;

    firstName = document.getElementById("first-name").value.trim();
    lastName = document.getElementById("last-name").value.trim();
    showErr("first-name-err", firstName ? "" : "Please enter your first name.");
    showErr("last-name-err", lastName ? "" : "Please enter your last name.");
    if (!firstName || !lastName) ok = false;

    email = document.getElementById("email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showErr("email-err", "Please enter a valid email address.");
      ok = false;
    } else {
      showErr("email-err", "");
    }

    var spendRaw = document.getElementById("spend").value.trim();
    var spend = parseSpend(spendRaw);
    if (!spendRaw || isNaN(spend)) {
      showErr("spend-err", "Please enter roughly how much you spend each month.");
      ok = false;
    } else {
      showErr("spend-err", "");
    }

    var channels = Array.prototype.map.call(
      qualifyForm.querySelectorAll('input[name="channels"]:checked'),
      function (c) { return c.value; }
    );
    var otherText = channelsOtherText.value.trim();
    if (!channels.length) {
      showErr("channels-err", "Please tick at least one channel.");
      ok = false;
    } else if (channelOther.checked && !otherText) {
      showErr("channels-err", "Please tell us which other channels you spend on.");
      ok = false;
    } else {
      showErr("channels-err", "");
    }

    var site = website.value.trim();
    if (!site && !noWebsite.checked) {
      showErr("website-err", "Please add your website, or tick \"I don't have one\".");
      ok = false;
    } else {
      showErr("website-err", "");
    }

    if (!ok) return;

    // Not a fit if they spend under the minimum, or have no website.
    var lowSpend = spend < MIN_MONTHLY_SPEND;
    var noSite = noWebsite.checked;
    var fit = !lowSpend && !noSite;
    var reasons = [];
    if (lowSpend) reasons.push("spend under $" + MIN_MONTHLY_SPEND.toLocaleString("en-AU") + " a month");
    if (noSite) reasons.push("no website");
    fitAnswers = {
      monthly_spend: spendRaw,
      monthly_spend_number: String(spend),
      channels: channels.map(function (c) { return c === "Other" ? "Other: " + otherText : c; }).join(", "),
      channels_other: otherText,
      website: noWebsite.checked ? "No website" : site,
      fit: fit ? "yes" : "no",
      not_fit_reasons: reasons.join(", ")
    };
    sendAnswers(withAnswers({
      record_type: "answers",
      reference: REF,
      first_name: firstName,
      last_name: lastName,
      email: email,
      page_url: window.location.href,
      submitted_at: new Date().toISOString()
    }));

    stepQualify.hidden = true;
    if (!fit) {
      document.getElementById("reason-spend").hidden = !lowSpend;
      document.getElementById("reason-website").hidden = !noSite;
      stepNoFit.hidden = false;
      stepNoFit.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    applyDeadline();
    stepPay.hidden = false;
    stepPay.scrollIntoView({ behavior: "smooth", block: "start" });
    document.getElementById("pay-h").focus({ preventScroll: true });
  });

  payForm.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!document.getElementById("agree").checked) {
      showErr("agree-err", "Please tick the box to agree before you pay.");
      return;
    }
    showErr("agree-err", "");

    applyDeadline();
    var picked = payForm.querySelector('input[name="plan"]:checked');
    var plan = picked ? picked.value : "monthly";
    if (plan === "upfront" && !upfrontOpen()) plan = "monthly";

    var url = STRIPE_PAYMENT_LINKS[plan];
    if (!url) {
      showErr("pay-err", "Payments aren't switched on yet. Please email michael@vcmo.com.au to secure your seat.");
      return;
    }
    // The record of agreement: who, when, and exactly what they agreed to.
    var sent = sendAnswers(withAnswers({
      record_type: "agreement",
      reference: REF,
      first_name: firstName,
      last_name: lastName,
      email: email,
      agreed: "yes",
      agreed_at: agreedAt || new Date().toISOString(),
      agreement_wording: document.getElementById("agree-text").textContent.replace(/\s+/g, " ").trim(),
      agreement_version: AGREEMENT_VERSION,
      agreement_url: agreementLink.href,
      plan: plan,
      page_url: window.location.href,
      user_agent: navigator.userAgent
    }));

    var go = url + (url.indexOf("?") === -1 ? "?" : "&") + "client_reference_id=" + encodeURIComponent(REF);
    // Wait for the record to go before leaving for Stripe, but never more than 2 seconds.
    payBtn.disabled = true;
    var left = false;
    var goToStripe = function () {
      if (left) return;
      left = true;
      window.location.href = go;
    };
    sent.then(goToStripe, goToStripe);
    setTimeout(goToStripe, 2000);
  });

  applyDeadline();
})();
