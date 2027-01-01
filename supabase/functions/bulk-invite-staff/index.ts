// College Step bulk staff invitation Edge Function.
// Required custom secrets: COLLEGE_STEP_PUBLISHABLE_KEY, COLLEGE_STEP_SECRET_KEY,
// RESEND_API_KEY, INVITE_FROM_EMAIL, APP_REDIRECT_URL.
// SUPABASE_URL is supplied by the Supabase Edge Runtime.
// Never put COLLEGE_STEP_SECRET_KEY in browser code or GitHub Pages.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigin = "https://collegestepin.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

type StaffInput = {
  full_name: string;
  email: string;
  designation: string;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);

const validEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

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
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("INVITE_FROM_EMAIL");
  const redirectTo = Deno.env.get("APP_REDIRECT_URL");

  if (!url || !publishableKey || !secretKey || !resendKey || !from || !redirectTo) {
    return json(500, { error: "Required Edge Function secrets are missing." });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "Sign in as the manager first." });

  const callerClient = createClient(url, publishableKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !callerData.user) {
    return json(401, { error: "Invalid login session." });
  }

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerProfile, error: profileError } = await admin
    .from("profiles")
    .select("role,is_active")
    .eq("id", callerData.user.id)
    .maybeSingle();

  if (profileError || !callerProfile || callerProfile.is_active !== true ||
      !["manager", "admin"].includes(callerProfile.role)) {
    return json(403, { error: "Only an active manager or admin can invite staff." });
  }

  let payload: { staff?: StaffInput[] };
  try {
    payload = await req.json();
  } catch {
    return json(400, { error: "Request body must be valid JSON." });
  }

  const staff = payload.staff;
  if (!Array.isArray(staff) || staff.length < 1 || staff.length > 14) {
    return json(400, { error: "Provide 1 to 14 staff records." });
  }

  const seen = new Set<string>();
  for (const person of staff) {
    if (!person || typeof person.full_name !== "string" ||
        typeof person.email !== "string" || typeof person.designation !== "string") {
      return json(400, { error: "Each staff record needs full_name, email and designation." });
    }
    const email = person.email.trim().toLowerCase();
    if (!person.full_name.trim() || !validEmail(email) ||
        !["Team Leader", "Telecaller"].includes(person.designation.trim())) {
      return json(400, { error: "Invalid name, email or designation for a staff record." });
    }
    if (seen.has(email)) return json(400, { error: "Duplicate email in request: " + email });
    seen.add(email);
  }

  // Read the current Auth user pages once, rather than repeating the same lookup for each staff member.
  const existingUsers = new Map<string, string>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return json(500, { error: "Could not check existing Auth users." });
    for (const user of data.users) {
      if (user.email) existingUsers.set(user.email.toLowerCase(), user.id);
    }
    if (data.users.length < 1000) break;
  }

  const results: Array<{ email: string; status: string; message?: string }> = [];

  for (const person of staff) {
    const email = person.email.trim().toLowerCase();
    const fullName = person.full_name.trim();
    const designation = person.designation.trim();

    if (existingUsers.has(email)) {
      results.push({
        email,
        status: "skipped_existing_auth_user",
        message: "An Auth account already exists. No account, profile or email was changed.",
      });
      continue;
    }

    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "invite",
      email,
      options: {
        data: { full_name: fullName, designation },
        redirectTo,
      },
    });

    if (linkError || !linkData?.user?.id || !linkData.properties?.action_link) {
      results.push({ email, status: "failed", message: linkError?.message || "Could not generate invitation." });
      continue;
    }

    const uid = linkData.user.id;
    const { error: insertError } = await admin.from("profiles").insert({
      id: uid,
      full_name: fullName,
      email,
      role: "employee",
      designation,
      active: true,
      is_active: true,
    });

    if (insertError) {
      results.push({
        email,
        status: "auth_created_profile_failed",
        message: "Auth account was created but profile insert failed. Do not retry blindly; reconcile this account first.",
      });
      continue;
    }

    const inviteUrl = linkData.properties.action_link;
    const safeName = escapeHtml(fullName);
    const safeUrl = escapeHtml(inviteUrl);
    let mailResponse: Response;
    try {
      mailResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + resendKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [email],
          subject: "College Step Attendance – Set up your staff login",
          html: `<p>Hello ${safeName},</p>
<p>You have been invited to College Step Staff Attendance.</p>
<p><a href="${safeUrl}">Accept invitation and set your password</a></p>
<p>If you were not expecting this invitation, please contact College Step management.</p>`,
        }),
      });
    } catch {
      results.push({
        email,
        status: "profile_created_email_failed",
        message: "Auth account and profile were created, but the email request failed. Resolve manually before retrying.",
      });
      continue;
    }

    if (!mailResponse.ok) {
      results.push({
        email,
        status: "profile_created_email_failed",
        message: "Auth account and profile were created, but Resend rejected the email. Check Resend sender configuration before retrying.",
      });
    } else {
      results.push({ email, status: "invited" });
    }
  }

  return json(200, {
    message: "Invitation process finished. Review every result before any retry.",
    total: staff.length,
    results,
  });
});
