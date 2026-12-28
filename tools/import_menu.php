<?php
/* Loads the club's own menu (tools/club_menu.txt) into the portal.

     php tools/import_menu.php            show what would change
     php tools/import_menu.php --apply    do it
     add --off to also switch off items that are not in the file

   An item already on the same menu with the same name and category gets the listed price; everything else is added.
   Items staff added themselves stay as they are, listed after the club's own categories.
   Needs the same database access as db_setup.php; run that first. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__ . '/../api/private/lib.php';
$apply = in_array('--apply', $argv, true); $switchOff = in_array('--off', $argv, true);

$MENUS = ['Restaurant' => ['Restaurant'], 'VIP 228 Lounge / Regular 228 Lounge' => ['VIP 228 Lounge', 'Regular 228 Lounge'],
  'Garden / Bush bar / Pool bar' => ['Garden / Bush bar', 'Pool bar']];
$items = []; $areas = []; $cat = '';
foreach (file(__DIR__ . '/club_menu.txt', FILE_IGNORE_NEW_LINES) as $n => $l) {
  $l = trim($l);
  if ($l === '' || $l[0] === '#') continue;
  if ($l[0] === '@') { $areas = $MENUS[trim(substr($l, 1))] ?? exit("Line " . ($n + 1) . ": unknown menu\n"); continue; }
  if (str_starts_with($l, '==')) { $cat = trim(substr($l, 2)); continue; }
  $p = array_map('trim', explode('|', $l));
  $prices = array_map('trim', explode('/', $p[1] ?? ''));
  if (count($prices) !== count($areas)) exit('Line ' . ($n + 1) . ": expected " . count($areas) . " price(s)\n");
  foreach ($areas as $i => $a) {
    if ($prices[$i] === '-') continue;
    if (!preg_match('/^(\d+)(\+?)$/', $prices[$i], $m)) exit('Line ' . ($n + 1) . ": bad price\n");
    $k = "$a|$cat|{$p[0]}";
    if (isset($items[$k])) exit('Line ' . ($n + 1) . ": listed twice\n");
    $items[$k] = [$a, $cat, $p[0], (float)$m[1], $m[2] === '+' ? 1 : 0, $p[2] ?? null];
  }
}
$have = [];
foreach (rows("select * from menu_items where outlet in ('Restaurant', 'Bar')") as $r)
  $have[($r['outlet'] === 'Bar' ? $r['area'] : 'Restaurant') . "|{$r['category']}|{$r['name']}"] = $r;

$new = $upd = 0; $off = []; $sort = 0; $count = []; $sql = []; $args = [];
if ($apply) db()->beginTransaction();
// keep each menu's order from the file: VIP, then Regular, then the outside bars
$order = array_flip(['Restaurant', 'VIP 228 Lounge', 'Regular 228 Lounge', 'Pool bar', 'Garden / Bush bar']);
uasort($items, fn($a, $b) => $order[$a[0]] <=> $order[$b[0]]);
foreach ($items as $k => [$a, $c, $name, $price, $from, $note]) {
  $sort++; $count[$a] = ($count[$a] ?? 0) + 1;
  if ($old = $have[$k] ?? null) {
    $upd++;
    if ($apply) q('update menu_items set price = ?, price_from = ?, note = ?, sort = ? where id = ?', [$price, $from, $note, $sort, $old['id']]);
  } else {
    $new++;
    $sql[] = '(?,?,?,?,?,?,?,?)'; array_push($args, $name, $c, $price, $a === 'Restaurant' ? 'Restaurant' : 'Bar', $a === 'Restaurant' ? null : $a, $from, $note, $sort);
  }
}
if ($apply && $sql) q('insert into menu_items (name, category, price, outlet, area, price_from, note, sort) values ' . implode(',', $sql), $args);
foreach ($have as $k => $r) if (!isset($items[$k])) {
  $off[] = "{$r['name']} (" . number_format((float)$r['price']) . ($r['available'] ? '' : ', already off') . ')';
  if ($apply) q('update menu_items set available = ?, sort = ? where id = ?', [$switchOff ? 0 : $r['available'], 9000 + (int)$r['id'], $r['id']]);
}
if ($apply) { q('insert into audit_log (staff_id, action, entity, detail) values (null, ?, ?, ?)', ['loaded menu', 'settings', "Club menu: $new items added, $upd updated, " . count($off) . ' other items ' . ($switchOff ? 'switched off' : 'left as they were')]); db()->commit(); }
foreach ($count as $a => $n) echo str_pad($a, 22) . "$n items\n";
echo ($apply ? 'Done' : 'Dry run') . ": $new to add, $upd to update, " . count($off) . ' others ' . ($switchOff ? 'switched off' : 'left as they are') . "\n";
if ($off) echo '  others: ' . implode('; ', $off) . "\n";
