// Twiggy Genie web app: browse + order like a delivery app, or ask Genie. Vanilla JS, no build step.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- constants ----------
const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const STEP_LABELS = { PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Cooking', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Delivered' };
const STEP_ICON = { PLACED: '🧾', ACCEPTED: '👨‍🍳', PREPARING: '🔥', OUT_FOR_DELIVERY: '🛵', DELIVERED: '🏠' };
const STATUS_ICON = { ...STEP_ICON, DELIVERED: '✅', CANCELLED: '✖️' };
const STATUS_LINE = {
  PLACED: 'Order placed, waiting for the restaurant',
  ACCEPTED: 'The restaurant accepted your order',
  PREPARING: 'Your food is being cooked',
  OUT_FOR_DELIVERY: 'Your order is on the way',
  DELIVERED: 'Delivered. Enjoy your meal!',
  CANCELLED: 'This order was cancelled',
};
const CUISINES = {
  Biryani: { em: '🍛', bg: '#ffe8c2' },
  'North Indian': { em: '🍲', bg: '#ffe2cc' },
  'South Indian': { em: '🥞', bg: '#fff0bd' },
  Chinese: { em: '🥡', bg: '#ffdcd6' },
  'Street Food': { em: '🌮', bg: '#ffe4c4' },
  Healthy: { em: '🥗', bg: '#dcf3df' },
  Seafood: { em: '🦐', bg: '#d8ecff' },
  Desserts: { em: '🍨', bg: '#fbdfef' },
};
const DISH_EMOJI = [
  [/biryani|pulao/, '🍛'], [/dosa|uttapam|appam/, '🥞'], [/vada(?! pav)|medu/, '🥯'], [/idli/, '🍚'], [/upma|pongal|poha|khichdi/, '🥣'],
  [/paratha|naan|roti|kulcha|thali|chole bhature|bhature/, '🫓'], [/noodle|chow|hakka|ramen|thukpa/, '🍜'], [/fried rice|rice/, '🍚'],
  [/momo|dumpling|dim sum|samosa/, '🥟'], [/manchurian|chilli|schezwan|szechuan/, '🥘'], [/roll|wrap|frankie|kathi/, '🌯'],
  [/burger|vada pav|pav bhaji|dabeli|pav/, '🍔'], [/sandwich/, '🥪'], [/pani puri|golgappa|chaat|bhel|sev puri|dahi puri/, '🧆'],
  [/pizza/, '🍕'], [/cake|brownie|pastry|muffin/, '🍰'], [/ice cream|kulfi|sundae|falooda/, '🍨'],
  [/gulab|jamun|rasgulla|rasmalai|halwa|kheer|ladoo|jalebi|custard|payasam|mysore pak|barfi/, '🍮'],
  [/salad|bowl|quinoa|sprout/, '🥗'], [/smoothie|juice|lassi|shake/, '🥤'], [/soup|rasam|sambar/, '🍲'],
  [/prawn|shrimp/, '🦐'], [/fish|pomfret|surmai|bangda/, '🐟'], [/crab|lobster/, '🦀'], [/chicken/, '🍗'],
  [/mutton|lamb|keema|goat/, '🍖'], [/egg|omelette|anda/, '🍳'], [/tea|chai|coffee/, '☕'], [/tikka|kebab|seekh|tandoor/, '🍢'],
  [/paneer|dal|curry|masala|korma|makhani|kadai|butter/, '🍲'],
];
const FILTERS = [
  { id: 'fast', label: '⚡ Fast delivery', params: { max_eta: 30 } },
  { id: 'rating', label: 'Rating 4.0+', params: { min_rating: 4 } },
  { id: 'veg', label: 'Pure veg', params: { veg_only: 1 }, hideFor: ['veg', 'jain'] },
  { id: 'budget', label: 'Under ₹300', params: { max_price: 300 } },
  { id: 'mild', label: 'Not too spicy', params: { max_spice: 2 }, excludes: 'spicy' },
  { id: 'spicy', label: '🌶️ Spicy', params: { min_spice: 3 }, excludes: 'mild' },
];
const SORTS = { relevance: 'Relevance', rating: 'Rating', eta: 'Delivery time', price: 'Cost: low to high' };
const HERO_PROMPTS = ['Spicy paneer under ₹300', 'Biryani for two', 'Something light for lunch', 'A dessert under ₹150'];
const STARTERS = [
  { em: '🌶️', title: 'Something spicy', sub: 'under ₹300, in 30 minutes', text: 'Something spicy under ₹300 that arrives in 30 minutes' },
  { em: '🍛', title: 'Biryani for two', sub: 'a filling dinner to share', text: 'Biryani for two' },
  { em: '🥗', title: 'A light lunch', sub: 'nothing too spicy', text: 'A light lunch, nothing too spicy' },
  { em: '🍨', title: 'Something sweet', sub: 'a dessert under ₹150', text: 'A dessert under ₹150' },
];
const CHIPS = ['Make it two', 'Something less spicy', 'Show my cart', 'Where is my order?', 'Get me my usual'];
const PROVIDER_LABEL = { gemini: 'Gemini', groq: 'Groq', grok: 'Grok' };
const DIET_LABEL = { veg: 'Vegetarian', jain: 'Jain', eggetarian: 'Eggetarian', nonveg: 'Non-veg' };
const ICON = {
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  chev: '<svg viewBox="0 0 24 24" class="chev"><path d="m9 6 6 6-6 6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  ban: '<svg viewBox="0 0 24 24" style="width:15px;height:15px"><circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/></svg>',
};

const state = {
  token: localStorage.getItem('twiggy_token'),
  conversationId: localStorage.getItem('twiggy_convo'),
  user: null,
  usuals: null,
  meta: null,
  busy: false,
  orders: new Map(),
  orderStream: null,
  cart: { items: [], restaurant: null, total: 0 },
  filters: { cuisine: null, on: new Set(), sort: 'relevance', q: '' },
  menu: null,
  menuOpts: { q: '', safeOnly: false, vegOnly: false },
  view: 'explore',
  primary: null,
  primaryModel: null,
};

// ---------- helpers ----------
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token) logout();
  if (!res.ok) {
    const err = new Error(json.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = json.error;
    err.details = json.details;
    throw err;
  }
  return json;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupee = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const prettyStatus = (s) => (s === 'OUT_FOR_DELIVERY' ? 'On the way' : s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const cuisine = (c) => CUISINES[c] || { em: '🍽️', bg: '#f1ece6' };
const vegClass = (v) => (v === 'veg' ? '' : v === 'egg' ? 'egg' : 'nonveg');
const ratingClass = (r) => (r >= 4 ? '' : r >= 3.5 ? 'mid' : 'low');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : /(s|sh|ch|x)$/.test(w) ? 'es' : 's'}`;
function dishEmoji(name, c) {
  const n = name.toLowerCase();
  for (const [re, em] of DISH_EMOJI) if (re.test(n)) return em;
  return cuisine(c).em;
}
const spiceText = (s) => (s <= 0 ? 'Not spicy' : `<span class="spice">${'🌶️'.repeat(Math.min(s, 5))}</span>`);
const isActive = (o) => !['DELIVERED', 'CANCELLED'].includes(o.status);
const userAllergens = () => new Set(state.user?.allergens || []);

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind === true ? 'err' : kind}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3400);
}
function md(text) {
  const lines = esc(text).split('\n');
  let html = '';
  let inList = false;
  for (const raw of lines) {
    const line = raw.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\s)_(.+?)_(?=\s|$|[.,!?])/g, '$1<i>$2</i>');
    if (/^\s*[-•*]\s+/.test(raw)) {
      if (!inList) (html += '<ul>'), (inList = true);
      html += `<li>${line.replace(/^\s*[-•*]\s+/, '')}</li>`;
    } else {
      if (inList) (html += '</ul>'), (inList = false);
      if (line.trim()) html += `<p>${line}</p>`;
    }
  }
  return html + (inList ? '</ul>' : '');
}
const debounce = (fn, ms) => {
  let t;
  return (...a) => (clearTimeout(t), (t = setTimeout(() => fn(...a), ms)));
};

// ---------- profile fields ----------
function mountProfileFields(container, user = {}) {
  container.innerHTML = '';
  container.append($('#profileFieldsTpl').content.cloneNode(true));
  const city = $('select[name=city]', container);
  for (const c of state.meta.cities) city.add(new Option(c, c));
  const box = $('.allergens', container);
  for (const a of state.meta.allergens) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" name="allergen" value="${a}"><span>${a.replace('_', ' ')}</span>`;
    box.append(l);
  }
  if (user.city) city.value = user.city;
  if (user.diet) $(`input[name=diet][value=${user.diet}]`, container).checked = true;
  if (user.address) $('input[name=address]', container).value = user.address;
  if (user.budget) $('input[name=budget]', container).value = user.budget;
  for (const cb of $$('input', box)) cb.checked = (user.allergens || []).includes(cb.value);
}
function readProfile(form) {
  const fd = new FormData(form);
  return {
    name: fd.get('name') || undefined,
    city: fd.get('city'),
    diet: fd.get('diet'),
    address: fd.get('address') || undefined,
    budget: Number(fd.get('budget')) || 500,
    allergens: fd.getAll('allergen'),
  };
}

// ---------- auth ----------
function showAuth() {
  $('#app').classList.add('hidden');
  $('#auth').classList.remove('hidden');
  mountProfileFields($('#signupForm .profile-fields'));
}
const AUTH_COPY = {
  login: ['Welcome back', 'Log in to keep ordering.'],
  signup: ['Create your account', 'Tell us how you eat. Nothing that breaks these rules will ever reach your cart.'],
};
for (const tab of $$('.tab')) {
  tab.onclick = () => {
    $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    $('#loginForm').classList.toggle('hidden', tab.dataset.tab !== 'login');
    $('#signupForm').classList.toggle('hidden', tab.dataset.tab !== 'signup');
    [$('#authTitle').textContent, $('#authSub').textContent] = AUTH_COPY[tab.dataset.tab];
    $('#authError').textContent = '';
  };
}
async function withBusy(btn, fn) {
  btn.disabled = true;
  try {
    await fn();
  } finally {
    btn.disabled = false;
  }
}
$('#loginForm').onsubmit = (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  withBusy($('button[type=submit]', e.target), async () => {
    try {
      const r = await api('POST', '/api/auth/login', { email: fd.get('email'), password: fd.get('password') });
      await onAuthed(r.token);
    } catch (err) {
      $('#authError').textContent = err.message;
    }
  });
};
$('#signupForm').onsubmit = (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  withBusy($('button[type=submit]', e.target), async () => {
    try {
      const r = await api('POST', '/api/auth/signup', { ...readProfile(e.target), email: fd.get('email'), password: fd.get('password') });
      await onAuthed(r.token);
    } catch (err) {
      $('#authError').textContent = err.message;
    }
  });
};
async function onAuthed(token) {
  state.token = token;
  localStorage.setItem('twiggy_token', token);
  state.conversationId = null;
  localStorage.removeItem('twiggy_convo');
  await showApp();
}
function logout() {
  api('POST', '/api/auth/logout').catch(() => {});
  state.token = null;
  localStorage.removeItem('twiggy_token');
  localStorage.removeItem('twiggy_convo');
  state.orderStream?.close();
  $('#profileDialog').open && $('#profileDialog').close();
  showAuth();
}
$('#logoutBtn').onclick = logout;

// ---------- app boot ----------
async function showApp() {
  const me = await api('GET', '/api/me');
  state.user = me.user;
  state.usuals = me.usuals;
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderUserBits();
  renderCuisineRail();
  renderFilterChips();
  $('#messages').innerHTML = '';
  await restoreConversation();
  await Promise.all([refreshCart(), loadOrders()]);
  connectOrderStream();
  route();
}

function renderUserBits() {
  const u = state.user;
  const name = u.name || u.email.split('@')[0];
  $('#userName').textContent = name.split(' ')[0];
  $('#avatar').textContent = name.trim().slice(0, 1).toUpperCase();
  $('#locationText').textContent = u.address || u.city;
  const h = new Date().getHours();
  const meal = h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 19 ? 'a snack' : 'dinner';
  $('#heroGreeting').textContent = `${u.name ? `${u.name.split(' ')[0]}, what` : 'What'}'s for ${meal}?`;
  $('#heroPrompts').innerHTML = HERO_PROMPTS.map((p) => `<button type="button">${esc(p)}</button>`).join('');
  $$('#heroPrompts button').forEach((b) => (b.onclick = () => askGenie(b.textContent)));

  const pills = [
    `<button class="pill" data-open-profile><i class="vmark ${u.diet === 'eggetarian' ? 'egg' : u.diet === 'nonveg' ? 'nonveg' : ''}"></i>${DIET_LABEL[u.diet]}</button>`,
    u.allergens.length
      ? `<button class="pill alert" data-open-profile>No ${esc(u.allergens.join(', ').replace(/_/g, ' '))}</button>`
      : `<button class="pill" data-open-profile>No allergies</button>`,
    `<button class="pill" data-open-profile>${rupee(u.budget)} budget</button>`,
    `<button class="pill" data-open-profile>📍 ${esc(u.city)}</button>`,
  ];
  $('#profileLine').innerHTML = pills.join('');
  $$('[data-open-profile]').forEach((b) => (b.onclick = openProfile));

  const fav = state.usuals?.favourite_restaurants?.[0];
  const usual = $('#usualCard');
  usual.classList.toggle('hidden', !fav);
  if (fav) {
    usual.innerHTML = `<span class="u-icon">${cuisine(fav.cuisine).em}</span>
      <div><b>Your usual from ${esc(fav.name)}</b><small>Ordered ${plural(fav.times_ordered, 'time')} · ${esc(fav.cuisine)}</small></div>
      <button class="btn outline sm" data-r="${fav.id}">View menu</button>
      <button class="btn primary sm" data-usual>Reorder with Genie</button>`;
    $('[data-r]', usual).onclick = () => (location.hash = `#/r/${fav.id}`);
    $('[data-usual]', usual).onclick = () => askGenie('Get me my usual');
  }

  const chips = [...CHIPS];
  $('#suggestions').innerHTML = '';
  if (fav) chips.unshift({ fav: true, label: `⭐ Your usual from ${fav.name}`, text: 'Get me my usual' });
  for (const c of chips) {
    const b = document.createElement('button');
    b.className = `chip${c.fav ? ' fav' : ''}`;
    b.textContent = c.label || c;
    b.onclick = () => send(c.text || c);
    $('#suggestions').append(b);
  }
  updateChipVisibility();
}

// ---------- routing ----------
const VIEWS = ['explore', 'restaurant', 'cart', 'orders', 'genie'];
function route() {
  if (!state.user) return;
  const h = location.hash.replace(/^#/, '') || '/';
  let view = 'explore';
  let rid = null;
  if (h.startsWith('/r/')) (view = 'restaurant'), (rid = decodeURIComponent(h.slice(3)));
  else if (h === '/cart') view = 'cart';
  else if (h === '/orders') view = 'orders';
  else if (h === '/genie') view = 'genie';
  const changed = state.view !== view;
  state.view = view;
  for (const v of VIEWS) $(`#view-${v}`).classList.toggle('hidden', v !== view);
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (view === 'restaurant' ? 'explore' : view)));
  if (view === 'explore') loadRestaurants();
  if (view === 'restaurant') loadMenu(rid);
  if (view === 'cart') renderCartView();
  if (view === 'orders') renderOrders();
  if (view === 'genie') {
    scrollDown();
    setTimeout(() => $('#chatInput').focus(), 50);
  }
  if (changed && view !== 'genie') window.scrollTo({ top: 0 });
  updateFloating();
}
window.addEventListener('hashchange', route);

function updateFloating() {
  const n = state.cart.items.reduce((s, i) => s + i.quantity, 0);
  for (const id of ['#cartCount', '#cartCountMobile']) {
    $(id).textContent = n;
    $(id).classList.toggle('hidden', !n);
  }
  const showBar = n > 0 && ['explore', 'restaurant'].includes(state.view);
  const bar = $('#cartBar');
  bar.classList.toggle('hidden', !showBar);
  document.body.classList.toggle('has-cartbar', showBar);
  if (showBar) {
    bar.innerHTML = `<div>${plural(n, 'item')} added · ${rupee(state.cart.total)}<small>From ${esc(state.cart.restaurant?.name || '')}</small></div>
      <span class="cb-go">View cart ${ICON.arrow}</span>`;
  }
  $('#genieFab').classList.toggle('hidden', state.view === 'genie');
  const active = [...state.orders.values()].some(isActive);
  $('#liveDot').classList.toggle('hidden', !active);
}

// ---------- explore ----------
function renderCuisineRail() {
  $('#cuisineRail').innerHTML = Object.entries(CUISINES)
    .map(([name, c]) => `<button class="cuisine${state.filters.cuisine === name ? ' active' : ''}" data-c="${esc(name)}"><span class="c-img" style="--c-bg:${c.bg}">${c.em}</span>${esc(name)}</button>`)
    .join('');
  $$('#cuisineRail .cuisine').forEach((b) => {
    b.onclick = () => {
      state.filters.cuisine = state.filters.cuisine === b.dataset.c ? null : b.dataset.c;
      renderCuisineRail();
      loadRestaurants();
    };
  });
}
function renderFilterChips() {
  const f = state.filters;
  const chips = FILTERS.filter((x) => !x.hideFor?.includes(state.user.diet))
    .map((x) => `<button class="fchip${f.on.has(x.id) ? ' on' : ''}" data-f="${x.id}">${x.label}</button>`);
  $('#filterChips').innerHTML = `<label class="fchip sort">Sort: <select id="sortSelect">${Object.entries(SORTS)
    .map(([k, v]) => `<option value="${k}"${f.sort === k ? ' selected' : ''}>${v}</option>`)
    .join('')}</select></label>${chips.join('')}`;
  $('#sortSelect').onchange = (e) => {
    f.sort = e.target.value;
    loadRestaurants();
  };
  $$('#filterChips [data-f]').forEach((b) => {
    b.onclick = () => {
      const def = FILTERS.find((x) => x.id === b.dataset.f);
      if (f.on.has(def.id)) f.on.delete(def.id);
      else {
        f.on.add(def.id);
        if (def.excludes) f.on.delete(def.excludes);
      }
      renderFilterChips();
      loadRestaurants();
    };
  });
}
$('#clearFilters').onclick = () => {
  Object.assign(state.filters, { cuisine: null, on: new Set(), sort: 'relevance', q: '' });
  $('#searchInput').value = '';
  renderCuisineRail();
  renderFilterChips();
  loadRestaurants();
};

let loadSeq = 0;
async function loadRestaurants() {
  const f = state.filters;
  const seq = ++loadSeq;
  const params = new URLSearchParams({ limit: 30, include_closed: 1, sort: f.sort });
  if (f.q) params.set('q', f.q);
  if (f.cuisine) params.set('cuisine', f.cuisine);
  for (const id of f.on) for (const [k, v] of Object.entries(FILTERS.find((x) => x.id === id).params)) params.set(k, v);
  const grid = $('#restaurantGrid');
  grid.innerHTML = Array.from({ length: 6 }, () => `<div class="sk-card"><div class="skeleton sk-cover"></div><div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div></div>`).join('');
  const filtering = !!(f.q || f.cuisine || f.on.size || f.sort !== 'relevance');
  $('#view-explore').classList.toggle('searching', !!f.q);
  $('#clearFilters').classList.toggle('hidden', !filtering);
  const active = [...state.orders.values()].filter(isActive).sort((a, b) => b.placed_at.localeCompare(a.placed_at))[0];
  renderActiveStrip(active);
  try {
    const data = await api('GET', `/api/restaurants?${params}`);
    if (seq !== loadSeq) return;
    const list = [...data.restaurants].sort((a, b) => Number(b.is_open) - Number(a.is_open));
    const open = list.filter((r) => r.is_open).length;
    $('#resultsTitle').textContent = f.q
      ? `Results for “${f.q}”`
      : f.cuisine ? `${f.cuisine} near you` : `${open} restaurants delivering to you`;
    const u = state.user;
    const hidden = (data.filtered_out?.diet || 0) + (data.filtered_out?.allergen || 0);
    $('#resultsSub').innerHTML = `${ICON.shield.replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px;color:var(--ok)"')} Only dishes safe for you: ${esc(DIET_LABEL[u.diet].toLowerCase())}${u.allergens.length ? `, no ${esc(u.allergens.join(', ').replace(/_/g, ' '))}` : ''}${hidden ? ` · ${hidden} unsuitable dishes hidden` : ''}`;
    if (!list.length) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><span class="em">🔍</span><b>No matches</b>Nothing fits these filters in ${esc(data.city || u.city)}. Try fewer filters, or ask Genie for something close.<br><button class="btn primary" id="emptyAsk">Ask Genie</button></div>`;
      $('#emptyAsk').onclick = () => askGenie(f.q || f.cuisine || 'Suggest something for me');
      return;
    }
    grid.innerHTML = list.map(restaurantCard).join('');
    $$('#restaurantGrid .rcard').forEach((c) => (c.onclick = () => (location.hash = `#/r/${c.dataset.id}`)));
  } catch (err) {
    if (seq === loadSeq) grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><span class="em">⚠️</span><b>Couldn't load restaurants</b>${esc(err.message)}</div>`;
  }
}
function restaurantCard(r) {
  const c = cuisine(r.cuisine);
  const top = r.matching_dishes?.[0];
  const tag = !r.is_open ? '<span class="r-tag">Closed now</span>'
    : r.eta_minutes <= 30 ? '<span class="r-tag fast">⚡ Fast delivery</span>'
    : r.rating >= 4.5 ? '<span class="r-tag">⭐ Top rated</span>' : '';
  return `<article class="rcard${r.is_open ? '' : ' closed'}" data-id="${r.id}" tabindex="0">
    <div class="rcover" style="--c-bg:${c.bg}">
      <span class="r-emoji">${top ? dishEmoji(top.name, r.cuisine) : c.em}</span>
      <span class="r-shade"></span>${tag}
      ${top ? `<div class="r-pick"><small>${state.filters.q ? 'Matches your search' : 'Top pick for you'}</small>${esc(top.name)} · ${rupee(top.price)}</div>` : ''}
    </div>
    <div class="rbody">
      <h4>${esc(r.name)}</h4>
      <div class="rmeta"><span class="rating ${ratingClass(r.rating)}">${r.rating.toFixed(1)}</span><span class="dot-sep"></span>${r.is_open ? `${r.eta_minutes} mins` : `Opens ${esc(r.open_hours?.split('-')[0] || 'later')}`}</div>
      <div class="rsub">${esc(r.cuisine)} · ${'₹'.repeat(r.price_band || 1)} · ${r.distance_km} km</div>
      ${r.matching_dish_count ? `<span class="rsafe">✓ ${plural(r.matching_dish_count, 'dish')} for you</span>` : ''}
    </div>
  </article>`;
}
function renderActiveStrip(o) {
  const el = $('#activeOrderStrip');
  el.classList.toggle('hidden', !o);
  if (!o) return;
  el.innerHTML = `<span class="as-icon">${STATUS_ICON[o.status]}</span>
    <div><b>${esc(STATUS_LINE[o.status])}</b><small>${esc(o.restaurant.name)} · ${o.items.map((i) => `${i.quantity}× ${esc(i.name)}`).join(', ')}</small></div>
    <div class="as-eta">${o.eta_remaining_minutes} min<small>Track order →</small></div>`;
  el.onclick = () => (location.hash = '#/orders');
}

// search
const runSearch = () => {
  state.filters.q = $('#searchInput').value.trim();
  if (state.view !== 'explore') location.hash = '#/';
  else loadRestaurants();
};
$('#searchForm').onsubmit = (e) => {
  e.preventDefault();
  runSearch();
};
$('#searchInput').addEventListener('input', debounce(() => {
  const q = $('#searchInput').value.trim();
  if (q === state.filters.q) return;
  if (state.view === 'explore' || q.length > 1) runSearch();
}, 350));

// hero ask
$('#heroAsk').onsubmit = (e) => {
  e.preventDefault();
  const t = $('#heroAskInput').value.trim();
  if (!t) return $('#heroAskInput').focus();
  $('#heroAskInput').value = '';
  askGenie(t);
};
function askGenie(text) {
  location.hash = '#/genie';
  if (text) setTimeout(() => send(text), 60);
}

// ---------- restaurant / menu ----------
async function loadMenu(id) {
  const el = $('#restaurantView');
  if (state.menu?.restaurant.id !== id) {
    state.menuOpts = { q: '', safeOnly: false, vegOnly: false };
    el.innerHTML = `<div class="skeleton" style="height:190px;border-radius:24px"></div>${'<div class="skeleton" style="height:120px;margin-top:18px"></div>'.repeat(3)}`;
  }
  try {
    state.menu = await api('GET', `/api/restaurants/${encodeURIComponent(id)}/menu`);
    renderRestaurant();
  } catch (err) {
    el.innerHTML = `<button class="back" onclick="history.back()">${ICON.back} Back</button><div class="empty"><span class="em">🍽️</span><b>Restaurant not found</b>${esc(err.message)}</div>`;
  }
}
function renderRestaurant() {
  const { restaurant: r } = state.menu;
  const c = cuisine(r.cuisine);
  const eta = Math.min(...state.menu.dishes.map((d) => d.eta_minutes));
  const vegUser = ['veg', 'jain'].includes(state.user.diet);
  $('#restaurantView').innerHTML = `
    <button class="back" id="backBtn">${ICON.back} All restaurants</button>
    <div class="rhead">
      <div class="rhead-top">
        <span class="r-thumb" style="--c-bg:${c.bg}">${c.em}</span>
        <div>
          <h2>${esc(r.name)}</h2>
          <div class="rmeta"><span class="rating ${ratingClass(r.rating)}">${r.rating.toFixed(1)}</span><span class="dot-sep"></span>${'₹'.repeat(r.price_band || 1)} for one</div>
          <div class="rsub">${esc(r.cuisine)} · ${esc(r.city)} · open ${esc(r.open_hours)}</div>
        </div>
      </div>
      <div class="rhead-stats">
        <div class="stat"><b>${ICON.clock.replace('<svg', '<svg style="width:16px;height:16px;color:var(--ok)"')} ${eta} mins</b><small>Fastest delivery to you</small></div>
        <div class="stat"><b>${r.distance_km} km</b><small>Away from you</small></div>
        <div class="stat"><b>${state.menu.dishes.filter((d) => d.allowed_for_you).length} / ${state.menu.dishes.length}</b><small>Dishes safe for you</small></div>
      </div>
      ${r.description ? `<p class="rdesc">${esc(r.description)}</p>` : ''}
      ${r.is_open ? '' : `<div class="closed-banner">${ICON.ban} This restaurant is closed right now, so it can't take orders.</div>`}
    </div>
    <div class="menu-tools">
      <div class="search" style="flex:1">${ICON.search}<input id="menuSearch" type="search" placeholder="Search in the menu" value="${esc(state.menuOpts.q)}" /></div>
      ${vegUser ? '' : `<label class="toggle"><input type="checkbox" id="vegOnly"${state.menuOpts.vegOnly ? ' checked' : ''}/> Veg only</label>`}
      <label class="toggle"><input type="checkbox" id="safeOnly"${state.menuOpts.safeOnly ? ' checked' : ''}/> Only what I can eat</label>
    </div>
    <div id="menuList"></div>`;
  $('#backBtn').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#/'));
  $('#menuSearch').oninput = debounce((e) => ((state.menuOpts.q = e.target.value.trim().toLowerCase()), renderMenuList()), 150);
  $('#safeOnly').onchange = (e) => ((state.menuOpts.safeOnly = e.target.checked), renderMenuList());
  if ($('#vegOnly')) $('#vegOnly').onchange = (e) => ((state.menuOpts.vegOnly = e.target.checked), renderMenuList());
  renderMenuList();
}
function renderMenuList() {
  const { restaurant: r, dishes } = state.menu;
  const o = state.menuOpts;
  const list = dishes.filter((d) => (!o.q || d.name.toLowerCase().includes(o.q)) && (!o.vegOnly || d.veg_type === 'veg'));
  const allowed = list.filter((d) => d.allowed_for_you).sort((a, b) => b.rating - a.rating);
  const blocked = o.safeOnly ? [] : list.filter((d) => !d.allowed_for_you);
  const rec = allowed.filter((d) => d.rating >= 4.5).slice(0, 5);
  const recIds = new Set(rec.map((d) => d.id));
  const rest = allowed.filter((d) => !recIds.has(d.id)).sort((a, b) => a.name.localeCompare(b.name));
  const section = (title, sub, items) => (items.length ? `<div class="menu-section"><h3>${title} <small>${sub}</small></h3>${items.map((d) => dishRow(d, r)).join('')}</div>` : '');
  const html = section('Recommended for you', `(${rec.length})`, rec) + section(rec.length ? 'More dishes' : 'Menu', `(${rest.length})`, rest)
    + section('Not suitable for you', '· checked against your profile', blocked);
  $('#menuList').innerHTML = html || `<div class="empty" style="margin-top:20px"><span class="em">🔍</span><b>No dishes match</b>Try another search.</div>`;
  bindDishButtons($('#menuList'));
}
function dishRow(d, r) {
  const mine = userAllergens();
  const inCart = state.cart.restaurant?.id === r.id ? state.cart.items.find((i) => i.dish_id === d.id) : null;
  const disabled = !d.allowed_for_you || !r.is_open;
  const control = disabled
    ? `<button class="add-btn" disabled>${r.is_open ? 'Not for you' : 'Closed'}</button>`
    : inCart
      ? `<div class="qty"><button data-dish="${d.id}" data-q="${inCart.quantity - 1}" aria-label="Remove one">−</button><span>${inCart.quantity}</span><button data-dish="${d.id}" data-q="${inCart.quantity + 1}" aria-label="Add one">+</button></div>`
      : `<button class="add-btn" data-add="${d.id}">ADD</button>`;
  return `<div class="dish${d.allowed_for_you ? '' : ' blocked'}">
    <div>
      <div class="dish-top"><i class="vmark ${vegClass(d.veg_type)}" title="${esc(d.veg_type)}"></i>${d.rating >= 4.7 ? '<span class="tag best">★ Bestseller</span>' : ''}${d.jain_friendly && state.user.diet === 'jain' ? '<span class="tag jain">Jain</span>' : ''}</div>
      <h4>${esc(d.name)}</h4>
      <div class="price">${rupee(d.price)}</div>
      <div class="dish-meta"><span class="dr">★ ${d.rating.toFixed(1)}</span><span>${spiceText(d.spice_level)}</span><span>${ICON.clock.replace('<svg', '<svg style="width:13px;height:13px;vertical-align:-2px"')} ${d.eta_minutes} min</span></div>
      ${d.allergens.length ? `<div class="allergen-list">${d.allergens.map((a) => `<span class="${mine.has(a) ? 'hit' : ''}">${esc(a.replace('_', ' '))}</span>`).join('')}</div>` : ''}
      ${d.allowed_for_you ? '' : `<div class="blocked-note">${ICON.ban} ${esc((d.blocked_reasons || []).join('; '))}</div>`}
    </div>
    <div class="dish-art"><div class="dish-img" style="--c-bg:${cuisine(r.cuisine).bg}">${dishEmoji(d.name, r.cuisine)}</div><div class="add-wrap">${control}</div></div>
  </div>`;
}
function bindDishButtons(root) {
  $$('[data-add]', root).forEach((b) => (b.onclick = () => addDish(b.dataset.add, b)));
  $$('.qty button', root).forEach((b) => (b.onclick = () => setQty(b.dataset.dish, Number(b.dataset.q))));
}
async function addDish(dishId, btn, replace = false) {
  if (btn) btn.disabled = true;
  try {
    const cart = await api('POST', '/api/cart/items', { dish_id: dishId, quantity: 1, ...(replace ? { replace_cart: true } : {}) });
    setCart(cart);
    const item = cart.items.find((i) => i.dish_id === dishId);
    toast(`Added ${item?.name || 'dish'} to cart`, 'ok');
  } catch (err) {
    if (err.code === 'cart_has_other_restaurant') {
      if (confirm(`Your cart has items from ${state.cart.restaurant?.name || 'another restaurant'}.\n\nStart a new cart with this dish instead?`)) return addDish(dishId, btn, true);
    } else toast(err.message, true);
  } finally {
    if (btn) btn.disabled = false;
  }
}
async function setQty(dishId, quantity) {
  try {
    setCart(await api('PATCH', `/api/cart/items/${dishId}`, { quantity }));
  } catch (err) {
    toast(err.message, true);
  }
}

// ---------- cart ----------
async function refreshCart() {
  setCart(await api('GET', '/api/cart'));
}
function setCart(cart, flash = false) {
  state.cart = cart;
  updateFloating();
  renderMiniCart(flash);
  if (state.view === 'restaurant' && state.menu) renderMenuList();
  if (state.view === 'cart') renderCartView();
}
function renderCartView() {
  const cart = state.cart;
  const el = $('#cartView');
  if (!cart.items.length) {
    el.innerHTML = `<div class="page-head"><h2>Cart</h2></div>
      <div class="empty"><span class="em">🛒</span><b>Your cart is empty</b>Browse restaurants, or tell Genie what you're craving.<br>
      <a class="btn outline" href="#/">Browse restaurants</a> <a class="btn primary" href="#/genie">Ask Genie</a></div>`;
    return;
  }
  const r = cart.restaurant;
  const c = cuisine(r.cuisine);
  const blocked = cart.items.some((i) => !i.allowed_for_you) || !r.is_open;
  el.innerHTML = `<div class="page-head"><h2>Checkout</h2><button class="link danger" id="clearCartPage">Clear cart</button></div>
    <div class="cart-grid">
      <div style="display:flex;flex-direction:column;gap:16px">
        <div class="card card-pad">
          <div class="cart-rest"><span class="r-thumb" style="--c-bg:${c.bg}">${c.em}</span>
            <div><b>${esc(r.name)}</b><small>${esc(r.cuisine || '')}${r.is_open ? '' : ' · <span style="color:var(--err);font-weight:700">Closed now</span>'}</small></div></div>
          ${cart.items.map((i) => `<div class="citem">
              <i class="vmark ${vegClass(i.veg_type)}"></i>
              <div class="nm">${esc(i.name)}<small>${rupee(i.unit_price)} · ${i.spice_level ? `spice ${i.spice_level}/5` : 'not spicy'}${i.allergens.length ? ` · ${esc(i.allergens.join(', ').replace(/_/g, ' '))}` : ''}</small></div>
              <div class="qty sm"><button data-dish="${i.dish_id}" data-q="${i.quantity - 1}" aria-label="Remove one">−</button><span>${i.quantity}</span><button data-dish="${i.dish_id}" data-q="${i.quantity + 1}" aria-label="Add one">+</button></div>
              <div class="lt">${rupee(i.line_total)}</div>
            </div>`).join('')}
          <a class="add-more" href="#/r/${r.id}">${ICON.plus} Add more items</a>
        </div>
        <div class="card card-pad addr-card">
          <span class="a-icon">${ICON.pin}</span>
          <div><b>Deliver to Home</b><small>${esc(state.user.address || state.user.city)}</small></div>
          <button class="link" id="changeAddr">Change</button>
        </div>
      </div>
      <div class="sticky-col">
        <div class="card card-pad bill">
          <h3>Bill details</h3>
          <div class="line"><span>Item total</span><span>${rupee(cart.subtotal)}</span></div>
          <div class="line"><span>Delivery fee</span><span>${rupee(cart.delivery_fee)}</span></div>
          <div class="line total"><span>To pay</span><span>${rupee(cart.total)}</span></div>
          ${cart.eta_minutes ? `<div class="eta-line">${ICON.clock} Arrives in about ${cart.eta_minutes} minutes</div>` : ''}
          ${cart.warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
          <button class="btn success block lg pay-btn" id="placeBtn"${blocked ? ' disabled' : ''}><span>${rupee(cart.total)}<small style="display:block;font-size:11px;font-weight:600;opacity:.85;text-align:left">TOTAL</small></span><span>Place order ${ICON.arrow}</span></button>
          <a class="or-genie" href="#/genie" id="reviewGenie">or let Genie review it with you →</a>
          <div class="safety">${ICON.shield}<span>Every dish is checked against your diet and allergies. You'll see the final bill and confirm before anything is ordered.</span></div>
        </div>
      </div>
    </div>`;
  bindDishButtons(el);
  $('#clearCartPage').onclick = clearCart;
  $('#changeAddr').onclick = openProfile;
  $('#placeBtn').onclick = openCheckout;
  $('#reviewGenie').onclick = (e) => {
    e.preventDefault();
    askGenie('Show me the order preview');
  };
}
async function clearCart() {
  if (!confirm('Remove all items from your cart?')) return;
  try {
    setCart(await api('DELETE', '/api/cart'));
    toast('Cart cleared');
  } catch (err) {
    toast(err.message, true);
  }
}
$('#clearCartBtn').onclick = clearCart;

function renderMiniCart(flash = false) {
  const cart = state.cart;
  const el = $('#miniCart');
  $('#clearCartBtn').classList.toggle('hidden', !cart.items.length);
  if (!cart.items.length) {
    el.innerHTML = '<div class="mini-empty">Empty. Ask Genie for something and it will appear here.</div>';
    return;
  }
  el.innerHTML = `<div class="muted small" style="font-weight:700;margin-bottom:4px">${esc(cart.restaurant.name)}</div>
    ${cart.items.map((i) => `<div class="mini-item"><i class="vmark ${vegClass(i.veg_type)}"></i><span class="nm">${esc(i.name)}</span>
      <div class="qty sm"><button data-dish="${i.dish_id}" data-q="${i.quantity - 1}">−</button><span>${i.quantity}</span><button data-dish="${i.dish_id}" data-q="${i.quantity + 1}">+</button></div></div>`).join('')}
    <div class="mini-total"><span>To pay</span><span>${rupee(cart.total)}</span></div>
    <a class="btn success block" href="#/cart" style="margin-top:12px">Go to checkout</a>`;
  bindDishButtons(el);
  if (flash) el.animate([{ background: 'var(--brand-soft)' }, { background: 'transparent' }], { duration: 900 });
}

// ---------- checkout (preview -> confirm, same rules as Genie) ----------
let checkoutTimer = null;
async function openCheckout() {
  const dlg = $('#checkoutDialog');
  try {
    const p = await api('POST', '/api/orders/preview');
    renderCheckout(p);
    if (!dlg.open) dlg.showModal();
  } catch (err) {
    toast(err.message, true);
  }
}
function previewBody(p) {
  return `<div class="co-body">
      ${p.items.map((i) => `<div class="line"><span><span class="q">${i.quantity}×</span>${esc(i.name)}</span><span>${rupee(i.line_total)}</span></div>`).join('')}
      <div class="line sub"><span>Delivery fee</span><span>${rupee(p.delivery_fee)}</span></div>
      <div class="line total"><span>Total</span><span>${rupee(p.total)}</span></div>
      <div class="co-addr">${ICON.pin}<span>${esc(p.deliver_to)}</span></div>
      ${p.requires_high_value_confirmation ? `<div class="warn">This order is above ${rupee(state.meta.high_value_threshold)}, so you'll be asked to confirm twice.</div>` : ''}
      ${p.over_budget ? `<div class="warn">This is above your usual budget of ${rupee(p.budget)}.</div>` : ''}
    </div>`;
}
function renderCheckout(p, step = 1) {
  clearInterval(checkoutTimer);
  const body = $('#checkoutBody');
  body.innerHTML = `<div class="co-head">
      <div><small>${step === 1 ? 'Confirm your order' : 'One more check'}</small><b>${esc(p.restaurant.name)}</b></div>
      <span class="eta-chip">${ICON.clock}~${p.eta_minutes} min</span>
    </div>
    ${step === 1 ? previewBody(p) : `<div class="co-body"><p style="margin:0 0 6px">This order comes to <b>${rupee(p.total)}</b>, which is above ${rupee(state.meta.high_value_threshold)}.</p><p class="muted" style="margin:0">Please confirm once more to place it.</p></div>`}
    <div class="co-foot">
      <button class="btn success block lg" id="confirmPlace">${step === 1 ? `Confirm & place order · ${rupee(p.total)}` : `Yes, place my ${rupee(p.total)} order`}</button>
      <button class="btn ghost block" id="cancelPlace">${step === 1 ? 'Not yet, go back' : 'Cancel'}</button>
      <div class="co-timer" id="coTimer"></div>
    </div>`;
  const tick = () => {
    const left = Math.max(0, Math.round((new Date(p.expires_at) - Date.now()) / 1000));
    const t = $('#coTimer');
    if (!t) return clearInterval(checkoutTimer);
    t.textContent = left ? `Price held for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'This quote expired. Close and try again.';
    if (!left) ($('#confirmPlace').disabled = true), clearInterval(checkoutTimer);
  };
  tick();
  checkoutTimer = setInterval(tick, 1000);
  $('#cancelPlace').onclick = () => closeCheckout();
  $('#confirmPlace').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const order = await api('POST', '/api/orders', { confirmation_id: p.confirmation_id, ...(step === 2 ? { confirmed_total: p.total } : {}) });
      upsertOrder(order);
      await refreshCart();
      renderOrderSuccess(order);
    } catch (err) {
      if (err.status === 428) return renderCheckout(p, 2);
      if ([409, 410].includes(err.status)) {
        toast(`${err.message} Updated the bill.`, true);
        return openCheckout();
      }
      toast(err.message, true);
      e.target.disabled = false;
    }
  };
}
function renderOrderSuccess(o) {
  clearInterval(checkoutTimer);
  $('#checkoutBody').innerHTML = `<div class="success-state">
      <div class="tick">✓</div>
      <h3>Order placed!</h3>
      <p><b>${esc(o.order_id)}</b> from ${esc(o.restaurant.name)} · ${rupee(o.total)}<br>Arriving in about ${o.eta_minutes} minutes.</p>
      <button class="btn success block lg" id="trackNow">Track order</button>
    </div>`;
  $('#trackNow').onclick = () => {
    closeCheckout();
    location.hash = '#/orders';
  };
}
function closeCheckout() {
  clearInterval(checkoutTimer);
  $('#checkoutDialog').close();
}
$('#checkoutDialog').addEventListener('close', () => clearInterval(checkoutTimer));

// ---------- orders ----------
async function loadOrders() {
  const { orders } = await api('GET', '/api/orders');
  state.orders = new Map(orders.map((o) => [o.order_id, o]));
  renderOrders();
  renderMiniOrder();
  updateFloating();
}
function upsertOrder(o, fromStream = false) {
  const prev = state.orders.get(o.order_id);
  state.orders.set(o.order_id, o);
  renderOrders();
  renderMiniOrder();
  updateFloating();
  if (state.view === 'explore') renderActiveStrip([...state.orders.values()].filter(isActive).sort((a, b) => b.placed_at.localeCompare(a.placed_at))[0]);
  if (fromStream && prev && prev.status !== o.status) {
    addNote(`<span>${STATUS_ICON[o.status] || '📦'}</span><span>Order from <b>${esc(o.restaurant.name)}</b> is now <span class="status-pill ${o.status.toLowerCase()}">${prettyStatus(o.status)}</span></span>`);
    if (state.view !== 'genie') toast(`${STATUS_ICON[o.status] || ''} ${STATUS_LINE[o.status]}`, o.status === 'CANCELLED' ? '' : 'ok');
  }
}
function trackerHtml(o) {
  const idx = STEPS.indexOf(o.status);
  return `<div class="tracker">${STEPS.map((s, i) => {
    const cls = o.status === 'DELIVERED' || i < idx ? 'done' : i === idx ? 'now' : '';
    return `<div class="st ${cls}"><span class="dot">${STEP_ICON[s]}</span>${STEP_LABELS[s]}</div>`;
  }).join('')}</div>`;
}
function orderCard(o, compact = false) {
  const c = cuisine(o.restaurant.cuisine);
  const cancelled = o.status === 'CANCELLED';
  const live = isActive(o);
  const when = new Date(o.placed_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return `<div class="order ${cancelled ? 'cancelled' : live ? 'active' : ''}">
    <div class="top">
      <span class="r-thumb" style="--c-bg:${c.bg}">${c.em}</span>
      <div><b>${esc(o.restaurant.name)}</b><small>${esc(o.order_id)}${compact ? '' : ` · ${when}`}</small></div>
      <div class="amt">${rupee(o.total)}${live && !compact ? '' : `<small class="muted">${prettyStatus(o.status)}</small>`}</div>
    </div>
    ${live ? `<div class="status-row"><span class="status-pill">${STATUS_ICON[o.status]} ${esc(STATUS_LINE[o.status])}</span><span class="eta-big"><b>${o.eta_remaining_minutes}</b> min</span></div>${trackerHtml(o)}` : ''}
    ${compact ? '' : `<div class="items">${o.items.map((i) => `${i.quantity}× ${esc(i.name)}`).join(', ')}</div>`}
    ${compact ? '' : `<div class="foot">
      ${o.cancellable ? `<button class="btn ghost sm danger-text" data-cancel="${o.order_id}">Cancel order</button>` : ''}
      ${live ? '' : `<button class="btn outline sm" data-reorder="${o.order_id}">Reorder</button>`}
    </div>`}
  </div>`;
}
function renderOrders() {
  const el = $('#orders');
  const list = [...state.orders.values()].sort((a, b) => b.placed_at.localeCompare(a.placed_at));
  if (!list.length) {
    el.innerHTML = `<div class="empty"><span class="em">🛵</span><b>No orders yet</b>Your orders and live tracking will show up here.<br><a class="btn primary" href="#/">Order something</a></div>`;
    return;
  }
  const live = list.filter(isActive);
  const past = list.filter((o) => !isActive(o));
  el.innerHTML = (live.length ? `<div class="section-head" style="margin-top:0"><h3>Ongoing</h3></div>${live.map((o) => orderCard(o)).join('')}` : '')
    + (past.length ? `<div class="section-head"><h3>Past orders</h3></div>${past.map((o) => orderCard(o)).join('')}` : '');
  $$('[data-cancel]', el).forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Cancel this order?')) return;
      try {
        upsertOrder(await api('POST', `/api/orders/${b.dataset.cancel}/cancel`, { reason: 'Cancelled from the orders page' }), true);
        toast('Order cancelled');
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
  $$('[data-reorder]', el).forEach((b) => (b.onclick = () => reorder(state.orders.get(b.dataset.reorder))));
}
async function reorder(o) {
  if (state.cart.items.length && !confirm('This replaces the items in your cart. Continue?')) return;
  try {
    let first = true;
    let cart;
    for (const i of o.items) {
      cart = await api('POST', '/api/cart/items', { dish_id: i.dish_id, quantity: i.quantity, ...(first ? { replace_cart: true } : {}) });
      first = false;
    }
    setCart(cart);
    location.hash = '#/cart';
  } catch (err) {
    toast(err.message, true);
    refreshCart();
  }
}
function renderMiniOrder() {
  const el = $('#miniOrder');
  if (!el) return;
  const o = [...state.orders.values()].filter(isActive).sort((a, b) => b.placed_at.localeCompare(a.placed_at))[0];
  el.innerHTML = o ? orderCard(o, true) : '<div class="mini-empty">No order on the way right now.</div>';
}
function connectOrderStream() {
  state.orderStream?.close();
  const es = new EventSource(`/api/orders-stream?token=${encodeURIComponent(state.token)}`);
  es.addEventListener('order', (e) => upsertOrder(JSON.parse(e.data), true));
  state.orderStream = es;
}
setInterval(() => state.user && [...state.orders.values()].some(isActive) && loadOrders().catch(() => {}), 30000);

// ---------- Genie chat ----------
function updateChipVisibility() {
  $('#suggestions').classList.toggle('hidden', !!$('.welcome .starter-grid'));
}
async function restoreConversation() {
  const { conversation } = await api('GET', '/api/genie/conversations/latest');
  if (!conversation || conversation.id !== state.conversationId || !conversation.display.length) {
    greet();
    return;
  }
  for (const m of conversation.display) {
    if (m.role === 'user') addUser(m.text);
    else {
      const view = addAssistant();
      for (const ev of m.events || []) {
        if (ev.type === 'tool_call') view.toolCall({ id: Math.random(), ...ev });
        if (ev.type === 'tool_result') view.toolResultByName(ev);
        if (ev.type === 'preview') view.preview(ev.preview, true);
      }
      view.setText(m.text);
      view.finish();
    }
  }
  updateChipVisibility();
}
function greet() {
  const name = state.user.name ? `, ${state.user.name.split(' ')[0]}` : '';
  const el = document.createElement('div');
  el.className = 'welcome';
  el.innerHTML = `<div class="bot-avatar"></div>
    <h2>Hi${esc(name)}! I'm Genie.</h2>
    <p>Tell me what you feel like eating, plus any limits on budget, time or spice. I'll check your diet and allergies, show you the bill, and order only when you say <b>yes</b>.</p>
    <div class="starter-grid">${STARTERS.map((s, i) => `<button class="starter" data-i="${i}"><span class="em">${s.em}</span><span><b>${s.title}</b><small>${s.sub}</small></span></button>`).join('')}</div>`;
  $$('.starter', el).forEach((b) => (b.onclick = () => send(STARTERS[b.dataset.i].text)));
  $('#messages').append(el);
  updateChipVisibility();
}
$('#newChatBtn').onclick = () => {
  if (state.busy) return;
  state.conversationId = null;
  localStorage.removeItem('twiggy_convo');
  $('#messages').innerHTML = '';
  greet();
  $('#chatInput').focus();
};
function scrollDown() {
  const m = $('#messages');
  m.scrollTop = m.scrollHeight;
}
function addUser(text) {
  const el = document.createElement('div');
  el.className = 'msg user';
  el.textContent = text;
  $('#messages').append(el);
  scrollDown();
}
function addNote(html) {
  const el = document.createElement('div');
  el.className = 'note';
  el.innerHTML = html;
  $('#messages').append(el);
  scrollDown();
}
function addAssistant() {
  const el = document.createElement('div');
  el.className = 'msg assistant';
  el.innerHTML = `<div class="bot-avatar"></div><div class="msg-body">
    <details class="trace hidden"><summary>${ICON.bolt}<span class="lbl"></span>${ICON.chev}</summary><ol></ol></details>
    <div class="bubble typing"></div><div class="cards"></div></div>`;
  $('#messages').append(el);
  const trace = $('.trace', el);
  const bubble = $('.bubble', el);
  const items = new Map();
  let text = '';
  let count = 0;
  let totalMs = 0;
  const updateSummary = () => {
    trace.classList.remove('hidden');
    const running = !!$('li.pending', trace);
    trace.classList.toggle('running', running);
    $('.lbl', trace).textContent = running ? `Working… ${plural(count, 'tool call')}` : `Used ${plural(count, 'tool')}${totalMs ? ` · ${totalMs} ms` : ''}`;
  };
  const settle = (li, ev) => {
    li.className = ev.ok ? 'ok' : 'fail';
    $('.res', li).textContent = ev.summary + (ev.ms !== undefined ? ` · ${ev.ms} ms` : '');
    totalMs += ev.ms || 0;
    if (!ev.ok) trace.open = true;
    updateSummary();
  };
  return {
    el,
    appendText(delta) {
      text += delta;
      bubble.classList.remove('typing');
      bubble.innerHTML = md(text);
      scrollDown();
    },
    setText(t) {
      text = t;
      bubble.classList.remove('typing');
      bubble.innerHTML = md(t);
    },
    toolCall(ev) {
      count++;
      const li = document.createElement('li');
      li.className = 'pending';
      const args = ev.args && Object.keys(ev.args).length ? JSON.stringify(ev.args) : '';
      li.innerHTML = `<span class="name">${esc(ev.name)}</span> <span class="args">${esc(args)}</span><span class="res">running…</span>`;
      $('ol', trace).append(li);
      items.set(ev.id, li);
      updateSummary();
      scrollDown();
    },
    toolResult(ev) {
      const li = items.get(ev.id);
      if (li) settle(li, ev);
    },
    toolResultByName(ev) {
      const li = $$('li.pending', trace).find((x) => $('.name', x).textContent === ev.name);
      if (li) settle(li, ev);
    },
    preview(p, historical = false) {
      const card = document.createElement('div');
      card.className = 'pcard';
      card.innerHTML = `<div class="co-head"><div><small>Ready to order</small><b>${esc(p.restaurant.name)}</b></div><span class="eta-chip">${ICON.clock}~${p.eta_minutes} min</span></div>
        ${previewBody(p)}
        ${historical ? '' : `<div class="actions"><button class="btn success yes">Place order · ${rupee(p.total)}</button><button class="btn outline no">Change</button></div>`}`;
      $('.yes', card)?.addEventListener('click', () => send('yes'));
      $('.no', card)?.addEventListener('click', () => {
        const i = $('#chatInput');
        i.placeholder = 'What should I change? e.g. make it two, less spicy…';
        i.focus();
      });
      $('.cards', el).append(card);
      scrollDown();
    },
    finish() {
      bubble.classList.remove('typing');
      if (!text && !count && !$('.cards', el).children.length) bubble.remove();
      if (count) updateSummary();
    },
  };
}
async function send(text) {
  text = text.trim();
  if (!text || state.busy) return;
  state.busy = true;
  $('#sendBtn').disabled = true;
  $('#chatInput').value = '';
  $('#chatInput').placeholder = "Tell Genie what you'd like…";
  $('.welcome .starter-grid')?.remove();
  updateChipVisibility();
  $$('.pcard .actions').forEach((a) => a.remove());
  addUser(text);
  const view = addAssistant();
  try {
    const res = await fetch('/api/genie/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: JSON.stringify({ message: text, conversation_id: state.conversationId }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `Error ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const type = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (type && data) handleEvent(view, type, JSON.parse(data));
      }
    }
  } catch (err) {
    view.appendText(`\n\n⚠️ ${err.message}`);
  } finally {
    view.finish();
    state.busy = false;
    $('#sendBtn').disabled = false;
    if (state.view === 'genie') $('#chatInput').focus();
  }
}
function handleEvent(view, type, d) {
  switch (type) {
    case 'meta':
      state.conversationId = d.conversation_id;
      localStorage.setItem('twiggy_convo', d.conversation_id);
      break;
    case 'text':
      view.appendText(d.delta);
      break;
    case 'tool_call':
      view.toolCall(d);
      break;
    case 'tool_result':
      view.toolResult(d);
      break;
    case 'cart':
      setCart(d.cart, true);
      break;
    case 'preview':
      view.preview(d.preview);
      break;
    case 'order':
      upsertOrder(d.order);
      break;
    case 'done': {
      const badge = $('#engineBadge');
      badge.title = `Last turn: ${d.latency_ms} ms · ${d.tool_calls} tool calls${d.usage?.providers?.length ? ` · via ${d.usage.providers.join(', ')}` : ''}${d.cost_usd ? ` · $${d.cost_usd}` : ''}`;
      const last = d.usage?.providers?.at(-1);
      if (last) badge.textContent = last === state.primary ? `${PROVIDER_LABEL[last]} · ${state.primaryModel}` : `${PROVIDER_LABEL[last] || 'AI'} · fallback`;
      break;
    }
  }
}
$('#chatForm').onsubmit = (e) => {
  e.preventDefault();
  send($('#chatInput').value);
};

// ---------- profile dialog ----------
function openProfile() {
  const f = $('#profileForm');
  $('input[name=name]', f).value = state.user.name || '';
  mountProfileFields($('.profile-fields', f), state.user);
  $('#mcpUrl').textContent = `${location.origin}/mcp`;
  $('#mcpToken').textContent = state.token;
  $('#profileError').textContent = '';
  $('#profileDialog').showModal();
}
$('#profileBtn').onclick = openProfile;
$('#locationBtn').onclick = openProfile;
$('#closeProfile').onclick = () => $('#profileDialog').close();
$('#cancelProfile').onclick = () => $('#profileDialog').close();
const copy = (text, what) => navigator.clipboard.writeText(text).then(() => toast(`${what} copied`), () => toast('Could not copy', true));
$('#copyToken').onclick = () => copy(state.token, 'Token');
$('#copyUrl').onclick = () => copy(`${location.origin}/mcp`, 'MCP URL');
$('#profileForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const { user } = await api('PUT', '/api/me', readProfile(e.target));
    state.user = user;
    renderUserBits();
    renderFilterChips();
    $('#profileDialog').close();
    toast('Profile saved', 'ok');
    await refreshCart();
    route();
  } catch (err) {
    $('#profileError').textContent = err.message;
  }
};

// ---------- boot ----------
(async function boot() {
  const [meta, health] = await Promise.all([api('GET', '/api/meta'), api('GET', '/api/health')]);
  state.meta = meta;
  const badge = $('#engineBadge');
  if (health.genie_engine === 'llm') {
    state.primary = (health.provider || '').toLowerCase();
    state.primaryModel = health.model;
    badge.textContent = `${health.provider || 'AI'} · ${health.model}`;
    if (health.fallbacks?.length) badge.title = `Falls back to ${health.fallbacks.join(', ')} when rate-limited`;
  } else {
    badge.textContent = 'Offline engine';
    badge.classList.add('offline');
  }
  if (state.token) {
    try {
      await showApp();
      return;
    } catch {
      /* fall through */
    }
  }
  showAuth();
})();
