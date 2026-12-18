import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, History, Truck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import api from '../api/api';
import type { StockItem } from '../utils/stockCatalog';
import { buildCategoryGroups, optionName, qty, unitLabel } from '../utils/stockGroups';
import { materialDisplayName } from '../utils/material';
import { inkColor } from '../utils/inkColor';

type Section = 'standard' | 'oracal';
type Props = {
    items: StockItem[];
    target: string | null;
    storageKey: string;
    filtered: boolean;
    exports: (section: Section) => ReactNode;
};

export default function CompactStock({ items, target, storageKey, filtered, exports }: Props) {
    const [selection, select] = useState<StockItem | null>(null);
    const [closed, setClosed] = useState<Set<string>>(() => {
        try { return new Set(JSON.parse(localStorage.getItem(storageKey) || '[]')); }
        catch { return new Set(); }
    });
    const [hiddenResults, setHiddenResults] = useState(new Set<string>());
    useEffect(() => setHiddenResults(new Set()), [items, target]);
    const sections = useMemo(() => {
        const ordinary = items.filter(item => item.kind !== 'Oracal641');
        const film = items.filter(item => item.kind === 'Oracal641')
            .sort((a,b) => (a.colorCode || '').localeCompare(b.colorCode || '', 'ru', { numeric: true }));
        return [
            { id: 'standard' as const, label: 'Материалы и чернила', groups: buildCategoryGroups(ordinary) },
            { id: 'oracal' as const, label: 'ORACAL 641', groups: buildCategoryGroups(film) },
        ];
    }, [items]);

    function toggle(id: string, temporary: boolean) {
        const next = new Set(temporary ? hiddenResults : closed);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        if (temporary) return setHiddenResults(next);
        setClosed(next);
        try { localStorage.setItem(storageKey, JSON.stringify([...next])); } catch { /* usable without persistence */ }
    }

    return <div className="compact-stock">
        <div className="stock-guide">
            <span><History size={15}/> Нажмите на остаток, чтобы увидеть историю</span>
            <span><i className="dot danger"/>Нет в наличии</span>
            <span><i className="dot warning"/>Ниже минимума</span>
            <span><Truck size={15}/>В пути</span>
        </div>
        {!items.length && <div className="empty-state">По этим фильтрам ничего не найдено</div>}
        {sections.map(section => section.groups.length > 0 && <section key={section.id}>
            <div className="stock-section-top">
                <h2>{section.label}</h2><div>{exports(section.id)}</div>
            </div>
            {section.groups.map(category => {
                const key = section.id + category.id;
                const containsTarget = target && category.materials.some(group => group.items.some(item => item.materialId === target));
                const autoOpen = filtered || !!containsTarget;
                const open = !(autoOpen ? hiddenResults : closed).has(key);
                const count = category.materials.reduce((sum, group) => sum + group.items.length, 0);
                return <div className="sheet stock-bucket" key={key}>
                    <button className="bucket-title" aria-expanded={open} onClick={() => toggle(key, autoOpen)}>
                        <ChevronDown size={18}/>{category.name}<small>{count} поз.</small>
                    </button>
                    {open && category.materials.map(group => <div key={group.key} className="width-line">
                        <strong>{group.items[0].kind === 'Oracal641' && <i className="tint" style={{ backgroundColor: group.items[0].colorHex || '#888' }}/>}
                            {group.name}</strong>
                        <div className="width-options">
                            {group.items.map(item => {
                                const state = item.currentQuantity <= 0 ? 'danger' : item.belowMinimum ? 'warning' : '';
                                const unit = unitLabel(item.unit);
                                const ink = item.kind === 'Ink';
                                return <button key={item.materialId} title={item.article + ' · минимум ' + qty.format(item.minimumQuantity) + ' ' + unit}
                                    className={'width-card ' + state + (item.materialId === target ? ' highlighted-row' : '')}
                                    onClick={() => select(item)}>
                                    <span>{optionName(item)}</span>
                                    <b style={ink ? inkColor(item.colorName || '', item.colorHex) : undefined}>
                                        {state && <i className={'dot ' + state} aria-label={state === 'danger' ? 'Нет в наличии' : 'Ниже минимума'}/>}
                                        {qty.format(item.currentQuantity)} {unit}
                                    </b>
                                    {item.expectedQuantity > 0 && <small><Truck size={13}/>+{qty.format(item.expectedQuantity)} {unit}</small>}
                                </button>;
                            })}
                        </div>
                    </div>)}
                </div>;
            })}
        </section>)}
        {selection && <MaterialHistory item={selection} close={() => select(null)}/>}
    </div>;
}

type Movement = {
    id: string; materialId: string; displayType: string; documentNumber?: string; createdAtUtc: string;
    userName: string; quantityBefore: number; quantityAfter: number; quantityChange: number;
};
type Journal = { items: Movement[]; totalPages: number };
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });

function MaterialHistory({ item, close }: { item: StockItem; close: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [page, setPage] = useState(1);
    const [journal, setJournal] = useState<Journal | null>(null);
    const [error, setError] = useState(false);
    const [attempt, retry] = useState(0);
    const {user} = useAuth();
    const [inventory, setInventory] = useState(user?.role === 'Administrator');
    const oracal = item.kind === 'Oracal641';
    const unit = unitLabel(item.unit);
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        return () => node.close();
    }, []);
    useEffect(() => {
        if (inventory) return;
        const controller = new AbortController();
        api.get('/users/me/access', { signal: controller.signal }).then(({data}) =>
            setInventory(Boolean(oracal ? data.canInventoryOracal : data.canInventoryStandard))
        ).catch(() => undefined);
        return () => controller.abort();
    }, [oracal, inventory]);
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        setError(false);
        setJournal(null);
        api.get<Journal>('/operations/journal', { params: { materialId: item.materialId, page, pageSize: 10 }, signal, timeout: 15000 })
            .then(({data}) => {
                if (!signal.aborted) setJournal({ ...data, items: data.items.filter(op => op.materialId === item.materialId) });
            }).catch(() => { if (!signal.aborted) setError(true); });
        return () => controller.abort();
    }, [page, item.materialId, attempt]);
    return <dialog ref={dialog} className="work-dialog history-drawer" aria-label="История материала"
        onCancel={close} onClick={event => { if (event.target === event.currentTarget) close(); }}>
        <div>
            <header><span>{item.article}</span><button aria-label="Закрыть" onClick={close}><X size={20}/></button></header>
            <h2>{materialDisplayName(item)}</h2>
            <p>{item.categoryName}</p>
            <div className="summary-cells">
                {([['Остаток',item.currentQuantity],['Минимум',item.minimumQuantity],['В пути',item.expectedQuantity]] as const)
                    .map(([label, amount]) => <div key={label}>{label}<b>{qty.format(amount)} {unit}</b></div>)}
            </div>
            {inventory && item.isActive && <Link className="button primary"
                to={(oracal ? '/inventory/oracal' : '/inventory') + '?material=' + encodeURIComponent(item.materialId)}>
                Пересчитать позицию
            </Link>}
            <h3>История движения</h3>
            {error ? <button className="button secondary" onClick={() => retry(v => v + 1)}>Ошибка загрузки · Повторить</button>
                : !journal ? <p role="status">Загрузка…</p> : !journal.items.length && <p>Операций пока нет</p>}
            {journal?.items.map(op => <div className="movement" key={op.id}>
                <span><strong>{op.displayType} {op.documentNumber}</strong>
                    <small>{dateFormat.format(new Date(op.createdAtUtc))} · {op.userName}</small></span>
                <span><b className={op.quantityChange < 0 ? 'danger' : 'good-text'}>{op.quantityChange > 0 ? '+' : ''}{qty.format(op.quantityChange)} {unit}</b>
                    <small>{qty.format(op.quantityBefore)} → {qty.format(op.quantityAfter)}</small></span>
            </div>)}
            {journal && journal.totalPages > 1 && <footer>
                <button disabled={page <= 1} aria-label="Назад" onClick={() => setPage(page - 1)}><ChevronLeft/></button>
                {page} / {journal.totalPages}
                <button disabled={page >= journal.totalPages} aria-label="Далее" onClick={() => setPage(page + 1)}><ChevronRight/></button>
            </footer>}
        </div>
    </dialog>;
}
