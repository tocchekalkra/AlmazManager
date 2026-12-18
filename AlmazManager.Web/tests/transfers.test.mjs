import test from 'node:test';
import assert from 'node:assert/strict';
import { newTransfer, previewTransfer, recentDocuments, repeatTransfer, requestBody, unchanged } from '../src/utils/transfers.ts';

const stock = new Map([
    ['roll', { isActive: true, kind: 'Standard', currentQuantity: 3 }],
    ['film', { isActive: true, kind: 'Oracal641', currentQuantity: 4.55 }],
    ['pink', { isActive: true, kind: 'Ink', currentQuantity: 0.6 }],
    ['old', { isActive: false, kind: 'Standard', currentQuantity: 1 }],
]);
const doc = { type: 'Receiving', status: 'Posted', supplier: 'Алмаз', comment: 'Прошлый заказ',
    externalNumber: '145', supplyInvoiceId: 'original', number: 'П-14', documentDate: '2000-01-02',
    items: [{ materialId: 'film', quantity: 1.25 }, { materialId: 'pink', quantity: 0.2 }] };

test('local calendar date even near midnight', () => {
    assert.equal(newTransfer(new Date(2026, 11, 18, 0, 5)).date, '2026-12-18');
});

test('repeat copies quantities and counterparty, drops previous number, comment, invoice and date', () => {
    const draft = repeatTransfer(doc);
    assert.deepEqual(draft.values, { film: '1,25', pink: '0,2' });
    const body = requestBody('Receiving', draft, previewTransfer('Receiving', draft.values, stock));
    assert.deepEqual(body.items, doc.items);
    assert.equal(body.supplier, doc.supplier);
    assert.equal(body.recipient, null);
    assert.equal(body.comment, null);
    assert.equal(body.externalNumber, null);
    assert.equal(body.supplyInvoiceId, null);
    assert.equal(body.documentDate, newTransfer().date);
    assert.throws(() => repeatTransfer({...doc, items: [doc.items[0], doc.items[0]]}));
    assert.throws(() => repeatTransfer({...doc, status:'Cancelled'}));
});

test('latest three posted operations, same direction, ordered by posting time', () => {
    const one = n => ({ ...doc, number: n, createdAtUtc: '2026-12-0' + n });
    const all = [one(2), one(4), {...one(1), postedAtUtc:'2026-12-08'}, one(3),
        {...one(5),status:'Draft'}, {...one(6),type:'Issue'}, {...one(7),items:[]}];
    assert.deepEqual(recentDocuments(all, 'Receiving').map(x => x.number), [1,4,3]);
    assert.deepEqual(recentDocuments(all, 'Issue').map(x => x.number), [6]);
});

test('repeated issue cannot silently drop inactive, missing or insufficient positions', () => {
    const draft = newTransfer();
    draft.values = { roll: '4', film: '4,56', pink: '0.7', gone: '1', old: '1' };
    const rows = previewTransfer('Issue', draft.values, stock);
    assert.ok(rows.every(row => row.error));
    assert.throws(() => requestBody('Issue', draft, rows));
    assert.equal(previewTransfer('Receiving', draft.values, stock).filter(x=>x.error).length,2);
});

test('never silently round, allow exact stock and decimal comma, preserve sign of the operation', () => {
    for (const raw of ['0','-1','1,2','']) assert.ok(previewTransfer('Issue',{roll:raw},stock)[0].error);
    const values = {roll:'3',film:'1.25',pink:'0,5'};
    assert.deepEqual(previewTransfer('Receiving', values, stock).map(x=>x.after),[6,5.8,1.1]);
    const rows = previewTransfer('Issue', values, stock);
    assert.deepEqual(rows.map(x=>x.after),[0,3.3,0.1]);
    const draft = {...newTransfer(), values, party:' Цех '};
    const body = requestBody('Issue', draft, rows);
    assert.equal(body.recipient, 'Цех');
    assert.equal(body.supplier, null);
    assert.ok(unchanged({...body,items:body.items.toReversed()},'Issue',draft));
    for (const change of [{recipient:'Офис'}, {comment:'Другой'}, {type:'Receiving'}, {supplyInvoiceId:'bill'},
        {items:body.items.slice(1)}, {items:body.items.map(x=>({...x,quantity:55}))}]) {
        assert.equal(unchanged({...body,...change},'Issue',draft),false);
    }
});
