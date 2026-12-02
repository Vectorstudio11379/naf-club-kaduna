# Going live with Supabase

Until these steps are done, the staff portal runs in **demo mode**, with sample data saved in each visitor's browser.

## 1. Create the project (you)
1. Sign up at <https://supabase.com> and create a new project. Pick a region close to Nigeria, for example *West EU* or *Central EU*.
2. Click **Connect** at the top of the project dashboard, or open **Project Settings → API Keys**, and copy:
   - **Project URL**, for example `https://abcdxyz.supabase.co`
   - **Publishable key**, which starts with `sb_publishable_`. Older projects call this the **anon** key, which starts with `eyJ`. Either works.
   - Do **not** share or use the **secret** key (`sb_secret_…`) or the old `service_role` key.

## 2. Create the database
1. Open **SQL Editor → New query**.
2. Paste the whole of [`schema.sql`](schema.sql) and press **Run**.

This creates the tables and the access rules, and loads the 4 room types, 24 rooms and the menu. The rates are placeholders and are hidden from the website until a manager publishes them.

## 3. Connect the site
Put the two values into [`assets/config.js`](../assets/config.js):

```js
window.NAFCLUB_CONFIG = {
  supabaseUrl: 'https://abcdxyz.supabase.co',
  supabaseAnonKey: 'sb_publishable_…',
};
```

The publishable key is meant to be public. What anyone can read or change is controlled by the rules in `schema.sql`. For example, the public website can only read *published* room rates.

## 4. Make the first manager
1. Open the portal (`portal.html`), choose **Request access**, and sign up with your email.
2. Click the confirmation link Supabase emails you.
3. In **SQL Editor**, run (with your email):
   ```sql
   update public.staff set role = 'Manager', active = true where email = 'you@example.com';
   ```
4. Sign in. From now on, approve other staff on the portal's **Staff** page.

## 5. Publish real prices
In the portal, go to **Prices**, enter each room's real nightly rate, switch on **On website**, and press **Save**. The Rooms page shows the published rate straight away. Menu prices are edited on the same page.

## Who can do what

| | Front desk | Restaurant | Manager |
|---|---|---|---|
| Reservations, check-in/out, rooms | ✓ | | ✓ |
| Orders, menu availability | | ✓ | ✓ |
| Change room rates & menu prices | | | ✓ |
| Payments | rooms & conference | restaurant | all |
| Revenue reports & PDF | | | ✓ |
| Approve staff | | | ✓ |

These rules are enforced by the database itself, not just hidden in the portal.

## Moving to Hostinger later
The portal only talks to the database through [`assets/data.js`](../assets/data.js). To move to Hostinger (PHP + MySQL), keep the same table design from `schema.sql`, build a small PHP API on the hosting account, and write a third `hostingerStore()` in `data.js` with the same functions. The portal screens stay unchanged.

## Troubleshooting: the portal shows no rooms or prices
Run this in **SQL Editor**. It shows how much starting data is in the database and every staff account with its role:

```sql
select
  (select count(*) from public.room_types) as room_types,
  (select count(*) from public.rooms)      as rooms,
  (select count(*) from public.menu_items) as menu_items,
  (select string_agg(email || ' → ' || coalesce(role, 'no role') || case when active then ' (active)' else ' (NOT active)' end, ', ')
     from public.staff) as staff_accounts;
```

- **room_types, rooms or menu_items is 0:** the starting data wasn't loaded. Run `schema.sql` again. It is safe to re-run.
- **Your email is missing, shows "no role", or shows "NOT active":** run
  `update public.staff set role = 'Manager', active = true where email = 'your@email.com';`
  then sign out of the portal and sign in again.
- **Website still says "Rates on request":** that's expected until a manager opens **Prices**, switches on **On website** for a room, and presses **Save**.
