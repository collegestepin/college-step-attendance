// Securely set the existing College Step Manager password.
// Invoke only while signed in as an active College Step admin.
// Target is intentionally fixed to the existing Manager account.
// Required Edge Function secrets:
//   COLLEGE_STEP_PUBLISHABLE_KEY
//   COLLEGE_STEP_SECRET_KEY
// SUPABASE_URL is provided by the Supabase Edge Runtime.
// Never put the secret key in browser code or GitHub Pages.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = "https://collegestepin.github.io";
const managerId = "1323e2ba-8e00-4957-8797-99da7243133d";
const managerEmail = "thilagacollege55@gmail.com";

const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (origin && origin !== allowedOrigin) {
    return new Response("Origin not allowed", { status: 403 });
  }
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("COLLEGE_STEP_PUBLISHABLE_KEY");
  const secretKey = Deno.env.get("COLLEGE_STEP_SECRET_KEY");
  if (!url || !publishableKey || !secretKey) {
    return json(500, { error: "Required Supabase Edge Function secrets are missing." });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "Sign in with the College Step admin account first." });

  const caller = createClient(url, publishableKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || !callerData.user) {
    return json(401, { error: "Admin login session is invalid." });
  }

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("role,is_active")
    .eq("id", callerData.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.is_active !== true || profile.role !== "admin") {
    return json(403, { error: "Only an active College Step admin can set this Manager password." });
  }

  let body: { password?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Request body must be valid JSON." });
  }
  if (typeof body.password !== "string" || body.password.length < 10 || body.password.length > 128) {
    return json(400, { error: "Password must be 10 to 128 characters." });
  }

  const { data: target, error: targetError } = await admin.auth.admin.getUserById(managerId);
  if (targetError || !target.user || target.user.email?.toLowerCase() !== managerEmail) {
    return json(404, { error: "The expected Manager account was not found; no password was changed." });
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(managerId, {
    password: body.password,
  });
  if (updateError) {
    return json(500, { error: "Supabase could not update the Manager password." });
  }

  return json(200, {
    success: true,
    message: "Manager password updated. Sign in with the Manager email and the new password.",
  });
});
