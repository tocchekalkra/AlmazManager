// Run with Node 24: node --test tests/stockCatalog.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readStock, searchIndex, selectStock } from '../src/utils/stockCatalog.ts';

test('One read per page, including the final partial page', async () => {
    const calls = [];
    const items = Array.from({ length: 2003 }, (_, materialId) => ({ materialId: String(materialId) }));
    const loaded = await readStock(async page => {
        calls.push(page);
        return { page, totalCount: items.length, totalPages: 2, items: items.slice((page - 1) * 2000, page * 2000) };
    });
    assert.deepEqual(calls, [1, 2]);
    assert.deepEqual(loaded, items);
});

test('Never export a partial or duplicated catalog', async () => {
    for (const ids of [['1'], ['1', '1']]) {
        await assert.rejects(readStock(async () => ({
            totalPages: 1, totalCount: 2, page: 1, items: ids.map(materialId => ({ materialId })),
        })), /Состав склада/);
    }
    assert.deepEqual(await readStock(async () => ({ totalPages: 0, totalCount: 0, page: 1, items: [] })), []);
});

test('Changing server totals invalidate the whole read', async () => {
    await assert.rejects(readStock(async page => ({
        page, totalCount: page + 1, totalPages: 2, items: [{ materialId: String(page) }],
    })), /Состав склада/);
});

test('Match Russian spelling, widths, colour codes and exact machine without modifying the export', () => {
    const items = [
        { materialName: 'Плёнка', widthMeters: 1.3 },
        { colorCode: '070', kind: 'Oracal641' },
        { kind: 'Ink', machineName: ' УФ ', colorName: 'Cyan', belowMinimum: true },
        { kind: 'Ink', machineName: 'УФ 2', colorName: 'Cyan', belowMinimum: true },
        { kind: 'Ink', machineName: 'УФ', colorName: 'Black', belowMinimum: false },
    ];
    const index = searchIndex(items);
    assert.deepEqual(selectStock(index, '1,30 ПЛЕН', false, null), [items[0]]);
    assert.deepEqual(selectStock(index, '070', false, null), [items[1]]);
    assert.deepEqual(selectStock(index, '', true, 'УФ'), [items[2]]);
    assert.deepEqual(selectStock(index, 'cyan', false, null), items.slice(2, 4));
    assert.deepEqual(selectStock(index, '', false, null), items);
});
