-- =====================================================================
--  One-time export: copy everything from Supabase to the Hostinger database.
--  Supabase → SQL Editor → New query → paste → Run.
--  The result is ONE cell of JSON. Click it, copy it, and save it as
--      Downloads\nafclubkd-private\supabase-export.json
--  (that folder is not in git and is never uploaded to the website).
--  Then run:   php tools/import_supabase.php
--
--  Staff keep their passwords: the export holds the password HASHES (not the passwords),
--  which the new sign-in accepts. Treat the file as confidential and delete it after the import.
-- =====================================================================
select json_build_object(
  'staff', (select coalesce(json_agg(json_build_object(
              'email', s.email, 'full_name', s.full_name, 'role', s.role, 'active', s.active, 'created_at', s.created_at,
              'password_hash', u.encrypted_password)), '[]')
            from public.staff s join auth.users u on u.id = s.user_id),
  'room_types', (select coalesce(json_agg(t), '[]') from public.room_types t),
  'rooms', (select coalesce(json_agg(r), '[]') from public.rooms r),
  'menu_items', (select coalesce(json_agg(m), '[]') from public.menu_items m),
  'reservations', (select coalesce(json_agg(x), '[]') from public.reservations x),
  'orders', (select coalesce(json_agg(o), '[]') from public.orders o),
  'payments', (select coalesce(json_agg(p), '[]') from public.payments p),
  'price_history', (select coalesce(json_agg(h), '[]') from public.price_history h)
) as export;
