import {
    useEffect,
    useDeferredValue,
    useMemo,
    useState,
    type CSSProperties,
} from 'react';

import {
    AlertTriangle,
    Boxes,
    Check,
    ChevronDown,
    ChevronRight,
    FileSpreadsheet,
    FileText,
    GripVertical,
    Lock,
    RefreshCcw,
    Search,
    Unlock,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ReactNode } from 'react';

import api from '../api/api';
import { materialDisplayName } from '../utils/material';
import {
    exportStockExcel,
    printStockPdf,
} from '../utils/stockExport';

import { readStock, searchIndex, selectStock, type CatalogPage, type StockItem } from '../utils/stockCatalog';
import { isAxiosError } from 'axios';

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

const formatNumber = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 3,
});

export default function StockPage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const machine = searchParams.get('machine');
    const initialQuery = searchParams.get('q') ?? '';
    const lowFilter = searchParams.get('belowMinimum') === 'true';
    const targetMaterialId = searchParams.get('material');
    const [items, setItems] = useState<StockItem[] | null>(null);
    const [revision, setRevision] = useState(0);
    const [search, setSearch] = useState(initialQuery);
    const [onlyLow, setOnlyLow] = useState(lowFilter);
    const term = useDeferredValue(search);
    const index = useMemo(() => searchIndex(items ?? []), [items]);
    const visible = useMemo(() => selectStock(index, term, onlyLow, machine), [index, term, onlyLow, machine]);
    const data = useMemo(() => items && ({
        items: visible,
        totalCount: visible.length,
        belowMinimumCount: visible.filter(item => item.belowMinimum).length,
        withoutStockCount: visible.filter(item => !item.hasStock).length,
    }), [items, visible]);
    const exportItems = items ?? [];
    const [orderMode, setOrderMode] = useState(false);
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const [draggedCategoryId, setDraggedCategoryId] = useState<string | null>(null);
    const [draggedGroupKey, setDraggedGroupKey] = useState<string | null>(null);
    const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());
    const [loading, setLoading] = useState(true);
    const [savingOrder, setSavingOrder] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        setSearch(initialQuery);
        setOnlyLow(lowFilter);
        setOrderMode(false);
        setCollapsedCategories(new Set());
    }, [searchParams, initialQuery, lowFilter]);

    function reload() {
        setRevision(value => value + 1);
    }

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setItems(null);
        setOrderMode(false);
        setError('');
        readStock(async page => {
            const response = await api.get<CatalogPage>('/stocks/catalog', {
                params: { page, pageSize: 2000 }, signal, timeout: 30000,
            });
            return response.data;
        }).then(result => {
            if (!signal.aborted) setItems(result);
        }).catch(err => {
            if (!signal.aborted) setError(isAxiosError(err)
                ? err.response?.data?.message ?? 'Не удалось загрузить остатки склада.'
                : err.message);
        }).finally(() => {
            if (!signal.aborted) setLoading(false);
        });
        return () => controller.abort();
    }, [revision]);

    useEffect(() => {
        if (targetMaterialId && !loading && items) {
            document.querySelector('.stock-page .highlighted-row')?.scrollIntoView({ block: 'center' });
        }
    }, [targetMaterialId, loading, items, searchParams, term, onlyLow]);

    const standardCategories = useMemo(
        () => buildCategoryGroups(
            data?.items.filter((item) => item.kind !== 'Oracal641') ?? [],
        ),
        [data],
    );
    const oracalItems = useMemo(
        () => (data?.items.filter((item) => item.kind === 'Oracal641') ?? [])
            .slice()
            .sort((a, b) => {
                const colorOrder = (a.colorCode ?? '').localeCompare(
                    b.colorCode ?? '',
                    'ru',
                    { numeric: true },
                );

                return colorOrder || Number(b.widthMeters ?? 0) - Number(a.widthMeters ?? 0);
            }),
        [data],
    );

    async function reorder(targetId: string) {
        if (
            !reorderingAvailable || savingOrder || !orderMode ||
            !draggedId ||
            draggedId === targetId ||
            search ||
            onlyLow ||
            !data
        ) return;

        const items = [...data.items];
        const from = items.findIndex((item) => item.materialId === draggedId);
        const to = items.findIndex((item) => item.materialId === targetId);
        if (from < 0 || to < 0) return;

        const [moved] = items.splice(from, 1);
        items.splice(to, 0, moved);
        setItems(items);
        setDraggedId(null);

        try {
            setSavingOrder(true);
            setError('');
            await api.put('/preferences', {
                materialOrder: items.map((item) => item.materialId),
            });
        } catch (requestError: any) {
            setError(
                requestError?.response?.data?.message ??
                'Не удалось сохранить персональный порядок.',
            );
            setItems(data.items);
        } finally {
            setSavingOrder(false);
        }
    }

    async function reorderCategory(targetId: string) {
        if (
            !reorderingAvailable || savingOrder || !orderMode ||
            !draggedCategoryId ||
            draggedCategoryId === targetId ||
            search ||
            onlyLow ||
            !data
        ) return;

        const categoryIds = standardCategories.map((category) => category.id);
        const from = categoryIds.indexOf(draggedCategoryId);
        const to = categoryIds.indexOf(targetId);
        if (from < 0 || to < 0) return;

        const [moved] = categoryIds.splice(from, 1);
        categoryIds.splice(to, 0, moved);

        const orderByCategory = new Map(
            categoryIds.map((categoryId, index) => [categoryId, index]),
        );
        const standardItems = data.items
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => item.kind !== 'Oracal641')
            .sort((a, b) =>
                (orderByCategory.get(a.item.categoryId) ?? Number.MAX_SAFE_INTEGER) -
                (orderByCategory.get(b.item.categoryId) ?? Number.MAX_SAFE_INTEGER) ||
                a.index - b.index,
            )
            .map(({ item }) => item);
        const oracal = data.items.filter((item) => item.kind === 'Oracal641');

        setItems([...standardItems, ...oracal]);
        setDraggedCategoryId(null);

        const allCategoryIds = [...new Set(data.items.map((item) => item.categoryId))];
        const standardCategorySet = new Set(categoryIds);
        let standardIndex = 0;
        const preferenceOrder = allCategoryIds.map((categoryId) =>
            standardCategorySet.has(categoryId)
                ? categoryIds[standardIndex++]
                : categoryId,
        );

        try {
            setSavingOrder(true);
            setError('');
            await api.put('/preferences', { categoryOrder: preferenceOrder });
        } catch (requestError: any) {
            setError(
                requestError?.response?.data?.message ??
                'Не удалось сохранить порядок категорий.',
            );
            setItems(data.items);
        } finally {
            setSavingOrder(false);
        }
    }

    async function reorderMaterialGroup(categoryId: string, targetKey: string) {
        if (!reorderingAvailable || savingOrder || !orderMode || !draggedGroupKey || draggedGroupKey === targetKey || !data) return;
        const category = standardCategories.find((item) => item.id === categoryId);
        if (!category) return;
        const groups = category.materials.map((group) => group.key);
        const from = groups.indexOf(draggedGroupKey);
        const to = groups.indexOf(targetKey);
        if (from < 0 || to < 0) return;
        const [moved] = groups.splice(from, 1);
        groups.splice(to, 0, moved);
        const groupOrder = new Map(groups.map((key, index) => [key, index]));
        const indexed = data.items.map((item, index) => ({ item, index }));
        const categoryItems = indexed
            .filter(({ item }) => item.categoryId === categoryId)
            .sort((a, b) => {
                const aKey = materialGroupKey(a.item);
                const bKey = materialGroupKey(b.item);
                return (groupOrder.get(aKey) ?? Number.MAX_SAFE_INTEGER) -
                    (groupOrder.get(bKey) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index;
            })
            .map(({ item }) => item);
        let categoryIndex = 0;
        const items = data.items.map((item) => item.categoryId === categoryId
            ? categoryItems[categoryIndex++]
            : item);
        setItems(items);
        setDraggedGroupKey(null);
        try {
            setSavingOrder(true);
            await api.put('/preferences', { materialOrder: items.map((item) => item.materialId) });
        } catch (requestError: any) {
            setError(requestError?.response?.data?.message ?? 'Не удалось сохранить порядок материалов.');
            setItems(data.items);
        } finally {
            setSavingOrder(false);
        }
    }

    function toggleCategory(categoryId: string) {
        setCollapsedCategories((current) => {
            const next = new Set(current);
            if (next.has(categoryId)) next.delete(categoryId);
            else next.add(categoryId);
            return next;
        });
    }

    function runPdfExport(kind: 'standard' | 'oracal') {
        try {
            if (exportItems.length === 0) return;
            setError('');
            printStockPdf(exportItems, kind);
        } catch (exportError: any) {
            setError(exportError?.message ?? 'Не удалось открыть отчёт для PDF.');
        }
    }

    const reorderingAvailable = !search && !term && !onlyLow && !machine && !loading && !!items;

    return (
        <div className={machine ? 'page stock-page machine-stock' : 'page stock-page'}>
            <div className="page-heading">
                <div>
                    <h1>Склад</h1>
                    <p>{machine ? 'Чернила · ' + machine : 'Остатки по категориям и ширинам'}</p>
                </div>

                <div className="heading-actions">
                    <button
                        type="button"
                        className={orderMode ? 'button primary' : 'button secondary'}
                        disabled={!reorderingAvailable || savingOrder}
                        onClick={() => {
                            setOrderMode((value) => !value);
                            setDraggedId(null);
                            setDraggedCategoryId(null);
                            setDraggedGroupKey(null);
                        }}
                    >
                        {orderMode ? <Check size={17} /> : <Unlock size={17} />}
                        {savingOrder
                            ? 'Сохранение...'
                            : orderMode
                                ? 'Завершить порядок'
                                : 'Изменить порядок'}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={loading || savingOrder}
                        onClick={reload}
                    >
                        <RefreshCcw size={17} />
                        Обновить
                    </button>
                </div>
            </div>

            <section className="stock-stats" style={styles.stats}>
                <Stat label="Позиций" value={data?.totalCount ?? '—'} icon={<Boxes size={19} />} />
                <Stat label="Ниже минимума" value={data?.belowMinimumCount ?? '—'} icon={<AlertTriangle size={19} />} warning />
                <Stat label="Без остатка" value={data?.withoutStockCount ?? '—'} icon={<Boxes size={19} />} />
            </section>

            <section className="panel stock-tools" style={styles.toolbar}>
                <label style={styles.searchBox}>
                    <Search size={17} />
                    <input
                        type="search"
                        aria-label="Фильтр материалов"
                        value={search}
                        onChange={(event) => {
                            setSearch(event.target.value);
                            setOrderMode(false);
                            setDraggedCategoryId(null);
                            setDraggedGroupKey(null);
                        }}
                        placeholder="Материал, ширина или артикул..."
                        style={styles.searchInput}
                    />
                </label>

                {(search || machine || onlyLow || targetMaterialId) && (
                    <button className="button secondary" type="button" onClick={() => {
                        setSearch('');
                        setOnlyLow(false);
                        setSearchParams({});
                    }}>Сбросить фильтры</button>
                )}
                <label style={styles.checkbox}>
                    <input
                        type="checkbox"
                        checked={onlyLow}
                        onChange={(event) => {
                            setOnlyLow(event.target.checked);
                            setOrderMode(false);
                            setDraggedCategoryId(null);
                            setDraggedGroupKey(null);
                        }}
                    />
                    Только ниже минимума
                </label>
            </section>

            {orderMode && (
                <div style={styles.orderHint}>
                    <Unlock size={16} />
                    Режим перемещения включён. Перетаскивайте категории за заголовок, а материалы — за строки; порядок сохраняется лично для вас.
                </div>
            )}
            {(machine || search || onlyLow) && <p className="export-note">Excel и PDF включают весь раздел без фильтров.</p>}
            {error && <div style={styles.error}>{error}</div>}

            {loading && <div role="status" className="empty-state">Загрузка остатков…</div>}
            {data && <>
                {standardCategories.length > 1 && <nav className="panel stock-categories" style={styles.categoryNav} aria-label="Быстрый переход по категориям">
                    <strong>Категории:</strong>
                    {standardCategories.map((category) => (
                        <button key={category.id} type="button" className="button secondary" onClick={() => document.getElementById(`stock-category-${category.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                            {category.name}
                        </button>
                    ))}
                </nav>}

                <StockSection
                    title={machine ?? "Обычные материалы"}
                    subtitle={machine ? "Чернила по цветам и фасовкам" : "Баннеры, плёнки, чернила и другие материалы"}
                    actions={(
                        <>
                            <button className="button secondary" type="button" disabled={exportItems.length === 0} onClick={() => exportStockExcel(exportItems, 'standard')}>
                                <FileSpreadsheet size={16} /> Excel
                            </button>
                            <button className="button secondary" type="button" disabled={exportItems.length === 0} onClick={() => runPdfExport('standard')}>
                                <FileText size={16} /> PDF
                            </button>
                        </>
                    )}
                >
                    {!loading && standardCategories.map((category) => (
                        <section key={category.id} id={`stock-category-${category.id}`} className="stock-category" style={{ ...styles.categoryCard, scrollMarginTop: 84 }}>
                            <div
                                style={{
                                    ...styles.categoryHeader,
                                    ...(orderMode ? styles.draggableCategoryHeader : {}),
                                }}
                                role="button"
                                tabIndex={orderMode ? -1 : 0}
                                aria-expanded={!collapsedCategories.has(category.id)}
                                onKeyDown={event => {
                                    if (!orderMode && (event.key === 'Enter' || event.key === ' ')) {
                                        event.preventDefault();
                                        toggleCategory(category.id);
                                    }
                                }}
                                draggable={orderMode}
                                onDragStart={() => {
                                    setDraggedCategoryId(category.id);
                                    setDraggedGroupKey(null);
                                    setDraggedId(null);
                                }}
                                onDragOver={(event) => orderMode && event.preventDefault()}
                                onDrop={() => void reorderCategory(category.id)}
                                onClick={() => !orderMode && toggleCategory(category.id)}
                            >
                                <div style={styles.categoryTitleWrap}>
                                    {orderMode ? <GripVertical size={19} /> : collapsedCategories.has(category.id) ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
                                    <div>
                                    <p className="eyebrow">КАТЕГОРИЯ</p>
                                    <h3>{category.name}</h3>
                                    </div>
                                </div>
                                <span>{category.materials.reduce((sum, group) => sum + group.items.length, 0)} поз.</span>
                            </div>

                            {!collapsedCategories.has(category.id) && category.materials.map((group) => (
                                <div
                                    key={group.key}
                                    className="stock-group" style={styles.materialGroup}
                                >
                                    <div
                                        style={{ ...styles.materialGroupTitle, ...(orderMode ? { cursor: 'grab' } : {}) }}
                                        draggable={orderMode}
                                        onDragStart={() => { setDraggedGroupKey(group.key); setDraggedId(null); setDraggedCategoryId(null); }}
                                        onDragOver={(event) => orderMode && event.preventDefault()}
                                        onDrop={(event) => { event.stopPropagation(); void reorderMaterialGroup(category.id, group.key); }}
                                    >
                                        {orderMode && <GripVertical size={17} />}
                                        <strong>{group.name}</strong>
                                        <span>{group.items.length} поз.</span>
                                    </div>
                                    <div className="table-wrapper">
                                        <table className="data-table stock-materials">
                                            <thead>
                                                <tr>
                                                    <th aria-label="Порядок" />
                                                    <th>Материал - ширина</th>
                                                    <th>Артикул</th>
                                                    <th>Остаток</th>
                                                    <th>Минимум</th>
                                                    <th>Статус</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {group.items.map((item) => (
                                                    <StockRow
                                                        key={item.materialId}
                                                        item={item}
                                                        highlighted={item.materialId === targetMaterialId}
                                                        orderMode={orderMode}
                                                        onDragStart={() => { setDraggedId(item.materialId); setDraggedGroupKey(null); setDraggedCategoryId(null); }}
                                                        onDrop={() => void reorder(item.materialId)}
                                                    />
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            ))}
                        </section>
                    ))}
                    {!loading && standardCategories.length === 0 && (
                        <div style={styles.empty}>Обычные материалы не найдены.</div>
                    )}
                </StockSection>

                {!machine && <StockSection
                    title="ORACAL 641"
                    subtitle="Отдельный склад по кодам цветов и ширинам"
                    actions={(
                        <>
                            <button className="button secondary" type="button" disabled={exportItems.length === 0} onClick={() => exportStockExcel(exportItems, 'oracal')}>
                                <FileSpreadsheet size={16} /> Excel
                            </button>
                            <button className="button secondary" type="button" disabled={exportItems.length === 0} onClick={() => runPdfExport('oracal')}>
                                <FileText size={16} /> PDF
                            </button>
                        </>
                    )}
                >
                    <div className="table-wrapper">
                        <table className="data-table stock-oracal">
                            <thead>
                                <tr>
                                    <th aria-label="Порядок" />
                                    <th>Цвет</th>
                                    <th>Материал - ширина</th>
                                    <th>Остаток</th>
                                    <th>Минимум</th>
                                    <th>В пути</th>
                                    <th>Статус</th>
                                </tr>
                            </thead>
                            <tbody>
                                {oracalItems.map((item) => (
                                    <tr
                                        key={item.materialId}
                                        className={item.materialId === targetMaterialId ? 'highlighted-row' : undefined}
                                        draggable={orderMode}
                                        onDragStart={() => { setDraggedId(item.materialId); setDraggedGroupKey(null); setDraggedCategoryId(null); }}
                                        onDragOver={(event) => orderMode && event.preventDefault()}
                                        onDrop={() => void reorder(item.materialId)}
                                    >
                                        <td className={orderMode ? 'drag-cell' : undefined}>
                                            {orderMode ? <GripVertical size={17} /> : <Lock size={14} />}
                                        </td>
                                        <td>
                                            <span style={styles.colorCell}>
                                                <i style={{ ...styles.swatch, background: item.colorHex ?? '#777' }} />
                                                <span><strong>{item.colorCode ?? '—'}</strong><small>{item.colorName ?? 'Без названия'}</small></span>
                                            </span>
                                        </td>
                                        <td><strong>{materialDisplayName(item)}</strong><small style={styles.article}>{item.article}</small></td>
                                        <QuantityCell item={item} value={item.currentQuantity} expected />
                                        <td>{formatNumber.format(item.minimumQuantity)} {unitLabel(item.unit)}</td>
                                        <td>{formatNumber.format(item.expectedQuantity)} {unitLabel(item.unit)}</td>
                                        <StatusCell item={item} />
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {!loading && oracalItems.length === 0 && <div style={styles.empty}>Материалы Oracal не найдены.</div>}
                </StockSection>}
            </>}
        </div>
    );
}

function StockSection({
    title,
    subtitle,
    actions,
    children,
}: {
    title: string;
    subtitle: string;
    actions: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="panel stock-section" style={styles.stockSection}>
            <div className="stock-heading" style={styles.sectionHeader}>
                <div><h2>{title}</h2><p>{subtitle}</p></div>
                <div style={styles.exportActions}>{actions}</div>
            </div>
            {children}
        </section>
    );
}

function StockRow({
    item,
    highlighted,
    orderMode,
    onDragStart,
    onDrop,
}: {
    item: StockItem;
    highlighted: boolean;
    orderMode: boolean;
    onDragStart: () => void;
    onDrop: () => void;
}) {
    return (
        <tr
            className={highlighted ? 'highlighted-row' : undefined}
            draggable={orderMode}
            onDragStart={onDragStart}
            onDragOver={(event) => orderMode && event.preventDefault()}
            onDrop={onDrop}
        >
            <td className={orderMode ? 'drag-cell' : undefined}>
                {orderMode ? <GripVertical size={17} /> : <Lock size={14} />}
            </td>
            <td>
                <span style={styles.materialNameWithColor}>
                    {item.colorHex && <i style={{ ...styles.smallSwatch, background: item.colorHex }} title={item.colorName ?? 'Цвет'} />}
                    <strong>{materialDisplayName(item)}</strong>
                </span>
            </td>
            <td>{item.article}</td>
            <QuantityCell item={item} value={item.currentQuantity} expected />
            <td>{formatNumber.format(item.minimumQuantity)} {unitLabel(item.unit)}</td>
            <StatusCell item={item} />
        </tr>
    );
}

function QuantityCell({
    item,
    value,
    expected = false,
}: {
    item: StockItem;
    value: number;
    expected?: boolean;
}) {
    return (
        <td>
            <strong>{formatNumber.format(value)} {unitLabel(item.unit)}</strong>
            {expected && item.expectedQuantity > 0 && (
                <Link className="expected-link" title="Открыть счета и поставки" to="/supplies">
                    +{formatNumber.format(item.expectedQuantity)} {unitLabel(item.unit)} в пути
                </Link>
            )}
        </td>
    );
}

function StatusCell({ item }: { item: StockItem }) {
    return (
        <td>
            <span style={item.currentQuantity <= 0 ? styles.statusEmpty : item.belowMinimum ? styles.statusWarning : styles.statusOk}>
                {item.currentQuantity <= 0
                    ? 'Нет на складе'
                    : item.belowMinimum
                        ? 'Ниже минимума'
                        : 'В норме'}
            </span>
        </td>
    );
}

function buildCategoryGroups(items: StockItem[]) {
    const categories = new Map<string, CategoryGroup>();
    const groups = new Map<string, MaterialGroup>();

    for (const item of items) {
        const category = categories.get(item.categoryId) ?? {
            id: item.categoryId,
            name: item.categoryName,
            materials: [],
        };
        const normalizedName = item.kind === 'Ink'
            ? (item.machineName?.trim() || 'Без станка')
            : normalizeMaterialName(item.materialName);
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

function materialGroupKey(item: StockItem) {
    const name = item.kind === 'Ink'
        ? (item.machineName?.trim() || 'Без станка')
        : normalizeMaterialName(item.materialName);
    return `${item.categoryId}:${name.toLowerCase()}`;
}

function inkColorOrder(value?: string | null) {
    return ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'].indexOf(value ?? '') < 0
        ? 99
        : ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'].indexOf(value ?? '');
}

function normalizeMaterialName(value: string) {
    return value.replace(/\s+-?\s*\d+[.,]\d+\s*м\s*$/i, '').trim();
}

function Stat({
    label,
    value,
    icon,
    warning = false,
}: {
    label: string;
    value: number | string;
    icon: ReactNode;
    warning?: boolean;
}) {
    return (
        <article className="stat-card">
            <div className="stat-icon" style={warning ? styles.warningIcon : undefined}>{icon}</div>
            <div><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div>
        </article>
    );
}

function unitLabel(unit: string) {
    const labels: Record<string, string> = {
        Piece: 'шт.', Meter: 'м', SquareMeter: 'м²', Kilogram: 'кг',
        Liter: 'л', Roll: 'рул.', Sheet: 'лист',
    };
    return labels[unit] ?? unit;
}

const styles: Record<string, CSSProperties> = {
    stats: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14, marginBottom: 15 },
    toolbar: { display: 'flex', gap: 14, alignItems: 'center', justifyContent: 'space-between' },
    categoryNav: { display: 'flex', gap: 9, alignItems: 'center', flexWrap: 'wrap', marginTop: 14 },
    searchBox: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 165, flex: 1, color: 'var(--muted)' },
    searchInput: { width: '100%', border: 0, outline: 0, background: 'transparent', color: 'var(--ink)', font: 'inherit' },
    checkbox: { display: 'flex', gap: 8, alignItems: 'center', color: 'var(--ink)', fontSize: 14 },
    orderHint: { marginTop: 12, display: 'flex', gap: 9, alignItems: 'center', border: '1px solid rgba(95,154,123,.4)', background: 'rgba(95,154,123,.09)', color: 'var(--ink)', borderRadius: 12, padding: '11px 14px' },
    error: { marginTop: 15, border: '1px solid rgba(244,91,105,.35)', background: 'rgba(244,91,105,.08)', color: 'var(--danger)', borderRadius: 12, padding: '12px 14px' },
    stockSection: { marginTop: 18 },
    sectionHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 16 },
    exportActions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
    categoryCard: { border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden', marginBottom: 14, background: 'var(--surface)' },
    categoryHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 17px', borderBottom: '1px solid var(--line)', background: 'rgba(95,154,123,.07)' },
    draggableCategoryHeader: { cursor: 'grab', outline: '1px dashed rgba(95,154,123,.35)', outlineOffset: -5 },
    categoryTitleWrap: { display: 'flex', alignItems: 'center', gap: 11 },
    materialGroup: { padding: '14px 15px 16px' },
    materialGroupTitle: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9, color: 'var(--ink)' },
    colorCell: { display: 'flex', alignItems: 'center', gap: 10 },
    swatch: { width: 28, height: 28, borderRadius: 7, border: '1px solid rgba(255,255,255,.22)', flex: '0 0 auto' },
    smallSwatch: { width: 17, height: 17, borderRadius: 5, border: '1px solid rgba(255,255,255,.25)', flex: '0 0 auto' },
    materialNameWithColor: { display: 'inline-flex', alignItems: 'center', gap: 8 },
    article: { display: 'block', color: 'var(--muted)', marginTop: 3 },
    statusEmpty: { color: 'var(--danger)', fontWeight: 650, fontSize: 13 },
    statusOk: { color: 'var(--good)', fontWeight: 700, fontSize: 13 },
    statusWarning: { color: 'var(--warning)', fontWeight: 700, fontSize: 13 },
    warningIcon: { color: 'var(--warning)' },
    empty: { padding: 28, textAlign: 'center', color: 'var(--muted)' },
};
