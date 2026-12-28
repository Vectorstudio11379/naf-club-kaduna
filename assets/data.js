/* NAF Club Kaduna — data layer.
   Every read and write the portal makes goes through window.NafData, so the storage can change
   (demo → Supabase → Hostinger) without touching the portal screens.

   Three implementations with the same async API, chosen by assets/config.js:
     apiUrl set        : the club's own API on Hostinger (api/index.php + MySQL)   <- in use
     supabase keys set : Supabase (Postgres + Auth), kept as a fallback (supabase/schema.sql)
     neither           : demo, sample data kept in this browser's localStorage
*/
(() => {
  'use strict';
  const cfg = window.NAFCLUB_CONFIG || {};
  const LIVE = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

  /* ---------- shared helpers ---------- */
  const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const TODAY = () => iso(new Date());
  const addDays = (s, n) => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const nights = (a, b) => Math.max(0, Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5));
  const hhmm = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const ref = p => p.reservationId ? 'R-' + p.reservationId : p.orderId ? 'O-' + p.orderId : p.conferenceId ? 'C-' + p.conferenceId : '—';
  const withNames = S => {   // attach type names to rooms & reservations for display
    const nameOf = id => (S.types.find(t => t.id === id) || {}).name || '';
    S.rooms.forEach(r => r.type = nameOf(r.typeId));
    S.reservations.forEach(r => r.type = nameOf(r.typeId));
    S.payments.forEach(p => p.ref = ref(p));
    (S.menu || []).forEach(m => { m.outlet = m.outlet || 'Restaurant'; m.area = m.area || null; });
    S.people = S.people || {}; S.conferences = S.conferences || [];
    S.confPrices = S.confPrices && S.confPrices['Banquet hall'] != null ? S.confPrices : { 'Banquet hall': 90000, 'Conference hall': 90000 };
    S.corporates = S.corporates || [];
    return S;
  };

  /* =====================================================================
     DEMO  — sample data in localStorage
     ===================================================================== */
  function demoStore() {
    const KEY = 'nafclub-portal-demo-v2';
    let st = null;

    function seed() {
      const T = TODAY();
      // tiny deterministic random so every visitor sees the same history
      let s = 20261; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      const types = [
        { id: 5, name: 'Single Room', floor: 1, rate: 35000, published: false, sort: 1, maxGuests: 1, count: 0 },
        { id: 1, name: 'Deluxe Room', floor: 1, rate: 45000, published: false, sort: 2, count: 8 },
        { id: 3, name: 'Luxury Double', floor: 3, rate: 65000, published: false, sort: 3, count: 6 },
        { id: 6, name: 'Luxury Suite', floor: 3, rate: 85000, published: false, sort: 4, count: 0 },
        { id: 2, name: 'Diplomatic Suite', floor: 2, rate: 55000, published: false, sort: 5, count: 6 },
        { id: 4, name: 'Presidential Suite', floor: 4, rate: 120000, published: false, sort: 6, count: 4 },
      ];
      const rooms = [];
      types.forEach(t => { for (let i = 1; i <= t.count; i++) rooms.push({ no: `${t.floor}0${i}`, typeId: t.id, status: 'available' }); delete t.count; });
      const menu = [
        ['Jollof rice & chicken', 'Mains', 6500], ['Fried rice & turkey', 'Mains', 7500], ['Pounded yam & egusi', 'Mains', 6000],
        ['Grilled fish & plantain', 'Mains', 9000], ['Goat meat pepper soup', 'Starters', 5000], ['Club sandwich & chips', 'Light bites', 5500],
        ['Chapman', 'Drinks', 2500], ['Fresh juice', 'Drinks', 2000], ['Coffee or tea', 'Drinks', 1500], ['Bottled water', 'Drinks', 500],
      ].map(([name, cat, price], i) => ({ id: i + 1, name, cat, price, available: true, sort: i + 1 }));
      const price = n => menu.find(m => m.name === n).price;
      const rate = id => types.find(t => t.id === id).rate;

      const G = [['Maryam Ibrahim', '0803 412 5590'], ['David Okafor', '0812 330 1187'], ['Aisha Bello', '0706 554 2210'], ['Samuel James', '0905 118 7742'],
        ['Fatima Musa', '0810 226 9013'], ['Chinedu Eze', '0803 771 4420'], ['Halima Yusuf', '0816 902 3315'], ['Tunde Adeyemi', '0702 645 8890'],
        ['Grace Danjuma', '0909 331 2204'], ['Usman Abdullahi', '0807 120 5567'], ['Ngozi Obi', '0813 448 9921'], ['Ibrahim Sani', '0806 990 1123']];
      const R = [[0, 4, -2, 4, 'checked-in', 'WhatsApp', 2], [1, 1, -1, 3, 'checked-in', 'Walk-in', 1], [4, 2, -3, 3, 'checked-in', 'Phone', 2],
        [5, 3, -1, 2, 'checked-in', 'WhatsApp', 2], [6, 1, -4, 4, 'checked-in', 'Website', 1], [9, 3, -2, 5, 'checked-in', 'Phone', 2],
        [10, 1, 0, 2, 'confirmed', 'WhatsApp', 2], [2, 1, 0, 1, 'pending', 'Website', 1], [3, 2, 1, 3, 'confirmed', 'Phone', 2],
        [7, 3, 2, 2, 'pending', 'WhatsApp', 2], [8, 4, 4, 3, 'confirmed', 'Website', 2], [11, 1, -6, 2, 'checked-out', 'Walk-in', 1],
        [3, 1, -5, 1, 'cancelled', 'Website', 1]];
      const used = new Set();
      const reservations = R.map(([g, typeId, off, n, status, source, guests], i) => {
        const checkIn = addDays(T, off), checkOut = addDays(checkIn, n);
        let unit = '';
        if (status === 'checked-in') {
          const r = rooms.find(x => x.typeId === typeId && !used.has(x.no));
          if (r) { unit = r.no; used.add(r.no); r.status = 'occupied'; }
        }
        return { id: 1041 + i, guest: G[g][0], phone: G[g][1], typeId, unit, checkIn, checkOut, guests, status, source, amount: rate(typeId) * n, notes: '' };
      });
      ['104', '203'].forEach(no => { const r = rooms.find(x => x.no === no); if (r.status === 'available') r.status = 'cleaning'; });
      rooms.find(x => x.no === '305').status = 'maintenance';

      const it = (name, qty) => ({ name, qty, price: price(name) });
      const orders = [
        [301, 'Table 3', [it('Jollof rice & chicken', 2), it('Chapman', 2)], 'new', '12:40'],
        [302, 'Room 401', [it('Grilled fish & plantain', 1), it('Fresh juice', 1)], 'preparing', '12:25'],
        [303, 'Table 1', [it('Goat meat pepper soup', 2), it('Bottled water', 2)], 'preparing', '12:18'],
        [304, 'Table 6', [it('Club sandwich & chips', 1), it('Coffee or tea', 2)], 'served', '11:55'],
        [305, 'Table 2', [it('Fried rice & turkey', 2), it('Chapman', 1)], 'paid', '11:20'],
      ].map(([id, where, items, status, time]) => ({ id, where, items, status, time, date: T, total: items.reduce((s, x) => s + x.qty * x.price, 0) }));

      // ~14 months of daily takings so the reports have history to work with
      const payments = []; let pid = 801;
      const pay = (date, guest, dept, method, amount, extra = {}) => payments.push({ id: pid++, date, guest, dept, method, amount: Math.round(amount / 500) * 500, ...extra });
      const METHODS = ['Transfer', 'POS', 'Cash'];
      for (let d = -425; d <= -1; d++) {
        const date = addDays(T, d), dow = new Date(date + 'T00:00').getDay();
        const weekend = dow === 5 || dow === 6 ? 1.35 : 1, season = 1 + 0.18 * Math.sin((d / 365) * 2 * Math.PI);
        pay(date, 'Room payments (daily total)', 'Accommodation', METHODS[Math.floor(rnd() * 3)], (230000 + rnd() * 240000) * weekend * season);
        pay(date, 'Restaurant sales (daily total)', 'Restaurant', METHODS[1 + Math.floor(rnd() * 2)], (62000 + rnd() * 90000) * weekend);
        if (rnd() < 0.12) pay(date, 'Conference booking', 'Conference', 'Transfer', 150000 + rnd() * 250000);
      }
      pay(T, 'Maryam Ibrahim', 'Accommodation', 'Transfer', 240000, { reservationId: 1041 });
      pay(T, 'Chinedu Eze', 'Accommodation', 'POS', 130000, { reservationId: 1044 });
      pay(T, 'Table 2', 'Restaurant', 'POS', orders[4].total, { orderId: 305 });

      const staff = [
        { userId: 'd1', email: 'manager@demo.local', name: 'Demo Manager', role: 'Manager', active: true },
        { userId: 'd2', email: 'frontdesk@demo.local', name: 'Amina (Front desk)', role: 'Front desk', active: true },
        { userId: 'd3', email: 'kitchen@demo.local', name: 'Bayo (Restaurant)', role: 'Restaurant', active: true },
        { userId: 'd4', email: 'newstaff@demo.local', name: 'New staff member', role: null, active: false },
      ];
      return { v: 2, types, rooms, menu, reservations, orders, payments, staff, priceLog: [], next: { res: 1041 + R.length, ord: 306, pay: pid, menu: 11 } };
    }

    const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) {} };
    const loadState = () => {
      try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 2) return s; } catch (_) {}
      const s = seed(); st = s; persist(); return s;
    };
    st = loadState();
    const clone = o => JSON.parse(JSON.stringify(o));
    const logPrice = (item, kind, oldP, newP) => { if (oldP !== newP) st.priceLog.unshift({ item, kind, old: oldP, new: newP, by: 'Demo Manager', at: new Date().toISOString() }); };

    return {
      mode: 'demo',
      async session() { const role = sessionStorage.getItem('nafclub-portal-role'); return role ? { email: 'demo', name: role, role, active: true } : null; },
      async signIn() { throw new Error('Demo mode has no sign-in'); },
      async signUp() { throw new Error('Demo mode has no sign-up'); },
      async signOut() { sessionStorage.removeItem('nafclub-portal-role'); },
      async load() {
        const S = clone(st), cut = addDays(TODAY(), -8);
        S.payments = S.payments.filter(p => p.date >= cut);
        return withNames(S);
      },
      async saveReservation(r) {
        const row = { id: r.id, guest: r.guest, phone: r.phone, typeId: r.typeId, unit: r.unit || '', checkIn: r.checkIn, checkOut: r.checkOut,
          guests: r.guests, status: r.status, source: r.source, amount: r.amount, notes: r.notes || '' };
        if (!row.id) { row.id = st.next.res++; st.reservations.unshift(row); }
        else Object.assign(st.reservations.find(x => x.id === row.id), row);
        persist(); return { ...r, id: row.id };
      },
      async saveRoom(room) { Object.assign(st.rooms.find(x => x.no === room.no), { status: room.status }); persist(); return room; },
      async saveOrder(o) {
        const row = { id: o.id, where: o.where, items: o.items, status: o.status, time: o.time, date: o.date || TODAY(), total: o.items.reduce((s, x) => s + x.qty * x.price, 0) };
        if (!row.id) { row.id = st.next.ord++; st.orders.unshift(row); } else Object.assign(st.orders.find(x => x.id === row.id), row);
        persist(); return { ...o, ...row };
      },
      async addPayment(p) {
        const row = { id: st.next.pay++, date: p.date || TODAY(), guest: p.guest, dept: p.dept, method: p.method, amount: p.amount,
          reservationId: p.reservationId || null, orderId: p.orderId || null };
        st.payments.unshift(row); persist(); return { ...row, ref: ref(row) };
      },
      async saveType(t) {
        const row = st.types.find(x => x.id === t.id); logPrice(row.name, 'Room rate', row.rate, t.rate);
        Object.assign(row, { rate: t.rate, published: t.published, updatedAt: new Date().toISOString() }); persist(); return clone(row);
      },
      async saveMenuItem(m) {
        let row = m.id && st.menu.find(x => x.id === m.id);
        if (row) { logPrice(m.name, 'Menu', row.price, m.price); Object.assign(row, { name: m.name, cat: m.cat, price: m.price, available: m.available, outlet: m.outlet, area: m.area }); }
        else { row = { id: st.next.menu++, name: m.name, cat: m.cat, price: m.price, outlet: m.outlet, area: m.area, available: m.available !== false, sort: st.menu.length + 1 }; st.menu.push(row); }
        persist(); return clone(row);
      },
      async deleteMenuItem(id) { st.menu = st.menu.filter(x => x.id !== id); persist(); },
      async listStaff() { return clone(st.staff); },
      async saveStaff(s) { Object.assign(st.staff.find(x => x.userId === s.userId), { role: s.role, active: s.active }); persist(); return s; },
      async priceLog() { return clone(st.priceLog.slice(0, 15)); },
      async report(from, to) {
        const S = withNames({ types: st.types, rooms: [], reservations: clone(st.reservations), payments: clone(st.payments.filter(p => p.date >= from && p.date <= to)) });
        return {
          payments: S.payments,
          orders: clone(st.orders.filter(o => o.status === 'paid' && o.date >= from && o.date <= to)),
          reservations: S.reservations.filter(r => ['checked-in', 'checked-out'].includes(r.status) && r.checkIn <= to && r.checkOut > from),
          roomCount: st.rooms.length,
        };
      },
      async reset() { st = seed(); persist(); },
    };
  }

  /* =====================================================================
     LIVE — Supabase
     ===================================================================== */
  function liveStore() {
    const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    const num = v => v == null ? 0 : +v;

    // row <-> app object
    const fromType = r => ({ id: r.id, name: r.name, floor: r.floor, rate: num(r.rate), published: r.published, sort: r.sort, updatedAt: r.updated_at });
    const fromRoom = r => ({ no: r.no, typeId: r.type_id, status: r.status });
    const fromMenu = r => ({ id: r.id, name: r.name, cat: r.category, price: num(r.price), available: r.available, sort: r.sort });
    const fromRes = r => ({ id: r.id, guest: r.guest, phone: r.phone || '', typeId: r.type_id, unit: r.room_no || '', checkIn: r.check_in, checkOut: r.check_out,
      guests: r.guests, status: r.status, source: r.source, amount: num(r.amount), notes: r.notes || '' });
    const toRes = r => ({ guest: r.guest, phone: r.phone || null, type_id: r.typeId, room_no: r.unit || null, check_in: r.checkIn, check_out: r.checkOut,
      guests: r.guests, status: r.status, source: r.source, amount: r.amount, notes: r.notes || null });
    const fromOrd = r => ({ id: r.id, where: r.location, items: r.items || [], status: r.status, total: num(r.total), time: hhmm(r.created_at), date: iso(new Date(r.created_at)) });
    const fromPay = r => ({ id: r.id, date: r.paid_on, guest: r.payer, dept: r.dept, method: r.method, amount: num(r.amount), reservationId: r.reservation_id, orderId: r.order_id });
    const fromStaff = r => ({ userId: r.user_id, email: r.email, name: r.full_name, role: r.role, active: r.active });
    const safe = async (q, fallback = []) => { const { data, error } = await q; return error ? fallback : data; };   // tables a role may not read

    return {
      mode: 'live',
      async session() {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) return null;
        const row = (await safe(sb.from('staff').select('*').eq('user_id', session.user.id).maybeSingle(), null));
        return { userId: session.user.id, email: session.user.email, name: row ? (row.full_name || session.user.email) : session.user.email,
          role: row && row.active ? row.role : null, active: !!(row && row.active) };
      },
      async signIn(email, password) { must(await sb.auth.signInWithPassword({ email, password })); },
      async signUp(name, email, password) {
        must(await sb.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: location.href.split('#')[0] } }));
      },
      async signOut() { await sb.auth.signOut(); },
      async load() {
        const T = TODAY(), since = addDays(T, -60), paySince = addDays(T, -8), errors = [];
        // keep going if one table fails, but remember why so the portal can say so instead of showing blanks
        const get = async (label, q) => { const { data, error } = await q; if (error) { errors.push(`${label}: ${error.message}`); return []; } return data || []; };
        const [types, rooms, menu, res, ord, pay] = await Promise.all([
          get('Room rates', sb.from('room_types').select('*').order('sort')),
          get('Rooms', sb.from('rooms').select('*').order('no')),
          get('Menu', sb.from('menu_items').select('*').order('sort').order('id')),
          get('Reservations', sb.from('reservations').select('*').or(`check_out.gte.${since},status.in.(pending,confirmed,checked-in)`).order('check_in', { ascending: false }).limit(500)),
          get('Orders', sb.from('orders').select('*').or(`created_at.gte.${addDays(T, -1)},status.neq.paid`).order('created_at', { ascending: false }).limit(300)),
          get('Payments', sb.from('payments').select('*').gte('paid_on', paySince).order('id', { ascending: false }).limit(1000)),
        ]);
        const S = withNames({ types: types.map(fromType), rooms: rooms.map(fromRoom), menu: menu.map(fromMenu), reservations: res.map(fromRes),
          orders: ord.map(fromOrd), payments: pay.map(fromPay), staff: [], priceLog: [] });
        S.loadErrors = errors;
        return S;
      },
      async saveReservation(r) {
        const q = r.id ? sb.from('reservations').update(toRes(r)).eq('id', r.id) : sb.from('reservations').insert(toRes(r));
        const row = must(await q.select().single()); return { ...r, ...fromRes(row) };
      },
      async saveRoom(room) { must(await sb.from('rooms').update({ status: room.status }).eq('no', room.no)); return room; },
      async saveOrder(o) {
        const body = { location: o.where, items: o.items, status: o.status, total: o.items.reduce((s, x) => s + x.qty * x.price, 0) };
        const q = o.id ? sb.from('orders').update(body).eq('id', o.id) : sb.from('orders').insert(body);
        return fromOrd(must(await q.select().single()));
      },
      async addPayment(p) {
        const row = must(await sb.from('payments').insert({ paid_on: p.date || TODAY(), payer: p.guest, dept: p.dept, method: p.method, amount: p.amount,
          reservation_id: p.reservationId || null, order_id: p.orderId || null }).select().single());
        const out = fromPay(row); out.ref = ref(out); return out;
      },
      async saveType(t) { return fromType(must(await sb.from('room_types').update({ rate: t.rate, published: t.published }).eq('id', t.id).select().single())); },
      async saveMenuItem(m) {
        const body = { name: m.name, category: m.cat, price: m.price, available: m.available !== false };
        const q = m.id ? sb.from('menu_items').update(body).eq('id', m.id) : sb.from('menu_items').insert(body);
        return fromMenu(must(await q.select().single()));
      },
      async deleteMenuItem(id) { must(await sb.from('menu_items').delete().eq('id', id)); },
      async listStaff() { return must(await sb.from('staff').select('*').order('created_at')).map(fromStaff); },
      async saveStaff(s) { must(await sb.from('staff').update({ role: s.role, active: s.active }).eq('user_id', s.userId)); return s; },
      async priceLog() {
        return (await safe(sb.from('price_history').select('*').order('changed_at', { ascending: false }).limit(15)))
          .map(r => ({ item: r.item, kind: r.kind, old: num(r.old_price), new: num(r.new_price), by: r.changed_by || '—', at: r.changed_at }));
      },
      async report(from, to) {
        const end = addDays(to, 1);
        const [pay, ord, res, types, rooms] = await Promise.all([
          safe(sb.from('payments').select('*').gte('paid_on', from).lte('paid_on', to).order('paid_on').limit(20000)),
          safe(sb.from('orders').select('*').eq('status', 'paid').gte('created_at', from).lt('created_at', end).limit(20000)),
          safe(sb.from('reservations').select('*').in('status', ['checked-in', 'checked-out']).lte('check_in', to).gt('check_out', from).limit(20000)),
          safe(sb.from('room_types').select('*')), safe(sb.from('rooms').select('no')),
        ]);
        const S = withNames({ types: types.map(fromType), rooms: [], reservations: res.map(fromRes), payments: pay.map(fromPay) });
        return { payments: S.payments, orders: ord.map(fromOrd), reservations: S.reservations, roomCount: rooms.length };
      },
      onAuthChange(fn) { sb.auth.onAuthStateChange((evt) => fn(evt)); },
    };
  }

  /* =====================================================================
     LIVE — the club's own API on Hostinger (api/index.php + MySQL)
     ===================================================================== */
  function apiStore() {
    const base = cfg.apiUrl.replace(/\/?$/, '/');
    let onOut = null;
    async function call(a, body = {}) {
      let res;
      try {
        res = await fetch(`${base}?a=${a}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-NAF': '1' }, body: JSON.stringify(body) });
      } catch (_) { throw new Error('Could not reach the server. Check your internet connection.'); }
      const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }));
      if (res.status === 401 && a !== 'signin' && onOut) onOut('SIGNED_OUT');
      if (!res.ok) throw new Error(data.error || `Server error (${res.status})`);
      return data;
    }
    return {
      mode: 'live',
      session: () => call('session'),
      async signIn(email, password) { await call('signin', { email, password }); },
      async signUp(name, email, password) { return (await call('signup', { name, email, password })).message; },
      async signOut() { await call('signout').catch(() => {}); },
      async load() { return withNames(await call('load')); },
      saveReservation: async r => ({ ...r, ...(await call('saveReservation', r)) }),
      saveRoom: async room => { await call('saveRoom', room); return room; },
      saveOrder: o => call('saveOrder', o),
      async addPayment(p) { const out = await call('addPayment', p); out.ref = ref(out); return out; },
      saveType: t => call('saveType', t),
      saveMenuItem: m => call('saveMenuItem', m),
      async deleteMenuItem(id) { await call('deleteMenuItem', { id }); },
      listStaff: () => call('listStaff'),
      saveStaff: async s => { await call('saveStaff', s); return s; },
      addStaff: s => call('addStaff', s),
      setStaffPassword: (userId, password) => call('setStaffPassword', { userId, password }),
      addRoom: r => call('addRoom', r),
      async deleteRoom(no) { await call('deleteRoom', { no }); },
      chargeOrder: id => call('chargeOrder', { id }),
      async payOrder(id, method) { const d = await call('payOrder', { id, method }); d.payment.ref = ref(d.payment); return d; },
      postOrder: b => call('postOrder', b),
      voidOrder: (id, reason) => call('voidOrder', { id, reason }),
      call,   // generic access for the workflow screens in portal-hms.js
      customers: () => call('customers'),
      customer: id => call('customer', { id }),
      saveCustomer: c => call('saveCustomer', c),
      saveConference: c => call('saveConference', c),
      saveConfPrices: p => call('saveConfPrices', p),
      async settleRoomService(reservationId, method) { const d = await call('settleRoomService', { reservationId, method }); d.payments.forEach(p => p.ref = ref(p)); return d; },
      priceLog: () => call('priceLog'),
      getSettings: () => call('getSettings'),
      saveSettings: s => call('saveSettings', s),
      async report(from, to) {
        const d = await call('report', { from, to });
        const S = withNames({ types: d.types, rooms: [], reservations: d.reservations, payments: d.payments });
        return { payments: S.payments, orders: d.orders, reservations: S.reservations, roomCount: d.roomCount };
      },
      onAuthChange(fn) { onOut = fn; },
    };
  }

  window.NafData = cfg.apiUrl ? apiStore() : LIVE && window.supabase ? liveStore() : demoStore();
  window.NafData.helpers = { iso, TODAY, addDays, nights };
})();
