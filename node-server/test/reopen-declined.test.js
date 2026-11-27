// Moving a declined order back to Pending (declined -> pending).
// PGlite runs on one connection: these prove transaction behaviour and data,
// not multi-session PostgreSQL lock contention.
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { testDatabase } = require('../test-support/database');
const fixture = testDatabase();
require.cache[require.resolve('../utils/emailNotify')] = { exports: { sendNewOrderNotification: async () => null } };
process.env.WHATSAPP_NOTIFICATIONS_ENABLED = 'false';
process.env.ADMIN_PASSWORD = 'reopen-test-password';
process.env.SESSION_SECRET = 'reopen-test-secret-at-least-thirty-two-characters';
const orders = require('../models/orderModel');
const inventory = require('../models/inventoryModel');
const app = require('../app');
let server, base, cookie, serial = 0;

before(async () => {
  await fixture.schema();
  await fixture.query(`INSERT INTO menu_items(id,category_id,name,unit,min_qty,step_qty,stock_group_id)
    VALUES ('ro-fz','frozen','Reopen Frozen','1 piece',1,1,'ro-fz'),
           ('ro-fr','fried','Reopen Fried','1 piece',1,1,'ro-fz'),
           ('ro-c','fried','Reopen Cutlet','1 piece',1,1,'ro-c')`);
  await fixture.query(`INSERT INTO inventory(menu_item_id,selling_price,stock,available)
    VALUES ('ro-fz',15,10,true),('ro-fr',18,0,true),('ro-c',20,50,true)`);
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  const login = await fetch(`${base}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: process.env.ADMIN_PASSWORD }) });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];
});
after(async () => {
  server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await fixture.close();
});

function create(items) {
  const day = new Date(); day.setUTCDate(day.getUTCDate() + 2);
  return orders.createOrder({ orderMode: 'Pickup', items, customer: { name: `Reopen ${++serial}`, phone: '9876543210',
    address: 'Test', deliveryDate: day.toISOString().slice(0, 10), deliverySlot: '12-13' } });
}
const stockOf = async (id) => Number((await fixture.query('SELECT stock FROM inventory WHERE menu_item_id=$1', [id])).rows[0].stock);
const row = async (id) => (await fixture.query(`SELECT status,total,payment_status,stock_reserved,invoice_id,
  invoice_share_token,archived,created_at FROM orders WHERE id=$1`, [id])).rows[0];
const lines = async (id) => (await fixture.query(`SELECT menu_item_id,quantity,unit_price,subtotal
  FROM order_items WHERE order_id=$1 ORDER BY id`, [id])).rows;
const ledger = async (id) => (await fixture.query('SELECT stock_item_id,quantity FROM order_stock_deductions WHERE order_id=$1', [id])).rows
  .map((r) => ({ id: r.stock_item_id, qty: Number(r.quantity) }));
const revenue = async () => Number((await fixture.query('SELECT COALESCE(SUM(revenue),0) AS r FROM sales_summary')).rows[0].r);
const putStatus = (id, status) => fetch(`${base}/orders/${id}/status`, { method: 'PUT',
  headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ status }) });

test('a declined pending order moves back to Pending unchanged, without touching stock or sales', async () => {
  const order = await create([{ id: 'ro-c', qty: 3 }, { id: 'ro-fz', qty: 2 }]);
  await orders.updateOrderStatus(order.id, 'declined');
  const before = { order: await row(order.id), lines: await lines(order.id), stockC: await stockOf('ro-c'),
    stockFz: await stockOf('ro-fz'), revenue: await revenue() };

  const response = await putStatus(order.id, 'pending');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.data.status, 'pending');
  assert.equal(body.data.previousStatus, 'declined');

  const after = await row(order.id);
  assert.equal(after.status, 'pending');
  assert.equal(after.stock_reserved, false);
  for (const key of ['total', 'invoice_id', 'invoice_share_token', 'archived']) assert.deepEqual(after[key], before.order[key], key);
  assert.equal(new Date(after.created_at).getTime(), new Date(before.order.created_at).getTime(), 'order time is kept');
  assert.deepEqual(await lines(order.id), before.lines, 'same lines and saved prices');
  assert.equal(await stockOf('ro-c'), before.stockC);
  assert.equal(await stockOf('ro-fz'), before.stockFz);
  assert.equal(await revenue(), before.revenue);
  assert.deepEqual(await ledger(order.id), []);

  const listed = (await orders.getOrders()).find((o) => o.id === order.id);
  assert.equal(listed.status, 'pending', 'shows in the Pending list');
});

test('an accepted, paid, then declined order comes back unpaid and is deducted afresh on the next Accept', async () => {
  await fixture.query(`UPDATE inventory SET stock=10 WHERE menu_item_id='ro-fz'`);
  const order = await create([{ id: 'ro-fr', qty: 4 }, { id: 'ro-fz', qty: 3 }]);
  await orders.updateOrderStatus(order.id, 'accepted');
  assert.equal(await stockOf('ro-fz'), 3, 'fried and frozen share the ro-fz stock group');
  await orders.updatePaymentStatus(order.id, 'paid');
  await orders.updateOrderStatus(order.id, 'declined');
  assert.equal(await stockOf('ro-fz'), 10, 'decline put the recorded 7 back');
  assert.equal((await row(order.id)).payment_status, 'paid', 'decline itself keeps the flag (unchanged behaviour)');

  await orders.updateOrderStatus(order.id, 'pending');
  const reopened = await row(order.id);
  assert.equal(reopened.payment_status, 'unpaid', 'payment resets on reopen');
  assert.equal(await stockOf('ro-fz'), 10, 'reopening does not deduct');
  await assert.rejects(orders.updatePaymentStatus(order.id, 'paid'), (error) => error.code === 'INVALID_STATUS_TRANSITION',
    'a pending order still cannot be marked paid');

  await fixture.query(`UPDATE inventory SET stock=5 WHERE menu_item_id='ro-fz'`);
  await orders.updateOrderStatus(order.id, 'accepted');
  assert.equal(await stockOf('ro-fz'), 0, 'fresh deduction takes only what is on hand');
  assert.deepEqual(await ledger(order.id), [{ id: 'ro-fz', qty: 5 }]);
  await orders.updateOrderStatus(order.id, 'declined');
  assert.equal(await stockOf('ro-fz'), 5, 'a second decline restores only the second deduction');
});

test('a reopened order supports the normal pending features: shortage warning, edit and edited accept', async () => {
  await fixture.query(`UPDATE inventory SET stock=2 WHERE menu_item_id='ro-fz'`);
  const order = await create([{ id: 'ro-fz', qty: 6 }, { id: 'ro-c', qty: 2 }]);
  await orders.updateOrderStatus(order.id, 'declined');
  await orders.updateOrderStatus(order.id, 'pending');

  const listed = (await orders.getOrders()).find((o) => o.id === order.id);
  assert.deepEqual(listed.stock_shortages.map((s) => [s.stock_group_id, Number(s.shortage)]), [['ro-fz', 4]]);

  await inventory.updateInventory('ro-c', { price: 25 });
  const accepted = await orders.acceptEditedOrder(order.id, [{ id: 'ro-c', qty: 4 }]);
  assert.equal(accepted.status, 'accepted');
  assert.equal(Number(accepted.total), 80, 'kept line keeps its saved price; ro-fz omitted');
  assert.equal(await stockOf('ro-fz'), 2, 'omitted line not deducted');
  await inventory.updateInventory('ro-c', { price: 20 });
});

test('a reopened order can be declined again and reopened again', async () => {
  const order = await create([{ id: 'ro-c', qty: 1 }]);
  for (let round = 0; round < 2; round++) {
    await orders.updateOrderStatus(order.id, 'declined');
    await orders.updateOrderStatus(order.id, 'pending');
  }
  assert.equal((await row(order.id)).status, 'pending');
});

test('archived (cleared) declined orders cannot be reopened', async () => {
  const order = await create([{ id: 'ro-c', qty: 1 }]);
  await orders.updateOrderStatus(order.id, 'declined');
  await orders.archiveOrders([order.id]);
  const response = await putStatus(order.id, 'pending');
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.code, 'INVALID_STATUS_TRANSITION');
  assert.match(body.message, /Archived/);
  const after = await row(order.id);
  assert.equal(after.status, 'declined');
  assert.equal(after.archived, true);
});

test('only declined orders can move back to Pending; reopening needs staff sign-in', async () => {
  const accepted = await create([{ id: 'ro-c', qty: 1 }]);
  await orders.updateOrderStatus(accepted.id, 'accepted');
  assert.equal((await putStatus(accepted.id, 'pending')).status, 400);

  const completed = await create([{ id: 'ro-c', qty: 1 }]);
  await orders.updateOrderStatus(completed.id, 'accepted');
  await orders.updateOrderStatus(completed.id, 'completed');
  assert.equal((await putStatus(completed.id, 'pending')).status, 400);
  assert.equal((await row(completed.id)).status, 'completed');

  const declined = await create([{ id: 'ro-c', qty: 1 }]);
  await orders.updateOrderStatus(declined.id, 'declined');
  const anonymous = await fetch(`${base}/orders/${declined.id}/status`, { method: 'PUT',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'pending' }) });
  assert.equal(anonymous.status, 401);
  assert.equal((await row(declined.id)).status, 'declined');
});
