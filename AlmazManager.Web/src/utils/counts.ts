import type { StockItem } from './stockCatalog';

export type Entry = { value: string; expected: number };
export type Count = { materialId: string; actualQuantity: number; expectedQuantity: number };
export type Draft = {
    entries: Record<string, Entry>;
    comment: string;
    pending?: { id: string; number: string };
};

export function factor(kind: string) {
    return kind === 'Oracal641' ? 100 : kind === 'Ink' ? 10 : 1;
}

// Do not coerce a blank input to zero or silently round an invalid count.
export function actual(kind: string, value: string) {
    const digits = Math.log10(factor(kind));
    const valid = digits ? new RegExp('^\\d+(?:[.,]\\d{1,' + digits + '})?$') : /^\d+$/;
    if (!valid.test(value)) return null;
    const result = Number(value.replace(',', '.'));
    return Number.isSafeInteger(Math.round(result * factor(kind))) ? result : null;
}

export function increment(kind: string, value: number, step: number) {
    const scale = factor(kind);
    return Math.max(0, Math.round(value * scale) + step) / scale;
}

export function summarize(items: StockItem[], entries: Draft['entries']) {
    const counts: Count[] = [];
    const conflicts = new Set<string>();
    const invalid = new Set<string>();
    const changed = new Set<string>();
    const missing = new Set(Object.keys(entries));
    let shortages = 0;
    for (const item of items) {
        const { materialId, currentQuantity, kind } = item;
        const entry = entries[materialId];
        if (!entry) continue;
        missing.delete(materialId);
        const value = actual(kind, entry.value);
        if (value === null) {
            invalid.add(materialId);
            continue;
        }
        if (entry.expected !== currentQuantity) conflicts.add(materialId);
        if (value !== currentQuantity) changed.add(materialId);
        if (value < currentQuantity) shortages++;
        counts.push({ materialId, actualQuantity: value, expectedQuantity: currentQuantity });
    }
    return { counts, conflicts, invalid, missing, changed, shortages };
}

export function matchesDocument(counts: Count[], saved: Count[]) {
    const byId = new Map(saved.map(row => [row.materialId, row]));
    return counts.length === saved.length && counts.every(row => {
        const other = byId.get(row.materialId);
        return other?.actualQuantity === row.actualQuantity && other.expectedQuantity === row.expectedQuantity;
    });
}
