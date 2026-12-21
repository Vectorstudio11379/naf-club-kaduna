/* NAF Club website assistant — chat widget with quick links.
   Talks to the club's API (api/index.php?a=chat on Hostinger), which holds the AI key and
   enforces the question limit. The browser also remembers what is left so it can show it. */
(function () {
  'use strict';
  var cfg = window.NAFCLUB_CONFIG || {};
  var ENDPOINT = cfg.chatUrl || (cfg.apiUrl ? cfg.apiUrl.replace(/\/?$/, '/') + '?a=chat'
    : cfg.supabaseUrl ? cfg.supabaseUrl.replace(/\/$/, '') + '/functions/v1/naf-chat' : '');
  var KEY = cfg.apiUrl ? '' : cfg.supabaseAnonKey || '';
  var LIMIT = 4;
  var WA = 'https://wa.me/2348095595504';

  // Quick links: [chip label, prebuilt reply, button label, page]. Free — they never use a question.
  var QUICK = [
    ['Book a room', 'You can book any of our four rooms with the booking bar on the Rooms page. Pick your dates, room and number of guests, and our front desk will confirm your stay on WhatsApp.',
      'Open the booking bar', 'rooms.html#book'],
    ['Room rates', 'We have six room types: the Single Room, Deluxe Room, Luxury Double, Luxury Suite, Diplomatic Suite and Presidential Suite. The current nightly rate is shown on each room, along with its photos and amenities.',
      'See rooms & rates', 'rooms.html'],
    ['Facilities', 'Beyond your room, you can enjoy our restaurant, swimming pool, fitness centre and conference facilities, plus a 24-hour front desk and on-site parking.',
      'View facilities', 'facilities.html'],
    ['Reserve a table', 'Our air-conditioned restaurant serves breakfast, business lunches and family dinners. Send us a WhatsApp message with your date, time and number of guests to reserve a table.',
      'Reserve on WhatsApp', WA + '?text=' + encodeURIComponent("Hello NAF Club, I'd like to reserve a table at the restaurant.")],
    ['Directions', 'We are at 16 Rabah Road, Ungwan Sarki Muslimi, G.R.A, Kaduna North, Kaduna State. The Contact page has a map and all our phone numbers.',
      'Open map & contact', 'contact.html'],
    ['WhatsApp us', 'Our front desk is available 24 hours on WhatsApp at +234 809 559 5504, for bookings, enquiries or anything you need.',
      'Chat on WhatsApp', WA],
  ];
  var SUGGEST = ['Which room is best for a business trip?', 'Do you have a swimming pool?', 'How do I book a room?'];

  // ---------- storage
  function get(store, k, d) { try { var v = store.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function put(store, k, v) { try { store.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var visitor = get(localStorage, 'naf-chat-visitor', null);
  if (!visitor) {
    visitor = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    put(localStorage, 'naf-chat-visitor', visitor);
  }
  function quota() {
    var q = get(localStorage, 'naf-chat-quota', null);
    if (!q || (q.resetAt && Date.parse(q.resetAt) < Date.now())) q = { remaining: LIMIT, limit: LIMIT, resetAt: null };
    return q;
  }
  var log = get(sessionStorage, 'naf-chat-log', []);   // the conversation survives moving between pages

  // ---------- helpers
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // page names the assistant may mention, shown to visitors as friendly links
  var PAGES = {
    'index.html': 'home page', 'about.html': 'About page', 'rooms.html': 'Rooms page', 'rooms.html#book': 'booking bar',
    'facilities.html': 'Facilities page', 'gallery.html': 'Gallery', 'contact.html': 'Contact page',
    'room-single.html': 'Single Room page', 'room-deluxe.html': 'Deluxe Room page', 'room-luxury-suite.html': 'Luxury Suite page', 'room-diplomatic.html': 'Diplomatic Suite page',
    'room-luxury-double.html': 'Luxury Double page', 'room-presidential.html': 'Presidential Suite page'
  };
  function linkify(s) {
    return esc(s)
      .replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, function (u) {
        var label = /wa\.me/.test(u) ? 'WhatsApp' : u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
        return '<a href="' + u + '" target="_blank" rel="noopener">' + label + '</a>';
      })
      // "see room-presidential.html" -> "see the Presidential Suite page" (as a link)
      .replace(/(^|[\s(])(the\s+)?((?:index|about|rooms|facilities|gallery|contact|room-[a-z-]+)\.html(?:#[a-z-]+)?)(\s+page)?/gi, function (m, pre, the, file, pg) {
        var label = PAGES[file.toLowerCase()] || PAGES[file.toLowerCase().replace(/#.*$/, '')] || 'this page';
        if (pg && !/page$|bar$|Gallery$/.test(label)) label += ' page';
        var art = /^(home|booking)/.test(label) || the || /^(About|Rooms|Facilities|Gallery|Contact|Single|Deluxe|Diplomatic|Luxury|Presidential)/.test(label) ? 'the ' : '';
        return pre + art + '<a href="' + file + '">' + label + '</a>';
      })
      .replace(/\+234[\d ]{10,13}\d/g, function (n) {
        var d = n.replace(/ /g, '');
        return d === '+2348095595504'
          ? '<a href="https://wa.me/2348095595504" target="_blank" rel="noopener">' + n + '</a>'
          : '<a href="tel:' + d + '">' + n + '</a>';
      })
      .replace(/\bthe the\b/gi, 'the')
      .replace(/\n/g, '<br>');
  }
  function when(iso) {
    if (!iso) return 'later';
    var d = new Date(iso);
    return d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  }

  // ---------- styles + markup
  var css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = 'assets/chat.css?v=6';
  document.head.appendChild(css);

  var root = document.createElement('div');
  root.className = 'nc';
  root.innerHTML =
    '<button class="nc-fab" type="button" aria-expanded="false" aria-controls="ncPanel" aria-label="Open the NAF Club assistant">' +
      '<svg class="nc-ic-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.2A8.5 8.5 0 1 1 20 11.5z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/></svg>' +
      '<svg class="nc-ic-close" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
    '</button>' +
    '<section class="nc-panel" id="ncPanel" role="dialog" aria-label="NAF Club assistant" hidden>' +
      '<header class="nc-head">' +
        '<img src="images/naf_logo.png?v=2" alt="">' +
        '<div><strong>NAF Club assistant</strong><span class="nc-left" id="ncLeft"></span></div>' +
        '<button class="nc-x" type="button" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '</header>' +
      '<div class="nc-body" id="ncBody">' +
        '<div class="nc-log" id="ncLog" aria-live="polite"></div>' +
      '</div>' +
      '<nav class="nc-quick" aria-label="Quick links">' +
        QUICK.map(function (q, i) { return '<button type="button" data-q="' + i + '">' + esc(q[0]) + '</button>'; }).join('') +
      '</nav>' +
      '<form class="nc-form" id="ncForm" autocomplete="off">' +
        '<input id="ncInput" maxlength="500" placeholder="Ask about rooms, rates, facilities…" aria-label="Your question">' +
        '<button type="submit" aria-label="Send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>' +
      '</form>' +
    '</section>';
  document.body.appendChild(root);

  var fab = root.querySelector('.nc-fab'), panel = root.querySelector('.nc-panel');
  var logEl = root.querySelector('#ncLog'), body = root.querySelector('#ncBody');
  var form = root.querySelector('#ncForm'), input = root.querySelector('#ncInput');
  var leftEl = root.querySelector('#ncLeft');
  var busy = false;

  function open(state) {
    var on = state === undefined ? panel.hidden : state;
    panel.hidden = !on;
    root.classList.toggle('open', on);
    fab.setAttribute('aria-expanded', on);
    fab.setAttribute('aria-label', on ? 'Close the NAF Club assistant' : 'Open the NAF Club assistant');
    if (on) { hideGreet(); render(); setTimeout(function () { if (!input.disabled) input.focus(); }, 60); }
  }
  fab.addEventListener('click', function () { open(); });

  // ---------- greeting: 5 seconds after the page opens, once per visit, unless the chat was already used
  var greet = null;
  function hideGreet() {
    if (!greet) return;
    greet.classList.remove('show');
    var g = greet; greet = null;
    setTimeout(function () { g.remove(); }, 300);
    put(sessionStorage, 'naf-chat-greeted', 1);
  }
  if (!get(sessionStorage, 'naf-chat-greeted', 0) && !log.length) {
    setTimeout(function () {
      if (!panel.hidden || get(sessionStorage, 'naf-chat-greeted', 0)) return;
      greet = document.createElement('div');
      greet.className = 'nc-greet';
      greet.setAttribute('role', 'status');
      greet.innerHTML =
        '<button class="nc-greet-x" type="button" aria-label="Dismiss"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
        '<button class="nc-greet-body" type="button"><img src="images/naf_logo.png?v=2" alt="">' +
        '<span><strong>Welcome to NAF Club 👋</strong>Need help with rooms, rates or facilities? Ask me here.</span></button>';
      root.appendChild(greet);
      root.classList.add('ping');
      requestAnimationFrame(function () { requestAnimationFrame(function () { if (greet) greet.classList.add('show'); }); });
      greet.querySelector('.nc-greet-body').addEventListener('click', function () { root.classList.remove('ping'); open(true); });
      greet.querySelector('.nc-greet-x').addEventListener('click', hideGreet);
      put(sessionStorage, 'naf-chat-greeted', 1);
    }, 5000);
  }
  fab.addEventListener('click', function () { root.classList.remove('ping'); });
  root.querySelector('.nc-x').addEventListener('click', function () { open(false); fab.focus(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { open(false); fab.focus(); } });

  function bubble(role, html, cls) {
    return '<div class="nc-msg ' + role + (cls ? ' ' + cls : '') + '">' + html + '</div>';
  }

  function render() {
    var q = quota();
    var out = bubble('bot', 'Hello! I can answer questions about our rooms, rates and facilities. You can ask me <b>' +
      q.limit + ' questions</b>. Or tap a quick link below for an instant answer — those are always free.');
    log.forEach(function (m) {
      var html = m.role === 'user' ? esc(m.content) : linkify(m.content);
      if (m.retry) html += '<button type="button" class="nc-go nc-retry" data-retry="' + esc(m.retry) + '">Try again</button>';
      if (m.link) {
        var ext = /^https?:/.test(m.link[1]);
        html += (m.retry ? ' ' : '') + '<a class="nc-go' + (m.retry ? ' line' : '') + '" href=""' + esc(m.link[1]) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + esc(m.link[0]) +
          ' <svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (ext ? 'M7 17 17 7M8 7h9v9' : 'M5 12h14M13 6l6 6-6 6') + '"/></svg></a>';
      }
      out += bubble(m.role === 'user' ? 'me' : 'bot', html, m.cls);
    });
    if (!log.length && q.remaining > 0 && ENDPOINT) {
      out += '<div class="nc-suggest">' + SUGGEST.map(function (s) { return '<button type="button">' + esc(s) + '</button>'; }).join('') + '</div>';
    }
    if (busy) out += '<div class="nc-msg bot nc-typing" aria-label="Typing"><i></i><i></i><i></i></div>';
    if (q.remaining <= 0) {
      out += bubble('bot', 'You\'ve used all ' + q.limit + ' questions' + (q.resetAt ? ' — you\'ll get new ones on <b>' + esc(when(q.resetAt)) + '</b>' : '') +
        '. For anything else, our front desk is open 24 hours: <a href="' + WA + '" target="_blank" rel="noopener">WhatsApp us</a> or call <a href="tel:+2348030739014">+234 803 073 9014</a>.', 'nc-note');
    }
    logEl.innerHTML = out;
    logEl.querySelectorAll('.nc-suggest button').forEach(function (b) {
      b.addEventListener('click', function () { ask(b.textContent); });
    });
    logEl.querySelectorAll('.nc-retry').forEach(function (b) {
      b.addEventListener('click', function () {
        // drop the failed question and its error, then ask it again
        log = log.filter(function (m) { return m.cls !== 'nc-failed' && m.cls !== 'nc-err'; });
        ask(b.getAttribute('data-retry'));
      });
    });

    var off = q.remaining <= 0 || !ENDPOINT;
    input.disabled = off || busy;
    form.querySelector('button').disabled = off || busy;
    input.placeholder = !ENDPOINT ? 'The assistant is not switched on yet' : q.remaining <= 0 ? 'No questions left — use the links above' : 'Ask about rooms, rates, facilities…';
    leftEl.textContent = !ENDPOINT ? 'Offline' : q.remaining + ' of ' + q.limit + ' questions left';
    body.scrollTop = body.scrollHeight;
  }

  function save() { put(sessionStorage, 'naf-chat-log', log.slice(-30)); }

  function ask(text) {
    text = (text || '').trim().slice(0, 500);
    var q = quota();
    if (!text || busy || q.remaining <= 0 || !ENDPOINT) return;
    var mine = { role: 'user', content: text };
    log.push(mine);
    save(); busy = true; input.value = ''; render();

    // send the recent conversation (must start with a question)
    var turns = log.filter(function (m) { return !m.cls; }).map(function (m) { return { role: m.role, content: m.content }; }).slice(-(2 * LIMIT - 1));
    while (turns.length && turns[0].role !== 'user') turns.shift();

    var headers = { 'Content-Type': 'application/json' };
    if (KEY) headers.apikey = KEY;
    if (/^eyJ/.test(KEY)) headers.Authorization = 'Bearer ' + KEY;

    fetch(ENDPOINT, { method: 'POST', headers: headers, body: JSON.stringify({ visitor: visitor, messages: turns }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, d: d }; }); })
      .then(function (res) {
        var d = res.d;
        if (res.status === 200 && d.reply) {
          log.push({ role: 'assistant', content: d.reply });
          put(localStorage, 'naf-chat-quota', { remaining: d.remaining, limit: d.limit || LIMIT, resetAt: d.resetAt });
        } else if (res.status === 429 && d.error === 'limit') {
          log.splice(log.indexOf(mine), 1);   // the question was not answered
          put(localStorage, 'naf-chat-quota', { remaining: 0, limit: d.limit || LIMIT, resetAt: d.resetAt });
        } else {
          throw new Error(d.error || res.status);
        }
      })
      .catch(function () {
        mine.cls = 'nc-failed';   // keep it on screen, but don't send it to the AI again
        log.push({ role: 'assistant', cls: 'nc-err', retry: mine.content, link: ['WhatsApp us', WA],
          content: 'Sorry, I couldn\'t answer that just now. It didn\'t use up a question. Please try again, or ask our front desk on WhatsApp.' });
      })
      .then(function () { busy = false; save(); render(); if (!input.disabled) input.focus(); });
  }

  // quick links answer straight away with a prebuilt message and a link to the page
  root.querySelector('.nc-quick').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-q]');
    if (!b || busy) return;
    var q = QUICK[+b.getAttribute('data-q')];
    log.push({ role: 'user', content: q[0], cls: 'nc-pick' });
    log.push({ role: 'assistant', content: q[1], cls: 'nc-canned', link: [q[2], q[3]] });
    save(); render();
  });

  form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
})();
