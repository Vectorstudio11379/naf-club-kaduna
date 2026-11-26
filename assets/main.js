/* NAF Club Kaduna — shared script for every page.
   Each block checks that its elements exist, so pages only get what they use. */
const $ = id => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const WA = '2348095595504';
const openWA = msg => window.open(`https://wa.me/${WA}?text=` + encodeURIComponent(msg), '_blank', 'noopener');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

/* ---------- reveal on scroll ---------- */
const io = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}), { threshold: .12, rootMargin: '0px 0px -40px 0px' });
$$('.rv').forEach(el => io.observe(el));

/* ---------- mobile menu ---------- */
const mmenu = $('mmenu');
if (mmenu) {
  const btns = $$('.menu-b');
  const setMenu = open => {
    document.body.classList.toggle('menu-open', open);
    mmenu.setAttribute('aria-hidden', !open);
    btns.forEach(b => { b.setAttribute('aria-expanded', open); b.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); });
    document.body.style.overflow = open ? 'hidden' : '';
  };
  btns.forEach(b => b.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open'))));
  $$('a', mmenu).forEach(a => a.addEventListener('click', () => setMenu(false)));
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  addEventListener('resize', () => { if (innerWidth > 860) setMenu(false); });
}

/* ---------- home hero slideshow ---------- */
const slides = $$('#heroSlides .slide'), backs = $$('#heroBg .slide'), ctrls = $$('#heroCtrl button');
if (slides.length) {
  const DUR = 7000; let hi = 0, timer;
  const showHero = i => {
    hi = i;
    slides.forEach((s, k) => s.classList.toggle('on', k === i));
    backs.forEach((s, k) => s.classList.toggle('on', k === i));   // back layer switches in lockstep
    ctrls.forEach((c, k) => {
      c.classList.remove('on', 'done'); void c.offsetWidth;
      c.classList.toggle('on', k === i); c.classList.toggle('done', k < i);
      c.setAttribute('aria-selected', k === i);
    });
    clearTimeout(timer); timer = setTimeout(() => showHero((hi + 1) % slides.length), DUR);
  };
  window.showHero = showHero;
  document.documentElement.style.setProperty('--dur', DUR / 1000 + 's');
  ctrls.forEach(c => c.addEventListener('click', () => showHero(+c.dataset.i)));
  showHero(0);
}

/* ---------- count-up numbers ---------- */
const cio = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; cio.unobserve(e.target);
  const end = +e.target.dataset.count, from = +(e.target.dataset.from || 0), t0 = performance.now(), d = 1500;
  const tick = t => {
    const p = Math.min(1, (t - t0) / d), v = 1 - Math.pow(1 - p, 3);
    e.target.textContent = Math.round(from + (end - from) * v);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), { threshold: .6 });
$$('[data-count]').forEach(el => cio.observe(el));

/* ---------- statement: words darken as you scroll ---------- */
const rev = $('reveal');
if (rev) {
  const acc = (rev.dataset.accent || 'comfort,|leisure|hospitality').split('|');
  rev.innerHTML = rev.textContent.trim().split(/\s+/).map(w => `<span${acc.includes(w) ? ' class="acc"' : ''}>${w}</span>`).join(' ');
  const words = [...rev.children];
  const onScroll = () => {
    const r = rev.getBoundingClientRect(), vh = innerHeight;
    const p = Math.min(1, Math.max(0, (vh * .8 - r.top) / (r.height + vh * .3)));
    const n = Math.round(p * words.length);
    words.forEach((w, i) => w.classList.toggle('on', i < n));
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
}

/* ---------- home facilities switcher ---------- */
const facPic = $('facPic');
if (facPic) $$('#facList button').forEach(b => b.addEventListener('click', () => {
  if (b.classList.contains('on')) return;
  $$('#facList button').forEach(x => x.classList.remove('on'));
  b.classList.add('on');
  $('facTitle').textContent = b.querySelector('.t').textContent; $('facDesc').textContent = b.dataset.d;
  const img = new Image(); img.src = b.dataset.img; img.alt = ''; img.style.opacity = 0; facPic.appendChild(img);
  img.decode().catch(() => {}).then(() => requestAnimationFrame(() => img.style.opacity = 1));
  setTimeout(() => $$('img', facPic).forEach(i => i !== img && i.remove()), 700);
}));

/* ---------- FAQ accordion ---------- */
$$('.faqlist').forEach(list => $$('.qa', list).forEach(q => q.querySelector('button').addEventListener('click', () => {
  const open = q.classList.contains('open');
  $$('.qa', list).forEach(x => { x.classList.remove('open'); x.querySelector('button').setAttribute('aria-expanded', 'false'); });
  if (!open) { q.classList.add('open'); q.querySelector('button').setAttribute('aria-expanded', 'true'); }
})));

/* ---------- booking bar -> WhatsApp ---------- */
if ($('bookBar')) {
  const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const inp = $('bkIn'), out = $('bkOut'), err = $('bkErr'), room = $('bkRoom');
  const today = new Date(), tmr = new Date(Date.now() + 864e5);
  inp.min = iso(today); inp.value = iso(today);
  out.min = iso(tmr); out.value = iso(tmr);
  inp.addEventListener('change', () => {
    const next = new Date(inp.value); next.setDate(next.getDate() + 1);
    out.min = iso(next); if (!out.value || out.value <= inp.value) out.value = iso(next);
  });
  $$('.booking .f').forEach(f => f.addEventListener('click', e => {
    const el = f.querySelector('input,select'); if (e.target === el) return;
    el.focus(); if (el.showPicker) try { el.showPicker(); } catch (_) {}
  }));
  // a room chosen elsewhere (card click or ?room= in the link) is pre-selected
  const pick = name => { if (name && [...room.options].some(o => o.value === name)) room.value = name; };
  pick(new URLSearchParams(location.search).get('room'));
  $$('[data-room]').forEach(r => r.addEventListener('click', () => pick(r.dataset.room)));
  const nice = v => new Date(v + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  $('bookBar').addEventListener('submit', e => {
    e.preventDefault(); err.textContent = '';
    if (!inp.value || !out.value) { err.textContent = 'Please choose your check-in and check-out dates.'; return; }
    if (out.value <= inp.value) { err.textContent = 'Check-out must be after check-in.'; return; }
    const nights = Math.round((new Date(out.value) - new Date(inp.value)) / 864e5);
    openWA(`Hello NAF Club, I'd like to check availability:\n• Room: ${room.value}\n• Check-in: ${nice(inp.value)}\n• Check-out: ${nice(out.value)} (${nights} night${nights > 1 ? 's' : ''})\n• Guests: ${$('bkGuests').value}`);
  });
}

/* ---------- contact enquiry form -> WhatsApp ---------- */
if ($('enquiry')) {
  const f = $('enquiry'), msg = $('enqMsg');
  f.addEventListener('submit', e => {
    e.preventDefault(); msg.textContent = ''; msg.className = 'formmsg';
    const d = Object.fromEntries(new FormData(f));
    if (!d.name.trim() || !d.message.trim()) { msg.textContent = 'Please add your name and a short message.'; msg.classList.add('bad'); return; }
    openWA(`Hello NAF Club,\n\n${d.message.trim()}\n\n— ${d.name.trim()}${d.phone ? `\nPhone: ${d.phone}` : ''}\nEnquiry: ${d.topic}${d.date ? `\nDate: ${d.date}` : ''}`);
    msg.textContent = 'WhatsApp is opening with your message. Just press send.'; msg.classList.add('ok');
  });
}

/* ---------- gallery: filters + lightbox ---------- */
const gal = $('gallery');
if (gal) {
  const items = $$('figure', gal);
  $$('.chip').forEach(c => c.addEventListener('click', () => {
    $$('.chip').forEach(x => { x.classList.toggle('on', x === c); x.setAttribute('aria-pressed', x === c); });
    const f = c.dataset.f;
    items.forEach(it => it.classList.toggle('hide', f !== 'all' && it.dataset.cat !== f));
  }));
  const lb = $('lb'), lbImg = $('lbImg'), lbCap = $('lbCap'), lbCount = $('lbCount');
  let cur = 0, lastFocus = null;
  const visible = () => items.filter(i => !i.classList.contains('hide'));
  const show = i => {
    const v = visible(); cur = (i + v.length) % v.length;
    const img = v[cur].querySelector('img');
    lbImg.src = img.src; lbImg.alt = img.alt; lbCap.textContent = img.alt; lbCount.textContent = `${cur + 1} / ${v.length}`;
  };
  const open = it => { lastFocus = document.activeElement; show(visible().indexOf(it)); lb.classList.add('open'); lb.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden'; $('lbClose').focus(); };
  const close = () => { lb.classList.remove('open'); lb.setAttribute('aria-hidden', 'true'); document.body.style.overflow = ''; lastFocus && lastFocus.focus(); };
  items.forEach(it => {
    it.tabIndex = 0; it.setAttribute('role', 'button');
    it.addEventListener('click', () => open(it));
    it.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(it); } });
  });
  $('lbClose').onclick = close; $('lbPrev').onclick = () => show(cur - 1); $('lbNext').onclick = () => show(cur + 1);
  lb.addEventListener('click', e => { if (e.target === lb) close(); });
  addEventListener('keydown', e => {
    if (!lb.classList.contains('open')) return;
    if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') show(cur + 1); if (e.key === 'ArrowLeft') show(cur - 1);
  });
}

/* =================== MOTION =================== */
(() => {
  const hero = $('home'), word = hero && hero.querySelector('.word'), hs = $('heroSlides'), hsBack = $('heroBg'), footIn = hero && hero.querySelector('.foot .wrap');
  const prog = $('prog'), fnav = $('fnav'), ctaImg = document.querySelector('.cta .box img');

  const splitWords = el => {
    el.innerHTML = el.textContent.trim().split(/\s+/)
      .map((w, i) => `<span class="w"><span style="transition-delay:${i * 50}ms">${w}</span></span>`).join(' ');
    el.classList.add('split');
  };
  const splitChars = el => {
    el.innerHTML = [...el.textContent].map((c, i) => c === ' '
      ? '<span class="ch sp"> </span>'
      : `<span class="ch" style="transition-delay:${150 + i * 60}ms">${c}</span>`).join('');
    el.classList.add('chars');
  };

  if (!reduce) {
    if (word) splitChars(word);
    $$('.head .h2, .faq .intro .h2, .visit .h2, .cta .h1, .rlist .h2, .split-me').forEach(splitWords);
    $$('.phead h1').forEach(el => { splitWords(el); el.classList.add('intro'); });
    $$('.band figure, .room figure, .story figure, .fac .pic, .visit .map, .phead .cover, .rlist figure, .gal figure, .offer-img')
      .forEach(f => f.classList.add('reveal-img'));
  }

  /* intro: on the home page wait for the hero photo; elsewhere start right away */
  const go = () => document.body.classList.add('loaded');
  const first = hs && hs.querySelector('img');
  if (reduce || !first) requestAnimationFrame(go);
  else Promise.race([first.decode ? first.decode().catch(() => {}) : Promise.resolve(), new Promise(r => setTimeout(r, 1400))])
    .then(() => requestAnimationFrame(go));

  const vio = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); vio.unobserve(e.target); }
  }), { threshold: .15, rootMargin: '0px 0px -60px 0px' });
  $$('.split:not(.intro), .reveal-img').forEach(el => vio.observe(el));
  $$('.phead h1.split').forEach(el => setTimeout(() => el.classList.add('in'), 150));
  // the wordmark starts fully clipped (zero visible area), so watch the footer's link row instead
  const mark = document.querySelector('footer .mark'), ftop = document.querySelector('footer .top');
  if (mark && ftop) new IntersectionObserver((es, o) => es.forEach(e => {
    if (e.isIntersecting) { mark.classList.add('in'); o.disconnect(); }
  }), { threshold: 0, rootMargin: '0px 0px -10% 0px' }).observe(ftop);

  /* scroll-linked: hero parallax, progress bar, floating nav, CTA parallax */
  let ticking = false;
  const frame = () => {
    ticking = false;
    const y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    const h = hero ? hero.offsetHeight : 360;
    if (hero && !reduce && y < h * 1.1) {
      word.style.transform = `translate3d(0,${y * .42}px,0)`;
      hs.style.transform = hsBack.style.transform = `translate3d(0,${y * .14}px,0)`;  // both photo layers move together
      footIn.style.transform = `translate3d(0,${y * .22}px,0)`;
      footIn.style.opacity = Math.max(0, 1 - y / 380);
    }
    if (prog) prog.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    if (fnav) fnav.classList.toggle('show', y > h - 120);
    if (!reduce && ctaImg) {
      const r = ctaImg.parentElement.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight) {
        const p = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
        ctaImg.style.transform = `translate3d(0,${(p * -70).toFixed(1)}px,0) scale(1.14)`;
      }
    }
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
  addEventListener('resize', frame); frame();

  /* floating nav: sliding highlight under the current page's link, follows hover */
  if (fnav) {
    const links = $$('.lk', fnav), hl = $('fnavHl'), wrap = $('fnavLinks');
    const moveHl = el => {
      if (!el) { hl.style.opacity = 0; return; }
      hl.style.opacity = 1; hl.style.width = el.offsetWidth + 'px'; hl.style.transform = `translateX(${el.offsetLeft}px)`;
    };
    const active = () => links.find(l => l.classList.contains('on'));
    links.forEach(l => l.addEventListener('mouseenter', () => moveHl(l)));
    wrap.addEventListener('mouseleave', () => moveHl(active()));
    const place = () => moveHl(active());
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(place);
    addEventListener('resize', place);
  }

  if (reduce || !fine) return;

  /* magnetic buttons */
  $$('.btn, .wa, .ctrl button, .chip').forEach(el => {
    el.addEventListener('mousemove', e => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      el.style.transform = `translate(${x * .2}px,${y * .3}px)`;
    });
    el.addEventListener('mouseleave', () => { el.style.transform = ''; });
  });

  /* custom cursor */
  const cur = $('cur'); if (!cur) return;
  document.documentElement.classList.add('has-cur');
  const dot = cur.querySelector('.cd'), ring = cur.querySelector('.cr'), label = ring.querySelector('b');
  let mx = -100, my = -100, rx = mx, ry = my, last = performance.now();
  addEventListener('mousemove', e => {
    mx = e.clientX; my = e.clientY;
    dot.style.transform = `translate3d(${mx}px,${my}px,0)`;
    cur.classList.remove('off');
  }, { passive: true });
  document.addEventListener('mouseleave', () => cur.classList.add('off'));
  addEventListener('blur', () => cur.classList.add('off'));
  addEventListener('mousedown', () => cur.classList.add('down'));
  addEventListener('mouseup', () => cur.classList.remove('down'));
  (function loop(now) {
    const k = 1 - Math.pow(1 - .18, Math.min(10, ((now || last) - last) / 16.67));
    last = now || last;
    rx += (mx - rx) * k; ry += (my - ry) * k;
    ring.style.transform = `translate3d(${rx.toFixed(1)}px,${ry.toFixed(1)}px,0)`;
    requestAnimationFrame(loop);
  })();
  const hover = (sel, cls, text) => $$(sel).forEach(el => {
    el.addEventListener('mouseenter', () => { cur.classList.add(cls); if (text) label.textContent = text; });
    el.addEventListener('mouseleave', () => cur.classList.remove(cls));
  });
  hover('a, button, select, input, textarea, .booking .f', 'link');
  hover('.room figure, .band figure, .story figure, .fac .pic, .rlist figure, .phead .cover, .offer-img', 'view', 'View');
  hover('.gal figure', 'view', 'Open');
  hover('.hero, .cta, footer, .lb', 'light');
  hover('.visit .map, .mapfull', 'off');
})();
