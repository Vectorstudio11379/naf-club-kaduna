"""Builds the inner pages of the NAF Club site from one shared template, and keeps the
home page's navigation and footer in sync.  Run:  python tools/build_pages.py
Edit page content in the PAGES section below, then re-run."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WA = "2348095595504"
PAGES_NAV = [("index.html", "Home"), ("about.html", "About"), ("rooms.html", "Rooms"),
             ("facilities.html", "Facilities"), ("gallery.html", "Gallery"), ("contact.html", "Contact")]


def wa(text=""):
    from urllib.parse import quote
    return f"https://wa.me/{WA}" + (f"?text={quote(text)}" if text else "")


# ---------------------------------------------------------------- shared chrome
SYMBOLS = """<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="ar" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></symbol>
  <symbol id="al" viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></symbol>
  <symbol id="aru" viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9"/></symbol>
  <symbol id="x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></symbol>
  <symbol id="pin" viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></symbol>
  <symbol id="phone" viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></symbol>
  <symbol id="chat" viewBox="0 0 24 24"><path d="M20 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.2A8.5 8.5 0 1 1 20 11.5z"/></symbol>
</svg>"""

WA_FLOAT = f"""<a class="wa" href="{wa()}" target="_blank" rel="noopener" aria-label="Chat on WhatsApp">
  <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3M12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 0 1 12 2.2a9.8 9.8 0 0 1 0 19.6M12 0a12 12 0 0 0-10.3 18L0 24l6.2-1.6A12 12 0 1 0 12 0"/></svg>
</a>"""


def book_href(page):
    return "#book" if page in ("index.html", "rooms.html") else "rooms.html#book"


def top_chrome(page):
    links = "".join(
        f'<a class="lk{" on" if href == page else ""}" href="{href}">{label}</a>'
        for href, label in PAGES_NAV if href != "index.html")
    mlinks = "\n    ".join(
        f'<a{" class=\"on\"" if href == page else ""} href="{href}"><span>0{i + 1}</span>{label}</a>'
        for i, (href, label) in enumerate(PAGES_NAV))
    return f"""<div class="progress" id="prog" aria-hidden="true"></div>
<div class="cur off" id="cur" aria-hidden="true"><div class="cd"><i></i></div><div class="cr"><i></i><b>View</b></div></div>
<nav class="fnav" id="fnav" aria-label="Quick navigation">
  <a class="bm" href="index.html"><img src="images/naf_logo.png" alt="">NAF Club</a>
  <span class="div" aria-hidden="true"></span>
  <div class="links" id="fnavLinks">
    <span class="hl" id="fnavHl" aria-hidden="true"></span>
    {links}
  </div>
  <a class="btn btn-royal" href="{book_href(page)}">Book a stay <svg class="i"><use href="#ar"/></svg></a>
  <button class="menu-b" type="button" aria-label="Open menu" aria-controls="mmenu" aria-expanded="false"><span></span><span></span></button>
</nav>
<div class="mmenu" id="mmenu" aria-hidden="true">
  <nav aria-label="Mobile">
    {mlinks}
  </nav>
  <div class="mfoot">
    <a href="tel:+2348030739014">+234 803 073 9014</a>
    <a href="{wa()}" target="_blank" rel="noopener">WhatsApp</a>
  </div>
</div>
"""


def main_nav(page, dark=True):
    lis = "\n".join(
        f'        <li><a{" class=\"on\" aria-current=\"page\"" if href == page else ""} href="{href}">{label}</a></li>'
        for href, label in PAGES_NAV)
    return f"""  <nav class="nav{' dark' if dark else ''}" aria-label="Main">
    <div class="wrap">
      <a class="brand" href="index.html"><img src="images/naf_logo.png" alt="">NAF Club</a>
      <ul>
{lis}
      </ul>
      <div class="nav-r">
        <a class="btn" href="{book_href(page)}">Book a stay <svg class="i"><use href="#aru"/></svg></a>
        <button class="menu-b" type="button" aria-label="Open menu" aria-controls="mmenu" aria-expanded="false"><span></span><span></span></button>
      </div>
    </div>
  </nav>"""


FOOTER = f"""<footer>
  <div class="wrap">
    <div class="top">
      <div>
        <a class="brand" href="index.html"><img src="images/naf_logo.png" alt="">NAF Club Kaduna</a>
        <p>Your home of comfort, leisure and hospitality. Managed by NAFIL LTD.</p>
      </div>
      <div><h4>Explore</h4><ul><li><a href="about.html">About</a></li><li><a href="rooms.html">Rooms</a></li><li><a href="facilities.html">Facilities</a></li><li><a href="gallery.html">Gallery</a></li><li><a href="contact.html">Contact</a></li></ul></div>
      <div><h4>Contact</h4><ul><li><a href="tel:+2348030739014">+234 803 073 9014</a></li><li><a href="tel:+2349047945000">+234 904 794 5000</a></li><li><a href="{wa()}" target="_blank" rel="noopener">WhatsApp</a></li></ul></div>
      <div><h4>Visit</h4><ul><li>16 Rabah Road</li><li>G.R.A, Kaduna North</li><li>Kaduna State, Nigeria</li></ul></div>
    </div>
    <div class="mark" aria-hidden="true">NAF CLUB</div>
    <div class="bot"><span>© 2026 NAF Club Kaduna. All rights reserved.</span><span>Managed by NAFIL LTD</span><a class="staff" href="portal.html">Staff portal (demo) <svg class="i"><use href="#aru"/></svg></a></div>
  </div>
</footer>"""


def cta(title, text, primary=("Book a stay", "rooms.html#book")):
    return f"""<section class="cta">
  <div class="box rv">
    <img src="images/aerial_shoot.webp" alt="" loading="lazy">
    <div class="cta-in">
      <div>
        <h2 class="h1">{title}</h2>
        <p>{text}</p>
      </div>
      <div class="btns">
        <a class="btn btn-white" href="{primary[1]}">{primary[0]} <svg class="i"><use href="#ar"/></svg></a>
        <a class="btn btn-ghost" href="tel:+2348030739014">Call us</a>
      </div>
    </div>
  </div>
</section>"""


BOOKING = """<section class="booking inline" id="book" aria-label="Check availability">
  <form id="bookBar" novalidate>
    <div class="f"><label for="bkIn">Check-in</label><input type="date" id="bkIn" required></div>
    <div class="f"><label for="bkOut">Check-out</label><input type="date" id="bkOut" required></div>
    <div class="f"><label for="bkGuests">Guests</label>
      <select id="bkGuests"><option>1 Adult</option><option selected>2 Adults</option><option>3 Adults</option><option>4 Adults</option><option>5+ Guests</option></select></div>
    <div class="f"><label for="bkRoom">Room</label>
      <select id="bkRoom"><option>Deluxe Room</option><option>Diplomatic Room</option><option>Luxury Double</option><option>Presidential Suite</option></select></div>
    <button class="btn btn-royal go" type="submit">Check availability <svg class="i"><use href="#ar"/></svg></button>
  </form>
  <p class="err" id="bkErr" role="alert"></p>
</section>"""


def faq(items, intro_title, intro_text):
    qa = "\n".join(
        f"""      <div class="qa{' open' if i == 0 else ''}"><button aria-expanded="{'true' if i == 0 else 'false'}">{q}<span class="pm"></span></button>
        <div class="a"><div><p>{a}</p></div></div></div>""" for i, (q, a) in enumerate(items))
    return f"""<section class="sec" id="faq">
  <div class="wrap faq">
    <div class="intro rv">
      <div class="eyebrow">FAQ</div>
      <h2 class="h2">{intro_title}</h2>
      <p class="muted">{intro_text}</p>
      <a class="link" href="{wa()}" target="_blank" rel="noopener">Ask us on WhatsApp <svg class="i"><use href="#ar"/></svg></a>
    </div>
    <div class="faqlist rv d1">
{qa}
    </div>
  </div>
</section>"""


def phead(crumb, title, lead, cover=None, cover_alt=""):
    cov = f'\n    <figure class="cover"><img src="images/{cover}" alt="{cover_alt}"></figure>' if cover else ""
    return f"""  <div class="wrap">
    <div class="top">
      <div>
        <nav class="crumb" aria-label="Breadcrumb"><a href="index.html">Home</a>/<span>{crumb}</span></nav>
        <h1>{title}</h1>
      </div>
      <p class="lead">{lead}</p>
    </div>{cov}
  </div>"""


def page(file, title, desc, header_inner, body, extra=""):
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} — NAF Club Kaduna</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#1d3fb0">
<link rel="icon" href="images/naf_logo.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/style.css">
</head>
<body>
{top_chrome(file)}
{SYMBOLS}

<header class="phead">
{main_nav(file)}
{header_inner}
</header>

{body}

{FOOTER}

{WA_FLOAT}
{extra}
<script src="assets/config.js?v=2"></script>
<script src="assets/rates.js?v=2"></script>
<script src="assets/main.js"></script>
</body>
</html>
"""
    (ROOT / file).write_text(html, encoding="utf-8")
    print("wrote", file)


# ---------------------------------------------------------------- PAGES
FACILITIES = [
    ("accommodation", "Hotel Accommodation", "luxury_double.webp",
     "Comfortable rooms for short and extended stays, from the Deluxe Room to the Presidential Suite, each finished with aviation-inspired artwork that celebrates the Nigerian Air Force.",
     ["Four room categories", "Short and extended stays", "Air-conditioned rooms", "Supported by our 24-hour front desk"],
     ("View rooms", "rooms.html")),
    ("restaurant", "Restaurant", "restuarant.webp",
     "Dining services in a welcoming environment. A calm, air-conditioned dining room with dressed tables — ideal for breakfast, business lunches and family dinners.",
     ["Table service in a calm dining room", "Air-conditioned", "Reservations by phone or WhatsApp"],
     ("Reserve a table", wa("Hello NAF Club, I'd like to reserve a table at the restaurant."))),
    ("conference", "Conference Facilities", "conference_hall.webp",
     "Spaces for meetings and corporate engagements, with a boardroom-style table, ergonomic seating and air-conditioning.",
     ["Boardroom-style table", "Ergonomic mesh chairs", "Air-conditioned", "Available for meetings and corporate engagements"],
     ("Enquire about a meeting", "contact.html")),
    ("pool", "Swimming Pool", "pool.webp",
     "A clean, well-kept outdoor pool with a poolside tent and shaded seating — the perfect place to relax in the afternoon.",
     ["Tiled outdoor pool", "Poolside tent", "Shaded tables and seating", "Lawn area beside the pool"],
     None),
    ("fitness", "Fitness Centre", "gym.webp",
     "A bright, mirrored gym to keep up your routine while you stay with us.",
     ["Treadmills", "Elliptical trainer", "Multi-station weight machine", "Exercise bikes and exercise balls"],
     None),
    ("front-desk", "24-Hour Front Desk", "reception.webp",
     "Our reception team is on hand around the clock for check-in, enquiries and anything you need during your stay.",
     ["Open 24 hours", "Check-in and enquiries", "Lounge seating", "24-hour customer service"],
     ("Contact us", "contact.html")),
]

ROOMS = [
    ("Deluxe Room", "deluxe.webp",
     "A bright, welcoming room with a large double bed, bedside tables, a dressing table with mirror and soft wall lighting. Framed aviation artwork completes the space.",
     ["Large double bed", "Dressing table with mirror", "Bedside tables and telephone", "Aviation-inspired artwork"]),
    ("Diplomatic Room", "diplomantic.webp",
     "A calm, airy room with a generous double bed, full-length curtains and a large window that lets in natural light.",
     ["Double bed", "Air-conditioning", "Full-length curtains", "Bedside table and wall lighting"]),
    ("Luxury Double", "luxury_double.webp",
     "A spacious room with a separate sitting area — two leather armchairs and a coffee table — plus a wall-mounted TV.",
     ["Double bed", "Sitting area with armchairs", "Wall-mounted TV", "Air-conditioning"]),
    ("Presidential Suite", "presidential.webp",
     "Our signature room: a large double bed dressed with the Air Force crest, a work desk, a full-length mirror and a wall-mounted TV.",
     ["Large double bed", "Work desk and chair", "Wall-mounted TV", "Air-conditioning"]),
]

GALLERY = [
    ("aerial_shoot", "Aerial view of the NAF Club compound", "grounds"),
    ("front_view", "Reception building", "grounds"),
    ("entrance", "Main gate on Rabah Road", "grounds"),
    ("reception", "Front desk", "facilities"),
    ("presidential", "Presidential Suite", "rooms"),
    ("pool", "Swimming pool", "facilities"),
    ("deluxe", "Deluxe Room", "rooms"),
    ("restuarant", "Restaurant", "facilities"),
    ("luxury_double", "Luxury Double", "rooms"),
    ("conference_hall", "Conference room", "facilities"),
    ("diplomantic", "Diplomatic Room", "rooms"),
    ("gym", "Fitness centre", "facilities"),
]


def build_about():
    offer = "\n".join(f"""      <a href="facilities.html#{fid}" class="rv{' d1' if i % 3 == 1 else ' d2' if i % 3 == 2 else ''}">
        <div class="offer-img"><img src="images/{img}" alt="{name}" loading="lazy"></div>
        <div class="row"><h3 class="h3">{name}</h3><svg class="i"><use href="#aru"/></svg></div>
        <p class="small">{text.split('.')[0]}.</p>
      </a>""" for i, (fid, name, img, text, _, _) in enumerate(FACILITIES))
    body = f"""<section class="sec about">
  <div class="wrap">
    <div class="grid">
      <div class="side rv">
        <div class="eyebrow">01 — Who we are</div>
        <p class="muted">Associated with the Nigerian Air Force and managed by NAFIL LTD.</p>
      </div>
      <p class="statement" id="reveal" data-accent="stay,|dine,|meet|unwind">For years, NAF Club has been part of Kaduna's hospitality and social life — a place to stay, dine, meet and unwind, right in the heart of G.R.A.</p>
    </div>
    <div class="stats">
      <div class="stat rv"><div class="n"><span data-count="6">0</span></div><div class="small">Facilities on site</div></div>
      <div class="stat rv d1"><div class="n">24/7</div><div class="small">Front desk &amp; customer service</div></div>
      <div class="stat rv d2"><div class="n"><span data-count="4">0</span></div><div class="small">Room categories</div></div>
      <div class="stat rv d3"><div class="n"><span data-count="2020" data-from="2000">2000</span></div><div class="small">Renovated &amp; upgraded</div></div>
    </div>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="head">
      <div class="rv"><div class="eyebrow">02 — Our story</div><h2 class="h2">A Kaduna landmark of hospitality</h2></div>
      <p class="muted rv d1">From its long association with the Nigerian Air Force to its 2020 renovation, NAF Club has kept its place at the centre of Kaduna's social scene.</p>
    </div>
    <div class="tl">
      <div class="rv"><div class="k">Heritage</div><h3 class="h3">A longstanding presence</h3><p class="muted">NAF Club Kaduna has a longstanding presence in Kaduna's hospitality and social scene. It is associated with the Nigerian Air Force and is managed by NAFIL LTD.</p></div>
      <div class="rv"><div class="k">Over the years</div><h3 class="h3">A destination for every occasion</h3><p class="muted">The club has served as a destination for accommodation, social interaction, relaxation and special occasions.</p></div>
      <div class="rv"><div class="k">October 2020</div><h3 class="h3">Renovated and upgraded</h3><p class="muted">The facility was renovated and upgraded, reflecting an ongoing effort to improve its hospitality and recreational offerings.</p></div>
    </div>
    <div class="band">
      <figure class="rv"><img src="images/front_view.webp" alt="Reception building" loading="lazy"></figure>
      <figure class="rv d1"><img src="images/reception.webp" alt="Front desk" loading="lazy"></figure>
      <figure class="rv d2"><img src="images/pool.webp" alt="Swimming pool" loading="lazy"></figure>
    </div>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="head">
      <div class="rv"><div class="eyebrow">03 — What we offer</div><h2 class="h2">Everything you need, in one place</h2></div>
      <p class="muted rv d1">Accommodation, dining, conferences and leisure, all under one roof.</p>
    </div>
    <div class="offer">
{offer}
    </div>
  </div>
</section>

{cta("Come and stay with us", "Book a room, arrange a meeting or reserve a table. Our team is ready to help, day or night.")}"""
    page("about.html", "About", "About NAF Club Kaduna: a longstanding Kaduna destination associated with the Nigerian Air Force and managed by NAFIL LTD.",
         phead("About", "About NAF Club", "Your home of comfort, leisure and hospitality, at 16 Rabah Road, G.R.A, Kaduna.", "entrance.webp", "NAF Club main gate"), body)


def build_rooms():
    arts = "\n".join(f"""    <article id="room-{i + 1}">
      <figure class="rv"><img src="images/{img}" alt="{name}" loading="lazy"></figure>
      <div class="body rv d1">
        <div class="num">0{i + 1} / 04</div>
        <h2 class="h2">{name}</h2>
        <p class="rate" data-rate="{name}">Rates on request</p>
        <p class="muted">{desc}</p>
        <ul class="feats">{''.join(f'<li>{f}</li>' for f in feats)}</ul>
        <div class="btns">
          <a class="btn btn-royal" href="#book" data-room="{name}">Book this room <svg class="i"><use href="#ar"/></svg></a>
          <a class="btn btn-line" href="{wa(f"Hello NAF Club, I'd like to ask about the {name}.")}" target="_blank" rel="noopener"><svg class="i"><use href="#chat"/></svg>Ask about rates</a>
        </div>
      </div>
    </article>""" for i, (name, img, desc, feats) in enumerate(ROOMS))
    body = f"""{BOOKING}

<section class="sec">
  <div class="wrap">
    <div class="rlist">
{arts}
    </div>
    <p class="note rv">Rates are per room, per night. Call or message us to confirm availability before you travel.</p>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="head">
      <div class="rv"><div class="eyebrow">Every stay includes</div><h2 class="h2">More than a room</h2></div>
      <p class="muted rv d1">Guests can enjoy the club's facilities throughout their stay.</p>
    </div>
    <div class="stats" style="margin-top:0">
      <div class="stat rv"><div class="n" style="font-size:24px;letter-spacing:-.02em">Restaurant</div><div class="small">Dining in a welcoming environment</div></div>
      <div class="stat rv d1"><div class="n" style="font-size:24px;letter-spacing:-.02em">Swimming pool</div><div class="small">Outdoor pool with shaded seating</div></div>
      <div class="stat rv d2"><div class="n" style="font-size:24px;letter-spacing:-.02em">Fitness centre</div><div class="small">Treadmills, weights and more</div></div>
      <div class="stat rv d3"><div class="n" style="font-size:24px;letter-spacing:-.02em">24-hour desk</div><div class="small">Help around the clock</div></div>
    </div>
  </div>
</section>

{faq([
        ("How do I book a room?", f'Choose your dates, guests and room in the booking bar above and press <b>Check availability</b> — it sends your request to our WhatsApp line. You can also call <a href="tel:+2348030739014">+234 803 073 9014</a>.'),
        ("What are your room rates?", f'Current nightly rates are shown with each room above. Rates can change, so we confirm the price when you book. Where a room says "Rates on request", <a href="{wa()}" target="_blank" rel="noopener">message us on WhatsApp</a> or call.'),
        ("Do you offer extended stays?", "Yes. Our rooms are suitable for both short and extended stays."),
        ("Is the front desk open at night?", "Yes. Our front desk and customer service are available 24 hours a day."),
    ], "Booking questions", "Everything you need to know before you arrive.")}

{cta("Ready when you are", "Send us your dates and we'll confirm availability.", ("Check availability", "#book"))}"""
    page("rooms.html", "Rooms", "Rooms at NAF Club Kaduna: Deluxe Room, Diplomatic Room, Luxury Double and Presidential Suite. Book via WhatsApp.",
         phead("Rooms", "Rooms", "Comfortable rooms for short and extended stays, each finished with aviation-inspired artwork that celebrates the Nigerian Air Force."), body)


def build_facilities():
    arts = []
    for i, (fid, name, img, text, feats, btn) in enumerate(FACILITIES):
        b = ""
        if btn:
            ext = btn[1].startswith("http")
            b = f"""
        <div class="btns"><a class="btn btn-line" href="{btn[1]}"{' target="_blank" rel="noopener"' if ext else ''}>{btn[0]} <svg class="i"><use href="#ar"/></svg></a></div>"""
        arts.append(f"""    <article id="{fid}">
      <figure class="rv"><img src="images/{img}" alt="{name}" loading="lazy"></figure>
      <div class="body rv d1">
        <div class="num">0{i + 1} / 06</div>
        <h2 class="h2">{name}</h2>
        <p class="muted">{text}</p>
        <ul class="feats">{''.join(f'<li>{f}</li>' for f in feats)}</ul>{b}
      </div>
    </article>""")
    body = f"""<section class="sec">
  <div class="wrap">
    <div class="rlist">
{chr(10).join(arts)}
    </div>
  </div>
</section>

{cta("Plan your visit", "Stay the night, hold a meeting or simply enjoy the pool. We're open around the clock.")}"""
    page("facilities.html", "Facilities", "Facilities at NAF Club Kaduna: hotel rooms, restaurant, conference facilities, swimming pool, fitness centre and a 24-hour front desk.",
         phead("Facilities", "Facilities", "From restful nights to productive meetings, accommodation, dining, conferences and leisure come together under one roof.", "pool.webp", "Swimming pool"), body)


def build_gallery():
    figs = "\n".join(f'      <figure data-cat="{cat}"><img src="images/{img}.webp" alt="{alt}" loading="lazy"><figcaption>{alt}</figcaption></figure>'
                     for img, alt, cat in GALLERY)
    body = f"""<section class="sec">
  <div class="wrap">
    <div class="filters rv" role="toolbar" aria-label="Filter photos">
      <button class="chip on" data-f="all" aria-pressed="true">All</button>
      <button class="chip" data-f="grounds" aria-pressed="false">Grounds</button>
      <button class="chip" data-f="rooms" aria-pressed="false">Rooms</button>
      <button class="chip" data-f="facilities" aria-pressed="false">Facilities</button>
    </div>
    <div class="gal" id="gallery">
{figs}
    </div>
  </div>
</section>

{cta("See it for yourself", "Book a room or drop by. We look forward to welcoming you.")}"""
    lightbox = """<div class="lb" id="lb" role="dialog" aria-modal="true" aria-label="Photo viewer" aria-hidden="true">
  <button class="x" id="lbClose" aria-label="Close"><svg class="i"><use href="#x"/></svg></button>
  <img id="lbImg" src="" alt="">
  <div class="bar">
    <button id="lbPrev" class="nav-b" aria-label="Previous photo"><svg class="i"><use href="#al"/></svg></button>
    <span><b id="lbCap"></b>&nbsp;&nbsp;<span id="lbCount"></span></span>
    <button id="lbNext" class="nav-b" aria-label="Next photo"><svg class="i"><use href="#ar"/></svg></button>
  </div>
</div>"""
    page("gallery.html", "Gallery", "Photos of NAF Club Kaduna: the grounds, rooms, restaurant, pool, gym and conference room.",
         phead("Gallery", "Gallery", "A look around the club: the grounds, our rooms and our facilities."), body, lightbox)


def build_contact():
    body = f"""<section class="sec">
  <div class="wrap contact">
    <div class="rv">
      <div class="eyebrow">Visit, call or message</div>
      <h2 class="h2 split-me" style="margin-top:20px">We're here day and night</h2>
      <dl style="margin-top:40px">
        <div><dt>Address</dt><dd>16 Rabah Road, Ungwan Sarki Muslimi, G.R.A, Kaduna North, Kaduna State, Nigeria</dd></div>
        <div><dt>Phone</dt><dd><a href="tel:+2348030739014">+234 803 073 9014</a><br><a href="tel:+2349047945000">+234 904 794 5000</a><br><a href="tel:+2348095595504">+234 809 559 5504</a></dd></div>
        <div><dt>WhatsApp</dt><dd><a href="{wa()}" target="_blank" rel="noopener">+234 809 559 5504</a></dd></div>
        <div><dt>Hours</dt><dd>Front desk open 24 hours</dd></div>
      </dl>
      <div class="btns" style="display:flex;flex-wrap:wrap;gap:12px;margin-top:32px">
        <a class="btn btn-royal" href="{wa()}" target="_blank" rel="noopener"><svg class="i"><use href="#chat"/></svg>Chat on WhatsApp</a>
        <a class="btn btn-line" href="tel:+2348030739014"><svg class="i"><use href="#phone"/></svg>Call us</a>
      </div>
    </div>
    <form class="form rv d1" id="enquiry" novalidate>
      <div><label for="eName">Your name</label><input id="eName" name="name" autocomplete="name" required></div>
      <div><label for="ePhone">Phone (optional)</label><input id="ePhone" name="phone" type="tel" autocomplete="tel"></div>
      <div><label for="eTopic">Enquiry</label>
        <select id="eTopic" name="topic"><option>Room booking</option><option>Restaurant reservation</option><option>Conference or meeting</option><option>General enquiry</option></select></div>
      <div><label for="eDate">Date (optional)</label><input id="eDate" name="date" type="date"></div>
      <div class="full"><label for="eMsg">Message</label><textarea id="eMsg" name="message" rows="4" required placeholder="How can we help?"></textarea></div>
      <div class="full send"><button class="btn btn-royal" type="submit">Send via WhatsApp <svg class="i"><use href="#ar"/></svg></button><p class="formmsg" id="enqMsg" role="status"></p></div>
    </form>
  </div>
  <div class="wrap">
    <div class="mapfull rv"><iframe title="NAF Club location map" loading="lazy" referrerpolicy="no-referrer-when-downgrade"
      src="https://maps.google.com/maps?q=16%20Rabah%20Road%2C%20GRA%2C%20Kaduna%2C%20Nigeria&z=15&output=embed"></iframe></div>
  </div>
</section>

{faq([
        ("Where is NAF Club located?", "16 Rabah Road, Ungwan Sarki Muslimi, G.R.A, Kaduna North, Kaduna State, Nigeria."),
        ("What is the best way to reach you?", f'WhatsApp is quickest: <a href="{wa()}" target="_blank" rel="noopener">+234 809 559 5504</a>. You can also call any of our three lines.'),
        ("Can I hold a meeting here?", "Yes. Our conference facilities cater for meetings and corporate engagements. Contact us to discuss your date."),
        ("Who manages NAF Club?", "NAF Club Kaduna is associated with the Nigerian Air Force and is managed by NAFIL LTD."),
    ], "Good to know", "Quick answers before you get in touch.")}"""
    page("contact.html", "Contact", "Contact NAF Club Kaduna: 16 Rabah Road, G.R.A, Kaduna. Phone +234 803 073 9014, WhatsApp +234 809 559 5504.",
         phead("Contact", "Get in touch", "Reach us by phone or WhatsApp, or drop by. Our front desk is open 24 hours."), body)


def sync_home():
    p = ROOT / "index.html"
    s = p.read_text(encoding="utf-8")
    s = re.sub(r'<div class="progress".*?</nav>\n(?:<div class="mmenu" id="mmenu".*?</div>\n</div>\n)?',
               lambda m: top_chrome("index.html"), s, count=1, flags=re.S)
    s = re.sub(r'  <nav class="nav" aria-label="Main">.*?</nav>', lambda m: main_nav("index.html", dark=False), s, count=1, flags=re.S)
    s = re.sub(r'<footer>.*?</footer>', lambda m: FOOTER, s, count=1, flags=re.S)
    s = s.replace('<div id="faqList" class="rv d1">', '<div id="faqList" class="faqlist rv d1">')
    p.write_text(s, encoding="utf-8")
    print("synced index.html")


if __name__ == "__main__":
    build_about(); build_rooms(); build_facilities(); build_gallery(); build_contact(); sync_home()
