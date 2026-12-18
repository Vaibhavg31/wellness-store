import test from 'node:test';
import assert from 'node:assert/strict';
import { indiaDay, periodOf, periodsBetween, reportRange } from '../src/lib/reportPeriods.js';

test('an order late on the 31st in India belongs to that day, not the next UTC day', () => {
    // 2026-12-31 18:30 UTC is 2027-01-01 00:00 in India
    assert.equal(indiaDay('2026-12-31T18:30:00Z'), '2027-01-01');
    assert.equal(indiaDay('2026-12-31T18:29:59Z'), '2026-12-31');
});

test('weeks start on Monday and months on the 1st', () => {
    assert.equal(periodOf('2026-12-17', 'week').key, '2026-12-14'); // 17 Dec 2026 is a Thursday
    assert.equal(periodOf('2026-12-14', 'week').key, '2026-12-14');
    assert.equal(periodOf('2026-12-20', 'week').key, '2026-12-14'); // Sunday
    assert.equal(periodOf('2026-12-17', 'month').key, '2026-12-01');
    assert.equal(periodOf('2026-12-17', 'month').label, 'Dec 2026');
    assert.equal(periodOf('2026-12-17', 'day').label, '17 Dec 2026');
});

test('quiet periods are listed too', () => {
    assert.deepEqual(periodsBetween('2026-12-01', '2026-12-04', 'day').map((p) => p.key), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    assert.deepEqual(periodsBetween('2026-11-20', '2027-01-05', 'month').map((p) => p.key), ['2026-11-01', '2026-12-01', '2027-01-01']);
    assert.deepEqual(periodsBetween('2026-12-01', '2026-12-31', 'week').map((p) => p.key), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
});

test('the range picks a readable grouping and fixes a reversed range', () => {
    assert.equal(reportRange({ from: '2026-12-01', to: '2026-12-18' }).group, 'day');
    assert.equal(reportRange({ from: '2026-09-01', to: '2026-12-18' }).group, 'week');
    assert.equal(reportRange({ from: '2025-12-01', to: '2026-12-18' }).group, 'month');
    assert.equal(reportRange({ from: '2026-12-18', to: '2026-12-01' }).from, '2026-12-01');
    assert.equal(reportRange({ from: '2026-12-01', to: '2026-12-18', group: 'month' }).group, 'month');
});
