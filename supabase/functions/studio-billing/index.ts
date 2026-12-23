import { admin, authenticated, cors, json, publicUrl, stripeConfig, stripeClient, entitled } from "../_shared/runtime.ts";

Deno.serve(async (req: Request) => {
  const { headers, allowed } = cors(req);
  if (!allowed) return json({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, headers);
  try {
    const db = admin();
    const user = await authenticated(req, db);
    if (!user) return json({ error: "Sign in required" }, 401, headers);
    const body = await req.json().catch(() => ({}));
    const config = stripeConfig();
    const { data: existing, error: readError } = await db.from("studio_billing").select("*").eq("user_id", user.id).maybeSingle();
    if (readError) throw readError;
    if (body.action === "status") return json({
      configured: config.enabled, mode: config.enabled ? (config.live ? "live" : "test") : "unconfigured",
      pro: config.enabled && entitled(existing, config.live), status: existing?.status || "none",
      periodEnd: existing?.period_end || null
    }, 200, headers);
    if (!["checkout", "portal"].includes(body.action)) return json({ error: "Unknown action" }, 400, headers);
    if (!config.enabled) return json({ error: "Billing is not configured" }, 503, headers);
    const stripe = stripeClient(config.key);
    const returnUrl = publicUrl()!;
    if (body.action === "portal") {
      if (!existing?.stripe_customer_id || existing.livemode !== config.live)
        return json({ error: "No billing customer found" }, 404, headers);
      const portal = await stripe.billingPortal.sessions.create({ customer: existing.stripe_customer_id, return_url: returnUrl.href });
      return json({ url: portal.url }, 200, headers);
    }
    const price = await stripe.prices.retrieve(config.price);
    if (!price.active || !price.recurring || price.livemode !== config.live)
      return json({ error: "Invalid recurring price configuration" }, 503, headers);
    if (existing && existing.stripe_customer_id && existing.livemode !== config.live)
      return json({ error: "Billing mode changed. Contact support before subscribing." }, 409, headers);
    let customer = existing?.stripe_customer_id;
    if (!customer) {
      const created = await stripe.customers.create({
        ...(user.email ? { email: user.email } : {}), metadata: { studio_user_id: user.id }
      }, { idempotencyKey: "studio-customer-" + user.id + "-" + (config.live ? "live" : "test") });
      await db.from("studio_billing").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true }).throwOnError();
      await db.from("studio_billing").update({ stripe_customer_id: created.id, livemode: config.live })
        .eq("user_id", user.id).is("stripe_customer_id", null).throwOnError();
      const { data: mapped } = await db.from("studio_billing").select("stripe_customer_id")
        .eq("user_id", user.id).single().throwOnError();
      customer = mapped!.stripe_customer_id;
    }
    const subscriptions = await stripe.subscriptions.list({ customer: customer!, status: "all", limit: 100 });
    if (subscriptions.data.some(s => ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"].includes(s.status)))
      return json({ error: "A subscription already exists. Use Manage billing." }, 409, headers);
    const { data: mapping } = await db.from("studio_billing").select("checkout_session_id").eq("user_id", user.id).single().throwOnError();
    if (mapping?.checkout_session_id) {
      const previous = await stripe.checkout.sessions.retrieve(mapping.checkout_session_id);
      if (previous.status === "open" && previous.url) return json({ url: previous.url }, 200, headers);
    }
    const success = new URL(returnUrl.href); success.searchParams.set("billing", "success");
    const cancel = new URL(returnUrl.href); cancel.searchParams.set("billing", "cancel");
    const session = await stripe.checkout.sessions.create({
      mode: "subscription", customer: customer!, line_items: [{ price: config.price, quantity: 1 }],
      success_url: success.href, cancel_url: cancel.href,
      client_reference_id: user.id, subscription_data: { metadata: { studio_user_id: user.id } }
    }, { idempotencyKey: "studio-checkout-" + user.id + "-" + config.price + "-" + Math.floor(Date.now() / 3600000) });
    await db.from("studio_billing").update({ checkout_session_id: session.id }).eq("user_id", user.id).throwOnError();
    return json({ url: session.url }, 200, headers);
  } catch {
    return json({ error: "Billing request failed. Try again later." }, 500, headers);
  }
});
