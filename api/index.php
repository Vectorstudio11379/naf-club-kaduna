<?php
/* NAF Club Kaduna — API for the staff portal, live room rates and the website assistant.
   Every call is  /api/?a=<action>.  Staff actions need a signed-in, approved account, and each one
   checks the caller's role here, so the rules hold even if someone bypasses the portal screens.

     public : rates (GET), chat (POST, from the website's own pages only)
     staff  : session, signin, signup, signout, load, save*, report, ...  (POST with header X-NAF: 1)
*/
declare(strict_types=1);
require __DIR__ . '/private/lib.php';
require __DIR__ . '/private/chat.php';

$action = is_string($_GET['a'] ?? null) ? $_GET['a'] : '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
  /* ---------- public ---------- */
  if ($action === 'rates') {
    header('Access-Control-Allow-Origin: *');
    header('Cache-Control: public, max-age=60');
    $r = rows('select name, rate from room_types where published = 1 order by sort');
    out(200, array_map(fn($t) => ['name' => $t['name'], 'rate' => (float)$t['rate']], $r));
  }
  if ($action === 'chat') chat_endpoint($method);   // handles its own CORS and exits

  /* ---------- staff: same-site requests only ----------
     The custom header can't be sent by another website without a CORS preflight, which this API
     never approves, so a page elsewhere can't use a signed-in staff member's cookie. */
  if ($method !== 'POST' || ($_SERVER['HTTP_X_NAF'] ?? '') !== '1') fail(400, 'Bad request');
  $b = body();
  $fn = 'act_' . preg_replace('/[^a-zA-Z]/', '', $action);
  if (!function_exists($fn)) fail(404, 'Unknown action');
  out(200, $fn($b));
} catch (ApiError $e) {
  out($e->status, ['error' => $e->getMessage()]);
} catch (PDOException $e) {
  error_log('NAF API database error: ' . $e->getMessage());
  $msg = str_contains($e->getMessage(), 'foreign key') ? 'That record is linked to something that no longer exists.' : 'Database error. Please try again.';
  out(500, ['error' => $msg]);
} catch (Throwable $e) {
  error_log('NAF API error: ' . $e->getMessage());
  out(500, ['error' => 'Server error. Please try again.']);
}

/* =====================================================================
   shapes sent to the portal (same as the portal's own objects)
   ===================================================================== */
function o_type(array $r): array { return ['id' => (int)$r['id'], 'name' => $r['name'], 'floor' => (int)$r['floor'], 'rate' => (float)$r['rate'], 'published' => (bool)$r['published'], 'sort' => (int)$r['sort'], 'updatedAt' => date('c', strtotime($r['updated_at']))]; }
function o_room(array $r): array { return ['no' => $r['no'], 'typeId' => (int)$r['type_id'], 'status' => $r['status']]; }
function o_menu(array $r): array { return ['id' => (int)$r['id'], 'name' => $r['name'], 'cat' => $r['category'], 'price' => (float)$r['price'], 'available' => (bool)$r['available'], 'sort' => (int)$r['sort']]; }
function o_res(array $r): array {
  return ['id' => (int)$r['id'], 'guest' => $r['guest'], 'phone' => $r['phone'] ?? '', 'typeId' => (int)$r['type_id'], 'unit' => $r['room_no'] ?? '',
    'checkIn' => $r['check_in'], 'checkOut' => $r['check_out'], 'guests' => (int)$r['guests'], 'status' => $r['status'], 'source' => $r['source'],
    'amount' => (float)$r['amount'], 'notes' => $r['notes'] ?? ''];
}
function o_ord(array $r): array {
  $t = strtotime($r['created_at']);
  return ['id' => (int)$r['id'], 'where' => $r['location'], 'items' => json_decode($r['items'], true) ?: [], 'status' => $r['status'],
    'total' => (float)$r['total'], 'time' => date('H:i', $t), 'date' => date('Y-m-d', $t)];
}
function o_pay(array $r): array {
  return ['id' => (int)$r['id'], 'date' => $r['paid_on'], 'guest' => $r['payer'], 'dept' => $r['dept'], 'method' => $r['method'], 'amount' => (float)$r['amount'],
    'reservationId' => $r['reservation_id'] === null ? null : (int)$r['reservation_id'], 'orderId' => $r['order_id'] === null ? null : (int)$r['order_id']];
}
function o_staff(array $r): array { return ['userId' => (string)$r['id'], 'email' => $r['email'], 'name' => $r['full_name'], 'role' => $r['role'], 'active' => (bool)$r['active']]; }

/** payments a role may see or record: front desk everything but the restaurant, restaurant only its own */
function dept_ok(string $role, string $dept): bool { return $role === 'Manager' || ($role === 'Front desk' ? $dept !== 'Restaurant' : $dept === 'Restaurant'); }
function dept_sql(string $role): string { return $role === 'Manager' ? '1' : ($role === 'Front desk' ? "dept <> 'Restaurant'" : "dept = 'Restaurant'"); }
function who(): string { $m = me(); return $m ? ($m['full_name'] ?: $m['email']) : ''; }

/* =====================================================================
   sign-in
   ===================================================================== */
function act_session(array $b): ?array {
  $m = me();
  if (!$m) return null;
  return ['userId' => (string)$m['id'], 'email' => $m['email'], 'name' => $m['full_name'] ?: $m['email'], 'role' => my_role(), 'active' => (bool)my_role()];
}

function act_signin(array $b): array {
  $email = mb_strtolower(str_in($b, 'email', 190));
  $pw = is_string($b['password'] ?? null) ? $b['password'] : '';
  $ipKey = 'login:' . h(client_ip());
  if (limit_take($ipKey, 20, 15) < 0) fail(429, 'Too many sign-in attempts. Please wait 15 minutes and try again.');
  $s = row('select id, password_hash from staff where email = ?', [$email]);
  // Accepts PHP hashes and the bcrypt hashes copied from the old Supabase accounts ($2a$…)
  if (!$s || !password_verify($pw, $s['password_hash'])) fail(401, 'Invalid login credentials');
  limit_refund($ipKey);
  if (password_needs_rehash($s['password_hash'], PASSWORD_DEFAULT)) q('update staff set password_hash = ? where id = ?', [password_hash($pw, PASSWORD_DEFAULT), $s['id']]);
  q('update staff set last_login = now() where id = ?', [$s['id']]);
  start_session((int)$s['id']);
  return ['ok' => true];
}

function act_signup(array $b): array {
  $name = str_in($b, 'name', 120);
  $email = mb_strtolower(str_in($b, 'email', 190));
  $pw = is_string($b['password'] ?? null) ? $b['password'] : '';
  if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail(400, 'Enter a valid email address.');
  if (strlen($pw) < 8 || strlen($pw) > 200) fail(400, 'Use a password of at least 8 characters.');
  if (limit_take('signup:' . h(client_ip()), 5, 60) < 0) fail(429, 'Too many requests from this connection. Please try again in an hour.');
  if (val('select 1 from staff where email = ?', [$email])) fail(409, 'An account with this email already exists. Sign in instead, or ask a manager to approve it.');
  q('insert into staff (email, full_name, password_hash) values (?, ?, ?)', [$email, $name, password_hash($pw, PASSWORD_DEFAULT)]);
  return ['message' => "Your request is in. A manager will approve your access and choose your role, then you can sign in as $email."];
}

function act_signout(array $b): array { end_session(); return ['ok' => true]; }

/* =====================================================================
   everyday data
   ===================================================================== */
function act_load(array $b): array {
  $role = need();
  $T = date('Y-m-d');
  $S = [
    'types' => array_map('o_type', rows('select * from room_types order by sort, id')),
    'rooms' => array_map('o_room', rows('select * from rooms order by no')),
    'menu' => array_map('o_menu', rows('select * from menu_items order by sort, id')),
    'reservations' => [], 'orders' => [], 'payments' => [], 'staff' => [], 'priceLog' => [], 'loadErrors' => [],
  ];
  if ($role !== 'Restaurant') {
    $S['reservations'] = array_map('o_res', rows("select * from reservations where check_out >= ? or status in ('pending','confirmed','checked-in')
      order by check_in desc limit 500", [date('Y-m-d', strtotime("$T -60 days"))]));
  }
  if ($role !== 'Front desk') {
    $S['orders'] = array_map('o_ord', rows("select * from orders where created_at >= ? or status <> 'paid' order by created_at desc limit 300",
      [date('Y-m-d', strtotime("$T -1 day"))]));
  }
  $S['payments'] = array_map('o_pay', rows('select * from payments where paid_on >= ? and ' . dept_sql($role) . ' order by id desc limit 1000',
    [date('Y-m-d', strtotime("$T -8 days"))]));
  return $S;
}

function act_saveReservation(array $b): array {
  need('Front desk', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $typeId = int_in($b, 'typeId', 1);
  if (!val('select 1 from room_types where id = ?', [$typeId])) fail(400, 'Unknown room type');
  $room = str_in($b, 'unit', 10, false) ?: null;
  if ($room !== null && !val('select 1 from rooms where no = ?', [$room])) fail(400, 'Unknown room number');
  $in = date_in($b, 'checkIn'); $outD = date_in($b, 'checkOut');
  if ($outD <= $in) fail(400, 'Check-out must be after check-in.');
  $vals = [str_in($b, 'guest', 120), str_in($b, 'phone', 40, false) ?: null, $typeId, $room, $in, $outD, int_in($b, 'guests', 1, 50),
    one_of($b, 'status', ['pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled']), str_in($b, 'source', 30, false) ?: 'Phone',
    num_in($b, 'amount', 0, 1e10), str_in($b, 'notes', 2000, false) ?: null];
  if ($id) {
    if (!val('select 1 from reservations where id = ?', [$id])) fail(404, 'Reservation not found');
    q('update reservations set guest=?, phone=?, type_id=?, room_no=?, check_in=?, check_out=?, guests=?, status=?, source=?, amount=?, notes=? where id=?', [...$vals, $id]);
  } else {
    q('insert into reservations (guest, phone, type_id, room_no, check_in, check_out, guests, status, source, amount, notes, created_by) values (?,?,?,?,?,?,?,?,?,?,?,?)', [...$vals, me()['id']]);
    $id = (int)db()->lastInsertId();
  }
  return o_res(row('select * from reservations where id = ?', [$id]));
}

function act_saveRoom(array $b): array {
  need('Front desk', 'Manager');
  $no = str_in($b, 'no', 10);
  $st = one_of($b, 'status', ['available', 'occupied', 'cleaning', 'maintenance']);
  if (!q('update rooms set status = ? where no = ?', [$st, $no])->rowCount() && !val('select 1 from rooms where no = ?', [$no])) fail(404, 'Room not found');
  return ['no' => $no, 'status' => $st];
}

function act_saveOrder(array $b): array {
  need('Restaurant', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $items = $b['items'] ?? null;
  if (!is_array($items) || !$items || count($items) > 100) fail(400, 'Add at least one dish');
  $clean = []; $total = 0.0;
  foreach ($items as $it) {
    if (!is_array($it)) fail(400, 'Bad order item');
    $line = ['name' => str_in($it, 'name', 120), 'qty' => int_in($it, 'qty', 1, 999), 'price' => num_in($it, 'price', 0, 1e9)];
    $total += $line['qty'] * $line['price']; $clean[] = $line;
  }
  $vals = [str_in($b, 'where', 60), json_encode($clean, JSON_UNESCAPED_UNICODE), $total, one_of($b, 'status', ['new', 'preparing', 'served', 'paid'])];
  if ($id) {
    if (!val('select 1 from orders where id = ?', [$id])) fail(404, 'Order not found');
    q('update orders set location=?, items=?, total=?, status=? where id=?', [...$vals, $id]);
  } else {
    q('insert into orders (location, items, total, status, created_by) values (?,?,?,?,?)', [...$vals, me()['id']]);
    $id = (int)db()->lastInsertId();
  }
  return o_ord(row('select * from orders where id = ?', [$id]));
}

function act_addPayment(array $b): array {
  $role = need();
  $dept = one_of($b, 'dept', ['Accommodation', 'Restaurant', 'Conference', 'Other']);
  if (!dept_ok($role, $dept)) fail(403, 'Your role cannot record payments for this department.');
  $resId = !empty($b['reservationId']) ? int_in($b, 'reservationId', 1) : null;
  $ordId = !empty($b['orderId']) ? int_in($b, 'orderId', 1) : null;
  $date = !empty($b['date']) ? date_in($b, 'date') : date('Y-m-d');
  q('insert into payments (paid_on, payer, dept, method, amount, reservation_id, order_id, created_by) values (?,?,?,?,?,?,?,?)',
    [$date, str_in($b, 'guest', 120), $dept, one_of($b, 'method', ['Cash', 'POS', 'Transfer']), num_in($b, 'amount', 0.01, 1e10), $resId, $ordId, me()['id']]);
  return o_pay(row('select * from payments where id = ?', [(int)db()->lastInsertId()]));
}

/* =====================================================================
   prices (manager; restaurant may only switch dishes on and off)
   ===================================================================== */
function log_price(string $item, string $kind, float $old, float $new): void {
  if (abs($old - $new) > 0.004) q('insert into price_history (item, kind, old_price, new_price, changed_by) values (?,?,?,?,?)', [$item, $kind, $old, $new, who()]);
}

function act_saveType(array $b): array {
  need('Manager');
  $id = int_in($b, 'id', 1);
  $old = row('select * from room_types where id = ?', [$id]) ?? fail(404, 'Room type not found');
  $rate = num_in($b, 'rate', 0, 1e9);
  q('update room_types set rate = ?, published = ? where id = ?', [$rate, bool_in($b, 'published') ? 1 : 0, $id]);
  log_price($old['name'], 'Room rate', (float)$old['rate'], $rate);
  return o_type(row('select * from room_types where id = ?', [$id]));
}

function act_saveMenuItem(array $b): array {
  $role = need('Restaurant', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $name = str_in($b, 'name', 120); $cat = str_in($b, 'cat', 60, false) ?: 'Mains';
  $price = num_in($b, 'price', 0, 1e9); $avail = !array_key_exists('available', $b) || bool_in($b, 'available');
  if ($id) {
    $old = row('select * from menu_items where id = ?', [$id]) ?? fail(404, 'Dish not found');
    if ($role !== 'Manager' && ($old['name'] !== $name || $old['category'] !== $cat || abs((float)$old['price'] - $price) > 0.004)) fail(403, 'Only a manager can change menu prices or names');
    q('update menu_items set name=?, category=?, price=?, available=? where id=?', [$name, $cat, $price, $avail ? 1 : 0, $id]);
    log_price($name, 'Menu', (float)$old['price'], $price);
  } else {
    if ($role !== 'Manager') fail(403, 'Only a manager can add dishes');
    $sort = (int)val('select coalesce(max(sort), 0) + 1 from menu_items');
    q('insert into menu_items (name, category, price, available, sort) values (?,?,?,?,?)', [$name, $cat, $price, $avail ? 1 : 0, $sort]);
    $id = (int)db()->lastInsertId();
  }
  return o_menu(row('select * from menu_items where id = ?', [$id]));
}

function act_deleteMenuItem(array $b): array {
  need('Manager');
  q('delete from menu_items where id = ?', [int_in($b, 'id', 1)]);
  return ['ok' => true];
}

function act_priceLog(array $b): array {
  need('Manager');
  return array_map(fn($r) => ['item' => $r['item'], 'kind' => $r['kind'], 'old' => (float)$r['old_price'], 'new' => (float)$r['new_price'],
    'by' => $r['changed_by'] ?: '—', 'at' => date('c', strtotime($r['changed_at']))], rows('select * from price_history order by changed_at desc, id desc limit 15'));
}

/* =====================================================================
   staff & settings (manager)
   ===================================================================== */
function act_listStaff(array $b): array { need('Manager'); return array_map('o_staff', rows('select * from staff order by created_at, id')); }

function act_saveStaff(array $b): array {
  need('Manager');
  $id = int_in($b, 'userId', 1);
  $role = $b['role'] ?? null;
  if ($role !== null && $role !== '' && !in_array($role, ROLES, true)) fail(400, 'Invalid role');
  $role = $role ?: null; $active = bool_in($b, 'active');
  if ($active && !$role) fail(400, 'Choose a role before switching access on');
  if ($id === (int)me()['id'] && (!$active || $role !== 'Manager')) fail(400, "You can't remove your own manager access");
  if (!q('update staff set role = ?, active = ? where id = ?', [$role, $active ? 1 : 0, $id])->rowCount() && !val('select 1 from staff where id = ?', [$id])) fail(404, 'Staff member not found');
  if (!$active) q('delete from sessions where staff_id = ?', [$id]);   // switched off = signed out everywhere at once
  return o_staff(row('select * from staff where id = ?', [$id]));
}

function act_getSettings(array $b): array {
  need('Manager');
  $key = setting('gemini_key', '');
  return ['geminiKeySet' => $key !== '', 'geminiKeyEnd' => $key ? substr($key, -4) : '', 'geminiModel' => setting('gemini_model', CHAT_DEFAULT_MODEL),
    'chatLimit' => (int)setting('chat_limit', '4')];
}

function act_saveSettings(array $b): array {
  need('Manager');
  if (array_key_exists('geminiKey', $b)) {
    // Tolerate what copying adds (spaces, line breaks, quotes, a "GEMINI_API_KEY=" prefix); key formats vary, so only
    // insist on 20+ visible characters with no spaces inside.
    $k = preg_replace('/\s+/', '', str_in($b, 'geminiKey', 400, false));
    $k = preg_replace('/^(GEMINI_API_KEY|GOOGLE_API_KEY|API_KEY)[=:]/i', '', $k);
    $k = trim($k, "\"'`");
    if ($k !== '' && !preg_match('/^[\x21-\x7E]{20,300}$/', $k)) fail(400, 'That does not look like a Gemini API key. Copy it again from aistudio.google.com → Get API key.');
    set_setting('gemini_key', $k);
  }
  if (array_key_exists('geminiModel', $b)) {
    $m = str_in($b, 'geminiModel', 80, false) ?: CHAT_DEFAULT_MODEL;
    if (!preg_match('/^[a-z0-9.\-]+$/', $m)) fail(400, 'Invalid model name');
    set_setting('gemini_model', $m);
  }
  if (array_key_exists('chatLimit', $b)) set_setting('chat_limit', (string)int_in($b, 'chatLimit', 0, 50));
  return act_getSettings($b);
}

/* =====================================================================
   reports (manager)
   ===================================================================== */
function act_report(array $b): array {
  need('Manager');
  $from = date_in($b, 'from'); $to = date_in($b, 'to');
  if ($to < $from) fail(400, 'The report period ends before it starts.');
  $end = date('Y-m-d', strtotime("$to +1 day"));
  return [
    'payments' => array_map('o_pay', rows('select * from payments where paid_on between ? and ? order by paid_on, id limit 20000', [$from, $to])),
    'orders' => array_map('o_ord', rows("select * from orders where status = 'paid' and created_at >= ? and created_at < ? limit 20000", [$from, $end])),
    'reservations' => array_map('o_res', rows("select * from reservations where status in ('checked-in','checked-out') and check_in <= ? and check_out > ? limit 20000", [$to, $from])),
    'types' => array_map('o_type', rows('select * from room_types order by sort')),
    'roomCount' => (int)val('select count(*) from rooms'),
  ];
}
