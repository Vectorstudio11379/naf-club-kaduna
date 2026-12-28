<?php
/* NAF Club Kaduna — hotel workflows added from the client's Workflow Upgrade document (Dec 2026):
     categories & discounts with service-ID photos, telephone payment deadlines, housekeeping,
     corporate accounts with posting and accumulated billing, group bookings, guest bills (folios),
     room-service charge, laundry, bar stock, kitchen & bar requisitions, expenses, cashier shifts,
     refunds/write-offs with approval, banquet quotations, finance dashboard and the audit trail.
   Loaded by api/index.php; every act_* here is an API action like the ones in index.php. */
declare(strict_types=1);

const CATEGORIES = ['Regular', 'Military', 'Paramilitary', 'NGO'];
const CORP_CATEGORIES = ['Military', 'Paramilitary', 'NGO', 'Corporate'];
const ROOM_LABEL = ['available' => 'available', 'occupied' => 'occupied', 'dirty' => 'dirty', 'cleaning' => 'being cleaned', 'inspection' => 'awaiting inspection', 'maintenance' => 'under maintenance'];
/** posted charges: services on a guest's bill, with what has been paid and written off */
const CHG_SELECT = "select c.*,
  (select coalesce(sum(p.amount), 0) from payments p where p.charge_id = c.id) as paid,
  (select coalesce(sum(a.amount), 0) from adjustments a where a.charge_id = c.id and a.kind = 'write-off' and a.status = 'approved') as written_off
  from charges c";

/* =====================================================================
   shared helpers
   ===================================================================== */
function audit(string $action, string $entity, $id, string $detail = ''): void {
  $m = me();
  q('insert into audit_log (staff_id, action, entity, entity_id, detail) values (?,?,?,?,?)',
    [$m ? $m['id'] : null, $action, $entity, $id === null ? null : (string)$id, mb_substr($detail, 0, 500)]);
}
function money(float $n): string { return '₦' . number_format(round($n)); }

/** rules the manager can change (decisions from section 21 of the client's document) */
function policy(): array {
  $d = ['discounts' => ['Military' => 25, 'Paramilitary' => 15, 'NGO' => 10], 'discountScope' => 'accommodation',
    'roomServicePct' => 10, 'diningServicePct' => 0, 'deadlineHour' => 18, 'checkoutBalance' => 'manager', 'banquetDeposit' => 50,
    'postingApprovalAbove' => 0];
  $s = json_decode(setting('policy', '') ?? '', true);
  if (is_array($s)) {
    foreach (['Military', 'Paramilitary', 'NGO'] as $k) if (isset($s['discounts'][$k]) && is_numeric($s['discounts'][$k])) $d['discounts'][$k] = (float)$s['discounts'][$k];
    foreach (['roomServicePct', 'diningServicePct', 'deadlineHour', 'banquetDeposit', 'postingApprovalAbove'] as $k) if (isset($s[$k]) && is_numeric($s[$k])) $d[$k] = (float)$s[$k];
    if (in_array($s['checkoutBalance'] ?? '', ['manager', 'anyone'], true)) $d['checkoutBalance'] = $s['checkoutBalance'];
  }
  return $d;
}
function discount_for(string $category): float { return (float)(policy()['discounts'][$category] ?? 0); }

/** unpaid phone bookings must be paid by 6 PM on the day they are made (after 6 PM: by 6 PM the next day) */
function phone_deadline(): string {
  $h = (int)policy()['deadlineHour'];
  $t = strtotime(date('Y-m-d') . sprintf(' %02d:00:00', $h));
  if (time() >= $t) $t = strtotime('+1 day', $t);
  return date('Y-m-d H:i:s', $t);
}

/** unpaid phone bookings past their deadline become expired (runs on every portal refresh) */
function expire_bookings(): void {
  $list = rows("select id from reservations r where status = 'pending' and deadline is not null and deadline < now()
    and not exists (select 1 from payments p where p.reservation_id = r.id)");
  foreach ($list as $r) {
    q("update reservations set status = 'expired' where id = ? and status = 'pending'", [$r['id']]);
    q('insert into audit_log (staff_id, action, entity, entity_id, detail) values (null, ?, ?, ?, ?)', ['expired', 'reservation', $r['id'], 'Payment deadline passed without payment']);
  }
}

/** how many rooms of a type are free for every night of a stay */
function rooms_free(int $typeId, string $in, string $out, int $exceptRes = 0): int {
  $total = (int)val("select count(*) from rooms where type_id = ? and status <> 'maintenance'", [$typeId]);
  $taken = (int)val("select count(*) from reservations where type_id = ? and status in ('pending', 'confirmed', 'checked-in')
    and check_in < ? and check_out > ? and id <> ?", [$typeId, $out, $in, $exceptRes]);
  return $total - $taken;
}

/* ---------- uploads (service IDs, receipts): kept in api/private/uploads, which the web server never serves ---------- */
function upload_dir(): string {
  $d = __DIR__ . '/uploads';
  if (!is_dir($d)) { mkdir($d, 0750, true); file_put_contents("$d/.htaccess", "Require all denied\n"); }
  return $d;
}
function save_upload(string $dataUrl, string $prefix): string {
  if (!preg_match('#^data:(image/jpeg|image/png|image/webp|application/pdf);base64,([A-Za-z0-9+/=\r\n]+)$#', $dataUrl, $m)) fail(400, 'Attach a photo (JPG or PNG) or a PDF.');
  $bin = base64_decode($m[2], true);
  if ($bin === false || strlen($bin) < 100) fail(400, 'That file could not be read. Please try again.');
  if (strlen($bin) > 4 * 1024 * 1024) fail(413, 'That file is too large (4 MB at most).');
  $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'application/pdf' => 'pdf'][$m[1]];
  if ($ext === 'pdf' ? !str_starts_with($bin, '%PDF') : !@getimagesizefromstring($bin)) fail(400, 'That file is not a valid photo or PDF.');
  $name = $prefix . '-' . bin2hex(random_bytes(12)) . '.' . $ext;
  file_put_contents(upload_dir() . '/' . $name, $bin);
  return $name;
}
function read_upload(?string $name): ?string {
  if (!$name || !preg_match('/^[a-z]+-[a-f0-9]{24}\.(jpg|png|webp|pdf)$/', $name)) return null;
  $f = upload_dir() . '/' . $name;
  if (!is_file($f)) return null;
  $mime = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'pdf' => 'application/pdf'][pathinfo($name, PATHINFO_EXTENSION)];
  return "data:$mime;base64," . base64_encode((string)file_get_contents($f));
}

/* ---------- payments: every payment goes through here ----------
   Cash and POS are verified by whoever takes them. A transfer is verified when Accounts or a manager
   confirms the money arrived; only verified payments confirm a booking. */
function pay_insert(array $p): int {
  $role = my_role(); $me = (int)me()['id'];
  $verified = $p['method'] !== 'Transfer' || in_array($role, ['Manager', 'Accounts'], true);
  $shift = val('select id from cash_shifts where staff_id = ? and closed_at is null order by id desc limit 1', [$me]);
  q('insert into payments (paid_on, payer, dept, method, amount, reservation_id, order_id, conference_id, charge_id, corporate_payment_id,
       created_by, verified_by, verified_at, shift_id) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [$p['date'] ?? date('Y-m-d'), $p['payer'], $p['dept'], $p['method'], $p['amount'], $p['reservation_id'] ?? null, $p['order_id'] ?? null,
     $p['conference_id'] ?? null, $p['charge_id'] ?? null, $p['corporate_payment_id'] ?? null, $me,
     $verified ? $me : null, $verified ? date('Y-m-d H:i:s') : null, $shift ?: null]);
  $id = (int)db()->lastInsertId();
  if ($verified) after_verified($id);
  return $id;
}
/** a verified payment confirms a provisional booking or a banquet booking whose deposit is now covered */
function after_verified(int $payId): void {
  $p = row('select * from payments where id = ?', [$payId]);
  if ($p['reservation_id'] && !$p['charge_id'] && !$p['order_id']
      && q("update reservations set status = 'confirmed' where id = ? and status = 'pending'", [$p['reservation_id']])->rowCount())
    audit('confirmed', 'reservation', $p['reservation_id'], 'Confirmed automatically: payment ' . money((float)$p['amount']) . ' verified');
  if ($p['conference_id']) conf_auto_confirm((int)$p['conference_id']);
}
function conf_auto_confirm(int $id): void {
  $k = row("select k.*, (select coalesce(sum(amount), 0) from payments p where p.conference_id = k.id and p.verified_at is not null) as vpaid
    from conference_bookings k where id = ?", [$id]);
  if (!$k || $k['status'] !== 'pending' || $k['price_status'] !== 'approved' || (float)$k['amount'] <= 0) return;
  if ((float)$k['vpaid'] + 0.004 >= (float)$k['amount'] * policy()['banquetDeposit'] / 100) {
    q("update conference_bookings set status = 'confirmed' where id = ?", [$id]);
    audit('confirmed', 'banquet', $id, 'Confirmed automatically: deposit received');
  }
}
function pay_dept(string $chargeDept): string {
  return ['Room service' => 'Restaurant', 'Restaurant' => 'Restaurant', 'Bar' => 'Bar', 'Laundry' => 'Laundry', 'Conference' => 'Conference'][$chargeDept] ?? 'Other';
}

/* ---------- corporate balances ---------- */
/** every unpaid item an account owes, oldest first: corporate-billed stays and services posted to it */
function corp_items(int $id, bool $all = false): array {
  $c = row('select * from corporate_accounts where id = ?', [$id]);
  $terms = (int)($c['terms_days'] ?? 30); $items = [];
  foreach (rows(RES_SELECT . " where r.corporate_id = ? and r.billing = 'corporate' and r.status not in ('cancelled', 'expired') order by r.check_in", [$id]) as $r) {
    $owed = max(0, (float)$r['amount'] - (float)$r['paid'] - (float)$r['written_off']);
    if (!$all && $owed < 0.005) continue;
    $type = val('select name from room_types where id = ?', [$r['type_id']]);
    $n = max(1, (int)((strtotime($r['check_out']) - strtotime($r['check_in'])) / 86400));
    $items[] = ['kind' => 'room', 'id' => (int)$r['id'], 'ref' => 'R-' . $r['id'], 'guest' => $r['guest'], 'date' => $r['check_out'],
      'groupId' => nid($r['group_id']), 'room' => $r['room_no'] ?? '', 'dept' => 'Accommodation',
      'description' => "$type · $n night" . ($n > 1 ? 's' : '') . " · {$r['check_in']} to {$r['check_out']}" . ($r['discount_pct'] > 0 ? " · {$r['category']} " . (float)$r['discount_pct'] . '% off' : ''),
      'amount' => (float)$r['amount'], 'paid' => (float)$r['paid'], 'writtenOff' => (float)$r['written_off'], 'owed' => $owed,
      'due' => date('Y-m-d', strtotime($r['check_out'] . " +$terms days")), 'status' => $r['status']];
  }
  foreach (rows(CHG_SELECT . ' where c.corporate_id = ? and c.void_at is null order by c.created_at', [$id]) as $ch) {
    $owed = max(0, (float)$ch['amount'] - (float)$ch['paid'] - (float)$ch['written_off']);
    if (!$all && $owed < 0.005) continue;
    $d = substr($ch['created_at'], 0, 10);
    $items[] = ['kind' => 'charge', 'id' => (int)$ch['id'], 'ref' => 'S-' . $ch['id'], 'guest' => $ch['guest'], 'date' => $d,
      'reservationId' => nid($ch['reservation_id']), 'dept' => $ch['dept'], 'description' => $ch['description'],
      'amount' => (float)$ch['amount'], 'paid' => (float)$ch['paid'], 'writtenOff' => (float)$ch['written_off'], 'owed' => $owed,
      'due' => date('Y-m-d', strtotime("$d +$terms days"))];
  }
  usort($items, fn($a, $b) => strcmp($a['date'], $b['date']) ?: $a['id'] <=> $b['id']);
  return $items;
}
function corp_balance(int $id): array {
  $items = corp_items($id); $today = date('Y-m-d');
  $owed = array_sum(array_column($items, 'owed'));
  $over = array_filter($items, fn($i) => $i['due'] < $today);
  return ['owed' => $owed, 'overdue' => array_sum(array_column($over, 'owed')), 'credit' => (float)val('select coalesce(sum(unallocated), 0) from corporate_payments where corporate_id = ?', [$id]),
    'oldestDue' => $items ? min(array_column($items, 'due')) : null, 'items' => count($items)];
}
/** posting to an account needs a manager's approval and stays within its credit limit */
function corp_check(int $corpId, float $adding): array {
  $c = row('select * from corporate_accounts where id = ?', [$corpId]) ?? fail(404, 'Corporate account not found');
  if (!$c['active']) fail(409, "{$c['name']} is switched off.");
  if (!$c['posting_approved']) fail(409, "{$c['name']} is not approved for posting yet. A manager approves it on the Corporate page.");
  $limit = (float)policy()['postingApprovalAbove'];
  if ($limit > 0 && $adding > $limit + 0.004 && (me()['role'] ?? '') !== 'Manager')
    fail(403, 'Charges over ' . money($limit) . ' to a corporate account need a manager. Ask a manager to post this one.');
  if ($c['credit_limit'] !== null && $adding > 0) {
    $bal = corp_balance($corpId)['owed'];
    if ($bal + $adding > (float)$c['credit_limit'] + 0.004)
      fail(409, "This would take {$c['name']} to " . money($bal + $adding) . ' owed, over its ' . money((float)$c['credit_limit']) . ' credit limit. A manager can raise the limit.');
  }
  return $c;
}

/* ---------- stock ---------- */
function stock_move(int $itemId, float $change, string $kind, string $ref, string $note = ''): void {
  q('update stock_items set qty = qty + ? where id = ?', [$change, $itemId]);
  q('insert into stock_moves (item_id, qty_change, kind, ref, note, balance, created_by) values (?,?,?,?,?,?,?)',
    [$itemId, $change, $kind, $ref, $note ?: null, (float)val('select qty from stock_items where id = ?', [$itemId]), me()['id'] ?? null]);
}
function stock_item_for(string $store, string $name, string $unit = 'pcs'): int {
  $id = val('select id from stock_items where store = ? and name = ?', [$store, $name]);
  if ($id) return (int)$id;
  q('insert into stock_items (name, unit, store) values (?,?,?)', [$name, $unit ?: 'pcs', $store]);
  return (int)db()->lastInsertId();
}
/** a completed bar sale takes the drinks out of bar stock */
function stock_sale(array $o): void {
  if ($o['outlet'] !== 'Bar') return;
  foreach (json_decode($o['items'], true) ?: [] as $it) {
    $m = !empty($it['id']) ? row("select * from menu_items where id = ? and outlet = 'Bar'", [(int)$it['id']])
                           : row("select * from menu_items where name = ? and outlet = 'Bar' limit 1", [$it['name'] ?? '']);
    if ($m && $m['stock_item_id']) stock_move((int)$m['stock_item_id'], -(float)$it['qty'] * (float)$m['stock_qty'], 'sale', 'O-' . $o['id'], $it['name']);
  }
}

/* =====================================================================
   policy (manager), audit trail (manager)
   ===================================================================== */
function act_policy(array $b): array { need(); return policy(); }
function act_savePolicy(array $b): array {
  need('Manager');
  $old = policy();
  $new = ['discounts' => [], 'roomServicePct' => num_in($b, 'roomServicePct', 0, 50), 'diningServicePct' => (($b['diningServicePct'] ?? '') !== '' ? num_in($b, 'diningServicePct', 0, 50) : 0),
    'postingApprovalAbove' => (($b['postingApprovalAbove'] ?? '') !== '' ? num_in($b, 'postingApprovalAbove', 0, 1e10) : 0), 'deadlineHour' => int_in($b, 'deadlineHour', 6, 23),
    'checkoutBalance' => one_of($b, 'checkoutBalance', ['manager', 'anyone']), 'banquetDeposit' => num_in($b, 'banquetDeposit', 0, 100), 'discountScope' => 'accommodation'];
  foreach (['Military', 'Paramilitary', 'NGO'] as $k) $new['discounts'][$k] = num_in($b['discounts'] ?? [], $k, 0, 90);
  set_setting('policy', json_encode($new));
  $chg = [];
  foreach (['Military', 'Paramilitary', 'NGO'] as $k) if ($old['discounts'][$k] != $new['discounts'][$k]) $chg[] = "$k discount {$old['discounts'][$k]}% → {$new['discounts'][$k]}%";
  foreach (['diningServicePct' => 'Restaurant service charge', 'postingApprovalAbove' => 'Posting approval threshold', 'roomServicePct' => 'Room-service charge', 'deadlineHour' => 'Phone deadline hour', 'banquetDeposit' => 'Banquet deposit', 'checkoutBalance' => 'Check-out with balance'] as $k => $l)
    if ($old[$k] != $new[$k]) $chg[] = "$l {$old[$k]} → {$new[$k]}";
  if ($chg) audit('changed policy', 'settings', null, implode('; ', $chg));
  return policy();
}
function act_audit(array $b): array {
  need('Manager');
  $where = ''; $args = [];
  if (!empty($b['entity'])) { $where = ' where a.entity = ?'; $args[] = str_in($b, 'entity', 30); }
  return array_map(fn($r) => ['at' => $r['at'], 'by' => $r['staff_id'] ? ($r['full_name'] ?: $r['email']) : 'System', 'action' => $r['action'],
    'entity' => $r['entity'], 'entityId' => $r['entity_id'], 'detail' => $r['detail'] ?? ''],
    rows("select a.*, s.full_name, s.email from audit_log a left join staff s on s.id = a.staff_id$where order by a.id desc limit 400", $args));
}

/* =====================================================================
   guest categories and service-ID verification (front desk, manager)
   ===================================================================== */
function act_verifyId(array $b): array {
  need('Front desk', 'Manager');
  $id = int_in($b, 'customerId', 1);
  $c = row('select * from customers where id = ?', [$id]) ?? fail(404, 'Customer not found');
  $cat = one_of($b, 'category', CATEGORIES);
  $no = str_in($b, 'serviceNo', 60, false); $org = str_in($b, 'org', 160, false);
  $photo = null;
  if (in_array($cat, ['Military', 'Paramilitary'], true)) {
    if ($no === '') fail(400, 'Enter the service number shown on the ID.');
    if ($org === '') fail(400, 'Enter the service, e.g. Nigerian Air Force or NSCDC.');
    if (empty($b['photo']) && !$c['id_photo']) fail(400, 'Take a photo of the service ID.');
    if (!empty($b['photo'])) $photo = save_upload((string)$b['photo'], 'id');
  }
  if ($cat === 'NGO' && $org === '') fail(400, "Enter the NGO's name.");
  q('update customers set category = ?, service_no = ?, service_org = ?, id_photo = coalesce(?, id_photo), verified_by = ?, verified_at = now() where id = ?',
    [$cat, $no ?: null, $org ?: null, $photo, me()['id'], $id]);
  if ($photo && $c['id_photo']) @unlink(upload_dir() . '/' . $c['id_photo']);
  audit('verified ID', 'customer', $id, "$cat" . ($org ? " · $org" : '') . ($no ? " · $no" : '') . ($photo ? ' · photo taken' : ''));
  return act_customer(['id' => $id]);
}
function act_idPhoto(array $b): array {
  need('Front desk', 'Manager');
  $c = row('select id, id_photo from customers where id = ?', [int_in($b, 'customerId', 1)]) ?? fail(404, 'Customer not found');
  audit('viewed ID photo', 'customer', $c['id']);
  return ['photo' => read_upload($c['id_photo'])];
}

/* manager: extend a telephone booking's payment deadline, with the reason */
function act_extendDeadline(array $b): array {
  need('Manager');
  $id = int_in($b, 'id', 1);
  $r = row('select * from reservations where id = ?', [$id]) ?? fail(404, 'Reservation not found');
  if (!in_array($r['status'], ['pending', 'expired'], true)) fail(400, 'Only unpaid provisional bookings have a deadline.');
  $dl = str_in($b, 'deadline', 20);
  $t = strtotime(str_replace('T', ' ', $dl));
  if (!$t || $t <= time()) fail(400, 'Choose a new deadline in the future.');
  $reason = str_in($b, 'reason', 255);
  if ($r['status'] === 'expired' && rooms_free((int)$r['type_id'], $r['check_in'], $r['check_out'], $id) < 1) fail(409, 'That room type is now fully booked for those dates.');
  q("update reservations set deadline = ?, deadline_note = ?, status = 'pending' where id = ?", [date('Y-m-d H:i:s', $t), $reason, $id]);
  audit('extended deadline', 'reservation', $id, ($r['deadline'] ? "From {$r['deadline']} " : '') . 'to ' . date('Y-m-d H:i', $t) . " · $reason");
  return o_res(row(RES_SELECT . ' where r.id = ?', [$id]));
}

/* =====================================================================
   corporate accounts (front desk adds, manager approves posting, accounts settles)
   ===================================================================== */
function o_corp(array $c, bool $withBalance = true): array {
  $out = ['id' => (int)$c['id'], 'name' => $c['name'], 'organisation' => $c['organisation'], 'command' => $c['command'] ?? '', 'unit' => $c['unit'] ?? '',
    'category' => $c['category'], 'contactName' => $c['contact_name'] ?? '', 'contactPhone' => $c['contact_phone'] ?? '', 'contactEmail' => $c['contact_email'] ?? '',
    'postingApproved' => (bool)$c['posting_approved'], 'approvedBy' => nid($c['approved_by']), 'approvedAt' => $c['approved_at'],
    'creditLimit' => $c['credit_limit'] === null ? null : (float)$c['credit_limit'], 'termsDays' => (int)$c['terms_days'], 'active' => (bool)$c['active'], 'notes' => $c['notes'] ?? ''];
  if ($withBalance) $out['balance'] = corp_balance((int)$c['id']);
  return $out;
}
function act_corporates(array $b): array {
  need('Front desk', 'Manager', 'Accounts');
  return array_map('o_corp', rows('select * from corporate_accounts order by active desc, name limit 1000'));
}
function act_saveCorporate(array $b): array {
  $role = need('Front desk', 'Manager', 'Accounts');
  $id = !empty($b['id']) ? int_in($b, 'id', 1) : null;
  $vals = [str_in($b, 'name', 160), str_in($b, 'organisation', 160), str_in($b, 'command', 160, false) ?: null, str_in($b, 'unit', 160, false) ?: null,
    one_of($b, 'category', CORP_CATEGORIES), str_in($b, 'contactName', 120, false) ?: null, str_in($b, 'contactPhone', 40, false) ?: null,
    email_in(['email' => $b['contactEmail'] ?? '']) ?: null, str_in($b, 'notes', 2000, false) ?: null];
  if ($id) {
    if (!val('select 1 from corporate_accounts where id = ?', [$id])) fail(404, 'Corporate account not found');
    q('update corporate_accounts set name=?, organisation=?, command=?, unit=?, category=?, contact_name=?, contact_phone=?, contact_email=?, notes=? where id=?', [...$vals, $id]);
    audit('edited', 'corporate', $id, $vals[0]);
  } else {
    if (val('select 1 from corporate_accounts where name = ?', [$vals[0]])) fail(409, 'An account with this name already exists. Use it for repeat bookings.');
    q('insert into corporate_accounts (name, organisation, command, unit, category, contact_name, contact_phone, contact_email, notes, created_by) values (?,?,?,?,?,?,?,?,?,?)', [...$vals, me()['id']]);
    $id = (int)db()->lastInsertId();
    audit('created', 'corporate', $id, "{$vals[0]} · posting needs a manager's approval");
  }
  return act_corporate(['id' => $id]);
}
/* manager: approve (or withdraw) posting, set the credit limit and payment terms, switch the account on or off */
function act_approveCorporate(array $b): array {
  need('Manager');
  $id = int_in($b, 'id', 1);
  $c = row('select * from corporate_accounts where id = ?', [$id]) ?? fail(404, 'Corporate account not found');
  $ok = bool_in($b, 'postingApproved');
  $limit = isset($b['creditLimit']) && $b['creditLimit'] !== '' && $b['creditLimit'] !== null ? num_in($b, 'creditLimit', 0, 1e12) : null;
  $terms = int_in($b, 'termsDays', 0, 365); $active = !array_key_exists('active', $b) || bool_in($b, 'active');
  q('update corporate_accounts set posting_approved = ?, credit_limit = ?, terms_days = ?, active = ?,
     approved_by = if(? and not posting_approved, ?, approved_by), approved_at = if(? and not posting_approved, now(), approved_at) where id = ?',
    [$ok ? 1 : 0, $limit, $terms, $active ? 1 : 0, $ok ? 1 : 0, me()['id'], $ok ? 1 : 0, $id]);
  audit($ok ? ((int)$c['posting_approved'] ? 'updated credit' : 'approved posting') : 'withdrew posting', 'corporate', $id,
    "{$c['name']} · limit " . ($limit === null ? 'none' : money($limit)) . " · $terms days" . ($active ? '' : ' · switched off'));
  return act_corporate(['id' => $id]);
}
function act_corporate(array $b): array {
  need('Front desk', 'Manager', 'Accounts');
  $id = int_in($b, 'id', 1);
  $c = row('select * from corporate_accounts where id = ?', [$id]) ?? fail(404, 'Corporate account not found');
  $out = o_corp($c);
  $out['items'] = corp_items($id, true);
  $out['receipts'] = array_map(fn($p) => ['id' => (int)$p['id'], 'date' => $p['paid_on'], 'method' => $p['method'], 'amount' => (float)$p['amount'],
    'reference' => $p['reference'] ?? '', 'unallocated' => (float)$p['unallocated'], 'createdBy' => nid($p['created_by'])],
    rows('select * from corporate_payments where corporate_id = ? order by id desc limit 200', [$id]));
  $out['groups'] = array_map('o_group', rows('select * from group_bookings where corporate_id = ? order by check_in desc limit 100', [$id]));
  return $out;
}
/* accounts / manager: record a settlement from an organisation and allocate it, oldest first or to chosen items */
function act_corporatePay(array $b): array {
  need('Accounts', 'Manager');
  $id = int_in($b, 'id', 1);
  $c = row('select * from corporate_accounts where id = ?', [$id]) ?? fail(404, 'Corporate account not found');
  $amt = num_in($b, 'amount', 0.01, 1e12); $method = one_of($b, 'method', PAY_METHODS);
  $date = !empty($b['date']) ? date_in($b, 'date') : date('Y-m-d');
  $ref = str_in($b, 'reference', 120, false) ?: null;
  $items = corp_items($id);
  $pick = [];
  if (is_array($b['allocate'] ?? null) && $b['allocate']) {
    foreach ($b['allocate'] as $a) {
      $k = ($a['kind'] ?? '') === 'room' ? 'room' : 'charge'; $iid = (int)($a['id'] ?? 0);
      $it = current(array_filter($items, fn($i) => $i['kind'] === $k && $i['id'] === $iid)) ?: fail(400, 'One of the chosen items is already paid or not on this account.');
      $pick[] = [$it, min($it['owed'], num_in($a, 'amount', 0.01, 1e12))];
    }
  } else foreach ($items as $it) $pick[] = [$it, $it['owed']];
  db()->beginTransaction();
  q('insert into corporate_payments (corporate_id, paid_on, method, amount, reference, unallocated, created_by) values (?,?,?,?,?,?,?)', [$id, $date, $method, $amt, $ref, $amt, me()['id']]);
  $cp = (int)db()->lastInsertId(); $left = $amt; $n = 0;
  foreach ($pick as [$it, $want]) {
    $x = round(min($left, $want), 2); if ($x < 0.01) continue;
    pay_insert(['date' => $date, 'payer' => $c['name'], 'dept' => $it['kind'] === 'room' ? 'Accommodation' : pay_dept($it['dept']), 'method' => $method, 'amount' => $x,
      'reservation_id' => $it['kind'] === 'room' ? $it['id'] : ($it['reservationId'] ?? null), 'charge_id' => $it['kind'] === 'charge' ? $it['id'] : null, 'corporate_payment_id' => $cp]);
    $left = round($left - $x, 2); $n++;
    if ($left < 0.01) break;
  }
  q('update corporate_payments set unallocated = ? where id = ?', [max(0, $left), $cp]);
  db()->commit();
  audit('settlement', 'corporate', $id, money($amt) . " $method" . ($ref ? " ($ref)" : '') . " · paid $n item" . ($n === 1 ? '' : 's') . ($left >= 0.01 ? ' · ' . money($left) . ' kept as credit' : ''));
  return act_corporate(['id' => $id]);
}

/* =====================================================================
   group bookings (one corporate request, many rooms and guests)
   ===================================================================== */
function o_group(array $g): array {
  return ['id' => (int)$g['id'], 'name' => $g['name'], 'corporateId' => nid($g['corporate_id']), 'repName' => $g['rep_name'], 'repPhone' => $g['rep_phone'],
    'repEmail' => $g['rep_email'] ?? '', 'billing' => $g['billing'], 'checkIn' => $g['check_in'], 'checkOut' => $g['check_out'], 'notes' => $g['notes'] ?? '',
    'createdAt' => $g['created_at'], 'createdBy' => nid($g['created_by'])];
}
function act_groups(array $b): array {
  need('Front desk', 'Manager', 'Accounts');
  return array_map(function ($g) {
    $o = o_group($g);
    $s = row("select count(*) n, coalesce(sum(amount), 0) total from reservations where group_id = ? and status not in ('cancelled', 'expired')", [$g['id']]);
    $o['rooms'] = (int)$s['n']; $o['total'] = (float)$s['total'];
    $o['account'] = $g['corporate_id'] ? val('select name from corporate_accounts where id = ?', [$g['corporate_id']]) : '';
    return $o;
  }, rows('select * from group_bookings where check_out >= ? order by check_in desc limit 300', [date('Y-m-d', strtotime('-90 days'))]));
}
function act_group(array $b): array {
  need('Front desk', 'Manager', 'Accounts');
  $g = row('select * from group_bookings where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Group booking not found');
  $o = o_group($g);
  $o['account'] = $g['corporate_id'] ? o_corp(row('select * from corporate_accounts where id = ?', [$g['corporate_id']]), false) : null;
  $o['reservations'] = array_map('o_res', rows(RES_SELECT . ' where r.group_id = ? order by r.id', [$g['id']]));
  return $o;
}
/* creates the group (or adds rooms to it): rooms = [{typeId, guest, phone, guests}] — one line per room */
function act_saveGroup(array $b): array {
  need('Front desk', 'Manager');
  $gid = !empty($b['id']) ? int_in($b, 'id', 1) : null;
  $lines = $b['rooms'] ?? null;
  if (!is_array($lines) || !$lines || count($lines) > 120) fail(400, 'Add at least one room.');
  if ($gid) {
    $g = row('select * from group_bookings where id = ?', [$gid]) ?? fail(404, 'Group booking not found');
    [$in, $out, $billing, $corpId, $repPhone] = [$g['check_in'], $g['check_out'], $g['billing'], nid($g['corporate_id']), $g['rep_phone']];
  } else {
    $in = date_in($b, 'checkIn'); $out = date_in($b, 'checkOut');
    if ($out <= $in) fail(400, 'Check-out must be after check-in.');
    $corpId = !empty($b['corporateId']) ? int_in($b, 'corporateId', 1) : null;
    $billing = $corpId && ($b['billing'] ?? '') === 'corporate' ? 'corporate' : 'individual';
    $repPhone = str_in($b, 'repPhone', 40);
    if (phone_key($repPhone) === '') fail(400, "Enter the representative's phone number.");
  }
  $corp = $corpId ? (row('select * from corporate_accounts where id = ?', [$corpId]) ?? fail(404, 'Corporate account not found')) : null;
  $cat = $corp && in_array($corp['category'], ['Military', 'Paramilitary', 'NGO'], true) ? $corp['category'] : 'Regular';
  $pct = discount_for($cat);
  $nights = (int)((strtotime($out) - strtotime($in)) / 86400);
  // price every line, check rooms are free, and keep the account within its credit limit
  $need = []; $plan = []; $total = 0.0;
  foreach ($lines as $i => $l) {
    if (!is_array($l)) fail(400, 'Bad room line');
    $t = row('select * from room_types where id = ?', [int_in($l, 'typeId', 1)]) ?? fail(400, 'Unknown room type');
    $guests = int_in($l, 'guests', 1, 50);
    if ($guests > (int)$t['max_guests']) fail(400, "{$t['name']} allows at most {$t['max_guests']} guests (line " . ($i + 1) . ').');
    $need[$t['id']] = ($need[$t['id']] ?? 0) + 1;
    $gross = (float)$t['rate'] * $nights; $net = round($gross * (1 - $pct / 100), 2); $total += $net;
    $plan[] = [$t, str_in($l, 'guest', 120, false), str_in($l, 'phone', 40, false), $guests, $gross, $net];
  }
  foreach ($need as $tid => $n) {
    $free = rooms_free((int)$tid, $in, $out);
    if ($free < $n) fail(409, 'Only ' . max(0, $free) . ' ' . val('select name from room_types where id = ?', [$tid]) . " free for these dates; the group needs $n.");
  }
  if ($billing === 'corporate') corp_check($corpId, $total);
  db()->beginTransaction();
  if (!$gid) {
    q('insert into group_bookings (name, corporate_id, rep_name, rep_phone, rep_email, billing, check_in, check_out, notes, created_by) values (?,?,?,?,?,?,?,?,?,?)',
      [str_in($b, 'name', 160), $corpId, str_in($b, 'repName', 120), $repPhone, email_in(['email' => $b['repEmail'] ?? '']) ?: null, $billing, $in, $out,
       str_in($b, 'notes', 2000, false) ?: null, me()['id']]);
    $gid = (int)db()->lastInsertId();
  }
  $gname = val('select name from group_bookings where id = ?', [$gid]);
  $start = (int)val('select count(*) from reservations where group_id = ?', [$gid]);
  foreach ($plan as $k => [$t, $guest, $phone, $guests, $gross, $net]) {
    $guest = $guest ?: "$gname · guest " . ($start + $k + 1);
    $cust = phone_key($phone) !== '' ? upsert_customer($guest, $phone, '') : null;
    q("insert into reservations (guest, phone, type_id, check_in, check_out, guests, status, source, amount, notes, customer_id, created_by,
        group_id, corporate_id, billing, category, gross_amount, discount_pct) values (?,?,?,?,?,?,'confirmed','Corporate',?,?,?,?,?,?,?,?,?,?)",
      [$guest, $phone ?: $repPhone, $t['id'], $in, $out, $guests, $net, "Group: $gname", $cust, me()['id'], $gid, $corpId, $billing, $cat, $gross, $pct]);
  }
  db()->commit();
  audit($start ? 'added rooms' : 'created', 'group', $gid, count($plan) . " room(s) · $gname · " . money($total) . ($billing === 'corporate' ? ' · posted to ' . $corp['name'] : ''));
  return act_group(['id' => $gid]);
}

/* =====================================================================
   guest bill (folio): room charges, posted services, payments, refunds and write-offs
   ===================================================================== */
function o_chg(array $c): array {
  return ['id' => (int)$c['id'], 'reservationId' => nid($c['reservation_id']), 'corporateId' => nid($c['corporate_id']), 'guest' => $c['guest'], 'dept' => $c['dept'],
    'description' => $c['description'], 'amount' => (float)$c['amount'], 'serviceCharge' => (float)$c['service_charge'], 'orderId' => nid($c['order_id']),
    'paid' => (float)($c['paid'] ?? 0), 'writtenOff' => (float)($c['written_off'] ?? 0), 'createdAt' => $c['created_at'], 'createdBy' => nid($c['created_by']),
    'void' => $c['void_at'] !== null, 'voidReason' => $c['void_reason'] ?? '', 'voidBy' => nid($c['void_by'])];
}
function o_adj(array $a): array {
  return ['id' => (int)$a['id'], 'kind' => $a['kind'], 'reservationId' => nid($a['reservation_id']), 'chargeId' => nid($a['charge_id']), 'amount' => (float)$a['amount'],
    'method' => $a['method'] ?? '', 'reason' => $a['reason'], 'status' => $a['status'], 'requestedBy' => nid($a['requested_by']), 'requestedAt' => $a['requested_at'],
    'decidedBy' => nid($a['decided_by']), 'decidedAt' => $a['decided_at'], 'note' => $a['decided_note'] ?? '', 'guest' => $a['guest'] ?? ''];
}
function act_folio(array $b): array {
  need('Front desk', 'Manager', 'Accounts');
  $id = int_in($b, 'reservationId', 1);
  $r = row(RES_SELECT . ' where r.id = ?', [$id]) ?? fail(404, 'Reservation not found');
  return ['reservation' => o_res($r),
    'account' => $r['corporate_id'] ? o_corp(row('select * from corporate_accounts where id = ?', [$r['corporate_id']]), false) : null,
    'charges' => array_map('o_chg', rows(CHG_SELECT . ' where c.reservation_id = ? order by c.created_at', [$id])),
    'payments' => array_map('o_pay', rows('select * from payments where reservation_id = ? order by id', [$id])),
    'adjustments' => array_map('o_adj', rows('select * from adjustments where reservation_id = ? or charge_id in (select id from charges where reservation_id = ?) order by id', [$id, $id]))];
}
/* the guest pays the services on their bill (all, or the chosen ones) */
function act_payBill(array $b): array {
  need('Front desk', 'Manager', 'Accounts', 'Restaurant');
  $r = row('select * from reservations where id = ?', [int_in($b, 'reservationId', 1)]) ?? fail(404, 'Reservation not found');
  $method = one_of($b, 'method', PAY_METHODS);
  $ids = array_map('intval', is_array($b['chargeIds'] ?? null) ? $b['chargeIds'] : []);
  $list = array_filter(rows(CHG_SELECT . ' where c.reservation_id = ? and c.void_at is null', [$r['id']]),
    fn($c) => (float)$c['amount'] - (float)$c['paid'] - (float)$c['written_off'] > 0.004 && (!$ids || in_array((int)$c['id'], $ids, true)));
  if (!$list) fail(400, 'There is nothing unpaid on this bill.');
  db()->beginTransaction(); $total = 0.0;
  foreach ($list as $c) {
    $x = round((float)$c['amount'] - (float)$c['paid'] - (float)$c['written_off'], 2); $total += $x;
    pay_insert(['payer' => $r['guest'], 'dept' => pay_dept($c['dept']), 'method' => $method, 'amount' => $x, 'reservation_id' => $r['id'], 'charge_id' => $c['id'], 'order_id' => $c['order_id']]);
    if ($c['order_id']) q("update orders set status = 'paid' where id = ? and status = 'charged'", [$c['order_id']]);
  }
  db()->commit();
  return ['total' => $total, 'count' => count($list), 'folio' => act_folio(['reservationId' => $r['id']]),
    'orders' => array_map('o_ord', rows('select * from orders where reservation_id = ?', [$r['id']]))];
}
/* manager: reverse a posted charge that has not been paid (the order can then be billed another way) */
function act_voidCharge(array $b): array {
  need('Manager');
  $c = row(CHG_SELECT . ' where c.id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Charge not found');
  if ($c['void_at']) fail(400, 'This charge is already reversed.');
  if ((float)$c['paid'] > 0) fail(400, 'Part of this charge is paid. Use a refund instead.');
  $reason = str_in($b, 'reason', 255);
  q('update charges set void_at = now(), void_by = ?, void_reason = ? where id = ?', [me()['id'], $reason, $c['id']]);
  if ($c['order_id']) q("update orders set status = 'served', reservation_id = null where id = ? and status = 'charged'", [$c['order_id']]);
  audit('reversed charge', 'charge', $c['id'], money((float)$c['amount']) . " · {$c['description']} · $reason");
  return act_folio(['reservationId' => (int)$c['reservation_id']]);
}

/* =====================================================================
   refunds and write-offs: anyone handling money may ask, a manager decides
   ===================================================================== */
function act_requestAdjustment(array $b): array {
  $role = need('Front desk', 'Accounts', 'Manager');
  $kind = one_of($b, 'kind', ['refund', 'write-off']);
  $resId = !empty($b['reservationId']) ? int_in($b, 'reservationId', 1) : null;
  $chgId = !empty($b['chargeId']) ? int_in($b, 'chargeId', 1) : null;
  if (!$resId === !$chgId) fail(400, 'Choose the booking or the service this is for.');
  $amt = num_in($b, 'amount', 0.01, 1e10); $reason = str_in($b, 'reason', 255);
  if ($resId) {
    $r = row(RES_SELECT . ' where r.id = ?', [$resId]) ?? fail(404, 'Reservation not found');
    $owed = (float)$r['amount'] - (float)$r['paid'] - (float)$r['written_off'];
    if ($kind === 'write-off' && $amt > $owed + 0.004) fail(400, 'That is more than the ' . money(max(0, $owed)) . ' still owed for the room.');
    if ($kind === 'refund' && $amt > (float)$r['paid'] + 0.004) fail(400, 'That is more than the ' . money((float)$r['paid']) . ' paid for the room.');
  } else {
    $c = row(CHG_SELECT . ' where c.id = ?', [$chgId]) ?? fail(404, 'Charge not found');
    if ($kind === 'refund') fail(400, 'Refunds are made against the room booking.');
    if ($amt > (float)$c['amount'] - (float)$c['paid'] - (float)$c['written_off'] + 0.004) fail(400, 'That is more than is unpaid on this service.');
  }
  $method = $kind === 'refund' ? one_of($b, 'method', PAY_METHODS) : null;
  q('insert into adjustments (kind, reservation_id, charge_id, amount, method, reason, requested_by) values (?,?,?,?,?,?,?)', [$kind, $resId, $chgId, $amt, $method, $reason, me()['id']]);
  $id = (int)db()->lastInsertId();
  audit("asked for $kind", 'adjustment', $id, money($amt) . ' on ' . ($resId ? "R-$resId" : "S-$chgId") . " · $reason");
  if ($role === 'Manager') return act_decideAdjustment(['id' => $id, 'approve' => true, 'note' => 'Made by a manager']);
  return o_adj(row('select * from adjustments where id = ?', [$id]));
}
function act_decideAdjustment(array $b): array {
  need('Manager');
  $a = row('select * from adjustments where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Request not found');
  if ($a['status'] !== 'pending') fail(400, 'This request was already decided.');
  $ok = bool_in($b, 'approve');
  q('update adjustments set status = ?, decided_by = ?, decided_at = now(), decided_note = ? where id = ?', [$ok ? 'approved' : 'rejected', me()['id'], str_in($b, 'note', 255, false) ?: null, $a['id']]);
  audit($ok ? "approved {$a['kind']}" : "rejected {$a['kind']}", 'adjustment', $a['id'], money((float)$a['amount']) . " · {$a['reason']}");
  return o_adj(row('select * from adjustments where id = ?', [$a['id']]));
}
function act_adjustments(array $b): array {
  need('Front desk', 'Accounts', 'Manager');
  return array_map('o_adj', rows("select a.*, coalesce(r.guest, c.guest) as guest from adjustments a left join reservations r on r.id = a.reservation_id
    left join charges c on c.id = a.charge_id where a.status = 'pending' or a.requested_at >= ? order by a.id desc limit 300", [date('Y-m-d', strtotime('-60 days'))]));
}

/* =====================================================================
   payment verification (accounts, manager)
   ===================================================================== */
function act_verifyPayment(array $b): array {
  need('Accounts', 'Manager');
  $p = row('select * from payments where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Payment not found');
  if ($p['verified_at']) fail(400, 'This payment is already verified.');
  q('update payments set verified_by = ?, verified_at = now() where id = ?', [me()['id'], $p['id']]);
  after_verified((int)$p['id']);
  audit('verified payment', 'payment', $p['id'], money((float)$p['amount']) . " {$p['method']} from {$p['payer']}");
  return o_pay(row('select * from payments where id = ?', [$p['id']]));
}

/* =====================================================================
   cashier shifts: open with a float, close by counting the cash
   ===================================================================== */
function o_shift(array $s): array {
  $exp = $s['closed_at'] ? (float)$s['expected_cash'] : (float)$s['opening_float'] + (float)val("select coalesce(sum(amount), 0) from payments where shift_id = ? and method = 'Cash'", [$s['id']]);
  $by = fn($m) => (float)val('select coalesce(sum(amount), 0) from payments where shift_id = ? and method = ?', [$s['id'], $m]);
  return ['id' => (int)$s['id'], 'staffId' => (int)$s['staff_id'], 'openedAt' => $s['opened_at'], 'closedAt' => $s['closed_at'], 'float' => (float)$s['opening_float'],
    'expected' => $exp, 'counted' => $s['counted_cash'] === null ? null : (float)$s['counted_cash'],
    'difference' => $s['counted_cash'] === null ? null : round((float)$s['counted_cash'] - $exp, 2),
    'cash' => $by('Cash'), 'pos' => $by('POS'), 'transfer' => $by('Transfer'),
    'payments' => (int)val('select count(*) from payments where shift_id = ?', [$s['id']]), 'notes' => $s['notes'] ?? ''];
}
function act_myShift(array $b): ?array {
  need();
  $s = row('select * from cash_shifts where staff_id = ? and closed_at is null order by id desc limit 1', [me()['id']]);
  return $s ? o_shift($s) : null;
}
function act_openShift(array $b): array {
  need('Front desk', 'Restaurant', 'Bar', 'Housekeeping', 'Accounts', 'Manager');
  if (val('select 1 from cash_shifts where staff_id = ? and closed_at is null', [me()['id']])) fail(409, 'Your shift is already open.');
  q('insert into cash_shifts (staff_id, opening_float) values (?, ?)', [me()['id'], num_in($b, 'float', 0, 1e9)]);
  $id = (int)db()->lastInsertId();
  audit('opened shift', 'shift', $id, 'Float ' . money((float)$b['float']));
  return o_shift(row('select * from cash_shifts where id = ?', [$id]));
}
function act_closeShift(array $b): array {
  need();
  $s = row('select * from cash_shifts where staff_id = ? and closed_at is null order by id desc limit 1', [me()['id']]) ?? fail(400, 'You have no open shift.');
  $o = o_shift($s); $counted = num_in($b, 'counted', 0, 1e10);
  q('update cash_shifts set closed_at = now(), counted_cash = ?, expected_cash = ?, notes = ? where id = ?', [$counted, $o['expected'], str_in($b, 'notes', 255, false) ?: null, $s['id']]);
  $diff = round($counted - $o['expected'], 2);
  audit('closed shift', 'shift', $s['id'], 'Expected ' . money($o['expected']) . ' · counted ' . money($counted) . ($diff ? ' · ' . ($diff > 0 ? 'over ' : 'short ') . money(abs($diff)) : ' · balanced'));
  return o_shift(row('select * from cash_shifts where id = ?', [$s['id']]));
}
function act_shifts(array $b): array {
  need('Accounts', 'Manager');
  return array_map('o_shift', rows('select * from cash_shifts where opened_at >= ? or closed_at is null order by id desc limit 300', [date('Y-m-d', strtotime('-30 days'))]));
}

/* =====================================================================
   stock (kitchen and bar stores)
   ===================================================================== */
function store_roles(string $role): array {
  return ['Manager' => ['Kitchen', 'Bar'], 'Supply officer' => ['Kitchen', 'Bar'], 'Accounts' => ['Kitchen', 'Bar'], 'Kitchen' => ['Kitchen'], 'Bar' => ['Bar']][$role] ?? [];
}
function o_stock(array $s): array {
  return ['id' => (int)$s['id'], 'name' => $s['name'], 'unit' => $s['unit'], 'store' => $s['store'], 'qty' => (float)$s['qty'], 'reorder' => (float)$s['reorder_level'], 'active' => (bool)$s['active']];
}
function act_stock(array $b): array {
  $role = kitchen_role(need('Manager', 'Supply officer', 'Accounts', 'Kitchen', 'Bar', 'Restaurant'));
  $stores = store_roles($role);
  return ['items' => array_map('o_stock', rows("select * from stock_items where store in ('" . implode("','", $stores) . "') order by store, name")),
    'moves' => array_map(fn($m) => ['id' => (int)$m['id'], 'itemId' => (int)$m['item_id'], 'item' => $m['name'], 'change' => (float)$m['qty_change'], 'kind' => $m['kind'],
      'ref' => $m['ref'] ?? '', 'note' => $m['note'] ?? '', 'balance' => (float)$m['balance'], 'at' => $m['created_at'], 'by' => nid($m['created_by'])],
      rows("select m.*, i.name from stock_moves m join stock_items i on i.id = m.item_id where i.store in ('" . implode("','", $stores) . "') order by m.id desc limit 200")),
    'stores' => $stores];
}
function act_saveStockItem(array $b): array {
  $role = kitchen_role(need('Manager', 'Supply officer', 'Kitchen', 'Bar', 'Restaurant'));
  $store = one_of($b, 'store', ['Kitchen', 'Bar']);
  if (!in_array($store, store_roles($role), true)) fail(403, 'You can only manage your own store.');
  $id = !empty($b['id']) ? int_in($b, 'id', 1) : null;
  $vals = [str_in($b, 'name', 120), str_in($b, 'unit', 30, false) ?: 'pcs', $store, num_in($b, 'reorder', 0, 1e9), !array_key_exists('active', $b) || bool_in($b, 'active') ? 1 : 0];
  if ($id) q('update stock_items set name = ?, unit = ?, store = ?, reorder_level = ?, active = ? where id = ?', [...$vals, $id]);
  else {
    if (val('select 1 from stock_items where store = ? and name = ?', [$store, $vals[0]])) fail(409, 'That item is already in this store.');
    q('insert into stock_items (name, unit, store, reorder_level, active) values (?,?,?,?,?)', $vals); $id = (int)db()->lastInsertId();
    $open = isset($b['qty']) && is_numeric($b['qty']) ? (float)$b['qty'] : 0;
    if ($open) stock_move($id, $open, 'adjust', 'Opening stock');
  }
  return o_stock(row('select * from stock_items where id = ?', [$id]));
}
/* stock count corrections and items issued from store: always with a reason */
function act_adjustStock(array $b): array {
  $role = kitchen_role(need('Manager', 'Supply officer', 'Kitchen', 'Bar', 'Restaurant'));
  $s = row('select * from stock_items where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Stock item not found');
  if (!in_array($s['store'], store_roles($role), true)) fail(403, 'You can only manage your own store.');
  $kind = one_of($b, 'kind', ['adjust', 'issue']);
  $chg = (float)num_in($b, 'change', -1e9, 1e9); if (abs($chg) < 0.0005) fail(400, 'Enter the quantity.');
  if ($kind === 'issue') $chg = -abs($chg);
  $note = str_in($b, 'note', 255);
  stock_move((int)$s['id'], $chg, $kind, $kind === 'issue' ? 'Issued' : 'Count', $note);
  audit($kind === 'issue' ? 'issued stock' : 'adjusted stock', 'stock', $s['id'], "{$s['name']} " . ($chg > 0 ? '+' : '') . $chg . " {$s['unit']} · $note");
  return o_stock(row('select * from stock_items where id = ?', [$s['id']]));
}
/* manager: link a bar menu item to the stock it uses */
function act_linkMenuStock(array $b): array {
  need('Manager');
  $m = row('select * from menu_items where id = ?', [int_in($b, 'menuId', 1)]) ?? fail(404, 'Menu item not found');
  $sid = !empty($b['stockItemId']) ? int_in($b, 'stockItemId', 1) : null;
  if ($sid && !val("select 1 from stock_items where id = ? and store = 'Bar'", [$sid])) fail(400, 'Choose a bar stock item.');
  // the same drink is on several bars' price lists but comes out of one store
  q("update menu_items set stock_item_id = ?, stock_qty = ? where outlet = 'Bar' and name = ?", [$sid, $sid ? num_in($b, 'stockQty', 0.001, 1000) : 1, $m['name']]);
  return o_menu(row('select * from menu_items where id = ?', [$m['id']]));
}

/* =====================================================================
   requisitions
     kitchen: kitchen asks → kitchen reviews → manager approves → kitchen buys & records → accounts records
     bar    : bar asks → bar reviews → manager approves → supply officer buys → store receives → accounts records
   ===================================================================== */
const REQ_SELECT = 'select q.*, (select coalesce(sum(est_cost), 0) from requisition_items i where i.req_id = q.id) as est_total from requisitions q';
function o_req(array $q, bool $items = true): array {
  $o = ['id' => (int)$q['id'], 'dept' => $q['dept'], 'trip' => (bool)($q['trip'] ?? 0), 'purpose' => $q['purpose'], 'dateRequired' => $q['date_required'], 'status' => $q['status'],
    'requestedBy' => nid($q['requested_by']), 'createdAt' => $q['created_at'], 'reviewedBy' => nid($q['reviewed_by']), 'reviewedAt' => $q['reviewed_at'],
    'approvedBy' => nid($q['approved_by']), 'approvedAt' => $q['approved_at'], 'note' => $q['decision_note'] ?? '', 'assignedTo' => nid($q['assigned_to']),
    'purchasedBy' => nid($q['purchased_by']), 'purchasedAt' => $q['purchased_at'], 'supplier' => $q['supplier'] ?? '', 'actualTotal' => $q['actual_total'] === null ? null : (float)$q['actual_total'],
    'hasReceipt' => (bool)$q['receipt'], 'receivedBy' => nid($q['received_by']), 'receivedAt' => $q['received_at'], 'receiveNote' => $q['receive_note'] ?? '',
    'recordedBy' => nid($q['recorded_by']), 'recordedAt' => $q['recorded_at'], 'estTotal' => (float)($q['est_total'] ?? 0)];
  if ($items) $o['items'] = array_map(fn($i) => ['id' => (int)$i['id'], 'name' => $i['name'], 'stockItemId' => nid($i['stock_item_id']), 'unit' => $i['unit'],
    'qty' => (float)$i['qty'], 'estCost' => (float)$i['est_cost'], 'approvedQty' => $i['approved_qty'] === null ? null : (float)$i['approved_qty'],
    'boughtQty' => $i['bought_qty'] === null ? null : (float)$i['bought_qty'], 'actualCost' => $i['actual_cost'] === null ? null : (float)$i['actual_cost'],
    'receivedQty' => $i['received_qty'] === null ? null : (float)$i['received_qty']], rows('select * from requisition_items where req_id = ? order by id', [$q['id']]));
  return $o;
}
function act_requisitions(array $b): array {
  $role = kitchen_role(need('Kitchen', 'Bar', 'Supply officer', 'Accounts', 'Manager', 'Restaurant'));
  $where = ['Kitchen' => "dept = 'Kitchen'", 'Bar' => "dept = 'Bar'", 'Supply officer' => "dept = 'Bar' and status in ('approved','purchased','received','recorded')",
    'Accounts' => "status in ('purchased','received','recorded')"][$role] ?? '1';
  return array_map('o_req', rows(REQ_SELECT . " where $where and (q.status not in ('recorded','rejected') or q.created_at >= ?) order by q.id desc limit 300", [date('Y-m-d', strtotime('-60 days'))]));
}
function act_saveRequisition(array $b): array {
  $role = kitchen_role(need('Kitchen', 'Bar', 'Manager', 'Restaurant'));
  $id = !empty($b['id']) ? int_in($b, 'id', 1) : null;
  $dept = $role === 'Manager' ? one_of($b, 'dept', ['Kitchen', 'Bar']) : $role;
  $lines = $b['items'] ?? null;
  if (!is_array($lines) || !$lines || count($lines) > 80) fail(400, 'Add at least one item.');
  $need = date_in($b, 'dateRequired');
  $trip = !empty($b['trip']);   // NAF Form S5009: filled in after the market trip with what was actually paid
  if ($id) {
    $q = row('select * from requisitions where id = ?', [$id]) ?? fail(404, 'Requisition not found');
    if (!in_array($q['status'], ['pending', 'returned'], true)) fail(400, 'Only a pending or returned requisition can be changed.');
    if ($role !== 'Manager' && $q['dept'] !== $role) fail(403, 'That requisition belongs to another department.');
    $dept = $q['dept']; $trip = (bool)$q['trip'];
  }
  if ($trip) {
    if ($need > date('Y-m-d')) fail(400, 'The market date cannot be in the future.');
    if ($need < date('Y-m-d', strtotime('-30 days'))) fail(400, 'Record market trips within 30 days.');
    $market = str_in($b, 'supplier', 160, false);
    if ($market === '') fail(400, 'Enter the market or shop where the items were bought.');
    $receipt = !empty($b['receipt']) ? save_upload((string)$b['receipt'], 'receipt') : null;
  }
  $total = 0.0;
  foreach ($lines as $l) { if (!is_array($l)) fail(400, 'Bad item'); $total += (float)($l['estCost'] ?? 0); }
  if ($trip && $total <= 0) fail(400, 'Enter the price paid for each item.');
  db()->beginTransaction();
  if ($id) {
    q("update requisitions set purpose = ?, date_required = ?, status = ?, decision_note = null where id = ?", [str_in($b, 'purpose', 255), $need, $trip ? 'purchased' : 'pending', $id]);
    q('delete from requisition_items where req_id = ?', [$id]);
  } else {
    q('insert into requisitions (dept, trip, purpose, date_required, requested_by, status) values (?,?,?,?,?,?)', [$dept, $trip ? 1 : 0, str_in($b, 'purpose', 255), $need, me()['id'], $trip ? 'purchased' : 'pending']);
    $id = (int)db()->lastInsertId();
  }
  foreach ($lines as $l) {
    $sid = !empty($l['stockItemId']) ? int_in($l, 'stockItemId', 1) : null;
    $qty = num_in($l, 'qty', 0.001, 1e7); $amt = num_in($l, 'estCost', 0, 1e10);
    q('insert into requisition_items (req_id, name, stock_item_id, unit, qty, est_cost, bought_qty, actual_cost) values (?,?,?,?,?,?,?,?)',
      [$id, str_in($l, 'name', 120), $sid, str_in($l, 'unit', 30, false) ?: 'pcs', $qty, $amt, $trip ? $qty : null, $trip ? $amt : null]);
  }
  if ($trip) {
    q('update requisitions set purchased_by = ?, purchased_at = ?, supplier = ?, actual_total = ?, receipt = coalesce(?, receipt) where id = ?',
      [me()['id'], $need . ' ' . date('H:i:s'), $market, $total, $receipt, $id]);
  }
  db()->commit();
  audit($trip ? (isset($q) ? 'corrected market trip' : 'recorded market trip') : (isset($q) ? 'resubmitted' : 'requested'), 'requisition', $id, "$dept · " . count($lines) . ' item(s)' . ($trip ? ' · ' . money($total) : ''));
  return o_req(row(REQ_SELECT . ' where q.id = ?', [$id]));
}
/* one step of the workflow: review, approve, reject, return, purchase, receive, record */
function act_reqAction(array $b): array {
  $role = kitchen_role(need('Kitchen', 'Bar', 'Supply officer', 'Accounts', 'Manager', 'Restaurant'));
  $q = row('select * from requisitions where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Requisition not found');
  $step = one_of($b, 'step', ['review', 'approve', 'reject', 'return', 'purchase', 'receive', 'record']);
  $me = me()['id']; $note = str_in($b, 'note', 255, false) ?: null; $ref = 'REQ-' . $q['id'];
  $own = $role === 'Manager' || $role === $q['dept'];
  $is = fn(string ...$s) => in_array($q['status'], $s, true) || fail(400, "This requisition is {$q['status']}.");
  $items = rows('select * from requisition_items where req_id = ?', [$q['id']]);
  $line = fn(array $i, string $k) => is_array($b['lines'][$i['id']] ?? null) ? ($b['lines'][$i['id']][$k] ?? null) : null;
  db()->beginTransaction();
  switch ($step) {
    case 'review':
      $own || fail(403, 'The department supervisor reviews its own requests.'); $is('pending');
      q("update requisitions set status = 'reviewed', reviewed_by = ?, reviewed_at = now(), decision_note = ? where id = ?", [$me, $note, $q['id']]); break;
    case 'approve':
      $role === 'Manager' || fail(403, 'Only a manager approves requisitions.');
      if ($q['trip']) {   // authorise a market trip: the items are already bought, so they go straight into the store
        $is('purchased');
        q("update requisitions set status = 'received', approved_by = ?, approved_at = now(), decision_note = ?, received_by = ?, received_at = now() where id = ?", [$me, $note, $me, $q['id']]);
        foreach ($items as $i) if ((float)$i['bought_qty'] > 0) {
          $sid = $i['stock_item_id'] ?: stock_item_for($q['dept'], $i['name'], $i['unit']);
          q('update requisition_items set approved_qty = bought_qty, received_qty = bought_qty, stock_item_id = ? where id = ?', [$sid, $i['id']]);
          stock_move((int)$sid, (float)$i['bought_qty'], 'purchase', $ref);
        }
        break;
      }
      $is('pending', 'reviewed');
      foreach ($items as $i) { $aq = $line($i, 'approvedQty'); q('update requisition_items set approved_qty = ? where id = ?', [is_numeric($aq) ? max(0, (float)$aq) : $i['qty'], $i['id']]); }
      $to = !empty($b['assignedTo']) ? int_in($b, 'assignedTo', 1) : null;
      if ($to && val('select role from staff where id = ?', [$to]) !== 'Supply officer') fail(400, 'Assign bar purchases to a supply officer.');
      q("update requisitions set status = 'approved', approved_by = ?, approved_at = now(), decision_note = ?, assigned_to = ? where id = ?", [$me, $note, $q['dept'] === 'Bar' ? $to : null, $q['id']]); break;
    case 'reject': case 'return':
      ($role === 'Manager' || ($step === 'return' && $own && !$q['trip'])) || fail(403, $q['trip'] ? 'A manager returns or rejects a market trip.' : 'Only a manager can reject a requisition.');
      $q['trip'] ? $is('purchased') : $is('pending', 'reviewed', 'approved');
      if (!$note) fail(400, 'Say why, so the requester knows what to change.');
      q('update requisitions set status = ?, decision_note = ? where id = ?', [$step === 'reject' ? 'rejected' : 'returned', $note, $q['id']]); break;
    case 'purchase':
      ($role === 'Manager' || ($q['dept'] === 'Kitchen' ? $role === 'Kitchen' : $role === 'Supply officer')) || fail(403, $q['dept'] === 'Bar' ? 'The supply officer buys bar items.' : 'The kitchen buys its own items.');
      $is('approved');
      $total = 0.0;
      foreach ($items as $i) {
        $bq = $line($i, 'boughtQty'); $ac = $line($i, 'actualCost');
        if (!is_numeric($bq) || !is_numeric($ac) || $bq < 0 || $ac < 0) fail(400, "Enter the quantity bought and what it cost for {$i['name']}.");
        q('update requisition_items set bought_qty = ?, actual_cost = ? where id = ?', [(float)$bq, (float)$ac, $i['id']]); $total += (float)$ac;
      }
      $receipt = !empty($b['receipt']) ? save_upload((string)$b['receipt'], 'receipt') : null;
      if (!$receipt) fail(400, 'Attach a photo of the receipt.');
      q('update requisitions set status = ?, purchased_by = ?, purchased_at = now(), supplier = ?, actual_total = ?, receipt = ? where id = ?',
        [$q['dept'] === 'Kitchen' ? 'received' : 'purchased', $me, str_in($b, 'supplier', 160), $total, $receipt, $q['id']]);
      if ($q['dept'] === 'Kitchen') {   // kitchen buys and brings the items in itself
        foreach (rows('select * from requisition_items where req_id = ?', [$q['id']]) as $i) if ((float)$i['bought_qty'] > 0) {
          $sid = $i['stock_item_id'] ?: stock_item_for('Kitchen', $i['name'], $i['unit']);
          q('update requisition_items set received_qty = bought_qty, stock_item_id = ? where id = ?', [$sid, $i['id']]);
          stock_move((int)$sid, (float)$i['bought_qty'], 'purchase', $ref);
        }
        q('update requisitions set received_by = ?, received_at = now() where id = ?', [$me, $q['id']]);
      }
      break;
    case 'receive':
      ($role === 'Manager' || $role === 'Supply officer') || fail(403, 'The store receives bar purchases.'); $is('purchased');
      if ($q['trip']) fail(400, 'A manager authorises market trips; that puts the items in the store.');
      $diffs = [];
      foreach ($items as $i) {
        $rq = $line($i, 'receivedQty');
        if (!is_numeric($rq) || $rq < 0) fail(400, "Enter how many {$i['name']} arrived.");
        $sid = $i['stock_item_id'] ?: stock_item_for('Bar', $i['name'], $i['unit']);
        q('update requisition_items set received_qty = ?, stock_item_id = ? where id = ?', [(float)$rq, $sid, $i['id']]);
        if ((float)$rq > 0) stock_move((int)$sid, (float)$rq, 'purchase', $ref);
        if (abs((float)$rq - (float)$i['bought_qty']) > 0.0005) $diffs[] = "{$i['name']}: bought {$i['bought_qty']}, received $rq";
      }
      q("update requisitions set status = 'received', received_by = ?, received_at = now(), receive_note = ? where id = ?", [$me, trim(($note ?? '') . ($diffs ? ' · ' . implode('; ', $diffs) : ''), ' ·') ?: null, $q['id']]); break;
    case 'record':
      ($role === 'Manager' || $role === 'Accounts') || fail(403, 'Accounts records purchases.'); $is('received');
      q("update requisitions set status = 'recorded', recorded_by = ?, recorded_at = now() where id = ?", [$me, $q['id']]);
      q('insert into expenses (spent_on, category, description, amount, method, requisition_id, created_by) values (?,?,?,?,?,?,?)',
        [substr((string)$q['purchased_at'], 0, 10) ?: date('Y-m-d'), $q['dept'] . ' purchases', "$ref · {$q['purpose']}" . ($q['supplier'] ? " · {$q['supplier']}" : ''),
         (float)$q['actual_total'], one_of($b + ['method' => 'Cash'], 'method', PAY_METHODS), $q['id'], $me]);
      break;
  }
  db()->commit();
  $q2 = row(REQ_SELECT . ' where q.id = ?', [$q['id']]);
  audit(['review' => 'reviewed', 'approve' => 'approved', 'reject' => 'rejected', 'return' => 'returned', 'purchase' => 'purchased', 'receive' => 'received', 'record' => 'recorded'][$step],
    'requisition', $q['id'], "{$q['dept']}" . ($q2['actual_total'] !== null ? ' · ' . money((float)$q2['actual_total']) : ' · est. ' . money((float)$q2['est_total'])) . ($note ? " · $note" : ''));
  return o_req($q2);
}
function act_receipt(array $b): array {
  $role = kitchen_role(need('Kitchen', 'Bar', 'Supply officer', 'Accounts', 'Manager', 'Restaurant'));
  $q = row('select dept, receipt from requisitions where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Requisition not found');
  if (in_array($role, ['Kitchen', 'Bar'], true) && $q['dept'] !== $role) fail(403, 'That requisition belongs to another department.');
  return ['file' => read_upload($q['receipt'])];
}

/* last price paid for each item, so the form can suggest a rate */
function act_reqPrices(array $b): array {
  $role = kitchen_role(need('Kitchen', 'Bar', 'Manager', 'Supply officer', 'Restaurant'));
  $dept = in_array($role, ['Kitchen', 'Bar'], true) ? $role : one_of($b + ['dept' => 'Kitchen'], 'dept', ['Kitchen', 'Bar']);
  $out = [];
  foreach (rows("select i.name, i.unit, i.bought_qty, i.actual_cost, q.purchased_at from requisition_items i join requisitions q on q.id = i.req_id
      where q.dept = ? and q.status in ('purchased', 'received', 'recorded') and i.bought_qty > 0 and i.actual_cost is not null and q.purchased_at >= ?
      order by q.purchased_at desc, i.id desc", [$dept, date('Y-m-d', strtotime('-365 days'))]) as $i) {
    $k = mb_strtolower(trim($i['name']));
    if (!isset($out[$k])) $out[$k] = ['name' => $i['name'], 'unit' => $i['unit'], 'rate' => round((float)$i['actual_cost'] / (float)$i['bought_qty'], 2), 'date' => substr($i['purchased_at'], 0, 10)];
  }
  return array_values($out);
}
/* what a department spent on purchases: per trip, per week and per item (with price changes) */
function act_reqSpend(array $b): array {
  $role = kitchen_role(need('Kitchen', 'Bar', 'Manager', 'Accounts', 'Supply officer', 'Restaurant'));
  $from = !empty($b['from']) ? date_in($b, 'from') : date('Y-m-01'); $to = !empty($b['to']) ? date_in($b, 'to') : date('Y-m-d');
  if ($from > $to) fail(400, 'The start date is after the end date.');
  $depts = ['Kitchen' => ['Kitchen'], 'Bar' => ['Bar'], 'Supply officer' => ['Bar']][$role] ?? (in_array($b['dept'] ?? '', ['Kitchen', 'Bar'], true) ? [$b['dept']] : ['Kitchen', 'Bar']);
  $in = implode(',', array_fill(0, count($depts), '?'));
  $bought = "q.status in ('purchased', 'received', 'recorded') and q.dept in ($in)";
  $trips = rows(REQ_SELECT . " where $bought and q.purchased_at >= ? and q.purchased_at < ? order by q.purchased_at desc, q.id desc limit 1000",
    [...$depts, $from, date('Y-m-d', strtotime("$to +1 day"))]);
  $lines = rows("select i.name, i.unit, i.bought_qty, i.actual_cost, q.purchased_at, q.id as req_id from requisition_items i join requisitions q on q.id = i.req_id
      where $bought and i.bought_qty > 0 and i.actual_cost is not null and q.purchased_at < ? and q.purchased_at >= ? order by q.purchased_at, i.id",
    [...$depts, date('Y-m-d', strtotime("$to +1 day")), date('Y-m-d', strtotime("$from -180 days"))]);
  $items = [];
  foreach ($lines as $l) {
    $k = mb_strtolower(trim($l['name'])) . '|' . mb_strtolower(trim($l['unit']));
    $rate = (float)$l['actual_cost'] / (float)$l['bought_qty']; $inRange = substr($l['purchased_at'], 0, 10) >= $from;
    $it = $items[$k] ?? ['name' => $l['name'], 'unit' => $l['unit'], 'qty' => 0.0, 'spent' => 0.0, 'times' => 0, 'lastRate' => null, 'lastDate' => null, 'prevRate' => null, 'minRate' => null, 'maxRate' => null];
    if ($it['lastRate'] !== null && abs($rate - $it['lastRate']) > 0.004) $it['prevRate'] = $it['lastRate'];
    $it['lastRate'] = round($rate, 2); $it['lastDate'] = substr($l['purchased_at'], 0, 10);
    if ($inRange) {
      $it['qty'] += (float)$l['bought_qty']; $it['spent'] += (float)$l['actual_cost']; $it['times']++;
      $it['minRate'] = $it['minRate'] === null ? round($rate, 2) : min($it['minRate'], round($rate, 2));
      $it['maxRate'] = $it['maxRate'] === null ? round($rate, 2) : max($it['maxRate'], round($rate, 2));
    }
    $items[$k] = $it;
  }
  $items = array_values(array_filter($items, fn($i) => $i['times'] > 0));
  usort($items, fn($a, $b) => $b['spent'] <=> $a['spent']);
  $weeks = [];
  foreach ($trips as $t) {
    $wk = date('Y-m-d', strtotime('monday this week', strtotime(substr($t['purchased_at'], 0, 10))));
    $weeks[$wk] = $weeks[$wk] ?? ['week' => $wk, 'trips' => 0, 'spent' => 0.0];
    $weeks[$wk]['trips']++; $weeks[$wk]['spent'] += (float)$t['actual_total'];
  }
  krsort($weeks);
  return ['from' => $from, 'to' => $to, 'depts' => $depts,
    'trips' => array_map(fn($t) => o_req($t, false) + ['items' => (int)val('select count(*) from requisition_items where req_id = ?', [$t['id']])], $trips),
    'weeks' => array_values($weeks), 'items' => $items];
}

/* =====================================================================
   expenses (accounts, manager)
   ===================================================================== */
function o_exp(array $e): array {
  return ['id' => (int)$e['id'], 'date' => $e['spent_on'], 'category' => $e['category'], 'description' => $e['description'], 'amount' => (float)$e['amount'],
    'method' => $e['method'], 'requisitionId' => nid($e['requisition_id']), 'createdBy' => nid($e['created_by'])];
}
function act_expenses(array $b): array {
  need('Accounts', 'Manager');
  $from = !empty($b['from']) ? date_in($b, 'from') : date('Y-m-d', strtotime('-30 days')); $to = !empty($b['to']) ? date_in($b, 'to') : date('Y-m-d');
  return array_map('o_exp', rows('select * from expenses where spent_on between ? and ? order by spent_on desc, id desc limit 2000', [$from, $to]));
}
function act_saveExpense(array $b): array {
  need('Accounts', 'Manager');
  q('insert into expenses (spent_on, category, description, amount, method, created_by) values (?,?,?,?,?,?)',
    [!empty($b['date']) ? date_in($b, 'date') : date('Y-m-d'), str_in($b, 'category', 60), str_in($b, 'description', 255), num_in($b, 'amount', 0.01, 1e10), one_of($b, 'method', PAY_METHODS), me()['id']]);
  $id = (int)db()->lastInsertId();
  audit('recorded expense', 'expense', $id, money((float)$b['amount']) . ' · ' . $b['description']);
  return o_exp(row('select * from expenses where id = ?', [$id]));
}

/* =====================================================================
   banquet hall: a manager approves the negotiated price
   ===================================================================== */
function act_approveConfPrice(array $b): array {
  need('Manager');
  $k = row('select * from conference_bookings where id = ?', [int_in($b, 'id', 1)]) ?? fail(404, 'Booking not found');
  $amt = num_in($b, 'amount', 0, 1e10);
  q("update conference_bookings set amount = ?, price_status = 'approved', approved_by = ?, approved_at = now() where id = ?", [$amt, me()['id'], $k['id']]);
  audit('approved price', 'banquet', $k['id'], "{$k['client']} · " . ($k['quoted_amount'] !== null ? 'quoted ' . money((float)$k['quoted_amount']) . ', ' : '') . 'agreed ' . money($amt) . (!empty($b['note']) ? ' · ' . str_in($b, 'note', 255) : ''));
  conf_auto_confirm((int)$k['id']);
  return o_conf(row(CONF_SELECT . ' where k.id = ?', [$k['id']]));
}

/* =====================================================================
   finance overview (accounts, manager): receivables, things waiting, exceptions
   ===================================================================== */
function act_finance(array $b): array {
  need('Accounts', 'Manager');
  $T = date('Y-m-d');
  $corps = array_map('o_corp', rows('select * from corporate_accounts where active = 1 or id in (select corporate_id from reservations where billing = "corporate")'));
  // individual guests who still owe (in-house, or checked out with a balance)
  $guests = [];
  foreach (rows(RES_SELECT . " where r.billing = 'individual' and r.status in ('checked-in', 'checked-out') and r.check_out >= ?", [date('Y-m-d', strtotime('-180 days'))]) as $r) {
    $owed = (float)$r['amount'] - (float)$r['paid'] - (float)$r['written_off'] + (float)$r['room_service'];
    if ($owed > 0.5) $guests[] = ['id' => (int)$r['id'], 'guest' => $r['guest'], 'status' => $r['status'], 'checkOut' => $r['check_out'], 'room' => $r['room_no'] ?? '', 'owed' => $owed];
  }
  usort($guests, fn($a, $b) => $b['owed'] <=> $a['owed']);
  $days = fn(int $n) => date('Y-m-d', strtotime("-$n days"));
  return [
    'corporates' => $corps,
    'guestBalances' => $guests,
    'unverified' => array_map('o_pay', rows('select * from payments where verified_at is null order by id desc limit 300')),
    'adjustments' => array_map('o_adj', rows("select a.*, coalesce(r.guest, c.guest) as guest from adjustments a left join reservations r on r.id = a.reservation_id left join charges c on c.id = a.charge_id where a.status = 'pending' order by a.id")),
    'requisitions' => array_map(fn($q) => o_req($q, false), rows(REQ_SELECT . " where q.status in ('pending', 'reviewed', 'approved', 'purchased', 'received') order by q.id")),
    'quotes' => array_map('o_conf', rows(CONF_SELECT . " where k.price_status = 'quote' and k.status in ('pending', 'confirmed') order by k.event_date")),
    'corporatesToApprove' => array_map(fn($c) => o_corp($c, false), rows('select * from corporate_accounts where posting_approved = 0 and active = 1 order by id')),
    'expenses' => ['today' => (float)val('select coalesce(sum(amount), 0) from expenses where spent_on = ?', [$T]),
      'week' => (float)val('select coalesce(sum(amount), 0) from expenses where spent_on > ?', [$days(7)]),
      'month' => (float)val('select coalesce(sum(amount), 0) from expenses where spent_on > ?', [$days(30)])],
    'shifts' => array_map('o_shift', rows('select * from cash_shifts where closed_at is null or opened_at >= ? order by id desc limit 100', [$days(7)])),
    'refundsToday' => (float)val("select coalesce(sum(amount), 0) from adjustments where kind = 'refund' and status = 'approved' and date(decided_at) = ?", [$T]),
  ];
}
