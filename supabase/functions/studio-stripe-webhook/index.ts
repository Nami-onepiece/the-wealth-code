import { admin, json, stripeConfig, stripeClient } from "../_shared/runtime.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const config = stripeConfig();
  if (!config.enabled) return json({ error: "Billing not configured" }, 503);
  const stripe = stripeClient(config.key);
  const signature = req.headers.get("stripe-signature");
  if (!signature) return json({ error: "Signature required" }, 400);
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), signature, config.webhook, undefined,
      // Deno uses Web Crypto.
      (await import("npm:stripe@23.4.0")).default.createSubtleCryptoProvider());
  } catch { return json({ error: "Invalid signature" }, 400); }
  if (event.livemode !== config.live) return json({ error: "Mode mismatch" }, 400);
  if (!["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "checkout.session.completed"].includes(event.type))
    return json({ received: true });
  try {
    const object = event.data.object as unknown as { customer?: string | { id: string } };
    const customer = typeof object.customer === "string" ? object.customer : object.customer?.id;
    if (!customer) return json({ received: true });
    const db = admin();
    const { data: row, error } = await db.from("studio_billing").select("user_id,event_created")
      .eq("stripe_customer_id", customer).maybeSingle();
    if (error) throw error;
    if (!row) return json({ error: "Customer mapping not found" }, 503);
    if (event.created < row.event_created) return json({ received: true });
    // Read current Stripe state so retries and out-of-order events converge.
    const list = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
    const matching = list.data.filter(s => s.items.data.some(i => i.price.id === config.price));
    const priority = (s: { status: string }) => ["active", "trialing"].includes(s.status) ? 1 : 0;
    matching.sort((a, b) => priority(b) - priority(a) || b.created - a.created);
    const sub = matching[0];
    const end = sub?.items.data.find(i => i.price.id === config.price)?.current_period_end;
    const { error: updateError } = await db.from("studio_billing").update({
      stripe_subscription_id: sub?.id || null, status: sub?.status || "none",
      period_end: end ? new Date(end * 1000).toISOString() : null,
      livemode: config.live, event_created: event.created, updated_at: new Date().toISOString()
    }).eq("user_id", row.user_id).lte("event_created", event.created);
    if (updateError) throw updateError;
    return json({ received: true });
  } catch { return json({ error: "Webhook processing failed" }, 500); }
});
