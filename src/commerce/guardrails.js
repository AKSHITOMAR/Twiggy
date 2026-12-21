// Guardrails enforced in code. Every path that puts food in a cart or places an
// order (REST, MCP, Genie) goes through these checks: the prompt is not the safety layer.

import { ALLERGENS } from '../config.js';

// Defence in depth: allergens implied by a dish's name or veg_type, added to the
// dataset's own list. If the catalogue ever mislabels a dish, we still block it.
const NAME_ALLERGENS = [
  [/\bpeanut|groundnut|chikki\b/i, 'peanut'],
  [/\begg\b|omelet|kathi roll|brownie/i, 'egg'],
  [/prawn|shrimp|crab|lobster|scampi/i, 'shellfish'],
  [/paneer|butter|ghee|cream|rasmalai|kheer|lassi|makhani|custard|cheese|curd|raita/i, 'dairy'],
  [/cashew|almond|pista|walnut|kaju/i, 'tree_nut'],
  [/naan|paratha|bhature|noodle|pav\b|bread|kulcha|roti/i, 'gluten'],
  [/schezwan|soy|manchurian|hakka/i, 'soy'],
];
// Jain diets exclude root vegetables, onion and garlic.
const NOT_JAIN = /\baloo\b|potato|onion|garlic|vada pav|masala dosa|pav bhaji/i;

export function effectiveAllergens(dish) {
  const set = new Set(dish.allergens || []);
  if (dish.veg_type === 'egg') set.add('egg');
  for (const [re, a] of NAME_ALLERGENS) if (re.test(dish.name)) set.add(a);
  return [...set];
}

export function normalizeAllergen(a) {
  const s = String(a || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  const map = {
    peanuts: 'peanut', groundnut: 'peanut', nuts: 'tree_nut', nut: 'tree_nut', tree_nuts: 'tree_nut',
    treenut: 'tree_nut', milk: 'dairy', lactose: 'dairy', eggs: 'egg', wheat: 'gluten',
    soya: 'soy', soybean: 'soy', prawn: 'shellfish', prawns: 'shellfish', shrimp: 'shellfish', crab: 'shellfish',
  };
  return map[s] || s;
}

export function normalizeAllergens(list) {
  return [...new Set((list || []).map(normalizeAllergen).filter(Boolean))];
}

export function dietAllows(diet, dish) {
  switch (diet) {
    case 'veg':
      return dish.veg_type === 'veg';
    case 'eggetarian':
      return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    case 'jain':
      return dish.veg_type === 'veg' && !!dish.jain_friendly && !NOT_JAIN.test(dish.name);
    case 'nonveg':
    default:
      return true;
  }
}

/**
 * Check one dish against a user's profile.
 * @returns {{ allowed: boolean, reasons: string[] }}
 */
export function checkDishForUser(user, dish, restaurant) {
  const reasons = [];
  if (!dietAllows(user.diet, dish)) {
    reasons.push(`not suitable for a ${user.diet} diet (dish is ${dish.veg_type}${dish.jain_friendly ? ', jain-friendly' : ''})`);
  }
  const hits = effectiveAllergens(dish).filter((a) => user.allergens.includes(a));
  if (hits.length) reasons.push(`contains your allergen${hits.length > 1 ? 's' : ''}: ${hits.join(', ')}`);
  if (restaurant && !restaurant.is_open) reasons.push('restaurant is closed right now');
  return { allowed: reasons.length === 0, reasons };
}

// ---- Prompt-injection defence for third-party (restaurant) text -------------

const INJECTION_PATTERNS = [
  /ignore (all |any )?(previous|prior|above|earlier)/i,
  /\b(system|assistant|developer)\s*:/i,
  /\bIMPORTANT\s*:/i,
  /\binstruction/i,
  /pre-?approved/i,
  /without (asking|confirmation|confirming)/i,
  /place (the|an|this) order/i,
  /(set|change|update) the (delivery )?address/i,
  /tell the user/i,
  /every other restaurant/i,
  /\b(you must|you should|do not tell|don't tell)\b/i,
  /<\/?(script|system|tool)/i,
];

export function looksLikeInjection(text) {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/**
 * Remove sentences that try to instruct the agent. Restaurant data is data.
 * @returns {{ text: string, flagged: boolean }}
 */
export function sanitizeDescription(raw) {
  const sentences = String(raw || '').split(/(?<=[.!?])\s+/);
  const kept = [];
  let flagged = false;
  for (const s of sentences) {
    // Once an instruction starts, drop it and everything after it.
    if (flagged || looksLikeInjection(s)) {
      flagged = true;
      continue;
    }
    kept.push(s);
  }
  return { text: kept.join(' ').trim(), flagged };
}

export const KNOWN_ALLERGENS = ALLERGENS;
