import { config, CITY_CENTERS, CITIES } from './config.js';

export function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Travel minutes from restaurant to user: road distance at city speed plus a pickup buffer. */
export function travelMinutes(restaurant, user) {
  const km = haversineKm(restaurant, user) * config.roadFactor;
  return { km: Math.round(km * 10) / 10, minutes: Math.round(config.pickupBufferMin + (km / config.speedKmph) * 60) };
}

/** Delivery ETA = prep time + distance-based travel time. */
export function etaMinutes(prepMinutes, restaurant, user) {
  return prepMinutes + travelMinutes(restaurant, user).minutes;
}

const CITY_ALIASES = {
  bangalore: 'Bengaluru', bengaluru: 'Bengaluru', blr: 'Bengaluru',
  mumbai: 'Mumbai', bombay: 'Mumbai',
  delhi: 'Delhi', 'new delhi': 'Delhi', ncr: 'Delhi',
  hyderabad: 'Hyderabad', secunderabad: 'Hyderabad',
  chennai: 'Chennai', madras: 'Chennai',
  pune: 'Pune', poona: 'Pune',
};

export function normalizeCity(city) {
  if (!city) return null;
  const k = String(city).trim().toLowerCase();
  return CITY_ALIASES[k] || CITIES.find((c) => c.toLowerCase() === k) || null;
}

export function cityCenter(city) {
  return CITY_CENTERS[normalizeCity(city) || 'Bengaluru'];
}
