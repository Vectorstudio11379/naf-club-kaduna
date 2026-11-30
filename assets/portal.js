/* NAF Club Kaduna — staff portal (DEMO).
   Everything here is sample data kept in this browser's localStorage. Nothing is sent anywhere. */
(() => {
  'use strict';
  const KEY = 'nafclub-portal-demo-v1';
  const $ = id => document.getElementById(id);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- dates & money ---------------- */
  const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const TODAY = iso(new Date());
  const addDays = (s, n) => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const nights = (a, b) => Math.max(0, Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5));
  const fmtD = s => new Date(s + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const naira = n => '₦' + Math.round(n).toLocaleString('en-NG');
  const timeNow = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  /* ---------------- sample catalogue (illustrative) ---------------- */
  const TYPES = [
    { name: 'Deluxe Room', short: 'Deluxe', floor: 1, count: 8, rate: 45000 },
    { name: 'Diplomatic Room', short: 'Diplomatic', floor: 2, count: 6, rate: 55000 },
    { name: 'Luxury Double', short: 'Luxury', floor: 3, count: 6, rate: 65000 },
    { name: 'Presidential Suite', short: 'Presidential', floor: 4, count: 4, rate: 120000 },
  ];
  const rateOf = t => (TYPES.find(x => x.name === t) || TYPES[0]).rate;
  const MENU = [
    ['Jollof rice & chicken', 6500, 'Mains'], ['Fried rice & turkey', 7500, 'Mains'], ['Pounded yam & egusi', 6000, 'Mains'],
    ['Grilled fish & plantain', 9000, 'Mains'], ['Goat meat pepper soup', 5000, 'Starters'], ['Club sandwich & chips', 5500, 'Light bites'],
    ['Chapman', 2500, 'Drinks'], ['Fresh juice', 2000, 'Drinks'], ['Coffee or tea', 1500, 'Drinks'], ['Bottled water', 500, 'Drinks'],
  ].map(([name, price, cat]) => ({ name, price, cat }));
  const STATUS_RES = { pending: 'Pending', confirmed: 'Confirmed', 'checked-in': 'Checked in', 'checked-out': 'Checked out', cancelled: 'Cancelled' };
  const STATUS_ROOM = { available: 'Available', occupied: 'Occupied', cleaning: 'Cleaning', maintenance: 'Maintenance' };
  const STATUS_ORD = { new: 'New', preparing: 'Preparing', served: 'Served', paid: 'Paid' };
  const pill = (st, map) => `<span class="pill st-${st}">${map[st] || st}</span>`;

  /* ---------------- roles: what each kind of staff sees ---------------- */
  const NAV = {
    overview: ['Overview', 'i-grid'], kitchen: ['Dashboard', 'i-grid'], reservations: ['Reservations', 'i-cal'], rooms: ['Rooms', 'i-bed'],
    restaurant: ['Orders', 'i-dish'], menu: ['Menu', 'i-list'], payments: ['Payments', 'i-naira'], reports: ['Reports', 'i-chart'],
  };
  const ROLES = {
    'Front desk': { views: ['overview', 'reservations', 'rooms', 'payments'], depts: ['Accommodation', 'Conference', 'Other'], blurb: 'Front office' },
    'Restaurant': { views: ['kitchen', 'restaurant', 'menu', 'payments'], depts: ['Restaurant'], blurb: 'Food & beverage' },
    'Manager': { views: ['overview', 'reservations', 'rooms', 'restaurant', 'menu', 'payments', 'reports'], depts: ['Accommodation', 'Restaurant', 'Conference', 'Other'], blurb: 'Full access' },
  };
  const RC = () => ROLES[role] || ROLES['Front desk'];
  const initials = n => n.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();

  /* ---------------- seed ---------------- */
  function seed() {
    const rooms = [];
    TYPES.forEach(t => { for (let i = 1; i <= t.count; i++) rooms.push({ no: `${t.floor}0${i}`, type: t.name, status: 'available' }); });
    const G = [
      ['Maryam Ibrahim', '0803 412 5590'], ['David Okafor', '0812 330 1187'], ['Aisha Bello', '0706 554 2210'], ['Samuel James', '0905 118 7742'],
      ['Fatima Musa', '0810 226 9013'], ['Chinedu Eze', '0803 771 4420'], ['Halima Yusuf', '0816 902 3315'], ['Tunde Adeyemi', '0702 645 8890'],
      ['Grace Danjuma', '0909 331 2204'], ['Usman Abdullahi', '0807 120 5567'], ['Ngozi Obi', '0813 448 9921'], ['Ibrahim Sani', '0806 990 1123'],
    ];
    // [guest index, type, check-in offset, nights, status, source, guests]
    const R = [
      [0, 'Presidential Suite', -2, 4, 'checked-in', 'WhatsApp', 2], [1, 'Deluxe Room', -1, 3, 'checked-in', 'Walk-in', 1],
      [4, 'Diplomatic Room', -3, 3, 'checked-in', 'Phone', 2], [5, 'Luxury Double', -1, 2, 'checked-in', 'WhatsApp', 2],
      [6, 'Deluxe Room', -4, 4, 'checked-in', 'Website', 1], [9, 'Luxury Double', -2, 5, 'checked-in', 'Phone', 2],
      [10, 'Deluxe Room', 0, 2, 'confirmed', 'WhatsApp', 2], [2, 'Deluxe Room', 0, 1, 'pending', 'Website', 1],
      [3, 'Diplomatic Room', 1, 3, 'confirmed', 'Phone', 2], [7, 'Luxury Double', 2, 2, 'pending', 'WhatsApp', 2],
      [8, 'Presidential Suite', 4, 3, 'confirmed', 'Website', 2], [11, 'Deluxe Room', -6, 2, 'checked-out', 'Walk-in', 1],
      [3, 'Deluxe Room', -5, 1, 'cancelled', 'Website', 1],
    ];
    const used = new Set();
    const reservations = R.map(([g, type, off, n, status, source, guests], i) => {
      const checkIn = addDays(TODAY, off), checkOut = addDays(checkIn, n);
      let unit = '';
      if (status === 'checked-in') {
        const r = rooms.find(x => x.type === type && !used.has(x.no));
        if (r) { unit = r.no; used.add(r.no); r.status = 'occupied'; }
      }
      return { id: 'R-' + (1041 + i), guest: G[g][0], phone: G[g][1], type, unit, checkIn, checkOut, guests, status, source,
        amount: rateOf(type) * n, notes: '', created: addDays(checkIn, -3) };
    });
    // a few rooms being cleaned / under maintenance
    ['104', '203'].forEach(no => { const r = rooms.find(x => x.no === no); if (r && r.status === 'available') r.status = 'cleaning'; });
    const mt = rooms.find(x => x.no === '305'); if (mt && mt.status === 'available') mt.status = 'maintenance';

    const item = (name, qty) => { const m = MENU.find(x => x.name === name); return { name, qty, price: m.price }; };
    const orders = [
      { id: 'O-301', where: 'Table 3', items: [item('Jollof rice & chicken', 2), item('Chapman', 2)], status: 'new', time: '12:40' },
      { id: 'O-302', where: 'Room 401', items: [item('Grilled fish & plantain', 1), item('Fresh juice', 1)], status: 'preparing', time: '12:25' },
      { id: 'O-303', where: 'Table 1', items: [item('Goat meat pepper soup', 2), item('Bottled water', 2)], status: 'preparing', time: '12:18' },
      { id: 'O-304', where: 'Table 6', items: [item('Club sandwich & chips', 1), item('Coffee or tea', 2)], status: 'served', time: '11:55' },
      { id: 'O-305', where: 'Table 2', items: [item('Fried rice & turkey', 2), item('Chapman', 1)], status: 'paid', time: '11:20' },
    ];
    const payments = [];
    let pid = 801;
    const pay = (date, guest, ref, dept, method, amount) => payments.push({ id: 'P-' + pid++, date, guest, ref, dept, method, amount });
    // the last 7 days of activity so the reports have something to show
    const daily = [[310000, 96000], [245000, 74000], [420000, 128000], [365000, 102000], [290000, 88000], [455000, 141000]];
    daily.forEach(([acc, rest], i) => {
      const d = addDays(TODAY, i - 6);
      pay(d, 'Room payments', 'Daily total', 'Accommodation', ['Transfer', 'POS', 'Cash'][i % 3], acc);
      pay(d, 'Restaurant sales', 'Daily total', 'Restaurant', ['POS', 'Cash', 'POS'][i % 3], rest);
    });
    pay(TODAY, 'Maryam Ibrahim', 'R-1041', 'Accommodation', 'Transfer', 240000);
    pay(TODAY, 'Chinedu Eze', 'R-1044', 'Accommodation', 'POS', 130000);
    pay(TODAY, 'Table 2', 'O-305', 'Restaurant', 'POS', orders[4].items.reduce((s, x) => s + x.qty * x.price, 0));
    return { v: 1, seeded: TODAY, reservations, rooms, orders, payments, nextRes: 1041 + R.length, nextOrd: 306, nextPay: pid, off: [] };
  }

  let S;
  const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 1) return s; } catch (_) {} return seed(); };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
  S = load(); if (!S.off) S.off = []; save();   // `off` = menu items marked sold out

  /* ---------------- ui helpers ---------------- */
  let toastT;
  const toast = msg => {
    const t = $('toast'); t.innerHTML = `<svg class="i"><use href="#i-check"/></svg>${esc(msg)}`;
    t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  };
  let lastFocus = null;
  const openModal = (title, html, onMount) => {
    lastFocus = document.activeElement;
    $('mTitle').textContent = title; $('mBody').innerHTML = html; $('modal').hidden = false;
    document.body.style.overflow = 'hidden';
    onMount && onMount($('mBody'));
    const f = $('mBody').querySelector('input,select,textarea,button'); f && f.focus();
  };
  const closeModal = () => { $('modal').hidden = true; document.body.style.overflow = ''; lastFocus && lastFocus.focus && lastFocus.focus(); };
  $('modal').addEventListener('click', e => { if (e.target === $('modal') || e.target.closest('[data-close]')) closeModal(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modal').hidden) closeModal(); });

  const opt = (list, sel) => list.map(v => `<option${v === sel ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const resById = id => S.reservations.find(r => r.id === id);
  const roomByNo = no => S.rooms.find(r => r.no === no);
  const occupantOf = no => S.reservations.find(r => r.unit === no && r.status === 'checked-in');
  const orderTotal = o => o.items.reduce((s, x) => s + x.qty * x.price, 0);

  /* ---------------- actions ---------------- */
  function setResStatus(id, status) {
    const r = resById(id); if (!r) return;
    if (status === 'checked-in') {
      let room = r.unit && roomByNo(r.unit);
      if (!room || room.status !== 'available') room = S.rooms.find(x => x.type === r.type && x.status === 'available');
      if (!room) { toast(`No ${r.type} is available right now`); return; }
      room.status = 'occupied'; r.unit = room.no;
      toast(`${r.guest} checked in to room ${room.no}`);
    } else if (status === 'checked-out') {
      const room = roomByNo(r.unit); if (room) room.status = 'cleaning';
      toast(`${r.guest} checked out. Room ${r.unit} sent for cleaning`);
    } else if (status === 'cancelled') {
      toast(`Reservation ${r.id} cancelled`);
    } else toast(`Reservation ${r.id} ${STATUS_RES[status].toLowerCase()}`);
    r.status = status; save(); render();
  }

  function resForm(r) {
    const isNew = !r; r = r || { guest: '', phone: '', type: 'Deluxe Room', checkIn: TODAY, checkOut: addDays(TODAY, 1), guests: 2, source: 'Phone', notes: '', status: 'confirmed' };
    openModal(isNew ? 'New reservation' : `Edit ${r.id}`, `
      <form class="form" id="fRes" novalidate>
        <div class="full"><label for="rG">Guest name</label><input id="rG" value="${esc(r.guest)}" required></div>
        <div><label for="rP">Phone</label><input id="rP" type="tel" value="${esc(r.phone)}"></div>
        <div><label for="rS">Source</label><select id="rS">${opt(['Phone', 'WhatsApp', 'Website', 'Walk-in'], r.source)}</select></div>
        <div class="full"><label for="rT">Room type</label><select id="rT">${opt(TYPES.map(t => t.name), r.type)}</select></div>
        <div><label for="rI">Check-in</label><input id="rI" type="date" value="${r.checkIn}"></div>
        <div><label for="rO">Check-out</label><input id="rO" type="date" value="${r.checkOut}"></div>
        <div><label for="rN">Guests</label><select id="rN">${opt(['1', '2', '3', '4', '5'], String(r.guests))}</select></div>
        <div><label for="rSt">Status</label><select id="rSt" ${!isNew && ['checked-in', 'checked-out'].includes(r.status) ? 'disabled' : ''}>${opt(['Pending', 'Confirmed'], STATUS_RES[r.status] || 'Confirmed')}</select></div>
        <div class="full"><label for="rNo">Notes</label><textarea id="rNo" rows="2" placeholder="Arrival time, requests…">${esc(r.notes)}</textarea></div>
        <div class="full"><div class="total"><span class="muted">Estimated total <span class="small">(demo rate)</span></span><b id="rTot"></b></div><p class="err" id="rErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${isNew ? 'Create reservation' : 'Save changes'}</button></div>
      </form>`, b => {
      const tot = () => { const n = nights($('rI').value, $('rO').value); $('rTot').textContent = n ? `${naira(rateOf($('rT').value) * n)} · ${n} night${n > 1 ? 's' : ''}` : '—'; };
      ['rI', 'rO', 'rT'].forEach(id => $(id).addEventListener('input', tot)); tot();
      $('fRes').addEventListener('submit', e => {
        e.preventDefault();
        const g = $('rG').value.trim(), ci = $('rI').value, co = $('rO').value;
        if (!g) return ($('rErr').textContent = 'Please enter the guest name.');
        if (!ci || !co || co <= ci) return ($('rErr').textContent = 'Check-out must be after check-in.');
        const data = { guest: g, phone: $('rP').value.trim(), source: $('rS').value, type: $('rT').value, checkIn: ci, checkOut: co,
          guests: +$('rN').value, notes: $('rNo').value.trim(), amount: rateOf($('rT').value) * nights(ci, co) };
        if (!$('rSt').disabled) data.status = $('rSt').value === 'Pending' ? 'pending' : 'confirmed';
        if (isNew) {
          const nr = { id: 'R-' + S.nextRes++, unit: '', created: TODAY, ...data };
          S.reservations.unshift(nr); toast(`Reservation ${nr.id} created for ${g}`);
        } else { Object.assign(r, data); toast(`Reservation ${r.id} updated`); }
        save(); closeModal(); render();
      });
    });
  }

  function resDetail(id) {
    const r = resById(id); if (!r) return;
    const paid = S.payments.filter(p => p.ref === r.id).reduce((s, p) => s + p.amount, 0);
    const acts = {
      pending: [['confirmed', 'Confirm', 'primary'], ['cancelled', 'Cancel booking', 'danger']],
      confirmed: [['checked-in', 'Check in', 'primary'], ['cancelled', 'Cancel booking', 'danger']],
      'checked-in': [['checked-out', 'Check out', 'primary']],
    }[r.status] || [];
    openModal(`${r.id} · ${r.guest}`, `
      <dl class="dl">
        <dt>Status</dt><dd>${pill(r.status, STATUS_RES)}</dd>
        <dt>Phone</dt><dd>${esc(r.phone) || '—'}</dd>
        <dt>Room</dt><dd>${esc(r.type)}${r.unit ? ` · <b>Room ${r.unit}</b>` : ''}</dd>
        <dt>Stay</dt><dd>${fmtD(r.checkIn)} → ${fmtD(r.checkOut)} · ${nights(r.checkIn, r.checkOut)} nights · ${r.guests} guest${r.guests > 1 ? 's' : ''}</dd>
        <dt>Source</dt><dd>${esc(r.source)}</dd>
        <dt>Total</dt><dd class="num">${naira(r.amount)} <span class="small">· paid ${naira(paid)}</span></dd>
        ${r.notes ? `<dt>Notes</dt><dd>${esc(r.notes)}</dd>` : ''}
      </dl>
      <div class="m-foot">
        ${['pending', 'confirmed'].includes(r.status) ? '<button class="btn ghost left" id="dEdit">Edit</button>' : ''}
        ${r.status !== 'cancelled' && paid < r.amount ? '<button class="btn line" id="dPay">Record payment</button>' : ''}
        ${acts.map(([s, l, c]) => `<button class="btn ${c}" data-st="${s}">${l}</button>`).join('')}
      </div>`, b => {
      $$('[data-st]', b).forEach(x => x.addEventListener('click', () => { closeModal(); setResStatus(r.id, x.dataset.st); }));
      $('dEdit') && $('dEdit').addEventListener('click', () => resForm(r));
      $('dPay') && $('dPay').addEventListener('click', () => payForm({ guest: r.guest, ref: r.id, dept: 'Accommodation', amount: r.amount - paid }));
    });
  }

  function roomDetail(no) {
    const room = roomByNo(no), occ = occupantOf(no);
    openModal(`Room ${room.no}`, `
      <dl class="dl">
        <dt>Type</dt><dd>${esc(room.type)}</dd>
        <dt>Status</dt><dd>${pill(room.status, STATUS_ROOM)}</dd>
        ${occ ? `<dt>Guest</dt><dd>${esc(occ.guest)} · until ${fmtD(occ.checkOut)}</dd>` : ''}
      </dl>
      <p class="small" style="margin:20px 0 10px">Set room status</p>
      <div class="opts">${Object.entries(STATUS_ROOM).filter(([k]) => k !== 'occupied' || occ).map(([k, l]) =>
        `<button data-rs="${k}" ${k === room.status ? 'disabled' : ''}>${l}</button>`).join('')}</div>
      ${occ ? `<div class="m-foot"><button class="btn line" id="rOpen">Open reservation</button><button class="btn primary" id="rOut">Check out guest</button></div>` : ''}`, b => {
      $$('[data-rs]', b).forEach(x => x.addEventListener('click', () => {
        if (occ && x.dataset.rs !== 'occupied') { toast('Check the guest out first'); return; }
        room.status = x.dataset.rs; save(); closeModal(); render(); toast(`Room ${room.no} marked ${STATUS_ROOM[room.status].toLowerCase()}`);
      }));
      $('rOpen') && $('rOpen').addEventListener('click', () => resDetail(occ.id));
      $('rOut') && $('rOut').addEventListener('click', () => { closeModal(); setResStatus(occ.id, 'checked-out'); });
    });
  }

  function orderForm() {
    const qty = {};
    const occupied = S.rooms.filter(r => r.status === 'occupied').map(r => 'Room ' + r.no);
    const where = [...Array.from({ length: 8 }, (_, i) => 'Table ' + (i + 1)), ...occupied];
    openModal('New restaurant order', `
      <form class="form" id="fOrd" novalidate>
        <div class="full"><label for="oW">Table or room</label><select id="oW">${opt(where, 'Table 1')}</select>
          <p class="hint">Room service is available for occupied rooms.</p></div>
        <div class="full"><label>Items <span class="small" style="text-transform:none;letter-spacing:0">(demo menu &amp; prices)</span></label>
          <div class="menu-list">${MENU.map((m, i) => S.off.includes(m.name) ? '' : `<div class="mi"><div>${esc(m.name)}<small>${m.cat} · ${naira(m.price)}</small></div>
            <div class="step"><button type="button" data-d="-1" data-i="${i}" aria-label="Remove one ${esc(m.name)}">−</button><span id="q${i}">0</span><button type="button" data-d="1" data-i="${i}" aria-label="Add one ${esc(m.name)}">+</button></div></div>`).join('')}</div>
          <div class="total"><span class="muted">Order total</span><b id="oTot">₦0</b></div><p class="err" id="oErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Send to kitchen</button></div>
      </form>`, b => {
      const sum = () => $('oTot').textContent = naira(MENU.reduce((s, m, i) => s + (qty[i] || 0) * m.price, 0));
      $$('[data-d]', b).forEach(x => x.addEventListener('click', () => {
        const i = +x.dataset.i; qty[i] = Math.max(0, (qty[i] || 0) + +x.dataset.d); $('q' + i).textContent = qty[i]; sum();
      }));
      $('fOrd').addEventListener('submit', e => {
        e.preventDefault();
        const items = MENU.map((m, i) => ({ name: m.name, qty: qty[i] || 0, price: m.price })).filter(x => x.qty);
        if (!items.length) return ($('oErr').textContent = 'Add at least one item.');
        const o = { id: 'O-' + S.nextOrd++, where: $('oW').value, items, status: 'new', time: timeNow() };
        S.orders.unshift(o); save(); closeModal(); render(); toast(`Order ${o.id} sent to the kitchen`);
      });
    });
  }

  function advanceOrder(id) {
    const o = S.orders.find(x => x.id === id); if (!o) return;
    const next = { new: 'preparing', preparing: 'served', served: 'paid' }[o.status];
    if (next === 'paid') {
      openModal(`Take payment · ${o.id}`, `<p class="muted">${esc(o.where)} · <b class="num">${naira(orderTotal(o))}</b></p>
        <p class="small" style="margin:18px 0 10px">Payment method</p>
        <div class="opts">${['Cash', 'POS', 'Transfer'].map(m => `<button data-m="${m}">${m}</button>`).join('')}</div>`, b => {
        $$('[data-m]', b).forEach(x => x.addEventListener('click', () => {
          o.status = 'paid';
          S.payments.unshift({ id: 'P-' + S.nextPay++, date: TODAY, guest: o.where, ref: o.id, dept: 'Restaurant', method: x.dataset.m, amount: orderTotal(o) });
          save(); closeModal(); render(); toast(`${naira(orderTotal(o))} received by ${x.dataset.m}`);
        }));
      });
      return;
    }
    o.status = next; save(); render(); toast(`${o.id} ${STATUS_ORD[next].toLowerCase()}`);
  }

  function payForm(pre = {}) {
    // only roles that take room payments can link a payment to a reservation
    const linkable = RC().depts.includes('Accommodation');
    const open = linkable ? S.reservations.filter(r => ['confirmed', 'checked-in', 'pending'].includes(r.status)) : [];
    openModal('Record payment', `
      <form class="form" id="fPay" novalidate>
        <div class="full"${linkable ? '' : ' hidden'}><label for="pR">For reservation</label><select id="pR"><option value="">— Not linked —</option>${open.map(r =>
          `<option value="${r.id}"${r.id === pre.ref ? ' selected' : ''}>${r.id} · ${esc(r.guest)}</option>`).join('')}</select></div>
        <div class="full"><label for="pG">Paid by</label><input id="pG" value="${esc(pre.guest || '')}" placeholder="Guest or company name"></div>
        <div><label for="pD">Department</label><select id="pD">${opt(RC().depts, RC().depts.includes(pre.dept) ? pre.dept : RC().depts[0])}</select></div>
        <div><label for="pM">Method</label><select id="pM">${opt(['Transfer', 'POS', 'Cash'], 'Transfer')}</select></div>
        <div class="full"><label for="pA">Amount (₦)</label><input id="pA" type="number" min="1" step="100" value="${pre.amount ? Math.round(pre.amount) : ''}" inputmode="numeric"></div>
        <div class="full"><p class="err" id="pErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save payment</button></div>
      </form>`, () => {
      $('pR').addEventListener('change', () => { const r = resById($('pR').value); if (r) { $('pG').value = r.guest; $('pD').value = 'Accommodation'; } });
      $('fPay').addEventListener('submit', e => {
        e.preventDefault();
        const amt = +$('pA').value, who = $('pG').value.trim();
        if (!who) return ($('pErr').textContent = 'Who is paying?');
        if (!(amt > 0)) return ($('pErr').textContent = 'Enter an amount greater than zero.');
        S.payments.unshift({ id: 'P-' + S.nextPay++, date: TODAY, guest: who, ref: $('pR').value || '—', dept: $('pD').value, method: $('pM').value, amount: amt });
        save(); closeModal(); render(); toast(`${naira(amt)} recorded`);
      });
    });
  }

  /* ---------------- views ---------------- */
  const head = (eb, title, sub, acts = '') => `<div class="vh"><div><div class="eb">${eb}</div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="acts">${acts}</div></div>`;
  const resRow = r => `<tr data-open="${r.id}" style="cursor:pointer">
      <td><div class="guest"><span class="ini">${initials(r.guest)}</span><div><b>${esc(r.guest)}</b><small>${r.id} · ${esc(r.source)}</small></div></div></td>
      <td>${esc(r.type.replace(' Room', ''))}${r.unit ? `<div class="small">Room ${r.unit}</div>` : ''}</td>
      <td class="num">${fmtD(r.checkIn)} → ${fmtD(r.checkOut)}<div class="small">${nights(r.checkIn, r.checkOut)} nights · ${r.guests} guest${r.guests > 1 ? 's' : ''}</div></td>
      <td class="num">${naira(r.amount)}</td>
      <td>${pill(r.status, STATUS_RES)}</td>
      <td><div class="row-acts">${{
        pending: `<button class="btn line sm" data-act="confirmed" data-id="${r.id}">Confirm</button>`,
        confirmed: r.checkIn <= TODAY ? `<button class="btn primary sm" data-act="checked-in" data-id="${r.id}">Check in</button>` : '',
        'checked-in': r.checkOut <= TODAY ? `<button class="btn primary sm" data-act="checked-out" data-id="${r.id}">Check out</button>` : `<button class="btn line sm" data-act="checked-out" data-id="${r.id}">Check out</button>`,
      }[r.status] || ''}</div></td></tr>`;
  const resTable = list => list.length ? `<div class="tbl-wrap"><table>
      <thead><tr><th>Guest</th><th>Room</th><th>Stay</th><th>Total</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map(resRow).join('')}</tbody></table></div>` : '<p class="empty">No reservations match.</p>';
  const roomStack = () => {
    const c = k => S.rooms.filter(r => r.status === k).length, n = S.rooms.length;
    return `<div class="stack">${['occupied', 'available', 'cleaning', 'maintenance'].map(k => `<i class="c-${k}" style="width:${c(k) / n * 100}%"></i>`).join('')}</div>
      <div class="legend">${['occupied', 'available', 'cleaning', 'maintenance'].map(k => `<span><i class="c-${k}"></i>${STATUS_ROOM[k]} <b class="num">${c(k)}</b></span>`).join('')}</div>`;
  };

  const V = {};
  let role = sessionStorage.getItem('nafclub-portal-role') || 'Front desk';

  /* ---------- shared bits for the dashboards ---------- */
  const sumPay = list => list.reduce((s, p) => s + p.amount, 0);
  const greetHead = (sub, acts = '') => {
    const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    return head(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      `${greet}.`, `Signed in as <b>${esc(role)}</b> (demo). ${sub}`, acts);
  };
  const kpi = (label, icon, v, s, small) => `<div class="card kpi"><div class="top-row">${label}<svg class="i"><use href="#${icon}"/></svg></div>
    <div class="v"${small ? ' style="font-size:28px"' : ''}>${v}</div><div class="s">${s}</div></div>`;
  const hbars = (rows, fmt = v => v) => {
    const m = Math.max(...rows.map(r => r[1]), 1);
    return `<div class="hbars">${rows.map(([l, v]) => `<div class="hbar"><div class="l"><span>${l}</span><b>${fmt(v)}</b></div><div class="t"><i style="width:${v / m * 100}%"></i></div></div>`).join('')}</div>`;
  };
  const last7 = () => Array.from({ length: 7 }, (_, i) => addDays(TODAY, i - 6));
  const revBars = (days, rev) => {
    const max = Math.max(...rev, 1);
    return `<div class="bars">${days.map((d, i) => `<div class="b${d === TODAY ? ' today' : ''}"><em>${rev[i] ? '₦' + Math.round(rev[i] / 1000) + 'k' : ''}</em><i style="height:${rev[i] / max * 100}%"></i><span>${d === TODAY ? 'Today' : new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span></div>`).join('')}</div>`;
  };

  V.overview = () => role === 'Manager' ? managerOverview() : frontOverview();

  /* ---------- FRONT DESK: arrivals, departures, room readiness ---------- */
  function frontOverview() {
    const n = S.rooms.length, occ = S.rooms.filter(r => r.status === 'occupied').length, ready = S.rooms.filter(r => r.status === 'available').length;
    const arrivals = S.reservations.filter(r => r.checkIn === TODAY && ['confirmed', 'pending'].includes(r.status));
    const departures = S.reservations.filter(r => r.checkOut <= TODAY && r.status === 'checked-in');
    const pending = S.reservations.filter(r => r.status === 'pending');
    // what the desk needs first: today's arrivals, then requests to confirm, then departures due, then the rest
    const rank = r => r.checkIn === TODAY && r.status !== 'checked-in' ? 0 : r.status === 'pending' ? 1
      : r.status === 'checked-in' && r.checkOut <= TODAY ? 2 : r.status === 'confirmed' ? 3 : 4;
    const next = S.reservations.filter(r => !['cancelled', 'checked-out'].includes(r.status))
      .sort((a, b) => rank(a) - rank(b) || a.checkIn.localeCompare(b.checkIn)).slice(0, 6);
    const fo = S.payments.filter(p => p.date === TODAY && RC().depts.includes(p.dept));
    return greetHead("Here's the front office today.",
      `<button class="btn primary" data-do="newRes"><svg class="i"><use href="#i-plus"/></svg>New reservation</button>`) + `
    <div class="grid g4">
      ${kpi('Rooms occupied', 'i-bed', `${occ}<span class="small"> / ${n}</span>`, `<b>${Math.round(occ / n * 100)}%</b> occupancy · ${ready} ready`)}
      ${kpi('Arrivals today', 'i-in', arrivals.length, arrivals.length ? `${arrivals.filter(a => a.status === 'pending').length} still unconfirmed` : 'All arrivals handled')}
      ${kpi('Departures due', 'i-out', departures.length, departures.length ? 'Guests to check out' : 'No check-outs left')}
      ${kpi('Pending requests', 'i-cal', pending.length, 'Awaiting confirmation')}
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Arrivals, requests &amp; departures</h3><p>What the desk needs to handle next</p></div><a class="btn ghost sm" href="#reservations">View all →</a></div>${resTable(next)}</div>
      <div class="grid" style="align-content:start">
        <div class="card"><div class="ch"><div><h3>Room status</h3><p>${ready} room${ready === 1 ? '' : 's'} ready to let</p></div><a class="btn ghost sm" href="#rooms">Room board</a></div>${roomStack()}</div>
        <div class="card"><div class="ch"><div><h3>Front office takings</h3><p>Rooms &amp; conference · today · sample figures</p></div><a class="btn ghost sm" href="#payments">Payments</a></div>
          <div class="kpi"><div class="v" style="font-size:28px">${naira(sumPay(fo))}</div><div class="s">${fo.length} payment${fo.length === 1 ? '' : 's'} recorded today</div></div></div>
        <div class="card"><div class="ch"><div><h3>Quick actions</h3></div></div>
          <div class="qa">
            <button data-do="newRes"><svg class="i"><use href="#i-plus"/></svg>New reservation</button>
            <button data-do="nextArrival" ${arrivals.length ? '' : 'disabled'}><svg class="i"><use href="#i-in"/></svg>Next arrival</button>
            <button data-do="newPay"><svg class="i"><use href="#i-naira"/></svg>Record payment</button>
            <button data-go="rooms"><svg class="i"><use href="#i-bed"/></svg>Room board</button>
          </div></div>
      </div>
    </div>`;
  }

  /* ---------- MANAGER: performance and anything that needs a decision ---------- */
  function managerOverview() {
    const n = S.rooms.length, occRooms = S.rooms.filter(r => r.status === 'occupied').length, occ = occRooms / n;
    const inHouse = S.reservations.filter(r => r.status === 'checked-in');
    const adr = inHouse.length ? inHouse.reduce((s, r) => s + r.amount / Math.max(1, nights(r.checkIn, r.checkOut)), 0) / inHouse.length : 0;
    const days = last7(), rev = days.map(d => sumPay(S.payments.filter(p => p.date === d)));
    const today = rev[6], yday = rev[5], week = rev.reduce((a, b) => a + b, 0);
    const change = yday ? Math.round((today - yday) / yday * 100) : 0;
    const depts = ['Accommodation', 'Restaurant', 'Conference', 'Other'].map(d => [d, sumPay(S.payments.filter(p => days.includes(p.date) && p.dept === d))]).filter(x => x[1]);
    const paidFor = id => sumPay(S.payments.filter(p => p.ref === id));
    const owing = inHouse.map(r => [r, r.amount - paidFor(r.id)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const pending = S.reservations.filter(r => r.status === 'pending');
    const maint = S.rooms.filter(r => r.status === 'maintenance');
    const waiting = S.orders.filter(o => o.status === 'new');
    const pl = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
    const items = [];
    if (pending.length) items.push(['i-cal', `${pl(pending.length, 'booking request')} awaiting confirmation`, 'Reservations', '#reservations']);
    if (owing.length) items.push(['i-naira', `${naira(owing.reduce((s, x) => s + x[1], 0))} unpaid by ${pl(owing.length, 'in-house guest')}`, `Largest balance: ${esc(owing[0][0].guest)}`, '#reservations']);
    if (maint.length) items.push(['i-alert', `${maint.map(r => 'Room ' + r.no).join(', ')} out of service`, 'Maintenance', '#rooms']);
    if (waiting.length) items.push(['i-dish', `${pl(waiting.length, 'restaurant order')} not started`, 'Kitchen', '#restaurant']);
    return greetHead("Here's how the club is performing.", `<a class="btn line" href="#reports"><svg class="i"><use href="#i-chart"/></svg>Full reports</a>`) + `
    <div class="grid g4">
      ${kpi('Revenue today', 'i-naira', naira(today), yday ? `<b${change < 0 ? ' style="color:var(--bad)"' : ''}>${change < 0 ? '▼' : '▲'} ${Math.abs(change)}%</b> vs yesterday` : 'Sample figures', true)}
      ${kpi('Last 7 days', 'i-chart', naira(week), `Average ${naira(week / 7)} a day`, true)}
      ${kpi('Occupancy', 'i-bed', Math.round(occ * 100) + '%', `${occRooms} of ${n} rooms · ${inHouse.length} in-house`)}
      ${kpi('Average room rate', 'i-cal', naira(adr), `Revenue per available room ${naira(adr * occ)}`, true)}
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Revenue, last 7 days</h3><p>All departments · sample figures</p></div><a class="btn ghost sm" href="#reports">Reports →</a></div>${revBars(days, rev)}</div>
      <div class="card att"><div class="ch"><div><h3>Needs attention</h3><p>${items.length ? pl(items.length, 'item') : 'Nothing waiting on you'}</p></div></div>
        <div class="rowlist">${items.map(([ic, t, s, href]) => `<a class="ri" href="${href}"><svg class="i"><use href="#${ic}"/></svg><div class="grow"><b>${t}</b><small>${s}</small></div><svg class="i" style="color:var(--ink-3)"><use href="#i-arrow"/></svg></a>`).join('')
          || '<div class="ri ok"><svg class="i"><use href="#i-check"/></svg><div class="grow"><b>All clear</b><small>No pending requests, balances or faults</small></div></div>'}</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Revenue by department</h3><p>Last 7 days</p></div></div>${hbars(depts, naira)}</div>
      <div class="card"><div class="ch"><div><h3>Occupancy by room type</h3><p>${occRooms} occupied · ${S.rooms.filter(r => r.status === 'available').length} available</p></div><a class="btn ghost sm" href="#rooms">Room board</a></div>
        ${hbars(TYPES.map(t => { const all = S.rooms.filter(r => r.type === t.name); return [t.name, Math.round(all.filter(r => r.status === 'occupied').length / all.length * 100)]; }), v => v + '%')}</div>
    </div>`;
  }

  /* ---------- RESTAURANT: kitchen queue, dining room, sales ---------- */
  V.kitchen = () => {
    const open = S.orders.filter(o => ['new', 'preparing'].includes(o.status)).sort((a, b) => a.time.localeCompare(b.time));
    const awaiting = S.orders.filter(o => o.status === 'served');
    const rp = S.payments.filter(p => p.date === TODAY && p.dept === 'Restaurant');
    const paid = S.orders.filter(o => o.status === 'paid');
    const avg = paid.length ? paid.reduce((s, o) => s + orderTotal(o), 0) / paid.length : 0;
    const counts = {}; S.orders.forEach(o => o.items.forEach(x => counts[x.name] = (counts[x.name] || 0) + x.qty));
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const tables = Array.from({ length: 8 }, (_, i) => 'Table ' + (i + 1));
    const atTable = t => S.orders.find(o => o.where === t && o.status !== 'paid');
    const busy = tables.filter(atTable).length;
    const roomSvc = S.orders.filter(o => o.where.startsWith('Room') && o.status !== 'paid');
    return greetHead("Here's the kitchen and dining room right now.",
      `<button class="btn primary" data-do="newOrd"><svg class="i"><use href="#i-plus"/></svg>New order</button>`) + `
    <div class="grid g4">
      ${kpi('In the kitchen', 'i-dish', open.length, `${open.filter(o => o.status === 'new').length} not started`)}
      ${kpi('Awaiting payment', 'i-naira', awaiting.length, 'Served, bill not settled')}
      ${kpi('Sales today', 'i-chart', naira(sumPay(rp)), `${rp.length} payment${rp.length === 1 ? '' : 's'} · sample figures`, true)}
      ${kpi('Average order', 'i-list', naira(avg), 'Across paid orders', true)}
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Kitchen queue</h3><p>Oldest order first</p></div><a class="btn ghost sm" href="#restaurant">Order board →</a></div>
        <div class="rowlist">${open.map(o => `<div class="ri">${pill(o.status, STATUS_ORD)}<div class="grow"><b>${esc(o.where)} · ${o.items.map(x => x.qty + '× ' + esc(x.name)).join(', ')}</b><small>${o.id} · ordered ${o.time}</small></div>
          <button class="btn ${o.status === 'new' ? 'line' : 'primary'} sm" data-ord="${o.id}">${o.status === 'new' ? 'Start' : 'Served'}</button></div>`).join('') || '<p class="empty">The kitchen is clear.</p>'}</div>
        ${awaiting.length ? `<div class="ch" style="margin:22px 0 12px"><div><h3>Ready for the bill</h3></div></div><div class="rowlist">${awaiting.map(o => `<div class="ri"><div class="grow"><b>${esc(o.where)}</b><small>${o.id} · ${o.items.length} item${o.items.length > 1 ? 's' : ''}</small></div><span class="amt">${naira(orderTotal(o))}</span><button class="btn primary sm" data-ord="${o.id}">Take payment</button></div>`).join('')}</div>` : ''}</div>
      <div class="grid" style="align-content:start">
        <div class="card"><div class="ch"><div><h3>Dining room</h3><p>${busy} of ${tables.length} tables in use</p></div></div>
          <div class="tiles" style="grid-template-columns:repeat(4,1fr)">${tables.map(t => { const o = atTable(t);
            return `<div class="tile ${o ? 't-occupied' : 't-available'}" style="padding:10px;cursor:default;transform:none"><b style="font-size:16px">${t.replace('Table ', 'T')}</b><small style="margin:0">${o ? STATUS_ORD[o.status] : 'Free'}</small></div>`; }).join('')}</div></div>
        <div class="card"><div class="ch"><div><h3>Most ordered</h3><p>Today</p></div><a class="btn ghost sm" href="#menu">Menu</a></div>
          <div class="rowlist">${top.map(([nm, q], i) => `<div class="ri"><span class="rank">${i + 1}</span><div class="grow"><b>${esc(nm)}</b></div><span class="amt">${q}</span></div>`).join('')}</div></div>
        ${roomSvc.length ? `<div class="card"><div class="ch"><div><h3>Room service</h3><p>${roomSvc.length} open</p></div></div><div class="rowlist">${roomSvc.map(o => `<div class="ri"><div class="grow"><b>${esc(o.where)}</b><small>${o.items.length} item${o.items.length > 1 ? 's' : ''} · ${STATUS_ORD[o.status]}</small></div><span class="amt">${naira(orderTotal(o))}</span></div>`).join('')}</div></div>` : ''}
      </div>
    </div>`;
  };

  /* ---------- MENU: mark dishes sold out ---------- */
  V.menu = () => {
    const cats = [...new Set(MENU.map(m => m.cat))], off = S.off.length;
    return head('Restaurant', 'Menu', `Switch a dish off when it runs out and it disappears from new orders. ${off ? `${off} item${off > 1 ? 's' : ''} sold out.` : 'Everything is available.'} Prices are demo figures.`) + `
    <div class="split2">${cats.map(c => `<div class="card"><div class="ch"><div><h3>${c}</h3></div></div><div class="rowlist">${MENU.filter(m => m.cat === c).map(m => {
      const on = !S.off.includes(m.name);
      return `<div class="ri${on ? '' : ' sold'}"><div class="grow"><b>${esc(m.name)}</b><small>${naira(m.price)}${on ? '' : ' · sold out'}</small></div>
        <button class="sw" role="switch" aria-checked="${on}" aria-label="${esc(m.name)} available" data-menu="${esc(m.name)}"></button></div>`;
    }).join('')}</div></div>`).join('')}</div>`;
  };

  let resFilter = 'all', resQuery = '';
  V.reservations = () => {
    const count = k => S.reservations.filter(r => k === 'all' || r.status === k).length;
    const list = S.reservations
      .filter(r => resFilter === 'all' || r.status === resFilter)
      .filter(r => !resQuery || (r.guest + r.id + r.phone + r.type + r.unit).toLowerCase().includes(resQuery.toLowerCase()))
      .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
    return head('Front desk', 'Reservations', 'Create bookings, confirm requests and check guests in and out.',
      `<button class="btn primary" data-do="newRes"><svg class="i"><use href="#i-plus"/></svg>New reservation</button>`) + `
    <div class="toolbar">
      <label class="search"><svg class="i"><use href="#i-search"/></svg><input id="resQ" type="search" placeholder="Search guest, phone, room or ID" value="${esc(resQuery)}" aria-label="Search reservations"></label>
      <div class="chips">${['all', 'pending', 'confirmed', 'checked-in', 'checked-out', 'cancelled'].map(k =>
        `<button class="chip${resFilter === k ? ' on' : ''}" data-rf="${k}">${k === 'all' ? 'All' : STATUS_RES[k]}<span>${count(k)}</span></button>`).join('')}</div>
    </div>
    <div class="card">${resTable(list)}</div>`;
  };

  let roomFilter = 'all';
  V.rooms = () => {
    const c = k => S.rooms.filter(r => k === 'all' || r.status === k).length;
    return head('Housekeeping', 'Rooms', 'Live room board. Tap a room to change its status.') + `
    <div class="card"><div class="ch"><div><h3>${c('occupied')} of ${S.rooms.length} rooms occupied</h3><p>Sample inventory for the demo</p></div></div>${roomStack()}</div>
    <div class="toolbar" style="margin-top:20px"><div class="chips">${['all', 'available', 'occupied', 'cleaning', 'maintenance'].map(k =>
      `<button class="chip${roomFilter === k ? ' on' : ''}" data-rmf="${k}">${k === 'all' ? 'All rooms' : STATUS_ROOM[k]}<span>${c(k)}</span></button>`).join('')}</div></div>
    ${TYPES.map(t => {
      const rs = S.rooms.filter(r => r.type === t.name && (roomFilter === 'all' || r.status === roomFilter));
      if (!rs.length) return '';
      return `<div class="floor"><h4>Floor ${t.floor} · ${t.name}</h4><div class="tiles">${rs.map(r => {
        const o = occupantOf(r.no);
        return `<button class="tile t-${r.status}" data-room="${r.no}"><b>${r.no}</b><small>${STATUS_ROOM[r.status]}</small><div class="g">${o ? esc(o.guest) : '&nbsp;'}</div></button>`;
      }).join('')}</div></div>`;
    }).join('')}`;
  };

  V.restaurant = () => {
    const cols = ['new', 'preparing', 'served', 'paid'];
    const next = { new: 'Start preparing', preparing: 'Mark served', served: 'Take payment' };
    const todays = S.orders.filter(o => o.status === 'paid').reduce((s, o) => s + orderTotal(o), 0);
    return head('Restaurant', 'Orders', `Table and room-service orders, from kitchen to payment. Paid today: <b class="num">${naira(todays)}</b>.`,
      `<button class="btn primary" data-do="newOrd"><svg class="i"><use href="#i-plus"/></svg>New order</button>`) + `
    <div class="kanban">${cols.map(c => {
      const list = S.orders.filter(o => o.status === c);
      return `<section class="col"><header><b>${STATUS_ORD[c]}</b><span>${list.length}</span></header>${list.map(o => `
        <article class="order"><div class="oh"><b>${esc(o.where)}</b><span class="small">${o.id} · ${o.time}</span></div>
          <ul>${o.items.map(x => `<li>${x.qty} × ${esc(x.name)}</li>`).join('')}</ul>
          <div class="of"><b>${naira(orderTotal(o))}</b>${next[c] ? `<button class="btn ${c === 'served' ? 'primary' : 'line'} sm" data-ord="${o.id}">${next[c]}</button>` : pill('paid', STATUS_ORD)}</div>
        </article>`).join('') || '<p class="small" style="padding:6px 4px 4px">Nothing here</p>'}</section>`;
    }).join('')}</div>`;
  };

  V.payments = () => {
    const mine = S.payments.filter(p => RC().depts.includes(p.dept));
    const today = mine.filter(p => p.date === TODAY), sum = l => l.reduce((s, p) => s + p.amount, 0);
    const m = k => sum(today.filter(p => p.method === k));
    const scope = { 'Front desk': 'Room, conference and other front-office payments.', Restaurant: 'Restaurant and room-service payments.', Manager: 'Every payment recorded across the club.' }[role];
    return head('Accounts', 'Payments', scope,
      `<button class="btn primary" data-do="newPay"><svg class="i"><use href="#i-plus"/></svg>Record payment</button>`) + `
    <div class="grid g4">
      <div class="card kpi"><div class="top-row">Today<svg class="i"><use href="#i-naira"/></svg></div><div class="v" style="font-size:28px">${naira(sum(today))}</div><div class="s">${today.length} payments</div></div>
      ${['Transfer', 'POS', 'Cash'].map(k => `<div class="card kpi"><div class="top-row">${k}</div><div class="v" style="font-size:28px">${naira(m(k))}</div><div class="s">Today</div></div>`).join('')}
    </div>
    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Payment log</h3><p>Most recent first · sample data</p></div></div>
      <div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Paid by</th><th>Reference</th><th>Department</th><th>Method</th><th style="text-align:right">Amount</th></tr></thead>
      <tbody>${[...mine].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(p => `<tr>
        <td class="num">${p.date === TODAY ? 'Today' : fmtD(p.date)}</td><td>${esc(p.guest)}</td><td class="small">${esc(p.ref)}</td>
        <td>${esc(p.dept)}</td><td>${esc(p.method)}</td><td class="num" style="text-align:right">${naira(p.amount)}</td></tr>`).join('')}</tbody></table></div></div>`;
  };

  V.reports = () => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(TODAY, i - 6));
    const rev = days.map(d => S.payments.filter(p => p.date === d).reduce((s, p) => s + p.amount, 0));
    const max = Math.max(...rev, 1), week = rev.reduce((a, b) => a + b, 0);
    const depts = ['Accommodation', 'Restaurant', 'Conference', 'Other'].map(d => [d, S.payments.filter(p => days.includes(p.date) && p.dept === d).reduce((s, p) => s + p.amount, 0)]).filter(x => x[1]);
    const live = S.reservations.filter(r => r.status !== 'cancelled');
    const byType = TYPES.map(t => [t.name, live.filter(r => r.type === t.name).length]);
    const bySrc = ['WhatsApp', 'Phone', 'Website', 'Walk-in'].map(s => [s, live.filter(r => r.source === s).length]);
    const hb = (rows, fmt = v => v) => { const m = Math.max(...rows.map(r => r[1]), 1); return `<div class="hbars">${rows.map(([l, v]) => `<div class="hbar"><div class="l"><span>${l}</span><b>${fmt(v)}</b></div><div class="t"><i style="width:${v / m * 100}%"></i></div></div>`).join('')}</div>`; };
    return head('Management', 'Reports', 'A seven-day view built from the demo data.') + `
    <div class="grid g-main">
      <div class="card"><div class="ch"><div><h3>Revenue, last 7 days</h3><p>Total <b class="num" style="color:var(--ink)">${naira(week)}</b> · sample figures</p></div></div>
        <div class="bars">${days.map((d, i) => `<div class="b${d === TODAY ? ' today' : ''}"><em>${rev[i] ? '₦' + Math.round(rev[i] / 1000) + 'k' : ''}</em><i style="height:${rev[i] / max * 100}%"></i><span>${d === TODAY ? 'Today' : new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span></div>`).join('')}</div></div>
      <div class="card"><div class="ch"><div><h3>Revenue by department</h3><p>Last 7 days</p></div></div>${hb(depts, naira)}</div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Bookings by room type</h3><p>Excluding cancellations</p></div></div>${hb(byType)}</div>
      <div class="card"><div class="ch"><div><h3>Where bookings come from</h3><p>Booking source</p></div></div>${hb(bySrc)}</div>
    </div>`;
  };

  /* ---------------- router & events ---------------- */
  const TITLES = Object.fromEntries(Object.entries(NAV).map(([k, v]) => [k, v[0]]));
  // a role only reaches its own sections; anything else falls back to that role's dashboard
  const current = () => { const h = location.hash.slice(1), allowed = RC().views; return allowed.includes(h) ? h : allowed[0]; };
  const buildNav = () => {
    $('sNav').innerHTML = RC().views.map(v => `<a href="#${v}" data-v="${v}"><svg class="i"><use href="#${NAV[v][1]}"/></svg>${NAV[v][0]}<em data-badge="${v}"></em></a>`).join('');
    $('sRole').innerHTML = `<i></i><span><b>${esc(role)}</b>${RC().blurb} · demo</span>`;
    document.body.dataset.role = role;
  };
  function render() {
    const v = current(), main = $('view');
    main.innerHTML = V[v]();
    main.style.animation = 'none'; void main.offsetWidth; main.style.animation = '';
    $('crumb').textContent = TITLES[v]; document.title = `${TITLES[v]} · Staff Portal (Demo) — NAF Club Kaduna`;
    $$('.s-nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
    if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
    const badge = { reservations: S.reservations.filter(r => r.status === 'pending').length,
      restaurant: S.orders.filter(x => ['new', 'preparing'].includes(x.status)).length };
    $$('[data-badge]').forEach(e => e.textContent = badge[e.dataset.badge] || '');
    const q = $('resQ');
    if (q) q.addEventListener('input', () => { resQuery = q.value; const pos = q.selectionStart; render(); const n = $('resQ'); n.focus(); n.setSelectionRange(pos, pos); });
  }
  addEventListener('hashchange', () => { document.body.classList.remove('nav-open'); render(); $('view').focus({ preventScroll: true }); scrollTo(0, 0); });

  $('view').addEventListener('click', e => {
    const t = e.target.closest('button, [data-open]'); if (!t) return;
    if (t.dataset.act) { e.stopPropagation(); return setResStatus(t.dataset.id, t.dataset.act); }
    if (t.dataset.do === 'newRes') return resForm();
    if (t.dataset.do === 'newOrd') return orderForm();
    if (t.dataset.do === 'newPay') return payForm();
    if (t.dataset.go) return (location.hash = t.dataset.go);
    if (t.dataset.do === 'nextArrival') {
      const a = S.reservations.filter(r => r.checkIn === TODAY && ['confirmed', 'pending'].includes(r.status))[0];
      return a && resDetail(a.id);
    }
    if (t.dataset.menu) {
      const nm = t.dataset.menu, i = S.off.indexOf(nm);
      if (i >= 0) S.off.splice(i, 1); else S.off.push(nm);
      save(); render(); return toast(`${nm} ${i >= 0 ? 'back on the menu' : 'marked sold out'}`);
    }
    if (t.dataset.rf) { resFilter = t.dataset.rf; return render(); }
    if (t.dataset.rmf) { roomFilter = t.dataset.rmf; return render(); }
    if (t.dataset.room) return roomDetail(t.dataset.room);
    if (t.dataset.ord) return advanceOrder(t.dataset.ord);
    if (t.dataset.open) return resDetail(t.dataset.open);
  });

  $('resetDemo').addEventListener('click', () => {
    openModal('Reset demo data?', `<p class="muted">This puts all reservations, rooms, orders and payments back to the original sample data.</p>
      <div class="m-foot"><button class="btn ghost" data-close>Keep my changes</button><button class="btn primary" id="doReset">Reset</button></div>`, () => {
      $('doReset').addEventListener('click', () => { S = seed(); save(); resFilter = 'all'; resQuery = ''; roomFilter = 'all'; closeModal(); render(); toast('Demo data reset'); });
    });
  });
  $('burger').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));

  /* ---------------- demo entry ---------------- */
  const applyRole = () => { $('roleName').textContent = role; $('av').textContent = role[0]; buildNav(); };
  const enter = () => { $('gate').hidden = true; $('app').hidden = false; applyRole(); render(); };
  $('enter').addEventListener('click', () => {
    role = (document.querySelector('input[name=role]:checked') || {}).value || 'Front desk';
    sessionStorage.setItem('nafclub-portal-role', role); sessionStorage.setItem('nafclub-portal-in', '1');
    history.replaceState(null, '', '#' + RC().views[0]);
    enter();
  });
  $('who').addEventListener('click', () => { sessionStorage.removeItem('nafclub-portal-in'); $('app').hidden = true; $('gate').hidden = false; });
  if (sessionStorage.getItem('nafclub-portal-in')) enter();
})();
