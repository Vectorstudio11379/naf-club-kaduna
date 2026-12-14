-- =====================================================================
--  NAF Club Kaduna — database for the website and staff portal (Hostinger MySQL / MariaDB)
--  Applied by:  php tools/db_setup.php      (safe to re-run: only creates what is missing)
--
--  Access rules are enforced by api/index.php: every request is checked against the signed-in
--  staff member's role before it touches a table. The website's public pages can only read
--  published room rates and use the chat assistant.
-- =====================================================================

-- ---------- staff & sign-in ------------------------------------------
create table if not exists staff (
  id            int unsigned auto_increment primary key,
  email         varchar(190) not null unique,
  full_name     varchar(120) not null default '',
  password_hash varchar(255) not null,
  role          enum('Front desk', 'Restaurant', 'Bar', 'Manager') null,   -- null until a manager approves
  active        tinyint(1) not null default 0,
  created_at    datetime not null default current_timestamp,
  last_login    datetime null
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists sessions (
  token_hash char(64) primary key,              -- sha-256 of the cookie value; the raw token is never stored
  staff_id   int unsigned not null,
  created_at datetime not null default current_timestamp,
  expires_at datetime not null,
  index (staff_id),
  constraint sessions_staff foreign key (staff_id) references staff(id) on delete cascade
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- shared counter for the chat question limit and failed sign-in attempts (keys are hashed)
create table if not exists rate_limits (
  k            varchar(80) primary key,
  n            int not null default 0,
  window_start datetime not null default current_timestamp
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- settings a manager can change from the portal (the Gemini key lives here, never in the website files)
create table if not exists settings (
  k varchar(60) primary key,
  v text not null
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- rooms & rates --------------------------------------------
create table if not exists room_types (
  id         int unsigned auto_increment primary key,
  name       varchar(80) not null unique,
  floor      int not null,
  rate       decimal(12,2) not null default 0,       -- nightly rate in naira
  published  tinyint(1) not null default 0,          -- 1 = shown on the website
  max_guests int not null default 2,                 -- most guests a booking for this room type may have
  sort       int not null default 0,
  updated_at datetime not null default current_timestamp on update current_timestamp,
  check (rate >= 0)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists rooms (
  no      varchar(10) primary key,
  type_id int unsigned not null,
  status  enum('available', 'occupied', 'cleaning', 'maintenance') not null default 'available',
  constraint rooms_type foreign key (type_id) references room_types(id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists menu_items (
  id         int unsigned auto_increment primary key,
  name       varchar(120) not null,
  category   varchar(60) not null,
  price      decimal(12,2) not null,
  available  tinyint(1) not null default 1,
  outlet     enum('Restaurant', 'Bar') not null default 'Restaurant',   -- Bar = bar and nightclub menu
  sort       int not null default 0,
  updated_at datetime not null default current_timestamp on update current_timestamp,
  check (price >= 0)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- customers (a small CRM: one row per phone number) ----------
create table if not exists customers (
  id         int unsigned auto_increment primary key,
  name       varchar(120) not null,
  phone      varchar(40) not null,
  phone_key  varchar(20) not null unique,             -- digits only, Nigerian numbers as 234…, to find repeat guests
  email      varchar(190) null,
  notes      text null,
  marketing  tinyint(1) not null default 1,           -- 0 = asked not to receive promotions
  created_at datetime not null default current_timestamp,
  created_by int unsigned null,
  updated_at datetime not null default current_timestamp on update current_timestamp
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- operations -----------------------------------------------
create table if not exists reservations (
  id         bigint unsigned auto_increment primary key,
  guest      varchar(120) not null,
  phone      varchar(40) null,
  type_id    int unsigned not null,
  room_no    varchar(10) null,
  check_in   date not null,
  check_out  date not null,
  guests     int not null default 1,
  status     enum('pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled') not null default 'confirmed',
  source     varchar(30) not null default 'Phone',
  amount     decimal(12,2) not null default 0,
  notes      text null,
  created_at datetime not null default current_timestamp,
  created_by int unsigned null,
  customer_id    int unsigned null,
  checked_in_by  int unsigned null,
  checked_in_at  datetime null,
  checked_out_by int unsigned null,
  checked_out_at datetime null,
  index (check_out), index (status), index (customer_id),
  constraint res_cust foreign key (customer_id) references customers(id),
  constraint res_type foreign key (type_id) references room_types(id),
  constraint res_room foreign key (room_no) references rooms(no),
  check (check_out > check_in)
) engine=InnoDB auto_increment=1001 default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists orders (
  id         bigint unsigned auto_increment primary key,
  location   varchar(60) not null,                 -- 'Table 3' or 'Room 402'
  items      longtext not null,                    -- JSON: [{name, qty, price}]
  total      decimal(12,2) not null default 0,
  status     enum('new', 'preparing', 'served', 'charged', 'paid') not null default 'new',   -- charged = added to a guest's room bill
  reservation_id bigint unsigned null,              -- the stay a room-service order was charged to
  outlet     enum('Restaurant', 'Bar') not null default 'Restaurant',
  created_at datetime not null default current_timestamp,
  created_by int unsigned null,
  index (created_at), index (status),
  constraint ord_res foreign key (reservation_id) references reservations(id)
) engine=InnoDB auto_increment=301 default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists conference_bookings (
  id          bigint unsigned auto_increment primary key,
  customer_id int unsigned null,
  client      varchar(120) not null,                  -- person or organisation
  phone       varchar(40) not null,
  event_date  date not null,
  session     enum('Morning', 'Afternoon', 'Evening', 'Full day') not null,
  guests      int not null default 0,
  amount      decimal(12,2) not null default 0,
  status      enum('pending', 'confirmed', 'completed', 'cancelled') not null default 'confirmed',
  notes       text null,
  created_at  datetime not null default current_timestamp,
  created_by  int unsigned null,
  index (event_date),
  constraint conf_cust foreign key (customer_id) references customers(id)
) engine=InnoDB auto_increment=501 default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists payments (
  id             bigint unsigned auto_increment primary key,
  paid_on        date not null,
  payer          varchar(120) not null,
  dept           enum('Accommodation', 'Restaurant', 'Bar', 'Conference', 'Other') not null,
  method         enum('Cash', 'POS', 'Transfer') not null,
  amount         decimal(12,2) not null,
  reservation_id bigint unsigned null,
  order_id       bigint unsigned null,
  conference_id  bigint unsigned null,
  created_at     datetime not null default current_timestamp,
  created_by     int unsigned null,
  index (paid_on),
  constraint pay_res foreign key (reservation_id) references reservations(id),
  constraint pay_ord foreign key (order_id) references orders(id),
  constraint pay_conf foreign key (conference_id) references conference_bookings(id),
  check (amount > 0)
) engine=InnoDB auto_increment=801 default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- price history (written by the API on every price change) ----
create table if not exists price_history (
  id         bigint unsigned auto_increment primary key,
  item       varchar(120) not null,
  kind       varchar(20) not null,                 -- 'Room rate' or 'Menu'
  old_price  decimal(12,2) null,
  new_price  decimal(12,2) null,
  changed_by varchar(190) null,
  changed_at datetime not null default current_timestamp,
  index (changed_at)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;
