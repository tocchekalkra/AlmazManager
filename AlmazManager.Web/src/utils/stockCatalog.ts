import type { ExportStockItem } from './stockExport';

export type StockItem = ExportStockItem & {
    differenceFromMinimum: number;
    hasStock: boolean;
    isActive: boolean;
    updatedAtUtc?: string | null;
};

export type CatalogPage = { page: number; totalCount: number; totalPages: number; items: StockItem[] };

export async function readStock(getPage: (page: number) => Promise<CatalogPage>) {
    const first = await getPage(1);
    const items = [...first.items];
    const changed = 'Состав склада изменился во время загрузки. Обновите остатки.';
    for (let page = 2; page <= first.totalPages; page++) {
        const next = await getPage(page);
        if (next.page !== page || next.totalCount !== first.totalCount || next.totalPages !== first.totalPages) {
            throw new Error(changed);
        }
        items.push(...next.items);
    }
    if (items.length !== first.totalCount || new Set(items.map(item => item.materialId)).size !== items.length) {
        throw new Error(changed);
    }
    return items;
}

function normalize(text: string) {
    return text.toLowerCase().replaceAll('ё', 'е').replaceAll(',', '.');
}

export function searchIndex(items: StockItem[]) {
    return items.map(item => ({
        item,
        text: normalize([item.materialName, item.article, item.categoryName, item.colorCode,
            item.colorName, item.machineName, item.widthMeters, item.widthMeters?.toFixed(2)].join(' ')),
    }));
}

export function selectStock(index: ReturnType<typeof searchIndex>, search: string, low: boolean, machine: string | null) {
    const terms = normalize(search).trim().split(/\s+/);
    return index.filter(({ item, text }) =>
        (!machine || (item.kind === 'Ink' && item.machineName?.trim() === machine)) &&
        (!low || item.belowMinimum) && terms.every(term => text.includes(term)),
    ).map(entry => entry.item);
}
