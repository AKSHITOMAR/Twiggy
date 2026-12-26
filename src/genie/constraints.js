// Extract hard constraints a user states in chat ("no peanuts", "I'm vegetarian",
// "under 300"). Genie enforces these in code on top of the account profile, so a
// constraint said once in conversation can't be forgotten by the model.

const ALLERGEN_WORDS = [
  [/peanuts?|groundnuts?/, 'peanut'],
  [/dairy|milk|lactose/, 'dairy'],
  [/gluten|wheat/, 'gluten'],
  [/soy|soya/, 'soy'],
  [/eggs?/, 'egg'],
  [/shellfish|prawns?|shrimps?|crabs?/, 'shellfish'],
  [/tree[\s-]?nuts?|nuts|cashews?|almonds?/, 'tree_nut'],
];

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1, single: 1, couple: 2, dozen: 12 };
export const toNum = (s) => (s == null ? null : /^\d+$/.test(s) ? Number(s) : NUM_WORDS[String(s).toLowerCase()] ?? null);

export function extractConstraints(text) {
  const t = ` ${String(text || '').toLowerCase().replace(/[₹,]/g, ' ').replace(/\s+/g, ' ')} `;
  const out = { allergens: [] };

  for (const [re, a] of ALLERGEN_WORDS) {
    const w = re.source;
    const patterns = [
      new RegExp(`\\b(no|without|avoid|zero|not|skip)\\s+(any\\s+)?(${w})\\b`),
      new RegExp(`allerg(y|ic)\\s+(to\\s+)?(${w})`),
      new RegExp(`\\b(${w})[\\s-]*(free|allergy|allergic)\\b`),
      new RegExp(`\\bcan'?t (eat|have)\\s+(${w})\\b`),
    ];
    if (patterns.some((p) => p.test(t))) out.allergens.push(a);
  }

  const saysNonVeg = /\bnon[\s-]?veg/.test(t.replace(/\bno non[\s-]?veg\w*/g, ''));
  if (/\bjain\b/.test(t)) out.diet = 'jain';
  else if (/\beggetarian\b/.test(t)) out.diet = 'eggetarian';
  else if (!saysNonVeg && /\bvegetarian\b|\bvegan\b|\bpure veg\b|\bveg only\b|\bonly veg\b|\b(i am|i'm|im|we are|we're)\s+(a\s+)?veg\b|\bno (meat|chicken|non[\s-]?veg)\b/.test(t)) out.diet = 'veg';
  if (/\bvegan\b/.test(t)) out.allergens.push('dairy', 'egg');

  // Money cap: "under 300", "below ₹500", "budget 400", "max 250" (not minutes)
  const money = t.match(/\b(under|below|less than|within|max|maximum|upto|up to|budget( of)?|not more than|cheaper than)\s+(rs\.?\s*|inr\s*)?(\d{2,6})\b(?!\s*(min|mins|minutes|m\b|km|kms))/);
  if (money) out.max_total = Number(money[4]);

  const eta = t.match(/\b(\d{1,3})\s*(min|mins|minutes)\b/);
  if (eta) out.max_eta_minutes = Number(eta[1]);

  if (/\b(less|not too|not very|not) spicy\b|\bmild\b|\bno spice\b|\blight\b/.test(t)) out.max_spice = 2;
  else if (/\b(extra|very|super|really)\s+spicy\b|\bfiery\b/.test(t)) out.min_spice = 4;
  else if (/\bspicy\b|\bhot\b/.test(t)) out.min_spice = 3;

  out.allergens = [...new Set(out.allergens)];
  return out;
}

/** Merge new constraints into the session: allergens/diet only ever get stricter. */
export function mergeConstraints(prev = {}, next = {}) {
  const dietRank = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
  const merged = { ...prev };
  merged.allergens = [...new Set([...(prev.allergens || []), ...(next.allergens || [])])];
  if (next.diet && (!prev.diet || dietRank[next.diet] > dietRank[prev.diet])) merged.diet = next.diet;
  for (const k of ['max_total', 'max_eta_minutes', 'min_spice', 'max_spice']) if (next[k] !== undefined) merged[k] = next[k];
  return merged;
}

/** Profile used for safety checks: account profile made stricter by chat constraints. */
export function effectiveProfile(user, constraints = {}) {
  const dietRank = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
  const diet = constraints.diet && dietRank[constraints.diet] > dietRank[user.diet] ? constraints.diet : user.diet;
  return { ...user, diet, allergens: [...new Set([...user.allergens, ...(constraints.allergens || [])])] };
}

const YES = /^\s*(yes|yeah|yep|yup|ya|y|sure|ok|okay|confirm(ed)?|place (it|the order|order)|go ahead|do it|haan|ha|ji|proceed|order it|sounds good|perfect|correct|absolutely|definitely)\b/i;
const NEGATIVE = /\b(no|nope|not|don'?t|do not|wait|hold on|stop|cancel|change|instead|swap|remove|later|but|nahi|mat|ruko)\b/i;

/** Is this user message an explicit go-ahead? Used by the place_order gate. */
export function isAffirmative(text) {
  const s = String(text || '').trim();
  if (!YES.test(s)) return false;
  // "yes but change X" is not a clean confirmation
  const rest = s.replace(YES, '');
  return !NEGATIVE.test(rest);
}
