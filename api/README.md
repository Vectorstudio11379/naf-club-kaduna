# NAF Club Kaduna — API and database (Hostinger)

The staff portal, the live room rates on the website and the chat assistant all run on the club's own
API (`api/index.php`, PHP 8.3) and a MySQL database on the same Hostinger plan as nafclubkd.com.
Supabase is no longer used; `supabase/` is kept only for reference and rollback.

## Pieces

| File | What it does |
|---|---|
| `api/index.php` | Every action: sign-in, load, bookings, orders, payments, prices, staff, reports, settings, public rates, chat |
| `api/private/lib.php` | Database connection, sessions, role checks, rolling limits |
| `api/private/chat.php` | The website assistant (Google Gemini) and the club `CHAT_FACTS` it answers from |
| `api/private/schema.sql` | The tables |
| `api/private/config.php` | Database password and secret. **Never in git**; created on the server only |
| `api/private/.htaccess` | Blocks the whole `private` folder from browsers |
| `tools/db_setup.php` | Create tables, seed, make a manager, reset a password (command line) |
| `tools/import_supabase.php` | One-time copy of the old Supabase data |

Database: `u135802025_nafclub` (user `u135802025_nafapp`), Hostinger → Websites → nafclubkd.com → Databases.
Manage it in hPanel with **phpMyAdmin**. Hostinger's daily backups include it.

## Security model

- Staff passwords are stored as bcrypt hashes. Sign-in sets an HttpOnly, Secure, SameSite=Lax cookie that
  lasts 30 days; the session lives in the `sessions` table (only its SHA-256 is stored).
- Every staff action re-reads the user's role from the database, so switching someone off in **Staff**
  signs them out at once.
- Staff actions must be POSTs carrying the header `X-NAF: 1`. Other websites can't send it (no CORS is
  granted), which blocks cross-site request forgery.
- Role rules (same as before): front desk = reservations, rooms, non-restaurant payments; restaurant =
  orders, menu on/off, restaurant payments; manager = everything, prices, reports, staff, settings.
- Sign-in: 20 failed attempts per address per 15 minutes. Sign-up: 5 per address per hour.
- Chat: 4 questions per visitor per 24 hours, 40 per network address; only the club's own pages may call it.
- The Gemini key is saved by a manager in **Staff → Website assistant**, stored in the `settings` table,
  and never sent back to any browser.

## Common jobs

Run from this folder on a computer whose IP is allowed under Hostinger → Databases → **Remote MySQL**,
with `NAF_DB_HOST=srv1699.hstgr.io` set (or `api/private/config.local.php`, also never in git):

```
php tools/db_setup.php --manager someone@example.com    # make an approved Manager
php tools/db_setup.php --password someone@example.com   # set a new password
```

Remove your IP from Remote MySQL again when you are done.

## Deploying

Upload the site files plus `api/` (with `api/private/config.php`) to `public_html`. Do not upload `tools/`,
`supabase/`, `.git` or `api/private/config.local.php`. Raise the `?v=` number on any changed CSS or JS file.
