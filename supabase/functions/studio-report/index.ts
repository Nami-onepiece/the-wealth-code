import { admin, authenticated, cors, json, stripeConfig, entitled } from "../_shared/runtime.ts";
import { calculate, validatePlan } from "../_shared/model.mjs";

Deno.serve(async (req: Request) => {
  const { headers, allowed } = cors(req);
  if (!allowed) return json({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, headers);
  try {
    const db = admin();
    const user = await authenticated(req, db);
    if (!user) return json({ error: "Sign in required" }, 401, headers);
    const config = stripeConfig();
    const { data: billing, error } = await db.from("studio_billing").select("status,period_end,livemode")
      .eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!config.enabled || !entitled(billing, config.live)) return json({ error: "Pro subscription required" }, 403, headers);
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "Request too large" }, 413, headers);
    let plan;
    try { plan = validatePlan(JSON.parse(raw).plan); }
    catch { return json({ error: "Invalid plan" }, 400, headers); }
    return json({ plan, ...calculate(plan) }, 200, headers);
  } catch { return json({ error: "Report request failed" }, 500, headers); }
});
