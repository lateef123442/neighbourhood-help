# First operations-admin account

The admin portal does not have public registration. Every staff member must first have a normal Supabase Auth account, a matching active row in public.users, and an authorised role in public.user_roles.

## Assign the platform owner

1. Create or confirm the owner's account through the normal Supabase Auth email/password flow.
2. In the Supabase Dashboard, open the SQL Editor for project czfkfufhpigdxgaooaua.
3. Replace the example email below with the exact email address of the account that is meant to administer Neighbourhood Help.
4. Run this statement as the trusted database owner:

    insert into public.user_roles (user_id, role)
    select u.id, 'operations_admin'
    from public.users as u
    join auth.users as a on a.id = u.id
    where lower(a.email) = lower('owner@example.com')
      and u.status = 'active'
      and u.deleted_at is null
    on conflict (user_id, role) do nothing
    returning user_id, role;

The query returns the account ID and role when it inserts a new grant. If it returns no rows, verify that the email exists in auth.users and that the matching public.users record is active and not deleted.

## Add specialist staff

Use the same pattern with one of these roles for staff who need narrower permissions:

- verification_reviewer — helper application manual NIN and contact review.
- support_agent — complaint inbox, case claiming, customer replies and resolution.

Only assign operations_admin to a person trusted with platform-wide access. The role table supports multiple roles per account. Never expose role assignment in a public browser form.

## Portal access

Deploy/open the admin website, sign in using the staff account's Supabase email and password, then refresh the portal. The portal checks the role on the server for every protected action; hiding a navigation item is not the security boundary.

## Important

Do not paste a Supabase service-role key into the browser, Vercel public environment variables, or a mobile app. Role grants must be performed by a trusted project owner in the Supabase Dashboard or another private administrative environment. Do not delete a user directly from the database to handle a complaint; use the existing audited privacy/deletion workflow.
