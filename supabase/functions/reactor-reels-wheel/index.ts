import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Outcome = "double" | "half" | "lose" | "safe";
function randomUnit(): number {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return bytes[0] / 4294967296;
}
function pickOutcome(): Outcome {
  const roll = randomUnit() * 100;
  if (roll < 25) return "double";
  if (roll < 55) return "half";
  if (roll < 95) return "lose";
  return "safe";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("Server configuration incomplete");

    const authClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
    const { data: { user }, error: authError } = await authClient.auth.getUser(authorization.slice(7));
    if (authError || !user) return json({ error: "Invalid session" }, 401);

    const body = await req.json();
    const action = String(body?.action ?? "");
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    if (action === "prepare") {
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid requestId is required" }, 400);
      }
      const outcome = pickOutcome();
      const { data, error } = await admin.rpc("prepare_reactor_reels_wheel", {
        p_user_id: user.id,
        p_request_id: requestId,
        p_outcome: outcome,
      });
      if (error) return json({ error: error.message }, 409);
      return json(data);
    }

    if (action === "claim") {
      const requestId = String(body?.requestId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
        return json({ error: "A valid requestId is required" }, 400);
      }
      const { data, error } = await admin.rpc("claim_reactor_reels_wheel", {
        p_user_id: user.id,
        p_request_id: requestId,
      });
      if (error) return json({ error: error.message }, 409);
      return json(data);
    }

    if (action === "forfeit") {
      const { data, error } = await admin.rpc("forfeit_reactor_reels_wheel", {
        p_user_id: user.id,
      });
      if (error) return json({ error: error.message }, 409);
      return json({ forfeited: data === true });
    }

    return json({ error: "Unknown Risk Wheel action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error";
    return json({ error: message }, 400);
  }
});
