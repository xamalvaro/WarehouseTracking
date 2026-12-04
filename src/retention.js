// Shipped boxes (and their photos) are deleted this many days after the shipped date.
export const RETENTION_DAYS = 60;

// Pure function: which of these boxes are past the retention window?
// Only boxes marked shipped with a valid shipped date can expire. Anything else is kept.
export function pickExpired(boxes, nowMs = Date.now(), days = RETENTION_DAYS) {
  const cut = nowMs - days * 86400000;
  return boxes.filter(b => b && b.status === "shipped" && typeof b.shippedAt === "string" && b.shippedAt
    && Number.isFinite(Date.parse(b.shippedAt)) && Date.parse(b.shippedAt) < cut);
}
