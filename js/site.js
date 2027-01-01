/* Shared UI behaviors for all pages (extracted from the per-page inline
   scripts). Every block guards on its own elements, so one file serves
   home, /solutions/ and /apply/. */
(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const page = document.body.dataset.page || '';

  // Tells analytics.js that a form succeeded. Passes the form's id only, never
  // its values.
  const announceSubmitted = (formId) => {
    window.dispatchEvent(new CustomEvent('credify:submitted', { detail: { form: formId } }));
  };

  // ---------- Services dropdown (click toggle, hover-to-open, outside-click + Esc) ----------
  document.querySelectorAll('[data-nav-dropdown]').forEach(dd => {
    const trigger = dd.querySelector('.nav-link--trigger');
    const menu = dd.querySelector('.nav-menu');
    if (!trigger || !menu) return;

    let hoverTimer = null;
    const open = () => {
      dd.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
    };
    const close = () => {
      dd.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
    };
    const toggle = () => {
      if (dd.classList.contains('is-open')) close(); else open();
    };

    trigger.addEventListener('click', (e) => { e.preventDefault(); toggle(); });
    dd.addEventListener('mouseenter', () => {
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(open, 90);
    });
    dd.addEventListener('mouseleave', () => {
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(close, 180);
    });
    document.addEventListener('click', (e) => {
      if (!dd.contains(e.target)) close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dd.classList.contains('is-open')) {
        close();
        trigger.focus();
      }
    });
    menu.querySelectorAll('a').forEach(a => a.addEventListener('click', close));
  });

  // ---------- Mobile menu (toggle, outside tap, Esc, focus leaving, resize to desktop) ----------
  const menuToggle = document.querySelector('.nav-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  if (menuToggle && mobileMenu) {
    const header = menuToggle.closest('.nav');
    const isOpen = () => header.classList.contains('is-menu-open');
    const setOpen = (open) => {
      header.classList.toggle('is-menu-open', open);
      menuToggle.setAttribute('aria-expanded', String(open));
    };
    const isOutside = (el) => !mobileMenu.contains(el) && !menuToggle.contains(el);

    menuToggle.addEventListener('click', () => setOpen(!isOpen()));
    mobileMenu.addEventListener('click', (e) => {
      if (e.target.closest('a')) setOpen(false);
    });
    // pointerdown, because iOS doesn't send clicks on plain page areas to document
    document.addEventListener('pointerdown', (e) => {
      if (isOpen() && isOutside(e.target)) setOpen(false);
    });
    header.addEventListener('focusout', (e) => {
      if (isOpen() && e.relatedTarget && isOutside(e.relatedTarget)) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        setOpen(false);
        menuToggle.focus();
      }
    });
    window.matchMedia('(min-width: 861px)').addEventListener('change', (e) => {
      if (e.matches) setOpen(false);
    });
  }

  // ---------- IntersectionObserver reveal with sibling stagger ----------
  const reveals = document.querySelectorAll('.reveal');
  if (reduce || !('IntersectionObserver' in window)) {
    reveals.forEach(el => el.classList.add('is-in'));
  } else {
    const io = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const parent = entry.target.parentElement;
          const siblings = parent ? Array.from(parent.querySelectorAll(':scope > .reveal')) : [];
          const idx = siblings.indexOf(entry.target);
          const delay = Math.max(0, idx) * 80;
          setTimeout(() => entry.target.classList.add('is-in'), delay);
          obs.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.08 });
    reveals.forEach(el => io.observe(el));
  }

  // ---------- Capital-range bucket (calculator CTA + capture form funnel) ----------
  // Values must match the /apply/ capital-range option text exactly (en dashes).
  // Below the $100K minimum request there is no honest bucket, so none is prefilled.
  const MIN_REQUEST = 100000;
  const bucketAmount = (total) => {
    if (total < MIN_REQUEST) return '';
    if (total < 250000) return '$100K – $250K';
    if (total < 500000) return '$250K – $500K';
    if (total < 1000000) return '$500K – $1M';
    if (total < 2500000) return '$1M – $2.5M';
    if (total < 5000000) return '$2.5M – $5M';
    return '$5M+';
  };

  // ---------- Calculator (eligibility tool) ----------
  (function initCalculator() {
    const calc = document.getElementById('calculator');
    if (!calc) return;

    const state = {
      revenue: 30000,
      creditScore: 680,
      industry: 'Construction',
      timeInBusiness: '1-3 yr',
      bizType: 'LLC',
    };
    const TIME_FACTOR = { '< 6 mo': 0.3, '6-12 mo': 0.6, '1-3 yr': 0.9, '3+ yr': 1.0 };
    const TYPE_FACTOR = { 'LLC': 1.0, 'S-Corp': 1.05, 'C-Corp': 1.1, 'Sole Prop': 0.85 };
    const PRODUCT_LABELS = {
      revBased: 'Revenue-Based Financing',
      loc: 'Business Line of Credit',
      term: 'Term Loan',
      sba: 'SBA 7(a) Loan',
      asset: 'Asset-Based Loan',
    };
    // Theoretical maximum total (all inputs maxed) - normalizes the intensity
    // signal sent to the WebGL scene.
    const MAX_TOTAL = 1300000;

    const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');

    function compute() {
      const revFactor = state.revenue / 30000;
      const creditFactor = Math.max(0, (state.creditScore - 500) / 300);
      const tf = TIME_FACTOR[state.timeInBusiness] || 0.9;
      const xf = TYPE_FACTOR[state.bizType] || 1.0;
      const base = 118500 * revFactor * (0.5 + 0.5 * creditFactor) * tf * xf;
      const revBased = Math.round(base * 0.165 / 500) * 500;
      const loc      = Math.round(base * 0.253 / 500) * 500;
      const term     = Math.round(base * 0.38  / 500) * 500;
      const sba      = (state.creditScore >= 650 && tf >= 0.9) ? Math.round(base * 0.5 / 1000) * 1000 : 0;
      const asset    = Math.round(base * 0.2  / 500) * 500;
      return { revBased, loc, term, sba, asset, total: revBased + loc + term + sba + asset };
    }

    function paintSlider(input) {
      const min = +input.min, max = +input.max, val = +input.value;
      const pct = ((val - min) / (max - min)) * 100;
      input.style.background =
        'linear-gradient(to right, var(--blue) ' + pct + '%, var(--track) ' + pct + '%)';
    }

    const calcCta = calc.querySelector('.calc-cta');
    const calcMinNote = calc.querySelector('.calc-min-note');

    function update() {
      const r = compute();
      calc.querySelector('[data-out="total"]').textContent = fmt(r.total);
      Object.keys(PRODUCT_LABELS).forEach((k) => {
        const row = calc.querySelector('[data-row="' + k + '"]');
        if (!row) return;
        const amt = row.querySelector('[data-out]');
        const v = r[k];
        if (v > 0) {
          row.classList.remove('is-off');
          amt.textContent = fmt(v);
        } else {
          row.classList.add('is-off');
          amt.textContent = 'Not shown';
        }
      });
      if (calcCta) {
        const bucket = bucketAmount(r.total);
        calcCta.href = bucket ? '/apply/?amount=' + encodeURIComponent(bucket) : '/apply/';
      }
      if (calcMinNote) calcMinNote.hidden = r.total >= MIN_REQUEST;
      // Feed the WebGL layer: sliders energize the stream and the live
      // total renders onto the 3D card's face.
      window.dispatchEvent(new CustomEvent('credify:calc', {
        detail: { ratio: Math.min(1, r.total / MAX_TOTAL), totalLabel: fmt(r.total) }
      }));
    }

    const revSlider = calc.querySelector('#calc-revenue');
    const credSlider = calc.querySelector('#calc-credit');
    const indSelect = calc.querySelector('#calc-industry');

    revSlider.addEventListener('input', () => {
      state.revenue = +revSlider.value;
      calc.querySelector('[data-target="revenue"]').textContent = fmt(state.revenue);
      paintSlider(revSlider);
      update();
    });
    credSlider.addEventListener('input', () => {
      state.creditScore = +credSlider.value;
      calc.querySelector('[data-target="credit"]').textContent = state.creditScore;
      paintSlider(credSlider);
      update();
    });
    indSelect.addEventListener('change', (e) => { state.industry = e.target.value; update(); });

    calc.querySelectorAll('.calc-pills').forEach((group) => {
      const target = group.dataset.target;
      group.addEventListener('click', (e) => {
        const btn = e.target.closest('.calc-pill');
        if (!btn) return;
        group.querySelectorAll('.calc-pill').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        const value = btn.dataset.value;
        if (target === 'time') state.timeInBusiness = value;
        else if (target === 'type') state.bizType = value;
        update();
      });
    });

    paintSlider(revSlider);
    paintSlider(credSlider);
    update();
  })();

  // ---------- Stats: count up on view ----------
  const statFigs = document.querySelectorAll('.stat-fig');
  if (statFigs.length && !reduce && 'IntersectionObserver' in window) {
    const parseStat = (text) => {
      const m = text.match(/^(\$?)(\d+(?:\.\d+)?)([KMB]?\+?)$/);
      if (!m) return null;
      return { prefix: m[1], num: parseFloat(m[2]), suffix: m[3], original: text };
    };
    const formatStat = (parsed, value) => {
      const rounded = Number.isInteger(parsed.num) ? Math.round(value) : Math.round(value * 10) / 10;
      return parsed.prefix + rounded + parsed.suffix;
    };
    const animate = (el, parsed) => {
      const dur = 1400;
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = formatStat(parsed, parsed.num * eased);
        if (t < 1) requestAnimationFrame(tick);
        else el.textContent = parsed.original;
      };
      requestAnimationFrame(tick);
    };
    const sio = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        const parsed = parseStat(el.textContent.trim());
        if (parsed) animate(el, parsed);
        obs.unobserve(el);
      });
    }, { threshold: 0.4 });
    statFigs.forEach((el) => sio.observe(el));
  }

  // ---------- Process timeline: animate connector when in view ----------
  const pathEl = document.querySelector('.path');
  if (pathEl) {
    if (reduce || !('IntersectionObserver' in window)) {
      pathEl.classList.add('is-drawn');
    } else {
      const pio = new IntersectionObserver((entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            pathEl.classList.add('is-drawn');
            obs.unobserve(entry.target);
          }
        });
      }, { threshold: 0.3 });
      pio.observe(pathEl);
    }
  }

  // ---------- Form UX: phone auto-format + live validation ----------
  document.querySelectorAll('input[type="tel"]').forEach((el) => {
    el.addEventListener('input', () => {
      const d = el.value.replace(/\D/g, '').slice(0, 10);
      let v = d;
      if (d.length > 6) v = '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
      else if (d.length > 3) v = '(' + d.slice(0, 3) + ') ' + d.slice(3);
      else if (d.length > 0) v = '(' + d;
      el.value = v;
    });
  });

  document.querySelectorAll('.field-input, .field-select').forEach((el) => {
    const update = () => {
      if (el.value && el.checkValidity()) {
        el.classList.add('is-valid');
        el.classList.remove('is-invalid');
      } else if (!el.value) {
        el.classList.remove('is-valid', 'is-invalid');
      } else {
        el.classList.remove('is-valid');
      }
    };
    el.addEventListener('input', update);
    el.addEventListener('change', update);
    el.addEventListener('blur', () => {
      update();
      if (el.required && (!el.value || !el.checkValidity())) el.classList.add('is-invalid');
    });
  });

  // ---------- Inline capture form (home): funnel into /apply/ prefilled ----------
  const capture = document.getElementById('capture-form');
  if (capture) {
    // quick-pick amount chips -> hidden input
    const amountInput = document.getElementById('c-amount');
    capture.querySelectorAll('.amount-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const active = chip.classList.contains('is-active');
        capture.querySelectorAll('.amount-chip').forEach((c) => c.classList.remove('is-active'));
        if (!active) {
          chip.classList.add('is-active');
          amountInput.value = chip.dataset.value;
        } else {
          amountInput.value = '';
        }
      });
    });
    capture.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!capture.checkValidity()) {
        capture.reportValidity();
        return;
      }
      // Contact details travel in sessionStorage, not the URL, so they stay out
      // of browser history and server logs.
      const contact = { amount: amountInput.value, expires: Date.now() + 60_000 };
      ['name', 'email', 'phone'].forEach((key) => {
        contact[key] = document.getElementById('c-' + key).value.trim();
      });
      announceSubmitted('capture-form');
      try { sessionStorage.setItem('credify:contact', JSON.stringify(contact)); } catch (err) { /* storage blocked: /apply/ just starts blank */ }
      window.location.href = '/apply/';
    });
    capture.querySelector('button[type="submit"]').disabled = false;
  }

  // ---------- Sticky mobile CTA (appears once the hero scrolls out) ----------
  const stickyCta = document.getElementById('sticky-cta');
  if (stickyCta) {
    let sticking = false;
    const closing = document.querySelector('.closing');   // has its own button, so the bar steps aside
    const updateSticky = () => {
      const show = window.scrollY > window.innerHeight * 0.7 &&
        !(closing && closing.getBoundingClientRect().top < window.innerHeight * 0.5);
      stickyCta.classList.toggle('is-visible', show);
      sticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!sticking) { requestAnimationFrame(updateSticky); sticking = true; }
    }, { passive: true });
    updateSticky();
  }

  // ---------- Industry rail (solutions): highlight active section ----------
  const railLinks = Array.from(document.querySelectorAll('.ind-rail-link'));
  if (railLinks.length && 'IntersectionObserver' in window) {
    const cards = railLinks.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
    if (cards.length) {
      const setActive = (id) => {
        railLinks.forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + id));
      };
      const railIO = new IntersectionObserver((entries) => {
        const visible = entries.filter(e => e.isIntersecting);
        if (!visible.length) return;
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        setActive(visible[0].target.id);
      }, { threshold: 0, rootMargin: '-180px 0px -60% 0px' });
      cards.forEach(c => railIO.observe(c));
    }
  }

  // ---------- Apply page: day/time-slot picker + prefill + submit ----------
  const form = document.getElementById('apply-form');
  if (form) {
    const dayTrack  = document.querySelector('.day-track');
    const slotGrid  = document.querySelector('.slot-grid');
    const slotInput = document.getElementById('f-slot');
    const slotHint  = document.getElementById('slot-hint');
    const slotHintText = document.getElementById('slot-hint-text');

    const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MO  = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const SLOTS = [
      '9:00 AM', '9:30 AM', '10:00 AM', '10:30 AM',
      '11:00 AM', '11:30 AM', '12:00 PM', '12:30 PM',
      '1:00 PM', '1:30 PM', '2:00 PM', '2:30 PM',
      '3:00 PM', '3:30 PM', '4:00 PM', '4:30 PM'
    ];
    const days = [];
    // Pick by the desk's civil date, including around DST and New Year.
    const easternToday = () => {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric'
      }).formatToParts(new Date());
      const part = type => Number(parts.find(p => p.type === type).value);
      return Date.UTC(part('year'), part('month') - 1, part('day'));
    };
    const today = easternToday();
    for (let i = 1; i <= 14; i++) {
      const d = new Date(today + i * 86_400_000);
      const dow = d.getUTCDay();
      days.push({
        date: d, dateStr: d.toISOString().slice(0, 10),
        dow: DOW[dow], day: d.getUTCDate(), mo: MO[d.getUTCMonth()],
        isWeekend: dow === 0 || dow === 6
      });
    }

    const visibleDays = window.matchMedia('(max-width: 720px)').matches ? days : days.slice(0, 7);

    visibleDays.forEach(d => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'day-tile' + (d.isWeekend ? ' is-disabled' : '');
      tile.setAttribute('role', 'radio');
      tile.setAttribute('aria-checked', 'false');
      tile.setAttribute('aria-label', `${d.dow} ${d.mo} ${d.day}${d.isWeekend ? ' (closed)' : ''}`);
      if (d.isWeekend) tile.disabled = true;
      tile.dataset.dateStr = d.dateStr;
      tile.innerHTML = `
        <span class="day-tile-dow">${d.dow}</span>
        <span class="day-tile-day">${d.day}</span>
        <span class="day-tile-mo">${d.mo}</span>
      `;
      tile.addEventListener('click', () => {
        if (d.isWeekend) return;
        selectDay(d);
      });
      dayTrack.appendChild(tile);
    });

    function renderSlots(d) {
      slotGrid.innerHTML = '';
      SLOTS.forEach((label) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'slot-btn';
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', 'false');
        btn.setAttribute('aria-label', `${label} on ${d.dow} ${d.mo} ${d.day}`);
        btn.textContent = label;
        btn.addEventListener('click', () => selectSlot(d, label, btn));
        slotGrid.appendChild(btn);
      });
    }

    function selectDay(d) {
      slotInput.value = '';
      [...dayTrack.children].forEach(t => {
        const isMe = t.dataset.dateStr === d.dateStr;
        t.classList.toggle('is-active', isMe);
        t.setAttribute('aria-checked', isMe ? 'true' : 'false');
      });
      renderSlots(d);
      slotHint.classList.remove('is-confirmed', 'is-error');
      slotHintText.textContent = `Choose a time for ${d.dow}, ${d.mo} ${d.day}`;
    }

    function selectSlot(d, label, btn) {
      [...slotGrid.children].forEach(b => {
        b.classList.remove('is-active');
        b.setAttribute('aria-checked', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-checked', 'true');
      const value = `${d.dow}, ${d.mo} ${d.day} · ${label} ET`;
      slotInput.value = value;
      slotHint.classList.remove('is-error');
      slotHint.classList.add('is-confirmed');
      slotHintText.textContent = `Requested: ${value}`;
    }

    // Auto-select the first open day so times show immediately - one less
    // decision before the user sees available slots.
    const firstOpen = visibleDays.find(d => !d.isWeekend);
    if (firstOpen) selectDay(firstOpen);
    if (slotGrid && !slotGrid.children.length) {
      const empty = document.createElement('div');
      empty.className = 'slot-grid-empty';
      empty.textContent = 'Pick a day above to see times.';
      slotGrid.appendChild(empty);
    }

    // Pre-fill from URL params (home capture form, calculator CTA, or solutions
    // deep links) and from the contact details the home form handed over.
    const params = new URLSearchParams(window.location.search);
    const setIfParam = (paramKey, fieldId) => {
      const v = params.get(paramKey);
      if (!v) return;
      const el = document.getElementById(fieldId);
      if (!el) return;
      if (el.tagName === 'SELECT') {
        const found = [...el.options].find(o => o.value === v || o.textContent.trim() === v);
        if (found) el.value = found.value || found.textContent;
      } else {
        el.value = v;
      }
    };
    setIfParam('industry', 'f-industry');
    setIfParam('amount', 'f-amount');
    try {
      const raw = sessionStorage.getItem('credify:contact');
      sessionStorage.removeItem('credify:contact');
      const contact = JSON.parse(raw);
      if (contact && contact.expires > Date.now()) {
        document.getElementById('f-fname').value = contact.name || '';
        document.getElementById('f-email').value = contact.email || '';
        document.getElementById('f-phone').value = contact.phone || '';
        if (contact.amount) document.getElementById('f-amount').value = contact.amount;
      }
    } catch (err) { /* storage blocked or unreadable: leave the fields blank */ }

    const submitBtn = form.querySelector('.btn-book');
    const submitLabel = document.getElementById('submit-label');
    const submitError = document.getElementById('submit-error');
    const idleLabel = submitLabel.textContent;
    const SEND_TIMEOUT_MS = 30000;
    let sending = false;

    // Label -> value for every answered field, in form order.
    const readLead = () => {
      const lead = {};
      form.querySelectorAll('[data-lead]').forEach((el) => {
        const v = el.value.trim();
        if (v) lead[el.dataset.lead] = v;
      });
      return lead;
    };

    // Keep the client and downstream booking rules aligned. The receiver
    // validates independently after opening the envelope.
    const limits = {
      Name: 120, Business: 180, Role: 100, Industry: 100, Email: 254, Phone: 45,
      'Requested time': 60, 'Capital range': 80, 'Annual revenue': 80,
      'Time in business': 80, Situation: 3000
    };
    const validLead = lead => {
      if (form.querySelector('[data-lead="website"]').value) return false;
      if (!lead.Name || !lead.Business || !lead.Email) return false;
      if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(lead.Email)) return false;
      const local = lead.Email.split('@')[0];
      if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
      return Object.entries(lead).every(([k, v]) =>
        Object.hasOwn(limits, k) && v.length <= limits[k] &&
        !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(v) &&
        (k === 'Situation' || !/[\r\n]/.test(v)));
    };

    // Encrypt before leaving the browser. The TLS relay can carry only the sealed envelope.
    const receiver = 'https://crm.getcredify.io/direct/intake/v1';
    const recipientKey = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA6KZ0lLhhM5I5osVPTqMQ3qKVsVBZ99GmnlaGcb9HXb8woQFmRRAYkyJ4JbvaAjtEkMDqrhc6uzIScucTu/AxFGJjmlOAUl1gOOHdO+4dszkENCUoxWlES9xWEF9yqNlqsJqHGTgZjr+mU9bBp5knkkLIStOPg6FayMqcVzpDsO7vMaOOphET5saoU8FLQ+qK1PBvRFAg5+Ei2viSSglzrLe9VuG+IlO9ISNmhond5oEHWVzC5qYbz1EbXXLAEVvesE7Bt8O2thvekEVHfE0CeohaHR0LLSX6h1WiUy/gphzenuCqe7bRMYrmawgwcFEXNYUN1YCH3vxQ0F436irli8A+mmVUgpQxAWC8vrmm1KYpmXEw/4mqgHnkVPqrNptg1ljd2BgldsHl1IayJMb6FNVRLQ7t7qny1LMyemnApGwmvb75HQgUHfQehZCoGqsFZmPRpnajATb1p6n68M8ir7J5twZPUbouSwMbQRG6p8RuHhbARHh9LyMzbFLvaMfFAgMBAAE=';
    const encode = value => new TextEncoder().encode(value);
    const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
    const seal = async payload => {
      const id = crypto.randomUUID();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const publicKey = await crypto.subtle.importKey('spki',
        Uint8Array.from(atob(recipientKey), c => c.charCodeAt(0)),
        { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['wrapKey']);
      const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
      const key = await crypto.subtle.wrapKey('raw', aes, publicKey, 'RSA-OAEP');
      const data = await crypto.subtle.encrypt({
        name: 'AES-GCM', iv, additionalData: encode(id), tagLength: 128
      }, aes, payload);
      return { id, key: base64(key), iv: base64(iv), data: base64(data) };
    };

    // A lost response must retry the identical bytes and ID. Keep encrypted
    // requests briefly in the tab, with a memory fallback for blocked storage.
    const cacheKey = 'credify:sealed:v1';
    const ttl = 30 * 60_000;
    let recent = [];
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey));
      if (Array.isArray(cached)) recent = cached.slice(0, 3);
    } catch { /* storage unavailable */ }
    const remember = entries => {
      recent = entries;
      try {
        if (entries.length) sessionStorage.setItem(cacheKey, JSON.stringify(entries));
        else sessionStorage.removeItem(cacheKey);
      } catch { /* memory still covers retries on this page */ }
    };
    const fingerprint = async (payload, body) =>
      base64(await crypto.subtle.digest('SHA-256', encode(JSON.stringify([payload, body]))));
    const prepare = async lead => {
      const payload = JSON.stringify(lead);
      const now = Date.now();
      recent = recent.filter(item => item && item.until > now && item.until <= now + ttl);
      for (const item of recent) {
        if (typeof item.body === 'string' && item.signature === await fingerprint(payload, item.body)) {
          return item.body;
        }
      }
      const body = JSON.stringify(await seal(encode(payload)));
      const signature = await fingerprint(payload, body);
      remember([{ body, signature, until: now + ttl }, ...recent].slice(0, 3));
      return body;
    };

    const sendLead = async (lead) => {
      if (form.dataset.endpoint !== receiver) throw new Error('delivery');
      const body = await prepare(lead);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
      try {
        const res = await fetch(receiver, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          cache: 'no-store', signal: ctrl.signal
        });
        if (res.status === 429) throw new Error('rate-limit');
        if (res.status !== 200 && res.status !== 201) throw new Error('delivery');
        const ack = await res.json();
        if (ack?.success !== true || ack.receipt !== JSON.parse(body).id ||
            Object.keys(ack).length !== 2) throw new Error('delivery');
        remember([]);
      } finally {
        clearTimeout(timer);
      }
    };

    let locked = [];
    const setSending = (on) => {
      sending = on;
      if (on) locked = [...form.elements].filter(el => !el.disabled);
      locked.forEach(el => { el.disabled = on; });
      if (!on) locked = [];
      submitLabel.textContent = on ? 'Sending…' : idleLabel;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (sending || form.classList.contains('is-submitted')) return;
      submitError.hidden = true;
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      // Browsers skip hidden inputs during validation, so check the time here.
      const selectedDay = dayTrack.querySelector('.is-active');
      if (slotInput.value && (!selectedDay || Date.parse(selectedDay.dataset.dateStr) <= easternToday())) {
        slotInput.value = '';
        slotHint.classList.add('is-error');
        slotHintText.textContent = 'Please choose another day and time.';
        dayTrack.scrollIntoView({ block: 'center' });
        return;
      }
      const selectedTime = slotGrid.querySelector('.is-active');
      if (!selectedTime || !selectedDay || slotInput.value !==
          selectedDay.getAttribute('aria-label').replace(' ', ', ') + ' · ' + selectedTime.textContent + ' ET') {
        slotHint.classList.add('is-error');
        slotHintText.textContent = 'Please choose a time to continue.';
        slotGrid.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
        const firstSlot = slotGrid.querySelector('.slot-btn');
        if (firstSlot) firstSlot.focus({ preventScroll: true });
        return;
      }
      const lead = readLead();
      if (!validLead(lead)) {
        submitError.textContent = 'Please check your name, business, email and the other details you entered.';
        submitError.hidden = false;
        return;
      }
      setSending(true);
      try {
        await sendLead(lead);
      } catch (err) {
        submitError.textContent = err.message === 'rate-limit'
          ? 'Please wait a minute before trying again. Your answers are still here.'
          : 'We couldn’t confirm delivery. Your answers are still here. Please try again.';
        submitError.hidden = false;
        return;
      } finally {
        setSending(false);
      }
      document.getElementById('success-when').textContent = lead['Requested time'];
      try { sessionStorage.removeItem('credify:contact'); } catch (err) { /* storage blocked */ }
      form.classList.add('is-submitted');
      form.querySelector('.apply-success').focus({ preventScroll: true });
      announceSubmitted('apply-form');
      window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 120, behavior: 'smooth' });
    });
    submitBtn.disabled = false;
  }
})();
