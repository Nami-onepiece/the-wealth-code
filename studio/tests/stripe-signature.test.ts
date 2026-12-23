import Stripe from "npm:stripe@23.4.0";
import assert from "node:assert/strict";

Deno.test("Stripe verifies the raw webhook body and rejects modifications", async () => {
  const stripe = new Stripe("sk_test_local_fixture", { httpClient: Stripe.createFetchHttpClient() });
  const secret = "whsec_local_fixture";
  const body = JSON.stringify({ id: "evt_local", object: "event", type: "customer.subscription.updated",
    livemode: false, data: { object: { id: "sub_local", customer: "cus_local" } } });
  const timestamp = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + body)));
  const digest = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const signature = "t=" + timestamp + ",v1=" + digest;
  const verify = (payload: string) => stripe.webhooks.constructEventAsync(
    payload, signature, secret, undefined, Stripe.createSubtleCryptoProvider());
  const event = await verify(body);
  assert.equal(event.id, "evt_local");
  await assert.rejects(() => verify(body + " "));
});
