<?php
/* NAF Club Kaduna — database setup and admin from the command line.

     php tools/db_setup.php                       create any missing tables (safe to re-run)
     php tools/db_setup.php --seed                also add the 4 room types, 24 rooms and starter menu, if empty
     php tools/db_setup.php --manager EMAIL       make an existing staff account an active Manager
     php tools/db_setup.php --password EMAIL      set a new password for a staff account (asks for it)

   Run from a computer allowed to reach the database: set NAF_DB_HOST to the remote host shown in
   Hostinger (e.g. srv1699.hstgr.io) and add your IP under Databases → Remote MySQL. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__ . '/../api/private/lib.php';

$args = array_slice($argv, 1);
$opt = fn(string $f) => ($i = array_search($f, $args, true)) !== false ? ($args[$i + 1] ?? '') : null;

if (($email = $opt('--manager')) !== null) {
  $n = q("update staff set role = 'Manager', active = 1 where email = ?", [mb_strtolower($email)])->rowCount();
  echo $n ? "$email is now an active Manager.\n" : "No staff account with that email. Ask them to press Request access in the portal first.\n";
  exit;
}
if (($email = $opt('--password')) !== null) {
  echo 'New password (8+ characters): ';
  $pw = trim((string)fgets(STDIN));
  if (strlen($pw) < 8) exit("Too short.\n");
  $n = q('update staff set password_hash = ? where email = ?', [password_hash($pw, PASSWORD_DEFAULT), mb_strtolower($email)])->rowCount();
  if ($n) q('delete from sessions where staff_id = (select id from staff where email = ?)', [mb_strtolower($email)]);
  echo $n ? "Password changed; they are signed out everywhere.\n" : "No staff account with that email.\n";
  exit;
}

$sql = file_get_contents(__DIR__ . '/../api/private/schema.sql');
$sql = preg_replace('/--[^\n]*/', '', $sql);
foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) db()->exec($stmt);
// upgrades for databases created by an earlier version (safe to re-run)
if (!val("select 1 from information_schema.columns where table_schema = database() and table_name = 'orders' and column_name = 'reservation_id'")) {
  db()->exec("alter table orders modify status enum('new', 'preparing', 'served', 'charged', 'paid') not null default 'new',
    add column reservation_id bigint unsigned null after status, add constraint ord_res foreign key (reservation_id) references reservations(id)");
  echo "Upgraded orders: room-service charges can now go on a guest's bill.\n";
}
$col = fn(string $t, string $c) => (bool)val('select 1 from information_schema.columns where table_schema = database() and table_name = ? and column_name = ?', [$t, $c]);
$alter = function (string $label, string $sql) { db()->exec($sql); echo "Upgraded: $label\n"; };
if (!str_contains((string)val("select column_type from information_schema.columns where table_schema = database() and table_name = 'staff' and column_name = 'role'"), "'Bar'"))
  $alter('Bar role', "alter table staff modify role enum('Front desk', 'Restaurant', 'Bar', 'Manager') null");
if (!$col('menu_items', 'area')) $alter('a price list for each bar', "alter table menu_items add column area varchar(40) null after outlet,
  add column price_from tinyint(1) not null default 0 after area, add column note varchar(255) null after price_from");
$k = q("update staff set role = 'Restaurant' where role = 'Kitchen'")->rowCount();
if ($k) echo "Upgraded: $k kitchen account(s) moved to Restaurant & kitchen\n";
if (!$col('conference_bookings', 'venue')) $alter('banquet and conference halls', "alter table conference_bookings add column venue enum('Banquet hall', 'Conference hall') not null default 'Conference hall' after customer_id");
if (!$col('requisitions', 'trip')) $alter('market-trip requisitions', "alter table requisitions add column trip tinyint(1) not null default 0 after dept");
if (!$col('room_types', 'max_guests')) $alter('guest limit per room type', "alter table room_types add column max_guests int not null default 2 after published");
if (!$col('menu_items', 'outlet')) $alter('bar menu', "alter table menu_items add column outlet enum('Restaurant', 'Bar') not null default 'Restaurant' after available");
if (!$col('orders', 'outlet')) $alter('bar orders', "alter table orders add column outlet enum('Restaurant', 'Bar') not null default 'Restaurant' after reservation_id");
if (!$col('reservations', 'customer_id')) $alter('customers and check-in records on bookings', "alter table reservations
    add column customer_id int unsigned null, add column checked_in_by int unsigned null, add column checked_in_at datetime null,
    add column checked_out_by int unsigned null, add column checked_out_at datetime null,
    add index (customer_id), add constraint res_cust foreign key (customer_id) references customers(id)");
if (!str_contains((string)val("select column_type from information_schema.columns where table_schema = database() and table_name = 'payments' and column_name = 'dept'"), "'Bar'"))
  $alter('Bar payments', "alter table payments modify dept enum('Accommodation', 'Restaurant', 'Bar', 'Conference', 'Other') not null");
if (!$col('payments', 'conference_id')) $alter('conference payments', "alter table payments add column conference_id bigint unsigned null after order_id,
    add constraint pay_conf foreign key (conference_id) references conference_bookings(id)");
// client workflow upgrade (Dec 2026): roles, housekeeping, discounts, corporate billing, services, procurement
$enumHas = fn(string $t, string $c, string $v) => str_contains((string)val('select column_type from information_schema.columns where table_schema = database() and table_name = ? and column_name = ?', [$t, $c]), "'$v'");
if (!$enumHas('staff', 'role', 'Accounts'))
  $alter('new staff roles', "alter table staff modify role enum('Front desk', 'Restaurant', 'Bar', 'Kitchen', 'Housekeeping', 'Supply officer', 'Accounts', 'Manager') null");
if (!$enumHas('rooms', 'status', 'dirty')) {
  $alter('housekeeping room statuses', "alter table rooms modify status enum('available', 'occupied', 'dirty', 'cleaning', 'inspection', 'maintenance') not null default 'available'");
  q("update rooms set status = 'dirty' where status = 'cleaning'");   // rooms waiting for cleaning start as dirty
}
if (!$enumHas('menu_items', 'outlet', 'Laundry'))
  $alter('laundry price list and bar stock links', "alter table menu_items modify outlet enum('Restaurant', 'Bar', 'Laundry') not null default 'Restaurant',
    add column stock_item_id int unsigned null after outlet, add column stock_qty decimal(10,3) not null default 1 after stock_item_id");
if (!$col('customers', 'category'))
  $alter('customer categories and service ID checks', "alter table customers
    add column category enum('Regular', 'Military', 'Paramilitary', 'NGO') not null default 'Regular' after marketing,
    add column service_no varchar(60) null after category, add column service_org varchar(160) null after service_no,
    add column id_photo varchar(80) null after service_org, add column verified_by int unsigned null after id_photo, add column verified_at datetime null after verified_by");
if (!$col('reservations', 'group_id'))
  $alter('group, corporate, discount and deadline fields on bookings', "alter table reservations
    modify status enum('pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled', 'expired') not null default 'confirmed',
    add column group_id bigint unsigned null, add column corporate_id int unsigned null,
    add column billing enum('individual', 'corporate') not null default 'individual',
    add column category varchar(20) not null default 'Regular', add column gross_amount decimal(12,2) null,
    add column discount_pct decimal(5,2) not null default 0, add column deadline datetime null, add column deadline_note varchar(255) null,
    add index (corporate_id),
    add constraint res_grp foreign key (group_id) references group_bookings(id),
    add constraint res_corp foreign key (corporate_id) references corporate_accounts(id)");
if (!$col('orders', 'service_charge'))
  $alter('room-service charge, laundry orders and voids', "alter table orders
    modify status enum('new', 'preparing', 'served', 'charged', 'paid', 'void') not null default 'new',
    modify outlet enum('Restaurant', 'Bar', 'Laundry') not null default 'Restaurant',
    add column service_charge decimal(12,2) not null default 0 after outlet,
    add column void_reason varchar(255) null after service_charge, add column void_by int unsigned null after void_reason");
if (!$col('conference_bookings', 'price_status'))
  $alter('banquet quotations and approved prices', "alter table conference_bookings
    add column event_type varchar(60) null after status, add column layout varchar(60) null after event_type,
    add column equipment varchar(255) null after layout, add column quoted_amount decimal(12,2) null after equipment,
    add column price_status enum('quote', 'approved') not null default 'approved' after quoted_amount,
    add column approved_by int unsigned null after price_status, add column approved_at datetime null after approved_by");
if (!$col('payments', 'charge_id'))
  $alter('payment links to posted services, settlements, verification and shifts', "alter table payments
    modify dept enum('Accommodation', 'Restaurant', 'Bar', 'Laundry', 'Conference', 'Other') not null,
    add column charge_id bigint unsigned null, add column corporate_payment_id bigint unsigned null,
    add column verified_by int unsigned null, add column verified_at datetime null, add column shift_id bigint unsigned null,
    add index (charge_id),
    add constraint pay_chg foreign key (charge_id) references charges(id),
    add constraint pay_cpay foreign key (corporate_payment_id) references corporate_payments(id)");
// payments recorded before verification existed count as verified by whoever took them
$n = q('update payments set verified_by = created_by, verified_at = created_at where verified_at is null and id < 100000 and created_at < ?', [date('Y-m-d H:i:s', strtotime('2026-12-19'))])->rowCount();
if ($n) echo "Marked $n earlier payments as verified.\n";
// room-service orders already on a guest's bill become posted charges
$n = 0;
foreach (rows("select o.*, r.guest from orders o join reservations r on r.id = o.reservation_id where o.status = 'charged'
               and not exists (select 1 from charges c where c.order_id = o.id)") as $o) {
  q('insert into charges (reservation_id, guest, dept, description, amount, order_id, created_at, created_by) values (?,?,?,?,?,?,?,?)',
    [$o['reservation_id'], $o['guest'], str_starts_with($o['location'], 'Room ') ? 'Room service' : 'Restaurant', "O-{$o['id']} · {$o['location']}", $o['total'], $o['id'], $o['created_at'], $o['created_by']]);
  $n++;
}
if ($n) echo "Moved $n room-bill orders to the guest bill ledger.\n";
// every booking with a phone number becomes (or joins) a customer
$n = 0;
foreach (rows('select id, guest, phone, created_by from reservations where customer_id is null and phone is not null and phone <> "" order by id') as $r) {
  $key = phone_key($r['phone']); if ($key === '') continue;
  $cid = val('select id from customers where phone_key = ?', [$key]);
  if (!$cid) { q('insert into customers (name, phone, phone_key, created_by) values (?,?,?,?)', [$r['guest'], $r['phone'], $key, $r['created_by']]); $cid = db()->lastInsertId(); }
  q('update reservations set customer_id = ? where id = ?', [$cid, $r['id']]); $n++;
}
if ($n) echo "Linked $n past bookings to customers.\n";
// The club has six room types (Single Room, Deluxe Room, Luxury Double, Luxury Suite, Diplomatic Suite, Presidential Suite).
if (val('select count(*) from room_types')) {
  $k = q("update room_types set name = 'Diplomatic Suite' where name = 'Diplomatic Room'")->rowCount();
  if ($k) echo "Upgraded: Diplomatic Room renamed Diplomatic Suite\n";
  foreach ([['Single Room', 1, 1], ['Luxury Suite', 3, 2]] as [$n, $f, $g]) if (!val('select 1 from room_types where name = ?', [$n])) {
    q('insert into room_types (name, floor, rate, published, sort, max_guests) values (?, ?, 0, 0, 99, ?)', [$n, $f, $g]);
    echo "Upgraded: added the $n room type (no rate yet, not published)\n";
  }
  foreach (['Single Room', 'Deluxe Room', 'Luxury Double', 'Luxury Suite', 'Diplomatic Suite', 'Presidential Suite'] as $i => $n) q('update room_types set sort = ? where name = ?', [$i + 1, $n]);
}
echo "Tables ready: " . implode(', ', array_column(rows('show tables'), array_key_first(rows('show tables')[0]))) . "\n";

if (in_array('--seed', $args, true)) {
  if (!val('select count(*) from room_types')) {
    foreach ([['Deluxe Room', 1, 45000, 1], ['Diplomatic Suite', 2, 55000, 2], ['Luxury Double', 3, 65000, 3], ['Presidential Suite', 4, 120000, 4]] as [$n, $f, $r, $s]) {
      q('insert into room_types (name, floor, rate, published, sort) values (?,?,?,0,?)', [$n, $f, $r, $s]);
      $id = (int)db()->lastInsertId();
      $count = [1 => 8, 2 => 6, 3 => 6, 4 => 4][$f];
      for ($i = 1; $i <= $count; $i++) q('insert into rooms (no, type_id) values (?, ?)', ["{$f}0{$i}", $id]);
    }
    echo "Added 4 room types (rates unpublished) and 24 rooms.\n";
  }
  if (!val('select count(*) from menu_items')) {
    $menu = [['Jollof rice & chicken', 'Mains', 6500], ['Fried rice & turkey', 'Mains', 7500], ['Pounded yam & egusi', 'Mains', 6000],
      ['Grilled fish & plantain', 'Mains', 9000], ['Goat meat pepper soup', 'Starters', 5000], ['Club sandwich & chips', 'Light bites', 5500],
      ['Chapman', 'Drinks', 2500], ['Fresh juice', 'Drinks', 2000], ['Coffee or tea', 'Drinks', 1500], ['Bottled water', 'Drinks', 500]];
    foreach ($menu as $i => [$n, $c, $p]) q('insert into menu_items (name, category, price, sort) values (?,?,?,?)', [$n, $c, $p, $i + 1]);
    echo "Added the starter menu.\n";
  }
}
