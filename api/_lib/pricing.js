export const SOUTH_INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Karnataka",
  "Kerala",
  "Lakshadweep",
  "Puducherry",
  "Tamil Nadu",
  "Telangana"
];

export function shippingFor(state) {
  if (state === "Tamil Nadu") {
    return 0;
  }
  if (state === "Overseas (Outside India)") {
    return 0;
  }
  if (SOUTH_INDIAN_STATES.includes(state)) {
    return 60;
  }
  return 100;
}

export function parseAmount(v) {
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : 0;
  }
  if (!v) return 0;
  const cleaned = String(v).replace(/[^0-9.]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}
