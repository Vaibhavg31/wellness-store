import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidEmail as shopSideEmail, trimLeadingZeros, typedCount, fieldProps } from '../../src/utils/fieldRules.js';
import { deliveryRule } from '../../src/utils/delivery.js';
import { POPUP_ONLY_BLOCKED, popupAllowedOn } from '../../src/utils/popupSchedule.js';
import { isValidEmail } from '../src/lib/validate.js';

test('email: the website and the server accept and refuse the same addresses', () => {
    const good = ['asha@gmail.com', 'first.last+tag@sub.example.co.in', "o'brien_99@my-shop.in", 'a@b.co', 'USER@EXAMPLE.COM', 'x@xn--80ak6aa92e.com'];
    const bad = ['', 'asha', 'asha@', '@gmail.com', 'asha@gmail', 'asha@gmail.c', 'asha@@gmail.com', 'asha @gmail.com', 'asha@gmail,com', 'asha@gma il.com',
        'a..b@gmail.com', '.asha@gmail.com', 'asha.@gmail.com', 'asha@-gmail.com', 'asha@gmail-.com', 'asha@gmail..com', 'asha@gmail.com.', 'asha@gmail.123',
        '<asha>@gmail.com', 'asha@(gmail).com', `${'x'.repeat(65)}@gmail.com`, `a@${'b'.repeat(250)}.com`];
    for (const email of good) {
        assert.equal(isValidEmail(email), true, email);
        assert.equal(shopSideEmail(email), true, email);
    }
    for (const email of bad) {
        assert.equal(isValidEmail(email), false, email);
        assert.equal(shopSideEmail(email), false, email);
    }
});

test('number boxes never keep a zero in front of a digit', () => {
    const cases = { '05': '5', '00': '0', '007': '7', 0: '0', '0.5': '0.5', '00.5': '0.5', 10: '10', 100: '100', '': '', '-05': '-5' };
    for (const [typed, shown] of Object.entries(cases)) assert.equal(trimLeadingZeros(typed), shown, String(typed));
});

test('a number box: typing after a 0 gives the typed number, and the form receives it', () => {
    for (const kind of ['integer', 'amount', 'percent', undefined]) {
        const seen = [];
        const props = fieldProps({ kind, type: 'number' }, { onChange: (e) => seen.push(e.target.value) });
        const target = { value: '05' };
        props.onChange({ target });
        assert.equal(target.value, '5', String(kind));
        assert.deepEqual(seen, ['5'], String(kind));
    }
});

test('a typed stepper count stays between the lowest and highest allowed', () => {
    assert.deepEqual(typedCount('5', { value: 1, max: 9 }), { next: 5, overLimit: false });
    assert.deepEqual(typedCount('25', { value: 1, max: 9 }), { next: 9, overLimit: true });
    assert.deepEqual(typedCount('4', { value: 1, max: 3 }), { next: 3, overLimit: true });
    assert.deepEqual(typedCount('', { value: 2, max: 9 }), { next: 2, overLimit: false });
    assert.deepEqual(typedCount('0', { value: 2, min: 1, max: 9 }), { next: 1, overLimit: false });
    assert.deepEqual(typedCount('0', { value: 2, min: 0, max: 9 }), { next: 0, overLimit: false });
});

test('the popup stays off the bag, paying and order pages; the offer tab only off paying and sign-in', () => {
    for (const path of ['/cart', '/checkout', '/orders', '/orders/abc', '/track-order', '/account', '/login']) assert.equal(popupAllowedOn(path, 'all', '/chikit-studio', POPUP_ONLY_BLOCKED), false, path);
    for (const path of ['/', '/shop', '/product/abc', '/offers']) assert.equal(popupAllowedOn(path, 'all', '/chikit-studio', POPUP_ONLY_BLOCKED), true, path);
    assert.equal(popupAllowedOn('/cart', 'all', '/chikit-studio'), true);
    assert.equal(popupAllowedOn('/checkout', 'all', '/chikit-studio'), false);
});

test('the delivery rule is said the way it is charged', () => {
    const normal = deliveryRule({ fee: 49, freeThreshold: 999 });
    assert.equal(normal.alwaysFree, false);
    assert.equal(normal.short, 'Free delivery on orders of ₹999 or more');
    assert.equal(normal.sentence, 'Orders below ₹999 pay ₹49 for delivery. Orders of ₹999 or more are delivered free.');
    for (const free of [{ fee: 0, freeThreshold: 999 }, { fee: 49, freeThreshold: 0 }]) {
        assert.equal(deliveryRule(free).short, 'Free delivery on every order');
        assert.equal(deliveryRule(free).sentence, 'Delivery is free on every order.');
    }
});
