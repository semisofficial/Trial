import { indiaCalendarDateKey } from "./dateTime.js";

function minutesInIndia(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return Number(parts.hour) * 60 + Number(parts.minute);
}

/* The order's delivery date as YYYY-MM-DD. The API sends a DATE column either
   as plain text or as an ISO instant at midnight of the server's timezone
   (UTC on Render, IST locally); reading that instant in IST gives the same
   calendar day in both cases. */
export function orderDeliveryDateKey(deliveryDate) {
  if (!deliveryDate) return null;
  const text = String(deliveryDate);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const instant = new Date(text);
  return Number.isNaN(instant.getTime()) ? null : indiaCalendarDateKey(instant);
}

/* True once the requested delivery slot has started in IST (the same rule
   checkout uses: a started slot is no longer available). Orders without a
   date or slot never report as passed. */
export function deliveryTimeHasStarted(deliveryDate, deliverySlot, now = new Date()) {
  const date = orderDeliveryDateKey(deliveryDate);
  const startHour = Number(String(deliverySlot || "").split("-")[0]);
  if (!date || !deliverySlot || !Number.isInteger(startHour)) return false;
  const today = indiaCalendarDateKey(now);
  if (date !== today) return date < today;
  return startHour * 60 <= minutesInIndia(now);
}
