// Run with: npm --prefix backend-node test   (no database, no email service: Brevo's address is answered here)
// Order emails: the product picture must be a full web address, because mail apps cannot open "/catalog/...".
process.env.BREVO_API_KEY = 'stub-key';
process.env.BREVO_SENDER_EMAIL = 'hello@example.com';
process.env.BREVO_SENDER_NAME = 'Chikit';
process.env.FRONTEND_URL = 'https://shop.example.com/';
import test from 'node:test';
import assert from 'node:assert/strict';

const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.brevo.com')) { sent.push(JSON.parse(opts.body)); return new Response('{"messageId":"x"}', { status: 201 }); }
    return realFetch(url, opts);
};
test.after(() => { globalThis.fetch = realFetch; });

const { handleOrderEvent } = await import('../src/services/brevoService.js');
const { getPool } = await import('../src/lib/db.js');
test.after(async () => { await getPool().end(); });

const order = (image) => ({ id: 'order-1700000000000-abcdef', email: 'asha@example.com', status: 'placed', payment: 'cod', paymentStatus: 'cod', subtotal: 499, discountAmount: 0, deliveryFee: 49, total: 548, createdAt: '2026-12-14T10:00:00.000Z', shipping: { name: 'Asha Rao', phone: '9876543210', address: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' }, items: [{ title: 'Juice', quantity: 1, price: 499, image }] });
const picture = async (image) => {
    sent.length = 0;
    await handleOrderEvent(order(image), 'placed');
    assert.equal(sent.length, 1);
    return sent[0].htmlContent.match(/<img src="([^"]*)"/)?.[1] ?? null;
};

test('a stored picture path becomes a full address in the order email', async () => {
    assert.equal(await picture('/catalog/products/aloe-1.webp'), 'https://shop.example.com/catalog/products/aloe-1.webp');
    assert.equal(await picture('/uploads/photo.webp'), 'https://shop.example.com/uploads/photo.webp');
});

test('a picture that already is a full address is left as it is', async () => {
    assert.equal(await picture('https://cdn.example.com/a.webp'), 'https://cdn.example.com/a.webp');
    assert.equal(await picture('//cdn.example.com/a.webp'), '//cdn.example.com/a.webp');
});

test('no picture, or a path that is not an address, gives the plain box instead of a broken image', async () => {
    assert.equal(await picture(''), null);
    assert.equal(await picture('aloe-1.webp'), null);
});
