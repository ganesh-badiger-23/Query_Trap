(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const config = window.__APP__ || {};
  const init = window.PORTAL_INITIAL || {};
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── helpers ────────────────────────────────────────────────────────────────
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '$' + Number(n || 0).toFixed(2);
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  let toastTimer;
  function toast(message) {
    const el = $('portalToast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  // ── product art (inline SVG, no external images) ───────────────────────────
  const ART = {
    notebook: '<rect x="62" y="26" width="80" height="108" rx="5" fill="#1f4f3c"/><rect x="62" y="26" width="10" height="108" rx="3" fill="#10261d"/><rect x="84" y="52" width="40" height="26" rx="2" fill="#c8933b"/><rect x="88" y="58" width="32" height="3" fill="#10261d" opacity=".5"/><rect x="88" y="65" width="22" height="3" fill="#10261d" opacity=".4"/><rect x="128" y="26" width="5" height="108" fill="#c8933b" opacity=".85"/>',
    journal: '<rect x="62" y="26" width="80" height="108" rx="5" fill="#d4bf94"/><rect x="62" y="26" width="10" height="108" rx="3" fill="#a98d5e"/><rect x="84" y="56" width="40" height="3" fill="#7a5c3a" opacity=".6"/><rect x="84" y="64" width="30" height="3" fill="#7a5c3a" opacity=".5"/><rect x="128" y="26" width="5" height="108" fill="#7a5c3a"/>',
    sketch: '<rect x="56" y="40" width="62" height="86" rx="4" fill="#d4bf94" transform="rotate(-10 87 83)"/><rect x="72" y="36" width="62" height="86" rx="4" fill="#4a6b5d" transform="rotate(-2 103 79)"/><rect x="88" y="40" width="62" height="86" rx="4" fill="#1f4f3c" transform="rotate(8 119 83)"/><rect x="104" y="62" width="30" height="8" rx="2" fill="#c8933b" transform="rotate(8 119 83)"/>',
    pen: '<g transform="rotate(-38 100 80)"><rect x="40" y="72" width="104" height="16" rx="8" fill="#10261d"/><rect x="40" y="72" width="30" height="16" rx="8" fill="#c8933b"/><path d="M144 72 L172 80 L144 88Z" fill="#c8933b"/><rect x="92" y="68" width="40" height="5" rx="2.5" fill="#c8933b"/></g>',
    lamp: '<defs><radialGradient id="gl"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".9"/><stop offset="1" stop-color="#ffe9a8" stop-opacity="0"/></radialGradient></defs><circle cx="100" cy="68" r="62" fill="url(#gl)"/><ellipse cx="100" cy="138" rx="34" ry="8" fill="#2b3330"/><rect x="97" y="62" width="6" height="76" fill="#2b3330"/><path d="M66 70 L82 26 H118 L134 70 Z" fill="#c8933b"/><ellipse cx="100" cy="70" rx="34" ry="6" fill="#a97523"/>',
    lampblack: '<defs><radialGradient id="gl2"><stop offset="0" stop-color="#ffe9a8" stop-opacity=".8"/><stop offset="1" stop-color="#ffe9a8" stop-opacity="0"/></radialGradient></defs><circle cx="128" cy="88" r="56" fill="url(#gl2)"/><ellipse cx="62" cy="138" rx="30" ry="8" fill="#1c2520"/><path d="M62 134 L64 74 L112 42" stroke="#2b3330" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 36 L132 54 L120 80 L96 64 Z" fill="#2b3330"/><circle cx="64" cy="74" r="5" fill="#c8933b"/>',
    mug: '<ellipse cx="100" cy="142" rx="42" ry="7" fill="#000" opacity=".12"/><rect x="62" y="64" width="72" height="70" rx="12" fill="#efe6d6"/><path d="M134 80 q26 0 26 22 q0 22 -26 22" fill="none" stroke="#efe6d6" stroke-width="9"/><rect x="62" y="64" width="72" height="12" rx="6" fill="#d9c7a3"/><path d="M84 52 q-6-10 0-18 M104 52 q-6-10 0-18 M122 52 q-6-10 0-18" stroke="#9aa59f" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>',
    mat: '<path d="M22 114 L54 46 H178 L150 120 Z" fill="#8a5a3a"/><path d="M32 108 L60 52 H168 L143 113 Z" fill="none" stroke="#c9a07a" stroke-width="2" stroke-dasharray="5 4"/><rect x="82" y="62" width="44" height="30" rx="3" fill="#2b3330"/><rect x="86" y="66" width="36" height="22" fill="#4a6b5d"/><rect x="132" y="70" width="6" height="34" rx="3" fill="#c8933b" transform="rotate(20 135 87)"/>',
    riser: '<rect x="50" y="22" width="100" height="62" rx="4" fill="#2b3330"/><rect x="55" y="27" width="90" height="52" fill="#4a6b5d"/><rect x="92" y="84" width="16" height="12" fill="#2b3330"/><rect x="36" y="98" width="128" height="14" rx="3" fill="#6b4a32"/><rect x="48" y="112" width="12" height="24" fill="#4f3624"/><rect x="140" y="112" width="12" height="24" fill="#4f3624"/>',
    sleeve: '<rect x="40" y="50" width="120" height="82" rx="12" fill="#8f9a94"/><path d="M40 78 H160" stroke="#6f7a74" stroke-width="3"/><rect x="88" y="70" width="24" height="18" rx="3" fill="#c8933b"/><circle cx="100" cy="79" r="3" fill="#10261d"/>',
    tray: '<path d="M34 100 L50 128 H150 L166 100 Z" fill="#c79a6a"/><rect x="34" y="94" width="132" height="10" rx="4" fill="#a97d4d"/><rect x="60" y="48" width="7" height="48" rx="3" fill="#1f4f3c" transform="rotate(-8 63 72)"/><rect x="92" y="38" width="7" height="58" rx="3" fill="#c8933b"/><rect x="124" y="52" width="7" height="44" rx="3" fill="#10261d" transform="rotate(10 127 74)"/>',
    organizer: '<rect x="46" y="60" width="108" height="64" rx="14" fill="#9a8f7e"/><circle cx="76" cy="92" r="11" fill="#6f665a"/><circle cx="100" cy="92" r="11" fill="#6f665a"/><circle cx="124" cy="92" r="11" fill="#6f665a"/><path d="M154 78 q18 -6 24 -22" stroke="#2b3330" stroke-width="4" fill="none" stroke-linecap="round"/>',
    pourover: '<path d="M70 34 H130 L112 70 H88 Z" fill="#efe6d6" stroke="#d9c7a3" stroke-width="2"/><rect x="86" y="70" width="28" height="8" fill="#d9c7a3"/><path d="M76 94 H124 L130 136 H70 Z" fill="#cfe0d8" opacity=".9"/><path d="M73 116 H127 L130 136 H70Z" fill="#6b4a32" opacity=".85"/><path d="M129 102 q22 0 22 15 q0 15 -22 15" stroke="#cfe0d8" stroke-width="6" fill="none"/>',
    bookends: '<rect x="52" y="48" width="14" height="86" rx="2" fill="#c8933b"/><rect x="52" y="124" width="48" height="10" rx="2" fill="#c8933b"/><rect x="134" y="48" width="14" height="86" rx="2" fill="#c8933b"/><rect x="100" y="124" width="48" height="10" rx="2" fill="#c8933b"/><rect x="70" y="60" width="14" height="64" fill="#1f4f3c"/><rect x="85" y="68" width="12" height="56" fill="#7a5c3a"/><rect x="98" y="58" width="14" height="66" fill="#d9c7a3"/><rect x="113" y="72" width="12" height="52" fill="#4a6b5d"/>',
    vase: '<path d="M84 56 q-26 28 -16 62 q6 20 32 20 q26 0 32 -20 q10 -34 -16 -62 z" fill="#d9cbb4"/><rect x="88" y="46" width="24" height="12" rx="4" fill="#cdbd9f"/><path d="M100 46 q-4 -22 -22 -30 M100 46 q6 -24 26 -28 M100 46 q0 -20 4 -34" stroke="#4a6b5d" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="78" cy="16" r="5" fill="#c8933b"/><circle cx="126" cy="18" r="5" fill="#c8933b"/>',
    box: '<path d="M50 60 L100 38 L150 60 V112 L100 134 L50 112Z" fill="#d9c7a3"/><path d="M50 60 L100 82 L150 60" fill="none" stroke="#a97d4d" stroke-width="3"/><path d="M100 82 V134" stroke="#a97d4d" stroke-width="3"/>',
  };
  function kindOf(name) {
    const s = String(name).toLowerCase();
    if (s.includes('journal')) return 'journal';
    if (s.includes('sketch')) return 'sketch';
    if (s.includes('notebook')) return 'notebook';
    if (s.includes('tray')) return 'tray';
    if (/\bpen\b/.test(s)) return 'pen';
    if (s.includes('task lamp') || s.includes('matte black')) return 'lampblack';
    if (s.includes('lamp') || s.includes('light')) return 'lamp';
    if (s.includes('mug') || s.includes('cup')) return 'mug';
    if (s.includes('leather') || /\bmat\b/.test(s)) return 'mat';
    if (s.includes('riser')) return 'riser';
    if (s.includes('sleeve')) return 'sleeve';
    if (s.includes('cable') || s.includes('organizer')) return 'organizer';
    if (s.includes('pour-over') || s.includes('ceramic')) return 'pourover';
    if (s.includes('bookend')) return 'bookends';
    if (s.includes('vase')) return 'vase';
    return 'box';
  }
  const svg = (kind, cls = '') => `<svg class="art ${cls}" viewBox="0 0 200 160" role="img" aria-hidden="true">${ART[kind] || ART.box}</svg>`;
  $$('[data-art]').forEach(el => { el.innerHTML = svg(el.dataset.art); });

  // ── cart ───────────────────────────────────────────────────────────────────
  const FREE_SHIP = 75;
  let cart = store.get('hp_cart', []);
  let wish = store.get('hp_wish', []);
  const subtotal = () => cart.reduce((s, i) => s + i.price * i.qty, 0);
  const count = () => cart.reduce((s, i) => s + i.qty, 0);

  function saveCart() { store.set('hp_cart', cart); renderCart(); }
  function addToCart(name, price, btn) {
    const found = cart.find(i => i.item === name);
    if (found) found.qty++; else cart.push({ item: name, price: Number(price) || 0, qty: 1 });
    saveCart();
    const bagEl = $('bagBtn');
    if (bagEl) { bagEl.classList.remove('bump'); void bagEl.offsetWidth; bagEl.classList.add('bump'); }
    if (btn) {
      const original = btn.innerHTML;
      btn.innerHTML = 'Added <span>✓</span>';
      btn.classList.add('added');
      setTimeout(() => { btn.innerHTML = original; btn.classList.remove('added'); }, 1300);
    }
    toast(`Added "${name}" to your bag.`);
  }
  function renderCart() {
    const n = count(), sub = subtotal();
    $('bagCount').textContent = n;
    $('drawerCount').textContent = n ? `(${n})` : '';
    $('subtotal').textContent = money(sub);
    const remaining = Math.max(0, FREE_SHIP - sub);
    $('shipMsg').innerHTML = remaining > 0 ? `Add <b>${money(remaining)}</b> more for free shipping` : '🎉 You\'ve unlocked <b>free shipping</b>';
    $('shipFill').style.width = Math.min(100, (sub / FREE_SHIP) * 100) + '%';
    const body = $('drawerBody');
    if (!cart.length) {
      body.innerHTML = '<div class="empty-bag">' + svg('box', 'sm') + '<b>Your bag is empty</b><small>Find something your desk will love.</small></div>';
      return;
    }
    body.innerHTML = cart.map((i, idx) => `
      <div class="cart-line">
        <div class="cart-thumb">${svg(kindOf(i.item))}</div>
        <div class="cart-info"><b>${esc(i.item)}</b><small>${money(i.price)}</small>
          <div class="qty"><button data-q="-1" data-i="${idx}" aria-label="Decrease">−</button><span>${i.qty}</span><button data-q="1" data-i="${idx}" aria-label="Increase">+</button></div>
        </div>
        <div class="cart-right"><b>${money(i.price * i.qty)}</b><button class="link-btn" data-rm="${idx}">Remove</button></div>
      </div>`).join('');
  }
  $('drawerBody').addEventListener('click', e => {
    const q = e.target.closest('[data-q]'), rm = e.target.closest('[data-rm]');
    if (q) { const i = cart[+q.dataset.i]; if (i) { i.qty += +q.dataset.q; if (i.qty <= 0) cart.splice(+q.dataset.i, 1); saveCart(); } }
    if (rm) { cart.splice(+rm.dataset.rm, 1); saveCart(); }
  });

  // drawer + modals
  const scrim = $('storeScrim'), drawer = $('cartDrawer');
  function openDrawer() { drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); scrim.hidden = false; document.body.classList.add('no-scroll'); }
  function closeAll() {
    drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true');
    $$('.store-modal').forEach(m => { m.hidden = true; });
    scrim.hidden = true; document.body.classList.remove('no-scroll');
  }
  function openModal(id) { closeAll(); const m = $(id); if (!m) return; m.hidden = false; scrim.hidden = false; document.body.classList.add('no-scroll'); const f = m.querySelector('input'); if (f) setTimeout(() => f.focus(), 50); }
  $('bagBtn').addEventListener('click', openDrawer);
  scrim.addEventListener('click', closeAll);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });
  document.addEventListener('click', e => {
    const open = e.target.closest('[data-open]');
    if (open) { e.preventDefault(); openModal(open.dataset.open); return; }
    if (e.target.closest('[data-close]')) { closeAll(); return; }
    if (e.target.classList && e.target.classList.contains('store-modal')) { closeAll(); return; }
    const add = e.target.closest('.add-button');
    if (add) { e.preventDefault(); addToCart(add.dataset.item || 'Item', add.dataset.price, add); return; }
    const heart = e.target.closest('[data-wish]');
    if (heart) { toggleWish(heart.dataset.wish, heart); }
  });
  $('checkoutBtn').addEventListener('click', () => toast('Checkout is very busy right now. Your bag is saved for 24 hours.'));

  // wishlist
  function updateWishCount() { $('wishCount').textContent = wish.length; $('wishCount').classList.toggle('on', wish.length > 0); }
  function toggleWish(name, btn) {
    const i = wish.indexOf(name);
    if (i >= 0) wish.splice(i, 1); else wish.push(name);
    store.set('hp_wish', wish);
    if (btn) { btn.classList.toggle('on', i < 0); btn.textContent = i < 0 ? '♥' : '♡'; }
    updateWishCount();
    toast(i < 0 ? `Saved "${name}" to your wishlist.` : 'Removed from your wishlist.');
  }
  $('wishBtn').addEventListener('click', () => toast(wish.length ? `${wish.length} item(s) on your wishlist.` : 'Tap ♡ on any product to save it.'));

  // ── catalog rendering ──────────────────────────────────────────────────────
  let rowsNow = [], filterCat = 'All', sortKey = 'featured', queryNow = '';
  const stat = p => {
    const id = Number(p.id) || 1;
    return { rating: (4.6 + ((id * 7) % 5) / 12.5).toFixed(1), reviews: 40 + ((id * 137) % 860), sale: id % 4 === 0 };
  };
  function badgeFor(p) {
    if (Number(p.price) > 80) return 'PREMIUM CRAFT';
    if (Number(p.id) >= 12) return 'NEW ARRIVAL';
    return Number(p.price) < 25 ? 'BESTSELLER' : 'STUDIO FAVORITE';
  }
  function cardHtml(p) {
    const s = stat(p), price = Number(p.price) || 0, cat = String(p.category || 'Collection');
    const was = s.sale ? `<s>${money(price * 1.18)}</s>` : '';
    const liked = wish.includes(p.item);
    return `
      <article class="product-card" data-category="${esc(cat)}">
        <div class="card-image-wrap">
          <span class="stock-badge">${esc(badgeFor(p))}</span>
          ${s.sale ? '<span class="sale-flag">SALE</span>' : ''}
          <button class="heart ${liked ? 'on' : ''}" data-wish="${esc(p.item)}" aria-label="Save to wishlist">${liked ? '♥' : '♡'}</button>
          <div class="product-art-preview ${esc(cat.toLowerCase())}">${svg(kindOf(p.item))}</div>
          <button class="quick-add add-button" data-item="${esc(p.item)}" data-price="${price.toFixed(2)}">Quick add +</button>
        </div>
        <div class="product-info">
          <div class="product-category-row">
            <span class="product-cat">${esc(cat)}</span>
            <span class="product-rating">★ ${s.rating} <small>(${s.reviews})</small></span>
          </div>
          <h3 class="product-name">${esc(p.item)}</h3>
          <div class="product-footer">
            <span class="product-price">${money(price)} ${was}</span>
            <button class="add-button" data-item="${esc(p.item)}" data-price="${price.toFixed(2)}">Add to Bag <span>+</span></button>
          </div>
        </div>
      </article>`;
  }
  function renderFilters() {
    const wrap = $('filterChips');
    const cats = [...new Set(rowsNow.map(r => r.category).filter(Boolean))];
    if (cats.length < 2) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = ['All', ...cats].map(c => `<button class="filter-chip ${c === filterCat ? 'active' : ''}" data-cat="${esc(c)}" role="tab">${esc(c)}</button>`).join('');
  }
  function renderGrid() {
    const grid = $('productsGrid');
    let list = rowsNow.filter(r => filterCat === 'All' || r.category === filterCat);
    if (sortKey === 'price-asc') list.sort((a, b) => a.price - b.price);
    else if (sortKey === 'price-desc') list.sort((a, b) => b.price - a.price);
    else if (sortKey === 'name') list.sort((a, b) => String(a.item).localeCompare(String(b.item)));
    if (!list.length) {
      grid.innerHTML = `
        <div class="empty-results">${svg('box', 'sm')}
          <h3>No objects found${queryNow ? ` for "${esc(queryNow)}"` : ''}</h3>
          <p>Try searching for stationery, brass desk lamps, or leather organizers.</p>
          <a href="${esc(config.storefrontUrl || '/')}" class="pill-link">Browse full collection →</a>
        </div>`;
      return;
    }
    grid.innerHTML = list.map(cardHtml).join('');
  }
  function renderProductsGrid(rows, queryText) {
    rowsNow = Array.isArray(rows) ? rows.slice() : [];
    queryNow = queryText || '';
    filterCat = 'All';
    renderFilters();
    renderGrid();
  }
  $('filterChips').addEventListener('click', e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    filterCat = b.dataset.cat; renderFilters(); renderGrid();
  });
  $('sortSelect').addEventListener('change', e => { sortKey = e.target.value; renderGrid(); });

  // ── search (unchanged contract with the gateway) ──────────────────────────
  async function performSearch(query, triggerBtn) {
    if (!query) return;
    if (triggerBtn) { triggerBtn.disabled = true; triggerBtn.style.opacity = '0.7'; }
    try {
      const response = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, search_term: query, site_context: `${location.origin}/` }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Search service unavailable');
      // The server decides where a request goes; the page just follows it.
      if (data.next) { location.assign(data.next); return; }
      renderProductsGrid(data.rows, query);
      const col = $('collection');
      if (col) col.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      toast('Search could not be completed right now. Please try again.');
    } finally {
      if (triggerBtn) { triggerBtn.disabled = false; triggerBtn.style.opacity = '1'; }
    }
  }
  const heroForm = $('searchForm');
  if (heroForm) heroForm.addEventListener('submit', e => { e.preventDefault(); performSearch($('searchQuery').value.trim(), heroForm.querySelector('.search-submit-btn')); });
  const headerForm = $('headerSearchForm');
  if (headerForm) headerForm.addEventListener('submit', e => { e.preventDefault(); hideSuggest(); performSearch($('headerSearchInput').value.trim(), headerForm.querySelector('button[type=submit]')); });

  // search suggestions (client-side only; nothing is sent until you submit)
  const SUGGEST = ['Field notebook', 'Linen-bound journal', 'Brass fountain pen', 'Brass desk lamp', 'Task lamp', 'Leather desk mat', 'Walnut monitor riser', 'Felt laptop sleeve', 'Cedar pen tray', 'Ceramic pour-over set', 'Brass bookends', 'Stoneware vase', 'Travel mug', 'Sketchbook'];
  const box = $('suggestBox'), hin = $('headerSearchInput');
  function hideSuggest() { box.hidden = true; }
  function showSuggest() {
    const v = hin.value.trim().toLowerCase();
    const items = SUGGEST.filter(s => !v || s.toLowerCase().includes(v)).slice(0, 6);
    if (!items.length) { hideSuggest(); return; }
    box.innerHTML = (v ? '' : '<small>Popular right now</small>') + items.map(s => `<button type="button" data-s="${esc(s)}">⌕ ${esc(s)}</button>`).join('');
    box.hidden = false;
  }
  hin.addEventListener('focus', showSuggest);
  hin.addEventListener('input', showSuggest);
  box.addEventListener('mousedown', e => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    e.preventDefault(); hin.value = b.dataset.s; hideSuggest(); headerForm.requestSubmit();
  });
  document.addEventListener('click', e => { if (!e.target.closest('#headerSearchForm')) hideSuggest(); });

  // ── announcement rotator ───────────────────────────────────────────────────
  const MSGS = ['✦ Complimentary carbon-neutral express shipping on studio orders over $75', '★ Rated 4.9 by 2,418 verified customers', '🎁 Join the Journal and get 10% off your first order', '♻ Every order is shipped plastic-free'];
  let mi = 0; const rotor = $('announceRotor');
  if (!reduceMotion) setInterval(() => { rotor.classList.add('swap'); setTimeout(() => { mi = (mi + 1) % MSGS.length; rotor.textContent = MSGS[mi]; rotor.classList.remove('swap'); }, 350); }, 4200);

  // ── deal countdown + stock meter ───────────────────────────────────────────
  function tickDeal() {
    const now = new Date(), end = new Date(now); end.setHours(23, 59, 59, 999);
    const ms = Math.max(0, end - now), p = n => String(n).padStart(2, '0');
    $('cdH').textContent = p(Math.floor(ms / 3.6e6)); $('cdM').textContent = p(Math.floor(ms / 6e4) % 60); $('cdS').textContent = p(Math.floor(ms / 1e3) % 60);
  }
  tickDeal(); setInterval(tickDeal, 1000);
  let stock = 7;
  const paintStock = () => { $('stockFill').style.width = (stock / 20 * 100) + '%'; $('stockNote').textContent = `Only ${stock} left at this price`; };
  paintStock();
  setInterval(() => { if (stock > 3 && Math.random() < 0.6) { stock--; paintStock(); } }, 22000);

  // ── reviews carousel ───────────────────────────────────────────────────────
  const REVIEWS = [
    ['Emma R.', 'Portland, OR', 5, 'The brass lamp is gorgeous. Weighty, warm light, and it arrived in plastic-free packaging.'],
    ['Marcus T.', 'Austin, TX', 5, 'Best notebook I have owned. Lay-flat binding and the paper takes fountain pen ink beautifully.'],
    ['Aiko S.', 'Seattle, WA', 5, 'Leather desk mat transformed my setup. Gets better looking every month.'],
    ['Jonas K.', 'Copenhagen', 4, 'Lovely craftsmanship. Shipping to Europe took 5 days, well packed.'],
    ['Priya N.', 'Toronto, ON', 5, 'Gifted the pen and journal set. They loved it. Support replied within the hour.'],
    ['Daniel O.', 'Boston, MA', 5, 'Monitor riser is rock solid and the walnut is stunning in person.'],
  ];
  let rp = 0;
  const per = () => (innerWidth < 760 ? 1 : 3);
  function paintReviews() {
    const n = per(), pages = Math.ceil(REVIEWS.length / n); rp = rp % pages;
    $('reviewCarousel').innerHTML = REVIEWS.slice(rp * n, rp * n + n).map(([nm, loc, st, tx]) => `
      <figure class="review-card"><div class="stars">${'★'.repeat(st)}${'☆'.repeat(5 - st)}</div><blockquote>“${esc(tx)}”</blockquote>
      <figcaption><i>${esc(nm[0])}</i><div><b>${esc(nm)}</b><small>${esc(loc)} · Verified buyer</small></div></figcaption></figure>`).join('');
    $('reviewDots').innerHTML = Array.from({ length: pages }, (_, i) => `<button class="${i === rp ? 'on' : ''}" data-rp="${i}" aria-label="Reviews page ${i + 1}"></button>`).join('');
  }
  $('reviewDots').addEventListener('click', e => { const b = e.target.closest('[data-rp]'); if (b) { rp = +b.dataset.rp; paintReviews(); } });
  paintReviews(); addEventListener('resize', paintReviews);
  if (!reduceMotion) setInterval(() => { rp++; paintReviews(); }, 7000);

  // ── live social proof ──────────────────────────────────────────────────────
  const WHO = [['Emma R.', 'Portland, OR'], ['Liam K.', 'Chicago, IL'], ['Sofia M.', 'Denver, CO'], ['Noah P.', 'Brooklyn, NY'], ['Ava L.', 'San Diego, CA'], ['Oliver W.', 'Leeds, UK'], ['Mia H.', 'Vancouver, BC']];
  function proof() {
    const pool = (rowsNow.length ? rowsNow : (init.catalog || [])).map(r => r.item);
    const item = (pool.length ? pool : SUGGEST)[Math.floor(Math.random() * (pool.length || SUGGEST.length))];
    const [nm, loc] = WHO[Math.floor(Math.random() * WHO.length)], mins = 1 + Math.floor(Math.random() * 14);
    const el = $('proofToast');
    el.innerHTML = `<div class="proof-art">${svg(kindOf(item))}</div><div><b>${esc(nm)}</b> from ${esc(loc)}<br>bought <b>${esc(item)}</b><small>${mins} min ago · Verified purchase</small></div>`;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 5200);
  }
  setTimeout(() => { proof(); setInterval(proof, 17000); }, 6500);

  // ── forms (client-side only: nothing is transmitted or stored) ─────────────
  $('accountForm').addEventListener('submit', e => {
    e.preventDefault();
    const msg = $('accountMsg'), f = e.target;
    msg.className = 'form-msg';
    if (!f.email.value.trim() || !f.password.value) { msg.textContent = 'Enter your email and password.'; msg.classList.add('err'); return; }
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Signing in…';
    setTimeout(() => { btn.disabled = false; btn.textContent = 'Sign in'; msg.textContent = 'We couldn\'t sign you in. Check your email and password and try again.'; msg.classList.add('err'); f.password.value = ''; }, 1100);
  });
  $('trackForm').addEventListener('submit', e => {
    e.preventDefault();
    const msg = $('trackMsg'), f = e.target; msg.className = 'form-msg';
    if (!f.order.value.trim() || !f.email.value.trim()) { msg.textContent = 'Enter your order number and email.'; msg.classList.add('err'); return; }
    msg.textContent = 'Looking up your order…'; msg.classList.add('info');
    setTimeout(() => { msg.className = 'form-msg err'; msg.textContent = 'We couldn\'t find an order matching those details. Check your confirmation email and try again.'; }, 1100);
  });
  $('forgotLink').addEventListener('click', e => { e.preventDefault(); toast('If that email is registered, a reset link is on its way.'); });
  $('createLink').addEventListener('click', e => { e.preventDefault(); toast('Account creation opens soon. Join the Journal for 10% off meanwhile.'); closeAll(); location.hash = '#journal'; });
  $('journalForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('journalEmail').value.trim(), msg = $('journalMsg');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { msg.textContent = 'Please enter a valid email address.'; msg.className = 'err'; return; }
    msg.textContent = 'Thanks! Check your inbox for your 10% code.'; msg.className = 'ok'; $('journalEmail').value = '';
  });

  // ── page chrome ────────────────────────────────────────────────────────────
  const nav = $('shopNav'), top = $('toTop');
  addEventListener('scroll', () => { nav.classList.toggle('scrolled', scrollY > 8); top.hidden = scrollY < 700; }, { passive: true });
  top.addEventListener('click', () => scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(en => {
      if (!en.isIntersecting) return;
      const el = en.target; io.unobserve(el);
      const to = +el.dataset.count, t0 = performance.now();
      const step = t => { const k = Math.min(1, (t - t0) / 1400); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString(); if (k < 1) requestAnimationFrame(step); };
      reduceMotion ? (el.textContent = to.toLocaleString()) : requestAnimationFrame(step);
    }), { threshold: .4 });
    $$('[data-count]').forEach(el => io.observe(el));
  }

  // ── initial render (home catalog or address-bar search results) ───────────
  if (init.searched) renderProductsGrid(init.rows || init.catalog || [], init.query || '');
  else renderProductsGrid(init.catalog || [], '');
  renderCart(); updateWishCount();
})();
