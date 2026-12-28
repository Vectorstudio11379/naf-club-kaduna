<?php
/* NAF Club Kaduna — shared helpers for the API (database, sessions, limits, JSON). */
declare(strict_types=1);

date_default_timezone_set('Africa/Lagos');

const SESSION_COOKIE = 'naf_s';
const SESSION_DAYS = 30;
const ROLES = ['Front desk', 'Restaurant', 'Bar', 'Housekeeping', 'Supply officer', 'Accounts', 'Manager'];   // the kitchen is part of Restaurant (restaurant & kitchen staff)
const BAR_AREAS = ['VIP 228 Lounge', 'Regular 228 Lounge', 'Pool bar', 'Garden / Bush bar', 'Nightclub'];   // each has its own price list; same names as BARS in assets/portal.js
/* restaurant staff run the kitchen too: for stores, requisitions and purchases they act as the Kitchen */
function kitchen_role(string $r): string { return $r === 'Restaurant' ? 'Kitchen' : $r; }

/** A phone number reduced to digits, Nigerian local numbers as 234…, so the same guest is found however it was typed. */
function phone_key(?string $phone): string {
  $d = preg_replace('/\D+/', '', (string)$phone);
  if (strlen($d) === 11 && $d[0] === '0') $d = '234' . substr($d, 1);   // 0803… → 234803…
  return strlen($d) >= 7 ? substr($d, 0, 20) : '';
}

final class ApiError extends Exception {
  public function __construct(public int $status, string $message) { parent::__construct($message); }
}
function fail(int $status, string $message): never { throw new ApiError($status, $message); }

function cfg(): array {
  static $c = null;
  if ($c === null) {
    // config.local.php (this computer only, never uploaded) wins over config.php (the server's)
    $file = getenv('NAF_CONFIG') ?: (is_file(__DIR__ . '/config.local.php') ? __DIR__ . '/config.local.php' : __DIR__ . '/config.php');
    if (!is_file($file)) fail(500, 'The server is not configured yet (api/private/config.php is missing).');
    $c = require $file;
    if (getenv('NAF_DB_HOST')) $c['db']['host'] = getenv('NAF_DB_HOST');   // local testing against the Hostinger database
  }
  return $c;
}

/** The shared connection. db(true) opens a fresh one, e.g. after a long outside call (shared hosting drops idle connections). */
function db(bool $reconnect = false): PDO {
  static $pdo = null;
  if ($reconnect) $pdo = null;
  if ($pdo === null) {
    $d = cfg()['db'];
    $pdo = new PDO("mysql:host={$d['host']};port=" . ($d['port'] ?? 3306) . ";dbname={$d['name']};charset=utf8mb4", $d['user'], $d['pass'], [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
      PDO::ATTR_EMULATE_PREPARES => false,
      PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
    $pdo->exec("set time_zone = '+01:00'");   // Nigeria (WAT), so now() and dates match the club's day
  }
  return $pdo;
}

function q(string $sql, array $args = []): PDOStatement { $s = db()->prepare($sql); $s->execute($args); return $s; }
function rows(string $sql, array $args = []): array { return q($sql, $args)->fetchAll(); }
function row(string $sql, array $args = []): ?array { $r = q($sql, $args)->fetch(); return $r === false ? null : $r; }
function val(string $sql, array $args = []): mixed { $v = q($sql, $args)->fetchColumn(); return $v === false ? null : $v; }

function out(int $status, mixed $data): never {
  http_response_code($status);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  header('X-Content-Type-Options: nosniff');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function body(): array {
  static $b = null;
  if ($b === null) {
    $raw = file_get_contents('php://input') ?: '';
    // photos of service IDs and receipts are larger than everyday requests
    $max = in_array($_GET['a'] ?? '', ['verifyId', 'reqAction'], true) ? 6000000 : 200000;
    if (strlen($raw) > $max) fail(413, 'Request too large');
    $b = $raw === '' ? [] : json_decode($raw, true);
    if (!is_array($b)) fail(400, 'Bad request');
  }
  return $b;
}

/* ---------- small validators ---------- */
function str_in(array $b, string $k, int $max, bool $required = true): string {
  $v = isset($b[$k]) && is_scalar($b[$k]) ? trim((string)$b[$k]) : '';
  if ($required && $v === '') fail(400, "Missing $k");
  if (mb_strlen($v) > $max) fail(400, "$k is too long");
  return $v;
}
function num_in(array $b, string $k, float $min = 0, ?float $max = null): float {
  if (!isset($b[$k]) || !is_numeric($b[$k])) fail(400, "Enter a valid $k");
  $v = (float)$b[$k];
  if ($v < $min || ($max !== null && $v > $max)) fail(400, "Enter a valid $k");
  return $v;
}
function int_in(array $b, string $k, int $min = 0, int $max = PHP_INT_MAX): int {
  if (!isset($b[$k]) || filter_var($b[$k], FILTER_VALIDATE_INT) === false) fail(400, "Enter a valid $k");
  $v = (int)$b[$k];
  if ($v < $min || $v > $max) fail(400, "Enter a valid $k");
  return $v;
}
function date_in(array $b, string $k): string {
  $v = isset($b[$k]) && is_string($b[$k]) ? $b[$k] : '';
  $d = DateTime::createFromFormat('!Y-m-d', $v);
  if (!$d || $d->format('Y-m-d') !== $v) fail(400, "Enter a valid $k date");
  return $v;
}
function one_of(array $b, string $k, array $allowed): string {
  $v = $b[$k] ?? null;
  if (!is_string($v) || !in_array($v, $allowed, true)) fail(400, "Invalid $k");
  return $v;
}
function bool_in(array $b, string $k): bool { return !empty($b[$k]) && $b[$k] !== 'false'; }

/* ---------- hashing, client address ---------- */
function h(string $text): string { return hash_hmac('sha256', $text, (string)cfg()['secret']); }
function client_ip(): string {
  if (!empty(cfg()['trust_forwarded'])) {
    foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_REAL_IP', 'HTTP_X_FORWARDED_FOR'] as $hdr) {
      if (!empty($_SERVER[$hdr])) return trim(explode(',', $_SERVER[$hdr])[0]);
    }
  }
  return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
}
function is_https(): bool {
  return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}

/* ---------- rolling limits (chat questions, sign-in attempts) ----------
   take() uses one question/attempt and returns how many are left, or -1 when the limit is reached. */
function limit_take(string $key, int $limit, int $minutes): int {
  q("insert into rate_limits (k) values (?)
     on duplicate key update n = if(window_start < now() - interval ? minute, 0, n),
                             window_start = if(window_start < now() - interval ? minute, now(), window_start)", [$key, $minutes, $minutes]);
  $ok = q('update rate_limits set n = n + 1 where k = ? and n < ?', [$key, $limit])->rowCount();
  if (!$ok) return -1;
  return $limit - (int)val('select n from rate_limits where k = ?', [$key]);
}
function limit_refund(string $key): void { q('update rate_limits set n = greatest(n - 1, 0) where k = ?', [$key]); }
function limit_reset_at(string $key, int $minutes): ?string {
  $w = val('select window_start from rate_limits where k = ?', [$key]);
  return $w ? date('c', strtotime($w) + $minutes * 60) : null;
}

/* ---------- sessions ---------- */
function set_session_cookie(string $value, int $expires): void {
  setcookie(SESSION_COOKIE, $value, ['expires' => $expires, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Lax']);
}
function start_session(int $staffId): void {
  $token = bin2hex(random_bytes(32));
  $exp = time() + SESSION_DAYS * 86400;
  q('insert into sessions (token_hash, staff_id, expires_at) values (?, ?, ?)', [hash('sha256', $token), $staffId, date('Y-m-d H:i:s', $exp)]);
  q('delete from sessions where expires_at < now()');
  set_session_cookie($token, $exp);
}
function end_session(): void {
  $t = $_COOKIE[SESSION_COOKIE] ?? '';
  if ($t !== '') q('delete from sessions where token_hash = ?', [hash('sha256', $t)]);
  set_session_cookie('', time() - 3600);
}
/** The signed-in staff member (fresh from the database on every request), or null. */
function me(): ?array {
  static $me = false;
  if ($me === false) {
    $me = null;
    $t = $_COOKIE[SESSION_COOKIE] ?? '';
    if (is_string($t) && preg_match('/^[a-f0-9]{64}$/', $t)) {
      $me = row('select s.id, s.email, s.full_name, s.role, s.active, x.expires_at from sessions x join staff s on s.id = x.staff_id
                 where x.token_hash = ? and x.expires_at > now()', [hash('sha256', $t)]);
      if ($me && strtotime($me['expires_at']) < time() + 20 * 86400) {   // keep regular users signed in
        $exp = time() + SESSION_DAYS * 86400;
        q('update sessions set expires_at = ? where token_hash = ?', [date('Y-m-d H:i:s', $exp), hash('sha256', $t)]);
        set_session_cookie($t, $exp);
      }
    }
  }
  return $me;
}
/** The active role of the signed-in user, or null if signed out / not approved. */
function my_role(): ?string { $m = me(); return $m && $m['active'] && in_array($m['role'], ROLES, true) ? $m['role'] : null; }
function need(string ...$roles): string {
  $m = me();
  if (!$m) fail(401, 'Your session has ended. Please sign in again.');
  $r = my_role();
  if (!$r) fail(403, 'Your access has not been approved yet.');
  if ($roles && !in_array($r, $roles, true)) fail(403, 'Your role cannot do this.');
  return $r;
}

/* ---------- settings ---------- */
function setting(string $k, ?string $default = null): ?string { $v = val('select v from settings where k = ?', [$k]); return $v === null ? $default : (string)$v; }
function set_setting(string $k, string $v): void { q('insert into settings (k, v) values (?, ?) on duplicate key update v = values(v)', [$k, $v]); }
