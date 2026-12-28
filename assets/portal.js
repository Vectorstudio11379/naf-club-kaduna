/* NAF Club Kaduna — staff portal.
   All reads/writes go through window.NafData (assets/data.js):
     demo mode : sample data in this browser (no Supabase keys in config.js)
     live mode : Supabase, with staff sign-in and role-based access rules */
(() => {
  'use strict';
  const DB = window.NafData, H = DB.helpers, LIVE = DB.mode === 'live';
  const $ = id => document.getElementById(id);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- dates & money ---------------- */
  const { iso, addDays, nights } = H;
  let TODAY = H.TODAY();
  const fmtD = s => new Date(s + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const fmtLong = s => new Date(s + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const naira = n => '₦' + Math.round(n).toLocaleString('en-NG');
  const timeNow = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const sum = (list, f = x => x.amount) => list.reduce((s, x) => s + f(x), 0);

  /* ---------------- labels ---------------- */
  const STATUS_RES = { pending: 'Pending', confirmed: 'Confirmed', 'checked-in': 'Checked in', 'checked-out': 'Checked out', cancelled: 'Cancelled', expired: 'Expired' };
  const STATUS_ROOM = { available: 'Available', occupied: 'Occupied', dirty: 'Dirty', cleaning: 'Cleaning', inspection: 'Inspection', maintenance: 'Maintenance' };
  const ROOM_KEYS = Object.keys(STATUS_ROOM);
  const STATUS_ORD = { new: 'New', preparing: 'Preparing', served: 'Served', charged: 'On guest bill', paid: 'Paid', void: 'Voided' };
  const CATS = ['Regular', 'Military', 'Paramilitary', 'NGO'];
  const METHODS = ['Transfer', 'POS', 'Cash'];
  const HOTEL_DEPTS = ['Accommodation', 'Conference', 'Other'];
  const pill = (st, map) => `<span class="pill st-${st}">${map[st] || st}</span>`;
  const initials = n => n.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  const rc = r => 'R-' + r.id, oc = o => 'O-' + o.id;

  /* ---------------- roles ---------------- */
  const EXT = window.NafExt || null;   // assets/portal-hms.js: corporate, groups, finance, requisitions, stock, approvals
  const NAV = {
    overview: ['Overview', 'i-grid'], kitchen: ['Dashboard', 'i-grid'], reservations: ['Reservations', 'i-cal'], rooms: ['Rooms', 'i-bed'],
    restaurant: ['Orders', 'i-dish'], menu: ['Menu', 'i-list'], prices: ['Prices', 'i-tag'], payments: ['Payments', 'i-naira'],
    reports: ['Reports', 'i-chart'], staff: ['Staff & settings', 'i-user'], customers: ['Customers', 'i-users'], conference: ['Halls', 'i-hall'],
    ...(EXT ? EXT.nav : {}),
  };
  const NAV_GROUPS = [
    ['Front office', ['overview', 'kitchen', 'approvals', 'reservations', 'groups', 'rooms', 'conference', 'customers', 'corporate']],
    ['Food, drink & laundry', ['restaurant', 'menu']],
    ['Store', ['requisitions', 'stock']],
    ['Money', ['payments', 'finance', 'shift', 'reports']],
    ['Admin', ['staff', 'prices', 'audit']],
  ];
  const ALL_DEPTS = ['Accommodation', 'Restaurant', 'Bar', 'Laundry', 'Conference', 'Other'];
  const ROLES = {
    'Front desk': { views: ['overview', 'reservations', 'groups', 'rooms', 'conference', 'customers', 'corporate', 'restaurant', 'payments', 'shift'], depts: ['Accommodation', 'Conference', 'Other'], blurb: 'Front office' },
    'Restaurant': { views: ['kitchen', 'restaurant', 'menu', 'requisitions', 'stock', 'payments', 'shift'], depts: ['Restaurant'], blurb: 'Restaurant & kitchen' },
    'Bar': { views: ['restaurant', 'menu', 'payments', 'requisitions', 'stock', 'shift'], depts: ['Bar'], blurb: 'Bar & nightclub' },
    'Housekeeping': { views: ['rooms', 'restaurant', 'menu', 'payments', 'shift'], depts: ['Laundry'], blurb: 'Housekeeping & laundry' },
    'Supply officer': { views: ['requisitions', 'stock'], depts: [], blurb: 'Purchasing & store' },
    'Accounts': { views: ['finance', 'payments', 'corporate', 'requisitions', 'reports', 'shift'], depts: ALL_DEPTS, blurb: 'Accounts & cashier' },
    'Manager': { views: ['overview', 'approvals', 'reservations', 'groups', 'rooms', 'conference', 'customers', 'corporate', 'restaurant', 'finance', 'requisitions', 'stock', 'prices', 'payments', 'reports', 'staff', 'audit'], depts: ALL_DEPTS, blurb: 'Full access' },
  };
  let role = 'Front desk', me = null, S = null;
  // demo mode has no server, so the screens that need one are hidden there
  const RC = () => { const c = ROLES[role] || ROLES['Front desk'], ext = EXT ? Object.keys(EXT.nav) : [];
    return { ...c, views: c.views.filter(v => (DB.customers || !['customers', 'conference'].includes(v)) && (DB.call || !ext.includes(v)) && (V[v] || !ext.includes(v))) }; };
  const POL = () => (S && S.policy) || { discounts: { Military: 25, Paramilitary: 15, NGO: 10 }, roomServicePct: 10, deadlineHour: 18, checkoutBalance: 'manager', banquetDeposit: 50 };

  /* ---------------- lookups ---------------- */
  const typeById = id => S.types.find(t => t.id === id);
  const typeByName = n => S.types.find(t => t.name === n);
  const rateOf = name => (typeByName(name) || {}).rate || 0;
  const resById = id => S.reservations.find(r => r.id === +id);
  const roomByNo = no => S.rooms.find(r => r.no === no);
  const occupantOf = no => S.reservations.find(r => r.unit === no && r.status === 'checked-in');
  const itemsTotal = o => o.items.reduce((s, x) => s + x.qty * x.price, 0);
  const orderTotal = o => o.total != null ? o.total : itemsTotal(o);   // includes the room-service charge
  const balance = r => Math.max(0, (r.amount || 0) - (r.paid || 0) - (r.writtenOff || 0));   // room charges still to pay
  const who = id => (id && S && S.people && S.people[id]) || '';           // staff name for a "done by" id
  const when = dt => { if (!dt) return ''; const d = new Date(dt.replace(' ', 'T')); return `${fmtD(iso(d))} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; };
  const named = r => { r.type = (typeById(r.typeId) || {}).name || r.type || ''; return r; };

  /* ---------------- ui helpers ---------------- */
  let toastT;
  const toast = (msg, bad) => {
    const t = $('toast'); t.classList.toggle('bad', !!bad);
    t.innerHTML = `<svg class="i"><use href="#${bad ? 'i-alert' : 'i-check'}"/></svg>${esc(msg)}`;
    t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), bad ? 5000 : 2800);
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
  const friendly = e => /row-level security|permission|violates/i.test(e.message || '') ? "You don't have permission to do that." : (e.message || 'Something went wrong');

  /* run a save; on failure show why and reload the real data so the screen never lies */
  async function act(fn, okMsg) {
    document.body.classList.add('busy');
    try { await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg() : okMsg); }
    catch (e) { toast(friendly(e), true); try { S = await DB.load(); } catch (_) {} }
    finally { document.body.classList.remove('busy'); render(); }
  }

  /* ---------------- actions: reservations & rooms ---------------- */
  async function setResStatus(id, status) {
    const r = resById(id); if (!r) return;
    const next = { ...r, status }; let msg;
    delete next.payment;
    if (status === 'checked-in') {
      let room = r.unit && roomByNo(r.unit);
      if (!room || room.status !== 'available' || room.typeId !== r.typeId) room = S.rooms.find(x => x.typeId === r.typeId && x.status === 'available');
      if (!room) return toast(`No ${r.type} is ready. Housekeeping must make one available first`, true);
      next.unit = room.no; msg = `${r.guest} checked in to room ${room.no}`;
    } else if (status === 'checked-out') msg = `${r.guest} checked out. Room ${r.unit} sent to housekeeping`;
    else msg = `Reservation ${rc(r)} ${STATUS_RES[status].toLowerCase()}`;
    await act(async () => {
      const saved = named(await DB.saveReservation(next)), rs = saved.roomStatus;
      delete saved.roomStatus; delete saved.payment;
      Object.assign(r, saved);
      const rm = roomByNo(r.unit);
      if (rm && rs) rm.status = rs;
      else if (rm && !LIVE && ['checked-in', 'checked-out'].includes(status)) { rm.status = status === 'checked-in' ? 'occupied' : 'dirty'; await DB.saveRoom(rm); }
    }, msg);
  }

  function resForm(r) {
    const isNew = !r, t0 = S.types[0] || { name: '' };
    const corps = (S.corporates || []).filter(c => c.postingApproved && c.active);
    // a booking keeps the discount rate it was made at; new ones use today's policy
    const pctOf = c => c === 'Regular' ? 0 : r && r.category === c && r.discountPct != null ? r.discountPct : (POL().discounts[c] || 0);
    r = r || { guest: '', phone: '', type: t0.name, typeId: t0.id, checkIn: TODAY, checkOut: addDays(TODAY, 1), guests: 2, source: 'Phone', notes: '', status: 'confirmed' };
    openModal(isNew ? 'New reservation' : `Edit ${rc(r)}`, `
      <form class="form" id="fRes" novalidate>
        <div class="full"><label for="rG">Guest name</label><input id="rG" value="${esc(r.guest)}" required></div>
        <div><label for="rP">Phone <span style="color:var(--bad)">*</span></label><input id="rP" type="tel" value="${esc(r.phone)}" required placeholder="0803 000 0000"></div>
        <div><label for="rE">Email <span class="small" style="text-transform:none;letter-spacing:0">(optional)</span></label><input id="rE" type="email" value="${esc(r.email || '')}"></div>
        <div><label for="rS">Source</label><select id="rS">${opt(['Phone', 'WhatsApp', 'Website', 'Walk-in', ...(r.source === 'Corporate' ? ['Corporate'] : [])], r.source)}</select></div>
        <div><label for="rC">Guest category</label><select id="rC">${CATS.map(c => `<option value="${c}"${c === (r.category || 'Regular') ? ' selected' : ''}>${c}${pctOf(c) ? ` · ${pctOf(c)}% off rooms` : ''}</option>`).join('')}</select></div>
        <div id="rOrgBox" hidden><label for="rOrg">NGO name</label><input id="rOrg" value="${esc(r.org || '')}" placeholder="Registered name of the NGO"></div>
        <div class="full"${corps.length || r.billing === 'corporate' ? '' : ' hidden'}><label for="rB">Who pays</label><select id="rB"${r.groupId ? ' disabled' : ''}><option value="">The guest</option>${corps.map(c =>
          `<option value="${c.id}"${r.billing === 'corporate' && c.id === r.corporateId ? ' selected' : ''}>Post to ${esc(c.name)}</option>`).join('')}</select>
          <p class="hint">Only corporate accounts a manager approved for posting are listed. Posted stays are settled by the organisation.</p></div>
        <div class="full" id="rDl" hidden><p class="hint">Unpaid phone and WhatsApp bookings are held until ${POL().deadlineHour}:00 today (tomorrow if it is later), then expire. A cash or POS payment, or a transfer once Accounts verifies it, confirms the booking.</p></div>
        <div class="full"><label for="rT">Room type</label><select id="rT">${S.types.map(t => `<option value="${t.id}"${t.id === r.typeId ? ' selected' : ''}>${esc(t.name)} · ${naira(t.rate)}/night</option>`).join('')}</select></div>
        <div><label for="rI">Check-in</label><input id="rI" type="date" value="${r.checkIn}"></div>
        <div><label for="rO">Check-out</label><input id="rO" type="date" value="${r.checkOut}"></div>
        <div><label for="rN">Guests</label><select id="rN"></select></div>
        <div><label for="rSt">Status</label><select id="rSt" ${!isNew && ['checked-in', 'checked-out'].includes(r.status) ? 'disabled' : ''}>${opt(['Pending', 'Confirmed'], STATUS_RES[r.status] || 'Confirmed')}</select></div>
        <div class="full"><label for="rNo">Notes</label><textarea id="rNo" rows="2" placeholder="Arrival time, requests…">${esc(r.notes)}</textarea></div>
        <div class="full"><div class="total"><span class="muted">Total at current rate</span><b id="rTot"></b></div>${r.paid ? `<p class="hint">Already paid ${naira(r.paid)}.</p>` : ''}</div>
        <div><label for="rPay">Payment now</label><select id="rPay"><option value="none">No payment yet</option><option value="half">Half (50%)</option><option value="full">${r.paid ? 'Full balance' : 'Full amount'}</option><option value="other">Other amount (advance)</option></select></div>
        <div><label for="rPm">Payment method</label><select id="rPm" disabled>${opt(METHODS, 'Transfer')}</select></div>
        <div class="full" id="rPaBox" hidden><label for="rPa">Amount paid now (₦)</label><input id="rPa" type="number" min="1" step="100" inputmode="numeric"></div>
        <div class="full"><p class="hint" id="rBal"></p><p class="err" id="rErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${isNew ? 'Create reservation' : 'Save changes'}</button></div>
      </form>`, () => {
      const rate = () => (typeById(+$('rT').value) || {}).rate || 0;
      const pct = () => pctOf($('rC').value);
      const net = () => Math.round(rate() * nights($('rI').value, $('rO').value) * (1 - pct() / 100) * 100) / 100;
      const due = () => Math.max(0, net() - (r.paid || 0));
      const payNow = () => { const k = $('rPay').value, d = due();
        return k === 'half' ? Math.round(d / 2) : k === 'full' ? d : k === 'other' ? Math.max(0, +$('rPa').value || 0) : 0; };
      const tot = () => {
        const n = nights($('rI').value, $('rO').value), k = $('rPay').value;
        $('rTot').textContent = n ? (pct() ? `${naira(rate() * n)} − ${pct()}% = ${naira(net())}` : naira(net())) + ` · ${n} night${n > 1 ? 's' : ''}` : '—';
        const corp = !!$('rB').value; $('rOrgBox').hidden = $('rC').value !== 'NGO';
        $('rPay').closest('div').hidden = corp; $('rPm').closest('div').hidden = corp; if (corp) $('rPay').value = 'none';
        $('rDl').hidden = !isNew || corp || !['Phone', 'WhatsApp'].includes($('rS').value);
        $('rPm').disabled = k === 'none'; $('rPaBox').hidden = k !== 'other';
        const now = payNow();
        $('rBal').textContent = k === 'none' || !n ? '' : `Paying ${naira(now)} now · balance after this ${naira(Math.max(0, due() - now))}`;
      };
      ['rI', 'rO', 'rT', 'rPay', 'rPa', 'rC', 'rB', 'rS'].forEach(id => $(id).addEventListener('input', tot)); tot();
      const guestOpts = () => { const max = (typeById(+$('rT').value) || {}).maxGuests || 2, cur = Math.min(+$('rN').value || r.guests || 1, max);
        $('rN').innerHTML = opt(Array.from({ length: max }, (_, i) => String(i + 1)), String(cur)); };
      $('rT').addEventListener('input', guestOpts); guestOpts();
      $('fRes').addEventListener('submit', async e => {
        e.preventDefault();
        const g = $('rG').value.trim(), ci = $('rI').value, co = $('rO').value;
        if (!g) return ($('rErr').textContent = 'Please enter the guest name.');
        if ($('rP').value.replace(/\D/g, '').length < 7) return ($('rErr').textContent = "Enter the guest's phone number.");
        const em = $('rE').value.trim();
        if (em && !/^\S+@\S+\.\S+$/.test(em)) return ($('rErr').textContent = 'That email address does not look right.');
        if (!ci || !co || co <= ci) return ($('rErr').textContent = 'Check-out must be after check-in.');
        if ($('rC').value === 'NGO' && !$('rOrg').value.trim()) return ($('rErr').textContent = "Enter the NGO's name for the NGO discount.");
        const corpId = r.groupId ? r.corporateId : (+$('rB').value || null);
        const data = { ...r, guest: g, phone: $('rP').value.trim(), email: $('rE').value.trim(), source: $('rS').value, typeId: +$('rT').value, checkIn: ci, checkOut: co,
          guests: +$('rN').value, notes: $('rNo').value.trim(), amount: rate() * nights(ci, co),   // before the discount; the server applies it
          category: $('rC').value, org: $('rOrg').value.trim(), corporateId: corpId, billing: r.groupId ? r.billing : (corpId ? 'corporate' : 'individual') };
        if (!$('rSt').disabled) data.status = $('rSt').value === 'Pending' ? 'pending' : 'confirmed';
        delete data.payment;
        if ($('rPay').value !== 'none') {
          const amt = payNow();
          if (!(amt > 0)) return ($('rErr').textContent = 'Enter the amount the guest is paying now.');
          if (amt > due() + 0.5) return ($('rErr').textContent = `That is more than the ${naira(due())} still to pay.`);
          data.payment = { amount: amt, method: $('rPm').value };
        }
        closeModal();
        let saved;
        await act(async () => {
          saved = named(await DB.saveReservation(data));
          if (saved.payment) { saved.payment.ref = rc(saved); S.payments.unshift(saved.payment); }
          delete saved.payment;
          if (isNew) S.reservations.unshift(saved); else Object.assign(r, saved);
        }, () => (isNew ? `Reservation ${rc(saved)} created for ${g}` : `Reservation ${rc(saved)} updated`) + (data.payment ? ` · ${naira(data.payment.amount)} received by ${data.payment.method}` : ''));
      });
    });
  }

  function resDetail(id) {
    const r = resById(id); if (!r) return;
    const paid = r.paid || 0, bal = balance(r), svc = r.roomService || 0;
    const svcOrders = S.orders.filter(o => o.reservationId === r.id && o.status === 'charged');
    const acts = {
      pending: [['confirmed', 'Confirm', 'primary'], ['cancelled', 'Cancel booking', 'danger']],
      confirmed: [['checked-in', 'Check in', 'primary'], ['cancelled', 'Cancel booking', 'danger']],
      'checked-in': [['checked-out', 'Check out', 'primary']],
      expired: [['cancelled', 'Cancel booking', 'danger']],
    }[r.status] || [];
    const F = EXT && LIVE ? EXT.fn : null, idNeeded = ['Military', 'Paramilitary'].includes(r.category) && r.discountPct > 0 && !r.idVerified;
    const late = r.deadline && new Date(r.deadline.replace(' ', 'T')) < new Date();
    openModal(`${rc(r)} · ${r.guest}`, `
      <dl class="dl">
        <dt>Status</dt><dd>${pill(r.status, STATUS_RES)}</dd>
        ${r.deadline && ['pending', 'expired'].includes(r.status) ? `<dt>Pay by</dt><dd><b${late ? ' style="color:var(--bad)"' : ' style="color:var(--warn)"'}>${when(r.deadline)}</b>${late ? ' · deadline passed' : ''}${r.deadlineNote ? `<div class="small">Extended: ${esc(r.deadlineNote)}</div>` : ''}</dd>` : ''}
        ${r.category && r.category !== 'Regular' ? `<dt>Category</dt><dd>${esc(r.category)} · ${r.discountPct}% off the room${['Military', 'Paramilitary'].includes(r.category) ? (r.idVerified ? ' · <span style="color:var(--ok)">service ID verified</span>' : ' · <b style="color:var(--warn)">service ID not verified yet</b>') : ''}</dd>` : ''}
        ${r.billing === 'corporate' ? `<dt>Billed to</dt><dd><b>${esc(r.account || 'Corporate account')}</b> (posting)${r.groupId ? ` · group G-${r.groupId}` : ''}</dd>` : r.groupId ? `<dt>Group</dt><dd>G-${r.groupId}</dd>` : ''}
        <dt>Phone</dt><dd>${esc(r.phone) || '—'}${r.email ? ` · ${esc(r.email)}` : ''}</dd>
        <dt>Room</dt><dd>${esc(r.type)}${r.unit ? ` · <b>Room ${r.unit}</b>` : ''}</dd>
        <dt>Stay</dt><dd>${fmtD(r.checkIn)} → ${fmtD(r.checkOut)} · ${nights(r.checkIn, r.checkOut)} nights · ${r.guests} guest${r.guests > 1 ? 's' : ''}</dd>
        <dt>Source</dt><dd>${esc(r.source)}</dd>
        <dt>Room total</dt><dd class="num">${r.discountPct ? `<span class="small" style="text-decoration:line-through">${naira(r.grossAmount)}</span> ` : ''}${naira(r.amount)}</dd>
        <dt>Paid</dt><dd class="num">${naira(paid)}${paid && bal ? ` <span class="small">(${Math.round(paid / r.amount * 100)}%)</span>` : ''}${r.unverified ? ` <span class="small" style="color:var(--warn)">· ${naira(r.unverified)} transfer awaiting verification</span>` : ''}${r.writtenOff ? ` <span class="small">· ${naira(r.writtenOff)} written off</span>` : ''}</dd>
        <dt>Balance</dt><dd class="num"><b${bal ? ' style="color:var(--warn)"' : ''}>${bal ? naira(bal) : 'Fully paid'}</b></dd>
        ${svc ? `<dt>Services on bill</dt><dd class="num"><b style="color:var(--warn)">${naira(svc)}</b> unpaid${svcOrders.length ? ` <span class="small">· ${svcOrders.map(o => oc(o)).join(', ')}</span>` : ''}${r.billing === 'corporate' ? ' <span class="small">· posted to the account</span>' : ''}</dd>` : ''}
        ${r.notes ? `<dt>Notes</dt><dd>${esc(r.notes)}</dd>` : ''}
        <dt>Activity</dt><dd class="small">${[
          r.createdBy || r.createdAt ? `Booked${who(r.createdBy) ? ' by <b>' + esc(who(r.createdBy)) + '</b>' : ''}${r.createdAt ? ' · ' + when(r.createdAt) : ''}` : '',
          r.checkedInBy ? `Checked in by <b>${esc(who(r.checkedInBy) || 'staff')}</b> · ${when(r.checkedInAt)}` : '',
          r.checkedOutBy ? `Checked out by <b>${esc(who(r.checkedOutBy) || 'staff')}</b> · ${when(r.checkedOutAt)}` : '',
          ...S.payments.filter(p => p.reservationId === r.id).map(p => `${naira(p.amount)} ${esc(p.method)} received by <b>${esc(who(p.createdBy) || 'staff')}</b> · ${p.date === TODAY ? 'today' : fmtD(p.date)}${p.time ? ' ' + p.time : ''}`),
        ].filter(Boolean).join('<br>') || '—'}</dd>
      </dl>
      <div class="m-foot">
        ${['pending', 'confirmed'].includes(r.status) ? '<button class="btn ghost left" id="dEdit">Edit</button>' : ''}
        ${F ? '<button class="btn line" id="dBill">Guest bill</button>' : svc ? '<button class="btn line" id="dSvc">Settle room service</button>' : ''}
        ${F && idNeeded && r.customerId ? '<button class="btn line" id="dId">Verify service ID</button>' : ''}
        ${F && role === 'Manager' && r.deadline && ['pending', 'expired'].includes(r.status) ? '<button class="btn line" id="dDl">Extend deadline</button>' : ''}
        ${r.status !== 'cancelled' && bal > 0 ? '<button class="btn line" id="dPay">Record payment</button>' : ''}
        ${acts.map(([s, l, c]) => `<button class="btn ${c}" data-st="${s}">${l}</button>`).join('')}
      </div>`, b => {
      $$('[data-st]', b).forEach(x => x.addEventListener('click', () => {
        if (x.dataset.st === 'checked-out' && (bal || svc) && !confirm(`${r.guest} still owes ${naira(bal + svc)}${r.billing === 'corporate' ? ', which stays on the corporate account' : ''}. Check out anyway?`)) return;
        if (x.dataset.st === 'checked-in' && idNeeded && F) { toast(`Verify the guest's ${r.category.toLowerCase()} service ID first`, true); return F.verifyId(r.customerId, r.category, () => resDetail(r.id)); }
        closeModal(); setResStatus(r.id, x.dataset.st);
      }));
      $('dSvc') && $('dSvc').addEventListener('click', () => settleForm(r));
      $('dBill') && $('dBill').addEventListener('click', () => F.folio(r.id));
      $('dId') && $('dId').addEventListener('click', () => F.verifyId(r.customerId, r.category, () => resDetail(r.id)));
      $('dDl') && $('dDl').addEventListener('click', () => F.extendDeadline(r));
      $('dEdit') && $('dEdit').addEventListener('click', () => resForm(r));
      $('dPay') && $('dPay').addEventListener('click', () => payForm({ guest: r.guest, reservationId: r.id, dept: 'Accommodation', amount: bal }));
    });
  }

  function roomDetail(no) {
    const room = roomByNo(no), occ = room.status === 'occupied' ? occupantOf(no) || {} : null;
    const canRoom = role === 'Front desk' ? ['dirty', 'maintenance'] : ['Housekeeping', 'Manager'].includes(role) ? ['dirty', 'cleaning', 'inspection', 'available', 'maintenance'] : [];
    openModal(`Room ${room.no}`, `
      <dl class="dl">
        <dt>Type</dt><dd>${esc(room.type)} · ${naira(rateOf(room.type))}/night</dd>
        <dt>Status</dt><dd>${pill(room.status, STATUS_ROOM)}</dd>
        ${occ && occ.guest ? `<dt>Guest</dt><dd>${esc(occ.guest)} · until ${fmtD(occ.checkOut)}</dd>` : ''}
      </dl>
      ${occ ? '<p class="small" style="margin-top:16px">A room is freed by checking the guest out. It then goes to housekeeping as dirty.</p>' : canRoom.length ? `<p class="small" style="margin:20px 0 10px">${role === 'Front desk' ? 'Report a problem' : 'Set room status'}</p>
      <div class="opts">${canRoom.map(k => `<button data-rs="${k}" ${k === room.status ? 'disabled' : ''}>${STATUS_ROOM[k]}</button>`).join('')}</div>
      <p class="hint" style="margin-top:10px">${role === 'Front desk' ? 'Housekeeping cleans, inspects and makes rooms available again.' : 'Dirty → Cleaning → Inspection → Available. Reception can only let rooms marked Available.'}</p>` : ''}
      ${occ && occ.id && ['Front desk', 'Manager'].includes(role) ? `<div class="m-foot"><button class="btn line" id="rOpen">Open reservation</button><button class="btn primary" id="rOut">Check out guest</button></div>`
        : role === 'Manager' && DB.deleteRoom ? `<div class="m-foot"><button class="btn ghost left" id="rDel">Delete room</button></div>` : ''}`, b => {
      $('rDel') && $('rDel').addEventListener('click', () => {
        if (!confirm(`Delete room ${room.no}? Only rooms that were never booked can be deleted.`)) return;
        closeModal();
        act(async () => { await DB.deleteRoom(room.no); S.rooms = S.rooms.filter(x => x.no !== room.no); }, `Room ${room.no} deleted`);
      });
      $$('[data-rs]', b).forEach(x => x.addEventListener('click', async () => {
        closeModal();
        await act(async () => { room.status = x.dataset.rs; await DB.saveRoom(room); }, `Room ${room.no} marked ${STATUS_ROOM[x.dataset.rs].toLowerCase()}`);
      }));
      $('rOpen') && $('rOpen').addEventListener('click', () => resDetail(occ.id));
      $('rOut') && $('rOut').addEventListener('click', () => { closeModal(); setResStatus(occ.id, 'checked-out'); });
    });
  }

  function settleForm(r) {
    openModal(`Room service · ${rc(r)} · ${r.guest}`, `<p class="muted">Room-service orders on this bill: <b class="num">${naira(r.roomService)}</b></p>
      <p class="small" style="margin:18px 0 10px">Payment method</p>
      <div class="opts">${METHODS.map(m => `<button data-m="${m}">${m}</button>`).join('')}</div>`, b => {
      $$('[data-m]', b).forEach(x => x.addEventListener('click', async () => {
        closeModal(); let d;
        await act(async () => {
          d = await DB.settleRoomService(r.id, x.dataset.m);
          S.payments.unshift(...d.payments.filter(p => RC().depts.includes(p.dept)));
          d.orders.forEach(o => { const cur = S.orders.find(y => y.id === o.id); cur ? Object.assign(cur, o) : S.orders.unshift(o); });
          Object.assign(r, named(d.reservation));
        }, () => `${naira(d.total)} room service received by ${x.dataset.m}`);
      }));
    });
  }

  function roomForm() {
    openModal('Add a room', `<form class="form" id="fRoom" novalidate>
        <div><label for="nNo">Room number</label><input id="nNo" placeholder="e.g. 405" maxlength="10" autocomplete="off"></div>
        <div><label for="nT">Room type</label><select id="nT">${S.types.map(t => `<option value="${t.id}">${esc(t.name)} · ${naira(t.rate)}/night</option>`).join('')}</select></div>
        <div class="full"><p class="hint">The room starts as Available. Rates are set per room type on the Prices page.</p><p class="err" id="nErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Add room</button></div></form>`, () => {
      $('nNo').focus();
      $('fRoom').addEventListener('submit', async e => {
        e.preventDefault();
        const no = $('nNo').value.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9-]{0,9}$/.test(no)) return ($('nErr').textContent = 'Use letters, numbers or a dash, like 405 or A12.');
        if (roomByNo(no)) return ($('nErr').textContent = `Room ${no} already exists.`);
        closeModal();
        await act(async () => { S.rooms.push(await DB.addRoom({ no, typeId: +$('nT').value })); S.rooms.sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true })); }, `Room ${no} added`);
      });
    });
  }

  /* ---------------- actions: restaurant ---------------- */
  /* where an order can be for; each role sees only its own */
  const PLACES = {
    table: { label: 'Restaurant', sub: 'A table in the restaurant', icon: 'i-dish', outlet: 'Restaurant', title: 'New restaurant order', field: 'Table' },
    room: { label: 'Room service', sub: 'A guest in an occupied room', icon: 'i-bed', outlet: 'Restaurant', title: 'New room-service order', field: 'Room' },
    vip: { label: 'VIP 228 Lounge', sub: 'VIP lounge prices', icon: 'i-glass', outlet: 'Bar', area: 'VIP 228 Lounge', title: 'New VIP 228 Lounge order' },
    regular: { label: 'Regular 228 Lounge', sub: 'Regular lounge prices', icon: 'i-glass', outlet: 'Bar', area: 'Regular 228 Lounge', title: 'New Regular 228 Lounge order' },
    pool: { label: 'Pool bar', sub: 'Poolside prices', icon: 'i-glass', outlet: 'Bar', area: 'Pool bar', title: 'New pool bar order' },
    garden: { label: 'Garden / Bush bar', sub: 'Garden and bush bar prices', icon: 'i-glass', outlet: 'Bar', area: 'Garden / Bush bar', title: 'New garden bar order' },
    club: { label: 'Nightclub', sub: 'A guest in the nightclub', icon: 'i-music', outlet: 'Bar', area: 'Nightclub', title: 'New nightclub order' },
    laundry: { label: 'Laundry', sub: 'Laundry for a guest room', icon: 'i-list', outlet: 'Laundry', title: 'New laundry order', field: 'Room' },
  };
  const BARS = ['VIP 228 Lounge', 'Regular 228 Lounge', 'Pool bar', 'Garden / Bush bar', 'Nightclub'];   // same names as BAR_AREAS in api/private/lib.php
  const placesFor = () => {   // the nightclub shows once a manager gives it a price list
    const bars = ['vip', 'regular', 'pool', 'garden', 'club'].filter(k => k !== 'club' || S.menu.some(m => m.area === 'Nightclub'));
    return ({ 'Front desk': ['room'], Restaurant: ['table', 'room'], Bar: bars, Housekeeping: ['laundry'] })[role] || ['table', 'room', ...bars, 'laundry'];
  };
  function orderForm() {
    const list = placesFor();
    if (list.length === 1) return orderFormFor(list[0]);
    openModal('New order', `<p class="muted">Where is the order for?</p><div class="place-opts">${list.map(k => { const pl = PLACES[k];
      return `<button data-pick="${k}"><svg class="i"><use href="#${pl.icon}"/></svg><b>${pl.label}</b><small>${pl.sub}</small></button>`; }).join('')}</div>`, b => {
      $$('[data-pick]', b).forEach(x => x.addEventListener('click', () => orderFormFor(x.dataset.pick)));
    });
  }
  function orderFormFor(place) {
    const qty = {}, own = {}, pl = PLACES[place], outlet = pl.outlet;
    const rooms = () => S.rooms.filter(r => r.status === 'occupied').map(r => 'Room ' + r.no + (occupantOf(r.no) ? ' · ' + occupantOf(r.no).guest : ''));
    const where = pl.area ? [pl.area] : place === 'table' ? [...Array.from({ length: 8 }, (_, i) => 'Table ' + (i + 1)), 'Takeaway'] : rooms();
    const scPct = place === 'room' ? (POL().roomServicePct || 0) : place === 'table' ? (POL().diningServicePct || 0) : 0;
    const menu = S.menu.filter(m => m.available && m.outlet === outlet && (!pl.area || m.area === pl.area)), cats = [...new Set(menu.map(m => m.cat))];
    if (!where.length) return toast(`No rooms are occupied, so there is nobody to take a ${place === 'laundry' ? 'laundry' : 'room-service'} order for`, true);
    const line = m => `<div class="mi" data-n="${esc((m.name + ' ' + m.cat).toLowerCase())}" data-c="${esc(m.cat)}"><div>${esc(m.name)}<small>${m.priceFrom ? 'from ' : ''}${naira(m.price)}${m.note ? ' · ' + esc(m.note) : ''}</small>
        ${m.priceFrom ? `<label class="own" id="w${m.id}" hidden>Price each (₦) <input class="inp num" type="number" min="${m.price}" step="100" inputmode="numeric" value="${m.price}" data-own="${m.id}"></label>` : ''}</div>
      <div class="step"><button type="button" data-d="-1" data-i="${m.id}" aria-label="Remove one ${esc(m.name)}">−</button><span id="q${m.id}">0</span><button type="button" data-d="1" data-i="${m.id}" aria-label="Add one ${esc(m.name)}">+</button></div></div>`;
    openModal(pl.title, `
      <form class="form" id="fOrd" novalidate>
        ${where.length > 1 || !pl.area ? `<div class="full"><label for="oW">${pl.field}</label><select id="oW">${opt(where, where[0])}</select>
          ${place === 'room' ? '<p class="hint">Only occupied rooms are listed.</p>' : ''}</div>` : `<input type="hidden" id="oW" value="${esc(where[0])}">`}
        <div class="full">${menu.length > 12 ? filterBar('ord', cats, 'Find an item') : '<label>Items</label>'}
          <div class="menu-list" id="ordList">${cats.map(c => `<section data-grp><h4>${esc(c)}</h4>${menu.filter(m => m.cat === c).map(line).join('')}</section>`).join('') || `<p class="empty">Nothing is available on the ${pl.area ? esc(pl.area) : outlet === 'Laundry' ? 'laundry' : 'restaurant'} price list. A manager adds items under Prices → Menus.</p>`}</div>
          <p class="empty" id="ordNone" hidden>Nothing matches. Sold-out items are hidden.</p>
          <div class="picked" id="oPick" aria-live="polite"></div>
          ${scPct ? `<div class="total" style="border:0;padding-bottom:0"><span class="muted">${place === 'room' ? 'Room-service' : 'Service'} charge (${scPct}%)</span><b id="oSc">₦0</b></div>` : ''}
          <div class="total"><span class="muted">Order total</span><b id="oTot">₦0</b></div><p class="err" id="oErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${outlet === 'Restaurant' ? 'Send to kitchen' : 'Save order'}</button></div>
      </form>`, b => {
      const priceOf = m => m.priceFrom ? (own[m.id] != null ? own[m.id] : m.price) : m.price;
      const sub = () => sum(menu, m => (qty[m.id] || 0) * priceOf(m)), sc = () => Math.round(sub() * scPct) / 100;
      const draw = () => { $('oErr').textContent = ''; if ($('oSc')) $('oSc').textContent = naira(sc()); $('oTot').textContent = naira(sub() + sc());
        $('oPick').textContent = menu.filter(m => qty[m.id]).map(m => `${qty[m.id]}× ${m.name}`).join(', '); };
      wireFilter('ord', 'ordList', 'ordNone');
      $$('[data-d]', b).forEach(x => x.addEventListener('click', () => {
        const i = +x.dataset.i; qty[i] = Math.max(0, (qty[i] || 0) + +x.dataset.d); $('q' + i).textContent = qty[i];
        x.closest('.mi').classList.toggle('on', qty[i] > 0); if ($('w' + i)) $('w' + i).hidden = !qty[i];
        draw();
      }));
      $$('[data-own]', b).forEach(x => x.addEventListener('input', () => { own[x.dataset.own] = +x.value; draw(); }));
      $('fOrd').addEventListener('submit', async e => {
        e.preventDefault();
        const picked = menu.filter(m => qty[m.id]), low = picked.find(m => !(priceOf(m) >= m.price));
        if (!picked.length) return ($('oErr').textContent = 'Add at least one item.');
        if (low) return ($('oErr').textContent = `${low.name} starts at ${naira(low.price)}.`);
        const items = picked.map(m => ({ id: m.id, name: m.name, qty: qty[m.id], price: priceOf(m) }));
        const at = $('oW').value.split(' · ')[0];
        closeModal();
        let o;
        await act(async () => { o = await DB.saveOrder({ where: at, outlet, items, status: 'new', time: timeNow(), date: TODAY }); S.orders.unshift(o); },
          () => outlet === 'Restaurant' ? `Order ${oc(o)} sent to the kitchen` : `Order ${oc(o)} saved`);
      });
    });
  }

  async function advanceOrder(id) {
    const o = S.orders.find(x => x.id === +id); if (!o) return;
    const next = { new: 'preparing', preparing: 'served', served: 'paid' }[o.status];
    if (next !== 'paid') return act(async () => { Object.assign(o, await DB.saveOrder({ ...o, status: next })); }, `${oc(o)} ${STATUS_ORD[next].toLowerCase()}`);
    if (role === 'Kitchen') return;
    billForm(o);
  }
  /* the bill: pay now, or post to an in-house guest's bill (their corporate account if the stay is corporate-billed) */
  function billForm(o) {
    const roomNo = /^Room /.test(o.where) ? o.where.slice(5).split(' ')[0] : null, guest = roomNo && occupantOf(roomNo);
    const occupied = S.rooms.filter(r => r.status === 'occupied');
    const canPay = role !== 'Front desk', canPost = role !== 'Accounts' && (roomNo || occupied.length);
    const sc = o.serviceCharge || 0, isRoom = /^Room /.test(o.where);
    const corps = (S.corporates || []).filter(c => c.active && c.postingApproved), canCorp = DB.postOrder && role !== 'Accounts' && !roomNo && corps.length;
    openModal(`Bill · ${oc(o)}`, `<p class="muted">${esc(o.where)} · ${o.items.map(x => `${x.qty}× ${esc(x.name)}`).join(', ')}</p>
      <dl class="dl" style="margin-top:12px">${sc ? `<dt>Food &amp; drinks</dt><dd class="num">${naira(orderTotal(o) - sc)}</dd><dt>${isRoom ? 'Room-service charge' : 'Service charge'}</dt><dd class="num">${naira(sc)}</dd>` : ''}
        <dt>Total</dt><dd class="num"><b>${naira(orderTotal(o))}</b></dd></dl>
      ${canPay ? `<p class="small" style="margin:18px 0 10px">Paid now by</p><div class="opts">${METHODS.map(m => `<button data-m="${m}">${m}</button>`).join('')}</div>` : ''}
      ${canPost ? `<p class="small" style="margin:18px 0 10px">Or charge to a guest's room bill</p>
        ${roomNo ? `<div class="opts"><button id="oBill">Add to room ${esc(roomNo)} bill${guest ? ` · ${esc(guest.guest)}` : ''}</button></div>`
          : `<div class="opts" style="align-items:center"><select id="oRoom" class="inp" style="width:auto">${occupied.map(r => `<option value="${r.no}">Room ${r.no}${occupantOf(r.no) ? ' · ' + esc(occupantOf(r.no).guest) : ''}</option>`).join('')}</select><button id="oBill">Charge to this room</button></div>`}
        <p class="hint" style="margin-top:8px">Only checked-in guests can be charged. If their stay is billed to a corporate account, the charge goes on the account.</p>` : ''}
      ${canCorp ? `<p class="small" style="margin:18px 0 10px">Or charge to an approved corporate account (guest not staying)</p>
        <div class="form" style="margin:0"><div><label for="oCo">Account</label><select id="oCo">${corps.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
        <div><label for="oCg">Guest's name and rank</label><input id="oCg" placeholder="e.g. Sqn Ldr A. Bello"></div>
        <div class="full"><p class="err" id="oCe"></p><button class="btn line" id="oCorp" type="button">Charge to account</button></div></div>` : ''}
      <div class="m-foot"><button class="btn ghost left" id="oVoid">Void order</button><button class="btn ghost" data-close>Close</button></div>`, b => {
      $('oBill') && $('oBill').addEventListener('click', async () => {
        closeModal();
        await act(async () => {
          const d = await (DB.postOrder ? DB.postOrder({ id: o.id, roomNo: roomNo || $('oRoom').value }) : DB.chargeOrder(o.id));
          Object.assign(o, d.order); const rr = resById(d.reservation.id); rr ? Object.assign(rr, named(d.reservation)) : (S.reservations.length || ['Front desk', 'Manager'].includes(role)) && S.reservations.unshift(named(d.reservation));
        }, `${naira(orderTotal(o))} added to ${guest ? guest.guest + "'s" : 'the guest\'s'} bill`);
      });
      $('oCorp') && $('oCorp').addEventListener('click', async () => {
        const g = $('oCg').value.trim(), co = corps.find(c => c.id === +$('oCo').value);
        if (!g) return ($('oCe').textContent = "Type the name of the person who used the service.");
        closeModal();
        await act(async () => { const d = await DB.postOrder({ id: o.id, corporateId: co.id, guest: g }); Object.assign(o, d.order); }, `${naira(orderTotal(o))} charged to ${co.name}`);
      });
      $('oVoid').addEventListener('click', () => voidForm(o));
      $$('[data-m]', b).forEach(x => x.addEventListener('click', async () => {
        closeModal();
        await act(async () => {
          if (DB.payOrder) { const d = await DB.payOrder(o.id, x.dataset.m); Object.assign(o, d.order); S.payments.unshift(d.payment); return; }
          Object.assign(o, await DB.saveOrder({ ...o, status: 'paid' }));
          S.payments.unshift(await DB.addPayment({ date: TODAY, guest: o.where, dept: o.outlet === 'Bar' ? 'Bar' : 'Restaurant', method: x.dataset.m, amount: orderTotal(o), orderId: o.id }));
        }, `${naira(orderTotal(o))} received by ${x.dataset.m}`);
      }));
    });
  }
  function voidForm(o) {
    if (!DB.voidOrder) return toast('Voiding needs the live system', true);
    if (role !== 'Manager' && o.status !== 'new') return toast('Once an order has been started, only a manager can void it', true);
    openModal(`Void ${oc(o)}?`, `<form class="form" id="fVoid" novalidate><div class="full"><p class="muted">${esc(o.where)} · ${naira(orderTotal(o))}. The order is cancelled and kept in the records with your name and reason.</p></div>
      <div class="full"><label for="vR">Reason</label><input id="vR" placeholder="e.g. guest changed their mind, entered twice"><p class="err" id="vErr"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Keep order</button><button class="btn danger">Void order</button></div></form>`, () => {
      $('fVoid').addEventListener('submit', async e => {
        e.preventDefault(); const reason = $('vR').value.trim();
        if (!reason) return ($('vErr').textContent = 'Give a reason.');
        closeModal();
        await act(async () => { Object.assign(o, await DB.voidOrder(o.id, reason)); }, `${oc(o)} voided`);
      });
    });
  }

  /* ---------------- actions: payments ---------------- */
  function payForm(pre = {}) {
    const linkable = RC().depts.includes('Accommodation') && !pre.conferenceId;   // only roles that take room payments can link a reservation
    const open = linkable ? S.reservations.filter(r => ['confirmed', 'checked-in', 'pending'].includes(r.status)) : [];
    openModal('Record payment', `
      <form class="form" id="fPay" novalidate>
        <div class="full"${linkable ? '' : ' hidden'}><label for="pR">For reservation <span class="small" style="text-transform:none;letter-spacing:0">(optional)</span></label><select id="pR"><option value="">No reservation (walk-in, conference, other)</option>${open.map(r =>
          `<option value="${r.id}"${r.id === pre.reservationId ? ' selected' : ''}>${rc(r)} · ${esc(r.guest)} · ${esc(r.type)} · ${STATUS_RES[r.status]}</option>`).join('')}</select>
          <p class="hint">${open.length ? `Lists the ${open.length} reservation${open.length > 1 ? 's' : ''} that ${open.length > 1 ? 'are' : 'is'} pending, confirmed or checked in. Linking keeps the guest's balance up to date.`
            : 'There are no open reservations yet. To link a room payment, create the booking under <b>Reservations</b> first, or save this payment without one.'}</p></div>
        <div class="full"><label for="pG">Paid by</label><input id="pG" value="${esc(pre.guest || '')}" placeholder="Guest or company name"></div>
        <div><label for="pD">Department</label><select id="pD"${pre.conferenceId ? ' disabled' : ''}>${opt(RC().depts, RC().depts.includes(pre.dept) ? pre.dept : RC().depts[0])}</select></div>
        <div><label for="pM">Method</label><select id="pM">${opt(['Transfer', 'POS', 'Cash'], 'Transfer')}</select></div>
        ${LIVE && !['Manager', 'Accounts'].includes(role) ? '<div class="full"><p class="hint">Transfers count once Accounts confirms the money has arrived. Cash and POS count straight away.</p></div>' : ''}
        <div><label for="pA">Amount (₦)</label><input id="pA" type="number" min="1" step="100" value="${pre.amount > 0 ? Math.round(pre.amount) : ''}" inputmode="numeric"></div>
        <div><label for="pDt">Date paid</label><input id="pDt" type="date" value="${TODAY}" max="${TODAY}"></div>
        <div class="full"><p class="err" id="pErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save payment</button></div>
      </form>`, () => {
      $('pR').addEventListener('change', () => { const r = resById($('pR').value); if (r) { $('pG').value = r.guest; $('pD').value = 'Accommodation'; } });
      $('fPay').addEventListener('submit', async e => {
        e.preventDefault();
        const amt = +$('pA').value, payer = $('pG').value.trim();
        if (!payer) return ($('pErr').textContent = 'Who is paying?');
        if (!(amt > 0)) return ($('pErr').textContent = 'Enter an amount greater than zero.');
        closeModal();
        await act(async () => {
          const pay = await DB.addPayment({ date: $('pDt').value || TODAY, guest: payer, dept: $('pD').value, method: $('pM').value, amount: amt, reservationId: +$('pR').value || null, conferenceId: pre.conferenceId || null });
          S.payments.unshift(pay);
          const rr = resById(pay.reservationId); if (rr && !pay.orderId) { rr.paid = (rr.paid || 0) + pay.amount; if (pay.verified === false) rr.unverified = (rr.unverified || 0) + pay.amount; }
          const kk = (S.conferences || []).find(x => x.id === pay.conferenceId); if (kk) kk.paid = (kk.paid || 0) + pay.amount;
        }, `${naira(amt)} recorded`);
      });
    });
  }

  /* ---------------- view helpers ---------------- */
  const head = (eb, title, sub, acts = '') => `<div class="vh"><div><div class="eb">${eb}</div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="acts">${acts}</div></div>`;
  const resRow = r => `<tr data-open="${r.id}" style="cursor:pointer">
      <td><div class="guest"><span class="ini">${initials(r.guest)}</span><div><b>${esc(r.guest)}</b><small>${rc(r)} · ${esc(r.source)}</small></div></div></td>
      <td>${esc(r.type.replace(' Room', ''))}${r.unit ? `<div class="small">Room ${r.unit}</div>` : ''}</td>
      <td class="num">${fmtD(r.checkIn)} → ${fmtD(r.checkOut)}<div class="small">${nights(r.checkIn, r.checkOut)} nights · ${r.guests} guest${r.guests > 1 ? 's' : ''}</div></td>
      <td class="num">${naira(r.amount)}${r.status !== 'cancelled' && balance(r) ? `<div class="small" style="color:var(--warn)">${r.paid ? 'Balance ' + naira(balance(r)) : 'Not paid'}</div>` : r.amount ? '<div class="small">Paid</div>' : ''}</td>
      <td>${pill(r.status, STATUS_RES)}</td>
      <td><div class="row-acts">${{
        pending: `<button class="btn line sm" data-act="confirmed" data-id="${r.id}">Confirm</button>`,
        confirmed: r.checkIn <= TODAY ? `<button class="btn primary sm" data-act="checked-in" data-id="${r.id}">Check in</button>` : '',
        'checked-in': `<button class="btn ${r.checkOut <= TODAY ? 'primary' : 'line'} sm" data-act="checked-out" data-id="${r.id}">Check out</button>`,
      }[r.status] || ''}</div></td></tr>`;
  const resTable = list => list.length ? `<div class="tbl-wrap"><table>
      <thead><tr><th>Guest</th><th>Room</th><th>Stay</th><th>Total</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map(resRow).join('')}</tbody></table></div>` : '<p class="empty">No reservations match.</p>';
  const roomStack = () => {
    const c = k => S.rooms.filter(r => r.status === k).length, n = S.rooms.length || 1;
    return `<div class="stack">${ROOM_KEYS.map(k => `<i class="c-${k}" style="width:${c(k) / n * 100}%"></i>`).join('')}</div>
      <div class="legend">${ROOM_KEYS.filter(k => c(k) || ['occupied', 'available'].includes(k)).map(k => `<span><i class="c-${k}"></i>${STATUS_ROOM[k]} <b class="num">${c(k)}</b></span>`).join('')}</div>`;
  };
  const greetHead = (sub, acts = '') => {
    const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const who = LIVE ? esc((me.name || '').split(' ')[0]) : '';
    return head(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      `${greet}${who ? ', ' + who : ''}.`, `Signed in as <b>${esc(role)}</b>${LIVE ? '' : ' (demo)'}. ${sub}`, acts);
  };
  const kpi = (label, icon, v, s, small) => `<div class="card kpi"><div class="top-row">${label}<svg class="i"><use href="#${icon}"/></svg></div>
    <div class="v"${small ? ' style="font-size:28px"' : ''}>${v}</div><div class="s">${s}</div></div>`;
  const hbars = (rows, fmt = v => v) => {
    const m = Math.max(...rows.map(r => r[1]), 1);
    return rows.length ? `<div class="hbars">${rows.map(([l, v]) => `<div class="hbar"><div class="l"><span>${esc(l)}</span><b>${fmt(v)}</b></div><div class="t"><i style="width:${v / m * 100}%"></i></div></div>`).join('')}</div>` : '<p class="empty">No data for this period.</p>';
  };
  const last7 = () => Array.from({ length: 7 }, (_, i) => addDays(TODAY, i - 6));
  const revBars = (days, rev) => {
    const max = Math.max(...rev, 1);
    return `<div class="bars">${days.map((d, i) => `<div class="b${d === TODAY ? ' today' : ''}"><em>${rev[i] ? '₦' + Math.round(rev[i] / 1000) + 'k' : ''}</em><i style="height:${rev[i] / max * 100}%"></i><span>${d === TODAY ? 'Today' : new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' })}</span></div>`).join('')}</div>`;
  };

  const V = {}, AFTER = {};

  /* ================= DASHBOARDS ================= */
  V.overview = () => role === 'Manager' ? managerOverview() : frontOverview();

  function frontOverview() {
    const n = S.rooms.length, occ = S.rooms.filter(r => r.status === 'occupied').length, ready = S.rooms.filter(r => r.status === 'available').length;
    const arrivals = S.reservations.filter(r => r.checkIn === TODAY && ['confirmed', 'pending'].includes(r.status));
    const departures = S.reservations.filter(r => r.checkOut <= TODAY && r.status === 'checked-in');
    const pending = S.reservations.filter(r => r.status === 'pending');
    const rank = r => r.checkIn === TODAY && r.status !== 'checked-in' ? 0 : r.status === 'pending' ? 1
      : r.status === 'checked-in' && r.checkOut <= TODAY ? 2 : r.status === 'confirmed' ? 3 : 4;
    const next = S.reservations.filter(r => !['cancelled', 'checked-out'].includes(r.status))
      .sort((a, b) => rank(a) - rank(b) || a.checkIn.localeCompare(b.checkIn)).slice(0, 6);
    const fo = S.payments.filter(p => p.date === TODAY && RC().depts.includes(p.dept));
    return greetHead("Here's the front office today.",
      `<button class="btn primary" data-do="newRes"><svg class="i"><use href="#i-plus"/></svg>New reservation</button>`) + `
    <div class="grid g4">
      ${kpi('Rooms occupied', 'i-bed', `${occ}<span class="small"> / ${n}</span>`, `<b>${Math.round(occ / (n || 1) * 100)}%</b> occupancy · ${ready} ready`)}
      ${kpi('Arrivals today', 'i-in', arrivals.length, arrivals.length ? `${arrivals.filter(a => a.status === 'pending').length} still unconfirmed` : 'All arrivals handled')}
      ${kpi('Departures due', 'i-out', departures.length, departures.length ? 'Guests to check out' : 'No check-outs left')}
      ${kpi('Awaiting payment', 'i-cal', pending.length, pending.filter(r => r.deadline).length ? `Next deadline ${when(pending.filter(r => r.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline))[0].deadline)}` : 'Pending bookings')}
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Arrivals, requests &amp; departures</h3><p>What the desk needs to handle next</p></div><a class="btn ghost sm" href="#reservations">View all →</a></div>${resTable(next)}</div>
      <div class="grid" style="align-content:start">
        <div class="card"><div class="ch"><div><h3>Room status</h3><p>${ready} room${ready === 1 ? '' : 's'} ready to let</p></div><a class="btn ghost sm" href="#rooms">Room board</a></div>${roomStack()}</div>
        <div class="card"><div class="ch"><div><h3>Front office takings</h3><p>Rooms &amp; conference · today</p></div><a class="btn ghost sm" href="#payments">Payments</a></div>
          <div class="kpi"><div class="v" style="font-size:28px">${naira(sum(fo))}</div><div class="s">${fo.length} payment${fo.length === 1 ? '' : 's'} recorded today</div></div></div>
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

  function managerOverview() {
    const n = S.rooms.length || 1, occRooms = S.rooms.filter(r => r.status === 'occupied').length, occ = occRooms / n;
    const inHouse = S.reservations.filter(r => r.status === 'checked-in');
    const adr = inHouse.length ? sum(inHouse, r => r.amount / Math.max(1, nights(r.checkIn, r.checkOut))) / inHouse.length : 0;
    const days = last7(), rev = days.map(d => sum(S.payments.filter(p => p.date === d)));
    const today = rev[6], yday = rev[5], week = rev.reduce((a, b) => a + b, 0);
    const change = yday ? Math.round((today - yday) / yday * 100) : 0;
    const hotel = sum(S.payments.filter(p => days.includes(p.date) && HOTEL_DEPTS.includes(p.dept)));
    const rest = sum(S.payments.filter(p => days.includes(p.date) && ['Restaurant', 'Bar'].includes(p.dept)));
    const owing = inHouse.filter(r => r.billing !== 'corporate').map(r => [r, balance(r) + (r.roomService || 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const phone = S.reservations.filter(r => r.status === 'pending' && r.deadline), soon = phone.filter(r => new Date(r.deadline.replace(' ', 'T')) - new Date() < 2 * 3600e3);
    const toClean = S.rooms.filter(r => ['dirty', 'cleaning', 'inspection'].includes(r.status));
    const pending = S.reservations.filter(r => r.status === 'pending');
    const maint = S.rooms.filter(r => r.status === 'maintenance');
    const waiting = S.orders.filter(o => o.status === 'new');
    const unpublished = S.types.filter(t => !t.published);
    const pl = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
    const items = [];
    if (unpublished.length) items.push(['i-tag', `${pl(unpublished.length, 'room rate')} not shown on the website`, unpublished.map(t => t.name).join(', '), '#prices']);
    if (soon.length) items.push(['i-alert', `${pl(soon.length, 'phone booking')} must be paid by ${when(soon[0].deadline).split(' ').pop()}`, soon.map(r => r.guest).join(', '), '#reservations']);
    if (pending.length) items.push(['i-cal', `${pl(pending.length, 'booking')} awaiting confirmation or payment`, phone.length ? `${phone.length} unpaid phone booking${phone.length === 1 ? '' : 's'}` : 'Reservations', '#reservations']);
    if (toClean.length) items.push(['i-bed', `${pl(toClean.length, 'room')} not ready to let`, toClean.map(r => `${r.no} ${STATUS_ROOM[r.status].toLowerCase()}`).join(', '), '#rooms']);
    if (EXT && DB.call) items.push(['i-check', 'Approvals, receivables and requisitions', 'Corporate posting, refunds, prices, purchases', '#approvals']);
    if (owing.length) items.push(['i-naira', `${naira(sum(owing, x => x[1]))} unpaid by ${pl(owing.length, 'in-house guest')}`, `Largest balance: ${esc(owing[0][0].guest)}`, '#reservations']);
    if (maint.length) items.push(['i-alert', `${maint.map(r => 'Room ' + r.no).join(', ')} out of service`, 'Maintenance', '#rooms']);
    if (waiting.length) items.push(['i-dish', `${pl(waiting.length, 'restaurant order')} not started`, 'Kitchen', '#restaurant']);
    return greetHead("Here's how the club is performing.", `<a class="btn line" href="#reports"><svg class="i"><use href="#i-chart"/></svg>Reports &amp; PDF</a>`) + `
    <div class="grid g4">
      ${kpi('Revenue today', 'i-naira', naira(today), yday ? `<b${change < 0 ? ' style="color:var(--bad)"' : ''}>${change < 0 ? '▼' : '▲'} ${Math.abs(change)}%</b> vs yesterday` : '—', true)}
      ${kpi('Last 7 days', 'i-chart', naira(week), `Hotel ${naira(hotel)} · Food & drink ${naira(rest)}`, true)}
      ${kpi('Occupancy', 'i-bed', Math.round(occ * 100) + '%', `${occRooms} of ${S.rooms.length} rooms · ${inHouse.length} in-house`)}
      ${kpi('Average room rate', 'i-cal', naira(adr), `Revenue per available room ${naira(adr * occ)}`, true)}
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Revenue, last 7 days</h3><p>All departments</p></div><a class="btn ghost sm" href="#reports">Reports →</a></div>${revBars(days, rev)}</div>
      <div class="card att"><div class="ch"><div><h3>Needs attention</h3><p>${items.length ? pl(items.length, 'item') : 'Nothing waiting on you'}</p></div></div>
        <div class="rowlist">${items.map(([ic, t, s, href]) => `<a class="ri" href="${href}"><svg class="i"><use href="#${ic}"/></svg><div class="grow"><b>${t}</b><small>${esc(s)}</small></div><svg class="i" style="color:var(--ink-3)"><use href="#i-arrow"/></svg></a>`).join('')
          || '<div class="ri ok"><svg class="i"><use href="#i-check"/></svg><div class="grow"><b>All clear</b><small>No pending requests, balances or faults</small></div></div>'}</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Revenue by department</h3><p>Last 7 days</p></div></div>
        ${hbars(['Accommodation', 'Restaurant', 'Bar', 'Laundry', 'Conference', 'Other'].map(d => [d, sum(S.payments.filter(p => days.includes(p.date) && p.dept === d))]).filter(x => x[1]), naira)}</div>
      <div class="card"><div class="ch"><div><h3>Occupancy by room type</h3><p>${occRooms} occupied · ${S.rooms.filter(r => r.status === 'available').length} available</p></div><a class="btn ghost sm" href="#rooms">Room board</a></div>
        ${hbars(S.types.map(t => { const all = S.rooms.filter(r => r.typeId === t.id); return [t.name, all.length ? Math.round(all.filter(r => r.status === 'occupied').length / all.length * 100) : 0]; }), v => v + '%')}</div>
    </div>
    ${glance()}
    <div id="mgrMore"></div>
    ${staffActivity()}`;
  }

  /** the manager's one-screen view of every department: rooms, front desk, outlets and the banquet hall */
  function glance() {
    const cnt = st => S.rooms.filter(r => r.status === st).length;
    const ins = S.reservations.filter(r => r.checkIn === TODAY && ['pending', 'confirmed', 'checked-in'].includes(r.status));
    const outs = S.reservations.filter(r => r.checkOut === TODAY && ['checked-in', 'checked-out'].includes(r.status));
    const paidToday = S.orders.filter(o => o.date ? o.date === TODAY : true).filter(o => ['paid', 'charged'].includes(o.status));
    const outlet = f => sum(paidToday.filter(f), o => orderTotal(o));
    const hall = (S.conferences || []).filter(k => k.date >= TODAY && !['cancelled'].includes(k.status));
    const quotes = hall.filter(k => k.priceStatus === 'quote'), deposits = sum(hall, k => k.paid || 0);
    const line = (k, v) => `<div class="gl-l"><span>${k}</span><b>${v}</b></div>`;
    return `<div class="grid g4 glance" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Rooms</h3><p>${S.rooms.length} in total</p></div><a class="btn ghost sm" href="#rooms">Board</a></div>
        ${line('Occupied', cnt('occupied'))}${line('Available', cnt('available'))}${line('Dirty', cnt('dirty'))}${line('Cleaning', cnt('cleaning'))}${line('Inspection', cnt('inspection'))}${line('Maintenance', cnt('maintenance'))}</div>
      <div class="card"><div class="ch"><div><h3>Front desk today</h3><p>${fmtD(TODAY)}</p></div><a class="btn ghost sm" href="#reservations">Bookings</a></div>
        ${line('Check-ins due', ins.length)}${line('Checked in', ins.filter(r => r.status === 'checked-in').length)}${line('Check-outs due', outs.length)}${line('Checked out', outs.filter(r => r.status === 'checked-out').length)}
        ${line('Phone bookings unpaid', S.reservations.filter(r => r.status === 'pending' && r.deadline).length)}</div>
      <div class="card"><div class="ch"><div><h3>Outlets today</h3><p>Orders paid or charged</p></div><a class="btn ghost sm" href="#restaurant">Orders</a></div>
        ${line('Restaurant', naira(outlet(o => o.outlet === 'Restaurant' && !/^Room /.test(o.where))))}${line('Room service', naira(outlet(o => o.outlet === 'Restaurant' && /^Room /.test(o.where))))}
        ${BARS.slice(0, 4).map(a => line(a, naira(outlet(o => o.outlet === 'Bar' && o.where === a)))).join('')}${(x => x ? line('Nightclub & other bar', naira(x)) : '')(outlet(o => o.outlet === 'Bar' && !BARS.slice(0, 4).includes(o.where)))}${line('Laundry', naira(outlet(o => o.outlet === 'Laundry')))}</div>
      <div class="card"><div class="ch"><div><h3>Halls</h3><p>Banquet and conference hall bookings ahead</p></div><a class="btn ghost sm" href="#conference">Halls</a></div>
        ${line('Bookings ahead', hall.length)}${line('Quotes awaiting approval', quotes.length)}${line('Deposits received', naira(deposits))}${line('Balance to collect', naira(sum(hall, k => Math.max(0, k.amount - (k.paid || 0)))))}</div>
    </div>`;
  }
  /* live only: money and purchasing figures that come from the finance service */
  AFTER.overview = async () => {
    const box = $('mgrMore'); if (!box || role !== 'Manager' || !DB.call) return;
    let f; try { f = await DB.call('finance'); } catch (_) { return; }
    if (!$('mgrMore')) return;
    const rec = sum(f.corporates, c => c.balance ? c.balance.owed : 0), over = sum(f.corporates, c => c.balance ? c.balance.overdue : 0);
    const line = (k, v, bad) => `<div class="gl-l"><span>${k}</span><b${bad ? ' style="color:var(--bad)"' : ''}>${v}</b></div>`;
    const reqs = f.requisitions, off = f.shifts.filter(s => s.difference !== null && Math.abs(s.difference) >= 1);
    $('mgrMore').innerHTML = `<div class="grid g4 glance" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Receivables</h3><p>Money owed to the club</p></div><a class="btn ghost sm" href="#finance">Finance</a></div>
        ${line('Corporate accounts', naira(rec))}${line('Overdue', naira(over), over > 0)}${line('Guest balances', naira(sum(f.guestBalances, g => g.owed)))}${line('Transfers to verify', f.unverified.length, f.unverified.length > 0)}</div>
      <div class="card"><div class="ch"><div><h3>Requisitions</h3><p>Kitchen and bar</p></div><a class="btn ghost sm" href="#requisitions">Open</a></div>
        ${line('Waiting for review', reqs.filter(q => q.status === 'pending').length)}${line('Waiting for your approval', reqs.filter(q => q.status === 'reviewed').length, reqs.some(q => q.status === 'reviewed'))}
        ${line('Approved, not bought', reqs.filter(q => q.status === 'approved').length)}${line('Bought, not received', reqs.filter(q => q.status === 'purchased').length)}</div>
      <div class="card"><div class="ch"><div><h3>Expenses</h3><p>Recorded by Accounts</p></div><a class="btn ghost sm" href="#finance">Finance</a></div>
        ${line('Today', naira(f.expenses.today))}${line('Last 7 days', naira(f.expenses.week))}${line('Last 30 days', naira(f.expenses.month))}${line('Refunds today', naira(f.refundsToday))}</div>
      <div class="card"><div class="ch"><div><h3>Cashier shifts</h3><p>Last 7 days</p></div><a class="btn ghost sm" href="#finance">Shifts</a></div>
        ${line('Open now', f.shifts.filter(s => !s.closedAt).length)}${line('Closed', f.shifts.filter(s => s.closedAt).length)}${line('Not balanced', off.length, off.length > 0)}
        ${line('Approvals waiting', f.adjustments.length + f.quotes.length + f.corporatesToApprove.length, f.adjustments.length + f.quotes.length + f.corporatesToApprove.length > 0)}</div>
    </div>`;
  };

  /** who did what today: bookings made, check-ins, check-outs and money taken, per staff member */
  function staffActivity() {
    const today = d => d && d.slice(0, 10) === TODAY, rows = {};
    const add = (id, k, v = 1) => { if (!id) return; (rows[id] = rows[id] || { book: 0, cin: 0, cout: 0, pays: 0, amt: 0 })[k] += v; };
    S.reservations.forEach(r => { if (today(r.createdAt)) add(r.createdBy, 'book'); if (today(r.checkedInAt)) add(r.checkedInBy, 'cin'); if (today(r.checkedOutAt)) add(r.checkedOutBy, 'cout'); });
    (S.conferences || []).forEach(c => { if (today(c.createdAt)) add(c.createdBy, 'book'); });
    S.payments.filter(p => p.date === TODAY).forEach(p => { add(p.createdBy, 'pays'); add(p.createdBy, 'amt', p.amount); });
    const list = Object.entries(rows).sort((a, b) => b[1].amt - a[1].amt);
    return `<div class="card" style="margin-top:16px"><div class="ch"><div><h3>Staff activity today</h3><p>Who made bookings, checked guests in and out, and took payments</p></div></div>
      ${list.length ? `<div class="tbl-wrap"><table><thead><tr><th>Staff</th><th class="num">Bookings</th><th class="num">Check-ins</th><th class="num">Check-outs</th><th class="num">Payments</th><th style="text-align:right">Money taken</th></tr></thead>
      <tbody>${list.map(([id, x]) => `<tr><td><b>${esc(who(+id) || 'Staff #' + id)}</b></td><td class="num">${x.book}</td><td class="num">${x.cin}</td><td class="num">${x.cout}</td><td class="num">${x.pays}</td><td class="num" style="text-align:right">${naira(x.amt)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="empty">Nothing recorded yet today.</p>'}</div>`;
  }

  V.kitchen = () => {
    const open = S.orders.filter(o => ['new', 'preparing'].includes(o.status)).sort((a, b) => a.time.localeCompare(b.time));
    const awaiting = S.orders.filter(o => o.status === 'served');
    const rp = S.payments.filter(p => p.date === TODAY && p.dept === 'Restaurant');
    const paid = S.orders.filter(o => o.status === 'paid' && o.date === TODAY);
    const avg = paid.length ? sum(paid, orderTotal) / paid.length : 0;
    const counts = {}; S.orders.filter(o => o.date === TODAY).forEach(o => o.items.forEach(x => counts[x.name] = (counts[x.name] || 0) + x.qty));
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const tables = Array.from({ length: 8 }, (_, i) => 'Table ' + (i + 1));
    const atTable = t => S.orders.find(o => o.where === t && !['paid', 'charged'].includes(o.status));
    const roomSvc = S.orders.filter(o => o.where.startsWith('Room') && !['paid', 'charged'].includes(o.status));
    return greetHead("Here's the kitchen and dining room right now.",
      role === 'Kitchen' ? '' : `<button class="btn primary" data-do="newOrd"><svg class="i"><use href="#i-plus"/></svg>New order</button>`) + `
    <div class="grid g4">
      ${kpi('In the kitchen', 'i-dish', open.length, `${open.filter(o => o.status === 'new').length} not started`)}
      ${kpi('Awaiting payment', 'i-naira', awaiting.length, 'Served, bill not settled')}
      ${kpi('Sales today', 'i-chart', naira(sum(rp)), `${rp.length} payment${rp.length === 1 ? '' : 's'}`, true)}
      ${kpi('Average order', 'i-list', naira(avg), 'Paid orders today', true)}
    </div>
    <div class="grid g-main" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Kitchen queue</h3><p>Oldest order first</p></div><a class="btn ghost sm" href="#restaurant">Order board →</a></div>
        <div class="rowlist">${open.map(o => `<div class="ri">${pill(o.status, STATUS_ORD)}<div class="grow"><b>${esc(o.where)} · ${o.items.map(x => x.qty + '× ' + esc(x.name)).join(', ')}</b><small>${oc(o)} · ordered ${o.time}</small></div>
          <button class="btn ${o.status === 'new' ? 'line' : 'primary'} sm" data-ord="${o.id}">${o.status === 'new' ? 'Start' : 'Served'}</button></div>`).join('') || '<p class="empty">The kitchen is clear.</p>'}</div>
        ${awaiting.length ? `<div class="ch" style="margin:22px 0 12px"><div><h3>Ready for the bill</h3></div></div><div class="rowlist">${awaiting.map(o => `<div class="ri"><div class="grow"><b>${esc(o.where)}</b><small>${oc(o)} · ${o.items.length} item${o.items.length > 1 ? 's' : ''}</small></div><span class="amt">${naira(orderTotal(o))}</span><button class="btn primary sm" data-ord="${o.id}">Take payment</button></div>`).join('')}</div>` : ''}</div>
      <div class="grid" style="align-content:start">
        <div class="card"><div class="ch"><div><h3>Dining room</h3><p>${tables.filter(atTable).length} of ${tables.length} tables in use</p></div></div>
          <div class="tiles" style="grid-template-columns:repeat(4,1fr)">${tables.map(t => { const o = atTable(t);
            return `<div class="tile ${o ? 't-occupied' : 't-available'}" style="padding:10px;cursor:default;transform:none"><b style="font-size:16px">${t.replace('Table ', 'T')}</b><small style="margin:0">${o ? STATUS_ORD[o.status] : 'Free'}</small></div>`; }).join('')}</div></div>
        <div class="card"><div class="ch"><div><h3>Most ordered</h3><p>Today</p></div><a class="btn ghost sm" href="#menu">Menu</a></div>
          ${top.length ? `<div class="rowlist">${top.map(([nm, q], i) => `<div class="ri"><span class="rank">${i + 1}</span><div class="grow"><b>${esc(nm)}</b></div><span class="amt">${q}</span></div>`).join('')}</div>` : '<p class="empty">No orders yet today.</p>'}</div>
        ${roomSvc.length ? `<div class="card"><div class="ch"><div><h3>Room service</h3><p>${roomSvc.length} open</p></div></div><div class="rowlist">${roomSvc.map(o => `<div class="ri"><div class="grow"><b>${esc(o.where)}</b><small>${o.items.length} item${o.items.length > 1 ? 's' : ''} · ${STATUS_ORD[o.status]}</small></div><span class="amt">${naira(orderTotal(o))}</span></div>`).join('')}</div></div>` : ''}
      </div>
    </div>`;
  };

  /* ================= OPERATIONS VIEWS ================= */
  let resFilter = 'all', resQuery = '';
  V.reservations = () => {
    const count = k => S.reservations.filter(r => k === 'all' || r.status === k).length;
    const list = S.reservations
      .filter(r => resFilter === 'all' || r.status === resFilter)
      .filter(r => !resQuery || (r.guest + rc(r) + r.phone + r.type + r.unit).toLowerCase().includes(resQuery.toLowerCase()))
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
    return head('Housekeeping', 'Rooms', role === 'Front desk' ? 'Live room board. Only rooms housekeeping has marked Available can be let. Tap a room to report a problem.' : 'Live room board. Tap a room to move it from dirty to cleaning, inspection and available.',
      role === 'Manager' && DB.addRoom ? `<button class="btn primary" data-do="newRoom"><svg class="i"><use href="#i-plus"/></svg>Add room</button>` : '') + `
    <div class="card"><div class="ch"><div><h3>${c('occupied')} of ${S.rooms.length} rooms occupied</h3><p>${c('available')} available · ${c('dirty')} dirty · ${c('cleaning')} cleaning · ${c('inspection')} awaiting inspection · ${c('maintenance')} out of service</p></div></div>${roomStack()}</div>
    <div class="toolbar" style="margin-top:20px"><div class="chips">${['all', ...ROOM_KEYS].map(k =>
      `<button class="chip${roomFilter === k ? ' on' : ''}" data-rmf="${k}">${k === 'all' ? 'All rooms' : STATUS_ROOM[k]}<span>${c(k)}</span></button>`).join('')}</div></div>
    ${S.types.map(t => {
      const rs = S.rooms.filter(r => r.typeId === t.id && (roomFilter === 'all' || r.status === roomFilter));
      if (!rs.length) return '';
      return `<div class="floor"><h4>Floor ${t.floor} · ${esc(t.name)}${role === 'Housekeeping' ? '' : ` · ${naira(t.rate)}/night`}</h4><div class="tiles">${rs.map(r => {
        const o = occupantOf(r.no);
        return `<button class="tile t-${r.status}" data-room="${r.no}"><b>${r.no}</b><small>${STATUS_ROOM[r.status]}</small><div class="g">${o ? esc(o.guest) : '&nbsp;'}</div></button>`;
      }).join('')}</div></div>`;
    }).join('')}`;
  };

  V.restaurant = () => {
    const lanes = [['new', 'New', 'Just placed. Start preparing when you pick it up.'], ['preparing', 'Preparing', 'Being made now.'], ['served', 'Served', 'At the table or room, waiting for payment.']];
    const next = { new: 'Start preparing', preparing: 'Mark served', served: 'Take payment' };
    const mine = S.orders;
    const settled = mine.filter(o => ['paid', 'charged'].includes(o.status) && o.date === TODAY).sort((a, b) => b.time.localeCompare(a.time));
    const open = mine.filter(o => ['new', 'preparing'].includes(o.status)), served = mine.filter(o => o.status === 'served');
    const paidToday = settled.filter(o => o.status === 'paid'), onBill = settled.filter(o => o.status === 'charged');
    const now = new Date(), mins = o => o.date === TODAY ? Math.max(0, Math.round((now - new Date(`${o.date}T${o.time}`)) / 60000)) : null;
    const ago = m => m === null ? '' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
    const kind = (w, o) => o && o.outlet === 'Laundry' ? 'Laundry' : /^Room /.test(w) ? 'Room' : /^Table /.test(w) ? 'Table' : 'Bar';
    const card = (o, c) => { const m = mins(o), late = c !== 'served' && m !== null && m >= 20;
      return `<article class="order${late ? ' late' : ''}">
        <div class="oh"><span class="where"><i class="k-${kind(o.where, o).toLowerCase()}">${kind(o.where, o)}</i><b>${esc(o.where.replace(/^(Room|Table) /, ''))}</b></span><span class="ref">${oc(o)}</span></div>
        <p class="when">${o.time}${m !== null ? ` · <span${late ? ' class="lt"' : ''}>${ago(m)}</span>` : ` · ${fmtD(o.date)}`}</p>
        <ul>${o.items.map(x => `<li><span class="q">${x.qty}×</span>${esc(x.name)}</li>`).join('')}</ul>
        ${o.serviceCharge ? `<p class="small" style="margin:-4px 0 8px">incl. ${naira(o.serviceCharge)} room-service charge</p>` : ''}
        <div class="of"><b>${naira(orderTotal(o))}</b>${role === 'Kitchen' && c === 'served' ? '<span class="small">Waiting for the bill</span>' : `<button class="btn ${c === 'served' ? 'primary' : 'line'} sm" data-ord="${o.id}">${next[c]}</button>`}</div>
        ${role !== 'Kitchen' && (c === 'new' || role === 'Manager') ? `<button class="linkbtn" data-void="${o.id}">Void</button>` : ''}
      </article>`; };
    const sub = role === 'Bar' ? 'Orders from every bar and lounge, from serving to payment.' : role === 'Housekeeping' ? 'Laundry for guest rooms: received, washing, delivered, then paid or added to the guest\'s bill.'
      : role === 'Kitchen' ? 'Start each order when you pick it up and mark it served when it leaves the kitchen.' : role === 'Front desk'
      ? 'Room-service orders for guests in their rooms. When an order is served, add it to the guest\'s room bill.'
      : 'Table and room-service orders, from kitchen to payment.';
    const stat = (label, value, note, tone = '') => `<div class="ostat${tone ? ' ' + tone : ''}"><span>${label}</span><b class="num">${value}</b><small>${note}</small></div>`;
    return head(role === 'Front desk' ? 'Room service' : role === 'Bar' ? 'Bars & lounges' : role === 'Housekeeping' ? 'Laundry' : 'Restaurant', 'Orders', sub,
      role === 'Kitchen' ? '' : `<button class="btn primary" data-do="newOrd"><svg class="i"><use href="#i-plus"/></svg>New order</button>`) + `
    <div class="ostats">
      ${stat('Open', open.length, open.length ? `${open.filter(o => (mins(o) || 0) >= 20).length || 'None'} waiting over 20 min` : 'Nothing cooking', open.some(o => (mins(o) || 0) >= 20) ? 'warn' : '')}
      ${stat('Awaiting payment', naira(sum(served, orderTotal)), `${served.length} order${served.length === 1 ? '' : 's'} served`)}
      ${stat('Paid today', naira(sum(paidToday, orderTotal)), `${paidToday.length} order${paidToday.length === 1 ? '' : 's'}`, 'ok')}
      ${stat('On guest bills today', naira(sum(onBill, orderTotal)), `${onBill.length} order${onBill.length === 1 ? '' : 's'}`)}
    </div>
    <div class="kanban">${lanes.map(([c, label, hint]) => {
      const list = mine.filter(o => o.status === c).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      return `<section class="col c-${c}"><header><b>${label}</b><span>${list.length}</span></header>
        ${list.map(o => card(o, c)).join('') || `<div class="lane-empty">${hint}</div>`}</section>`;
    }).join('')}</div>
    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Settled today</h3><p>${settled.length ? `${settled.length} order${settled.length === 1 ? '' : 's'} · ${naira(sum(settled, orderTotal))}` : 'Paid orders and room-bill charges appear here'}</p></div></div>
      ${settled.length ? `<div class="tbl-wrap"><table><thead><tr><th>Time</th><th>Where</th><th>Order</th><th>Items</th><th>Status</th><th style="text-align:right">Total</th></tr></thead>
      <tbody>${settled.map(o => `<tr><td class="num">${o.time}</td><td><b style="font-weight:500">${esc(o.where)}</b></td><td class="small">${oc(o)}</td>
        <td class="small">${o.items.map(x => `${x.qty}× ${esc(x.name)}`).join(', ')}</td><td>${pill(o.status, STATUS_ORD)}</td><td class="num" style="text-align:right">${naira(orderTotal(o))}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="empty">Nothing settled yet today.</p>'}</div>`;
  };

  /* every price list: the restaurant, one for each bar, and laundry */
  const menuKey = m => m.outlet === 'Bar' ? (m.area || NOBAR) : m.outlet;
  const menusFor = r => ({ Restaurant: ['Restaurant'], Bar: BARS, Housekeeping: ['Laundry'] })[r] || ['Restaurant', ...BARS, 'Laundry'];
  const NOBAR = 'Bar items to sort';   // added before each bar had its own list; a manager gives them a bar
  const menuFields = k => k === 'Restaurant' || k === 'Laundry' ? { outlet: k, area: null } : { outlet: 'Bar', area: k };
  let menuTab = null;
  const menuTabs = () => {   // lists with something on them, plus the empty ones for a manager
    const has = k => S.menu.some(m => menuKey(m) === k), list = menusFor(role).filter(k => role === 'Manager' || has(k));
    if (role === 'Manager' && has(NOBAR)) list.push(NOBAR);
    if (!list.includes(menuTab)) menuTab = list[0] || menusFor(role)[0];
    return list.length > 1 ? `<div class="chips" style="margin-bottom:12px">${list.map(k => `<button class="chip${k === menuTab ? ' on' : ''}" data-mtab="${esc(k)}">${esc(k)}<span>${S.menu.filter(m => menuKey(m) === k).length}</span></button>`).join('')}</div>` : '';
  };
  /* search + category filter for a long list; rows carry data-n (search text) and data-c (category) */
  const FIL = {};
  const filterBar = (k, cats, ph) => `<div class="fbar"><input class="inp" type="search" id="f-${k}" placeholder="${ph}" aria-label="${ph}" autocomplete="off">
    ${cats.length > 1 ? `<select class="inp" id="c-${k}" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select>` : ''}</div>`;
  function wireFilter(k, listId, noneId, remember) {
    const q = $('f-' + k), c = $('c-' + k), list = $(listId); if (!q || !list) return;
    const run = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean), cat = c ? c.value : ''; let shown = 0;
      $$('[data-n]', list).forEach(r => { const ok = (!cat || r.dataset.c === cat) && words.every(w => r.dataset.n.includes(w)); r.hidden = !ok; shown += ok; });
      $$('[data-grp]', list).forEach(g => g.hidden = !g.querySelector('[data-n]:not([hidden])'));
      if ($(noneId)) $(noneId).hidden = shown > 0;
      if (remember) FIL[k] = { q: q.value, c: cat, tab: menuTab };
    };
    const was = remember && FIL[k] && FIL[k].tab === menuTab ? FIL[k] : null;
    if (was) { q.value = was.q; if (c) c.value = was.c; if (c && c.selectedIndex < 0) c.value = ''; }
    q.addEventListener('input', run); c && c.addEventListener('change', run);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
    run();
  }

  /* staff: switch their items on/off (prices are managed on the Prices page) */
  V.menu = () => {
    const tabs = menuTabs(), mine = S.menu.filter(m => menuKey(m) === menuTab);
    const cats = [...new Set(mine.map(m => m.cat))], off = mine.filter(m => !m.available).length;
    return head(role === 'Bar' ? 'Bars & lounges' : role === 'Housekeeping' ? 'Laundry' : 'Restaurant', role === 'Housekeeping' ? 'Laundry prices' : 'Menu', `Switch an item off when it runs out and it disappears from new orders. ${off ? `${off} item${off > 1 ? 's' : ''} switched off.` : 'Everything is available.'}${role === 'Manager' ? '' : ' Only a manager can change prices.'}`) + tabs + (mine.length > 12 ? filterBar('menu', cats, 'Find an item') : '') + `
    <div class="split2 menu-cards" id="menuCards">${cats.map(c => `<div class="card" data-grp><div class="ch"><div><h3>${esc(c)}</h3></div></div><div class="rowlist">${mine.filter(m => m.cat === c).map(m =>
      `<div class="ri${m.available ? '' : ' sold'}" data-n="${esc((m.name + ' ' + c).toLowerCase())}" data-c="${esc(c)}"><div class="grow"><b>${esc(m.name)}</b><small>${m.priceFrom ? 'from ' : ''}${naira(m.price)}${m.available ? '' : ' · sold out'}${m.note ? ' · ' + esc(m.note) : ''}</small></div>
        <button class="sw" role="switch" aria-checked="${m.available}" aria-label="${esc(m.name)} available" data-menu="${m.id}"></button></div>`).join('')}</div></div>`).join('') || '<div class="card"><p class="empty">No items on this menu yet. A manager adds them under Prices → Menus.</p></div>'}</div>
    <p class="empty" id="menuNone" hidden>Nothing matches.</p>`;
  };
  AFTER.menu = () => wireFilter('menu', 'menuCards', 'menuNone', true);

  V.payments = () => {
    const mine = S.payments.filter(p => RC().depts.includes(p.dept));
    const today = mine.filter(p => p.date === TODAY), m = k => sum(today.filter(p => p.method === k));
    const scope = { 'Front desk': 'Room, banquet hall and other front-office payments.', Restaurant: 'Restaurant and room-service payments.', Bar: 'Bar and nightclub payments.',
      Housekeeping: 'Laundry payments.', Accounts: 'Every payment recorded across the club. Verify transfers once the money is in the bank.', Manager: 'Every payment recorded across the club.' }[role];
    return head('Accounts', 'Payments', scope + (['Manager', 'Accounts'].includes(role) ? ' For other periods, use Reports.' : ''),
      `<button class="btn primary" data-do="newPay"><svg class="i"><use href="#i-plus"/></svg>Record payment</button>`) + `
    <div class="grid g4">
      ${kpi('Today', 'i-naira', naira(sum(today)), `${today.length} payment${today.length === 1 ? '' : 's'}`, true)}
      ${['Transfer', 'POS', 'Cash'].map(k => `<div class="card kpi"><div class="top-row">${k}</div><div class="v" style="font-size:28px">${naira(m(k))}</div><div class="s">Today</div></div>`).join('')}
    </div>
    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Payment log</h3><p>Last 8 days · most recent first</p></div></div>
      ${mine.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Paid by</th><th>Reference</th><th>Department</th><th>Method</th><th>Taken by</th><th style="text-align:right">Amount</th><th></th></tr></thead>
      <tbody>${[...mine].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 60).map(p => `<tr>
        <td class="num">${p.date === TODAY ? 'Today' : fmtD(p.date)}</td><td>${esc(p.guest)}</td><td class="small">${esc(p.ref)}</td>
        <td>${esc(p.dept)}</td><td>${esc(p.method)}</td><td class="small">${esc(who(p.createdBy) || '—')}</td><td class="num" style="text-align:right">${naira(p.amount)}</td>
        <td style="text-align:right">${p.verified === false ? (['Manager', 'Accounts'].includes(role) && DB.call ? `<button class="btn line sm" data-verify="${p.id}">Verify</button>` : '<span class="pill st-pending">Awaiting check</span>') : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No payments yet.</p>'}</div>`;
  };

  /* ================= CUSTOMERS (front desk & manager) ================= */
  let custList = null, custQuery = '', custPromo = false;
  V.customers = () => head('Guests', 'Customers', 'Everyone who has booked a room or the conference hall. A customer is added automatically from each booking, matched by phone number.',
    role === 'Manager' ? `<button class="btn line" id="custCsv"><svg class="i"><use href="#i-down"/></svg>Export for SMS / email</button>` : '') + `
    <div class="toolbar">
      <label class="search"><svg class="i"><use href="#i-search"/></svg><input id="custQ" type="search" placeholder="Search name, phone or email" value="${esc(custQuery)}" aria-label="Search customers"></label>
      <div class="chips"><button class="chip${custPromo ? '' : ' on'}" data-cp="0">All</button><button class="chip${custPromo ? ' on' : ''}" data-cp="1">Accept promotions</button></div>
    </div>
    <div class="card"><div id="custBox"><p class="empty">Loading…</p></div></div>`;
  const custRows = () => (custList || []).filter(c => !custPromo || c.marketing)
    .filter(c => !custQuery || (c.name + ' ' + c.phone + ' ' + c.email).toLowerCase().includes(custQuery.toLowerCase()));
  const drawCustomers = () => {
    const el = $('custBox'); if (!el || !custList) return;
    const list = custRows();
    el.innerHTML = list.length ? `<div class="tbl-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Email</th><th class="num">Stays</th><th class="num">Events</th><th style="text-align:right">Total paid</th><th>Last visit</th></tr></thead>
      <tbody>${list.slice(0, 300).map(c => `<tr data-cust="${c.id}" style="cursor:pointer"><td><div class="guest"><span class="ini">${initials(c.name)}</span><div><b>${esc(c.name)}</b>${c.marketing ? '' : '<small>No promotions</small>'}</div></div></td>
        <td class="num">${esc(c.phone)}</td><td class="small">${esc(c.email) || '—'}</td><td class="num">${c.stays}</td><td class="num">${c.events}</td>
        <td class="num" style="text-align:right">${naira(c.spent)}</td><td class="num">${c.lastVisit ? fmtD(c.lastVisit) : '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="small" style="margin-top:10px">${list.length} customer${list.length === 1 ? '' : 's'}${list.length > 300 ? ' · showing the first 300, search to narrow' : ''}</p>`
      : `<p class="empty">${custList.length ? 'No customers match.' : 'No customers yet. They appear here as bookings are made.'}</p>`;
  };
  AFTER.customers = async () => {
    drawCustomers();
    const q = $('custQ'); q && q.addEventListener('input', () => { custQuery = q.value; drawCustomers(); });
    try { custList = await DB.customers(); drawCustomers(); } catch (e) { toast(friendly(e), true); }
  };
  function custCsv() {
    const list = custRows(), cell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const lines = [['Name', 'Phone', 'Email', 'Accepts promotions', 'Stays', 'Events', 'Total paid', 'Last visit'],
      ...list.map(c => [c.name, c.phone, c.email, c.marketing ? 'Yes' : 'No', c.stays, c.events, c.spent, c.lastVisit || ''])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = `naf-club-customers-${TODAY}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`${list.length} customers exported`);
  }
  async function custDetail(id) {
    let c;
    try { c = await DB.customer(id); } catch (e) { return toast(friendly(e), true); }
    openModal(c.name, `<form class="form" id="fCust" novalidate>
        <div class="full"><label for="cN">Name</label><input id="cN" value="${esc(c.name)}"></div>
        <div><label for="cP">Phone</label><input id="cP" type="tel" value="${esc(c.phone)}"></div>
        <div><label for="cE">Email</label><input id="cE" type="email" value="${esc(c.email)}"></div>
        <div class="full"><label for="cNo">Notes</label><textarea id="cNo" rows="2" placeholder="Preferences, company, birthday…">${esc(c.notes)}</textarea></div>
        ${c.category ? `<div class="full"><p class="small">Category: <b>${esc(c.category)}</b>${c.org ? ' · ' + esc(c.org) : ''}${c.serviceNo ? ' · ' + esc(c.serviceNo) : ''}${c.verifiedAt ? ` · verified by ${esc(who(c.verifiedBy) || 'staff')} ${when(c.verifiedAt)}` : ''}
          ${EXT && LIVE ? ` <button type="button" class="linkbtn" id="cVer">${c.category === 'Regular' ? 'Set category / verify ID' : 'Update verification'}</button>${c.hasIdPhoto ? ' <button type="button" class="linkbtn" id="cPhoto">View ID photo</button>' : ''}` : ''}</p></div>` : ''}
        <div class="full"><label class="small" style="display:flex;gap:8px;align-items:center;text-transform:none;letter-spacing:0"><input type="checkbox" id="cM"${c.marketing ? ' checked' : ''} style="width:auto"> Happy to receive promotions by SMS or email</label></div>
        <div class="full"><p class="small">${c.stays} stay${c.stays === 1 ? '' : 's'} · ${c.events} event${c.events === 1 ? '' : 's'} · ${naira(c.spent)} paid · customer since ${fmtD(c.createdAt.slice(0, 10))}</p>
          <div class="rowlist" style="margin-top:8px">${[
            ...c.stayList.map(r => `<div class="ri"><div class="grow"><b>${rc(r)} · ${esc((typeById(r.typeId) || {}).name || 'Room')}</b><small>${fmtD(r.checkIn)} → ${fmtD(r.checkOut)} · ${STATUS_RES[r.status]}</small></div><span class="amt">${naira(r.amount)}</span></div>`),
            ...c.eventList.map(k => `<div class="ri"><div class="grow"><b>C-${k.id} · ${esc(k.venue || 'Conference hall')}</b><small>${fmtD(k.date)} · ${STATUS_CONF[k.status]}</small></div><span class="amt">${naira(k.amount)}</span></div>`),
          ].join('') || '<p class="empty">No bookings yet.</p>'}</div><p class="err" id="cErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Close</button><button class="btn primary">Save changes</button></div></form>`, () => {
      $('cVer') && $('cVer').addEventListener('click', () => EXT.fn.verifyId(c.id, c.category === 'Regular' ? 'Military' : c.category, () => custDetail(c.id)));
      $('cPhoto') && $('cPhoto').addEventListener('click', () => EXT.fn.showIdPhoto(c.id, c.name));
      $('fCust').addEventListener('submit', async e => {
        e.preventDefault();
        try {
          const saved = await DB.saveCustomer({ id: c.id, name: $('cN').value.trim(), phone: $('cP').value.trim(), email: $('cE').value.trim(), notes: $('cNo').value.trim(), marketing: $('cM').checked });
          const i = (custList || []).findIndex(x => x.id === c.id); if (i >= 0) custList[i] = saved;
          closeModal(); toast(`${saved.name} saved`); drawCustomers();
        } catch (err) { $('cErr').textContent = friendly(err); }
      });
    });
  }

  /* ================= HALLS: banquet hall (parties, events) and conference hall (meetings), hired by the day ================= */
  const STATUS_CONF = { pending: 'Pending', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' };
  const HALLS = ['Banquet hall', 'Conference hall'];
  const HALL_USE = { 'Banquet hall': 'Parties, weddings, receptions and other events', 'Conference hall': 'Meetings, seminars and corporate engagements' };
  const venueOf = k => k.venue || 'Conference hall';
  let confHall = '';
  const confBal = k => Math.max(0, k.amount - (k.paid || 0));
  let confFilter = 'upcoming';
  V.conference = () => {
    const all = S.conferences || [];
    const inHall = all.filter(k => !confHall || venueOf(k) === confHall);
    const lists = { upcoming: inHall.filter(k => k.date >= TODAY && ['pending', 'confirmed'].includes(k.status)).sort((a, b) => a.date.localeCompare(b.date) || venueOf(a).localeCompare(venueOf(b))),
      past: inHall.filter(k => k.date < TODAY || ['completed', 'cancelled'].includes(k.status)).sort((a, b) => b.date.localeCompare(a.date)) };
    const list = lists[confFilter];
    return head('Front desk', 'Halls', `Two halls, each hired for the whole day: the banquet hall for parties and events, the conference hall for meetings. ${HALLS.map(h => `${h} ${naira((S.confPrices || {})[h] || 0)} a day`).join(' · ')}.`,
      `<button class="btn primary" data-do="newConf"><svg class="i"><use href="#i-plus"/></svg>New booking</button>`) + `
    <div class="toolbar"><div class="chips">${[['upcoming', 'Upcoming'], ['past', 'Past & cancelled']].map(([k, l]) => `<button class="chip${confFilter === k ? ' on' : ''}" data-cf="${k}">${l}<span>${lists[k].length}</span></button>`).join('')}</div>
      <div class="chips">${[['', 'Both halls'], ...HALLS.map(h => [h, h])].map(([k, l]) => `<button class="chip${confHall === k ? ' on' : ''}" data-ch="${k}">${l}</button>`).join('')}</div></div>
    <div class="card">${list.length ? `<div class="tbl-wrap"><table><thead><tr><th>Client</th><th>Date</th><th>Hall</th><th class="num">Guests</th><th>Total</th><th>Status</th></tr></thead>
      <tbody>${list.map(k => `<tr data-conf="${k.id}" style="cursor:pointer"><td><div class="guest"><span class="ini">${initials(k.client)}</span><div><b>${esc(k.client)}</b><small>C-${k.id} · ${esc(k.phone)}</small></div></div></td>
        <td class="num">${fmtD(k.date)}${k.date === TODAY ? '<div class="small">Today</div>' : ''}</td><td>${esc(venueOf(k))}<div class="small">${esc(k.eventType || 'Whole day')}</div></td><td class="num">${k.guests || '—'}</td>
        <td class="num">${naira(k.amount)}${k.status !== 'cancelled' && confBal(k) ? `<div class="small" style="color:var(--warn)">${k.paid ? 'Balance ' + naira(confBal(k)) : 'Not paid'}</div>` : k.amount ? '<div class="small">Paid</div>' : ''}</td>
        <td>${pill(k.status, STATUS_CONF)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="empty">${confFilter === 'upcoming' ? 'No upcoming hall bookings.' : 'Nothing here yet.'}</p>`}</div>`;
  };
  function confForm(k) {
    const isNew = !k;
    const startHall = confHall || 'Banquet hall';
    k = k || { venue: startHall, client: '', phone: '', email: '', date: TODAY, guests: '', amount: (S.confPrices || {})[startHall] || 0, status: 'confirmed', notes: '', paid: 0 };
    let priceTouched = !isNew;
    const EVENTS = { 'Banquet hall': ['Wedding', 'Reception', 'Birthday / party', 'Military function', 'Dinner', 'Other'], 'Conference hall': ['Corporate meeting', 'Conference', 'Seminar', 'Training', 'Military function', 'Other'] };
    const LAYOUTS = { 'Banquet hall': ['Banquet (round tables)', 'Theatre', 'Cocktail', 'Other'], 'Conference hall': ['Boardroom', 'Theatre', 'Classroom', 'U-shape', 'Other'] };
    openModal(isNew ? 'New hall booking' : `Edit C-${k.id}`, `<form class="form" id="fConf" novalidate>
        <div class="full"><label>Hall</label><div class="chips" id="kH">${HALLS.map(h => `<button type="button" class="chip${venueOf(k) === h ? ' on' : ''}" data-h="${h}">${h}</button>`).join('')}</div><p class="hint" id="kHu">${HALL_USE[venueOf(k)]} · hired for the whole day</p></div>
        <div class="full"><label for="kC">Client (person or organisation)</label><input id="kC" value="${esc(k.client)}"></div>
        <div><label for="kP">Phone <span style="color:var(--bad)">*</span></label><input id="kP" type="tel" value="${esc(k.phone)}" placeholder="0803 000 0000"></div>
        <div><label for="kE">Email <span class="small" style="text-transform:none;letter-spacing:0">(optional)</span></label><input id="kE" type="email" value="${esc(k.email)}"></div>
        <div><label for="kD">Date</label><input id="kD" type="date" value="${k.date}"${isNew ? ` min="${TODAY}"` : ''}></div>
        <div><label for="kG">Expected guests</label><input id="kG" type="number" min="0" step="1" value="${k.guests || ''}" inputmode="numeric"></div>
        <div><label for="kT">Event type</label><select id="kT"></select></div>
        <div><label for="kL">Layout</label><select id="kL"></select></div>
        <div class="full"><label for="kQ">Equipment &amp; requirements</label><input id="kQ" value="${esc(k.equipment || '')}" placeholder="Projector, PA system, stage, catering…"></div>
        <div><label for="kA">${role === 'Manager' ? 'Agreed price (₦)' : 'Quoted price (₦)'}</label><input id="kA" type="number" min="0" step="1000" value="${k.amount}" inputmode="numeric"></div>
        <div><label for="kSt">Status</label><select id="kSt">${opt(['Pending', 'Confirmed'], STATUS_CONF[k.status] || 'Confirmed')}</select></div>
        <div class="full"><label for="kN">Notes</label><textarea id="kN" rows="2" placeholder="Negotiation notes, contact on the day…">${esc(k.notes)}</textarea>
          ${role === 'Manager' ? '' : `<p class="hint">The price is negotiated. A manager approves the agreed price; the booking is confirmed once it is approved and the ${POL().banquetDeposit}% deposit is paid.</p>`}</div>
        ${k.paid ? `<div class="full"><p class="hint">Already paid ${naira(k.paid)}.</p></div>` : ''}
        <div><label for="kPay">Payment now</label><select id="kPay"><option value="none">No payment yet</option><option value="half">Half (50%)</option><option value="full">${k.paid ? 'Full balance' : 'Full amount'}</option><option value="other">Other amount (advance)</option></select></div>
        <div><label for="kPm">Payment method</label><select id="kPm" disabled>${opt(METHODS, 'Transfer')}</select></div>
        <div class="full" id="kPaBox" hidden><label for="kPa">Amount paid now (₦)</label><input id="kPa" type="number" min="1" step="100" inputmode="numeric"></div>
        <div class="full"><p class="hint" id="kBal"></p><p class="err" id="kErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${isNew ? 'Create booking' : 'Save changes'}</button></div></form>`, () => {
      const due = () => Math.max(0, (+$('kA').value || 0) - (k.paid || 0));
      const payNow = () => { const v = $('kPay').value, d = due(); return v === 'half' ? Math.round(d / 2) : v === 'full' ? d : v === 'other' ? Math.max(0, +$('kPa').value || 0) : 0; };
      const upd = () => { const v = $('kPay').value; $('kPm').disabled = v === 'none'; $('kPaBox').hidden = v !== 'other';
        $('kBal').textContent = v === 'none' ? '' : `Paying ${naira(payNow())} now · balance after this ${naira(Math.max(0, due() - payNow()))}`; };
      $('kA').addEventListener('input', () => { priceTouched = true; upd(); });
      let venue = venueOf(k);
      const fill = (sel, list, cur) => { $(sel).innerHTML = opt([...new Set([...list, ...(cur && !list.includes(cur) ? [cur] : [])])], cur && cur !== '' ? cur : list[0]); };
      const setHall = (h, keep) => { venue = h; $$('#kH [data-h]').forEach(b => b.classList.toggle('on', b.dataset.h === h)); $('kHu').textContent = `${HALL_USE[h]} · hired for the whole day`;
        fill('kT', EVENTS[h], keep ? k.eventType : ''); fill('kL', LAYOUTS[h], keep ? k.layout : ''); if (!priceTouched) $('kA').value = (S.confPrices || {})[h] || 0; upd(); };
      $('kH').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b) setHall(b.dataset.h, false); });
      setHall(venue, true);
      ['kPay', 'kPa'].forEach(id => $(id).addEventListener('input', upd)); upd();
      $('fConf').addEventListener('submit', async e => {
        e.preventDefault();
        const client = $('kC').value.trim(), em = $('kE').value.trim();
        if (!client) return ($('kErr').textContent = 'Enter the client name.');
        if ($('kP').value.replace(/\D/g, '').length < 7) return ($('kErr').textContent = "Enter the client's phone number.");
        if (em && !/^\S+@\S+\.\S+$/.test(em)) return ($('kErr').textContent = 'That email address does not look right.');
        if (!$('kD').value) return ($('kErr').textContent = 'Choose a date.');
        const data = { ...k, venue, client, phone: $('kP').value.trim(), email: em, date: $('kD').value, session: 'Full day', guests: +$('kG').value || 0,
          amount: +$('kA').value || 0, status: $('kSt').value === 'Pending' ? 'pending' : 'confirmed', notes: $('kN').value.trim(),
          eventType: $('kT').value, layout: $('kL').value, equipment: $('kQ').value.trim() };
        delete data.payment;
        if ($('kPay').value !== 'none') {
          const amt = payNow();
          if (!(amt > 0)) return ($('kErr').textContent = 'Enter the amount being paid now.');
          if (amt > due() + 0.5) return ($('kErr').textContent = `That is more than the ${naira(due())} still to pay.`);
          data.payment = { amount: amt, method: $('kPm').value };
        }
        const btn = e.submitter; btn && (btn.disabled = true);
        let saved;
        try { saved = await DB.saveConference(data); }
        catch (err) { btn && (btn.disabled = false); return ($('kErr').textContent = friendly(err)); }
        if (saved.payment) { saved.payment.ref = 'C-' + saved.id; S.payments.unshift(saved.payment); }
        delete saved.payment;
        const i = S.conferences.findIndex(x => x.id === saved.id); i >= 0 ? (S.conferences[i] = saved) : S.conferences.unshift(saved);
        closeModal(); render();
        toast((isNew ? `${venueOf(saved)} booked: C-${saved.id}, ${fmtD(saved.date)}` : `C-${saved.id} updated`) + (data.payment ? ` · ${naira(data.payment.amount)} received by ${data.payment.method}` : ''));
      });
    });
  }
  function confDetail(id) {
    const k = (S.conferences || []).find(x => x.id === +id); if (!k) return;
    const bal = confBal(k), pays = S.payments.filter(p => p.conferenceId === k.id);
    const setStatus = async st => {
      closeModal();
      await act(async () => { Object.assign(k, await DB.saveConference({ ...k, status: st })); }, `C-${k.id} ${STATUS_CONF[st].toLowerCase()}`);
    };
    openModal(`C-${k.id} · ${k.client}`, `<dl class="dl">
        <dt>Status</dt><dd>${pill(k.status, STATUS_CONF)}</dd>
        <dt>Phone</dt><dd>${esc(k.phone)}${k.email ? ' · ' + esc(k.email) : ''}</dd>
        <dt>Hall</dt><dd>${esc(venueOf(k))}</dd>
        <dt>When</dt><dd>${fmtLong(k.date)} · ${k.session && k.session !== 'Full day' ? esc(k.session) + ' (older booking)' : 'whole day'}</dd>
        <dt>Event</dt><dd>${esc(k.eventType || '—')}${k.layout ? ' · ' + esc(k.layout) : ''} · ${k.guests || '—'} guests${k.equipment ? `<div class="small">${esc(k.equipment)}</div>` : ''}</dd>
        <dt>Price</dt><dd class="num">${naira(k.amount)} ${k.priceStatus === 'quote' ? '<span class="pill st-pending">Quote · awaiting manager approval</span>' : k.approvedBy ? `<span class="small">· approved by ${esc(who(k.approvedBy) || 'manager')}${k.approvedAt ? ' ' + when(k.approvedAt) : ''}</span>` : ''}</dd>
        <dt>Paid</dt><dd class="num">${naira(k.paid)}</dd>
        <dt>Balance</dt><dd class="num"><b${bal ? ' style="color:var(--warn)"' : ''}>${bal ? naira(bal) : 'Fully paid'}</b></dd>
        ${k.notes ? `<dt>Notes</dt><dd>${esc(k.notes)}</dd>` : ''}
        <dt>Activity</dt><dd class="small">${[`Booked${who(k.createdBy) ? ' by <b>' + esc(who(k.createdBy)) + '</b>' : ''} · ${when(k.createdAt)}`,
          ...pays.map(p => `${naira(p.amount)} ${esc(p.method)} received by <b>${esc(who(p.createdBy) || 'staff')}</b> · ${p.date === TODAY ? 'today' : fmtD(p.date)}${p.time ? ' ' + p.time : ''}`)].join('<br>')}</dd>
      </dl>
      <div class="m-foot">
        ${['pending', 'confirmed'].includes(k.status) ? '<button class="btn ghost left" id="kEdit">Edit</button>' : ''}
        ${EXT && LIVE ? '<button class="btn line" id="kPro">Pro forma invoice</button>' : ''}
        ${EXT && LIVE && role === 'Manager' && k.priceStatus === 'quote' ? '<button class="btn primary" id="kAppr">Approve price</button>' : ''}
        ${k.status !== 'cancelled' && bal > 0 ? '<button class="btn line" id="kPayB">Record payment</button>' : ''}
        ${k.status === 'pending' && (role === 'Manager' || k.priceStatus !== 'quote') ? '<button class="btn primary" data-ks="confirmed">Confirm</button>' : ''}
        ${['pending', 'confirmed'].includes(k.status) ? '<button class="btn danger" data-ks="cancelled">Cancel booking</button>' : ''}
        ${k.status === 'confirmed' && k.date <= TODAY ? '<button class="btn primary" data-ks="completed">Mark held</button>' : ''}
      </div>`, b => {
      $$('[data-ks]', b).forEach(x => x.addEventListener('click', () => { if (x.dataset.ks === 'cancelled' && !confirm(`Cancel C-${k.id} for ${k.client}?`)) return; setStatus(x.dataset.ks); }));
      $('kEdit') && $('kEdit').addEventListener('click', () => confForm(k));
      $('kPro') && $('kPro').addEventListener('click', () => EXT.fn.proforma(k));
      $('kAppr') && $('kAppr').addEventListener('click', () => EXT.fn.approvePrice(k));
      $('kPayB') && $('kPayB').addEventListener('click', () => payForm({ guest: k.client, conferenceId: k.id, dept: 'Conference', amount: bal }));
    });
  }

  /* ================= PRICES (manager) ================= */
  V.prices = () => {
    const tabs = menuTabs(), mine = S.menu.filter(m => menuKey(m) === menuTab), cats = [...new Set(mine.map(m => m.cat))];
    const upd = t => t.updatedAt ? fmtLong(iso(new Date(t.updatedAt))) : '—';
    return head('Management', 'Prices', 'Room rates and menu prices used across the portal. Rates switched to <b>On website</b> appear on the public Rooms page.') + `
    <div class="card"><div class="ch"><div><h3>Room rates</h3><p>Per night, in naira. New reservations use the current rate; existing bookings keep theirs.</p></div></div>
      <div class="tbl-wrap"><table class="edit"><thead><tr><th>Room type</th><th>Rooms</th><th>Nightly rate (₦)</th><th>Max guests</th><th>On website</th><th>Last updated</th><th></th></tr></thead>
      <tbody>${S.types.map(t => `<tr data-type="${t.id}">
        <td><b>${esc(t.name)}</b><div class="small">Floor ${t.floor}</div></td>
        <td class="num">${S.rooms.filter(r => r.typeId === t.id).length}</td>
        <td><input class="inp num" type="number" min="0" step="500" value="${t.rate}" aria-label="${esc(t.name)} nightly rate" data-f="rate"></td>
        <td><select class="inp" data-f="maxGuests" aria-label="${esc(t.name)} most guests" style="width:72px">${opt(['1', '2', '3', '4', '5', '6'], String(t.maxGuests || 2))}</select></td>
        <td><button class="sw" role="switch" aria-checked="${t.published}" aria-label="Show ${esc(t.name)} rate on website" data-f="published"></button></td>
        <td class="small">${upd(t)}</td>
        <td style="text-align:right"><button class="btn primary sm" data-save-type="${t.id}" disabled>Save</button></td></tr>`).join('')}</tbody></table></div></div>

    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Halls</h3><p>Price per day, in naira. New hall bookings start at these prices; the agreed price can differ.</p></div></div>
      <form id="fConfP" class="tbl-wrap"><table class="edit"><thead><tr>${Object.keys(S.confPrices || {}).map(k => `<th>${k}</th>`).join('')}<th></th></tr></thead>
      <tbody><tr>${Object.entries(S.confPrices || {}).map(([k, v]) => `<td><input class="inp num" type="number" min="0" step="1000" value="${v}" name="${k}" aria-label="${k} price"></td>`).join('')}
      <td style="text-align:right"><button class="btn primary sm">Save</button></td></tr></tbody></table></form></div>

    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Menus</h3><p>Each bar and lounge has its own price list. Pick a menu, then edit a name, category or price, or switch an item off when it's sold out.</p></div>
      <button class="btn primary sm" data-do="newDish"><svg class="i"><use href="#i-plus"/></svg>Add item</button></div>
      <div>${tabs}${mine.length > 12 ? filterBar('price', cats, 'Find an item') : ''}</div>
      ${mine.length ? `<div class="tbl-wrap"><table class="edit"><thead><tr><th>Item</th><th>Category</th><th>Price (₦)</th>${menuTab === NOBAR ? '<th>Menu</th>' : ''}<th>Available</th><th></th></tr></thead>
      <tbody id="priceRows">${mine.map(m => `<tr data-dish="${m.id}" data-n="${esc((m.name + ' ' + m.cat).toLowerCase())}" data-c="${esc(m.cat)}">
        <td><input class="inp" value="${esc(m.name)}" aria-label="Item name" data-f="name" style="min-width:170px">${m.priceFrom ? '<div class="small">Price is “and above”</div>' : ''}</td>
        <td><input class="inp" value="${esc(m.cat)}" list="catList" aria-label="Category" data-f="cat" style="width:150px"></td>
        <td><input class="inp num" type="number" min="0" step="100" value="${m.price}" aria-label="${esc(m.name)} price" data-f="price" style="width:110px"></td>
        ${menuTab === NOBAR ? `<td><select class="inp" data-f="menu" aria-label="Menu" style="width:150px">${opt([NOBAR, ...menusFor('Manager')], NOBAR)}</select></td>` : ''}
        <td><button class="sw" role="switch" aria-checked="${m.available}" aria-label="${esc(m.name)} available" data-f="available"></button></td>
        <td style="text-align:right;white-space:nowrap"><button class="btn primary sm" data-save-dish="${m.id}" disabled>Save</button> <button class="btn danger sm" data-del-dish="${m.id}" aria-label="Delete ${esc(m.name)}">Delete</button></td></tr>`).join('')}</tbody></table>
      <datalist id="catList">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div><p class="empty" id="priceNone" hidden>Nothing matches.</p>` : `<p class="empty">Nothing on the ${esc(menuTab)} list yet. Press Add item.</p>`}</div>

    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Price changes</h3><p>Who changed what, most recent first</p></div></div><div id="priceLog"><p class="empty">Loading…</p></div></div>`;
  };
  AFTER.prices = async () => {
    wireFilter('price', 'priceRows', 'priceNone', true);
    const f = $('fConfP');
    f && f.addEventListener('submit', e => {
      e.preventDefault();
      const v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, +x]));
      if (Object.values(v).some(x => !(x >= 0))) return toast('Enter a price for each hall', true);
      act(async () => { S.confPrices = await DB.saveConfPrices(v); }, 'Hall prices saved');
    });
    const log = await DB.priceLog().catch(() => []); const el = $('priceLog'); if (!el) return;
    el.innerHTML = log.length ? `<div class="rowlist">${log.map(l => `<div class="ri"><div class="grow"><b>${esc(l.item)}</b><small>${esc(l.kind)} · ${esc(l.by)} · ${fmtLong(iso(new Date(l.at)))}</small></div>
      <span class="small num">${naira(l.old)} →</span><span class="amt">${naira(l.new)}</span></div>`).join('')}</div>` : '<p class="empty">No price changes yet.</p>';
  };
  const rowVals = tr => {
    const o = {}; $$('[data-f]', tr).forEach(x => o[x.dataset.f] = x.classList.contains('sw') ? x.getAttribute('aria-checked') === 'true' : x.value);
    return o;
  };
  function dishForm() {
    const cats = [...new Set(S.menu.filter(m => menuKey(m) === menuTab).map(m => m.cat))];
    openModal('Add a menu item', `<form class="form" id="fDish" novalidate>
      <div class="full"><label for="dN">Item name</label><input id="dN" required></div>
      <div><label for="dC">Category</label><input id="dC" list="catList2" value="${esc(cats[0] || 'Mains')}"><datalist id="catList2">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div><label for="dP">Price (₦)</label><input id="dP" type="number" min="0" step="100" inputmode="numeric"></div>
      <div><label for="dO">Menu</label><select id="dO">${opt(menusFor('Manager'), menuTab)}</select></div>
      <div class="full"><p class="err" id="dErr"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Add to menu</button></div></form>`, () => {
      $('fDish').addEventListener('submit', async e => {
        e.preventDefault();
        const name = $('dN').value.trim(), cat = $('dC').value.trim() || 'Mains', price = +$('dP').value;
        if (!name) return ($('dErr').textContent = 'Give the dish a name.');
        if (!($('dP').value !== '' && price >= 0)) return ($('dErr').textContent = 'Enter a price.');
        const to = menuFields($('dO').value);
        closeModal();
        await act(async () => { S.menu.push(await DB.saveMenuItem({ name, cat, price, available: true, ...to })); }, `${name} added to the ${to.area || to.outlet} menu`);
      });
    });
  }

  /* ================= STAFF (manager) ================= */
  V.staff = () => head('Management', 'Staff', LIVE
    ? 'Add staff yourself, or approve people who pressed Request access: choose a role and switch them on. Changes save straight away; switching someone off signs them out.'
    : 'In the live portal, staff request access with their email and a manager approves them here. (Demo list.)',
    DB.addStaff ? `<button class="btn primary" data-do="newStaff"><svg class="i"><use href="#i-plus"/></svg>Add staff</button>` : '') +
    `<div class="card"><div id="staffList"><p class="empty">Loading…</p></div></div>` +
    (DB.getSettings ? `<div class="card" style="margin-top:20px"><div class="ch"><div><h3>Website assistant</h3>
      <p>The chat on the website uses Google Gemini. Paste a key from aistudio.google.com (Get API key). It is stored on the server and never shown again.</p></div></div>
      <form id="fAI" class="g-fields" style="max-width:520px" autocomplete="off"><p class="small" id="aiState">Checking…</p>
        <label for="aiKey">New Gemini API key</label><input id="aiKey" class="inp" type="password" autocomplete="new-password" spellcheck="false" placeholder="Leave empty to keep the current key">
        <div class="row-acts" style="justify-content:flex-start;margin-top:12px"><button class="btn primary sm" type="submit">Save key</button></div></form></div>` : '');
  let staffCache = null, aiCache = null;
  AFTER.staff = async () => {
    if (staffCache && $('staffList')) $('staffList').innerHTML = staffCache;   // show the last list at once, then refresh it
    let list = [];
    try { list = await DB.listStaff(); } catch (e) { toast(friendly(e), true); }
    const el = $('staffList'); if (!el) return;
    const html = list.length ? `<div class="tbl-wrap"><table class="edit"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Access</th><th></th></tr></thead><tbody>${list.map(s => `
      <tr data-staff="${esc(s.userId)}"><td><b>${esc(s.name || '—')}</b>${s.role ? '' : '<div class="small" style="color:var(--warn)">Waiting for approval</div>'}</td><td class="small">${esc(s.email)}</td>
        <td><select class="inp" data-f="role" aria-label="Role">${['', 'Front desk', 'Restaurant', 'Bar', 'Housekeeping', 'Supply officer', 'Accounts', 'Manager'].map(r => `<option value="${r}"${(s.role || '') === r ? ' selected' : ''}>${r === 'Restaurant' ? 'Restaurant & kitchen' : r || '— Choose —'}</option>`).join('')}</select></td>
        <td><button class="sw" role="switch" aria-checked="${s.active}" aria-label="Portal access for ${esc(s.email)}" data-f="active"></button></td>
        <td style="text-align:right">${DB.setStaffPassword ? `<button class="btn line sm" data-pw="${esc(s.userId)}" data-pw-name="${esc(s.name || s.email)}">Set password</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">No staff accounts yet.</p>';
    if (html !== staffCache) { el.innerHTML = html; staffCache = html; }
    if (!DB.getSettings || !$('fAI')) return;
    if (aiCache) $('aiState').innerHTML = aiCache;
    const showAI = st => { aiCache = $('aiState').innerHTML = st.geminiKeySet ? `Key saved (ending <b>${esc(st.geminiKeyEnd)}</b>). Visitors get ${st.chatLimit} questions a day.` : '<b style="color:var(--warn)">No key saved: the chat assistant cannot answer questions.</b>'; };
    DB.getSettings().then(showAI).catch(e => { $('aiState').textContent = friendly(e); });
    $('fAI').addEventListener('submit', async e => {
      e.preventDefault(); const k = $('aiKey').value.trim();
      if (!k) return toast('Paste the new key first', true);
      try { showAI(await DB.saveSettings({ geminiKey: k })); $('aiKey').value = ''; toast('Gemini key saved'); } catch (err) { toast(friendly(err), true); }
    });
  };

  async function saveStaffRow(tr, src) {
    const v = rowVals(tr), id = tr.dataset.staff, sw = tr.querySelector('[data-f="active"]');
    const undo = () => { if (src === sw) sw.setAttribute('aria-checked', String(!v.active)); };
    if (v.active && !v.role) { undo(); return toast('Choose a role first, then switch access on', true); }
    if (me && me.userId === id && (!v.active || v.role !== 'Manager')) { undo(); if (src.tagName === 'SELECT') src.value = 'Manager'; return toast("You can't remove your own manager access", true); }
    try { await DB.saveStaff({ userId: id, role: v.role || null, active: v.active }); toast(v.active ? `Access on${v.role ? ' as ' + v.role : ''}` : 'Access switched off'); }
    catch (e) { undo(); toast(friendly(e), true); }
    if (src === sw || !v.role) render();   // refresh the "waiting for approval" note
  }
  const tempPw = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', a = crypto.getRandomValues(new Uint32Array(10)); return [...a].map(x => c[x % c.length]).join(''); };
  function staffForm() {
    openModal('Add staff', `<form class="form" id="fStaff" novalidate autocomplete="off">
        <div class="full"><label for="sN">Full name</label><input id="sN" autocomplete="off"></div>
        <div class="full"><label for="sE">Email (they sign in with this)</label><input id="sE" type="email" autocomplete="off"></div>
        <div><label for="sR">Role</label><select id="sR">${['Front desk', 'Restaurant', 'Bar', 'Housekeeping', 'Supply officer', 'Accounts', 'Manager'].map(r => `<option value="${r}">${r === 'Restaurant' ? 'Restaurant & kitchen' : r}</option>`).join('')}</select></div>
        <div><label for="sP">Temporary password</label><input id="sP" value="${tempPw()}" autocomplete="new-password" spellcheck="false"></div>
        <div class="full"><p class="hint">Give them the email and password in person. They can start using the portal straight away.</p><p class="err" id="sErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Add staff</button></div></form>`, () => {
      $('sN').focus();
      $('fStaff').addEventListener('submit', async e => {
        e.preventDefault();
        const name = $('sN').value.trim(), email = $('sE').value.trim().toLowerCase(), pw = $('sP').value;
        if (!name) return ($('sErr').textContent = 'Enter their name.');
        if (!/^\S+@\S+\.\S+$/.test(email)) return ($('sErr').textContent = 'Enter a valid email address.');
        if (pw.length < 8) return ($('sErr').textContent = 'The password needs at least 8 characters.');
        const btn = e.submitter; btn && (btn.disabled = true);
        try { await DB.addStaff({ name, email, role: $('sR').value, password: pw }); }
        catch (err) { btn && (btn.disabled = false); return ($('sErr').textContent = friendly(err)); }
        openModal('Staff added', `<p>${esc(name)} can now sign in as <b>${esc($('sR').value)}</b>.</p>
          <dl class="dl" style="margin-top:14px"><dt>Email</dt><dd>${esc(email)}</dd><dt>Password</dt><dd><code>${esc(pw)}</code></dd></dl>
          <p class="hint" style="margin-top:12px">Write this down now: the password is not shown again. You can set a new one from the Staff list any time.</p>
          <div class="m-foot"><button class="btn primary" data-close>Done</button></div>`);
        render();
      });
    });
  }
  function pwForm(id, name) {
    openModal(`Set password · ${name}`, `<form class="form" id="fPw" novalidate autocomplete="off">
        <div class="full"><label for="pwN">New password</label><input id="pwN" value="${tempPw()}" autocomplete="new-password" spellcheck="false"></div>
        <div class="full"><p class="hint">They will be signed out and must use this password next time. Give it to them in person.</p><p class="err" id="pwErr"></p></div>
        <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Set password</button></div></form>`, () => {
      $('fPw').addEventListener('submit', async e => {
        e.preventDefault(); const pw = $('pwN').value;
        if (pw.length < 8) return ($('pwErr').textContent = 'Use at least 8 characters.');
        try { await DB.setStaffPassword(id, pw); } catch (err) { return ($('pwErr').textContent = friendly(err)); }
        closeModal(); toast(`New password set for ${name}`);
      });
    });
  }

  /* ================= REPORTS (manager) ================= */
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const nowD = new Date();
  const rep = { kind: 'month', y: nowD.getFullYear(), m: nowD.getMonth(), q: Math.floor(nowD.getMonth() / 3) + 1, h: nowD.getMonth() < 6 ? 1 : 2,
    wk: TODAY, from: addDays(TODAY, -29), to: TODAY, ledger: true };
  const monday = s => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
  const ymd = (y, m, d) => iso(new Date(y, m, d));
  function period(r = rep) {
    let from, to, label, prev;
    if (r.kind === 'week') { from = monday(r.wk); to = addDays(from, 6); label = `Week of ${fmtLong(from)}`; prev = [addDays(from, -7), addDays(from, -1)]; }
    else if (r.kind === 'month') { from = ymd(r.y, r.m, 1); to = ymd(r.y, r.m + 1, 0); label = `${MONTHS[r.m]} ${r.y}`; prev = [ymd(r.y, r.m - 1, 1), ymd(r.y, r.m, 0)]; }
    else if (r.kind === 'quarter') { const m0 = (r.q - 1) * 3; from = ymd(r.y, m0, 1); to = ymd(r.y, m0 + 3, 0); label = `Q${r.q} ${r.y} (${MONTHS[m0].slice(0, 3)}–${MONTHS[m0 + 2].slice(0, 3)})`; prev = [ymd(r.y, m0 - 3, 1), ymd(r.y, m0, 0)]; }
    else if (r.kind === 'half') { const m0 = r.h === 1 ? 0 : 6; from = ymd(r.y, m0, 1); to = ymd(r.y, m0 + 6, 0); label = `${r.h === 1 ? 'First' : 'Second'} half ${r.y} (${r.h === 1 ? 'Jan–Jun' : 'Jul–Dec'})`; prev = [ymd(r.y, m0 - 6, 1), ymd(r.y, m0, 0)]; }
    else if (r.kind === 'year') { from = ymd(r.y, 0, 1); to = ymd(r.y, 11, 31); label = `Year ${r.y}`; prev = [ymd(r.y - 1, 0, 1), ymd(r.y - 1, 11, 31)]; }
    else { from = r.from <= r.to ? r.from : r.to; to = r.from <= r.to ? r.to : r.from; label = `${fmtLong(from)} – ${fmtLong(to)}`; const len = nights(from, to) + 1; prev = [addDays(from, -len), addDays(from, -1)]; }
    const toDate = to > TODAY && from <= TODAY;
    return { from, to, label: label + (toDate ? ' (to date)' : ''), prevFrom: prev[0], prevTo: prev[1], file: `${from}_to_${to}` };
  }
  function stepPeriod(dir) {
    const r = rep;
    if (r.kind === 'week') r.wk = addDays(monday(r.wk), 7 * dir);
    else if (r.kind === 'month') { const d = new Date(r.y, r.m + dir, 1); r.y = d.getFullYear(); r.m = d.getMonth(); }
    else if (r.kind === 'quarter') { let q = r.q + dir; if (q < 1) { q = 4; r.y--; } if (q > 4) { q = 1; r.y++; } r.q = q; }
    else if (r.kind === 'half') { let h = r.h + dir; if (h < 1) { h = 2; r.y--; } if (h > 2) { h = 1; r.y++; } r.h = h; }
    else if (r.kind === 'year') r.y += dir;
    else { const len = nights(r.from, r.to) + 1; r.from = addDays(r.from, len * dir); r.to = addDays(r.to, len * dir); }
  }
  const years = () => { const out = []; for (let y = nowD.getFullYear(); y >= 2024; y--) out.push(y); return out; };

  V.reports = () => {
    const r = rep, ys = years().map(y => `<option${y === r.y ? ' selected' : ''}>${y}</option>`).join('');
    const pick = {
      week: `<label>Any day in the week<input type="date" class="inp" id="rpWk" value="${r.wk}" max="${TODAY}"></label>`,
      month: `<label>Month<select class="inp" id="rpM">${MONTHS.map((m, i) => `<option value="${i}"${i === r.m ? ' selected' : ''}>${m}</option>`).join('')}</select></label><label>Year<select class="inp" id="rpY">${ys}</select></label>`,
      quarter: `<label>Quarter<select class="inp" id="rpQ">${[1, 2, 3, 4].map(q => `<option value="${q}"${q === r.q ? ' selected' : ''}>Q${q} · ${MONTHS[(q - 1) * 3].slice(0, 3)}–${MONTHS[(q - 1) * 3 + 2].slice(0, 3)}</option>`).join('')}</select></label><label>Year<select class="inp" id="rpY">${ys}</select></label>`,
      half: `<label>Half<select class="inp" id="rpH"><option value="1"${r.h === 1 ? ' selected' : ''}>First half · Jan–Jun</option><option value="2"${r.h === 2 ? ' selected' : ''}>Second half · Jul–Dec</option></select></label><label>Year<select class="inp" id="rpY">${ys}</select></label>`,
      year: `<label>Year<select class="inp" id="rpY">${ys}</select></label>`,
      custom: `<label>From<input type="date" class="inp" id="rpF" value="${r.from}"></label><label>To<input type="date" class="inp" id="rpT" value="${r.to}"></label>`,
    }[r.kind];
    const kinds = [['week', 'Weekly'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['half', 'Half-yearly'], ['year', 'Yearly'], ['custom', 'Custom']];
    return head('Management', 'Reports', 'Revenue for the whole club, the hotel and the restaurant, for any period. Download any report as a PDF.') + `
    <div class="card rep-ctrl">
      <div class="seg" role="tablist" aria-label="Report period">${kinds.map(([k, l]) => `<button role="tab" aria-selected="${r.kind === k}" class="${r.kind === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
      <div class="rep-row">
        <div class="rep-pick"><button class="btn line sm" data-step="-1" aria-label="Previous period">←</button>${pick}<button class="btn line sm" data-step="1" aria-label="Next period">→</button></div>
        <div class="rep-acts">
          <label class="chk"><input type="checkbox" id="rpLedger" ${r.ledger ? 'checked' : ''}> Include every payment</label>
          <button class="btn line" id="rpCsv"><svg class="i"><use href="#i-list"/></svg>CSV</button>
          <button class="btn primary" id="rpPdf"><svg class="i"><use href="#i-down"/></svg>Download PDF</button>
        </div>
      </div>
      <p class="rep-label" id="rpLabel">${esc(period().label)}</p>
    </div>
    <div id="repBody"><p class="empty">Loading report…</p></div>`;
  };

  let lastReport = null;
  function crunch(data, prevData, P) {
    const pay = data.payments, isH = p => HOTEL_DEPTS.includes(p.dept), isR = p => ['Restaurant', 'Bar'].includes(p.dept);
    const t = { total: sum(pay), hotel: sum(pay.filter(isH)), rest: sum(pay.filter(isR)), count: pay.length };
    const pp = prevData.payments, prev = { total: sum(pp), hotel: sum(pp.filter(isH)), rest: sum(pp.filter(isR)), count: pp.length };
    const byDept = ['Accommodation', 'Conference', 'Other', 'Restaurant', 'Bar'].map(d => [d, sum(pay.filter(p => p.dept === d))]).filter(x => x[1]);
    const byMethod = ['Transfer', 'POS', 'Cash'].map(m => [m, sum(pay.filter(p => p.method === m)), sum(pay.filter(p => p.method === m && isH(p))), sum(pay.filter(p => p.method === m && isR(p)))]).filter(x => x[1]);
    // time series: by day up to a month, by week up to ~6 months, otherwise by month
    const days = nights(P.from, P.to) + 1, unit = days <= 31 ? 'day' : days <= 190 ? 'week' : 'month';
    const key = d => unit === 'day' ? d : unit === 'week' ? monday(d) : d.slice(0, 7);
    const buckets = new Map();
    for (let d = P.from; d <= P.to; d = addDays(d, 1)) { const k = key(d); if (!buckets.has(k)) buckets.set(k, { k, hotel: 0, rest: 0 }); }
    pay.forEach(p => { const b = buckets.get(key(p.date)); if (b) b[isR(p) ? 'rest' : 'hotel'] += p.amount; });
    const series = [...buckets.values()].map(b => ({ ...b, label: unit === 'day' ? fmtD(b.k) : unit === 'week' ? 'Wk ' + fmtD(b.k) : MONTHS[+b.k.slice(5) - 1].slice(0, 3) + ' ' + b.k.slice(2, 4) }));
    // hotel performance from stays that overlap the period (prorated)
    const end = addDays(P.to, 1); let nightsSold = 0, roomRev = 0; const byType = {};
    data.reservations.forEach(r => {
      const a = r.checkIn > P.from ? r.checkIn : P.from, b = r.checkOut < end ? r.checkOut : end, n = nights(a, b), tot = nights(r.checkIn, r.checkOut) || 1;
      if (n <= 0) return; const v = r.amount * n / tot; nightsSold += n; roomRev += v;
      const o = byType[r.type] = byType[r.type] || { nights: 0, value: 0, stays: 0 }; o.nights += n; o.value += v; o.stays++;
    });
    const avail = (data.roomCount || 0) * days;
    // restaurant performance
    const orders = data.orders, dish = {};
    orders.forEach(o => o.items.forEach(x => { const d = dish[x.name] = dish[x.name] || { qty: 0, value: 0 }; d.qty += x.qty; d.value += x.qty * x.price; }));
    return { P, t, prev, byDept, byMethod, series, unit, payments: [...pay].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id),
      hotelPerf: { nightsSold, occ: avail ? nightsSold / avail : 0, adr: nightsSold ? roomRev / nightsSold : 0, byType: Object.entries(byType).sort((a, b) => b[1].value - a[1].value) },
      restPerf: { orders: orders.length, avg: orders.length ? sum(orders, o => o.total || orderTotal(o)) / orders.length : 0, dishes: Object.entries(dish).sort((a, b) => b[1].value - a[1].value) } };
  }
  const delta = (a, b) => b ? Math.round((a - b) / b * 100) : null;
  const deltaHtml = (a, b) => { const d = delta(a, b); return d === null ? '<span class="small">No previous data</span>' : `<b${d < 0 ? ' style="color:var(--bad)"' : ''}>${d < 0 ? '▼' : '▲'} ${Math.abs(d)}%</b> vs previous period`; };

  AFTER.reports = async () => {
    const P = period(), body = $('repBody'); if (!body) return;
    $('rpLabel').textContent = P.label;
    body.innerHTML = '<p class="empty">Loading report…</p>';
    let R;
    try { const [d, p] = await Promise.all([DB.report(P.from, P.to), DB.report(P.prevFrom, P.prevTo)]); R = crunch(d, p, P); }
    catch (e) { body.innerHTML = `<p class="empty">Couldn't load the report: ${esc(friendly(e))}</p>`; return; }
    if (period().file !== P.file || !$('repBody')) return;   // the user moved on while this loaded
    lastReport = R;
    const max = Math.max(...R.series.map(s => s.hotel + s.rest), 1), hp = R.hotelPerf, rp = R.restPerf;
    body.innerHTML = `
    <div class="grid g4" style="margin-top:16px">
      ${kpi('Entire facility', 'i-naira', naira(R.t.total), deltaHtml(R.t.total, R.prev.total), true)}
      ${kpi('Hotel', 'i-bed', naira(R.t.hotel), deltaHtml(R.t.hotel, R.prev.hotel), true)}
      ${kpi('Restaurant', 'i-dish', naira(R.t.rest), deltaHtml(R.t.rest, R.prev.rest), true)}
      ${kpi('Payments', 'i-list', R.t.count.toLocaleString(), `Average ${naira(R.t.count ? R.t.total / R.t.count : 0)}`)}
    </div>
    <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Revenue over time</h3><p>By ${R.unit} · <span class="key k-h"></span>Hotel <span class="key k-r"></span>Restaurant</p></div></div>
      <div class="sbars${R.series.length > 16 ? ' dense' : ''}">${R.series.map(s => `<div class="sb" title="${esc(s.label)}: ${naira(s.hotel + s.rest)}"><div class="sbcol"><i class="r" style="height:${s.rest / max * 100}%"></i><i class="h" style="height:${s.hotel / max * 100}%"></i></div><span>${esc(s.label)}</span></div>`).join('')}</div></div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>By department</h3><p>Hotel = accommodation, conference and other</p></div></div>${hbars(R.byDept, naira)}</div>
      <div class="card"><div class="ch"><div><h3>By payment method</h3></div></div>${hbars(R.byMethod.map(m => [m[0], m[1]]), naira)}</div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="ch"><div><h3>Hotel performance</h3><p>From stays in this period</p></div></div>
        <div class="mini3"><div><b>${hp.nightsSold.toLocaleString()}</b><span>Room nights</span></div><div><b>${Math.round(hp.occ * 100)}%</b><span>Occupancy</span></div><div><b>${naira(hp.adr)}</b><span>Average rate</span></div></div>
        ${hp.byType.length ? `<div class="tbl-wrap" style="margin-top:14px"><table><thead><tr><th>Room type</th><th>Stays</th><th>Nights</th><th style="text-align:right">Room revenue</th></tr></thead><tbody>${hp.byType.map(([n, o]) => `<tr><td>${esc(n)}</td><td class="num">${o.stays}</td><td class="num">${o.nights}</td><td class="num" style="text-align:right">${naira(o.value)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No stays in this period.</p>'}</div>
      <div class="card"><div class="ch"><div><h3>Restaurant performance</h3><p>From paid orders in this period</p></div></div>
        <div class="mini3"><div><b>${rp.orders.toLocaleString()}</b><span>Paid orders</span></div><div><b>${naira(rp.avg)}</b><span>Average order</span></div><div><b>${rp.dishes.length}</b><span>Dishes sold</span></div></div>
        ${rp.dishes.length ? `<div class="tbl-wrap" style="margin-top:14px"><table><thead><tr><th>Dish</th><th>Qty</th><th style="text-align:right">Sales</th></tr></thead><tbody>${rp.dishes.slice(0, 8).map(([n, o]) => `<tr><td>${esc(n)}</td><td class="num">${o.qty}</td><td class="num" style="text-align:right">${naira(o.value)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No itemised orders in this period. Restaurant revenue above also includes payments recorded without an order.</p>'}</div>
    </div>`;
  };

  /* ---- PDF & CSV ---- */
  const loadScript = src => new Promise((res, rej) => { if ([...document.scripts].some(s => s.src === src)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the PDF library. Check your internet connection.')); document.head.appendChild(s); });
  const imgData = url => fetch(url).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })).catch(() => null);
  async function makePdf(R) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), M = 40, NAVY = [10, 23, 72], ROYAL = [29, 63, 176];
    const N = v => 'NGN ' + Math.round(v).toLocaleString('en-NG');      // the ₦ sign is not in the PDF base fonts
    // the PDF base fonts only cover Latin-1: swap dashes/arrows/₦ for plain equivalents everywhere
    const T = s => typeof s === 'string' ? s.replace(/[–—]/g, '-').replace(/→/g, '->').replace(/₦/g, 'NGN ').replace(/[^\x00-\xFF]/g, '') : s;
    const _text = doc.text.bind(doc); doc.text = (s, ...a) => _text(Array.isArray(s) ? s.map(T) : T(s), ...a);
    const cells = rows => rows.map(r => r.map(c => c && typeof c === 'object' ? { ...c, content: T(c.content) } : T(c)));
    const pct = (a, b) => { const d = delta(a, b); return d === null ? '—' : (d >= 0 ? '+' : '') + d + '%'; };
    // header
    doc.setFillColor(...NAVY); doc.rect(0, 0, W, 96, 'F');
    const logo = await imgData('images/naf_logo.png?v=2'); if (logo) doc.addImage(logo, 'PNG', M, 22, 50, 50);
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text('NAF Club Kaduna', M + 64, 44);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text('Revenue report', M + 64, 62);
    doc.setFontSize(9); doc.setTextColor(180, 200, 240); doc.text('16 Rabah Road, G.R.A, Kaduna', M + 64, 77);
    doc.setTextColor(...NAVY); doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(R.P.label, M, 128);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90, 100, 120);
    doc.text(`Period: ${fmtLong(R.P.from)} to ${fmtLong(R.P.to)}   ·   Compared with ${fmtLong(R.P.prevFrom)} to ${fmtLong(R.P.prevTo)}`, M, 144);
    doc.text(`Generated ${new Date().toLocaleString('en-GB')} by ${me ? (me.name || me.email) : role}${LIVE ? '' : '   ·   DEMO DATA — NOT REAL FIGURES'}`, M, 157);
    const tbl = (title, headRow, rows, opts = {}) => {
      let y = (doc.lastAutoTable ? doc.lastAutoTable.finalY : 165) + 26;
      if (y > doc.internal.pageSize.getHeight() - 120) { doc.addPage(); y = 50; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text(title, M, y);
      doc.autoTable({ startY: y + 8, head: cells([headRow]), body: cells(rows), margin: { left: M, right: M }, theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 5, lineColor: [225, 229, 238], textColor: [30, 40, 60] },
        headStyles: { fillColor: ROYAL, textColor: 255, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [246, 248, 251] }, ...opts });
    };
    const right = cols => Object.fromEntries(cols.map(c => [c, { halign: 'right' }]));
    tbl('Summary', ['', 'This period', 'Previous period', 'Change'], [
      ['Total revenue (entire facility)', N(R.t.total), N(R.prev.total), pct(R.t.total, R.prev.total)],
      ['Hotel revenue (accommodation, conference, other)', N(R.t.hotel), N(R.prev.hotel), pct(R.t.hotel, R.prev.hotel)],
      ['Restaurant revenue', N(R.t.rest), N(R.prev.rest), pct(R.t.rest, R.prev.rest)],
      ['Number of payments', R.t.count.toLocaleString(), R.prev.count.toLocaleString(), pct(R.t.count, R.prev.count)],
    ], { columnStyles: { ...right([1, 2, 3]), 0: { fontStyle: 'bold' } } });
    tbl('Revenue by department', ['Department', 'Group', 'Revenue', 'Share'], R.byDept.map(([d, v]) => [d, ['Restaurant', 'Bar'].includes(d) ? 'Food & drink' : 'Hotel', N(v), R.t.total ? Math.round(v / R.t.total * 100) + '%' : '—']), { columnStyles: right([2, 3]) });
    tbl('Revenue by payment method', ['Method', 'Hotel', 'Restaurant', 'Total'], R.byMethod.map(([m, t, h, r]) => [m, N(h), N(r), N(t)]), { columnStyles: right([1, 2, 3]) });
    tbl(`Revenue by ${R.unit}`, [R.unit[0].toUpperCase() + R.unit.slice(1), 'Hotel', 'Restaurant', 'Total'], R.series.map(s => [s.label, N(s.hotel), N(s.rest), N(s.hotel + s.rest)]), { columnStyles: right([1, 2, 3]) });
    const hp = R.hotelPerf;
    tbl('Hotel performance', ['Room type', 'Stays', 'Room nights', 'Room revenue'], [
      ...hp.byType.map(([n, o]) => [n, o.stays, o.nights, N(o.value)]),
      [{ content: `Occupancy ${Math.round(hp.occ * 100)}%   ·   Average rate ${N(hp.adr)}   ·   Room nights ${hp.nightsSold}`, colSpan: 4, styles: { fontStyle: 'bold' } }],
    ], { columnStyles: right([1, 2, 3]) });
    const rp = R.restPerf;
    tbl('Restaurant performance', ['Dish', 'Quantity', 'Sales'], [
      ...rp.dishes.map(([n, o]) => [n, o.qty, N(o.value)]),
      [{ content: `Paid orders ${rp.orders}   ·   Average order ${N(rp.avg)}`, colSpan: 3, styles: { fontStyle: 'bold' } }],
    ], { columnStyles: right([1, 2]) });
    if (rep.ledger) tbl(`All payments (${R.payments.length})`, ['Date', 'Ref', 'Paid by', 'Department', 'Method', 'Amount'],
      R.payments.map(p => [fmtLong(p.date), p.ref, p.guest, p.dept, p.method, N(p.amount)]), { styles: { fontSize: 7.5, cellPadding: 3.5 }, columnStyles: right([5]) });
    // footer on every page
    const pages = doc.internal.getNumberOfPages(), Hh = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140, 150, 170);
      doc.text('NAF Club Kaduna · Managed by NAFIL LTD · Confidential', M, Hh - 22);
      doc.text(`Page ${i} of ${pages}`, W - M, Hh - 22, { align: 'right' });
    }
    doc.save(`NAF-Club-revenue-${R.P.file}.pdf`);
  }
  function makeCsv(R) {
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['Date', 'Reference', 'Paid by', 'Department', 'Group', 'Method', 'Amount (NGN)'],
      ...R.payments.map(p => [p.date, p.ref, p.guest, p.dept, ['Restaurant', 'Bar'].includes(p.dept) ? 'Food & drink' : 'Hotel', p.method, p.amount])];
    const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `NAF-Club-payments-${R.P.file}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ================= EXTENSION (assets/portal-hms.js) ================= */
  if (EXT) EXT.init({
    V, AFTER, DB, LIVE, $, $$, esc, naira, fmtD, fmtLong, when, who, pill, kpi, head, opt, hbars, toast, openModal, closeModal, act, render, friendly, sum, iso, addDays, nights,
    STATUS_RES, STATUS_ROOM, METHODS, CATS, ALL_DEPTS, rc, oc, named, resById, roomByNo, occupantOf, balance, resDetail, payForm, custDetail, resForm,
    get S() { return S; }, set S(v) { S = v; }, get role() { return role; }, get me() { return me; }, get TODAY() { return TODAY; }, POL,
  });

  /* ================= ROUTER & EVENTS ================= */
  const TITLES = Object.fromEntries(Object.entries(NAV).map(([k, v]) => [k, v[0]]));
  const current = () => { const h = location.hash.slice(1), allowed = RC().views; return allowed.includes(h) ? h : allowed[0]; };
  const buildNav = () => {
    { const vs = RC().views, link = v => `<a href="#${v}" data-v="${v}"><svg class="i"><use href="#${NAV[v][1]}"/></svg>${NAV[v][0]}<em data-badge="${v}"></em></a>`;
      // long menus (manager, front desk) are grouped under small headings so nothing falls off the bottom
      $('sNav').innerHTML = vs.length < 8 ? vs.map(link).join('') : NAV_GROUPS.map(([h, list]) => { const g = list.filter(v => vs.includes(v));
        return g.length ? `<p class="s-h">${h}</p>` + g.map(link).join('') : ''; }).join('') + vs.filter(v => !NAV_GROUPS.some(([, l]) => l.includes(v))).map(link).join(''); }
    $('sRole').innerHTML = `<i></i><span><b>${esc(LIVE ? (me.name || me.email) : role)}</b>${LIVE ? esc(role) : RC().blurb + ' · demo'}</span>`;
    document.body.dataset.role = role;
  };
  // shown above every screen when the database returned errors or no rooms, so a blank page always has a reason
  const dataProblem = () => {
    const errs = S.loadErrors || [];
    if (!errs.length && S.types.length) return '';
    return `<div class="card problem" role="alert"><svg class="i"><use href="#i-alert"/></svg><div>
      <b>${errs.length ? "Some data couldn't be loaded from the database" : 'No rooms were found in the database'}</b>
      ${errs.length ? `<ul>${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`
        : `<p>The database answered, but returned no room types. Either the starting data from <code>schema.sql</code> wasn't loaded,
           or your account (${esc(me && me.email || '')}) isn't set up as active staff. A manager can check this with the
           troubleshooting query in <code>supabase/README.md</code>.</p>`}
      <button class="btn line sm" data-do="reload">Try again</button></div></div>`;
  };
  let shownView = null;
  function render() {
    if (!S) return;
    const v = current(), main = $('view');
    main.innerHTML = dataProblem() + V[v]();
    // fade in only when moving to another page, not when the same page refreshes or saves
    if (v !== shownView) { main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter'); shownView = v; }
    $('crumb').textContent = TITLES[v]; document.title = `${TITLES[v]} · Staff Portal${LIVE ? '' : ' (Demo)'} — NAF Club Kaduna`;
    $$('.s-nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
    if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
    const badge = { reservations: S.reservations.filter(r => r.status === 'pending').length, restaurant: S.orders.filter(x => ['new', 'preparing'].includes(x.status)).length };
    $$('[data-badge]').forEach(e => e.textContent = badge[e.dataset.badge] || '');
    const q = $('resQ');
    if (q) q.addEventListener('input', () => { resQuery = q.value; const pos = q.selectionStart; render(); const n = $('resQ'); n.focus(); n.setSelectionRange(pos, pos); });
    AFTER[v] && AFTER[v]();
  }
  addEventListener('hashchange', () => { document.body.classList.remove('nav-open'); render(); $('view').focus({ preventScroll: true }); scrollTo(0, 0); });

  const view = $('view');
  view.addEventListener('click', async e => {
    const t = e.target.closest('button, [data-open], [data-conf], [data-cust], [data-x]'); if (!t || t.disabled) return;
    const d = t.dataset;
    if (EXT && EXT.click(t, d, e)) return;
    if (d.void) { const o = S.orders.find(x => x.id === +d.void); return o && voidForm(o); }
    if (d.act) { e.stopPropagation(); return setResStatus(d.id, d.act); }
    if (d.do === 'newRes') return resForm();
    if (d.do === 'newOrd') return orderForm();
    if (d.do === 'newPay') return payForm();
    if (d.do === 'newDish') return dishForm();
    if (d.do === 'newRoom') return roomForm();
    if (d.do === 'newConf') return confForm();
    if (d.conf) return confDetail(d.conf);
    if (d.cust) return custDetail(+d.cust);
    if (d.cf) { confFilter = d.cf; return render(); }
    if ('ch' in d) { confHall = d.ch; return render(); }
    if (d.cp) { custPromo = d.cp === '1'; $$('[data-cp]').forEach(x => x.classList.toggle('on', x === t)); return drawCustomers(); }
    if (t.id === 'custCsv') return custCsv();
    if (d.mtab) { menuTab = d.mtab; return render(); }
    if (d.do === 'newStaff') return staffForm();
    if (d.pw) return pwForm(d.pw, d.pwName);
    if (d.go) return (location.hash = d.go);
    if (d.do === 'nextArrival') { const a = S.reservations.find(r => r.checkIn === TODAY && ['confirmed', 'pending'].includes(r.status)); return a && resDetail(a.id); }
    if (d.menu) { const m = S.menu.find(x => x.id === +d.menu); return act(async () => { Object.assign(m, await DB.saveMenuItem({ ...m, available: !m.available })); }, () => `${m.name} ${m.available ? 'back on the menu' : 'marked sold out'}`); }
    if (d.f === 'published' || d.f === 'available' || d.f === 'active') {   // switches inside editable rows
      t.setAttribute('aria-checked', t.getAttribute('aria-checked') !== 'true');
      if (t.closest('tr[data-staff]')) return saveStaffRow(t.closest('tr'), t); const s = t.closest('tr').querySelector('[data-save-type],[data-save-dish],[data-save-staff]'); if (s) s.disabled = false; return;
    }
    if (d.saveType) {
      const ty = S.types.find(x => x.id === +d.saveType), v = rowVals(t.closest('tr')), rate = +v.rate;
      if (!(v.rate !== '' && rate >= 0)) return toast('Enter a valid rate', true);
      return act(async () => { Object.assign(ty, await DB.saveType({ ...ty, rate, published: v.published, maxGuests: +v.maxGuests })); },
        () => `${ty.name}: ${naira(ty.rate)} a night${ty.published ? ', shown on the website' : ', hidden from the website'}`);
    }
    if (d.saveDish) {
      const m = S.menu.find(x => x.id === +d.saveDish), v = rowVals(t.closest('tr'));
      if (!v.name.trim()) return toast('A dish needs a name', true);
      if (v.menu === NOBAR) return toast('Choose which bar this item belongs to', true);
      if (!(v.price !== '' && +v.price >= 0)) return toast('Enter a valid price', true);
      return act(async () => { Object.assign(m, await DB.saveMenuItem({ ...m, name: v.name.trim(), cat: v.cat.trim() || 'Mains', price: +v.price, available: v.available, ...menuFields(v.menu || menuKey(m)) })); }, () => `${m.name} saved`);
    }
    if (d.delDish) {
      const m = S.menu.find(x => x.id === +d.delDish);
      return openModal(`Delete ${m.name}?`, `<p class="muted">It will be removed from the menu. Past orders and reports keep it. To hide it only for today, switch it off instead.</p>
        <div class="m-foot"><button class="btn ghost" data-close>Keep it</button><button class="btn primary" id="doDel">Delete</button></div>`, () => {
        $('doDel').addEventListener('click', async () => { closeModal(); await act(async () => { await DB.deleteMenuItem(m.id); S.menu = S.menu.filter(x => x.id !== m.id); }, `${m.name} deleted`); });
      });
    }
    if (d.saveStaff) {
      const v = rowVals(t.closest('tr'));
      if (v.active && !v.role) return toast('Choose a role before switching access on', true);
      if (LIVE && d.saveStaff && me && me.userId === d.saveStaff && (!v.active || v.role !== 'Manager')) return toast("You can't remove your own manager access", true);
      return act(async () => { await DB.saveStaff({ userId: d.saveStaff, role: v.role || null, active: v.active }); }, 'Staff access updated');
    }
    if (d.kind) { rep.kind = d.kind; return render(); }
    if (d.step) { stepPeriod(+d.step); return render(); }
    if (t.id === 'rpPdf' || t.id === 'rpCsv') {
      if (!lastReport) return toast('The report is still loading', true);
      if (t.id === 'rpCsv') return makeCsv(lastReport);
      t.disabled = true; const old = t.innerHTML; t.textContent = 'Preparing PDF…';
      try { await makePdf(lastReport); toast('PDF downloaded'); } catch (err) { toast(err.message, true); }
      t.disabled = false; t.innerHTML = old; return;
    }
    if (d.do === 'reload') { t.disabled = true; try { S = await DB.load(); } catch (err) { toast(friendly(err), true); } return render(); }
    if (d.rf) { resFilter = d.rf; return render(); }
    if (d.rmf) { roomFilter = d.rmf; return render(); }
    if (d.room) return roomDetail(d.room);
    if (d.ord) return advanceOrder(d.ord);
    if (d.open) return resDetail(d.open);
  });
  // staff rows save as soon as the role changes
  view.addEventListener('change', e => { const tr = e.target.closest('tr[data-staff]'); if (tr && e.target.dataset.f === 'role') saveStaffRow(tr, e.target); });
  // edits in price/staff tables enable that row's Save button
  view.addEventListener('input', e => { const tr = e.target.closest('tr[data-type],tr[data-dish],tr[data-staff]'); if (tr) { const s = tr.querySelector('[data-save-type],[data-save-dish],[data-save-staff]'); if (s) s.disabled = false; } });
  // report pickers
  view.addEventListener('change', e => {
    const id = e.target.id, v = e.target.value;
    const map = { rpWk: () => rep.wk = v, rpM: () => rep.m = +v, rpY: () => rep.y = +v, rpQ: () => rep.q = +v, rpH: () => rep.h = +v, rpF: () => rep.from = v, rpT: () => rep.to = v, rpLedger: () => rep.ledger = e.target.checked };
    if (map[id]) { map[id](); if (id !== 'rpLedger') AFTER.reports(); }
  });

  $('resetDemo').addEventListener('click', () => {
    openModal('Reset demo data?', `<p class="muted">This puts all reservations, rooms, prices, orders and payments back to the original sample data.</p>
      <div class="m-foot"><button class="btn ghost" data-close>Keep my changes</button><button class="btn primary" id="doReset">Reset</button></div>`, () => {
      $('doReset').addEventListener('click', async () => { closeModal(); await DB.reset(); S = await DB.load(); resFilter = 'all'; resQuery = ''; roomFilter = 'all'; render(); toast('Demo data reset'); });
    });
  });
  $('burger').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));

  /* ================= SIGN-IN & START ================= */
  const showGate = which => {
    $('app').hidden = true; $('gate').hidden = false;
    ['gateDemo', 'gateIn', 'gateUp', 'gateWait'].forEach(id => $(id).hidden = id !== which);
  };
  async function start(sess) {
    me = sess; role = sess.role;
    $('gate').hidden = true; $('app').hidden = false;
    $('view').innerHTML = '<p class="empty">Loading…</p>';
    try { S = await DB.load(); } catch (e) { toast(friendly(e), true); return; }
    $('roleName').textContent = LIVE ? (me.name || me.email) : role; $('who').title = LIVE ? 'Sign out' : 'Switch role';
    $('whoSub').textContent = LIVE ? 'Sign out' : 'Switch role'; $('av').textContent = (LIVE ? (me.name || me.email) : role)[0].toUpperCase();
    buildNav(); render();
  }
  // keep live data fresh for everyone on shift (skips while someone is typing or a dialog is open)
  if (LIVE) setInterval(async () => {
    if (!S || !$('modal').hidden || document.hidden || ['INPUT', 'SELECT', 'TEXTAREA'].includes((document.activeElement || {}).tagName)) return;
    TODAY = H.TODAY();
    try {
      const s = await DB.session().catch(() => undefined);
      if (s === null || (s && (!s.active || !ROLES[s.role]))) { S = null; return boot(); }   // signed out or access switched off
      if (s && s.role !== role) {                                                                // a manager changed this person's role
        me = s; role = s.role; S = await DB.load(); buildNav();
        const v = (location.hash || '').slice(1);
        if (!RC().views.includes(v)) history.replaceState(null, '', '#' + RC().views[0]);
        render(); return toast(`A manager changed your role to ${s.role}. Your menu now shows its pages.`);
      }
      const fresh = await DB.load();
      if (JSON.stringify(fresh) === JSON.stringify(S)) return;   // nothing changed: leave the page alone
      const y = scrollY; S = fresh; render(); scrollTo(0, y);
    } catch (_) {}
  }, 60000);

  $('who').addEventListener('click', async () => {
    if (LIVE) { await DB.signOut(); S = null; me = null; return showGate('gateIn'); }
    sessionStorage.removeItem('nafclub-portal-role'); S = null; showGate('gateDemo');
  });
  $('enter').addEventListener('click', () => {
    const r = (document.querySelector('input[name=role]:checked') || {}).value || 'Front desk';
    sessionStorage.setItem('nafclub-portal-role', r);
    history.replaceState(null, '', '#' + ROLES[r].views[0]);
    start({ name: r, role: r, active: true });
  });
  const formErr = (id, msg) => { $(id).textContent = msg; };
  $('gateIn').addEventListener('submit', async e => {
    e.preventDefault(); formErr('inErr', '');
    const email = $('inEmail').value.trim(), pw = $('inPw').value;
    if (!email || !pw) return formErr('inErr', 'Enter your email and password.');
    $('inBtn').disabled = true;
    try { await DB.signIn(email, pw); await boot(); }
    catch (err) { formErr('inErr', /invalid login/i.test(err.message) ? 'Email or password is incorrect.' : /not confirmed/i.test(err.message) ? 'Please confirm your email first (check your inbox).' : err.message); }
    $('inBtn').disabled = false;
  });
  $('gateUp').addEventListener('submit', async e => {
    e.preventDefault(); formErr('upErr', '');
    const name = $('upName').value.trim(), email = $('upEmail').value.trim(), pw = $('upPw').value;
    if (!name || !email) return formErr('upErr', 'Enter your name and work email.');
    if (pw.length < 8) return formErr('upErr', 'Use a password of at least 8 characters.');
    $('upBtn').disabled = true;
    try { const msg = await DB.signUp(name, email, pw); $('gateUp').reset(); showGate('gateWait'); $('waitMsg').textContent = msg || `We've sent a confirmation link to ${email}. Confirm it, then a manager will approve your access.`; }
    catch (err) { formErr('upErr', err.message); }
    $('upBtn').disabled = false;
  });
  $$('[data-gate]').forEach(b => b.addEventListener('click', () => showGate(b.dataset.gate)));
  $('waitOut').addEventListener('click', async () => { await DB.signOut(); showGate('gateIn'); });

  async function boot() {
    document.body.dataset.mode = DB.mode;
    $('modePill').innerHTML = LIVE ? '<i></i>Live' : '<i></i>Demo mode';
    $('modePill').className = 'pill ' + (LIVE ? 'live' : 'demo');
    if (!LIVE) {
      const r = sessionStorage.getItem('nafclub-portal-role');
      return r && ROLES[r] ? start({ name: r, role: r, active: true }) : showGate('gateDemo');
    }
    const s = await DB.session().catch(() => null);
    if (!s) return showGate('gateIn');
    if (!s.active || !ROLES[s.role]) { showGate('gateWait'); $('waitMsg').textContent = `You're signed in as ${s.email}, but a manager hasn't approved your access yet.`; return; }
    start(s);
  }
  if (LIVE && DB.onAuthChange) DB.onAuthChange(evt => { if (evt === 'SIGNED_OUT' && S) { S = null; showGate('gateIn'); } });
  boot();
})();
