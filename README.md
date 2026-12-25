# College Step Staff Attendance

Standalone PWA for College Step staff attendance. It is separate from the College Step CRM.

## Configuration
- Supabase project: college-step-attendance (Mumbai, India)
- Project URL: https://xxssvurftomhwxtmwgrh.supabase.co
- Office: 2nd Floor, Om D, Murugan complex, 53/2, Nehru St, Sub Line, Erode Fort, Erode, Tamil Nadu 638001, India
- Office coordinates: 11.3447446, 77.7218251
- GPS radius: 100 metres
- On time through 10:00 AM; late after 10:00 AM
- Time zone: Asia/Kolkata
- Private attendance-selfies storage bucket created

## Before live use
Create 15 employee Auth accounts and one manager Auth account, then insert matching profiles rows. Deploy this folder to HTTPS, configure the deployed URL in Supabase Auth URL settings, and test all permissions and device flows. The current starter includes selfie check-in/out, GPS validation, a manager daily dashboard, selfie links and CSV export. Leave approvals and audited manager corrections are not yet implemented.

## Security
Only the Supabase publishable key is included. Never expose a service-role/secret key. Tables have RLS enabled; the selfie bucket is private. Assign the manager role only to the authorized manager account.

## Free-plan caveat
Free-tier limits can change and projects may pause when inactive. Lifetime-free hosting cannot be guaranteed. Define a selfie retention period before production.

## Privacy
Inform employees that selfies and location are collected for attendance. This app does not perform biometric face recognition.