<?php
/* Copy to config.php (same folder) and fill in. config.php is never committed to git.
   On Hostinger: Websites → nafclubkd.com → Databases → MySQL Databases shows the name and user. */
return [
  'db' => ['host' => 'localhost', 'port' => 3306, 'name' => 'u135802025_nafclub', 'user' => 'u135802025_nafapp', 'pass' => 'CHANGE-ME'],
  'secret' => 'CHANGE-ME-to-64-random-characters',   // used to hash visitor ids and addresses; any long random text
  'trust_forwarded' => false,                          // true only if the site sits behind a proxy/CDN that sets X-Forwarded-For
];
