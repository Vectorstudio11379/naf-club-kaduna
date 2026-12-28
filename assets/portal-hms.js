/* NAF Club Kaduna — staff portal: hotel workflows from the client's Workflow Upgrade document.
   Corporate accounts & posting, group bookings, guest bills, service-ID checks, telephone deadlines,
   approvals, finance, cashier shifts, requisitions, stock and the audit trail.
   Loaded before assets/portal.js, which calls NafExt.init() with its helpers. Needs the live API. */
(() => {
  'use strict';
  let C = null;                       // helpers and state from portal.js
  const fn = {}, cache = {};
  const call = (a, b) => C.DB.call(a, b);
  const nav = {
    groups: ['Groups', 'i-users'], corporate: ['Corporate', 'i-building'], approvals: ['Approvals', 'i-shield'], finance: ['Finance', 'i-wallet'],
    requisitions: ['Requisitions', 'i-cart'], stock: ['Stock', 'i-box'], shift: ['My shift', 'i-clock'], audit: ['Audit log', 'i-history'],
  };
  const E = s => C.esc(s), N = n => C.naira(n || 0);
  const ref = { R: id => 'R-' + id, G: id => 'G-' + id, S: id => 'S-' + id, Q: id => 'REQ-' + id };
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const isRole = (...r) => r.includes(C.role);
  const today = () => C.TODAY;
  const err = id => (msg) => { const el = C.$(id); if (el) el.textContent = msg; };
  const busy = async (btn, f) => { if (btn) btn.disabled = true; try { return await f(); } finally { if (btn) btn.disabled = false; } };
  const statusPill = (st, label, tone) => `<span class="pill st-${tone || st}">${E(label || st)}</span>`;
  const tbl = (head, rows, empty = 'Nothing here yet.') => rows.length
    ? `<div class="tbl-wrap"><table><thead><tr>${head.map(h => `<th${/^[₦#]|Amount|Owed|Total|Paid|Qty|Balance|Expected|Counted|Diff/.test(h) ? ' style="text-align:right"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : `<p class="empty">${empty}</p>`;
  const R = v => `<td class="num" style="text-align:right">${v}</td>`;

  /* ---------- lazily loaded screens: show what we have, then refresh from the server ---------- */
  const screens = {};
  function screen(view, def) { screens[view] = def; }   // registered with the portal in init()
  function mountScreen(view, def) {
    C.V[view] = () => def.head() + `<div id="x-${view}">${cache[view] ? def.draw(cache[view]) : '<p class="empty">Loading…</p>'}</div>`;
    C.AFTER[view] = () => reload(view);
  }
  async function reload(view) {
    const def = screens[view]; if (!def) return;
    try {
      cache[view] = await def.load();
      const el = document.getElementById('x-' + view);
      if (el) { el.innerHTML = def.draw(cache[view]); def.mount && def.mount(el, cache[view]); }
    } catch (e) {
      const el = document.getElementById('x-' + view);
      if (el) el.innerHTML = `<div class="card problem" role="alert"><div><b>Couldn't load this page</b><p>${E(C.friendly(e))}</p><button class="btn line sm" data-x="reload" data-v="${view}">Try again</button></div></div>`;
    }
  }
  const current = () => location.hash.slice(1);
  const refresh = () => reload(current());

  /* ---------- files: photos are shrunk in the browser before upload ---------- */
  function readFile(file, maxSide = 1600) {
    return new Promise((res, rej) => {
      if (!file) return res(null);
      if (file.type === 'application/pdf') {
        if (file.size > 4e6) return rej(new Error('That PDF is too large (4 MB at most).'));
        const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file.')); r.readAsDataURL(file); return;
      }
      if (!/^image\//.test(file.type)) return rej(new Error('Attach a photo or a PDF.'));
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read that photo.')); };
      img.src = url;
    });
  }
  function showFile(title, data) {
    if (!data) return C.toast('The file is missing', true);
    if (data.startsWith('data:application/pdf')) { const w = window.open(); if (w) w.document.write(`<iframe src="${data}" style="border:0;width:100%;height:100%"></iframe>`); return; }
    C.openModal(title, `<img src="${data}" alt="${E(title)}" style="max-width:100%;border-radius:12px;display:block;margin:auto">
      <p class="hint" style="margin-top:10px">Shown to authorised staff only. Viewing is recorded in the audit log.</p>`);
  }

  /* ---------- printable documents (statements, bills, pro forma invoices) ---------- */
  /* One A4 layout for everything the club prints: invoices, bills, statements, rooming lists.
     d = { title, no, status:[text, tone], to:{label, name, lines[]}, meta:[[label, value]], cols:[[name, align]],
           rows:[[cells]], totals:[[label, value, strong]], note, sign:bool } */
  const fullD = v => { if (!v) return ''; const x = new Date(String(v).slice(0, 10) + 'T00:00'); return isNaN(x) ? String(v) : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  function printDoc(d) {
    const w = window.open('', '_blank');
    if (!w) return C.toast('Allow pop-ups for this site to print', true);
    const logo = new URL('images/naf_logo.png?v=2', location.href).href, today = new Date();
    const tone = { ok: '#11734b;background:#e6f4ec', warn: '#8a5a00;background:#fff3d6', bad: '#a4262c;background:#fde7e9', info: '#0b2a66;background:#e8eefb' };
    const al = k => (d.cols[k] || [])[1] === 'r' ? ' class="r"' : '';
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${E(d.title)} ${E(d.no || '')}</title><style>
      *{box-sizing:border-box}html{background:#e9ecf2}body{margin:0;font:12.5px/1.55 "Segoe UI",system-ui,Arial,sans-serif;color:#1b2333}
      .bar{position:sticky;top:0;display:flex;justify-content:center;gap:8px;padding:10px;background:#1b2333}
      .bar button{font:inherit;font-weight:600;padding:8px 18px;border-radius:8px;border:0;cursor:pointer}.bar .p{background:#fff;color:#0b2a66}.bar .c{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.35)}
      .page{width:210mm;min-height:297mm;margin:18px auto;background:#fff;padding:16mm 16mm 14mm;display:flex;flex-direction:column;box-shadow:0 6px 30px rgba(15,25,50,.12)}
      .hd{display:flex;justify-content:space-between;gap:24px;align-items:flex-start}
      .brand{display:flex;gap:12px;align-items:center}.brand img{width:58px;height:58px;object-fit:contain}
      .brand b{display:block;font-size:19px;color:#0b2a66;letter-spacing:-.01em}.brand span{display:block;color:#5b6475;font-size:11.5px;line-height:1.5}
      .doc{text-align:right}.doc h1{margin:0;font-size:24px;letter-spacing:-.02em;color:#0b2a66;font-weight:700;text-transform:uppercase}
      .doc .no{font-size:13px;font-weight:600;margin-top:2px}.st{display:inline-block;margin-top:8px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
      .rule{height:3px;background:linear-gradient(90deg,#0b2a66 0 70%,#c9a227 70%);margin:16px 0 20px;border-radius:2px}
      .info{display:grid;grid-template-columns:1.3fr 1fr;gap:20px;margin-bottom:20px}
      .lbl{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#8a93a6;margin-bottom:4px}
      .to b{font-size:14.5px;display:block}.to div{color:#3b4456}
      .meta{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;align-content:start;background:#f5f7fb;border-radius:10px;padding:12px 14px}
      .meta dt{color:#6b7488}.meta dd{margin:0;font-weight:600;text-align:right}
      table{width:100%;border-collapse:collapse}th{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#fff;background:#0b2a66;padding:9px 10px;text-align:left;font-weight:600;border:0}
      th:first-child{border-radius:6px 0 0 6px}th:last-child{border-radius:0 6px 6px 0}
      td{padding:10px;border-bottom:1px solid #e6e9f0;vertical-align:top}tbody tr:nth-child(even) td{background:#fafbfd}td small{display:block;color:#6b7488;font-size:11px;margin-top:2px}
      .r{text-align:right;white-space:nowrap}
      .sum{display:flex;justify-content:flex-end;margin-top:14px}.sum table{width:300px}.sum td{padding:7px 10px;background:none!important}
      .sum tr.s td{font-weight:700;font-size:14px;color:#0b2a66;border-top:2px solid #0b2a66;border-bottom:0}
      .note{margin-top:22px;padding:12px 14px;border-left:3px solid #c9a227;background:#fffbef;border-radius:0 8px 8px 0;color:#4a4130}
      .sign{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:46px}.sign div{border-top:1px solid #9aa3b5;padding-top:6px;color:#6b7488;font-size:11px}
      .ft{margin-top:auto;padding-top:22px;text-align:center;color:#8a93a6;font-size:10.5px;border-top:1px solid #e6e9f0}
      @page{size:A4;margin:0}@media print{html{background:#fff}.bar{display:none}.page{margin:0;box-shadow:none;width:auto;min-height:297mm}th,.meta,.note,tbody tr:nth-child(even) td{-webkit-print-color-adjust:exact;print-color-adjust:exact}.st,.rule{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
      </style></head><body>
      <div class="bar"><button class="p" onclick="print()">Print or save as PDF</button><button class="c" onclick="close()">Close</button></div>
      <div class="page">
        <div class="hd"><div class="brand"><img src="${logo}" alt=""><div><b>NAF Club Kaduna</b><span>16 Rabah Road, G.R.A, Kaduna</span><span>+234 803 073 9014 · +234 809 559 5504 · nafclubkd.com</span></div></div>
          <div class="doc"><h1>${E(d.title)}</h1>${d.no ? `<div class="no">${E(d.no)}</div>` : ''}${d.status ? `<span class="st" style="color:${tone[d.status[1]] || tone.info}">${E(d.status[0])}</span>` : ''}</div></div>
        <div class="rule"></div>
        <div class="info"><div class="to"><div class="lbl">${E((d.to && d.to.label) || 'Bill to')}</div>${d.to ? `<b>${E(d.to.name)}</b>${(d.to.lines || []).filter(Boolean).map(l => `<div>${E(l)}</div>`).join('')}` : ''}</div>
          <dl class="meta"><dt>${E(d.dateLabel || 'Date')}</dt><dd>${d.date ? E(d.date) : today.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</dd>${(d.meta || []).filter(m => m && m[1] !== undefined && m[1] !== '').map(([k, v]) => `<dt>${E(k)}</dt><dd>${E(v)}</dd>`).join('')}</dl></div>
        <table><thead><tr>${d.cols.map(([c, a]) => `<th${a === 'r' ? ' class="r"' : ''}>${E(c)}</th>`).join('')}</tr></thead>
          <tbody>${d.rows.length ? d.rows.map(r => `<tr>${r.map((c, k) => `<td${al(k)}>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${d.cols.length}" style="text-align:center;color:#8a93a6">Nothing to show</td></tr>`}</tbody></table>
        ${d.totals && d.totals.length ? `<div class="sum"><table>${d.totals.map(([k, v, s]) => `<tr${s ? ' class="s"' : ''}><td>${E(k)}</td><td class="r">${E(v)}</td></tr>`).join('')}</table></div>` : ''}
        ${d.note ? `<div class="note">${d.note}</div>` : ''}
        ${d.sign ? `<div class="sign">${(Array.isArray(d.sign) ? d.sign : ['For NAF Club Kaduna', 'Client signature & date']).map(x => `<div>${E(x)}</div>`).join('')}</div>` : ''}
        <div class="ft">${d.foot ? E(d.foot) : `Payment by transfer, POS or cash at the front desk. Please quote <b>${E(d.no || d.title)}</b> with every payment.`}<br>Printed ${today.toLocaleString('en-GB')} by ${E((C.me && (C.me.name || C.me.email)) || 'NAF Club staff')}</div>
      </div></body></html>`);
    w.document.close();
  }
  const money = n => '₦' + Math.round(n || 0).toLocaleString('en-NG');

  /* =====================================================================
     guest bill (folio)
     ===================================================================== */
  fn.folio = async id => {
    let f; try { f = await call('folio', { reservationId: id }); } catch (e) { return C.toast(C.friendly(e), true); }
    const r = C.named(f.reservation), live = f.charges.filter(c => !c.void);
    const owedC = c => Math.max(0, c.amount - c.paid - c.writtenOff);
    const svcOwed = live.reduce((s, c) => s + owedC(c), 0), roomOwed = C.balance(r);
    const canMoney = isRole('Front desk', 'Manager', 'Accounts');
    C.openModal(`Guest bill · ${ref.R(r.id)} · ${r.guest}`, `
      <dl class="dl"><dt>Stay</dt><dd>${E(r.type)}${r.unit ? ` · Room ${E(r.unit)}` : ''} · ${C.fmtD(r.checkIn)} → ${C.fmtD(r.checkOut)} · ${C.STATUS_RES[r.status]}</dd>
        <dt>Billing</dt><dd>${r.billing === 'corporate' ? `Posted to <b>${E(f.account ? f.account.name : r.account)}</b>` : 'The guest pays'}</dd></dl>
      ${tbl(['Date', 'Service', 'Details', 'Amount', 'Paid', 'Owed', ''], [
        `<tr><td class="num">${C.fmtD(r.checkIn)}</td><td>Accommodation</td><td class="small">${E(r.type)}${r.discountPct ? ` · ${E(r.category)} ${r.discountPct}% off ${N(r.grossAmount)}` : ''}</td>${R(N(r.amount))}${R(N(r.paid))}${R(`<b>${N(roomOwed)}</b>`)}<td></td></tr>`,
        ...f.charges.map(c => `<tr${c.void ? ' style="opacity:.55"' : ''}><td class="num">${C.fmtD(c.createdAt.slice(0, 10))}</td><td>${E(c.dept)}</td>
          <td class="small">${E(c.description)}${c.serviceCharge ? `<br>incl. ${N(c.serviceCharge)} room-service charge` : ''}${c.void ? `<br><b>Reversed</b>: ${E(c.voidReason)}` : ''}${c.corporateId ? '<br>Posted to the corporate account' : ''}</td>
          ${R(N(c.amount))}${R(N(c.paid))}${R(c.void ? '—' : `<b>${N(owedC(c))}</b>`)}
          <td>${!c.void && C.role === 'Manager' && !c.paid ? `<button class="linkbtn" data-vc="${c.id}">Reverse</button>` : ''}</td></tr>`),
        `<tr><td colspan="5"><b>Total owed</b></td>${R(`<b>${N(roomOwed + svcOwed)}</b>`)}<td></td></tr>`])}
      ${f.payments.length ? `<p class="small" style="margin:14px 0 4px">Payments</p><div class="small">${f.payments.map(p => `${C.fmtD(p.date)} · ${N(p.amount)} ${E(p.method)} · ${E(p.dept)}${p.verified ? '' : ' · <b style="color:var(--warn)">awaiting verification</b>'} · by ${E(C.who(p.createdBy) || 'staff')}`).join('<br>')}</div>` : ''}
      ${f.adjustments.length ? `<p class="small" style="margin:14px 0 4px">Refunds &amp; write-offs</p><div class="small">${f.adjustments.map(a => `${E(a.kind)} ${N(a.amount)} · ${E(a.reason)} · ${E(a.status)}`).join('<br>')}</div>` : ''}
      ${svcOwed > 0 && canMoney ? `<p class="small" style="margin:18px 0 10px">Guest pays the services now (${N(svcOwed)})</p><div class="opts">${C.METHODS.map(m => `<button data-pb="${m}">${m}</button>`).join('')}</div>` : ''}
      <div class="m-foot">
        <button class="btn ghost left" id="fPrint">Print bill</button>
        ${canMoney ? '<button class="btn line" id="fAdj">Refund / write-off</button>' : ''}
        ${canMoney && roomOwed > 0 && r.status !== 'cancelled' ? '<button class="btn primary" id="fPay">Record room payment</button>' : ''}
      </div>`, b => {
      C.$$('[data-pb]', b).forEach(x => x.addEventListener('click', async () => {
        C.closeModal();
        await C.act(async () => {
          const d = await call('payBill', { reservationId: r.id, method: x.dataset.pb });
          d.orders.forEach(o => { const cur = C.S.orders.find(y => y.id === o.id); if (cur) Object.assign(cur, o); });
          const rr = C.resById(r.id); if (rr) Object.assign(rr, C.named(d.folio.reservation));
          C.S = await C.DB.load();
        }, `${N(svcOwed)} received by ${x.dataset.pb}`);
      }));
      C.$$('[data-vc]', b).forEach(x => x.addEventListener('click', () => reasonForm('Reverse this charge?', 'The service comes off the bill. If it came from an order, the order can then be paid or charged again.', 'Reverse charge', async reason => {
        await call('voidCharge', { id: +x.dataset.vc, reason }); C.S = await C.DB.load(); fn.folio(r.id);
      })));
      C.$('fPrint').addEventListener('click', () => printBill(r, f));
      C.$('fAdj') && C.$('fAdj').addEventListener('click', () => adjForm(r, live.filter(c => owedC(c) > 0)));
      C.$('fPay') && C.$('fPay').addEventListener('click', () => C.payForm({ guest: r.guest, reservationId: r.id, dept: 'Accommodation', amount: roomOwed }));
    });
  };
  function printBill(r, f) {
    const live = f.charges.filter(c => !c.void), owed = c => Math.max(0, c.amount - c.paid - c.writtenOff);
    const total = r.amount + live.reduce((s, c) => s + c.amount, 0), paid = r.paid + live.reduce((s, c) => s + c.paid, 0);
    const bal = C.balance(r) + live.reduce((s, c) => s + owed(c), 0);
    printDoc({ title: 'Guest bill', no: ref.R(r.id), status: bal > 0 ? ['Balance due', 'warn'] : ['Paid in full', 'ok'],
      to: { label: r.billing === 'corporate' ? 'Billed to' : 'Guest', name: r.billing === 'corporate' ? (f.account ? f.account.name : r.account) : r.guest,
        lines: [r.billing === 'corporate' ? 'Guest: ' + r.guest : r.phone, r.billing === 'corporate' ? '' : r.email] },
      meta: [['Room', `${r.type}${r.unit ? ' · ' + r.unit : ''}`], ['Arrival', fullD(r.checkIn)], ['Departure', fullD(r.checkOut)], ['Category', r.category && r.category !== 'Regular' ? r.category : '']],
      cols: [['Date'], ['Description'], ['Amount', 'r']],
      rows: [[fullD(r.checkIn), `Accommodation · ${E(r.type)}${r.discountPct ? `<small>${E(r.category)} discount ${r.discountPct}% on ${money(r.grossAmount)}</small>` : ''}`, money(r.amount)],
        ...live.map(c => [fullD(c.createdAt.slice(0, 10)), `${E(c.dept)} · ${E(c.description)}${c.serviceCharge ? `<small>Includes ${money(c.serviceCharge)} room-service charge</small>` : ''}`, money(c.amount)])],
      totals: [['Total charges', money(total)], ['Paid', money(paid)], ['Balance due', money(bal), true]] });
  }
  function reasonForm(title, text, button, run) {
    C.openModal(title, `<form class="form" id="fRsn" novalidate><div class="full"><p class="muted">${text}</p></div>
      <div class="full"><label for="rsn">Reason</label><input id="rsn"><p class="err" id="rsnE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn danger">${button}</button></div></form>`, () => {
      C.$('fRsn').addEventListener('submit', async e => {
        e.preventDefault(); const v = C.$('rsn').value.trim();
        if (!v) return err('rsnE')('Give a reason.');
        try { await busy(e.submitter, () => run(v)); } catch (x) { err('rsnE')(C.friendly(x)); }
      });
    });
  }
  function adjForm(r, charges) {
    C.openModal(`Refund or write-off · ${ref.R(r.id)}`, `<form class="form" id="fAdjF" novalidate>
      <div><label for="aK">Type</label><select id="aK"><option value="refund">Refund money paid for the room</option><option value="write-off">Write off an unpaid amount</option></select></div>
      <div><label for="aT">On</label><select id="aT"><option value="">The room booking</option>${charges.map(c => `<option value="${c.id}">${ref.S(c.id)} · ${E(c.dept)} · ${N(c.amount - c.paid - c.writtenOff)} unpaid</option>`).join('')}</select></div>
      <div><label for="aA">Amount (₦)</label><input id="aA" type="number" min="1" step="100" inputmode="numeric"></div>
      <div id="aMBox"><label for="aM">Paid back by</label><select id="aM">${C.opt(C.METHODS, 'Transfer')}</select></div>
      <div class="full"><label for="aR">Reason</label><input id="aR" placeholder="Why is this needed?"></div>
      <div class="full"><p class="hint">${C.role === 'Manager' ? 'As a manager, this is approved straight away and recorded in the audit log.' : 'A manager must approve it. Until then nothing changes on the bill.'}</p><p class="err" id="aE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${C.role === 'Manager' ? 'Approve' : 'Send for approval'}</button></div></form>`, () => {
      const sync = () => { C.$('aMBox').hidden = C.$('aK').value !== 'refund'; if (C.$('aK').value === 'refund') C.$('aT').value = ''; C.$('aT').disabled = C.$('aK').value === 'refund'; };
      C.$('aK').addEventListener('input', sync); sync();
      C.$('fAdjF').addEventListener('submit', async e => {
        e.preventDefault();
        const body = { kind: C.$('aK').value, amount: +C.$('aA').value, reason: C.$('aR').value.trim(), method: C.$('aM').value };
        if (C.$('aT').value) body.chargeId = +C.$('aT').value; else body.reservationId = r.id;
        if (!(body.amount > 0)) return err('aE')('Enter the amount.');
        if (!body.reason) return err('aE')('Give the reason.');
        try { await busy(e.submitter, () => call('requestAdjustment', body)); } catch (x) { return err('aE')(C.friendly(x)); }
        C.closeModal(); C.toast(C.role === 'Manager' ? 'Approved and recorded' : 'Sent to a manager for approval');
        C.S = await C.DB.load(); C.render();
      });
    });
  }

  /* =====================================================================
     service-ID verification and categories
     ===================================================================== */
  fn.verifyId = (customerId, category, after) => {
    C.openModal('Guest category & service ID', `<form class="form" id="fId" novalidate>
      <div><label for="vC">Category</label><select id="vC">${C.CATS.map(c => `<option${c === category ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
      <div id="vOBox"><label for="vO" id="vOL">Service</label><input id="vO" placeholder="e.g. Nigerian Air Force"></div>
      <div id="vNBox"><label for="vN">Service number</label><input id="vN" autocomplete="off"></div>
      <div class="full" id="vPBox"><label for="vP">Photo of the service ID</label>
        <label class="btn line" style="display:inline-flex;gap:8px;cursor:pointer"><svg class="i"><use href="#i-camera"/></svg><span id="vPL">Take or choose a photo</span>
          <input id="vP" type="file" accept="image/*" capture="environment" hidden></label>
        <img id="vPrev" alt="" style="display:none;max-width:100%;max-height:220px;margin-top:10px;border-radius:10px">
        <p class="hint">The photo is kept on the club's server and only front desk and managers can see it.</p></div>
      <div class="full"><p class="err" id="vE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save &amp; verify</button></div></form>`, () => {
      let photo = null;
      const sync = () => { const c = C.$('vC').value, mil = ['Military', 'Paramilitary'].includes(c);
        C.$('vOBox').hidden = c === 'Regular'; C.$('vOL').textContent = c === 'NGO' ? 'NGO name' : 'Service'; C.$('vNBox').hidden = !mil; C.$('vPBox').hidden = !mil; };
      C.$('vC').addEventListener('input', sync); sync();
      C.$('vP').addEventListener('change', async () => {
        try { photo = await readFile(C.$('vP').files[0]); C.$('vPrev').src = photo; C.$('vPrev').style.display = 'block'; C.$('vPL').textContent = 'Retake photo'; }
        catch (x) { err('vE')(x.message); }
      });
      C.$('fId').addEventListener('submit', async e => {
        e.preventDefault();
        const body = { customerId, category: C.$('vC').value, org: C.$('vO').value.trim(), serviceNo: C.$('vN').value.trim() };
        if (photo) body.photo = photo;
        try { await busy(e.submitter, () => call('verifyId', body)); } catch (x) { return err('vE')(C.friendly(x)); }
        C.closeModal(); C.toast('Verified and recorded');
        try { C.S = await C.DB.load(); } catch (_) {}
        after ? after() : C.render();
      });
    });
  };
  fn.showIdPhoto = async (customerId, name) => {
    try { const d = await call('idPhoto', { customerId }); showFile(`Service ID · ${name}`, d.photo); } catch (e) { C.toast(C.friendly(e), true); }
  };

  /* manager: a new payment deadline for a phone booking, with the reason */
  fn.extendDeadline = r => {
    const d = new Date(Date.now() + 3 * 3600e3), v = `${C.iso(d)}T${String(d.getHours()).padStart(2, '0')}:00`;
    C.openModal(`Extend deadline · ${ref.R(r.id)}`, `<form class="form" id="fDl" novalidate>
      <div class="full"><p class="muted">${E(r.guest)} · ${r.deadline ? 'currently ' + C.when(r.deadline) : ''}${r.status === 'expired' ? ' · <b>expired</b>' : ''}</p></div>
      <div><label for="dlT">New deadline</label><input id="dlT" type="datetime-local" value="${v}"></div>
      <div class="full"><label for="dlR">Reason</label><input id="dlR" placeholder="e.g. guest's transfer is on the way"><p class="err" id="dlE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Extend</button></div></form>`, () => {
      C.$('fDl').addEventListener('submit', async e => {
        e.preventDefault();
        if (!C.$('dlR').value.trim()) return err('dlE')('Give the reason.');
        let saved; try { saved = await busy(e.submitter, () => call('extendDeadline', { id: r.id, deadline: C.$('dlT').value, reason: C.$('dlR').value.trim() })); } catch (x) { return err('dlE')(C.friendly(x)); }
        Object.assign(r, C.named(saved)); C.closeModal(); C.render(); C.toast(`Deadline moved to ${C.when(saved.deadline)}`);
      });
    });
  };

  /* =====================================================================
     banquet hall: approve price, pro forma invoice
     ===================================================================== */
  fn.approvePrice = k => {
    C.openModal(`Approve price · C-${k.id}`, `<form class="form" id="fAp" novalidate>
      <div class="full"><p class="muted">${E(k.client)} · ${E(k.venue || 'Hall')} · ${E(k.eventType || 'Event')} · ${C.fmtLong(k.date)}${k.quotedAmount != null ? ` · quoted ${N(k.quotedAmount)}` : ''}</p></div>
      <div><label for="apA">Agreed price (₦)</label><input id="apA" type="number" min="0" step="1000" value="${k.amount}"></div>
      <div class="full"><label for="apN">Note</label><input id="apN" placeholder="What was agreed"><p class="err" id="apE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Approve price</button></div></form>`, () => {
      C.$('fAp').addEventListener('submit', async e => {
        e.preventDefault();
        let saved; try { saved = await busy(e.submitter, () => call('approveConfPrice', { id: k.id, amount: +C.$('apA').value || 0, note: C.$('apN').value.trim() })); } catch (x) { return err('apE')(C.friendly(x)); }
        Object.assign(k, saved); const i = (C.S.conferences || []).findIndex(x => x.id === k.id); if (i >= 0) C.S.conferences[i] = saved;
        C.closeModal(); C.render(); C.toast(`Price approved: ${N(saved.amount)}`); if (current() === 'approvals') refresh();
      });
    });
  };
  fn.proforma = k => {
    const pct = C.POL().banquetDeposit || 0, dep = Math.round(k.amount * pct / 100), paid = k.paid || 0, bal = Math.max(0, k.amount - paid);
    const quote = k.priceStatus === 'quote';
    printDoc({ title: quote ? 'Quotation' : 'Pro forma invoice', no: 'C-' + k.id,
      status: quote ? ['Awaiting approval', 'warn'] : bal <= 0 ? ['Paid in full', 'ok'] : paid >= dep ? ['Deposit paid', 'info'] : ['Deposit due', 'warn'],
      to: { label: 'Client', name: k.client, lines: [k.phone, k.email] },
      meta: [['Event date', fullD(k.date)], ['Session', k.session], ['Guests', k.guests ? String(k.guests) : '']],
      cols: [['Description'], ['Qty', 'r'], ['Amount', 'r']],
      rows: [[`${E(k.venue || 'Hall')} hire · ${E(k.eventType || 'Event')}<small>${E(fullD(k.date))} · whole day${k.layout ? ' · ' + E(k.layout) + ' layout' : ''}${k.guests ? ' · ' + k.guests + ' guests' : ''}</small>${k.equipment ? `<small>Equipment: ${E(k.equipment)}</small>` : ''}`, '1', money(k.amount)]],
      totals: [['Total', money(k.amount)], [`Deposit to confirm (${pct}%)`, money(dep)], ['Paid so far', money(paid)], ['Balance due', money(bal), true]],
      note: quote ? '<b>Quotation.</b> This price is subject to approval by the management of NAF Club Kaduna.'
        : `The booking is confirmed once the ${pct}% deposit is received. The balance is due before the event.${k.approvedBy ? ` Price approved by ${E(C.who(k.approvedBy))}${k.approvedAt ? ' on ' + E(fullD(k.approvedAt.slice(0, 10))) : ''}.` : ''}`,
      sign: true });
  };

  /* =====================================================================
     corporate accounts
     ===================================================================== */
  const ageing = b => b.overdue > 0 ? `<b style="color:var(--bad)">${N(b.overdue)} overdue</b>` : b.owed > 0 ? 'Within terms' : '—';
  screen('corporate', {
    head: () => C.head('Billing', 'Corporate accounts', 'Military commands, agencies, NGOs and companies that book and settle later. A manager approves each account for posting and sets its credit limit.',
      isRole('Front desk', 'Manager', 'Accounts') ? `<button class="btn primary" data-x="corp-new"><svg class="i"><use href="#i-plus"/></svg>New account</button>` : ''),
    load: () => call('corporates'),
    draw: list => {
      const owed = list.reduce((s, c) => s + c.balance.owed, 0), over = list.reduce((s, c) => s + c.balance.overdue, 0);
      return `<div class="grid g4">${C.kpi('Accounts', 'i-building', list.filter(c => c.active).length, `${list.filter(c => c.postingApproved).length} approved for posting`)}
        ${C.kpi('Receivable', 'i-naira', N(owed), 'Owed by all accounts', true)}${C.kpi('Overdue', 'i-alert', N(over), 'Past payment terms', true)}
        ${C.kpi('Awaiting approval', 'i-shield', list.filter(c => !c.postingApproved && c.active).length, 'Not yet able to post')}</div>
        <div class="card" style="margin-top:16px">${tbl(['Account', 'Category', 'Posting', 'Credit limit', 'Owed', 'Ageing'], list.map(c => `<tr data-x="corp" data-id="${c.id}" style="cursor:pointer${c.active ? '' : ';opacity:.55'}">
          <td><b>${E(c.name)}</b><div class="small">${E([c.organisation, c.command, c.unit].filter(Boolean).join(' · '))}</div></td><td>${E(c.category)}</td>
          <td>${c.postingApproved ? statusPill('ok', 'Approved', 'checked-in') : statusPill('pending', 'Needs approval')}</td>
          <td class="num">${c.creditLimit == null ? 'No limit' : N(c.creditLimit)}</td>${R(N(c.balance.owed))}<td class="small">${ageing(c.balance)}</td></tr>`), 'No corporate accounts yet. Add one when an organisation books.')}</div>`;
    },
  });
  function corpForm(c) {
    const isNew = !c; c = c || { name: '', organisation: 'Nigerian Air Force', command: '', unit: '', category: 'Military', contactName: '', contactPhone: '', contactEmail: '', notes: '' };
    C.openModal(isNew ? 'New corporate account' : `Edit ${c.name}`, `<form class="form" id="fCo" novalidate>
      <div class="full"><label for="coN">Account name (on statements)</label><input id="coN" value="${E(c.name)}" placeholder="e.g. NAF 061 Communications Group"></div>
      <div><label for="coO">Organisation</label><input id="coO" value="${E(c.organisation)}"></div>
      <div><label for="coK">Category</label><select id="coK">${C.opt(['Military', 'Paramilitary', 'NGO', 'Corporate'], c.category)}</select></div>
      <div><label for="coC">Institution / command</label><input id="coC" value="${E(c.command)}"></div>
      <div><label for="coU">Unit / department</label><input id="coU" value="${E(c.unit)}"></div>
      <div><label for="coR">Authorised representative</label><input id="coR" value="${E(c.contactName)}"></div>
      <div><label for="coP">Phone</label><input id="coP" type="tel" value="${E(c.contactPhone)}"></div>
      <div class="full"><label for="coE">Email</label><input id="coE" type="email" value="${E(c.contactEmail)}"></div>
      <div class="full"><label for="coX">Notes</label><textarea id="coX" rows="2">${E(c.notes)}</textarea>
        <p class="hint">Military, paramilitary and NGO accounts get that category's room discount on group bookings. Posting starts once a manager approves the account.</p><p class="err" id="coErr"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${isNew ? 'Add account' : 'Save'}</button></div></form>`, () => {
      C.$('fCo').addEventListener('submit', async e => {
        e.preventDefault();
        const body = { id: c.id, name: C.$('coN').value.trim(), organisation: C.$('coO').value.trim(), category: C.$('coK').value, command: C.$('coC').value.trim(), unit: C.$('coU').value.trim(),
          contactName: C.$('coR').value.trim(), contactPhone: C.$('coP').value.trim(), contactEmail: C.$('coE').value.trim(), notes: C.$('coX').value.trim() };
        if (!body.name || !body.organisation) return err('coErr')('Enter the account name and organisation.');
        let saved; try { saved = await busy(e.submitter, () => call('saveCorporate', body)); } catch (x) { return err('coErr')(C.friendly(x)); }
        C.S = await C.DB.load(); C.closeModal(); C.toast(`${saved.name} saved`); corpDetail(saved.id); if (current() === 'corporate') refresh();
      });
    });
  }
  async function corpDetail(id, filter = '') {
    let c; try { c = await call('corporate', { id }); } catch (e) { return C.toast(C.friendly(e), true); }
    const b = c.balance, open = c.items.filter(i => i.owed > 0.004);
    const shown = c.items.filter(i => !filter || (i.guest + ' ' + i.ref + ' ' + (i.groupId ? ref.G(i.groupId) : '')).toLowerCase().includes(filter.toLowerCase()));
    const mgr = C.role === 'Manager', acc = isRole('Accounts', 'Manager');
    C.openModal(c.name, `
      <dl class="dl"><dt>Organisation</dt><dd>${E([c.organisation, c.command, c.unit].filter(Boolean).join(' · '))} · ${E(c.category)}</dd>
        <dt>Representative</dt><dd>${E(c.contactName || '—')}${c.contactPhone ? ' · ' + E(c.contactPhone) : ''}${c.contactEmail ? ' · ' + E(c.contactEmail) : ''}</dd>
        <dt>Posting</dt><dd>${c.postingApproved ? `Approved${c.approvedBy ? ' by ' + E(C.who(c.approvedBy)) : ''}${c.approvedAt ? ' ' + C.when(c.approvedAt) : ''}` : '<b style="color:var(--warn)">Not approved: stays and services cannot be charged to this account yet</b>'}</dd>
        <dt>Credit</dt><dd>${c.creditLimit == null ? 'No limit' : `Limit ${N(c.creditLimit)} · ${N(Math.max(0, c.creditLimit - b.owed))} available`} · pays within ${c.termsDays} days</dd>
        <dt>Owed</dt><dd class="num"><b>${N(b.owed)}</b>${b.overdue ? ` · <b style="color:var(--bad)">${N(b.overdue)} overdue</b>` : ''}${b.credit ? ` · ${N(b.credit)} unallocated credit` : ''}</dd></dl>
      ${mgr ? `<form class="form" id="fCa" style="margin-top:14px;padding:14px;border-radius:12px;background:var(--sky-50)" novalidate>
        <div class="full"><label class="small" style="display:flex;gap:8px;align-items:center;text-transform:none;letter-spacing:0"><input type="checkbox" id="caP" style="width:auto"${c.postingApproved ? ' checked' : ''}> Approved for posting (charge now, settle later)</label></div>
        <div><label for="caL">Credit limit (₦, empty = none)</label><input id="caL" type="number" min="0" step="10000" value="${c.creditLimit ?? ''}"></div>
        <div><label for="caT">Payment terms (days)</label><input id="caT" type="number" min="0" max="365" value="${c.termsDays}"></div>
        <div class="full"><label class="small" style="display:flex;gap:8px;align-items:center;text-transform:none;letter-spacing:0"><input type="checkbox" id="caA" style="width:auto"${c.active ? ' checked' : ''}> Account active</label><p class="err" id="caE"></p></div>
        <div class="full" style="text-align:right"><button class="btn primary sm">Save approval &amp; credit</button></div></form>` : ''}
      <div class="toolbar" style="margin:16px 0 8px"><label class="search"><svg class="i"><use href="#i-search"/></svg><input id="coF" type="search" placeholder="Filter by guest, booking or group" value="${E(filter)}"></label></div>
      ${tbl([acc ? '' : 'Ref', 'Ref', 'Guest', 'Service', 'Amount', 'Paid', 'Owed', 'Due'].filter((h, i) => acc || i > 0), shown.map(i => `<tr>
        ${acc ? `<td>${i.owed > 0.004 ? `<input type="checkbox" data-alloc="${i.kind}:${i.id}" data-owed="${i.owed}" style="width:auto">` : ''}</td>` : ''}
        <td class="small">${E(i.ref)}${i.groupId ? '<br>' + ref.G(i.groupId) : ''}</td><td>${E(i.guest)}</td><td class="small">${E(i.dept)} · ${E(i.description)}</td>
        ${R(N(i.amount))}${R(N(i.paid))}${R(i.owed > 0.004 ? `<b>${N(i.owed)}</b>` : 'Paid')}<td class="small"${i.owed > 0.004 && i.due < today() ? ' style="color:var(--bad)"' : ''}>${C.fmtD(i.due)}</td></tr>`), 'Nothing has been charged to this account yet.')}
      ${acc && open.length ? `<form class="form" id="fCp" style="margin-top:14px" novalidate>
        <div><label for="cpA">Settlement received (₦)</label><input id="cpA" type="number" min="1" step="100" value="${Math.round(b.owed)}"></div>
        <div><label for="cpM">Method</label><select id="cpM">${C.opt(C.METHODS, 'Transfer')}</select></div>
        <div><label for="cpD">Date</label><input id="cpD" type="date" value="${today()}" max="${today()}"></div>
        <div><label for="cpR">Reference</label><input id="cpR" placeholder="Bank ref / cheque no."></div>
        <div class="full"><p class="hint" id="cpH">Allocated to the oldest items first. Tick items above to pay only those.</p><p class="err" id="cpE"></p></div>
        <div class="full" style="text-align:right"><button class="btn primary">Record settlement</button></div></form>` : ''}
      ${c.receipts.length ? `<p class="small" style="margin:16px 0 4px">Settlements received</p><div class="small">${c.receipts.map(p => `${C.fmtD(p.date)} · ${N(p.amount)} ${E(p.method)}${p.reference ? ' · ' + E(p.reference) : ''}${p.unallocated ? ` · ${N(p.unallocated)} unallocated` : ''} · by ${E(C.who(p.createdBy) || 'staff')}`).join('<br>')}</div>` : ''}
      ${c.groups.length ? `<p class="small" style="margin:16px 0 4px">Group bookings</p><div class="small">${c.groups.map(g => `${ref.G(g.id)} · ${E(g.name)} · ${C.fmtD(g.checkIn)} → ${C.fmtD(g.checkOut)}`).join('<br>')}</div>` : ''}
      <div class="m-foot"><button class="btn ghost left" id="coPrint">Print statement</button>${isRole('Front desk', 'Manager', 'Accounts') ? '<button class="btn line" id="coEdit">Edit details</button>' : ''}</div>`, () => {
      const f = C.$('coF'); f.addEventListener('change', () => corpDetail(id, f.value));
      C.$('coEdit') && C.$('coEdit').addEventListener('click', () => corpForm(c));
      C.$('coPrint').addEventListener('click', () => printStatement(c, shown, filter));
      C.$('fCa') && C.$('fCa').addEventListener('submit', async e => {
        e.preventDefault();
        try { await busy(e.submitter, () => call('approveCorporate', { id, postingApproved: C.$('caP').checked, creditLimit: C.$('caL').value === '' ? null : +C.$('caL').value, termsDays: +C.$('caT').value || 0, active: C.$('caA').checked })); }
        catch (x) { return err('caE')(C.friendly(x)); }
        C.S = await C.DB.load(); C.toast('Account updated'); corpDetail(id, filter); if (['corporate', 'approvals'].includes(current())) refresh();
      });
      const boxes = C.$$('[data-alloc]');
      boxes.forEach(x => x.addEventListener('change', () => { const sel = boxes.filter(y => y.checked); if (sel.length) C.$('cpA').value = Math.round(sel.reduce((s, y) => s + +y.dataset.owed, 0));
        C.$('cpH').textContent = sel.length ? `Pays the ${pl(sel.length, 'ticked item')} only; anything left over is kept as credit.` : 'Allocated to the oldest items first. Tick items above to pay only those.'; }));
      C.$('fCp') && C.$('fCp').addEventListener('submit', async e => {
        e.preventDefault();
        const amt = +C.$('cpA').value; if (!(amt > 0)) return err('cpE')('Enter the amount received.');
        let left = amt; const allocate = boxes.filter(y => y.checked).map(y => { const [kind, iid] = y.dataset.alloc.split(':'), a = Math.min(left, +y.dataset.owed); left -= a; return { kind, id: +iid, amount: a }; }).filter(a => a.amount > 0);
        try { await busy(e.submitter, () => call('corporatePay', { id, amount: amt, method: C.$('cpM').value, date: C.$('cpD').value, reference: C.$('cpR').value.trim(), allocate })); }
        catch (x) { return err('cpE')(C.friendly(x)); }
        C.toast(`${N(amt)} settlement recorded`); try { C.S = await C.DB.load(); } catch (_) {} corpDetail(id); if (['corporate', 'finance'].includes(current())) refresh();
      });
    });
  }
  function printStatement(c, items, filter) {
    const owed = items.reduce((s, i) => s + i.owed, 0), amt = items.reduce((s, i) => s + i.amount, 0);
    printDoc({ title: 'Statement of account', no: 'CA-' + c.id, status: owed > 0 ? ['Balance due', 'warn'] : ['Settled', 'ok'],
      to: { label: 'Account', name: c.name, lines: [[c.organisation, c.command, c.unit].filter(Boolean).join(' · '), c.contactName ? 'Attn: ' + c.contactName : '', c.contactPhone] },
      meta: [['Payment terms', c.termsDays + ' days'], ['Filtered by', filter || '']],
      cols: [['Ref'], ['Date'], ['Guest / service'], ['Amount', 'r'], ['Paid', 'r'], ['Owed', 'r'], ['Due']],
      rows: items.map(i => [`${E(i.ref)}${i.groupId ? '<small>G-' + i.groupId + '</small>' : ''}`, E(fullD(i.date)), `${E(i.guest || '')}<small>${E(i.dept)} · ${E(i.description)}</small>`,
        money(i.amount), money(i.paid + i.writtenOff), money(i.owed), E(i.due ? fullD(i.due) : '')]),
      totals: [['Total charged', money(amt)], ['Balance due', money(owed), true]] });
  }


  /* =====================================================================
     group bookings
     ===================================================================== */
  screen('groups', {
    head: () => C.head('Front desk', 'Group bookings', 'One request for several rooms and guests, from a military unit, agency, NGO or company. Each guest gets their own booking, all linked to the group and, if approved, its corporate account.',
      `<button class="btn primary" data-x="grp-new"><svg class="i"><use href="#i-plus"/></svg>New group</button>`),
    load: () => call('groups'),
    draw: list => `<div class="card">${tbl(['Group', 'Account', 'Dates', 'Rooms', 'Billing', 'Total'], list.map(g => `<tr data-x="grp" data-id="${g.id}" style="cursor:pointer">
      <td><b>${E(g.name)}</b><div class="small">${ref.G(g.id)} · ${E(g.repName)} · ${E(g.repPhone)}</div></td><td>${E(g.account || '—')}</td>
      <td class="num">${C.fmtD(g.checkIn)} → ${C.fmtD(g.checkOut)}</td><td class="num">${g.rooms}</td><td>${g.billing === 'corporate' ? 'Corporate posting' : 'Each guest pays'}</td>${R(N(g.total))}</tr>`), 'No group bookings yet.')}</div>`,
  });
  function groupLines(lines, nightsN, pct) {
    return lines.map((l, i) => { const t = C.S.types.find(x => x.id === +l.typeId) || C.S.types[0] || { rate: 0, maxGuests: 2 };
      return `<div class="g-line" data-i="${i}" style="display:grid;grid-template-columns:1.3fr 1.4fr 1fr .6fr auto;gap:8px;align-items:end;margin-bottom:8px">
        <div><label>Room type</label><select data-k="typeId">${C.S.types.map(x => `<option value="${x.id}"${x.id === +l.typeId ? ' selected' : ''}>${E(x.name)}</option>`).join('')}</select></div>
        <div><label>Guest name</label><input data-k="guest" value="${E(l.guest)}" placeholder="Name on the booking"></div>
        <div><label>Phone</label><input data-k="phone" type="tel" value="${E(l.phone)}" placeholder="Optional"></div>
        <div><label>Guests</label><select data-k="guests">${C.opt(Array.from({ length: t.maxGuests || 2 }, (_, k) => String(k + 1)), String(Math.min(l.guests, t.maxGuests || 2)))}</select></div>
        <button type="button" class="btn ghost sm" data-del="${i}" aria-label="Remove room" ${lines.length === 1 ? 'disabled' : ''}>✕</button></div>`; }).join('');
  }
  function groupForm(existing) {
    const lines = [{ typeId: (C.S.types[0] || {}).id, guest: '', phone: '', guests: 1 }];
    const accounts = (C.S.corporates || []).filter(c => c.active);
    C.openModal(existing ? `Add rooms · ${existing.name}` : 'New group booking', `<form class="form" id="fGr" novalidate>
      ${existing ? `<div class="full"><p class="muted">${C.fmtD(existing.checkIn)} → ${C.fmtD(existing.checkOut)} · ${existing.billing === 'corporate' ? 'posted to the account' : 'each guest pays'}</p></div>` : `
      <div class="full"><label for="grN">Group or event name</label><input id="grN" placeholder="e.g. 061 Comms Group course, Jan 2027"></div>
      <div><label for="grA">Corporate account</label><select id="grA"><option value="">None (private group)</option>${accounts.map(c => `<option value="${c.id}">${E(c.name)}${c.postingApproved ? '' : ' (not approved for posting)'}</option>`).join('')}</select></div>
      <div><label for="grB">Billing</label><select id="grB"><option value="individual">Each guest pays</option><option value="corporate">Post to the account</option></select></div>
      <div><label for="grR">Representative</label><input id="grR" placeholder="Who requested the booking"></div>
      <div><label for="grP">Representative's phone</label><input id="grP" type="tel"></div>
      <div><label for="grI">Arrival</label><input id="grI" type="date" value="${today()}" min="${today()}"></div>
      <div><label for="grO">Departure</label><input id="grO" type="date" value="${C.addDays(today(), 1)}"></div>`}
      <div class="full"><label>Rooms (one line per room)</label><div id="grL"></div>
        <button type="button" class="btn line sm" id="grAdd"><svg class="i"><use href="#i-plus"/></svg>Add a room</button></div>
      ${existing ? '' : '<div class="full"><label for="grX">Special requirements</label><textarea id="grX" rows="2"></textarea></div>'}
      <div class="full"><div class="total"><span class="muted" id="grTL">Group total</span><b id="grT">₦0</b></div><p class="hint" id="grH"></p><p class="err" id="grE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${existing ? 'Add rooms' : 'Create group'}</button></div></form>`, () => {
      const acct = () => existing ? accounts.find(c => c.id === existing.corporateId) : accounts.find(c => c.id === +C.$('grA').value);
      const dates = () => existing ? [existing.checkIn, existing.checkOut] : [C.$('grI').value, C.$('grO').value];
      const read = () => C.$$('.g-line').forEach(row => { const l = lines[+row.dataset.i]; C.$$('[data-k]', row).forEach(x => l[x.dataset.k] = x.dataset.k === 'typeId' || x.dataset.k === 'guests' ? +x.value : x.value); });
      const draw = () => { C.$('grL').innerHTML = groupLines(lines); tot(); };
      const tot = () => {
        const a = acct(), [ci, co] = dates(), n = C.nights(ci, co), pct = a && ['Military', 'Paramilitary', 'NGO'].includes(a.category) ? (C.POL().discounts[a.category] || 0) : 0;
        const gross = lines.reduce((s, l) => s + ((C.S.types.find(x => x.id === +l.typeId) || {}).rate || 0) * n, 0);
        C.$('grT').textContent = pct ? `${N(gross)} − ${pct}% = ${N(gross * (1 - pct / 100))}` : N(gross);
        C.$('grTL').textContent = `${pl(lines.length, 'room')} · ${pl(n, 'night')}`;
        if (!existing) { const corp = C.$('grB').value === 'corporate';
          C.$('grH').textContent = corp && a && !a.postingApproved ? `${a.name} is not approved for posting yet. A manager approves it on the Corporate page.` : corp && !a ? 'Choose the corporate account to post to.' : pct ? `${a.category} rate: ${pct}% off every room.` : ''; }
      };
      C.$('grL').addEventListener('input', () => { read(); tot(); });
      C.$('grL').addEventListener('change', e => { if (e.target.dataset.k === 'typeId') { read(); draw(); } });
      C.$('grL').addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (d) { read(); lines.splice(+d.dataset.del, 1); draw(); } });
      C.$('grAdd').addEventListener('click', () => { read(); const last = lines[lines.length - 1]; lines.push({ typeId: last.typeId, guest: '', phone: '', guests: 1 }); draw(); });
      if (!existing) ['grA', 'grB', 'grI', 'grO'].forEach(id => C.$(id).addEventListener('input', tot));
      draw();
      C.$('fGr').addEventListener('submit', async e => {
        e.preventDefault(); read();
        const body = existing ? { id: existing.id, rooms: lines } : { name: C.$('grN').value.trim(), corporateId: +C.$('grA').value || null, billing: C.$('grB').value,
          repName: C.$('grR').value.trim(), repPhone: C.$('grP').value.trim(), checkIn: C.$('grI').value, checkOut: C.$('grO').value, notes: C.$('grX').value.trim(), rooms: lines };
        if (!existing) {
          if (!body.name) return err('grE')('Name the group.');
          if (!body.repName || body.repPhone.replace(/\D/g, '').length < 7) return err('grE')("Enter the representative's name and phone.");
          if (body.billing === 'corporate' && !body.corporateId) return err('grE')('Choose the corporate account to post to.');
        }
        let g; try { g = await busy(e.submitter, () => call('saveGroup', body)); } catch (x) { return err('grE')(C.friendly(x)); }
        try { C.S = await C.DB.load(); } catch (_) {}
        C.closeModal(); C.toast(`${ref.G(g.id)}: ${pl(g.reservations.length, 'room')} booked`); groupDetail(g.id); if (current() === 'groups') refresh();
      });
    });
  }
  async function groupDetail(id) {
    let g; try { g = await call('group', { id }); } catch (e) { return C.toast(C.friendly(e), true); }
    const live = g.reservations.filter(r => !['cancelled', 'expired'].includes(r.status));
    C.openModal(`${ref.G(g.id)} · ${g.name}`, `<dl class="dl">
      <dt>Representative</dt><dd>${E(g.repName)} · ${E(g.repPhone)}${g.repEmail ? ' · ' + E(g.repEmail) : ''}</dd>
      <dt>Dates</dt><dd>${C.fmtLong(g.checkIn)} → ${C.fmtLong(g.checkOut)}</dd>
      <dt>Billing</dt><dd>${g.billing === 'corporate' ? `Posted to <b>${E(g.account ? g.account.name : '')}</b>` : 'Each guest pays'}${g.account && g.billing !== 'corporate' ? ` · account ${E(g.account.name)}` : ''}</dd>
      ${g.notes ? `<dt>Requirements</dt><dd>${E(g.notes)}</dd>` : ''}
      <dt>Total</dt><dd class="num"><b>${N(live.reduce((s, r) => s + r.amount, 0))}</b> · ${pl(live.length, 'room')}</dd></dl>
      ${tbl(['Booking', 'Guest', 'Room', 'Status', 'Amount'], g.reservations.map(r => { r = C.named(r); return `<tr data-x="res" data-id="${r.id}" style="cursor:pointer"><td class="small">${ref.R(r.id)}</td><td>${E(r.guest)}</td>
        <td>${E(r.type)}${r.unit ? ' · ' + E(r.unit) : ''}</td><td>${C.pill(r.status, C.STATUS_RES)}</td>${R(N(r.amount))}</tr>`; }))}
      <div class="m-foot"><button class="btn ghost left" id="gPrint">Print rooming list</button>${isRole('Front desk', 'Manager') ? '<button class="btn primary" id="gAdd">Add rooms</button>' : ''}</div>`, b => {
      C.$$('[data-x="res"]', b).forEach(x => x.addEventListener('click', () => { const r = C.resById(+x.dataset.id); r ? C.resDetail(r.id) : C.toast('Open it from Reservations', true); }));
      C.$('gAdd') && C.$('gAdd').addEventListener('click', () => groupForm(g));
      C.$('gPrint').addEventListener('click', () => printDoc({ title: 'Rooming list', no: ref.G(g.id),
        to: { label: 'Group', name: g.name, lines: [`Representative: ${g.repName || ''} ${g.repPhone || ''}`, g.account ? 'Account: ' + g.account.name : ''] },
        meta: [['Arrival', fullD(g.checkIn)], ['Departure', fullD(g.checkOut)], ['Rooms', String(g.reservations.length)]],
        cols: [['Booking'], ['Guest'], ['Room type'], ['Room'], ['Status'], ['Amount', 'r']],
        rows: g.reservations.map(r => ['R-' + r.id, E(r.guest), E((C.S.types.find(t => t.id === r.typeId) || {}).name || ''), E(r.unit || '—'), E(C.STATUS_RES[r.status]), money(r.amount)]),
        totals: [['Total', money(g.reservations.reduce((s, r) => s + r.amount, 0)), true]] }));
    });
  }

  /* =====================================================================
     approvals (manager) and finance (accounts, manager)
     ===================================================================== */
  const adjRow = (a, decide) => `<tr><td>${E(a.kind)}</td><td>${E(a.guest || '')}<div class="small">${a.reservationId ? ref.R(a.reservationId) : ref.S(a.chargeId)}</div></td><td class="small">${E(a.reason)}${a.method ? ' · by ' + E(a.method) : ''}<br>asked by ${E(C.who(a.requestedBy) || 'staff')} ${C.when(a.requestedAt)}</td>${R(N(a.amount))}
    <td style="text-align:right;white-space:nowrap">${decide ? `<button class="btn primary sm" data-x="adj-ok" data-id="${a.id}">Approve</button> <button class="btn line sm" data-x="adj-no" data-id="${a.id}">Reject</button>` : statusPill('pending', 'Awaiting manager')}</td></tr>`;
  const reqRow = q => `<tr data-x="req" data-id="${q.id}" style="cursor:pointer"><td><b>${ref.Q(q.id)}</b> · ${E(q.dept)}<div class="small">${E(q.purpose)}</div></td><td class="num">${C.fmtD(q.dateRequired)}</td><td>${reqPill(q.status, q.trip)}${q.trip ? '<div class="small">Market trip</div>' : ''}</td>${R(N(q.actualTotal ?? q.estTotal))}</tr>`;
  screen('approvals', {
    head: () => C.head('Management', 'Approvals', 'Everything waiting on a manager, and the rules the portal follows.'),
    load: async () => ({ f: await call('finance'), p: await call('policy') }),
    draw: ({ f, p }) => {
      const reqs = f.requisitions.filter(q => ['pending', 'reviewed'].includes(q.status) || (q.trip && q.status === 'purchased'));
      const n = f.corporatesToApprove.length + f.adjustments.length + f.quotes.length + reqs.length;
      return `<div class="grid g4">${C.kpi('Waiting on you', 'i-shield', n, n ? 'Items below' : 'All clear')}${C.kpi('Transfers to verify', 'i-naira', f.unverified.length, N(f.unverified.reduce((s, x) => s + x.amount, 0)), true)}
        ${C.kpi('Corporate receivable', 'i-building', N(f.corporates.reduce((s, c) => s + c.balance.owed, 0)), `${N(f.corporates.reduce((s, c) => s + c.balance.overdue, 0))} overdue`, true)}
        ${C.kpi('Guests owing', 'i-user', N(f.guestBalances.reduce((s, g) => s + g.owed, 0)), pl(f.guestBalances.length, 'guest'), true)}</div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="ch"><div><h3>Corporate accounts to approve</h3><p>Posting is off until you approve</p></div></div>
          ${tbl(['Account', 'Category', ''], f.corporatesToApprove.map(c => `<tr data-x="corp" data-id="${c.id}" style="cursor:pointer"><td><b>${E(c.name)}</b><div class="small">${E(c.organisation)}</div></td><td>${E(c.category)}</td><td style="text-align:right"><span class="btn line sm">Review</span></td></tr>`), 'None waiting.')}</div>
        <div class="card"><div class="ch"><div><h3>Banquet prices to approve</h3><p>Negotiated quotes from the front desk</p></div></div>
          ${tbl(['Booking', 'Date', 'Quoted'], f.quotes.map(k => `<tr data-x="quote" data-id="${k.id}" style="cursor:pointer"><td><b>C-${k.id}</b> · ${E(k.client)}<div class="small">${E(k.eventType || '')}</div></td><td class="num">${C.fmtD(k.date)}<div class="small">${E(k.venue || 'Hall')}</div></td>${R(N(k.amount))}</tr>`), 'None waiting.')}</div>
      </div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Refunds &amp; write-offs</h3><p>Requested by staff</p></div></div>${tbl(['Type', 'Guest', 'Reason', 'Amount', ''], f.adjustments.map(a => adjRow(a, true)), 'None waiting.')}</div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Requisitions to approve</h3><p>Kitchen and bar requests, and market trips to authorise</p></div><a class="btn ghost sm" href="#requisitions">All requisitions →</a></div>${tbl(['Requisition', 'Needed', 'Status', 'Estimate'], reqs.map(reqRow), 'None waiting.')}</div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Policies</h3><p>Decisions from the client's workflow document. Changes are recorded in the audit log.</p></div></div>
        <form class="form" id="fPol" novalidate>
          <div><label for="poM">Military discount (%)</label><input id="poM" type="number" min="0" max="90" value="${p.discounts.Military}"></div>
          <div><label for="poP">Paramilitary discount (%)</label><input id="poP" type="number" min="0" max="90" value="${p.discounts.Paramilitary}"></div>
          <div><label for="poN">NGO discount (%)</label><input id="poN" type="number" min="0" max="90" value="${p.discounts.NGO}"></div>
          <div><label for="poS">Room-service charge (%)</label><input id="poS" type="number" min="0" max="50" value="${p.roomServicePct}"></div>
          <div><label for="poR">Restaurant dine-in service charge (%)</label><input id="poR" type="number" min="0" max="50" value="${p.diningServicePct || 0}"><p class="hint">Tables and takeaway only. 0 = none.</p></div>
          <div><label for="poT">Corporate charges above this need a manager (₦)</label><input id="poT" type="number" min="0" step="1000" value="${p.postingApprovalAbove || 0}"><p class="hint">0 = no threshold.</p></div>
          <div><label for="poH">Phone booking deadline (hour, 24h)</label><input id="poH" type="number" min="6" max="23" value="${p.deadlineHour}"></div>
          <div><label for="poD">Banquet deposit to confirm (%)</label><input id="poD" type="number" min="0" max="100" value="${p.banquetDeposit}"></div>
          <div class="full"><label for="poC">Check-out while the guest still owes</label><select id="poC"><option value="manager"${p.checkoutBalance === 'manager' ? ' selected' : ''}>Only a manager can allow it</option><option value="anyone"${p.checkoutBalance === 'anyone' ? ' selected' : ''}>Front desk may allow it</option></select>
            <p class="hint">Discounts apply to accommodation only. Corporate-billed guests can always check out; their balance stays on the account.</p><p class="err" id="poE"></p></div>
          <div class="full" style="text-align:right"><button class="btn primary">Save policies</button></div></form></div>`;
    },
    mount: el => C.$('fPol', el) && C.$('fPol').addEventListener('submit', async e => {
      e.preventDefault();
      const v = id => +C.$(id).value;
      try { await busy(e.submitter, () => call('savePolicy', { discounts: { Military: v('poM'), Paramilitary: v('poP'), NGO: v('poN') }, roomServicePct: v('poS'), diningServicePct: v('poR'), postingApprovalAbove: v('poT'), deadlineHour: v('poH'), banquetDeposit: v('poD'), checkoutBalance: C.$('poC').value })); }
      catch (x) { return err('poE')(C.friendly(x)); }
      C.toast('Policies saved'); try { C.S = await C.DB.load(); } catch (_) {}
    }),
  });

  screen('finance', {
    head: () => C.head('Accounts', 'Finance', 'Money owed to the club, payments to verify, expenses and cashier shifts.',
      `<button class="btn line" data-x="exp-new"><svg class="i"><use href="#i-plus"/></svg>Record expense</button><a class="btn line" href="#reports"><svg class="i"><use href="#i-chart"/></svg>Reports</a>`),
    load: async () => ({ f: await call('finance'), e: await call('expenses', {}) }),
    draw: ({ f, e }) => {
      const corpOwed = f.corporates.reduce((s, c) => s + c.balance.owed, 0), guestOwed = f.guestBalances.reduce((s, g) => s + g.owed, 0);
      const toRecord = f.requisitions.filter(q => q.status === 'received'), shiftsOff = f.shifts.filter(s => s.closedAt && Math.abs(s.difference) >= 1);
      return `<div class="grid g4">${C.kpi('Corporate receivable', 'i-building', N(corpOwed), `${N(f.corporates.reduce((s, c) => s + c.balance.overdue, 0))} overdue`, true)}
        ${C.kpi('Guests owing', 'i-user', N(guestOwed), pl(f.guestBalances.length, 'guest'), true)}
        ${C.kpi('Transfers to verify', 'i-naira', f.unverified.length, N(f.unverified.reduce((s, x) => s + x.amount, 0)), true)}
        ${C.kpi('Expenses', 'i-wallet', N(f.expenses.today), `Today · ${N(f.expenses.month)} in 30 days`, true)}</div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Transfers awaiting verification</h3><p>Confirm each once the money shows in the bank. Phone bookings are confirmed by a verified payment.</p></div></div>
        ${tbl(['Date', 'Paid by', 'Reference', 'Department', 'Taken by', 'Amount', ''], f.unverified.map(p => `<tr><td class="num">${C.fmtD(p.date)}</td><td>${E(p.guest)}</td><td class="small">${E(p.reservationId ? ref.R(p.reservationId) : p.orderId ? 'O-' + p.orderId : p.conferenceId ? 'C-' + p.conferenceId : '—')}</td>
          <td>${E(p.dept)}</td><td class="small">${E(C.who(p.createdBy) || '—')}</td>${R(N(p.amount))}<td style="text-align:right"><button class="btn primary sm" data-verify="${p.id}">Verify</button></td></tr>`), 'Nothing to verify.')}</div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="ch"><div><h3>Corporate accounts</h3><p>Balances and ageing</p></div><a class="btn ghost sm" href="#corporate">All →</a></div>
          ${tbl(['Account', 'Owed', 'Ageing'], f.corporates.filter(c => c.balance.owed > 0).sort((a, b) => b.balance.owed - a.balance.owed).map(c => `<tr data-x="corp" data-id="${c.id}" style="cursor:pointer"><td><b>${E(c.name)}</b></td>${R(N(c.balance.owed))}<td class="small">${ageing(c.balance)}</td></tr>`), 'No corporate balances.')}</div>
        <div class="card"><div class="ch"><div><h3>Guest balances</h3><p>In-house and departed guests who still owe</p></div></div>
          ${tbl(['Guest', 'Status', 'Owed'], f.guestBalances.map(g => `<tr data-x="folio" data-id="${g.id}" style="cursor:pointer"><td><b>${E(g.guest)}</b><div class="small">${ref.R(g.id)}${g.room ? ' · room ' + E(g.room) : ''}</div></td><td>${C.pill(g.status, C.STATUS_RES)}</td>${R(N(g.owed))}</tr>`), 'No guest balances.')}</div>
      </div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><div class="ch"><div><h3>Refunds &amp; write-offs</h3><p>Waiting for a manager</p></div></div>${tbl(['Type', 'Guest', 'Reason', 'Amount', ''], f.adjustments.map(a => adjRow(a, C.role === 'Manager')), 'None waiting.')}</div>
        <div class="card"><div class="ch"><div><h3>Purchases to record</h3><p>Received kitchen and bar requisitions</p></div><a class="btn ghost sm" href="#requisitions">Requisitions →</a></div>${tbl(['Requisition', 'Needed', 'Status', 'Spent'], toRecord.map(reqRow), 'Nothing to record.')}</div>
      </div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Cashier shifts</h3><p>Last 7 days${shiftsOff.length ? ` · <b style="color:var(--bad)">${pl(shiftsOff.length, 'shift')} did not balance</b>` : ''}</p></div></div>
        ${tbl(['Staff', 'Opened', 'Closed', 'Cash', 'POS', 'Transfer', 'Expected', 'Counted', 'Difference'], f.shifts.map(s => `<tr><td><b>${E(C.who(s.staffId) || 'Staff')}</b></td><td class="small">${C.when(s.openedAt)}</td><td class="small">${s.closedAt ? C.when(s.closedAt) : statusPill('ok', 'Open', 'checked-in')}</td>
          ${R(N(s.cash))}${R(N(s.pos))}${R(N(s.transfer))}${R(N(s.expected))}${R(s.counted == null ? '—' : N(s.counted))}${R(s.difference == null ? '—' : `<b${Math.abs(s.difference) >= 1 ? ' style="color:var(--bad)"' : ''}>${s.difference > 0 ? '+' : ''}${N(s.difference)}</b>`)}</tr>`), 'No shifts in the last 7 days.')}</div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Expenses</h3><p>Last 30 days · ${N(e.reduce((s, x) => s + x.amount, 0))}</p></div></div>
        ${tbl(['Date', 'Category', 'Description', 'Method', 'By', 'Amount'], e.slice(0, 80).map(x => `<tr><td class="num">${C.fmtD(x.date)}</td><td>${E(x.category)}</td><td class="small">${E(x.description)}</td><td>${E(x.method)}</td><td class="small">${E(C.who(x.createdBy) || '—')}</td>${R(N(x.amount))}</tr>`), 'No expenses recorded.')}</div>`;
    },
  });
  function expenseForm() {
    C.openModal('Record expense', `<form class="form" id="fEx" novalidate>
      <div><label for="exD">Date</label><input id="exD" type="date" value="${today()}" max="${today()}"></div>
      <div><label for="exC">Category</label><input id="exC" list="exCL" placeholder="e.g. Fuel, Repairs, Utilities"><datalist id="exCL">${['Fuel', 'Repairs & maintenance', 'Utilities', 'Cleaning supplies', 'Transport', 'Salaries & allowances', 'Other'].map(c => `<option value="${c}">`).join('')}</datalist></div>
      <div class="full"><label for="exT">Description</label><input id="exT"></div>
      <div><label for="exA">Amount (₦)</label><input id="exA" type="number" min="1" step="100"></div>
      <div><label for="exM">Paid by</label><select id="exM">${C.opt(C.METHODS, 'Cash')}</select></div>
      <div class="full"><p class="hint">Kitchen and bar purchases are recorded from their requisitions instead.</p><p class="err" id="exE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save expense</button></div></form>`, () => {
      C.$('fEx').addEventListener('submit', async e => {
        e.preventDefault();
        const body = { date: C.$('exD').value, category: C.$('exC').value.trim(), description: C.$('exT').value.trim(), amount: +C.$('exA').value, method: C.$('exM').value };
        if (!body.category || !body.description || !(body.amount > 0)) return err('exE')('Fill in the category, description and amount.');
        try { await busy(e.submitter, () => call('saveExpense', body)); } catch (x) { return err('exE')(C.friendly(x)); }
        C.closeModal(); C.toast(`${N(body.amount)} expense recorded`); refresh();
      });
    });
  }

  /* =====================================================================
     cashier shift
     ===================================================================== */
  screen('shift', {
    head: () => C.head('Cashier', 'My shift', 'Open your shift with the float in the drawer. When you hand over, count the cash and close it. Accounts sees any difference.'),
    load: () => call('myShift'),
    draw: s => s ? `<div class="grid g4">${C.kpi('Opened', 'i-clock', C.when(s.openedAt).split(' ').pop(), C.when(s.openedAt).split(' ').slice(0, 2).join(' '), true)}
        ${C.kpi('Cash taken', 'i-naira', N(s.cash), `Float ${N(s.float)}`, true)}${C.kpi('POS & transfer', 'i-wallet', N(s.pos + s.transfer), `${pl(s.payments, 'payment')} this shift`, true)}
        ${C.kpi('Cash expected', 'i-check', N(s.expected), 'Float + cash taken', true)}</div>
      <div class="card" style="margin-top:16px;max-width:560px"><div class="ch"><div><h3>Close shift</h3><p>Count the cash in the drawer</p></div></div>
        <form class="form" id="fShC" novalidate><div><label for="shC">Cash counted (₦)</label><input id="shC" type="number" min="0" step="50" inputmode="numeric"></div>
          <div><label for="shN">Note</label><input id="shN" placeholder="Optional"></div><div class="full"><p class="hint" id="shH"></p><p class="err" id="shE"></p></div>
          <div class="full" style="text-align:right"><button class="btn primary">Close shift</button></div></form></div>`
      : `<div class="card" style="max-width:560px"><div class="ch"><div><h3>Open a shift</h3><p>You have no open shift. Payments you take are counted against your shift once it is open.</p></div></div>
        <form class="form" id="fShO" novalidate><div><label for="shF">Opening float (₦)</label><input id="shF" type="number" min="0" step="50" value="0"></div><div class="full"><p class="err" id="shE"></p></div>
          <div class="full" style="text-align:right"><button class="btn primary">Open shift</button></div></form></div>`,
    mount: (el, s) => {
      const fo = C.$('fShO'), fc = C.$('fShC');
      fo && fo.addEventListener('submit', async e => { e.preventDefault();
        try { await busy(e.submitter, () => call('openShift', { float: +C.$('shF').value || 0 })); } catch (x) { return err('shE')(C.friendly(x)); }
        C.toast('Shift opened'); refresh(); });
      if (fc) {
        C.$('shC').addEventListener('input', () => { const d = (+C.$('shC').value || 0) - s.expected; C.$('shH').textContent = C.$('shC').value === '' ? '' : Math.abs(d) < 1 ? 'Balanced.' : `${d > 0 ? 'Over' : 'Short'} by ${N(Math.abs(d))}.`; });
        fc.addEventListener('submit', async e => { e.preventDefault();
          if (C.$('shC').value === '') return err('shE')('Enter the cash you counted.');
          let out; try { out = await busy(e.submitter, () => call('closeShift', { counted: +C.$('shC').value, notes: C.$('shN').value.trim() })); } catch (x) { return err('shE')(C.friendly(x)); }
          C.toast(Math.abs(out.difference) < 1 ? 'Shift closed and balanced' : `Shift closed · ${out.difference > 0 ? 'over' : 'short'} by ${N(Math.abs(out.difference))}`, Math.abs(out.difference) >= 1); refresh(); });
      }
    },
  });

  /* =====================================================================
     requisitions
     ===================================================================== */
  const REQ_ST = { pending: ['Waiting for review', 'pending'], reviewed: ['Reviewed · needs approval', 'confirmed'], approved: ['Approved · to buy', 'preparing'], rejected: ['Rejected', 'cancelled'],
    returned: ['Returned for changes', 'pending'], purchased: ['Bought · to receive', 'preparing'], received: ['Received · to record', 'served'], recorded: ['Recorded by Accounts', 'checked-out'] };
  const reqLabel = (st, trip) => trip && st === 'purchased' ? 'Bought · needs authorising' : (REQ_ST[st] || [st])[0];
  const reqPill = (st, trip) => statusPill(st, reqLabel(st, trip), (REQ_ST[st] || [])[1]);
  const rate = (amt, qty) => qty > 0 ? amt / qty : 0;
  let reqFilter = 'open', spendRange = 'month', spendDept = '';
  const spendDates = () => {
    const t = today(), d = new Date(t + 'T12:00:00'), iso = x => x.toISOString().slice(0, 10);
    if (spendRange === 'week') { const m = new Date(d); m.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [iso(m), t]; }
    if (spendRange === '30') return [C.addDays(t, -29), t];
    if (spendRange === 'last') { const a = new Date(d.getFullYear(), d.getMonth() - 1, 1, 12), z = new Date(d.getFullYear(), d.getMonth(), 0, 12); return [iso(a), iso(z)]; }
    return [t.slice(0, 8) + '01', t];
  };
  screen('requisitions', {
    head: () => C.head('Purchasing', 'Requisitions', {
      Restaurant: 'Ask before buying, or record a market trip afterwards with what you paid (NAF Form S5009). A manager approves or authorises it. Spending shows what the kitchen spends each week.',
      Bar: 'Ask for drinks and bar supplies. The bar supervisor reviews, a manager approves, then the supply officer buys them.',
      'Supply officer': 'Buy approved bar requests, upload the receipts, then receive the goods into stock.',
      Accounts: 'Record the spending on purchases once the items are received.' }[C.role] || 'Kitchen and bar purchase requests through review, approval, purchase, receiving and accounts.',
      isRole('Kitchen', 'Restaurant', 'Bar', 'Manager') ? `<button class="btn line" data-x="req-trip"><svg class="i"><use href="#i-cart"/></svg>Record market trip</button> <button class="btn primary" data-x="req-new"><svg class="i"><use href="#i-plus"/></svg>New requisition</button>` : ''),
    load: async () => {
      const list = await call('requisitions');
      if (reqFilter !== 'spend') return { list };
      const [from, to] = spendDates();
      return { list, spend: await call('reqSpend', { from, to, dept: spendDept }) };
    },
    draw: ({ list, spend }) => {
      const open = list.filter(q => !['recorded', 'rejected'].includes(q.status)), shown = reqFilter === 'open' ? open : list;
      const chips = `<div class="toolbar"><div class="chips"><button class="chip${reqFilter === 'open' ? ' on' : ''}" data-x="rq-f" data-f="open">Open<span>${open.length}</span></button><button class="chip${reqFilter === 'all' ? ' on' : ''}" data-x="rq-f" data-f="all">All<span>${list.length}</span></button>
        <button class="chip${reqFilter === 'spend' ? ' on' : ''}" data-x="rq-f" data-f="spend">Spending</button></div></div>`;
      if (reqFilter !== 'spend' || !spend) return chips + `<div class="card">${tbl(['Requisition', 'Date', 'Status', 'Amount'], shown.map(reqRow), 'No requisitions.')}</div>`;
      return chips + spendView(spend);
    },
  });
  function spendView(d) {
    const total = d.trips.reduce((a, t) => a + (t.actualTotal || 0), 0), n = d.trips.length;
    const ranges = [['week', 'This week'], ['month', 'This month'], ['last', 'Last month'], ['30', 'Last 30 days']];
    const chg = i => { if (i.prevRate == null || !i.prevRate) return '<span class="small muted">—</span>'; const p = (i.lastRate - i.prevRate) / i.prevRate * 100;
      return `<span style="color:${p > 0 ? 'var(--bad)' : 'var(--ok)'};font-weight:600">${p > 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}%</span><div class="small">was ${N(i.prevRate)}</div>`; };
    return `<div class="toolbar" style="margin-top:-6px"><div class="chips">${ranges.map(([k, l]) => `<button class="chip${spendRange === k ? ' on' : ''}" data-x="rq-r" data-r="${k}">${l}</button>`).join('')}</div>
        ${isRole('Manager', 'Accounts') ? `<div class="chips">${[['', 'Kitchen & bar'], ['Kitchen', 'Kitchen'], ['Bar', 'Bar']].map(([k, l]) => `<button class="chip${spendDept === k ? ' on' : ''}" data-x="rq-d" data-d="${k}">${l}</button>`).join('')}</div>` : ''}
        <button class="btn line sm" data-x="rq-print"><svg class="i"><use href="#i-print"/></svg>Print report</button></div>
      <p class="hint" style="margin:0 0 12px">${fullD(d.from)} to ${fullD(d.to)} · ${d.depts.join(' and ')} · each purchase counts from the day it was bought</p>
      <div class="grid g4">${C.kpi('Spent', 'i-naira', N(total), `${d.depts.join(' & ')} purchases`, true)}${C.kpi('Market trips', 'i-cart', n, n ? `${(n / Math.max(1, d.weeks.length)).toFixed(1)} a week on average` : 'None in this period', true)}
        ${C.kpi('Average a trip', 'i-wallet', N(n ? total / n : 0), 'Per purchase', true)}${C.kpi('Prices up', 'i-alert', d.items.filter(i => i.prevRate && i.lastRate > i.prevRate).length, 'Items dearer than last time', true)}</div>
      <div class="grid spend-g" style="margin-top:16px;align-items:start">
        <div class="card"><div class="ch"><div><h3>By week</h3><p>Weeks start on Monday</p></div></div>${tbl(['Week of', 'Trips', 'Spent'], d.weeks.map(w => `<tr><td>${fullD(w.week)}</td><td class="num">${w.trips}</td>${R(`<b>${N(w.spent)}</b>`)}</tr>`), 'No purchases.')}</div>
        <div class="card"><div class="ch"><div><h3>Trips</h3><p>Tap one to see the items</p></div></div>${tbl(['Date', 'Market / supplier', 'Amount'], d.trips.map(t => `<tr data-x="req" data-id="${t.id}" style="cursor:pointer"><td>${C.fmtD(t.purchasedAt.slice(0, 10))}<div class="small">${ref.Q(t.id)} · ${E(t.dept)}</div></td>
          <td>${E(t.supplier || '—')}<div class="small">${pl(t.items, 'item')} · ${E(C.who(t.purchasedBy) || 'staff')}${t.status === 'purchased' && t.trip ? ' · needs authorising' : ''}</div></td>${R(`<b>${N(t.actualTotal)}</b>`)}</tr>`), 'No purchases.')}</div></div>
      <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Items and prices</h3><p>What was bought, and how the price changed since the time before</p></div></div>
        ${tbl(['Item', 'Bought', 'Spent', 'Last price', 'Change', 'Range'], d.items.map(i => `<tr><td><b>${E(i.name)}</b><div class="small">${pl(i.times, 'purchase')}</div></td><td class="num">${+i.qty.toFixed(3)} ${E(i.unit)}</td>${R(`<b>${N(i.spent)}</b>`)}
          <td class="num">${N(i.lastRate)}<div class="small">per ${E(i.unit)} · ${C.fmtD(i.lastDate)}</div></td><td class="num">${chg(i)}</td><td class="num small">${i.minRate === i.maxRate ? N(i.minRate) : `${N(i.minRate)} – ${N(i.maxRate)}`}</td></tr>`), 'No items bought in this period.')}</div>`;
  }
  function printSpend() {
    const d = (cache.requisitions || {}).spend; if (!d) return;
    const total = d.trips.reduce((a, t) => a + (t.actualTotal || 0), 0);
    const changes = d.items.filter(i => i.prevRate).map(i => `${E(i.name)} ${money(i.prevRate)} → ${money(i.lastRate)} per ${E(i.unit)}`);
    printDoc({ title: 'Purchases report', no: `${fullD(d.from)} – ${fullD(d.to)}`, to: { label: 'Department', name: d.depts.join(' & '), lines: [pl(d.trips.length, 'purchase')] },
      meta: [['From', fullD(d.from)], ['To', fullD(d.to)]],
      cols: [['Date'], ['Ref'], ['Market / supplier'], ['Bought by'], ['Amount', 'r']],
      rows: d.trips.slice().reverse().map(t => [fullD(t.purchasedAt.slice(0, 10)), ref.Q(t.id), E(t.supplier || '—') + `<small>${pl(t.items, 'item')}</small>`, E(C.who(t.purchasedBy) || 'staff'), money(t.actualTotal)]),
      totals: [...d.weeks.slice().reverse().map(w => [`Week of ${fullD(w.week)}`, money(w.spent)]), ['Total spent', money(total), true]],
      note: `<b>Price changes:</b> ${changes.length ? changes.join('; ') : 'none in this period.'}`,
      foot: 'Kitchen and bar purchases from the NAF Club staff portal.' });
  }
  function printReq(q) {
    const bought = q.items.some(i => i.boughtQty != null);
    const rows = q.items.map((i, k) => { const qty = bought ? (i.boughtQty ?? 0) : i.qty, amt = bought ? (i.actualCost ?? 0) : i.estCost;
      return [String(k + 1), `<b>${E(i.name)}</b>`, `${+(+qty).toFixed(3)} ${E(i.unit)}`, money(rate(amt, qty)), money(amt)]; });
    const total = q.actualTotal ?? q.estTotal;
    printDoc({ title: 'Store requisition form', no: `NAF Form S5009 · ${ref.Q(q.id)}`, status: [reqLabel(q.status, q.trip), { rejected: 'bad', recorded: 'ok', received: 'ok', returned: 'warn', pending: 'warn' }[q.status] || 'info'],
      to: { label: 'Department', name: `${q.dept} store`, lines: [q.supplier ? `Bought at: ${q.supplier}` : '', q.trip ? 'Recorded after the market trip' : ''] },
      dateLabel: bought ? 'Date bought' : 'Date required', date: fullD(bought && q.purchasedAt ? q.purchasedAt.slice(0, 10) : q.dateRequired),
      meta: [['Requested by', C.who(q.requestedBy) || ''], ['Bought by', C.who(q.purchasedBy) || '']],
      cols: [['S/No'], ['Description of items'], ['Qty', 'r'], ['Rate', 'r'], ['Amount', 'r']], rows,
      totals: [[bought ? 'Total spent' : 'Estimated total', money(total), true]],
      note: `<b>Reason(s) for request:</b> ${E(q.purpose)}${q.note ? `<br><b>Note:</b> ${E(q.note)}` : ''}`,
      sign: [`Received by: ${C.who(q.receivedBy) || ''}`, `Authorized by: ${C.who(q.approvedBy) || ''}`],
      foot: 'NAF Form S5009 · Store requisition, printed from the NAF Club staff portal.' });
  }
  function reqForm(q, asTrip) {
    const lines = q ? q.items.map(i => ({ name: i.name, unit: i.unit, qty: i.qty, rate: +rate(i.estCost, i.qty).toFixed(2), stockItemId: i.stockItemId })) : [{ name: '', unit: 'pcs', qty: 1, rate: 0 }];
    const store = q ? q.dept : C.role === 'Bar' ? 'Bar' : 'Kitchen';
    const trip = q ? q.trip : !!asTrip;
    C.openModal(q ? `Edit ${ref.Q(q.id)}` : trip ? 'Record a market trip' : 'New requisition', `<form class="form" id="fRq" novalidate>
      <p class="full hint" style="margin:0">${trip ? 'Fill this in after buying, with what you actually paid. A manager authorises it and the items go into the store.' : 'Ask before buying. A manager approves it, then the items are bought.'} It matches NAF Form S5009.</p>
      ${C.role === 'Manager' && !q ? `<div><label for="rqD">Department</label><select id="rqD">${C.opt(['Kitchen', 'Bar'], 'Kitchen')}</select></div>` : ''}
      <div${C.role === 'Manager' && !q ? '' : ' class="full"'}><label for="rqN">${trip ? 'Date bought' : 'Date required'}</label><input id="rqN" type="date" value="${q ? q.dateRequired : trip ? today() : C.addDays(today(), 1)}" ${trip ? `max="${today()}" min="${C.addDays(today(), -30)}"` : `min="${today()}"`}></div>
      ${trip ? `<div><label for="rqS">Market or shop</label><input id="rqS" value="${E(q ? q.supplier : '')}" placeholder="e.g. Kaduna Central Market"></div>
        <div><label>Receipt photo <span class="muted">(if you got one)</span></label><label class="btn line" style="display:inline-flex;gap:8px;cursor:pointer"><svg class="i"><use href="#i-camera"/></svg><span id="rqRL">${q && q.hasReceipt ? 'Receipt attached ✓' : 'Attach receipt'}</span><input id="rqR" type="file" accept="image/*,application/pdf" capture="environment" hidden></label></div>` : ''}
      <div class="full"><label for="rqP">Reason for request</label><input id="rqP" value="${E(q ? q.purpose : '')}" placeholder="e.g. Weekly foodstuff, weekend banquet"></div>
      <div class="full"><label>Items</label><div id="rqL"></div><button type="button" class="btn line sm" id="rqAdd"><svg class="i"><use href="#i-plus"/></svg>Add item</button>
        <datalist id="rqSL"></datalist></div>
      <div class="full"><div class="total"><span class="muted">${trip ? 'Total spent' : 'Estimated total'}</span><b id="rqT">₦0</b></div><p class="err" id="rqE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${q ? 'Resubmit' : trip ? 'Send for authorising' : 'Submit requisition'}</button></div></form>`, async () => {
      let prices = {};
      const hint = l => { const p = prices[(l.name || '').trim().toLowerCase()]; return p ? `Last paid ${N(p.rate)} per ${E(p.unit)} · ${C.fmtD(p.date)}` : ''; };
      const draw = () => { C.$('rqL').innerHTML = lines.map((l, i) => `<div class="rq-line" data-i="${i}">
          <div class="rq-n"><label>Item</label><input data-k="name" list="rqSL" value="${E(l.name)}" placeholder="e.g. Rice"><p class="small muted" data-h>${hint(l)}</p></div>
          <div><label>Unit</label><input data-k="unit" value="${E(l.unit)}" placeholder="bag, kg, pcs"></div>
          <div><label>Qty</label><input data-k="qty" type="number" min="0" step="any" value="${l.qty}"></div>
          <div><label>Rate (₦)</label><input data-k="rate" type="number" min="0" step="any" value="${l.rate || ''}" placeholder="each"></div>
          <div class="rq-a"><label>Amount</label><b data-a>${N((+l.qty || 0) * (+l.rate || 0))}</b></div>
          <button type="button" class="btn ghost sm" data-del="${i}" aria-label="Remove item" ${lines.length === 1 ? 'disabled' : ''}>✕</button></div>`).join(''); tot(); };
      const read = () => C.$$('.rq-line').forEach(row => { const l = lines[+row.dataset.i]; C.$$('[data-k]', row).forEach(x => l[x.dataset.k] = ['qty', 'rate'].includes(x.dataset.k) ? +x.value : x.value); });
      const tot = () => { C.$('rqT').textContent = N(lines.reduce((s, l) => s + (+l.qty || 0) * (+l.rate || 0), 0)); };
      C.$('rqL').addEventListener('input', e => { read(); const row = e.target.closest('.rq-line'); if (!row) return; const l = lines[+row.dataset.i];
        row.querySelector('[data-a]').textContent = N((+l.qty || 0) * (+l.rate || 0)); row.querySelector('[data-h]').innerHTML = hint(l); tot(); });
      C.$('rqL').addEventListener('change', e => { if (e.target.dataset.k !== 'name') return; read(); const row = e.target.closest('.rq-line'), l = lines[+row.dataset.i], p = prices[l.name.trim().toLowerCase()];
        if (p && !l.rate) { l.rate = p.rate; if (!l.unit || l.unit === 'pcs') l.unit = p.unit; draw(); } });
      C.$('rqL').addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (d) { read(); lines.splice(+d.dataset.del, 1); draw(); } });
      C.$('rqAdd').addEventListener('click', () => { read(); lines.push({ name: '', unit: 'pcs', qty: 1, rate: 0 }); draw(); C.$$('.rq-line [data-k="name"]').pop().focus(); });
      let receipt = null;
      C.$('rqR') && C.$('rqR').addEventListener('change', async () => { try { receipt = await readFile(C.$('rqR').files[0]); C.$('rqRL').textContent = 'Receipt attached ✓'; } catch (x) { err('rqE')(x.message); } });
      draw();
      const dept = () => C.$('rqD') ? C.$('rqD').value : store;
      const loadLists = async () => {
        try { const [st, pr] = await Promise.all([call('stock').catch(() => ({ items: [] })), call('reqPrices', { dept: dept() }).catch(() => [])]);
          prices = Object.fromEntries(pr.map(p => [p.name.trim().toLowerCase(), p]));
          const names = [...new Set([...st.items.filter(i => i.store === dept()).map(i => i.name), ...pr.map(p => p.name)])].sort();
          C.$('rqSL').innerHTML = names.map(n => `<option value="${E(n)}">`).join(''); C.$$('.rq-line').forEach(row => { row.querySelector('[data-h]').innerHTML = hint(lines[+row.dataset.i]); });
        } catch (_) {} };
      loadLists(); C.$('rqD') && C.$('rqD').addEventListener('change', loadLists);
      C.$('fRq').addEventListener('submit', async e => {
        e.preventDefault(); read();
        const items = lines.filter(l => l.name.trim()).map(l => ({ name: l.name.trim(), unit: l.unit.trim() || 'pcs', qty: +l.qty, estCost: Math.round((+l.qty || 0) * (+l.rate || 0) * 100) / 100 }));
        if (!items.length || items.some(i => !(i.qty > 0))) return err('rqE')('Add each item with a quantity.');
        if (trip && items.some(i => !(i.estCost > 0))) return err('rqE')('Enter the rate you paid for each item.');
        if (!C.$('rqP').value.trim()) return err('rqE')('Give the reason for the request.');
        if (trip && !C.$('rqS').value.trim()) return err('rqE')('Enter the market or shop.');
        const body = { id: q && q.id, dept: dept(), purpose: C.$('rqP').value.trim(), dateRequired: C.$('rqN').value, items };
        if (trip) Object.assign(body, { trip: true, supplier: C.$('rqS').value.trim(), receipt });
        let saved; try { saved = await busy(e.submitter, () => call('saveRequisition', body)); }
        catch (x) { return err('rqE')(C.friendly(x)); }
        C.closeModal(); C.toast(trip ? `${ref.Q(saved.id)} sent to a manager to authorise` : `${ref.Q(saved.id)} sent for review`); refresh();
      });
    });
  }
  async function reqDetail(id) {
    const q = ((cache.requisitions || {}).list || []).find(x => x.id === id);
    let req = q && q.items ? q : null;
    if (!req) { try { req = (await call('requisitions')).find(x => x.id === id); } catch (e) { return C.toast(C.friendly(e), true); } }
    if (!req) return C.toast('That requisition is not visible to your role', true);
    const r = C.role === 'Restaurant' ? 'Kitchen' : C.role, st = req.status, mine = r === req.dept || r === 'Manager';   // restaurant staff run the kitchen
    const can = {
      edit: ['pending', 'returned'].includes(st) && (r === 'Manager' || r === req.dept),
      review: st === 'pending' && mine,
      approve: (req.trip ? st === 'purchased' : ['pending', 'reviewed'].includes(st)) && r === 'Manager',
      ret: req.trip ? st === 'purchased' && r === 'Manager' : ['pending', 'reviewed', 'approved'].includes(st) && mine,
      buy: st === 'approved' && (r === 'Manager' || (req.dept === 'Kitchen' ? r === 'Kitchen' : r === 'Supply officer')),
      receive: st === 'purchased' && !req.trip && isRole('Manager', 'Supply officer'),
      record: st === 'received' && isRole('Manager', 'Accounts'),
    };
    const step = (label, by, at) => by ? `${label} by <b>${E(C.who(by) || 'staff')}</b>${at ? ' · ' + C.when(at) : ''}` : '';
    let officers = [];
    if (can.approve && req.dept === 'Bar') { try { officers = (await C.DB.listStaff()).filter(s => s.role === 'Supply officer' && s.active); } catch (_) {} }
    const mode = can.buy ? 'buy' : can.receive ? 'receive' : can.approve && !req.trip ? 'approve' : '';
    C.openModal(`${ref.Q(req.id)} · ${req.dept}${req.trip ? ' · market trip' : ''}`, `<dl class="dl"><dt>Status</dt><dd>${reqPill(st, req.trip)}</dd><dt>Reason</dt><dd>${E(req.purpose)}</dd><dt>${req.trip ? 'Bought on' : 'Needed'}</dt><dd>${C.fmtLong(req.dateRequired)}</dd>
        ${req.note ? `<dt>Note</dt><dd>${E(req.note)}</dd>` : ''}${req.supplier ? `<dt>Supplier</dt><dd>${E(req.supplier)}</dd>` : ''}${req.receiveNote ? `<dt>Received</dt><dd>${E(req.receiveNote)}</dd>` : ''}
        ${req.assignedTo ? `<dt>Supply officer</dt><dd>${E(C.who(req.assignedTo))}</dd>` : ''}
        <dt>Trail</dt><dd class="small">${[step(req.trip ? 'Recorded' : 'Requested', req.requestedBy, req.createdAt), step('Reviewed', req.reviewedBy, req.reviewedAt), step(req.trip ? 'Authorised' : 'Approved', req.approvedBy, req.approvedAt),
          step('Bought', req.purchasedBy, req.purchasedAt), step('Received', req.receivedBy, req.receivedAt), step('Recorded', req.recordedBy, req.recordedAt)].filter(Boolean).join('<br>')}</dd></dl>
      <form class="form" id="fRqA" novalidate style="margin-top:12px"><div class="full">${tbl(req.trip ? ['Item', 'Qty', 'Rate', 'Amount', 'Received'] : ['Item', 'Requested', 'Est. rate', 'Approved', 'Bought', 'Rate paid', 'Amount', 'Received'], req.items.map(i => req.trip ? `<tr><td><b>${E(i.name)}</b><div class="small">${E(i.unit)}</div></td>
        <td class="num">${i.boughtQty ?? i.qty}</td>${R(N(rate(i.actualCost ?? i.estCost, i.boughtQty ?? i.qty)))}${R(`<b>${N(i.actualCost ?? i.estCost)}</b>`)}<td class="num">${i.receivedQty ?? '—'}</td></tr>` : `<tr><td><b>${E(i.name)}</b><div class="small">${E(i.unit)}</div></td>
        <td class="num">${i.qty}</td>${R(N(rate(i.estCost, i.qty)))}
        <td class="num">${mode === 'approve' ? `<input class="inp" style="width:80px" type="number" min="0" step="any" data-l="${i.id}" data-k="approvedQty" value="${i.qty}">` : i.approvedQty ?? '—'}</td>
        <td class="num">${mode === 'buy' ? `<input class="inp" style="width:80px" type="number" min="0" step="any" data-l="${i.id}" data-k="boughtQty" value="${i.approvedQty ?? i.qty}">` : i.boughtQty ?? '—'}</td>
        <td class="num">${mode === 'buy' ? `<input class="inp" style="width:100px" type="number" min="0" step="any" data-l="${i.id}" data-k="rate" value="${+rate(i.estCost, i.qty).toFixed(2)}">` : i.actualCost == null ? '—' : N(rate(i.actualCost, i.boughtQty))}</td>
        <td class="num">${mode === 'buy' ? `<b data-amt="${i.id}">${N(rate(i.estCost, i.qty) * (i.approvedQty ?? i.qty))}</b>` : i.actualCost == null ? '—' : `<b>${N(i.actualCost)}</b>`}</td>
        <td class="num">${mode === 'receive' ? `<input class="inp" style="width:80px" type="number" min="0" step="any" data-l="${i.id}" data-k="receivedQty" value="${i.boughtQty}">` : i.receivedQty ?? '—'}</td></tr>`))}</div>
        ${mode === 'approve' && req.dept === 'Bar' ? `<div><label for="rqO">Supply officer</label><select id="rqO"><option value="">Any supply officer</option>${officers.map(o => `<option value="${o.userId}">${E(o.name)}</option>`).join('')}</select></div>` : ''}
        ${mode === 'buy' ? `<div><label for="rqS">Supplier</label><input id="rqS" placeholder="Market / supplier name"></div>
          <div><label>Receipt photo</label><label class="btn line" style="display:inline-flex;gap:8px;cursor:pointer"><svg class="i"><use href="#i-camera"/></svg><span id="rqRL">Attach receipt</span><input id="rqR" type="file" accept="image/*,application/pdf" capture="environment" hidden></label></div>` : ''}
        ${mode || can.ret || can.record ? `<div class="full"><label for="rqNo">Note</label><input id="rqNo" placeholder="${can.ret ? 'Needed if you return or reject' : 'Optional'}"></div>` : ''}
        ${can.record ? `<div><label for="rqM">Paid by</label><select id="rqM">${C.opt(C.METHODS, 'Cash')}</select></div>` : ''}
        ${req.trip || req.actualTotal != null ? `<div class="full"><div class="total"><span class="muted">Total spent</span><b>${N(req.actualTotal ?? req.estTotal)}</b></div></div>` : ''}
        <div class="full"><p class="err" id="rqAE"></p></div></form>
      <div class="m-foot">
        <button class="btn ghost left" id="rqPr"><svg class="i"><use href="#i-print"/></svg>Print form</button>
        ${req.hasReceipt ? '<button class="btn ghost" id="rqV">View receipt</button>' : ''}
        ${can.edit ? '<button class="btn ghost" id="rqEd">Edit</button>' : ''}
        ${can.ret ? '<button class="btn line" data-step="return">Return</button>' : ''}
        ${can.approve ? '<button class="btn danger" data-step="reject">Reject</button>' : ''}
        ${can.review ? '<button class="btn line" data-step="review">Mark reviewed</button>' : ''}
        ${can.approve ? `<button class="btn primary" data-step="approve">${req.trip ? 'Authorise' : 'Approve'}</button>` : ''}
        ${can.buy ? '<button class="btn primary" data-step="purchase">Record purchase</button>' : ''}
        ${can.receive ? '<button class="btn primary" data-step="receive">Receive into stock</button>' : ''}
        ${can.record ? '<button class="btn primary" data-step="record">Record expense</button>' : ''}
      </div>`, b => {
      let receipt = null;
      C.$('rqR') && C.$('rqR').addEventListener('change', async () => { try { receipt = await readFile(C.$('rqR').files[0]); C.$('rqRL').textContent = 'Receipt attached ✓'; } catch (x) { err('rqAE')(x.message); } });
      C.$('rqV') && C.$('rqV').addEventListener('click', async () => { try { showFile(`Receipt · ${ref.Q(req.id)}`, (await call('receipt', { id: req.id })).file); } catch (x) { C.toast(C.friendly(x), true); } });
      C.$('rqEd') && C.$('rqEd').addEventListener('click', () => reqForm(req));
      C.$('rqPr').addEventListener('click', () => printReq(req));
      const fA = C.$('fRqA');
      fA && fA.addEventListener('input', e => { const id = e.target.dataset.l; if (!id || mode !== 'buy') return;
        const g = k => +((C.$$(`[data-l="${id}"][data-k="${k}"]`, b)[0] || {}).value || 0); const a = b.querySelector(`[data-amt="${id}"]`); if (a) a.textContent = N(g('boughtQty') * g('rate')); });
      C.$$('[data-step]', b).forEach(x => x.addEventListener('click', async () => {
        const s = x.dataset.step, lines = {};
        C.$$('[data-l]', b).forEach(inp => { (lines[inp.dataset.l] = lines[inp.dataset.l] || {})[inp.dataset.k] = inp.value === '' ? null : +inp.value; });
        Object.values(lines).forEach(l => { if ('rate' in l) { l.actualCost = l.rate == null || l.boughtQty == null ? null : Math.round(l.rate * l.boughtQty * 100) / 100; delete l.rate; } });
        const body = { id: req.id, step: s, note: C.$('rqNo') ? C.$('rqNo').value.trim() : '', lines };
        if (s === 'approve' && C.$('rqO')) body.assignedTo = +C.$('rqO').value || null;
        if (s === 'purchase') { body.supplier = C.$('rqS').value.trim(); body.receipt = receipt; if (!body.supplier) return err('rqAE')('Enter the supplier.'); if (!receipt) return err('rqAE')('Attach a photo of the receipt.'); }
        if (s === 'record') body.method = C.$('rqM').value;
        if (['return', 'reject'].includes(s) && !body.note) return err('rqAE')('Write a note saying why.');
        let saved; try { saved = await busy(x, () => call('reqAction', body)); } catch (e2) { return err('rqAE')(C.friendly(e2)); }
        C.closeModal(); C.toast(`${ref.Q(saved.id)}: ${reqLabel(saved.status, saved.trip).toLowerCase()}`); refresh();
      }));
    });
  }

  /* =====================================================================
     stock
     ===================================================================== */
  let stockStore = null;
  screen('stock', {
    head: () => C.head('Store', 'Stock', 'What is in the kitchen and bar stores. Purchases add stock when received; bar sales take drinks out automatically once linked to the menu.',
      isRole('Manager', 'Supply officer', 'Kitchen', 'Restaurant', 'Bar') ? `<button class="btn primary" data-x="stk-new"><svg class="i"><use href="#i-plus"/></svg>Add item</button>` : ''),
    load: () => call('stock'),
    draw: d => {
      stockStore = d.stores.includes(stockStore) ? stockStore : d.stores[0];
      const items = d.items.filter(i => i.store === stockStore), low = items.filter(i => i.active && i.qty <= i.reorder);
      const moves = d.moves.filter(m => items.some(i => i.id === m.itemId)).slice(0, 40);
      const barMenu = C.role === 'Manager' && stockStore === 'Bar' ? C.S.menu.filter((m, i, all) => m.outlet === 'Bar' && all.findIndex(x => x.outlet === 'Bar' && x.name === m.name) === i).sort((a, b) => a.name.localeCompare(b.name)) : [];   // each drink once, though it is on several bars' lists
      return `${d.stores.length > 1 ? `<div class="toolbar"><div class="chips">${d.stores.map(s => `<button class="chip${s === stockStore ? ' on' : ''}" data-x="stk-store" data-s="${s}">${s} store<span>${d.items.filter(i => i.store === s).length}</span></button>`).join('')}</div></div>` : ''}
        ${low.length ? `<div class="card problem" style="margin-bottom:16px"><svg class="i"><use href="#i-alert"/></svg><div><b>${pl(low.length, 'item')} at or below the reorder level</b><p>${low.map(i => E(i.name)).join(', ')}</p></div></div>` : ''}
        <div class="card">${tbl(['Item', 'In stock', 'Reorder at', ''], items.map(i => `<tr${i.active ? '' : ' style="opacity:.55"'}><td><b>${E(i.name)}</b></td>
          <td class="num"${i.qty <= i.reorder ? ' style="color:var(--bad)"' : ''}><b>${+i.qty.toFixed(3)}</b> ${E(i.unit)}</td><td class="num">${i.reorder} ${E(i.unit)}</td>
          <td style="text-align:right;white-space:nowrap">${isRole('Manager', 'Supply officer', 'Kitchen', 'Restaurant', 'Bar') ? `<button class="btn line sm" data-x="stk-issue" data-id="${i.id}">Issue</button> <button class="btn ghost sm" data-x="stk-adj" data-id="${i.id}">Count</button>` : ''}</td></tr>`), `No items in the ${stockStore} store yet. Items are added when a purchase is received, or with Add item.`)}</div>
        ${barMenu.length ? `<div class="card" style="margin-top:16px"><div class="ch"><div><h3>Bar menu → stock</h3><p>Link each drink to the stock it uses, so a sale at any bar takes it out of the store</p></div></div>
          ${tbl(['Menu item', 'Uses stock item', 'Per sale', ''], barMenu.map(m => `<tr data-lm="${m.id}"><td><b>${E(m.name)}</b></td><td><select class="inp" data-k="sid"><option value="">Not tracked</option>${items.map(i => `<option value="${i.id}"${i.id === m.stockItemId ? ' selected' : ''}>${E(i.name)} (${E(i.unit)})</option>`).join('')}</select></td>
            <td><input class="inp" style="width:80px" type="number" min="0.001" step="any" data-k="qty" value="${m.stockQty || 1}"></td><td style="text-align:right"><button class="btn line sm" data-x="stk-link" data-id="${m.id}">Save</button></td></tr>`))}</div>` : ''}
        <div class="card" style="margin-top:16px"><div class="ch"><div><h3>Recent movements</h3><p>Purchases, sales, issues and counts</p></div></div>
          ${tbl(['When', 'Item', 'Change', 'Type', 'Ref / note', 'By', 'Balance'], moves.map(m => `<tr><td class="small">${C.when(m.at)}</td><td>${E(m.item)}</td><td class="num"${m.change < 0 ? ' style="color:var(--bad)"' : ''}>${m.change > 0 ? '+' : ''}${+m.change.toFixed(3)}</td>
            <td>${E(m.kind)}</td><td class="small">${E(m.ref)}${m.note ? ' · ' + E(m.note) : ''}</td><td class="small">${E(C.who(m.by) || '—')}</td>${R(+m.balance.toFixed(3))}</tr>`), 'No movements yet.')}</div>`;
    },
  });
  function stockForm() {
    C.openModal('Add stock item', `<form class="form" id="fSt" novalidate>
      <div class="full"><label for="stN">Item</label><input id="stN" placeholder="e.g. Star lager 60cl, Rice (50kg bag)"></div>
      <div><label for="stS">Store</label><select id="stS">${C.opt(cache.stock ? cache.stock.stores : ['Kitchen'], stockStore)}</select></div>
      <div><label for="stU">Unit</label><input id="stU" value="pcs" placeholder="pcs, bottle, crate, kg"></div>
      <div><label for="stQ">Opening quantity</label><input id="stQ" type="number" min="0" step="any" value="0"></div>
      <div><label for="stR">Reorder at</label><input id="stR" type="number" min="0" step="any" value="0"></div>
      <div class="full"><p class="err" id="stE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Add item</button></div></form>`, () => {
      C.$('fSt').addEventListener('submit', async e => {
        e.preventDefault();
        if (!C.$('stN').value.trim()) return err('stE')('Name the item.');
        try { await busy(e.submitter, () => call('saveStockItem', { name: C.$('stN').value.trim(), store: C.$('stS').value, unit: C.$('stU').value.trim(), qty: +C.$('stQ').value || 0, reorder: +C.$('stR').value || 0 })); }
        catch (x) { return err('stE')(C.friendly(x)); }
        C.closeModal(); C.toast('Item added'); refresh();
      });
    });
  }
  function stockAdjust(id, kind) {
    const i = cache.stock.items.find(x => x.id === id); if (!i) return;
    C.openModal(`${kind === 'issue' ? 'Issue' : 'Correct the count of'} ${i.name}`, `<form class="form" id="fSa" novalidate>
      <div class="full"><p class="muted">In stock: <b>${+i.qty.toFixed(3)} ${E(i.unit)}</b></p></div>
      <div><label for="saQ">${kind === 'issue' ? 'Quantity issued' : 'Counted quantity'}</label><input id="saQ" type="number" min="0" step="any"></div>
      <div><label for="saN">${kind === 'issue' ? 'Issued to / for' : 'Reason for the difference'}</label><input id="saN"></div>
      <div class="full"><p class="err" id="saE"></p></div>
      <div class="full m-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, () => {
      C.$('fSa').addEventListener('submit', async e => {
        e.preventDefault();
        const q = +C.$('saQ').value, note = C.$('saN').value.trim();
        if (C.$('saQ').value === '' || !note) return err('saE')('Enter the quantity and a note.');
        const change = kind === 'issue' ? q : q - i.qty;
        if (Math.abs(change) < 0.0005) return err('saE')(kind === 'issue' ? 'Enter how many were issued.' : 'The count matches the stock; nothing to change.');
        try { await busy(e.submitter, () => call('adjustStock', { id, kind, change, note })); } catch (x) { return err('saE')(C.friendly(x)); }
        C.closeModal(); C.toast('Stock updated'); refresh();
      });
    });
  }

  /* =====================================================================
     audit log (manager)
     ===================================================================== */
  let auditEntity = '';
  const ENT = { '': 'Everything', reservation: 'Bookings', charge: 'Bill charges', payment: 'Payments', adjustment: 'Refunds & write-offs', corporate: 'Corporate', group: 'Groups',
    banquet: 'Halls', order: 'Orders', requisition: 'Requisitions', stock: 'Stock', shift: 'Shifts', customer: 'ID checks', room: 'Rooms', staff: 'Staff', settings: 'Policies', expense: 'Expenses' };
  screen('audit', {
    head: () => C.head('Management', 'Audit log', 'Who approved, changed, voided, reversed, verified or viewed what. Entries cannot be edited or deleted from the portal.'),
    load: () => call('audit', auditEntity ? { entity: auditEntity } : {}),
    draw: list => `<div class="toolbar"><div class="chips">${Object.entries(ENT).map(([k, l]) => `<button class="chip${k === auditEntity ? ' on' : ''}" data-x="aud-f" data-e="${k}">${l}</button>`).join('')}</div></div>
      <div class="card">${tbl(['When', 'Who', 'Action', 'Record', 'Details'], list.map(a => `<tr><td class="small num">${C.when(a.at)}</td><td><b>${E(a.by)}</b></td><td>${E(a.action)}</td>
        <td class="small">${E(a.entity)}${a.entityId ? ' ' + E(a.entityId) : ''}</td><td class="small">${E(a.detail)}</td></tr>`), 'Nothing recorded yet.')}</div>`,
  });

  /* =====================================================================
     clicks inside the page (portal.js passes them here first)
     ===================================================================== */
  function click(t, d) {
    const x = d.x, id = +d.id;
    if (d.verify) {
      call('verifyPayment', { id: +d.verify }).then(async p => {
        C.toast(`${N(p.amount)} verified`); try { C.S = await C.DB.load(); } catch (_) {} C.render(); if (['finance', 'approvals'].includes(current())) refresh();
      }).catch(e => C.toast(C.friendly(e), true));
      t.disabled = true; return true;
    }
    if (!x) return false;
    switch (x) {
      case 'reload': reload(d.v); return true;
      case 'corp-new': corpForm(); return true;
      case 'corp': corpDetail(id); return true;
      case 'grp-new': groupForm(); return true;
      case 'grp': groupDetail(id); return true;
      case 'folio': fn.folio(id); return true;
      case 'quote': { const k = ((cache.approvals || {}).f || {}).quotes.find(q => q.id === id) || (C.S.conferences || []).find(q => q.id === id); if (k) fn.approvePrice(k); return true; }
      case 'adj-ok': case 'adj-no':
        call('decideAdjustment', { id, approve: x === 'adj-ok' }).then(async () => { C.toast(x === 'adj-ok' ? 'Approved' : 'Rejected'); refresh(); try { C.S = await C.DB.load(); } catch (_) {} }).catch(e => C.toast(C.friendly(e), true));
        t.disabled = true; return true;
      case 'exp-new': expenseForm(); return true;
      case 'req-new': reqForm(); return true;
      case 'req-trip': reqForm(null, true); return true;
      case 'rq-r': spendRange = d.r; reload('requisitions'); return true;
      case 'rq-d': spendDept = d.d; reload('requisitions'); return true;
      case 'rq-print': printSpend(); return true;
      case 'req': reqDetail(id); return true;
      case 'rq-f': reqFilter = d.f; reload('requisitions'); return true;
      case 'stk-new': stockForm(); return true;
      case 'stk-store': stockStore = d.s; reload('stock'); return true;
      case 'stk-issue': stockAdjust(id, 'issue'); return true;
      case 'stk-adj': stockAdjust(id, 'adjust'); return true;
      case 'stk-link': {
        const row = t.closest('tr'), sid = +row.querySelector('[data-k="sid"]').value || null, qty = +row.querySelector('[data-k="qty"]').value || 1;
        call('linkMenuStock', { menuId: id, stockItemId: sid, stockQty: qty }).then(m => { C.S.menu.filter(y => y.outlet === 'Bar' && y.name === m.name).forEach(y => Object.assign(y, { stockItemId: sid, stockQty: qty })); C.toast(`${m.name} ${sid ? 'linked to stock' : 'not tracked'}`); })
          .catch(e => C.toast(C.friendly(e), true));
        return true;
      }
      case 'aud-f': auditEntity = d.e; reload('audit'); return true;
    }
    return false;
  }

  window.NafExt = { nav, fn, click, init(ctx) { C = ctx; Object.entries(screens).forEach(([v, def]) => mountScreen(v, def)); } };
})();
