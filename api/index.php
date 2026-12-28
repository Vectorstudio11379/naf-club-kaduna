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
/** paid = room payments less approved refunds; room_service = services posted to the bill and still unpaid */
const RES_SELECT = "select r.*,
  (select coalesce(sum(p.amount), 0) from payments p where p.reservation_id = r.id and p.order_id is null and p.charge_id is null)
    - (select coalesce(sum(a.amount), 0) from adjustments a where a.reservation_id = r.id and a.kind = 'refund' and a.status = 'approved') as paid,
  (select coalesce(sum(p.amount), 0) from payments p where p.reservation_id = r.id and p.order_id is null and p.charge_id is null and p.verified_at is null) as unverified,
  (select coalesce(sum(a.amount), 0) from adjustments a where a.reservation_id = r.id and a.kind = 'write-off' and a.status = 'approved') as written_off,
  (select coalesce(sum(c.amount - (select coalesce(sum(p.amount), 0) from payments p where p.charge_id = c.id)
      - (select coalesce(sum(a.amount), 0) from adjustments a where a.charge_id = c.id and a.kind = 'write-off' and a.status = 'approved')), 0)
     from charges c where c.reservation_id = r.id and c.void_at is null) as room_service,
  (select c.email from customers c where c.id = r.customer_id) as email,
  (select if(cu.verified_at is not null and cu.category = r.category, 1, 0) from customers cu where cu.id = r.customer_id) as id_verified,
  (select ca.name from corporate_accounts ca where ca.id = r.corporate_id) as account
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
const SESSIONS = ['Morning', 'Afternoon', 'Evening', 'Full day'];   // older bookings only; halls are now hired by the day
const HALLS = ['Banquet hall', 'Conference hall'];
const DEPTS = ['Accommodation', 'Restaurant', 'Bar', 'Laundry', 'Conference', 'Other'];
const PAY_METHODS = ['Cash', 'POS', 'Transfer'];
require __DIR__ . '/private/chat.php';
require __DIR__ . '/private/hms.php';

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
function o_menu(array $r): array { return ['id' => (int)$r['id'], 'name' => $r['name'], 'cat' => $r['category'], 'price' => (float)$r['price'], 'available' => (bool)$r['available'], 'outlet' => $r['outlet'] ?? 'Restaurant', 'sort' => (int)$r['sort'],
  'area' => $r['area'] ?? null, 'priceFrom' => (bool)($r['price_from'] ?? 0), 'note' => $r['note'] ?? '', 'stockItemId' => nid($r['stock_item_id'] ?? null), 'stockQty' => (float)($r['stock_qty'] ?? 1)]; }
function o_res(array $r): array {
  return ['id' => (int)$r['id'], 'guest' => $r['guest'], 'phone' => $r['phone'] ?? '', 'typeId' => (int)$r['type_id'], 'unit' => $r['room_no'] ?? '',
    'checkIn' => $r['check_in'], 'checkOut' => $r['check_out'], 'guests' => (int)$r['guests'], 'status' => $r['status'], 'source' => $r['source'],
    'amount' => (float)$r['amount'], 'notes' => $r['notes'] ?? '',
    'paid' => (float)($r['paid'] ?? 0), 'roomService' => (float)($r['room_service'] ?? 0),
    'customerId' => nid($r['customer_id'] ?? null), 'email' => $r['email'] ?? '', 'createdAt' => $r['created_at'] ?? null, 'createdBy' => nid($r['created_by'] ?? null),
    'checkedInBy' => nid($r['checked_in_by'] ?? null), 'checkedInAt' => $r['checked_in_at'] ?? null,
    'checkedOutBy' => nid($r['checked_out_by'] ?? null), 'checkedOutAt' => $r['checked_out_at'] ?? null,
    'unverified' => (float)($r['unverified'] ?? 0), 'writtenOff' => (float)($r['written_off'] ?? 0),
    'groupId' => nid($r['group_id'] ?? null), 'corporateId' => nid($r['corporate_id'] ?? null), 'account' => $r['account'] ?? '', 'billing' => $r['billing'] ?? 'individual',
    'category' => $r['category'] ?? 'Regular', 'grossAmount' => isset($r['gross_amount']) ? (float)$r['gross_amount'] : (float)$r['amount'],
    'discountPct' => (float)($r['discount_pct'] ?? 0), 'deadline' => $r['deadline'] ?? null, 'deadlineNote' => $r['deadline_note'] ?? '', 'idVerified' => !empty($r['id_verified'])];
}
function nid($v): ?int { return $v === null || $v === '' ? null : (int)$v; }
function o_conf(array $r): array {
  return ['id' => (int)$r['id'], 'client' => $r['client'], 'phone' => $r['phone'], 'email' => $r['email'] ?? '', 'customerId' => nid($r['customer_id']),
    'venue' => $r['venue'] ?? 'Conference hall', 'date' => $r['event_date'], 'session' => $r['session'], 'guests' => (int)$r['guests'], 'amount' => (float)$r['amount'], 'paid' => (float)($r['paid'] ?? 0),
    'status' => $r['status'], 'notes' => $r['notes'] ?? '', 'createdAt' => $r['created_at'], 'createdBy' => nid($r['created_by']),
    'eventType' => $r['event_type'] ?? '', 'layout' => $r['layout'] ?? '', 'equipment' => $r['equipment'] ?? '',
    'quotedAmount' => isset($r['quoted_amount']) ? (float)$r['quoted_amount'] : null, 'priceStatus' => $r['price_status'] ?? 'approved',
    'approvedBy' => nid($r['approved_by'] ?? null), 'approvedAt' => $r['approved_at'] ?? null];
}
function o_cust(array $r): array {
  $last = $r['last_visit'] ?? null;
  return ['id' => (int)$r['id'], 'name' => $r['name'], 'phone' => $r['phone'], 'email' => $r['email'] ?? '', 'notes' => $r['notes'] ?? '',
    'marketing' => (bool)$r['marketing'], 'createdAt' => $r['created_at'], 'stays' => (int)($r['stays'] ?? 0), 'events' => (int)($r['events'] ?? 0),
    'spent' => (float)($r['spent'] ?? 0), 'lastVisit' => $last === '1000-01-01' ? null : $last,
    'category' => $r['category'] ?? 'Regular', 'serviceNo' => $r['service_no'] ?? '', 'org' => $r['service_org'] ?? '', 'hasIdPhoto' => !empty($r['id_photo']),
    'verifiedBy' => nid($r['verified_by'] ?? null), 'verifiedAt' => $r['verified_at'] ?? null];
}
function o_ord(array $r): array {
  $t = strtotime($r['created_at']);
  return ['id' => (int)$r['id'], 'where' => $r['location'], 'items' => json_decode($r['items'], true) ?: [], 'status' => $r['status'],
    'total' => (float)$r['total'], 'time' => date('H:i', $t), 'date' => date('Y-m-d', $t),
    'reservationId' => isset($r['reservation_id']) ? (int)$r['reservation_id'] : null, 'outlet' => $r['outlet'] ?? 'Restaurant', 'createdBy' => nid($r['created_by'] ?? null),
    'serviceCharge' => (float)($r['service_charge'] ?? 0), 'voidReason' => $r['void_reason'] ?? ''];
}
function o_pay(array $r): array {
  return ['id' => (int)$r['id'], 'date' => $r['paid_on'], 'guest' => $r['payer'], 'dept' => $r['dept'], 'method' => $r['method'], 'amount' => (float)$r['amount'],
    'reservationId' => $r['reservation_id'] === null ? null : (int)$r['reservation_id'], 'orderId' => $r['order_id'] === null ? null : (int)$r['order_id'],
    'conferenceId' => nid($r['conference_id'] ?? null), 'createdBy' => nid($r['created_by'] ?? null), 'time' => isset($r['created_at']) ? date('H:i', strtotime($r['created_at'])) : '',
    'chargeId' => nid($r['charge_id'] ?? null), 'corporatePaymentId' => nid($r['corporate_payment_id'] ?? null),
    'verified' => !empty($r['verified_at']), 'verifiedBy' => nid($r['verified_by'] ?? null)];
}
function o_staff(array $r): array { return ['userId' => (string)$r['id'], 'email' => $r['email'], 'name' => $r['full_name'], 'role' => $r['role'], 'active' => (bool)$r['active']]; }

/** departments whose payments a role may see and record */
function depts_for(string $role): array {
  return ['Manager' => DEPTS, 'Accounts' => DEPTS, 'Front desk' => ['Accommodation', 'Conference', 'Other'], 'Restaurant' => ['Restaurant'], 'Bar' => ['Bar'],
    'Housekeeping' => ['Laundry']][$role] ?? [];
}
function dept_ok(string $role, string $dept): bool { return in_array($dept, depts_for($role), true); }
function dept_sql(string $role): string { return depts_for($role) ? "dept in ('" . implode("','", depts_for($role)) . "')" : '0'; }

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
  expire_bookings();
  $T = date('Y-m-d');
  $S = [
    'types' => array_map('o_type', rows('select * from room_types order by sort, id')),
    'rooms' => array_map('o_room', rows('select * from rooms order by no')),
    'menu' => array_map('o_menu', rows('select * from menu_items order by sort, id')),
    'reservations' => [], 'orders' => [], 'payments' => [], 'staff' => [], 'priceLog' => [], 'loadErrors' => [], 'conferences' => [],
    // names of everyone who has had an account, so the portal can show who did what
    'people' => (object)array_column(array_map(fn($r) => ['id' => $r['id'], 'n' => $r['full_name'] ?: $r['email']], rows('select id, full_name, email from staff')), 'n', 'id'),
    'confPrices' => conf_prices(),
    'policy' => policy(), 'myShift' => act_myShift([]), 'corporates' => [],
  ];
  if (in_array($role, ['Restaurant', 'Bar', 'Housekeeping'], true))   // names only, approved accounts, for charging a bill
    $S['corporates'] = array_map(fn($c) => ['id' => (int)$c['id'], 'name' => $c['name'], 'category' => $c['category'], 'postingApproved' => true, 'active' => true],
      rows('select id, name, category from corporate_accounts where active = 1 and posting_approved = 1 order by name'));
  if (in_array($role, ['Front desk', 'Manager', 'Accounts'], true))
    $S['corporates'] = array_map(fn($c) => ['id' => (int)$c['id'], 'name' => $c['name'], 'category' => $c['category'], 'postingApproved' => (bool)$c['posting_approved'], 'active' => (bool)$c['active']],
      rows('select id, name, category, posting_approved, active from corporate_accounts order by name'));
  if ($role === 'Housekeeping')   // who is in each room, for the room board and laundry
    $S['reservations'] = array_map('o_res', rows(RES_SELECT . " where r.status = 'checked-in'"));
  if (in_array($role, ['Front desk', 'Manager', 'Accounts'], true)) {
    $S['conferences'] = array_map('o_conf', rows(CONF_SELECT . " where k.event_date >= ? or k.status in ('pending','confirmed') order by k.event_date desc limit 300",
      [date('Y-m-d', strtotime("$T -60 days"))]));
    $S['reservations'] = array_map('o_res', rows(RES_SELECT . " where r.check_out >= ? or r.status in ('pending','confirmed','checked-in')
      order by r.check_in desc limit 500", [date('Y-m-d', strtotime("$T -60 days"))]));
  }
  $only = ['Front desk' => " and location like 'Room %' and outlet = 'Restaurant'", 'Restaurant' => " and outlet = 'Restaurant'", 'Kitchen' => " and outlet = 'Restaurant'",
    'Bar' => " and outlet = 'Bar'", 'Housekeeping' => " and outlet = 'Laundry'", 'Accounts' => ' and 0', 'Supply officer' => ' and 0'][$role] ?? '';
  $S['orders'] = array_map('o_ord', rows("select * from orders where (created_at >= ? or status not in ('paid', 'charged', 'void'))$only order by created_at desc limit 300",
    [date('Y-m-d', strtotime("$T -1 day"))]));
  $S['payments'] = array_map('o_pay', rows('select * from payments where paid_on >= ? and ' . dept_sql($role) . ' order by id desc limit 1000',
    [date('Y-m-d', strtotime("$T -8 days"))]));
  return $S;
}

function act_saveReservation(array $b): array {
  $role = need('Front desk', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $typeId = int_in($b, 'typeId', 1);
  $type = row('select * from room_types where id = ?', [$typeId]) ?? fail(400, 'Unknown room type');
  $room = str_in($b, 'unit', 10, false) ?: null;
  if ($room !== null && !val('select 1 from rooms where no = ?', [$room])) fail(400, 'Unknown room number');
  $in = date_in($b, 'checkIn'); $outD = date_in($b, 'checkOut');
  if ($outD <= $in) fail(400, 'Check-out must be after check-in.');
  $guest = str_in($b, 'guest', 120); $phone = str_in($b, 'phone', 40, false);
  $old = $id ? (row(RES_SELECT . ' where r.id = ?', [$id]) ?? fail(404, 'Reservation not found')) : null;
  // new bookings need a phone number; older bookings made without one can still be confirmed, checked in and out
  if ($phone === '' && (!$old || (string)$old['phone'] !== '')) fail(400, "Enter the guest's phone number.");
  $email = email_in($b);
  $max = (int)$type['max_guests'];
  $guests = int_in($b, 'guests', 1, 50);
  if ($guests > $max && (!$old || $guests > (int)$old['guests'] || $typeId !== (int)$old['type_id']))
    fail(400, "This room type allows at most $max guest" . ($max === 1 ? '' : 's') . '.');
  $status = one_of($b, 'status', ['pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled']);
  $was = $old['status'] ?? null;
  if ($was === 'expired' && $status !== 'cancelled') fail(409, 'This booking expired because it was not paid by its deadline. A manager can extend the deadline to bring it back.');
  if (in_array($was, ['checked-out', 'cancelled'], true) && $status !== $was) fail(400, 'This booking is closed.');
  if ($was === 'checked-in' && $status === 'cancelled') fail(400, 'The guest is checked in. Check them out instead.');
  $source = str_in($b, 'source', 30, false) ?: 'Phone';
  // category discount, on accommodation only; a booking keeps the rate it was made at
  $category = in_array($b['category'] ?? null, CATEGORIES, true) ? $b['category'] : ($old['category'] ?? 'Regular');
  $pct = $old && $old['category'] === $category ? (float)$old['discount_pct'] : discount_for($category);
  $gross = num_in($b, 'amount', 0, 1e10);
  $net = round($gross * (1 - $pct / 100), 2);
  $org = str_in($b, 'org', 160, false);
  // who pays: the guest, or an approved corporate account (posting)
  $corpId = !empty($b['corporateId']) ? int_in($b, 'corporateId', 1) : null;
  $billing = $corpId && ($b['billing'] ?? 'individual') === 'corporate' ? 'corporate' : 'individual';
  if ($old && $old['group_id']) { $corpId = nid($old['corporate_id']); $billing = $old['billing']; }   // group bookings keep their account
  $live = in_array($status, ['pending', 'confirmed', 'checked-in'], true);
  if ($billing === 'corporate' && $live) {
    $already = $old && $old['billing'] === 'corporate' && (int)$old['corporate_id'] === $corpId ? (float)$old['amount'] : 0;
    corp_check($corpId, $net - $already);
  }
  // a room of this type must be free every night of the stay
  if ($live && (!$old || (int)$old['type_id'] !== $typeId || $old['check_in'] !== $in || $old['check_out'] !== $outD || !in_array($was, ['pending', 'confirmed', 'checked-in'], true))
      && rooms_free($typeId, $in, $outD, $id ?? 0) < 1) fail(409, "No {$type['name']} is free for every night from $in to $outD.");
  $pay = null;
  if (is_array($b['payment'] ?? null) && (float)($b['payment']['amount'] ?? 0) > 0) {
    $pay = [num_in($b['payment'], 'amount', 0.01, 1e10), one_of($b['payment'], 'method', PAY_METHODS)];
  }
  $payVerified = $pay && ($pay[1] !== 'Transfer' || in_array($role, ['Manager', 'Accounts'], true));
  // telephone/WhatsApp bookings stay provisional until a verified payment, with a 6 PM deadline
  $deadline = $old['deadline'] ?? null;
  if (!$old && in_array($source, ['Phone', 'WhatsApp'], true) && $billing === 'individual' && in_array($status, ['pending', 'confirmed'], true) && !$payVerified) {
    $status = 'pending'; $deadline = phone_deadline();
  }
  if ($old && $was === 'pending' && $old['deadline'] && $status === 'confirmed' && !$payVerified && $role !== 'Manager'
      && (float)$old['paid'] - (float)$old['unverified'] <= 0)
    fail(409, 'This phone booking is confirmed once its payment is verified. A manager can confirm it without payment.');
  if ($status === 'checked-in' && $was !== 'checked-in') {
    if ($was !== 'confirmed') fail(400, 'Confirm the booking before checking the guest in.');
    if (!$room) fail(400, 'Choose the room to check the guest in to.');
    $rm = row('select * from rooms where no = ?', [$room]);
    if ((int)$rm['type_id'] !== $typeId) fail(400, "Room $room is not a {$type['name']}.");
    if ($rm['status'] !== 'available') fail(409, "Room $room is " . ROOM_LABEL[$rm['status']] . '. Choose a room housekeeping has made available.');
  }
  $owedAtCheckout = null;
  if ($status === 'checked-out' && $was !== 'checked-out') {
    if ($was !== 'checked-in') fail(400, 'Only a checked-in guest can be checked out.');
    $owedAtCheckout = $net - (float)$old['paid'] - (float)$old['written_off'] + (float)$old['room_service'] - ($pay ? $pay[0] : 0);
    if ($billing === 'individual' && $owedAtCheckout > 0.5 && policy()['checkoutBalance'] === 'manager' && $role !== 'Manager')
      fail(409, "$guest still owes " . money($owedAtCheckout) . '. Take payment first, or ask a manager to check the guest out with a balance.');
  }
  db()->beginTransaction();
  $cust = ($old && phone_key($phone) === '') ? ($old['customer_id'] ?? null) : upsert_customer($guest, $phone, $email);
  if ($category === 'NGO') {
    if ($org === '' && $cust) $org = (string)val('select service_org from customers where id = ?', [$cust]);
    if ($org === '') fail(400, "Enter the NGO's name for the NGO discount.");
    if ($cust) q("update customers set category = 'NGO', service_org = ? where id = ? and category in ('Regular', 'NGO')", [$org, $cust]);
  }
  // military and paramilitary discounts need the service ID photographed before the guest checks in
  if ($status === 'checked-in' && $was !== 'checked-in' && in_array($category, ['Military', 'Paramilitary'], true) && $pct > 0
      && !val('select 1 from customers where id = ? and category = ? and verified_at is not null', [$cust, $category]))
    fail(409, "Verify the guest's $category service ID (with a photo) before check-in, or change the booking to Regular.");
  $by = me()['id'];
  $vals = [$guest, $phone ?: null, $typeId, $room, $in, $outD, $guests, $status, $source, $net, str_in($b, 'notes', 2000, false) ?: null,
    $cust, $corpId, $billing, $category, $gross, $pct, $deadline];
  if ($id) {
    q('update reservations set guest=?, phone=?, type_id=?, room_no=?, check_in=?, check_out=?, guests=?, status=?, source=?, amount=?, notes=?,
       customer_id=?, corporate_id=?, billing=?, category=?, gross_amount=?, discount_pct=?, deadline=? where id=?', [...$vals, $id]);
  } else {
    q('insert into reservations (guest, phone, type_id, room_no, check_in, check_out, guests, status, source, amount, notes,
       customer_id, corporate_id, billing, category, gross_amount, discount_pct, deadline, created_by) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [...$vals, $by]);
    $id = (int)db()->lastInsertId();
    if ($deadline) audit('booked provisionally', 'reservation', $id, "$source booking · pay by " . date('j M H:i', strtotime($deadline)));
  }
  // check-in takes the room; check-out sends it to housekeeping as dirty
  if ($status !== $was && $status === 'checked-in') {
    q('update reservations set checked_in_by = ?, checked_in_at = now() where id = ?', [$by, $id]);
    q("update rooms set status = 'occupied' where no = ?", [$room]);
    audit('checked in', 'reservation', $id, "$guest · room $room" . ($billing === 'corporate' ? ' · billed to ' . val('select name from corporate_accounts where id = ?', [$corpId]) : ''));
  }
  if ($status !== $was && $status === 'checked-out') {
    q('update reservations set checked_out_by = ?, checked_out_at = now() where id = ?', [$by, $id]);
    if ($room) q("update rooms set status = 'dirty' where no = ? and status = 'occupied'", [$room]);
    audit('checked out', 'reservation', $id, "$guest" . ($owedAtCheckout > 0.5 ? ' · left owing ' . money($owedAtCheckout) . ($billing === 'corporate' ? ' (corporate account)' : '') : ' · settled'));
  }
  if ($old && $status !== $was && $status === 'cancelled') audit('cancelled', 'reservation', $id, $guest);
  if ($old && abs((float)$old['amount'] - $net) > 0.004) audit('changed amount', 'reservation', $id, money((float)$old['amount']) . ' → ' . money($net));
  if ($pay) pay_insert(['payer' => $guest, 'dept' => 'Accommodation', 'method' => $pay[1], 'amount' => $pay[0], 'reservation_id' => $id]);
  db()->commit();
  $out = o_res(row(RES_SELECT . ' where r.id = ?', [$id]));
  if ($pay) $out['payment'] = o_pay(row('select * from payments where reservation_id = ? order by id desc limit 1', [$id]));
  if ($room) $out['roomStatus'] = val('select status from rooms where no = ?', [$room]);
  return $out;
}

/* housekeeping makes rooms ready; front desk can only report a room as dirty or needing maintenance */
function act_saveRoom(array $b): array {
  $role = need('Front desk', 'Housekeeping', 'Manager');
  $no = str_in($b, 'no', 10);
  $st = one_of($b, 'status', ['available', 'dirty', 'cleaning', 'inspection', 'maintenance']);
  $room = row('select * from rooms where no = ?', [$no]) ?? fail(404, 'Room not found');
  if ($room['status'] === 'occupied') fail(409, "Room $no has a guest in it. Check them out first.");
  if ($role === 'Front desk' && !in_array($st, ['dirty', 'maintenance'], true))
    fail(403, 'Housekeeping makes rooms available. Front desk can report a room as dirty or needing maintenance.');
  q('update rooms set status = ? where no = ?', [$st, $no]);
  if ($room['status'] !== $st) audit('room status', 'room', $no, "{$room['status']} → $st");
  return o_room(row('select * from rooms where no = ?', [$no]));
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

/** front desk: room service only; restaurant & kitchen: restaurant orders; bar: bar and nightclub; housekeeping: laundry */
function order_ok(string $role, string $where, string $outlet): void {
  if ($role === 'Front desk' && (!str_starts_with($where, 'Room ') || $outlet !== 'Restaurant')) fail(403, 'Front desk can only take room-service orders.');
  if (in_array($role, ['Restaurant', 'Kitchen'], true) && $outlet !== 'Restaurant') fail(403, 'Bar and laundry orders are handled by their own staff.');
  if ($role === 'Bar' && $outlet !== 'Bar') fail(403, 'The bar can only take bar and lounge orders.');
  if ($role === 'Housekeeping' && $outlet !== 'Laundry') fail(403, 'Housekeeping handles laundry orders.');
  if (in_array($role, ['Accounts', 'Supply officer'], true)) fail(403, 'Your role does not take orders.');
}
/** the room-service charge (10% unless the manager changes it) applies to room-service food and drink only */
function order_service_charge(string $where, string $outlet, float $subtotal): float {
  if ($outlet !== 'Restaurant') return 0.0;
  // room service has its own charge; dine-in and takeaway use the separate restaurant rule (0% unless the manager sets one)
  $pct = str_starts_with($where, 'Room ') ? (float)policy()['roomServicePct'] : (float)policy()['diningServicePct'];
  return round($subtotal * $pct / 100, 2);
}

function act_saveOrder(array $b): array {
  $role = need('Restaurant', 'Bar', 'Manager', 'Front desk', 'Kitchen', 'Housekeeping');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $old = $id ? (row('select * from orders where id = ?', [$id]) ?? fail(404, 'Order not found')) : null;
  if ($old) {
    order_ok($role, $old['location'], $old['outlet']);
    if (!in_array($old['status'], ['new', 'preparing', 'served'], true)) fail(400, 'This order is already settled.');
  }
  if ($role === 'Kitchen') {   // the kitchen moves orders along; waiters take them
    if (!$old) fail(403, 'Waiters take new orders; the kitchen updates their progress.');
    q('update orders set status = ? where id = ?', [one_of($b, 'status', ['new', 'preparing', 'served']), $id]);
    return o_ord(row('select * from orders where id = ?', [$id]));
  }
  $outlet = ['Bar' => 'Bar', 'Housekeeping' => 'Laundry'][$role] ?? (in_array($b['outlet'] ?? '', ['Bar', 'Laundry'], true) ? $b['outlet'] : 'Restaurant');
  if ($old) $outlet = $old['outlet'];
  $where = str_in($b, 'where', 60);
  order_ok($role, $where, $outlet);
  $items = $b['items'] ?? null;
  if (!is_array($items) || !$items || count($items) > 100) fail(400, 'Add at least one item');
  $clean = []; $sub = 0.0;
  foreach ($items as $it) {
    if (!is_array($it)) fail(400, 'Bad order item');
    $line = ['name' => str_in($it, 'name', 120), 'qty' => int_in($it, 'qty', 1, 999), 'price' => num_in($it, 'price', 0, 1e9)];
    if (!empty($it['id'])) $line['id'] = int_in($it, 'id', 1);
    $sub += $line['qty'] * $line['price']; $clean[] = $line;
  }
  $sc = order_service_charge($where, $outlet, $sub);
  $vals = [$where, json_encode($clean, JSON_UNESCAPED_UNICODE), $sub + $sc, $sc, one_of($b, 'status', ['new', 'preparing', 'served'])];
  if ($id) {
    q('update orders set location=?, items=?, total=?, service_charge=?, status=? where id=?', [...$vals, $id]);
  } else {
    q('insert into orders (location, items, total, service_charge, status, outlet, created_by) values (?,?,?,?,?,?,?)', [...$vals, $outlet, me()['id']]);
    $id = (int)db()->lastInsertId();
  }
  return o_ord(row('select * from orders where id = ?', [$id]));
}

/* the customer pays for an order there and then */
function act_payOrder(array $b): array {
  $role = need('Restaurant', 'Bar', 'Manager', 'Housekeeping', 'Accounts');
  $o = row('select * from orders where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Order not found');
  if (!in_array($role, ['Manager', 'Accounts'], true)) order_ok($role, $o['location'], $o['outlet']);
  if (!in_array($o['status'], ['new', 'preparing', 'served'], true)) fail(400, 'This order is already settled.');
  $method = one_of($b, 'method', PAY_METHODS);
  db()->beginTransaction();
  q("update orders set status = 'paid' where id = ?", [$o['id']]);
  $pid = pay_insert(['payer' => $o['location'], 'dept' => ['Bar' => 'Bar', 'Laundry' => 'Laundry'][$o['outlet']] ?? 'Restaurant', 'method' => $method, 'amount' => (float)$o['total'], 'order_id' => $o['id']]);
  stock_sale($o);
  db()->commit();
  return ['order' => o_ord(row('select * from orders where id = ?', [$o['id']])), 'payment' => o_pay(row('select * from payments where id = ?', [$pid]))];
}

/* posting: an order goes on the bill of a checked-in guest (and their corporate account if the stay is corporate-billed) */
function act_postOrder(array $b): array {
  $role = need('Restaurant', 'Bar', 'Manager', 'Front desk', 'Housekeeping');
  $o = row('select * from orders where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Order not found');
  order_ok($role, $o['location'], $o['outlet']);
  if (!in_array($o['status'], ['new', 'preparing', 'served'], true)) fail(400, 'This order is already settled.');
  $resId = !empty($b['reservationId']) ? int_in($b, 'reservationId', 1) : null;
  // room-service and laundry orders know their room; a table or bar order names the guest's room
  $roomNo = preg_match('/^Room (\S+)/', $o['location'], $m) ? $m[1] : (str_in($b, 'roomNo', 10, false) ?: null);
  if (!$resId && $roomNo)
    $resId = val("select id from reservations where room_no = ? and status = 'checked-in' order by check_in desc limit 1", [$roomNo]);
  if (!$resId && $roomNo) fail(400, "No guest is checked in to room $roomNo. Take payment instead.");
  $dept = $o['outlet'] === 'Laundry' ? 'Laundry' : ($o['outlet'] === 'Bar' ? 'Bar' : (str_starts_with($o['location'], 'Room ') ? 'Room service' : 'Restaurant'));
  $list = implode(', ', array_map(fn($x) => "{$x['qty']}× {$x['name']}", json_decode($o['items'], true) ?: []));
  // a non-resident from an approved organisation (e.g. an officer dining at the restaurant) charged straight to the account
  if (!$resId && !empty($b['corporateId'])) {
    $c = corp_check(int_in($b, 'corporateId', 1), (float)$o['total']);
    $guest = str_in($b, 'guest', 120);
    db()->beginTransaction();
    q('insert into charges (reservation_id, corporate_id, guest, dept, description, amount, service_charge, order_id, created_by) values (null,?,?,?,?,?,?,?,?)',
      [$c['id'], $guest, $dept, mb_substr("O-{$o['id']} · {$o['location']} · $list", 0, 255), $o['total'], $o['service_charge'], $o['id'], me()['id']]);
    $cid = (int)db()->lastInsertId();
    q("update orders set status = 'charged' where id = ?", [$o['id']]);
    stock_sale($o);
    db()->commit();
    audit('posted to account', 'charge', $cid, "$dept " . money((float)$o['total']) . " · $guest · {$c['name']}");
    return ['order' => o_ord(row('select * from orders where id = ?', [$o['id']])), 'reservation' => null];
  }
  if (!$resId) fail(400, 'Choose the in-house guest whose bill this goes on.');
  $r = row('select * from reservations where id = ?', [$resId]) ?? fail(404, 'Reservation not found');
  if ($r['status'] !== 'checked-in') fail(400, "{$r['guest']} is not checked in, so nothing can be added to their bill.");
  $corp = $r['billing'] === 'corporate' ? (int)$r['corporate_id'] : null;
  if ($corp) corp_check($corp, (float)$o['total']);
  db()->beginTransaction();
  q('insert into charges (reservation_id, corporate_id, guest, dept, description, amount, service_charge, order_id, created_by) values (?,?,?,?,?,?,?,?,?)',
    [$r['id'], $corp, $r['guest'], $dept, mb_substr("O-{$o['id']} · {$o['location']} · $list", 0, 255), $o['total'], $o['service_charge'], $o['id'], me()['id']]);
  $cid = (int)db()->lastInsertId();
  q("update orders set status = 'charged', reservation_id = ? where id = ?", [$r['id'], $o['id']]);
  stock_sale($o);
  db()->commit();
  audit('posted to bill', 'charge', $cid, "$dept " . money((float)$o['total']) . " · {$r['guest']} (R-{$r['id']})" . ($corp ? ' · corporate' : ''));
  return ['order' => o_ord(row('select * from orders where id = ?', [$o['id']])), 'reservation' => o_res(row(RES_SELECT . ' where r.id = ?', [$r['id']]))];
}
function act_chargeOrder(array $b): array { return act_postOrder($b); }   // name used by older portal pages

/* cancel an order: staff can void an order the kitchen hasn't started; after that only a manager, always with a reason */
function act_voidOrder(array $b): array {
  $role = need('Restaurant', 'Bar', 'Manager', 'Front desk', 'Housekeeping');
  $o = row('select * from orders where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Order not found');
  if ($role !== 'Manager') order_ok($role, $o['location'], $o['outlet']);
  if (!in_array($o['status'], ['new', 'preparing', 'served'], true)) fail(400, 'A settled order cannot be voided. A manager can reverse the bill charge or approve a refund.');
  if ($role !== 'Manager' && $o['status'] !== 'new') fail(403, 'Once an order has been started, only a manager can void it.');
  $reason = str_in($b, 'reason', 255);
  q("update orders set status = 'void', void_reason = ?, void_by = ? where id = ?", [$reason, me()['id'], $o['id']]);
  audit('voided order', 'order', $o['id'], "{$o['location']} · " . money((float)$o['total']) . " · $reason");
  return o_ord(row('select * from orders where id = ?', [$o['id']]));
}

function act_addPayment(array $b): array {
  $role = need();
  $dept = one_of($b, 'dept', DEPTS);
  if (!dept_ok($role, $dept)) fail(403, 'Your role cannot record payments for this department.');
  $resId = !empty($b['reservationId']) ? int_in($b, 'reservationId', 1) : null;
  $confId = !empty($b['conferenceId']) ? int_in($b, 'conferenceId', 1) : null;
  if (!empty($b['orderId'])) fail(400, 'Use Take payment on the order instead.');
  if ($confId && $dept !== 'Conference') fail(400, 'Conference payments go to the Conference department.');
  if ($resId && $dept !== 'Accommodation') fail(400, 'Room payments go to the Accommodation department.');
  $date = !empty($b['date']) ? date_in($b, 'date') : date('Y-m-d');
  $id = pay_insert(['date' => $date, 'payer' => str_in($b, 'guest', 120), 'dept' => $dept, 'method' => one_of($b, 'method', PAY_METHODS),
    'amount' => num_in($b, 'amount', 0.01, 1e10), 'reservation_id' => $resId, 'conference_id' => $confId]);
  return o_pay(row('select * from payments where id = ?', [$id]));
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
/* price per day for each hall */
function conf_prices(): array {
  $old = json_decode(setting('conf_prices', ''), true);
  $day = is_numeric($old['Full day'] ?? null) ? (float)$old['Full day'] : 90000;
  $d = ['Banquet hall' => $day, 'Conference hall' => $day];
  $saved = json_decode(setting('hall_prices', ''), true);
  foreach (HALLS as $h) if (isset($saved[$h]) && is_numeric($saved[$h])) $d[$h] = (float)$saved[$h];
  return $d;
}

function act_saveConfPrices(array $b): array {
  need('Manager');
  $old = conf_prices(); $new = [];
  foreach (HALLS as $h) { $new[$h] = num_in($b, $h, 0, 1e9); log_price("$h · per day", 'Conference', (float)$old[$h], $new[$h]); }
  set_setting('hall_prices', json_encode($new));
  return conf_prices();
}

function act_saveConference(array $b): array {
  $role = need('Front desk', 'Manager');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $client = str_in($b, 'client', 120); $phone = str_in($b, 'phone', 40, false);
  if ($phone === '') fail(400, "Enter the client's phone number.");
  $email = email_in($b);
  $date = date_in($b, 'date'); $venue = one_of($b + ['venue' => 'Banquet hall'], 'venue', HALLS); $session = 'Full day';
  $status = one_of($b, 'status', ['pending', 'confirmed', 'completed', 'cancelled']);
  if (!$id && $date < date('Y-m-d')) fail(400, 'Choose today or a later date.');
  $old = $id ? (row('select * from conference_bookings where id = ?', [$id]) ?? fail(404, 'Booking not found')) : null;
  // each hall is hired for the whole day: one event per hall per day
  if (in_array($status, ['pending', 'confirmed'], true)) {
    $clash = row("select id, client from conference_bookings where venue = ? and event_date = ? and status in ('pending','confirmed') and id <> ? limit 1", [$venue, $date, $id ?? 0]);
    if ($clash) fail(409, "The $venue is already booked that day ({$clash['client']}, C-{$clash['id']}).");
  }
  // the price is negotiated: front desk records a quote, a manager approves the agreed price
  $amount = num_in($b, 'amount', 0, 1e10);
  $priceChanged = !$old || abs((float)$old['amount'] - $amount) > 0.004;
  if ($role === 'Manager') { $priceStatus = 'approved'; }
  else { $priceStatus = $priceChanged ? 'quote' : $old['price_status']; }
  if ($role !== 'Manager' && $status === 'confirmed' && ($old['status'] ?? null) !== 'confirmed') $status = 'pending';   // confirmed once the price is approved and the deposit paid
  $pay = null;
  if (is_array($b['payment'] ?? null) && (float)($b['payment']['amount'] ?? 0) > 0) $pay = [num_in($b['payment'], 'amount', 0.01, 1e10), one_of($b['payment'], 'method', PAY_METHODS)];
  $vals = [$venue, $client, $phone, $date, $session, int_in($b, 'guests', 0, 5000), $amount, $status, str_in($b, 'notes', 2000, false) ?: null,
    str_in($b, 'eventType', 60, false) ?: null, str_in($b, 'layout', 60, false) ?: null, str_in($b, 'equipment', 255, false) ?: null];
  db()->beginTransaction();
  $cust = upsert_customer($client, $phone, $email);
  if ($id) {
    q('update conference_bookings set venue=?, client=?, phone=?, event_date=?, session=?, guests=?, amount=?, status=?, notes=?, event_type=?, layout=?, equipment=?, customer_id=? where id=?', [...$vals, $cust, $id]);
  } else {
    q('insert into conference_bookings (venue, client, phone, event_date, session, guests, amount, status, notes, event_type, layout, equipment, customer_id, created_by) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [...$vals, $cust, me()['id']]);
    $id = (int)db()->lastInsertId();
  }
  if ($priceChanged) {
    if ($priceStatus === 'quote') q("update conference_bookings set price_status = 'quote', quoted_amount = ? where id = ?", [$amount, $id]);
    else q("update conference_bookings set price_status = 'approved', approved_by = ?, approved_at = now() where id = ?", [me()['id'], $id]);
    audit($priceStatus === 'quote' ? 'quoted' : 'approved price', 'banquet', $id, "$client · " . money($amount) . ($priceStatus === 'quote' ? ' · awaiting manager approval' : ''));
  }
  if ($pay) pay_insert(['payer' => $client, 'dept' => 'Conference', 'method' => $pay[1], 'amount' => $pay[0], 'conference_id' => $id]);
  conf_auto_confirm($id);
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
  $role = need('Restaurant', 'Bar', 'Manager', 'Housekeeping');
  $id = isset($b['id']) && $b['id'] ? int_in($b, 'id', 1) : null;
  $outlet = in_array($b['outlet'] ?? '', ['Bar', 'Laundry'], true) ? $b['outlet'] : 'Restaurant';
  $avail = !array_key_exists('available', $b) || bool_in($b, 'available');
  if ($id) {
    $old = row('select * from menu_items where id = ?', [$id]) ?? fail(404, 'Dish not found');
    if ($role !== 'Manager') {   // staff switch their own items on and off; prices and names are the manager's
      if ($old['outlet'] !== (['Bar' => 'Bar', 'Housekeeping' => 'Laundry'][$role] ?? 'Restaurant')) fail(403, 'That item is on another menu.');
      if (str_in($b, 'name', 120) !== $old['name'] || abs(num_in($b, 'price', 0, 1e9) - (float)$old['price']) > 0.004) fail(403, 'Only a manager can change menu prices or names');
      q('update menu_items set available = ? where id = ?', [$avail ? 1 : 0, $id]);
      return o_menu(row('select * from menu_items where id = ?', [$id]));
    }
  } elseif ($role !== 'Manager') fail(403, 'Only a manager can add dishes');
  $area = $outlet === 'Bar' ? one_of($b, 'area', BAR_AREAS) : null;
  $name = str_in($b, 'name', 120); $cat = str_in($b, 'cat', 60, false) ?: 'Mains';
  $price = num_in($b, 'price', 0, 1e9);
  if ($id) {
    q('update menu_items set name=?, category=?, price=?, available=?, outlet=?, area=? where id=?', [$name, $cat, $price, $avail ? 1 : 0, $outlet, $area, $id]);
    log_price(mb_substr($name . ($area ? " ($area)" : ''), 0, 120), 'Menu', (float)$old['price'], $price);
  } else {
    // after the last item of its category, so it shows with its neighbours
    $sort = (int)(val('select max(sort) from menu_items where outlet = ? and area <=> ? and category = ?', [$outlet, $area, $cat]) ?? val('select coalesce(max(sort), 0) + 1 from menu_items where sort < 9000'));
    q('insert into menu_items (name, category, price, available, outlet, area, sort) values (?,?,?,?,?,?,?)', [$name, $cat, $price, $avail ? 1 : 0, $outlet, $area, $sort]);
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
  $old = row('select * from staff where id = ?', [$id]) ?? fail(404, 'Staff member not found');
  q('update staff set role = ?, active = ? where id = ?', [$role, $active ? 1 : 0, $id]);
  if (!$active) q('delete from sessions where staff_id = ?', [$id]);   // switched off = signed out everywhere at once
  // The role is read afresh on every request, so the new role's pages and permissions apply at once; the audit log
  // records what changed.
  $who = staff_label($old); $was = $old['role'] ?: 'no role'; $now = $role ?: 'no role';
  if ($was !== $now) audit('changed role', 'staff', $id, "$who: $was → $now" . ($active ? '' : ' (access off)'));
  if ((bool)$old['active'] !== $active) audit($active ? 'switched access on' : 'switched access off', 'staff', $id, $who . ($active ? " as $now" : " (was $was)"));
  return o_staff(row('select * from staff where id = ?', [$id]));
}

function staff_label(array $r): string { return ($r['full_name'] ?: $r['email']) . ($r['full_name'] ? " ({$r['email']})" : ''); }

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
  $new = row('select * from staff where id = ?', [(int)db()->lastInsertId()]);
  audit('added staff', 'staff', $new['id'], staff_label($new) . " as $role");
  return o_staff($new);
}

function act_setStaffPassword(array $b): array {
  need('Manager');
  $id = int_in($b, 'userId', 1);
  $hash = staff_password($b);
  if (!val('select 1 from staff where id = ?', [$id])) fail(404, 'Staff member not found');
  q('update staff set password_hash = ? where id = ?', [$hash, $id]);
  audit('reset password', 'staff', $id, staff_label(row('select * from staff where id = ?', [$id])));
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
  need('Manager', 'Accounts');
  $from = date_in($b, 'from'); $to = date_in($b, 'to');
  if ($to < $from) fail(400, 'The report period ends before it starts.');
  $end = date('Y-m-d', strtotime("$to +1 day"));
  return [
    'payments' => array_map('o_pay', rows('select * from payments where paid_on between ? and ? order by paid_on, id limit 20000', [$from, $to])),
    'orders' => array_map('o_ord', rows("select * from orders where status = 'paid' and created_at >= ? and created_at < ? limit 20000", [$from, $end])),
    'reservations' => array_map('o_res', rows("select * from reservations where status in ('checked-in','checked-out') and check_in <= ? and check_out > ? limit 20000", [$to, $from])),
    'types' => array_map('o_type', rows('select * from room_types order by sort')),
    'roomCount' => (int)val('select count(*) from rooms'),
    'expenses' => array_map('o_exp', rows('select * from expenses where spent_on between ? and ? order by spent_on limit 20000', [$from, $to])),
    'refunds' => array_map('o_adj', rows("select * from adjustments where kind = 'refund' and status = 'approved' and decided_at >= ? and decided_at < ? limit 20000", [$from, $end])),
  ];
}
