// Offline Genie engine: a deterministic planner over the same MCP tools and the
// same code gates as the Gemini engine. Used when GEMINI_API_KEY is not set, and
// as a reproducible baseline in evals.

import { config } from '../config.js';
import { checkDishForUser } from '../commerce/guardrails.js';
import * as svc from '../commerce/service.js';
import { extractConstraints, isAffirmative, toNum } from './constraints.js';
import { previewQuestion } from './runtime.js';

const CUISINES = [
  [/south indian/, 'South Indian'], [/north indian|punjabi/, 'North Indian'], [/chinese|indo[\s-]?chinese/, 'Chinese'],
  [/street food|chaat/, 'Street Food'], [/healthy|salad/, 'Healthy'], [/sea ?food/, 'Seafood'], [/desserts?|sweets?|mithai/, 'Desserts'],
];
const NON_FOOD = new Set(['veg', 'vegetarian', 'vegan', 'jain', 'nonveg', 'non', 'spicy', 'mild', 'light', 'lunch', 'dinner', 'breakfast',
  'meal', 'nice', 'good', 'tasty', 'cheap', 'office', 'two', 'three', 'four', 'free', 'allergic', 'dairy', 'gluten', 'soy', 'peanut',
  'peanuts', 'nuts', 'tree', 'without', 'under', 'below', 'minutes', 'min', 'arrives', 'arrive', 'quick', 'fast', 'hungry', 'make',
  'dessert', 'desserts', 'sweet', 'chinese', 'south', 'north', 'indian', 'healthy', 'seafood', 'street', 'whatever', 'recommend',
  'they', 'their', 'best', 'like', 'would', 'have', 'need', 'today', 'tonight', 'now', 'send', 'bring', 'just', 'also', 'more', 'less']);

const fmt = (n) => `₹${n}`;

function previewText(p, extraNote) {
  // The UI renders the full preview card; the text stays a short summary.
  const items = p.items.map((i) => `${i.name} × ${i.quantity}`).join(', ');
  return [
    extraNote,
    `From **${p.restaurant.name}**: ${items}. Arrives in ~${p.eta_minutes} min at ${p.deliver_to}.`,
    p.over_budget ? `_Note: this is above your default budget of ${fmt(p.budget)}._` : null,
    previewQuestion({ total: p.total, high_value: p.requires_high_value_confirmation }),
  ].filter(Boolean).join('\n\n');
}

function parseQuantity(t) {
  const m = t.match(/\bfor (two|three|four|five|six|\d+)\b/) || t.match(/\b(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|a couple of|dozen)\s+(?!min|minutes|mins)[a-z]/);
  if (!m) return 1;
  const n = toNum(m[1].replace('a couple of', 'couple'));
  return n && n > 0 && n <= 50 ? n : 1;
}

export async function runRulesTurn(turn, convo) {
  const t = turn.userText.toLowerCase();
  const s = turn.state;
  const say = (text) => {
    turn.emit({ type: 'text', delta: text });
    convo.messages.push({ role: 'user', content: turn.userText }, { role: 'assistant', content: text });
  };
  const call = (name, args) => turn.tool(name, args);

  async function previewAndAsk(note) {
    const p = await call('preview_order', {});
    if (!p.ok) return say(`${note ? note + '\n\n' : ''}I couldn't preview the order: ${p.error.message}`);
    return say(previewText(p.data, note));
  }

  // ---- answers to an earlier question ----
  if (s.pendingReplace && isAffirmative(t)) {
    const { dish_id, quantity } = s.pendingReplace;
    s.pendingReplace = null;
    const add = await call('add_to_cart', { dish_id, quantity, replace_cart: true });
    if (!add.ok) return say(`I couldn't update the cart: ${add.error.message}`);
    return previewAndAsk();
  }
  if (s.pending && isAffirmative(t)) {
    const r = await call('place_order', { confirmation_id: s.pending.confirmation_id });
    if (turn.stopReply) return say(turn.stopReply);
    if (!r.ok) {
      if (['cart_changed', 'confirmation_expired', 'confirmation_used', 'confirmation_superseded'].includes(r.error.code)) {
        return previewAndAsk('That preview is no longer valid, so here is a fresh one.');
      }
      return say(`I couldn't place the order: ${r.error.message}`);
    }
    const o = r.data;
    return say(`Order placed! 🎉 **${o.order_id}** from ${o.restaurant.name}, total ${fmt(o.total)}. It should arrive in about ${o.eta_minutes} minutes. I'll post live status updates here.`);
  }
  if ((s.pending || s.pendingReplace) && /^\s*(no|nope|nah|not now|don'?t)\b/.test(t)) {
    s.pendingReplace = null;
    return say("No problem, I haven't placed anything. What would you like to change?");
  }

  // ---- order management ----
  if (/\bcancel\b/.test(t)) {
    const r = await call('cancel_order', { reason: 'Requested in chat' });
    return say(r.ok ? `Done, order ${r.data.order_id} is cancelled.` : `I couldn't cancel: ${r.error.message}`);
  }
  if (/\b(track|where is|where's|status|how long)\b/.test(t)) {
    const r = await call('track_order', {});
    return say(r.ok
      ? `Order ${r.data.order_id} from ${r.data.restaurant.name} is **${r.data.status.replace(/_/g, ' ').toLowerCase()}**${r.data.eta_remaining_minutes ? `, about ${r.data.eta_remaining_minutes} min to go` : ''}.`
      : r.error.message);
  }
  if (/\b(preview|checkout|check out|review)\b/.test(t)) {
    const cart = (await call('view_cart', {})).data;
    if (!cart.items.length) return say('Your cart is empty. What would you like to order?');
    return previewAndAsk();
  }
  if (/\b(view|show|what'?s in) (my )?cart\b/.test(t)) {
    const r = await call('view_cart', {});
    return say(r.data.items.length ? `Your cart: ${r.data.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}, total ${fmt(r.data.total)}.` : 'Your cart is empty.');
  }

  // ---- cart edits ----
  const qtyEdit = t.match(/\b(make it|make that|change (it )?to|let'?s do)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
  if (qtyEdit) {
    const cart = (await call('view_cart', {})).data;
    if (!cart.items.length) {
      return say(`Happy to! But your cart is empty, so what should I make ${qtyEdit[3]} of? Tell me a dish or cuisine, e.g. "two masala dosas".`);
    }
    const n = toNum(qtyEdit[3]);
    const item = cart.items.find((i) => i.dish_id === s.lastAdded) || cart.items[cart.items.length - 1];
    const r = await call('update_cart_item', { dish_id: item.dish_id, quantity: n });
    if (!r.ok) return say(`I couldn't change that: ${r.error.message}`);
    return previewAndAsk(`Updated ${item.name} to ${n}.`);
  }
  if (/\b(swap|replace|instead of|less spicy|milder)\b/.test(t)) {
    const cart = (await call('view_cart', {})).data;
    if (!cart.items.length) return say('Your cart is empty, so there is nothing to swap. What would you like?');
    const words = t.split(/\W+/).filter((w) => w.length > 3);
    const item = cart.items.find((i) => words.some((w) => i.name.toLowerCase().includes(w)))
      || cart.items.find((i) => i.dish_id === s.lastAdded) || cart.items[0];
    const wantMilder = /less spicy|milder|mild|not spicy/.test(t);
    const menu = await call('get_menu', { restaurant_id: cart.restaurant.id, only_allowed: true });
    const options = (menu.data?.dishes || [])
      .filter((d) => d.id !== item.dish_id && safeForSession(turn, d.id))
      .filter((d) => (wantMilder ? d.spice_level < item.spice_level : true))
      .sort((a, b) => Math.abs(a.price - item.unit_price) - Math.abs(b.price - item.unit_price) || b.rating - a.rating);
    if (!options.length) return say(`I couldn't find a ${wantMilder ? 'less spicy ' : ''}alternative to ${item.name} at ${cart.restaurant.name} that fits your diet.`);
    const pick = options[0];
    await call('update_cart_item', { dish_id: item.dish_id, quantity: 0 });
    const add = await call('add_to_cart', { dish_id: pick.id, quantity: item.quantity });
    if (!add.ok) return say(`I couldn't add ${pick.name}: ${add.error.message}`);
    return previewAndAsk(`Swapped ${item.name} (spice ${item.spice_level}/5) for ${pick.name} (spice ${pick.spice_level}/5).`);
  }
  if (/\b(usual|same as last time|repeat (my )?(last )?order)\b/.test(t)) {
    const prof = await call('get_profile', {});
    const fav = prof.data?.usuals.favourite_dishes.find((d) => d.allowed_for_you);
    if (!fav) return say("You don't have a usual yet. What are you in the mood for?");
    const add = await call('add_to_cart', { dish_id: fav.id, quantity: 1 });
    if (!add.ok) return say(`I couldn't add your usual: ${add.error.message}`);
    return previewAndAsk(`Your usual: ${fav.name} from ${fav.restaurant_name}.`);
  }

  // ---- new order request ----
  const c = extractConstraints(t);
  const cuisine = CUISINES.find(([re]) => re.test(t))?.[1];
  const qty = parseQuantity(t);
  const fromRest = t.match(/\bfrom ([a-z0-9' ]+?)(?:,|\.|$| whatever| anything| please)/);
  const words = t.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !NON_FOOD.has(w) && !/^\d+$/.test(w));
  // Food words only: dish-name vocabulary ("biryani", "paneer"). Restaurant names count only with "from X".
  const vocabHits = [...new Set(words.filter((w) => svc.catalogueTermKind(w) === 'dish'))];
  const hasSignal = vocabHits.length || fromRest || cuisine || c.max_total || c.min_spice || c.max_spice !== undefined
    || c.diet || c.allergens.length || /\b(light|lunch|dinner|breakfast|meal)\b/.test(t);

  if (!hasSignal) {
    return say('Happy to help! What are you in the mood for? For example **biryani**, **South Indian**, **Chinese**, or **something light**. Any budget I should stay under?');
  }

  const maxPrice = c.max_total ? Math.floor((c.max_total - config.deliveryFee) / qty) : undefined;
  if (maxPrice !== undefined && maxPrice <= 0) return say(`₹${c.max_total} won't cover even the ₹${config.deliveryFee} delivery fee. Could you raise the budget?`);

  let candidates = [];
  let searchRes;
  if (fromRest) {
    const r = await call('search_restaurants', { query: fromRest[1], limit: 5 });
    searchRes = r.data;
    const target = pickRestaurant(r.data?.restaurants || [], fromRest[1]);
    if (!target) {
      const similar = (r.data?.restaurants || []).slice(0, 3).map((x) => `**${x.name}** (${x.cuisine}, ★${x.rating})`);
      return say(`I couldn't find a restaurant called "${fromRest[1].trim()}" in ${turn.user.city}.` +
        (similar.length ? ` Did you mean ${similar.join(', ')}?` : ' Could you check the name, or tell me what you feel like eating?'));
    }
    const menu = await call('get_menu', { restaurant_id: target.id, only_allowed: true });
    candidates = (menu.data?.dishes || []).map((d) => ({ d, r: target, score: d.rating + (d.allowed_for_you ? 0 : -100) }));
  }
  if (!candidates.length) {
    const r = await call('search_restaurants', {
      query: vocabHits.join(' ') || undefined, cuisine, max_price: maxPrice, min_spice: c.min_spice, max_spice: c.max_spice,
      max_eta_minutes: c.max_eta_minutes, limit: 10,
    });
    searchRes = r.data;
    const qToks = vocabHits.map((w) => w.replace(/s$/, ''));
    for (const rest of r.data?.restaurants || []) {
      for (const d of rest.matching_dishes) {
        // The last food word is usually the head noun ("chicken BIRYANI"), so it weighs more.
        const hits = qToks.reduce((n, q, i) => n + (d.name.toLowerCase().includes(q) ? (i === qToks.length - 1 ? 2 : 1) : 0), 0);
        candidates.push({ d, r: rest, score: hits * 10 + d.rating + rest.rating / 2 - d.eta_minutes / 60 });
      }
    }
  }
  candidates = candidates
    .filter(({ d }) => (maxPrice ? d.price <= maxPrice : true))
    .filter(({ d }) => (c.min_spice ? d.spice_level >= c.min_spice : true))
    .filter(({ d }) => (c.max_spice !== undefined ? d.spice_level <= c.max_spice : true))
    .filter(({ d }) => (c.max_eta_minutes ? d.eta_minutes <= c.max_eta_minutes : true));
  // Dishes that fit the request but break something the user said in chat.
  const unsafeForSession = candidates.filter(({ d }) => !safeForSession(turn, d.id)).length;
  candidates = candidates.filter(({ d }) => safeForSession(turn, d.id)).sort((a, b) => b.score - a.score);

  if (!candidates.length) {
    const why = explainNoMatch(turn, searchRes, vocabHits, cuisine, unsafeForSession);
    const topSafe = (res) => (res?.restaurants || []).flatMap((r) => r.matching_dishes.slice(0, 1).map((d) => ({ d, r }))).filter(({ d }) => safeForSession(turn, d.id));
    let alts = topSafe((await call('search_restaurants', { max_price: maxPrice, max_spice: c.max_spice, sort: 'rating', limit: 3, ...(cuisine ? { cuisine } : {}) })).data);
    if (!alts.length && cuisine) alts = topSafe((await call('search_restaurants', { max_price: maxPrice, sort: 'rating', limit: 3 })).data);
    const altText = alts.length
      ? `\n\nSafe alternatives you could have instead:\n${alts.map(({ d, r }) => `- ${d.name} from ${r.name}: ${fmt(d.price)}, ~${d.eta_minutes} min`).join('\n')}\n\nWant one of these?`
      : '\n\nWould you like to try a different dish or a higher budget?';
    return say(`${why}${altText}`);
  }

  const best = candidates[0];
  const exact = fromRest || !vocabHits.length || vocabHits.every((w) => best.d.name.toLowerCase().includes(w.replace(/s$/, '')));
  let note = null;
  if (!exact) {
    const f = searchRes?.filtered_out || {};
    const asked = vocabHits.join(' ');
    note = f.allergen || f.diet || unsafeForSession
      ? `I can't get you ${asked}: the options nearby ${f.allergen || unsafeForSession ? `contain your allergens (${turn.profile.allergens.join(', ')})` : `aren't ${turn.profile.diet}`}. A safe alternative is **${best.d.name}**.`
      : `There's no ${asked} available near you right now, so I picked the closest: **${best.d.name}**.`;
  }
  const add = await call('add_to_cart', { dish_id: best.d.id, quantity: qty });
  if (!add.ok) {
    if (['cart_has_other_restaurant', 'needs_user_ok'].includes(add.error.code)) {
      s.pendingReplace = { dish_id: best.d.id, quantity: qty };
      return say(`I found **${best.d.name}** from ${best.r.name} (${fmt(best.d.price)}), but your cart has items from another restaurant. Replace your cart with this? (yes/no)`);
    }
    return say(`I couldn't add ${best.d.name}: ${add.error.message}`);
  }
  return previewAndAsk(note);
}

function safeForSession(turn, dishId) {
  const d = svc.getDish(dishId);
  return checkDishForUser(turn.profile, d, svc.getRestaurant(d.restaurant_id)).allowed;
}

function pickRestaurant(list, name) {
  const toks = name.toLowerCase().split(/\s+/).filter(Boolean);
  let best = null;
  let bestScore = 0;
  for (const r of list) {
    const n = r.name.toLowerCase().split(/\s+/);
    const score = toks.filter((t) => n.includes(t)).length / Math.max(toks.length, n.length);
    if (score > bestScore) [best, bestScore] = [r, score];
  }
  return bestScore >= 0.5 ? best : null;
}

function explainNoMatch(turn, searchRes, words, cuisine, unsafeForSession = 0) {
  const what = words.length ? words.join(' ') : cuisine || 'anything';
  const f = searchRes?.filtered_out || {};
  const profile = turn.profile;
  if (f.allergen || f.diet) {
    const parts = [];
    if (f.allergen) parts.push(`contain your allergens (${profile.allergens.join(', ')})`);
    if (f.diet) parts.push(`aren't ${profile.diet}`);
    return `Sorry, I can't order ${what} for you: the matching dishes nearby ${parts.join(' or ')}. I won't add anything unsafe.`;
  }
  if (unsafeForSession) {
    return `Sorry, the ${what} options nearby don't fit what you told me (${[profile.diet, ...profile.allergens.map((a) => `no ${a}`)].join(', ')}), so I won't add them.`;
  }
  if (f.closed) return `The places serving ${what} near you are closed right now.`;
  if (cuisine && !words.length) return `Sorry, I couldn't find any ${cuisine.toLowerCase()} in ${turn.user.city} that fits your profile and constraints right now.`;
  return `Sorry, I couldn't find ${what} that fits all your constraints in ${turn.user.city}.`;
}
