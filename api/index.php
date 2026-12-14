<?php
/* NAF Club Kaduna — API for the staff portal, live room rates and the website assistant.
   Every call is  /api/?a=<action>.  Staff actions need a signed-in, approved account, and each one
   checks the caller's role here, so the rules hold even if someone bypasses the portal screens.

     public : rates (GET), chat (POST, from the website's own pages only)
     staff  : session, signin, signup, signout, load, save*, report, ...  (POST with header X-NAF: 1)
*/
declare(strict_types=1);
require __DIR__ . '/private/lib.php';
/** reservations with what has been paid towards the room, and room-service orders still on the bill */
const RES_SELECT = "select r.*,
  (select coalesce(sum(p.amount), 0) from payments p where p.reservation_id = r.id and p.order_id is null) as paid,
  (select coalesce(sum(o.total), 0) from orders o where o.reservation_id = r.id and o.status = 'charged') as room_service,
  (select c.email from customers c where c.id = r.customer_id) as email
  from reservations r";
const CONF_SELECT = "select k.*, (select coalesce(sum(p.amount), 0) from payments p where p.conference_id = k.id) as paid,
  (select c.email from customers c where c.id = k.customer_id) as email from conference_bookings k";
const CUST_SELECT = "select c.*,
  (select count(*) from reservations r where r.customer_id = c.id and r.status <> 'cancelled') as stays,
  (select count(*) from conference_bookings k where k.customer_id = c.id and k.status <> 'cancelled') as events,
  (select coalesce(sum(p.amount), 0) from payments p where p.reservation_id in (select id from reservations where customer_id = c.id)
     or p.conference_id in (select id from conference_bookings where customer_id = c.id)) as spent,
  greatest(coalesce((select max(check_in) from reservations r where r.customer_id = c.id and r.status <> 'cancelled'), '1000-01-01'),
           coalesce((select max(event_date) from conference_bookings k where k.customer_id = c.id and k.status <> 'cancelled'), '1000-01-01')) as last_visit
  from customers c";
const SESSIONS = ['Morning', 'Afternoon', 'Evening', 'Full day'];
const DEPTS = ['Accommodation', 'Restaurant', 'Bar', 'Conference', 'Other'];
const PAY_METHODS = ['Cash', 'POS', 'Transfer'];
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
function o_type(array $r): array { return ['id' => (int)$r['id'], 'name' => $r['name'], 'floor' => (int)$r['floor'], 'rate' => (float)$r['rate'], 'published' => (bool)$r['published'], 'maxGuests' => (int)($r['max_guests'] ?? 2), 'sort' => (int)$r['sort'], 'updatedAt' => date('c', strtotime($r['updated_at']))]; }
function o_room(array $r): array { return ['no' => $r['no'], 'typeId' => (int)$r['type_id'], 'status' => $r['status']]; }
function o_menu(array $r): array { return ['id' => (int)$r['id'], 'name' => $r['name'], 'cat' => $r['category'], 'price' => (float)$r['price'], 'available' => (bool)$r['available'], 'outlet' => $r['outlet'] ?? 'Restaurant', 'sort' => (int)$r['sort']]; }
function o_res(array $r): array {
  return ['id' => (int)$r['id'], 'guest' => $r['guest'], 'phone' => $r['phone'] ?? '', 'typeId' => (int)$r['type_id'], 'unit' => $r['room_no'] ?? '',
    'checkIn' => $r['check_in'], 'checkOut' => $r['check_out'], 'guests' => (int)$r['guests'], 'status' => $r['status'], 'source' => $r['source'],
    'amount' => (float)$r['amount'], 'notes' => $r['notes'] ?? '',
    'paid' => (float)($r['paid'] ?? 0), 'roomService' => (float)($r['room_service'] ?? 0),
    'customerId' => nid($r['customer_id'] ?? null), 'email' => $r['email'] ?? '', 'createdAt' => $r['created_at'] ?? null, 'createdBy' => nid($r['created_by'] ?? null),
    'checkedInBy' => nid($r['checked_in_by'] ?? null), 'checkedInAt' => $r['checked_in_at'] ?? null,
    'checkedOutBy' => nid($r['checked_out_by'] ?? null), 'checkedOutAt' => $r['checked_out_at'] ?? null];
}
function nid($v): ?int { return $v === null || $v === '' ? null : (int)$v; }
function o_conf(array $r): array {
  return ['id' => (int)$r['id'], 'client' => $r['client'], 'phone' => $r['phone'], 'email' => $r['email'] ?? '', 'customerId' => nid($r['customer_id']),
    'date' => $r['event_date'], 'session' => $r['session'], 'guests' => (int)$r['guests'], 'amount' => (float)$r['amount'], 'paid' => (float)($r['paid'] ?? 0),
    'status' => $r['status'], 'notes' => $r['notes'] ?? '', 'createdAt' => $r['created_at'], 'createdBy' => nid($r['created_by'])];
}
function o_cust(array $r): array {
  $last = $r['last_visit'] ?? null;
  return ['id' => (int)$r['id'], 'name' => $r['name'], 'phone' => $r['phone'], 'email' => $r['email'] ?? '', 'notes' => $r['notes'] ?? '',
    'marketing' => (bool)$r['marketing'], 'createdAt' => $r['created_at'], 'stays' => (int)($r['stays'] ?? 0), 'events' => (int)($r['events'] ?? 0),
    'spent' => (float)($r['spent'] ?? 0), 'lastVisit' => $last === '1000-01-01' ? null : $last];
}
function o_ord(array $r): array {
  $t = strtotime($r['created_at']);
  return ['id' => (int)$r['id'], 'where' => $r['location'], 'items' => json_decode($r['items'], true) ?: [], 'status' => $r['status'],
    'total' => (float)$r['total'], 'time' => date('H:i', $t), 'date' => date('Y-m-d', $t),
    'reservationId' => isset($r['reservation_id']) ? (int)$r['reservation_id'] : null, 'outlet' => $r['outlet'] ?? 'Restaurant', 'createdBy' => nid($r['created_by'] ?? null)];
}
function o_pay(array $r): array {
  return ['id' => (int)$r['id'], 'date' => $r['paid_on'], 'guest' => $r['payer'], 'dept' => $r['dept'], 'method' => $r['method'], 'amount' => (float)$r['amount'],
    'reservationId' => $r['reservation_id'] === null ? null : (int)$r['reservation_id'], 'orderId' => $r['order_id'] === null ? null : (int)$r['order_id'],
    'conferenceId' => nid($r['conference_id'] ?? null), 'createdBy' => nid($r['created_by'] ?? null), 'time' => isset($r['created_at']) ? date('H:i', strtotime($r['created_at'])) : ''];
}
function o_staff(array $r): array { return ['userId' => (string)$r['id'], 'email' => $r['email'], 'name' => $r['full_name'], 'role' => $r['role'], 'active' => (bool)$r['active']]; }

/** departments whose payments a role may see and record */
function depts_for(string $role): array {
  return ['Manager' => DEPTS, 'Front desk' => ['Accommodation', 'Conference', 'Other'], 'Restaurant' => ['Restaurant'], 'Bar' => ['Bar']][$role] ?? [];
}
function dept_ok(string $role, string $dept): bool { return in_array($dept, depts_for($role), true); }
function dept_sql(string $role): string { return "dept in ('" . implode("','", depts_for($role)) . "')"; }

/** finds the customer with this phone number, or adds them; keeps their name and email up to date */
function upsert_customer(string $name, string $phone, string $email): int {
  $key = phone_key($phone);
  if ($key === '') fail(400, 'Enter a valid phone number.');
  $c = row('select * from customers where phone_key = ?', [$key]);
  if ($c) {
    q('update customers set name = ?, phone = ?, email = coalesce(?, email) where id = ?', [$name, $phone, $email !== '' ? $email : null, $c['id']]);
    return (int)$c['id'];
  }
  q('insert into customers (name, phone, phone_key, email, created_by) values (?,?,?,?,?)', [$name, $phone, $key, $email !== '' ? $email : null, me()['id']]);
  return (int)db()->lastInsertId();
}
function email_in(array $b): string {
  $e = mb_strtolower(trim(str_in($b, 'email', 190, false)));
  if ($e !== '' && !filter_var($e, FILTER_VALIDATE_EMAIL)) fail(400, 'That email address does not look right. Leave it empty if there is none.');
  return $e;
}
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
    'reservations' => [], 'orders' => [], 'payments' => [], 'staff' => [], 'priceLog' => [], 'loadErrors' => [], 'conferences' => [],
    // names of everyone who has had an account, so the portal can show who did what
    'people' => (object)array_column(array_map(fn($r) => ['id' => $r['id'], 'n' => $r['full_name'] ?: $r['email']], rows('select id, full_name, email from staff')), 'n', 'id'),
    'confPrices' => conf_prices(),
  ];
  if (in_array($role, ['Front desk', 'Manager'], true)) {
    $S['conferences'] = array_map('o_conf', rows(CONF_SELECT . " where k.event_date >= ? or k.status in ('pending','confirmed') order by k.event_date desc limit 300",
      [date('Y-m-d', strtotime("$T -60 days"))]));
    $S['reservations'] = array_map('o_res', rows(RES_SELECT . " where r.check_out >= ? or r.status in ('pending','confirmed','checked-in')
      order by r.check_in desc limit 500", [date('Y-m-d', strtotime("$T -60 days"))]));
  }
  $only = ['Front desk' => " and location like 'Room %' and outlet = 'Restaurant'", 'Restaurant' => " and outlet = 'Restaurant'", 'Bar' => " and outlet = 'Bar'"][$role] ?? '';
  $S['orders'] = array_map('o_ord', rows("select * from orders where (created_at >= ? or status not in ('paid', 'charged'))$only order by created_at desc limit 300",
    [date('Y-m-d', strtotime("$T -1 day"))]));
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
  $guest = str_in($b, 'guest', 120); $phone = str_in($b, 'phone', 40, false);
  $old = $id ? (row('select * from reservations where id = ?', [$id]) ?? fail(404, 'Reservation not found')) : null;
  // new bookings need a phone number; older bookings made without one can still be confirmed, checked in and out
  if ($phone === '' && (!$old || (string)$old['phone'] !== '')) fail(400, "Enter the guest's phone number.");
  $email = email_in($b);
  $max = (int)val('select max_guests from room_types where id = ?', [$typeId]);
  $guests = int_in($b, 'guests', 1, 50);
  if ($guests > $max && (!$old || $guests > (int)$old['guests'] || $typeId !== (int)$old['type_id']))
    fail(400, "This room type allows at most $max guest" . ($max === 1 ? '' : 's') . '.');
  $vals = [$guest, $phone ?: null, $typeId, $room, $in, $outD, $guests,
    one_of($b, 'status', ['pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled']), str_in($b, 'source', 30, false) ?: 'Phone',
    num_in($b, 'amount', 0, 1e10), str_in($b, 'notes', 2000, false) ?: null];
  $pay = null;
  if (is_array($b['payment'] ?? null) && (float)($b['payment']['amount'] ?? 0) > 0) {
    $pay = [num_in($b['payment'], 'amount', 0.01, 1e10), one_of($b['payment'], 'method', PAY_METHODS)];
  }
  db()->beginTransaction();
  $cust = ($old && phone_key($phone) === '') ? ($old['customer_id'] ?? null) : upsert_customer($guest, $phone, $email);
  $status = $vals[7]; $by = me()['id'];
  if ($id) {
    q('update reservations set guest=?, phone=?, type_id=?, room_no=?, check_in=?, check_out=?, guests=?, status=?, source=?, amount=?, notes=?, customer_id=? where id=?', [...$vals, $cust, $id]);
  } else {
    q('insert into reservations (guest, phone, type_id, room_no, check_in, check_out, guests, status, source, amount, notes, customer_id, created_by) values (?,?,?,?,?,?,?,?,?,?,?,?,?)', [...$vals, $cust, $by]);
    $id = (int)db()->lastInsertId();
  }
  // who checked the guest in and out, and when
  $was = $old['status'] ?? null;
  if ($status !== $was && $status === 'checked-in') q('update reservations set checked_in_by = ?, checked_in_at = now() where id = ?', [$by, $id]);
  if ($status !== $was && $status === 'checked-out') q('update reservations set checked_out_by = ?, checked_out_at = now() where id = ?', [$by, $id]);
  if ($pay) q('insert into payments (paid_on, payer, dept, method, amount, reservation_id, created_by) values (?,?,?,?,?,?,?)',
    [date('Y-m-d'), $vals[0], 'Accommodation', $pay[1], $pay[0], $id, me()['id']]);
  db()->commit();
  $out = o_res(row(RES_SELECT . ' where r.id = ?', [$id]));
  if ($pay) $out['payment'] = o_pay(row('select * from payments where reservation_id = ? order by id desc limit 1', [$id]));
  return $out;
}

function act_saveRoom(array $b): array {
  need('Front desk', 'Manager');
  $no = str_in($b, 'no', 10);
  $st = one_of($b, 'status', ['available', 'occupied', 'cleaning', 'maintenance']);
  if (!q('update rooms set status = ? where no = ?', [$st, $no])->rowCount() && !val('select 1 from rooms where no = ?', [$no])) fail(404, 'Room not found');
  return ['no' => $no, 'status' => $st];
}

function act_addRoom(array $b): array {
  need('Manager');
  $no = strtoupper(str_in($b, 'no', 10));
  if (!preg_match('/^[A-Z0-9][A-Z0-9-]{0,9}$/', $no)) fail(400, 'Use letters, numbers or a dash for the room number, like 405 or A12.');
  $typeId = int_in($b, 'typeId', 1);
  if (!val('select 1 from room_types where id = ?', [$typeId])) fail(400, 'Unknown room type');
  if (val('select 1 from rooms where no = ?', [$no])) fail(409, "Room $no already exists.");
  q('insert into rooms (no, type_id, status) values (?, ?, ?)', [$no, $typeId, 'available']);
  return o_room(row('select * from rooms where no = ?', [$no]));
}

function act_deleteRoom(array $b): array {
  need('Manager');
  $no = str_in($b, 'no', 10);
  $room = row('select * from rooms where no = ?', [$no]) ?? fail(404, 'Room not found');
  if ($room['status'] === 'occupied') fail(400, "Room $no has a guest in it. Check them out first.");
  if (val('select 1 from reservations where room_no = ? limit 1', [$no]))
    fail(400, "Room $no has past bookings, so it can't be deleted. Set it to Maintenance instead to stop using it.");
  q('delete from rooms where no = ?', [$no]);
  return ['ok' => true];
}

/** front desk: room service only; restaurant: restaurant orders; bar: bar and nightclub orders */
function order_ok(string $role, string $where, string $outlet): void {
  if ($role === 'Front desk' && (!str_starts_with($where, 'Room ') || $outlet !== 'Restaurant')) fail(403, 'Front desk can only take room-service orders.');
  if ($role === 'Restaurant' && $outlet !== 'Restaurant') fail(403, 'Bar orders are handled by the bar.');
  if ($role === 'Bar' && $outlet !== 'Bar') fail(403, 'The bar can only take bar and nightclub orders.');
}

function act_saveOrder(array $b): array {
  $role = need('Restaurant', 'Bar', 'Manager', 'Front desk');
  $outlet = $role === 'Bar' ? 'Bar' : (($b['outlet'] ?? '') === 'Bar' ? 'Bar' : 'Restaurant');
  order_ok($role, str_in($b, 'where', 60), $outlet);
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
    $old = row('select * from orders where id = ?', [$id]) ?? fail(404, 'Order not found');
    order_ok($role, $old['location'], $old['outlet']);
    if (in_array($old['status'], ['charged', 'paid'], true)) fail(400, 'This order is already settled.');
    q('update orders set location=?, items=?, total=?, status=? where id=?', [...$vals, $id]);
  } else {
    q('insert into orders (location, items, total, status, outlet, created_by) values (?,?,?,?,?,?)', [...$vals, $outlet, me()['id']]);
    $id = (int)db()->lastInsertId();
  }
  return o_ord(row('select * from orders where id = ?', [$id]));
}

/** puts a served room-service order on the bill of the guest checked in to that room */
function act_chargeOrder(array $b): array {
  $role = need('Restaurant', 'Manager', 'Front desk');
  $o = row('select * from orders where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Order not found');
  order_ok($role, $o['location'], $o['outlet']);
  if (in_array($o['status'], ['charged', 'paid'], true)) fail(400, 'This order is already settled.');
  if (!preg_match('/^Room (\S+)$/', $o['location'], $m)) fail(400, 'Only room-service orders can go on a room bill.');
  $resId = val("select id from reservations where room_no = ? and status = 'checked-in' order by check_in desc limit 1", [$m[1]]);
  if (!$resId) fail(400, "No guest is checked in to room {$m[1]}. Take payment instead.");
  q("update orders set status = 'charged', reservation_id = ? where id = ?", [$resId, $o['id']]);
  return ['order' => o_ord(row('select * from orders where id = ?', [$o['id']])), 'reservation' => o_res(row(RES_SELECT . ' where r.id = ?', [$resId]))];
}

/** the guest pays the room-service orders on their bill: one restaurant payment per order */
function act_settleRoomService(array $b): array {
  need('Front desk', 'Manager', 'Restaurant');
  $r = row('select * from reservations where id = ?', [int_in($b, 'reservationId', 1)]) ?? fail(404, 'Reservation not found');
  $method = one_of($b, 'method', PAY_METHODS);
  $list = rows("select * from orders where reservation_id = ? and status = 'charged'", [$r['id']]);
  if (!$list) fail(400, 'There is no room service on this bill.');
  db()->beginTransaction();
  $pays = [];
  foreach ($list as $o) {
    q('insert into payments (paid_on, payer, dept, method, amount, reservation_id, order_id, created_by) values (?,?,?,?,?,?,?,?)',
      [date('Y-m-d'), $r['guest'], 'Restaurant', $method, $o['total'], $r['id'], $o['id'], me()['id']]);
    $pays[] = (int)db()->lastInsertId();
    q("update orders set status = 'paid' where id = ?", [$o['id']]);
  }
  db()->commit();
  return ['total' => array_sum(array_map(fn($o) => (float)$o['total'], $list)), 'count' => count($list),
    'payments' => array_map('o_pay', rows('select * from payments where id in (' . implode(',', $pays) . ')')),
    'orders' => array_map('o_ord', rows("select * from orders where reservation_id = ?", [$r['id']])),
    'reservation' => o_res(row(RES_SELECT . ' where r.id = ?', [$r['id']]))];
}

function act_addPayment(array $b): array {
  $role = need();
  $dept = one_of($b, 'dept', DEPTS);
  if (!dept_ok($role, $dept)) fail(403, 'Your role cannot record payments for this department.');
  $resId = !empty($b['reservationId']) ? int_in($b, 'reservationId', 1) : null;
  $ordId = !empty($b['orderId']) ? int_in($b, 'orderId', 1) : null;
  $confId = !empty($b['conferenceId']) ? int_in($b, 'conferenceId', 1) : null;
  if ($confId && $dept !== 'Conference') fail(400, 'Conference payments go to the Conference department.');
  $date = !empty($b['date']) ? date_in($b, 'date') : date('Y-m-d');
  q('insert into payments (paid_on, payer, dept, method, amount, reservation_id, order_id, conference_id, created_by) values (?,?,?,?,?,?,?,?,?)',
    [$date, str_in($b, 'guest', 120), $dept, one_of($b, 'method', PAY_METHODS), num_in($b, 'amount', 0.01, 1e10), $resId, $ordId, $confId, me()['id']]);
  return o_pay(row('select * from payments where id = ?', [(int)db()->lastInsertId()]));
}

/* =====================================================================
   customers (front desk and manager)
   ===================================================================== */

function act_customers(array $b): array {
  need('Front desk', 'Manager');
  return array_map('o_cust', rows(CUST_SELECT . ' order by c.updated_at desc limit 5000'));
}

function act_customer(array $b): array {
  need('Front desk', 'Manager');
  $id = int_in($b, 'id', 1);
  $out = o_cust(row(CUST_SELECT . ' where c.id = ?', [$id]) ?? fail(404, 'Customer not found'));
  $out['stayList'] = array_map('o_res', rows(RES_SELECT . ' where r.customer_id = ? order by r.check_in desc limit 200', [$id]));
  $out['eventList'] = array_map('o_conf', rows(CONF_SELECT . ' where k.customer_id = ? order by k.event_date desc limit 200', [$id]));
  return $out;
}

function act_saveCustomer(array $b): array {
  need('Front desk', 'Manager');
  $id = int_in($b, 'id', 1);
  if (!val('select 1 from customers where id = ?', [$id])) fail(404, 'Customer not found');
  $phone = str_in($b, 'phone', 40); $key = phone_key($phone);
  if ($key === '') fail(400, 'Enter a valid phone number.');
  if (val('select 1 from customers where phone_key = ? and id <> ?', [$key, $id])) fail(409, 'Another customer already has this phone number.');
  $email = email_in($b);
  q('update customers set name = ?, phone = ?, phone_key = ?, email = ?, notes = ?, marketing = ? where id = ?',
    [str_in($b, 'name', 120), $phone, $key, $email ?: null, str_in($b, 'notes', 2000, false) ?: null, bool_in($b, 'marketing') ? 1 : 0, $id]);
  return act_customer(['id' => $id]);
}

/* =====================================================================
   conference centre (front desk and manager)
   ===================================================================== */
function conf_prices(): array {
  $d = ['Morning' => 50000, 'Afternoon' => 50000, 'Evening' => 50000, 'Full day' => 90000];
  $saved = json_decode(setting('conf_prices', ''), true);
  foreach (SESSIONS as $s) if (isset($saved[$s]) && is_numeric($saved[$s])) $d[$s] = (float)$saved[$s];
  return $d;
}

function act_saveConfPrices(array $b): array {
  need('Manager');
  $old = conf_prices(); $new = [];
  foreach (SESSIONS as $s) { $new[$s] = num_in($b, $s, 0, 1e9); log_price("Conference hall · $s", 'Conference', (float)$old[$s], $new[$s]); }
  set_setting('conf_prices', json_encode($new));
  return conf_prices();
}

function act_saveConference(array $b): array {
  need('Front desk', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $client = str_in($b, 'client', 120); $phone = str_in($b, 'phone', 40, false);
  if ($phone === '') fail(400, "Enter the client's phone number.");
  $email = email_in($b);
  $date = date_in($b, 'date'); $session = one_of($b, 'session', SESSIONS);
  $status = one_of($b, 'status', ['pending', 'confirmed', 'completed', 'cancelled']);
  if (!$id && $date < date('Y-m-d')) fail(400, 'Choose today or a later date.');
  // the hall holds one event per session; a full day takes every session
  if (in_array($status, ['pending', 'confirmed'], true)) {
    $clash = $session === 'Full day'
      ? row("select id, client, session from conference_bookings where event_date = ? and status in ('pending','confirmed') and id <> ? limit 1", [$date, $id ?? 0])
      : row("select id, client, session from conference_bookings where event_date = ? and status in ('pending','confirmed') and id <> ?
          and session in (?, 'Full day') limit 1", [$date, $id ?? 0, $session]);
    if ($clash) fail(409, "The hall is already booked that day ({$clash['session']}, {$clash['client']}, C-{$clash['id']}).");
  }
  $pay = null;
  if (is_array($b['payment'] ?? null) && (float)($b['payment']['amount'] ?? 0) > 0) $pay = [num_in($b['payment'], 'amount', 0.01, 1e10), one_of($b['payment'], 'method', PAY_METHODS)];
  $vals = [$client, $phone, $date, $session, int_in($b, 'guests', 0, 5000), num_in($b, 'amount', 0, 1e10), $status, str_in($b, 'notes', 2000, false) ?: null];
  db()->beginTransaction();
  $cust = upsert_customer($client, $phone, $email);
  if ($id) {
    if (!val('select 1 from conference_bookings where id = ?', [$id])) fail(404, 'Booking not found');
    q('update conference_bookings set client=?, phone=?, event_date=?, session=?, guests=?, amount=?, status=?, notes=?, customer_id=? where id=?', [...$vals, $cust, $id]);
  } else {
    q('insert into conference_bookings (client, phone, event_date, session, guests, amount, status, notes, customer_id, created_by) values (?,?,?,?,?,?,?,?,?,?)', [...$vals, $cust, me()['id']]);
    $id = (int)db()->lastInsertId();
  }
  if ($pay) q('insert into payments (paid_on, payer, dept, method, amount, conference_id, created_by) values (?,?,?,?,?,?,?)', [date('Y-m-d'), $client, 'Conference', $pay[1], $pay[0], $id, me()['id']]);
  db()->commit();
  $out = o_conf(row(CONF_SELECT . ' where k.id = ?', [$id]));
  if ($pay) $out['payment'] = o_pay(row('select * from payments where conference_id = ? order by id desc limit 1', [$id]));
  return $out;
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
  $maxG = array_key_exists('maxGuests', $b) ? int_in($b, 'maxGuests', 1, 20) : (int)$old['max_guests'];
  q('update room_types set rate = ?, published = ?, max_guests = ? where id = ?', [$rate, bool_in($b, 'published') ? 1 : 0, $maxG, $id]);
  log_price($old['name'], 'Room rate', (float)$old['rate'], $rate);
  return o_type(row('select * from room_types where id = ?', [$id]));
}

function act_saveMenuItem(array $b): array {
  $role = need('Restaurant', 'Bar', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $outlet = ($b['outlet'] ?? '') === 'Bar' ? 'Bar' : 'Restaurant';
  $name = str_in($b, 'name', 120); $cat = str_in($b, 'cat', 60, false) ?: 'Mains';
  $price = num_in($b, 'price', 0, 1e9); $avail = !array_key_exists('available', $b) || bool_in($b, 'available');
  if ($id) {
    $old = row('select * from menu_items where id = ?', [$id]) ?? fail(404, 'Dish not found');
    if ($role !== 'Manager' && $old['outlet'] !== ($role === 'Bar' ? 'Bar' : 'Restaurant')) fail(403, 'That item is on another menu.');
    if ($role !== 'Manager') $outlet = $old['outlet'];
    if ($role !== 'Manager' && ($old['name'] !== $name || $old['category'] !== $cat || abs((float)$old['price'] - $price) > 0.004)) fail(403, 'Only a manager can change menu prices or names');
    q('update menu_items set name=?, category=?, price=?, available=?, outlet=? where id=?', [$name, $cat, $price, $avail ? 1 : 0, $outlet, $id]);
    log_price($name, 'Menu', (float)$old['price'], $price);
  } else {
    if ($role !== 'Manager') fail(403, 'Only a manager can add dishes');
    $sort = (int)val('select coalesce(max(sort), 0) + 1 from menu_items');
    q('insert into menu_items (name, category, price, available, outlet, sort) values (?,?,?,?,?,?)', [$name, $cat, $price, $avail ? 1 : 0, $outlet, $sort]);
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

function staff_password(array $b): string {
  $pw = is_string($b['password'] ?? null) ? $b['password'] : '';
  if (strlen($pw) < 8 || strlen($pw) > 200) fail(400, 'Use a password of at least 8 characters.');
  return password_hash($pw, PASSWORD_DEFAULT);
}

function act_addStaff(array $b): array {
  need('Manager');
  $name = str_in($b, 'name', 120);
  $email = mb_strtolower(str_in($b, 'email', 190));
  if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail(400, 'Enter a valid email address.');
  $role = one_of($b, 'role', ROLES);
  $hash = staff_password($b);
  if (val('select 1 from staff where email = ?', [$email])) fail(409, 'Someone already has an account with this email. Find them in the list below.');
  q('insert into staff (email, full_name, password_hash, role, active) values (?, ?, ?, ?, 1)', [$email, $name, $hash, $role]);
  return o_staff(row('select * from staff where id = ?', [(int)db()->lastInsertId()]));
}

function act_setStaffPassword(array $b): array {
  need('Manager');
  $id = int_in($b, 'userId', 1);
  $hash = staff_password($b);
  if (!val('select 1 from staff where id = ?', [$id])) fail(404, 'Staff member not found');
  q('update staff set password_hash = ? where id = ?', [$hash, $id]);
  if ($id !== (int)me()['id']) q('delete from sessions where staff_id = ?', [$id]);   // old password's sessions end
  return ['ok' => true];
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
