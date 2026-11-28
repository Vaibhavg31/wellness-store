import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, rules, mobileDigits, blocksNumberKey, cleanNumberText } from '../../src/utils/fieldRules.js';
import { validateAddress } from '../src/lib/addressHelper.js';
import { assertPersonName, isPersonName, isPlaceName } from '../src/lib/validate.js';

/** What the box holds after someone types `text` one key at a time (each key goes through the rule). */
const typed = (kind, text) => [...text].reduce((value, key) => clean(kind, value + key), '');

test('every field kind leaves an ordinary value exactly as typed', () => {
    const good = {
        name: "Asha D'Souza-Rao", place: 'Navi Mumbai (East)', phone: '9876543210', pincode: '400001', otp: '123456', digits: '916353259781',
        code: 'WELCOME10', sku: 'ALOE-500ML/2', phoneDisplay: '+91 63532 59781', orderId: 'order-1795866575552-b89986',
        handle: '@chikit.ayurveda_in', link: '/shop?sort=best-sellers#sizes', email: 'asha.sharma@shop.in', integer: '250', amount: '1499.50', percent: '12.5',
    };
    for (const kind of Object.keys(rules)) {
        assert.ok(kind in good, `no sample for "${kind}"`);
        assert.equal(clean(kind, good[kind]), good[kind], `pasting into "${kind}"`);
        if (kind !== 'phoneDisplay') assert.equal(typed(kind, good[kind]), good[kind], `typing into "${kind}"`);
    }
});

test('links and web addresses keep every letter and only lose spaces', () => {
    assert.equal(typed('link', '/shop'), '/shop');
    assert.equal(clean('link', 'https://instagram.com/ss sisters '), 'https://instagram.com/sssisters');
    assert.equal(clean('phoneDisplay', '+91 63532 59781 call'), '+91 63532 59781 ');
});

test('a name field drops digits and symbols, keeps letters in any language', () => {
    assert.equal(clean('name', 'Asha 123 Patil!'), 'Asha Patil');
    assert.equal(clean('name', "  D'Souza-Rao Jr."), "D'Souza-Rao Jr.");
    assert.equal(clean('name', 'आशा पाटील'), 'आशा पाटील');
    assert.equal(clean('place', 'Navi Mumbai 4'), 'Navi Mumbai '); // the space stays while someone is still typing
});

test('a phone field takes digits only, and a +91 or 0 in front is dropped whether pasted or typed', () => {
    assert.equal(clean('phone', 'abc98765xx43210'), '9876543210');
    assert.equal(mobileDigits('+91 98765 43210'), '9876543210');
    assert.equal(mobileDigits('91 98765 43210'), '9876543210');
    assert.equal(mobileDigits('098765 43210'), '9876543210');
    assert.equal(mobileDigits('98765432101234'), '9876543210');
    assert.equal(mobileDigits('9198765432'), '9198765432'); // a real number that starts with 91 is left alone
    assert.equal(typed('phone', '+91 98765 43210'), '9876543210');
    assert.equal(typed('phone', '09876543210'), '9876543210');
    assert.equal(typed('phone', '9198765432'), '9198765432');
});

test('PIN code and OTP take 6 digits, codes become capitals, amounts keep two decimals', () => {
    assert.equal(clean('pincode', '4000-01x9'), '400001');
    assert.equal(clean('otp', '12a34 56 78'), '123456');
    assert.equal(clean('code', 'welcome 10!'), 'WELCOME10');
    assert.equal(clean('amount', '12a.345.6'), '12.34');
    assert.equal(clean('integer', '1.5e3'), '153');
});

test('a number box refuses e, + and - (and . for whole numbers)', () => {
    const key = (k) => ({ key: k });
    assert.equal(blocksNumberKey(key('e'), {}), true);
    assert.equal(blocksNumberKey(key('+'), {}), true);
    assert.equal(blocksNumberKey(key('-'), {}), true);
    assert.equal(blocksNumberKey(key('-'), { allowNegative: true }), false);
    assert.equal(blocksNumberKey(key('.'), { integer: true }), true);
    assert.equal(blocksNumberKey(key('.'), {}), false);
    assert.equal(blocksNumberKey(key('5'), { integer: true }), false);
    assert.equal(cleanNumberText('1,299.50 rs', {}), '1299.50');
    assert.equal(cleanNumberText('-7.5', { integer: true }), '75');
});

const address = { name: 'Asha Patil', phone: '9876543210', address: '12 Test Lane', city: 'Pune', state: 'Maharashtra', pincode: '411001' };

test('the server refuses digits in a name, city or state and letters in a phone or PIN code', () => {
    assert.deepEqual(validateAddress(address), {});
    assert.match(validateAddress({ ...address, name: 'Asha 2' }).name, /letters only/);
    assert.match(validateAddress({ ...address, city: 'Pune 411' }).city, /letters only/);
    assert.match(validateAddress({ ...address, state: 'MH1' }).state, /letters only/);
    assert.match(validateAddress({ ...address, pincode: '4110O1' }).pincode, /digits only/);
    assert.match(validateAddress({ ...address, phone: '98765abcde' }).phone, /digits only/);
    assert.deepEqual(validateAddress({ ...address, phone: '+91 98765 43210' }), {});
});

test('assertPersonName / isPersonName / isPlaceName', () => {
    assert.throws(() => assertPersonName('R2D2', 'Name'), /letters only/);
    assert.throws(() => assertPersonName('', 'Name'), /required/);
    assert.doesNotThrow(() => assertPersonName('Ravi Kumar', 'Name'));
    assert.equal(isPersonName('Mary-Jane O’Neil'), true);
    assert.equal(isPersonName('12345'), false);
    assert.equal(isPlaceName('Dadar (West)'), true);
    assert.equal(isPlaceName('Sector 9'), false);
});
