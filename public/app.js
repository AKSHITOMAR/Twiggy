// Genie web app: vanilla JS, no build step.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const STEP_LABELS = { PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Cooking', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Delivered' };
const STATUS_ICON = { PLACED: '🧾', ACCEPTED: '👨‍🍳', PREPARING: '🔥', OUT_FOR_DELIVERY: '🛵', DELIVERED: '✅', CANCELLED: '✖️' };
const CUISINE_ICON = { Biryani: '🍛', Chinese: '🥡', Desserts: '🍨', Healthy: '🥗', 'North Indian': '🫓', Seafood: '🦐', 'South Indian': '🥞', 'Street Food': '🌮' };
const PROVIDER_LABEL = { gemini: 'Gemini', groq: 'Groq', grok: 'Grok' };
const DIET_LABEL = { veg: 'Vegetarian', jain: 'Jain', eggetarian: 'Eggetarian', nonveg: 'Non-veg' };

const STARTERS = [
  { em: '🌶️', title: 'Something spicy', sub: 'under ₹300, in 30 minutes', text: 'Something spicy under ₹300 that arrives in 30 minutes' },
  { em: '🍛', title: 'Biryani for two', sub: 'a filling dinner to share', text: 'Biryani for two' },
  { em: '🥗', title: 'A light lunch', sub: 'nothing too spicy', text: 'A light lunch, nothing too spicy' },
  { em: '🍨', title: 'Something sweet', sub: 'a dessert under ₹150', text: 'A dessert under ₹150' },
];
const CHIPS = ['Make it two', 'Something less spicy', 'Show my cart', 'Where is my order?', 'Get me my usual'];

const ICON = {
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
  chev: '<svg viewBox="0 0 24 24" class="chev"><path d="m9 6 6 6-6 6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>',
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
  if (!res.ok) throw new Error(json.message || `Request failed (${res.status})`);
  return json;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupee = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const prettyStatus = (s) => (s === 'OUT_FOR_DELIVERY' ? 'On the way' : s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const cuisineIcon = (c) => CUISINE_ICON[c] || '🍽️';
const vegClass = (v) => (v === 'veg' ? '' : v === 'egg' ? 'egg' : 'nonveg');

function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = `toast${err ? ' err' : ''}`;
  t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 3200);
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
  login: ['Welcome back', 'Log in to keep ordering with Genie.'],
  signup: ['Create your account', 'Tell us how you eat. Genie will never suggest anything that breaks these rules.'],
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
  showAuth();
}
$('#logoutBtn').onclick = logout;

// ---------- app ----------
async function showApp() {
  const me = await api('GET', '/api/me');
  state.user = me.user;
  state.usuals = me.usuals;
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  renderUserBits();
  $('#messages').innerHTML = '';
  await restoreConversation();
  refreshCart();
  loadOrders();
  connectOrderStream();
  $('#chatInput').focus();
}

function renderUserBits() {
  const u = state.user;
  const name = u.name || u.email.split('@')[0];
  $('#userName').textContent = name;
  $('#avatar').textContent = name.trim().slice(0, 1).toUpperCase();
  const pills = [
    `<button class="pill" data-open-profile>${u.diet === 'veg' || u.diet === 'jain' ? '🟢' : u.diet === 'eggetarian' ? '🟡' : '🍗'} ${DIET_LABEL[u.diet]}</button>`,
    u.allergens.length
      ? `<button class="pill alert" data-open-profile>No ${esc(u.allergens.join(', ').replace(/_/g, ' '))}</button>`
      : `<button class="pill" data-open-profile>No allergies</button>`,
    `<button class="pill" data-open-profile>${rupee(u.budget)} budget</button>`,
    `<button class="pill" data-open-profile>📍 ${esc(u.city)}</button>`,
  ];
  $('#profileLine').innerHTML = pills.join('');
  $$('[data-open-profile]').forEach((b) => (b.onclick = openProfile));

  const chips = [...CHIPS];
  const fav = state.usuals?.favourite_restaurants?.[0];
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
  scrollDown();
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late-night cravings' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
function greet() {
  const name = state.user.name ? `, ${state.user.name.split(' ')[0]}` : '';
  const el = document.createElement('div');
  el.className = 'welcome';
  el.innerHTML = `
    <div class="bot-avatar big-mark"></div>
    <h2>${greeting()}${esc(name)}</h2>
    <p>Tell me what you feel like eating, plus any limits on budget, time or spice. I'll check your diet and allergies, show you the bill, and order only when you say <b>yes</b>.</p>
    <div class="starter-grid">
      ${STARTERS.map((s, i) => `<button class="starter" data-i="${i}"><span class="em">${s.em}</span><span><b>${s.title}</b><small>${s.sub}</small></span></button>`).join('')}
    </div>`;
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

// ---------- chat rendering ----------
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
    $('.lbl', trace).textContent = running
      ? `Working… ${count} tool call${count === 1 ? '' : 's'}`
      : `Used ${count} tool${count === 1 ? '' : 's'}${totalMs ? ` · ${totalMs} ms` : ''}`;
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
      card.className = 'card preview';
      card.innerHTML = `
        <div class="card-head">
          <div><small>Ready to order</small><b>${esc(p.restaurant.name)}</b></div>
          <span class="eta-chip">${ICON.clock}~${p.eta_minutes} min</span>
        </div>
        <div class="card-body">
          ${p.items.map((i) => `<div class="line"><span><span class="qty-x">${i.quantity}×</span>${esc(i.name)}</span><span>${rupee(i.line_total)}</span></div>`).join('')}
          <div class="line sub"><span>Delivery fee</span><span>${rupee(p.delivery_fee)}</span></div>
          <div class="line total"><span>Total</span><span>${rupee(p.total)}</span></div>
          <div class="addr">${ICON.pin}<span>${esc(p.deliver_to)}</span></div>
          ${p.requires_high_value_confirmation ? `<div class="warn">This is above ₹2,000, so Genie will ask you to confirm twice.</div>` : ''}
          ${p.over_budget ? `<div class="warn">This is above your usual budget of ${rupee(p.budget)}.</div>` : ''}
        </div>
        ${historical ? '' : `<div class="actions"><button class="btn primary yes">Place order · ${rupee(p.total)}</button><button class="btn ghost no">Change</button></div>`}`;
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
  $('#chatInput').placeholder = 'What are you craving? e.g. biryani for two under ₹600';
  $('.welcome .starter-grid')?.remove();
  updateChipVisibility();
  // Older preview buttons go stale once the conversation moves on.
  $$('.card.preview .actions').forEach((a) => a.remove());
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
    $('#chatInput').focus();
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
      renderCart(d.cart, true);
      break;
    case 'preview':
      view.preview(d.preview);
      break;
    case 'order':
      upsertOrder(d.order);
      break;
    case 'done':
      $('#engineBadge').title = `Last turn: ${d.latency_ms} ms · ${d.tool_calls} tool calls${d.usage?.providers?.length ? ` · via ${d.usage.providers.join(', ')}` : ''}${d.cost_usd ? ` · $${d.cost_usd}` : ''}`;
      if (d.usage?.providers?.length) {
        const last = d.usage.providers.at(-1);
        $('#engineBadge').textContent = last === state.primary ? `${PROVIDER_LABEL[last]} · ${state.primaryModel}` : `${PROVIDER_LABEL[last] || 'AI'} · fallback`;
      }
      break;
  }
}

$('#chatForm').onsubmit = (e) => {
  e.preventDefault();
  send($('#chatInput').value);
};

// ---------- cart panel ----------
async function refreshCart() {
  renderCart(await api('GET', '/api/cart'));
}
function renderCart(cart, flash = false) {
  const el = $('#cart');
  const n = cart.items.reduce((s, i) => s + i.quantity, 0);
  $('#cartCount').textContent = n;
  $('#cartCount').classList.toggle('hidden', !n);
  $('#clearCartBtn').classList.toggle('hidden', !n);
  if (!cart.items.length) {
    el.innerHTML = `<div class="empty"><span class="em">🛍️</span><b>Your cart is empty</b>Ask Genie for something tasty and it will show up here.</div>`;
    return;
  }
  const r = cart.restaurant;
  el.innerHTML = `
    <div class="rest-row">
      <span class="rest-icon">${cuisineIcon(r.cuisine)}</span>
      <div><b>${esc(r.name)}</b><small>${r.cuisine ? esc(r.cuisine) : ''}${r.is_open ? '' : ' · <span class="closed">Closed now</span>'}</small></div>
    </div>
    ${cart.items.map((i) => `
      <div class="cart-item">
        <span class="vmark ${vegClass(i.veg_type)}" title="${esc(i.veg_type)}"></span>
        <div class="nm">${esc(i.name)}</div>
        <div class="stepper">
          <button data-dish="${i.dish_id}" data-q="${i.quantity - 1}" aria-label="Remove one">−</button>
          <span>${i.quantity}</span>
          <button data-dish="${i.dish_id}" data-q="${i.quantity + 1}" aria-label="Add one">+</button>
        </div>
        <div class="sub">${rupee(i.unit_price)} · spice ${i.spice_level}/5${i.allergens.length ? ` · ${esc(i.allergens.join(', ').replace(/_/g, ' '))}` : ''}</div>
        <div class="price">${rupee(i.line_total)}</div>
      </div>`).join('')}
    <div class="bill">
      <div class="line sub"><span>Item total</span><span>${rupee(cart.subtotal)}</span></div>
      <div class="line sub"><span>Delivery fee</span><span>${rupee(cart.delivery_fee)}</span></div>
      <div class="line total"><span>To pay</span><span>${rupee(cart.total)}</span></div>
      ${cart.eta_minutes ? `<div class="eta-line">${ICON.clock}Arrives in about ${cart.eta_minutes} min</div>` : ''}
      ${cart.warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
    </div>
    <button class="btn primary block lg" id="checkoutBtn">Review order with Genie</button>`;
  if (flash) el.classList.remove('flash'), void el.offsetWidth, el.classList.add('flash');
  for (const b of $$('.stepper button', el)) {
    b.onclick = async () => {
      try {
        renderCart(await api('PATCH', `/api/cart/items/${b.dataset.dish}`, { quantity: Number(b.dataset.q) }), true);
      } catch (err) {
        toast(err.message, true);
      }
    };
  }
  $('#checkoutBtn').onclick = () => {
    closeSide();
    send('Show me the order preview');
  };
}
$('#clearCartBtn').onclick = async () => {
  try {
    renderCart(await api('DELETE', '/api/cart'), true);
    toast('Cart cleared');
  } catch (err) {
    toast(err.message, true);
  }
};

// ---------- orders ----------
async function loadOrders() {
  const { orders } = await api('GET', '/api/orders');
  state.orders = new Map(orders.map((o) => [o.order_id, o]));
  renderOrders();
}
function upsertOrder(o, fromStream = false) {
  const prev = state.orders.get(o.order_id);
  state.orders.set(o.order_id, o);
  renderOrders();
  if (fromStream && prev && prev.status !== o.status) {
    addNote(`<span>${STATUS_ICON[o.status] || '📦'}</span><span>Order from <b>${esc(o.restaurant.name)}</b> is now <span class="status-pill ${o.status.toLowerCase()}">${prettyStatus(o.status)}</span></span>`);
  }
}
function renderOrders() {
  const list = [...state.orders.values()].sort((a, b) => b.placed_at.localeCompare(a.placed_at)).slice(0, 6);
  const el = $('#orders');
  if (!list.length) {
    el.innerHTML = `<div class="empty"><span class="em">🛵</span><b>No orders yet</b>Your orders and live status will appear here.</div>`;
    return;
  }
  el.innerHTML = list.map((o) => {
    const idx = STEPS.indexOf(o.status);
    const cancelled = o.status === 'CANCELLED';
    const finished = cancelled || o.status === 'DELIVERED';
    const tracker = cancelled
      ? ''
      : `<div class="tracker">${STEPS.map((s, i) => {
          const cls = o.status === 'DELIVERED' || i < idx ? 'done' : i === idx ? 'now' : '';
          return `<div class="st ${cls}"><span class="dot"></span>${STEP_LABELS[s]}</div>`;
        }).join('')}</div>`;
    return `<div class="order ${cancelled ? 'cancelled' : finished ? '' : 'active'}">
      <div class="top">
        <div><b>${cuisineIcon(o.restaurant.cuisine)} ${esc(o.restaurant.name)}</b><small>${esc(o.order_id)}</small></div>
        <span class="amt">${rupee(o.total)}</span>
      </div>
      <div class="items">${o.items.map((i) => `${i.quantity}× ${esc(i.name)}`).join(', ')}</div>
      <div class="status-row">
        <span class="status-pill ${o.status.toLowerCase()}">${STATUS_ICON[o.status] || ''} ${prettyStatus(o.status)}</span>
        ${finished ? '' : `<span class="eta-big"><b>${o.eta_remaining_minutes}</b> min left</span>`}
      </div>
      ${tracker}
      ${o.cancellable ? `<div class="foot"><button class="link danger" data-cancel="${o.order_id}">Cancel order</button></div>` : ''}
    </div>`;
  }).join('');
  for (const b of $$('[data-cancel]', el)) {
    b.onclick = async () => {
      if (!confirm('Cancel this order?')) return;
      try {
        upsertOrder(await api('POST', `/api/orders/${b.dataset.cancel}/cancel`, { reason: 'Cancelled from order panel' }), true);
        toast('Order cancelled');
      } catch (err) {
        toast(err.message, true);
      }
    };
  }
}
function connectOrderStream() {
  state.orderStream?.close();
  const es = new EventSource(`/api/orders-stream?token=${encodeURIComponent(state.token)}`);
  es.addEventListener('order', (e) => upsertOrder(JSON.parse(e.data), true));
  state.orderStream = es;
}
// Keep "minutes left" fresh.
setInterval(() => state.user && state.orders.size && loadOrders().catch(() => {}), 30000);

// ---------- mobile drawer ----------
function closeSide() {
  $('#side').classList.remove('open');
  $('#sideBackdrop').classList.remove('open');
}
$('#cartToggle').onclick = () => {
  $('#side').classList.add('open');
  $('#sideBackdrop').classList.add('open');
};
$('#sideBackdrop').onclick = closeSide;
$('#sideClose').onclick = closeSide;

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
    refreshCart();
    $('#profileDialog').close();
    toast('Profile saved');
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
  }
  else (badge.textContent = 'Offline engine'), badge.classList.add('offline');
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
