# Neighbourhood Help — staff access setup

**Last reviewed:** 23 December 2026. The operations portal does not have public staff registration. Role assignment must be performed by a trusted Supabase project owner, not from the portal or mobile app.

## Understanding the role table

`public.user_roles` is a mapping table. Each row represents one role assigned to one user; a person can have more than one role, such as `customer` and `helper`, without having multiple accounts. The `(user_id, role)` pair is unique, so granting the same role twice does not create a duplicate assignment. Check the live table before changing access because assignments can differ between environments.

## Available least-privilege roles

- `verification_reviewer`: inspect helper identity applications, open the uploaded NIN-card and optional supporting images through temporary private links, and make the final audited approve/reject decision.
- `support_agent`: access the permitted complaint/support queue and respond to cases.
- `operations_admin`: platform-wide operations, service/area administration and broader support access, including helper review. Assign only to a person trusted with platform-wide authority.

## Grant a role to an existing trusted account

1. Confirm the person has an existing Supabase Auth account and has verified their email.
2. Confirm the corresponding `public.users` row is active and not deleted.
3. Open Supabase Dashboard → SQL Editor for project `czfkfufhpigdxgaooaua` as the trusted database owner.
4. Replace `reviewer@example.com` with the exact email of the person approved to review NIN documents, then run:

```sql
insert into public.user_roles (user_id, role)
select u.id, 'verification_reviewer'::public.app_role
from public.users as u
join auth.users as a on a.id = u.id
where lower(a.email) = lower('reviewer@example.com')
  and u.status = 'active'::public.account_status
  and u.email_verified_at is not null
  and u.deleted_at is null
on conflict (user_id, role) do nothing
returning user_id, role;
```

Use `support_agent` for a support-only operator. Use `operations_admin` only for a trusted platform owner; do not grant it just to make the queue visible. If the query returns no rows, verify the account's email, verification and active profile state before retrying.

Never give a staff role to an account merely because it is the only account available. Confirm the intended email and role with the project owner first. Do not paste service-role keys or passwords into chat.

## Portal configuration and operation

The portal lives in `admin-web/`. Build with `npm run build` from that directory. Deploy the `dist/` directory to a protected staff-only static host and configure only:

- `VITE_SUPABASE_URL=https://czfkfufhpigdxgaooaua.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=<the project publishable key>`

Add the deployed origin to Supabase Auth redirect/site URL configuration. Never set the service-role key in a Vite/browser environment variable.

After deployment, sign in using the designated staff account. The backend rechecks staff roles on every protected operation; hiding navigation items is not a security boundary.

## Helper document review safety

The helper-verification-evidence bucket is private. The portal creates a temporary, application-scoped viewing link for uploaded pending images. The admin reviews the NIN-card image and optional supporting image, then records one audited application approve/reject decision. The images are reviewed together as part of the final application decision. The optional additional document is not a requirement for approval.


## Applicant identity entry (updated 18 December 2026)

Applicants do not type their NIN into the app. They upload a clear front image of the NIN card/slip. An additional supporting document image is optional. Both images remain private. The admin opens them through a short-lived reviewer link and makes one approve/reject decision for the application. No selfie or profile photo is required.
