// Run with: npm --prefix backend-node test
// The shop's search, tried the ways shoppers type. It lives in the storefront; it is plain code with no browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { searchProducts } from '../../src/utils/searchProducts.js';

const products = [
    { id: 'aloe', title: 'Aloe Vera Juice', category: 'juices', tags: ['New'], description: 'Taken daily, it supports digestion.', variants: [{ sku: 'CHK-ALO-500' }] },
    { id: 'biotin', title: 'Biotin Hair, Skin & Nails Gummies', category: 'gummies', tags: [], description: 'For every day.', ingredients: [{ name: 'Biotin' }, { name: 'Amla' }] },
    { id: 'face', title: 'Neem Face Wash', category: 'care', tags: [], description: 'Gentle cleanser.' },
    { id: 'body', title: 'Neem Body Wash', category: 'care', tags: [], description: 'For skin.' },
];
const categories = [{ slug: 'juices', label: 'Wellness Juices' }, { slug: 'gummies', label: 'Gummies' }, { slug: 'care', label: 'Personal Care' }];
const find = (q) => searchProducts(products, q, { categories }).map((p) => p.id);

test('whole name, part of a name, any letter case and extra spaces', () => {
    for (const q of ['Aloe Vera Juice', 'alo', 'ALOE VERA', '   aloe    vera  ', 'aloevera']) assert.deepEqual(find(q), ['aloe'], q);
});

test('every word typed must be found', () => {
    assert.deepEqual(find('face wash'), ['face']);
    assert.deepEqual(find('wash').sort(), ['body', 'face']);
    assert.deepEqual(find('aloe wash'), []);
});

test('small spelling mistakes still find it', () => {
    assert.deepEqual(find('biotn'), ['biotin']);
    assert.deepEqual(find('gummeis'), ['biotin']);
    assert.deepEqual(find('juise'), ['aloe']);
});

test('category name and ingredient', () => {
    assert.deepEqual(find('personal care').sort(), ['body', 'face']);
    assert.deepEqual(find('amla'), ['biotin']);
});

test('product code, with or without dashes', () => {
    for (const q of ['CHK-ALO-500', 'chk alo 500', 'chkalo500']) assert.deepEqual(find(q), ['aloe'], q);
});

test('half words inside longer words do not match at random', () => {
    assert.deepEqual(find('ry'), []);
});

test('nothing typed shows everything; signs only, or nothing that exists, show nothing', () => {
    assert.equal(find('').length, 4);
    assert.equal(find('    ').length, 4);
    for (const q of ['???', '%$#@', '<script>', 'आंवला', 'zzzzzz']) assert.deepEqual(find(q), [], q);
});

test('punctuation people copy in does not break it', () => {
    assert.deepEqual(find('hair, skin & nails'), ['biotin']);
    assert.deepEqual(find('"neem" (face)'), ['face']);
});

test('two neighbouring letters swapped in a four-letter word still find it, other four-letter typos do not', () => {
    assert.deepEqual(find('hiar'), ['biotin']);
    assert.deepEqual(find('hiar skin'), ['biotin']);
    assert.deepEqual(find('wsah').sort(), ['body', 'face']);
    assert.deepEqual(find('wish'), []);
    assert.deepEqual(find('hail'), []);
});
