# Bulk staff invitations (College Step Attendance)

This Edge Function creates up to 14 employee Auth accounts, creates matching
`public.profiles` rows using the Auth-generated UUID, and emails each employee
a one-time invitation link so they can set their own password.

## Safety
- Requires an authenticated, active `manager` or `admin` caller.
- Never accepts or stores staff passwords.
- Does not change the existing Admin or C. Thilaga Manager records.
- Skips an email if an Auth account with that email already exists.
- Creates profiles with role `employee`; designation is `Team Leader` or `Telecaller`.
- Does not delete an Auth user if profile creation or email delivery fails. Review the
  returned per-email status before retrying.
- Do not expose `SUPABASE_SERVICE_ROLE_KEY` or `RESEND_API_KEY` in the browser,
  GitHub Pages, CSV, or chat.

## Required Supabase Edge Function secrets

Set these in Supabase Dashboard → Edge Functions → Secrets:

- `SUPABASE_URL`: project URL
- `SUPABASE_ANON_KEY`: project publishable/anon key
- `SUPABASE_SERVICE_ROLE_KEY`: service role secret (server-side only)
- `RESEND_API_KEY`: Resend API key
- `INVITE_FROM_EMAIL`: sender address verified in Resend, e.g. a verified address on your domain
- `APP_REDIRECT_URL`: deployed Attendance app URL, e.g.
  `https://collegestepin.github.io/college-step-attendance/`

Resend must have a verified sending domain/address. Supabase's default email
service is not used by this function, avoiding its low default email quota.

## Deploy

Deploy the folder `supabase/functions/bulk-invite-staff` as the Edge Function
named `bulk-invite-staff`. Keep JWT verification enabled (the default).
The function must only be called with a valid signed-in manager/admin session.

## Request body

Send a POST request to the deployed function with the manager's access token in
the Authorization header and JSON body:

```json
{
  "staff": [
    {
      "full_name": "Staff Full Name",
      "email": "staff@example.com",
      "designation": "Team Leader"
    },
    {
      "full_name": "Another Staff",
      "email": "another@example.com",
      "designation": "Telecaller"
    }
  ]
}
```

Use the exact 14 employee rows from the approved College Step staff sheet.
Do not include C. Thilaga or the existing Admin account.

## Before running

1. Confirm manager login works, because the function requires a manager/admin session.
2. Verify the Resend sender domain and set all secrets.
3. Deploy the function.
4. Test with one staff account first and confirm the invitation arrives.
5. Only then submit the remaining staff list. Do not blindly retry any row marked
   `profile_created_email_failed`; the Auth user/profile may already exist.
6. Check Authentication → Users and Table Editor → profiles. Each invited employee
   should have matching Auth UID and profile ID.

The function returns one status per email: `invited`, `skipped`, `failed`, or
`profile_created_email_failed`.
