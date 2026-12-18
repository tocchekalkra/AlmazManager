import test from 'node:test';
import assert from 'node:assert/strict';
import { actual, increment, matchesDocument, summarize } from '../src/utils/counts.ts';

test('zero is explicit, blanks and invalid steps are never posted as rounded quantities', () => {
    for (const value of ['', ' ', '-1', '+1', '1e3', '2.1', 'Infinity', '9007199254740992']) {
        assert.equal(actual('Standard', value), null);
    }
    assert.equal(actual('Standard', '0'), 0);
    assert.equal(actual('Ink', '1,2'), 1.2);
    assert.equal(actual('Ink', '0.01'), null);
    assert.equal(actual('Oracal641', '1,25'), 1.25);
    assert.equal(actual('Oracal641', '1.25'), 1.25);
    assert.equal(actual('Oracal641', '1.251'), null);
    assert.equal(actual('Oracal641', '1,'), null);
});

test('step buttons count rolls, tenths of ink and hundredths of film', () => {
    assert.equal(increment('Standard', 0, -1), 0);
    assert.equal(increment('Standard', 11, 1), 12);
    assert.equal(increment('Ink', 0.2, 1), 0.3);
    assert.equal(increment('Oracal641', 0.29, -1), 0.28);
});

test('review distinguishes untouched, short, surplus, stale, invalid and missing positions', () => {
    const rows = ['untouched', 'zero', 'more', 'same', 'stale', 'bad']
        .map(materialId => ({ materialId, currentQuantity: 3, kind: 'Standard' }));
    const result = summarize(rows, {
        zero: { value: '0', expected: 3 }, more: { value: '4', expected: 3 },
        same: { value: '3', expected: 3 }, stale: { value: '3', expected: 2 },
        bad: { value: '-3', expected: 3 }, gone: { value: '2', expected: 2 },
    });
    assert.deepEqual(result.counts.map(row => row.materialId), ['zero', 'more', 'same', 'stale']);
    assert.equal(result.shortages, 1);
    assert.deepEqual([...result.changed], ['zero', 'more']);
    assert.deepEqual([...result.conflicts], ['stale']);
    assert.deepEqual([...result.invalid], ['bad']);
    assert.deepEqual([...result.missing], ['gone']);
});

test('resuming a document requires the same materials, expected and actual quantities', () => {
    const a = { materialId: 'aa', actualQuantity: 2, expectedQuantity: 1 };
    const b = { ...a, materialId: 'bb' };
    assert.ok(matchesDocument([a, b], [b, a]));
    for (const other of [[a], [b, b], [a, b, a], [a, {...b, expectedQuantity: 4}], [a, {...b, actualQuantity: 3}]]) {
        assert.equal(matchesDocument([a, b], other), false);
    }
});
