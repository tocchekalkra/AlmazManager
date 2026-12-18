import type { StockItem } from './stockCatalog';
import { formatWidth } from './material';

type MaterialGroup = {
    key: string;
    name: string;
    items: StockItem[];
};

type CategoryGroup = {
    id: string;
    name: string;
    materials: MaterialGroup[];
};

export function buildCategoryGroups(items: StockItem[]) {
    const categories = new Map<string, CategoryGroup>();
    const groups = new Map<string, MaterialGroup>();

    for (const item of items) {
        const category = categories.get(item.categoryId) ?? {
            id: item.categoryId,
            name: item.categoryName,
            materials: [],
        };
        const normalizedName = groupName(item);
        const key = materialGroupKey(item);
        let material = groups.get(key);
        if (!material) {
            material = {
                key,
                name: normalizedName,
                items: [],
            };
            category.materials.push(material);
            groups.set(key, material);
        }
        material.items.push(item);
        categories.set(item.categoryId, category);
    }

    return [...categories.values()].map((category) => ({
        ...category,
        materials: category.materials.map((material) => ({
            ...material,
            items: material.items.slice().sort((a, b) => a.kind === 'Ink'
                ? inkColorOrder(a.colorName) - inkColorOrder(b.colorName) || Number(a.packageLiters ?? 0) - Number(b.packageLiters ?? 0)
                : Number(b.widthMeters ?? 0) - Number(a.widthMeters ?? 0)),
        })),
    }));
}

export function materialGroupKey(item: StockItem) {
    const name = groupName(item);
    return `${item.categoryId}:${name.toLowerCase()}`;
}

function inkColorOrder(value?: string | null) {
    return ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'].indexOf(value ?? '') < 0
        ? 99
        : ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'].indexOf(value ?? '');
}

function normalizeMaterialName(value: string) {
    return value.replace(/\s+-?\s*\d+(?:[.,]\d+)?\s*м\s*$/i, '').trim();
}

export function unitLabel(unit: string) {
    const labels: Record<string, string> = {
        Piece: 'шт.', Meter: 'м', SquareMeter: 'м²', Kilogram: 'кг',
        Liter: 'л', Roll: 'рул.', Sheet: 'лист',
    };
    return labels[unit] ?? unit;
}


function groupName(item: StockItem) {
    if (item.kind === 'Ink') return item.machineName?.trim() || 'Без станка';
    if (item.kind === 'Oracal641') return [item.colorCode, item.colorName].filter(Boolean).join(' · ') || item.materialName;
    return item.widthMeters ? normalizeMaterialName(item.materialName) : item.materialName;
}

export const qty = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

export function optionName(item: StockItem) {
    if (item.kind === 'Ink') return [item.colorName || item.materialName,
        item.packageLiters && qty.format(item.packageLiters) + ' л'].filter(Boolean).join(' · ');
    return item.widthMeters ? formatWidth(item.widthMeters) : item.article || item.materialName;
}
