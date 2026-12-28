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
  role          enum('Front desk', 'Restaurant', 'Bar', 'Kitchen', 'Housekeeping', 'Supply officer', 'Accounts', 'Manager') null,   -- null until a manager approves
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
  status  enum('available', 'occupied', 'dirty', 'cleaning', 'inspection', 'maintenance') not null default 'available',   -- only 'available' can be let
  constraint rooms_type foreign key (type_id) references room_types(id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists menu_items (
  id         int unsigned auto_increment primary key,
  name       varchar(120) not null,
  category   varchar(60) not null,
  price      decimal(12,2) not null,
  available  tinyint(1) not null default 1,
  outlet     enum('Restaurant', 'Bar', 'Laundry') not null default 'Restaurant',   -- Bar = a bar or lounge menu; Laundry = laundry price list
  area       varchar(40) null,                       -- which bar's price list: VIP 228 Lounge, Regular 228 Lounge, Pool bar, Garden / Bush bar, Nightclub
  price_from tinyint(1) not null default 0,          -- the price is a minimum; staff enter the actual price on the order
  note       varchar(255) null,
  stock_item_id int unsigned null,                   -- bar stock reduced by stock_qty when this item is sold
  stock_qty  decimal(10,3) not null default 1,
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
  category   enum('Regular', 'Military', 'Paramilitary', 'NGO') not null default 'Regular',
  service_no varchar(60) null,                       -- service number / ID number shown on the service ID
  service_org varchar(160) null,                     -- e.g. Nigerian Air Force, NSCDC, or the NGO's name
  id_photo   varchar(80) null,                       -- file in api/private/uploads (never served directly)
  verified_by int unsigned null,
  verified_at datetime null,
  created_at datetime not null default current_timestamp,
  created_by int unsigned null,
  updated_at datetime not null default current_timestamp on update current_timestamp
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- corporate accounts and group bookings ----------------------
create table if not exists corporate_accounts (
  id            int unsigned auto_increment primary key,
  name          varchar(160) not null,                 -- name on statements, e.g. 'NAF 061 Comms Group'
  organisation  varchar(160) not null,                 -- e.g. Nigerian Air Force
  command       varchar(160) null,                     -- institution / command / formation
  unit          varchar(160) null,
  category      enum('Military', 'Paramilitary', 'NGO', 'Corporate') not null default 'Corporate',
  contact_name  varchar(120) null,
  contact_phone varchar(40) null,
  contact_email varchar(190) null,
  posting_approved tinyint(1) not null default 0,      -- 1 = a manager approved charging to this account
  approved_by   int unsigned null,
  approved_at   datetime null,
  credit_limit  decimal(14,2) null,                    -- most it may owe; null = no limit
  terms_days    int not null default 30,               -- days allowed to settle before an item is overdue
  active        tinyint(1) not null default 1,
  notes         text null,
  created_at    datetime not null default current_timestamp,
  created_by    int unsigned null
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists group_bookings (
  id          bigint unsigned auto_increment primary key,
  name        varchar(160) not null,
  corporate_id int unsigned null,
  rep_name    varchar(120) not null,                   -- the authorised representative who booked
  rep_phone   varchar(40) not null,
  rep_email   varchar(190) null,
  billing     enum('individual', 'corporate') not null default 'individual',
  check_in    date not null,
  check_out   date not null,
  notes       text null,
  created_at  datetime not null default current_timestamp,
  created_by  int unsigned null,
  constraint grp_corp foreign key (corporate_id) references corporate_accounts(id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci auto_increment=101;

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
  status     enum('pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled', 'expired') not null default 'confirmed',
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
  group_id       bigint unsigned null,
  corporate_id   int unsigned null,
  billing        enum('individual', 'corporate') not null default 'individual',
  category       varchar(20) not null default 'Regular',   -- customer category when booked
  gross_amount   decimal(12,2) null,                       -- room total before the category discount
  discount_pct   decimal(5,2) not null default 0,
  deadline       datetime null,                            -- unpaid phone bookings expire after this
  deadline_note  varchar(255) null,
  index (check_out), index (status), index (customer_id), index (corporate_id),
  constraint res_grp foreign key (group_id) references group_bookings(id),
  constraint res_corp foreign key (corporate_id) references corporate_accounts(id),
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
  status     enum('new', 'preparing', 'served', 'charged', 'paid', 'void') not null default 'new',   -- charged = added to a guest's room bill
  reservation_id bigint unsigned null,              -- the stay a room-service order was charged to
  outlet     enum('Restaurant', 'Bar', 'Laundry') not null default 'Restaurant',
  service_charge decimal(12,2) not null default 0,     -- room-service charge, included in total
  void_reason varchar(255) null,
  void_by    int unsigned null,
  created_at datetime not null default current_timestamp,
  created_by int unsigned null,
  index (created_at), index (status),
  constraint ord_res foreign key (reservation_id) references reservations(id)
) engine=InnoDB auto_increment=301 default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists conference_bookings (
  id          bigint unsigned auto_increment primary key,
  customer_id int unsigned null,
  venue       enum('Banquet hall', 'Conference hall') not null default 'Conference hall',   -- banquet: parties and events; conference: meetings; hired by the day
  client      varchar(120) not null,                  -- person or organisation
  phone       varchar(40) not null,
  event_date  date not null,
  session     enum('Morning', 'Afternoon', 'Evening', 'Full day') not null,
  guests      int not null default 0,
  amount      decimal(12,2) not null default 0,
  status      enum('pending', 'confirmed', 'completed', 'cancelled') not null default 'confirmed',
  event_type  varchar(60) null,
  layout      varchar(60) null,
  equipment   varchar(255) null,
  quoted_amount decimal(12,2) null,
  price_status enum('quote', 'approved') not null default 'approved',   -- the agreed price needs a manager's approval
  approved_by int unsigned null,
  approved_at datetime null,
  notes       text null,
  created_at  datetime not null default current_timestamp,
  created_by  int unsigned null,
  index (event_date),
  constraint conf_cust foreign key (customer_id) references customers(id)
) engine=InnoDB auto_increment=501 default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- services posted to a guest's bill (and to their corporate account when the stay is corporate-billed)
create table if not exists charges (
  id             bigint unsigned auto_increment primary key,
  reservation_id bigint unsigned null,
  corporate_id   int unsigned null,
  guest          varchar(120) not null,
  dept           enum('Restaurant', 'Room service', 'Bar', 'Laundry', 'Conference', 'Other') not null,
  description    varchar(255) not null,
  amount         decimal(12,2) not null,               -- includes any service charge
  service_charge decimal(12,2) not null default 0,
  order_id       bigint unsigned null,
  created_at     datetime not null default current_timestamp,
  created_by     int unsigned null,
  void_at        datetime null,
  void_by        int unsigned null,
  void_reason    varchar(255) null,
  index (reservation_id), index (corporate_id), index (created_at),
  constraint chg_res foreign key (reservation_id) references reservations(id),
  constraint chg_corp foreign key (corporate_id) references corporate_accounts(id),
  constraint chg_ord foreign key (order_id) references orders(id),
  check (amount > 0)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci auto_increment=2001;

-- a corporate settlement: one receipt, split across the account's oldest unpaid items as payments
create table if not exists corporate_payments (
  id           bigint unsigned auto_increment primary key,
  corporate_id int unsigned not null,
  paid_on      date not null,
  method       enum('Cash', 'POS', 'Transfer') not null,
  amount       decimal(14,2) not null,
  reference    varchar(120) null,
  unallocated  decimal(14,2) not null default 0,       -- left over as credit on the account
  created_at   datetime not null default current_timestamp,
  created_by   int unsigned null,
  constraint cpay_corp foreign key (corporate_id) references corporate_accounts(id),
  check (amount > 0)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci auto_increment=9001;

create table if not exists cash_shifts (
  id            bigint unsigned auto_increment primary key,
  staff_id      int unsigned not null,
  opened_at     datetime not null default current_timestamp,
  opening_float decimal(12,2) not null default 0,
  closed_at     datetime null,
  counted_cash  decimal(12,2) null,
  expected_cash decimal(12,2) null,                     -- float + cash taken during the shift
  notes         varchar(255) null,
  index (staff_id), index (opened_at)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists payments (
  id             bigint unsigned auto_increment primary key,
  paid_on        date not null,
  payer          varchar(120) not null,
  dept           enum('Accommodation', 'Restaurant', 'Bar', 'Laundry', 'Conference', 'Other') not null,
  method         enum('Cash', 'POS', 'Transfer') not null,
  amount         decimal(12,2) not null,
  reservation_id bigint unsigned null,
  order_id       bigint unsigned null,
  conference_id  bigint unsigned null,
  created_at     datetime not null default current_timestamp,
  created_by     int unsigned null,
  charge_id      bigint unsigned null,                -- a posted service this pays for
  corporate_payment_id bigint unsigned null,          -- part of a corporate settlement
  verified_by    int unsigned null,                   -- transfers wait for Accounts to confirm the money arrived
  verified_at    datetime null,
  shift_id       bigint unsigned null,
  index (paid_on), index (charge_id),
  constraint pay_chg foreign key (charge_id) references charges(id),
  constraint pay_cpay foreign key (corporate_payment_id) references corporate_payments(id),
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

-- ---------- refunds and write-offs (need a manager's approval) ----------
create table if not exists adjustments (
  id             bigint unsigned auto_increment primary key,
  kind           enum('refund', 'write-off') not null,
  reservation_id bigint unsigned null,
  charge_id      bigint unsigned null,
  amount         decimal(12,2) not null,
  method         enum('Cash', 'POS', 'Transfer') null,  -- how a refund is paid back
  reason         varchar(255) not null,
  status         enum('pending', 'approved', 'rejected') not null default 'pending',
  requested_by   int unsigned null,
  requested_at   datetime not null default current_timestamp,
  decided_by     int unsigned null,
  decided_at     datetime null,
  decided_note   varchar(255) null,
  index (status),
  constraint adj_res foreign key (reservation_id) references reservations(id),
  constraint adj_chg foreign key (charge_id) references charges(id),
  check (amount > 0)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- stores, requisitions and expenses ----------
create table if not exists stock_items (
  id            int unsigned auto_increment primary key,
  name          varchar(120) not null,
  unit          varchar(30) not null default 'pcs',
  store         enum('Kitchen', 'Bar') not null,
  qty           decimal(12,3) not null default 0,
  reorder_level decimal(12,3) not null default 0,
  active        tinyint(1) not null default 1,
  unique (store, name)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists stock_moves (
  id         bigint unsigned auto_increment primary key,
  item_id    int unsigned not null,
  qty_change decimal(12,3) not null,
  kind       enum('purchase', 'sale', 'adjust', 'issue') not null,
  ref        varchar(40) null,                          -- e.g. REQ-3001 or O-412
  note       varchar(255) null,
  balance    decimal(12,3) not null,                    -- stock after this move
  created_at datetime not null default current_timestamp,
  created_by int unsigned null,
  index (item_id, created_at),
  constraint mv_item foreign key (item_id) references stock_items(id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists requisitions (
  id            bigint unsigned auto_increment primary key,
  dept          enum('Kitchen', 'Bar') not null,
  trip          tinyint(1) not null default 0,          -- recorded after a market trip (NAF Form S5009), authorised afterwards
  purpose       varchar(255) not null,
  date_required date not null,
  status        enum('pending', 'reviewed', 'approved', 'rejected', 'returned', 'purchased', 'received', 'recorded') not null default 'pending',
  requested_by  int unsigned null,
  created_at    datetime not null default current_timestamp,
  reviewed_by   int unsigned null, reviewed_at datetime null,
  approved_by   int unsigned null, approved_at datetime null,
  decision_note varchar(255) null,
  assigned_to   int unsigned null,                      -- supply officer (bar purchases)
  purchased_by  int unsigned null, purchased_at datetime null,
  supplier      varchar(160) null,
  actual_total  decimal(12,2) null,
  receipt       varchar(80) null,                       -- file in api/private/uploads
  received_by   int unsigned null, received_at datetime null,
  receive_note  varchar(255) null,
  recorded_by   int unsigned null, recorded_at datetime null,
  index (status), index (dept)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci auto_increment=3001;

create table if not exists requisition_items (
  id            bigint unsigned auto_increment primary key,
  req_id        bigint unsigned not null,
  name          varchar(120) not null,
  stock_item_id int unsigned null,
  unit          varchar(30) not null default 'pcs',
  qty           decimal(12,3) not null,
  est_cost      decimal(12,2) not null default 0,       -- estimated cost of the whole line
  approved_qty  decimal(12,3) null,
  bought_qty    decimal(12,3) null,
  actual_cost   decimal(12,2) null,
  received_qty  decimal(12,3) null,
  constraint rqi_req foreign key (req_id) references requisitions(id) on delete cascade
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

create table if not exists expenses (
  id             bigint unsigned auto_increment primary key,
  spent_on       date not null,
  category       varchar(60) not null,
  description    varchar(255) not null,
  amount         decimal(12,2) not null,
  method         enum('Cash', 'POS', 'Transfer') not null default 'Cash',
  requisition_id bigint unsigned null,
  created_at     datetime not null default current_timestamp,
  created_by     int unsigned null,
  index (spent_on),
  constraint exp_req foreign key (requisition_id) references requisitions(id),
  check (amount > 0)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;

-- ---------- audit trail: who approved, changed, voided or reversed what ----------
create table if not exists audit_log (
  id        bigint unsigned auto_increment primary key,
  at        datetime not null default current_timestamp,
  staff_id  int unsigned null,
  action    varchar(60) not null,
  entity    varchar(30) not null,
  entity_id varchar(30) null,
  detail    varchar(500) null,
  index (at), index (entity, entity_id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_unicode_ci;
