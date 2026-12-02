-- =====================================================================
--  FIX: saving a room rate failed with
--       record "new" has no field "price"
--  Cause: one shared function logs price changes for both room_types
--  (column "rate") and menu_items (column "price"), and it referred to
--  both columns in a single IF, so a room save tried to read "price".
--  Fix: check the table first, then only touch that table's column.
--
--  Run once in Supabase → SQL Editor → New query → paste → Run.
--  Safe to re-run. (schema.sql already contains this corrected version.)
-- =====================================================================
create or replace function public.log_price_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := (select coalesce(nullif(full_name, ''), email) from public.staff where user_id = auth.uid());
begin
  if tg_table_name = 'room_types' then
    if new.rate is distinct from old.rate then
      insert into public.price_history (item, kind, old_price, new_price, changed_by)
      values (new.name, 'Room rate', old.rate, new.rate, who);
    end if;
  elsif tg_table_name = 'menu_items' then
    if new.price is distinct from old.price then
      insert into public.price_history (item, kind, old_price, new_price, changed_by)
      values (new.name, 'Menu', old.price, new.price, who);
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
