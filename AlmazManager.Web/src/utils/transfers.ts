import { actual, factor } from './counts.ts';
import type { StockItem } from './stockCatalog';

export type Direction = 'Receiving' | 'Issue';
type Line = { materialId: string; quantity: number };
export type WarehouseDocument = {
    id: string; number: string; status: string; type: Direction; documentDate: string;
    supplier?: string | null; externalNumber?: string | null; recipient?: string | null;
    supplyInvoiceId?: string | null; comment?: string | null; items: Line[];
    postedAtUtc?: string | null; createdAtUtc: string;
};
export type Transfer = {
    values: Record<string, string>; party: string; invoice: string; comment: string;
    date: string; pendingId?: string; source?: string;
};

export function newTransfer(now = new Date()): Transfer {
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    return { values: {}, party: '', invoice: '', comment: '', date };
}

export function recentDocuments(documents: WarehouseDocument[], type: Direction) {
    const time = (d: WarehouseDocument) => Date.parse(d.postedAtUtc || d.createdAtUtc);
    return documents.filter(doc => doc.type === type && doc.status === 'Posted' && doc.items?.length)
        .sort((a,b) => time(b) - time(a)).slice(0, 3);
}

// A repeat is a new, editable operation. Never copy invoice links, numbers or old comments.
export function repeatTransfer(doc: WarehouseDocument): Transfer {
    const values = Object.fromEntries(doc.items.map(line => [line.materialId, String(line.quantity).replace('.', ',')]));
    if (doc.status !== 'Posted' || !doc.items.length || Object.keys(values).length !== doc.items.length) {
        throw new Error('Проверьте состав исходного документа в журнале.');
    }
    return { ...newTransfer(), values, source: doc.number,
        party: (doc.type === 'Issue' ? doc.recipient : doc.supplier) || '' };
}

export function previewTransfer(type: Direction, values: Transfer['values'], catalog: Map<string, StockItem>) {
    return Object.entries(values).map(([materialId, raw]) => {
        const item = catalog.get(materialId);
        const quantity = item && actual(item.kind, raw);
        const error = !item?.isActive ? 'Недоступная позиция. Удалите её или проверьте доступ.'
            : !quantity ? 'Укажите количество с шагом ' + String(1 / factor(item.kind)).replace('.', ',')
            : type === 'Issue' && quantity > item.currentQuantity ? 'Недостаточно на складе' : '';
        const after = !item || !quantity ? null :
            Math.round((item.currentQuantity + (type === 'Issue' ? -quantity : quantity)) * 1000) / 1000;
        return { materialId, raw, item, quantity, error, after };
    });
}
export type Rows = ReturnType<typeof previewTransfer>;

export function requestBody(type: Direction, draft: Transfer, rows: Rows) {
    if (!draft.date || !rows.length || rows.some(row => row.error)) throw new Error('Проверьте дату и позиции.');
    const party = draft.party.trim() || null;
    return {
        type, documentDate: draft.date, supplyInvoiceId: null,
        supplier: type === 'Receiving' ? party : null,
        externalNumber: type === 'Receiving' ? draft.invoice.trim() || null : null,
        recipient: type === 'Issue' ? party : null, comment: draft.comment.trim() || null,
        items: rows.map(({ materialId, quantity }) => ({ materialId, quantity: quantity! })),
    };
}

export function unchanged(doc: WarehouseDocument, type: Direction, draft: Transfer) {
    const expected = new Map(Object.entries(draft.values));
    return doc.type === type && !doc.supplyInvoiceId && doc.documentDate === draft.date &&
        ((type === 'Receiving' ? doc.supplier : doc.recipient) || '') === draft.party.trim() &&
        (doc.externalNumber || '') === draft.invoice.trim() && (doc.comment || '') === draft.comment.trim() &&
        doc.items.length === expected.size && doc.items.every(line => {
            const raw = expected.get(line.materialId);
            expected.delete(line.materialId);
            return raw && Number(raw.replace(',', '.')) === line.quantity;
        });
}
