import { test } from "node:test";
import assert from "node:assert/strict";
import { deliveryTimeHasStarted, orderDeliveryDateKey } from "../src/lib/orderTiming.js";

// 27 Nov 2026, 17:23 IST
const now = new Date("2026-11-27T11:53:00Z");

test("delivery date is read as the same IST calendar day whatever the server timezone", () => {
  assert.equal(orderDeliveryDateKey("2026-11-27"), "2026-11-27");
  assert.equal(orderDeliveryDateKey("2026-11-27T00:00:00.000Z"), "2026-11-27"); // Render (UTC) midnight
  assert.equal(orderDeliveryDateKey("2026-11-26T18:30:00.000Z"), "2026-11-27"); // IST server midnight
  assert.equal(orderDeliveryDateKey(null), null);
  assert.equal(orderDeliveryDateKey("not a date"), null);
});

test("a slot counts as passed once it has started in IST", () => {
  assert.equal(deliveryTimeHasStarted("2026-11-27", "17-18", now), true, "5 PM slot started at 5:23 PM");
  assert.equal(deliveryTimeHasStarted("2026-11-27", "18-19", now), false, "6 PM slot is still ahead");
  assert.equal(deliveryTimeHasStarted("2026-11-26T18:30:00.000Z", "17-18", now), true);
  assert.equal(deliveryTimeHasStarted("2026-11-26", "20-21", now), true, "earlier day");
  assert.equal(deliveryTimeHasStarted("2026-11-28", "11-12", now), false, "later day");
});

test("orders without a date or slot never show the warning", () => {
  assert.equal(deliveryTimeHasStarted(null, "17-18", now), false);
  assert.equal(deliveryTimeHasStarted("2026-11-26", "", now), false);
  assert.equal(deliveryTimeHasStarted("2026-11-26", "bad", now), false);
});
