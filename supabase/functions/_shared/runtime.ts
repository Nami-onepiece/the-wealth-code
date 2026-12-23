import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import Stripe from "npm:stripe@23.4.0";

export function admin() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Backend configuration missing");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export async function authenticated(req: Request, db: ReturnType<typeof admin>) {
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization") || "")?.[1];
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  return error ? null : data.user;
}
export function publicUrl() {
  const raw = Deno.env.get("STUDIO_PUBLIC_URL");
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url;
}
export function cors(req: Request) {
  const origin = req.headers.get("origin");
  const allowed = [publicUrl()?.origin, Deno.env.get("STUDIO_DEV_ORIGIN")].filter(Boolean);
  const headers: Record<string, string> = {
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS"
  };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return { headers, allowed: !origin || allowed.includes(origin) };
}
export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
export function stripeConfig() {
  const key = Deno.env.get("STRIPE_SECRET_KEY") || "";
  const price = Deno.env.get("STRIPE_PRICE_ID") || "";
  const webhook = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
  const live = key.startsWith("sk_live_");
  const validKey = live || key.startsWith("sk_test_");
  const enabled = validKey && !!price && !!webhook && !!publicUrl() &&
    (!live || Deno.env.get("BILLING_LIVE_ENABLED") === "true");
  return { key, price, webhook, live, enabled };
}
export function stripeClient(key: string) {
  return new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });
}
export { entitled } from "./billing-policy.mjs";
