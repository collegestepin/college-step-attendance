// Bulk invite College Step staff. Deploy as a Supabase Edge Function.
// Required secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
// RESEND_API_KEY, INVITE_FROM_EMAIL, APP_REDIRECT_URL.
// The caller must be signed in as an active manager/admin. No passwords are created or returned.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("INVITE_FROM_EMAIL");
  const redirectTo = Deno.env.get("APP_REDIRECT_URL");

  if (!url || !anonKey || !serviceKey || !resendKey || !from || !redirectTo) {
    return json(500, { error: "Required Edge Function secrets are missing." });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json(401, { error: "Sign in as the manager first." });

  const callerClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !callerData.user) return json(401, { error: "Invalid login session." });

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerProfile, error: profileError } = await admin
    .from("profiles")
    .select("role,is_active")
    .eq("id", callerData.user.id)
    .maybeSingle();

  if (profileError || !callerProfile ||
      !callerProfile.is_active ||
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
    if (!person.full_name?.trim() || !person.email?.trim() ||
        !person.designation?.trim()) {
      return json(400, { error: "Every staff record needs full_name, email and designation." });
    }
    const email = person.email.trim().toLowerCase();
    if (seen.has(email)) return json(400, { error: "Duplicate email in request: " + email });
    seen.add(email);
    if (!["Team Leader", "Telecaller"].includes(person.designation.trim())) {
      return json(400, { error: "Unsupported designation for " + email });
    }
  }

  const results: Array<{ email: string; status: string; message?: string }> = [];

  for (const person of staff) {
    const email = person.email.trim().toLowerCase();
    const fullName = person.full_name.trim();
    const designation = person.designation.trim();

    // Avoid silently overwriting or re-inviting an existing Auth account.
    const { data: usersPage, error: usersError } = await admin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (usersError) {
      results.push({ email, status: "failed", message: "Could not check existing Auth users." });
      continue;
    }
    const existing = usersPage.users.find((u) => u.email?.toLowerCase() === email);
    if (existing) {
      results.push({ email, status: "skipped", message: "Auth account already exists; no duplicate created." });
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
      // Do not delete the Auth user automatically; preserve auditability for manual recovery.
      results.push({ email, status: "failed", message: "Auth user created, but profile insert failed: " + insertError.message });
      continue;
    }

    const inviteUrl = linkData.properties.action_link;
    const mailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + resendKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "College Step Attendance – Set up your staff login",
        html: `<p>Hello ${fullName.replace(/[&<>"]/g, "")},</p>
<p>You have been invited to College Step Staff Attendance.</p>
<p><a href="${inviteUrl}">Accept invitation and set your password</a></p>
<p>If you were not expecting this invitation, please contact College Step management.</p>`,
      }),
    });

    if (!mailResponse.ok) {
      const detail = await mailResponse.text();
      results.push({ email, status: "profile_created_email_failed", message: detail.slice(0, 300) });
    } else {
      results.push({ email, status: "invited" });
    }
  }

  return json(200, {
    message: "Bulk invitation process completed. Review each result before retrying.",
    total: staff.length,
    results,
  });
});
