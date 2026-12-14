/* NAF Club Kaduna — live room rates on the public website.
   Any element with data-rate="<room type name>" shows that room's published nightly rate,
   or "Rates on request" when no rate is published.
     live : reads published rates from the club's API (api/index.php?a=rates), or Supabase as a fallback
     demo : reads the demo portal's data in this browser, so a manager's demo edits show up here too */
(() => {
  const els = [...document.querySelectorAll('[data-rate]')];
  if (!els.length) return;
  const cfg = window.NAFCLUB_CONFIG || {};
  const fmt = n => '₦' + Math.round(n).toLocaleString('en-NG');

  const show = rates => els.forEach(el => {
    const v = rates[el.dataset.rate];
    el.classList.toggle('has-rate', !!v);
    el.innerHTML = v ? `<b>${fmt(v)}</b> <span>per night</span>` : (el.dataset.fallback || 'Rates on request');
  });

  async function fetchRates() {
    const rates = {};
    if (cfg.apiUrl) {
      const res = await fetch(cfg.apiUrl.replace(/\/?$/, '/') + '?a=rates');
      if (res.ok) (await res.json()).forEach(t => rates[t.name] = +t.rate);
    } else if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      // works with the new publishable key (sb_publishable_…) and the older anon key (a JWT starting eyJ…)
      const headers = { apikey: cfg.supabaseAnonKey };
      if (cfg.supabaseAnonKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + cfg.supabaseAnonKey;
      const res = await fetch(`${cfg.supabaseUrl}/rest/v1/room_types?select=name,rate&published=eq.true`, { headers });
      if (res.ok) (await res.json()).forEach(t => rates[t.name] = +t.rate);
    } else {
      try { const s = JSON.parse(localStorage.getItem('nafclub-portal-demo-v2')); (s && s.types || []).forEach(t => { if (t.published) rates[t.name] = t.rate; }); } catch (_) {}
    }
    return rates;
  }
  fetchRates().then(show).catch(() => show({}));
})();
