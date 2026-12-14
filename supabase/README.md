# Going live with Supabase

> **Retired (December 2026).** The site now runs on its own API and MySQL database on Hostinger: see [`api/README.md`](../api/README.md). This folder is kept for reference, for the one-time data export (`export_for_hostinger.sql`), and as a rollback.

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

## 6. Switch on the website assistant (AI chat)
The chat button on every page answers visitors' questions about rooms, rates and facilities. Each visitor can ask **4 questions per 24 hours**; the quick links in the chat are always free and reply instantly with a short message and a button to the right page. The AI key lives only on Supabase, never in the website.

1. **Get a Gemini API key:** sign in at [aistudio.google.com](https://aistudio.google.com) with a Google account, click **Get API key → Create API key**, and copy it.
2. **Create the limit table:** in **SQL Editor**, paste all of [`chatbot.sql`](chatbot.sql) and click **Run**.
3. **Add the key:** go to **Edge Functions → Secrets**, add a secret named `GEMINI_API_KEY` and paste your key as the value.
4. **Create the function:** go to **Edge Functions → Deploy a new function → Via Editor**. Name it exactly `naf-chat`, replace the sample code with all of [`functions/naf-chat/index.ts`](functions/naf-chat/index.ts), and click **Deploy**.
5. **Let the website call it:** open the `naf-chat` function → **Details**, switch **off** "Enforce JWT verification" (or "Verify JWT"), and save. The function does its own checks and the question limit.

Refresh the website and ask the assistant a question. If it says it can't answer right now, open the function's **Logs** tab to see why (usually a missing or mistyped key, or the key's free quota has run out).

Optional secrets to change the rules: `GEMINI_MODEL` (default `gemini-3.8-flash`), `CHAT_LIMIT` (questions per visitor, default 4), `CHAT_WINDOW_HOURS` (default 24), `CHAT_IP_LIMIT` (questions per network address, default 40 — stops people getting around the limit by clearing their browser), and `CHAT_ALLOWED_ORIGINS` (nafclubkd.com and the GitHub Pages address are already allowed; set this only to change that list).

The assistant uses Google Gemini (3.8 Flash) and only answers from the club facts written into the function and the live room rates from **Prices**. To change what it knows (for example check-in times), edit the `FACTS` text in the function and deploy again.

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
