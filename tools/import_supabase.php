<?php
/* One-time import of the Supabase export (see supabase/export_for_hostinger.sql) into the Hostinger database.

     php tools/import_supabase.php [path-to-export.json] --yes

   REPLACES everything in staff, rooms, rates, menu, reservations, orders, payments and price history
   with the export. Keeps the Gemini key and other settings. Run it once, before staff start using the
   new portal. Without --yes it only reports what it would import. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__ . '/../api/private/lib.php';

$file = $argv[1] ?? '';
if ($file === '' || str_starts_with($file, '--')) {
  $dir = __DIR__ . '/../../nafclubkd-private/';
  $found = array_merge(glob($dir . 'supabase-export*.json') ?: [], glob($dir . '*.csv') ?: []);
  $file = $found[0] ?? $dir . 'supabase-export.json';
}
$raw = @file_get_contents($file);
if ($raw === false) exit("Export file not found: $file\n");
$raw = trim(preg_replace('/^\xEF\xBB\xBF/', '', $raw));
if (preg_match('/^"?export"?\s*\r?\n/', $raw)) {                   // Supabase "Download CSV": header line, then one quoted cell
  $raw = str_getcsv(preg_replace('/^"?export"?\s*\r?\n/', '', $raw), ',', '"', '')[0] ?? '';
} elseif (str_starts_with($raw, '"')) $raw = json_decode($raw);   // copied as a quoted cell
$d = json_decode($raw, true);
if (!is_array($d) || !isset($d['staff'], $d['room_types'])) exit("That file is not the Supabase export.\n");

$counts = array_map('count', array_intersect_key($d, array_flip(['staff', 'room_types', 'rooms', 'menu_items', 'reservations', 'orders', 'payments', 'price_history'])));
foreach ($counts as $k => $n) echo str_pad($k, 15) . "$n\n";
if (!in_array('--yes', $argv, true)) exit("\nNothing changed. Add --yes to replace the Hostinger data with this export.\n");

$ts = fn($v) => $v ? date('Y-m-d H:i:s', strtotime((string)$v)) : date('Y-m-d H:i:s');   // to Nigerian time
$db = db();
$db->exec('set foreign_key_checks = 0');
foreach (['sessions', 'payments', 'orders', 'reservations', 'rooms', 'room_types', 'menu_items', 'price_history', 'staff'] as $t) $db->exec("delete from $t");
$db->exec('set foreign_key_checks = 1');
$db->beginTransaction();
try {
  foreach ($d['staff'] as $s) {
    $hash = (string)($s['password_hash'] ?? '');
    if ($hash === '') $hash = password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT);   // no password: must be reset
    q('insert into staff (email, full_name, password_hash, role, active, created_at) values (?,?,?,?,?,?)',
      [mb_strtolower($s['email']), $s['full_name'] ?? '', $hash, $s['role'] ?: null, !empty($s['active']) ? 1 : 0, $ts($s['created_at'] ?? null)]);
  }
  foreach ($d['room_types'] as $t) q('insert into room_types (id, name, floor, rate, published, sort) values (?,?,?,?,?,?)', [$t['id'], $t['name'], $t['floor'], $t['rate'], $t['published'] ? 1 : 0, $t['sort']]);
  foreach ($d['rooms'] as $r) q('insert into rooms (no, type_id, status) values (?,?,?)', [$r['no'], $r['type_id'], $r['status']]);
  foreach ($d['menu_items'] as $m) q('insert into menu_items (id, name, category, price, available, sort) values (?,?,?,?,?,?)', [$m['id'], $m['name'], $m['category'], $m['price'], $m['available'] ? 1 : 0, $m['sort']]);
  foreach ($d['reservations'] as $x) q('insert into reservations (id, guest, phone, type_id, room_no, check_in, check_out, guests, status, source, amount, notes, created_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [$x['id'], $x['guest'], $x['phone'], $x['type_id'], $x['room_no'], $x['check_in'], $x['check_out'], $x['guests'], $x['status'], $x['source'], $x['amount'], $x['notes'], $ts($x['created_at'])]);
  foreach ($d['orders'] as $o) q('insert into orders (id, location, items, total, status, created_at) values (?,?,?,?,?,?)',
    [$o['id'], $o['location'], json_encode($o['items'], JSON_UNESCAPED_UNICODE), $o['total'], $o['status'], $ts($o['created_at'])]);
  foreach ($d['payments'] as $p) q('insert into payments (id, paid_on, payer, dept, method, amount, reservation_id, order_id, created_at) values (?,?,?,?,?,?,?,?,?)',
    [$p['id'], $p['paid_on'], $p['payer'], $p['dept'], $p['method'], $p['amount'], $p['reservation_id'], $p['order_id'], $ts($p['created_at'])]);
  foreach ($d['price_history'] as $h) q('insert into price_history (item, kind, old_price, new_price, changed_by, changed_at) values (?,?,?,?,?,?)',
    [$h['item'], $h['kind'], $h['old_price'], $h['new_price'], $h['changed_by'], $ts($h['changed_at'])]);
  $db->commit();
} catch (Throwable $e) { $db->rollBack(); exit('Import failed, nothing changed after the wipe: ' . $e->getMessage() . "\n"); }

// next new ids continue after the imported ones
foreach (['reservations' => 1001, 'orders' => 301, 'payments' => 801] as $t => $min) {
  $next = max($min, (int)val("select coalesce(max(id), 0) + 1 from $t"));
  $db->exec("alter table $t auto_increment = $next");
}
echo "\nImported. Staff sign in with their usual email and password.\n";
