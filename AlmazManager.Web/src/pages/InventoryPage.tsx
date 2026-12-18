import { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, CheckCheck, ChevronRight, Minus, Plus, RotateCcw, Search, X } from 'lucide-react';
import { isAxiosError } from 'axios';
import api from '../api/api';
import { useAuth } from '../auth/AuthContext';
import { readStock, searchIndex, selectStock, type CatalogPage, type StockItem } from '../utils/stockCatalog';
import { buildCategoryGroups, optionName, qty, unitLabel } from '../utils/stockGroups';
import { materialDisplayName } from '../utils/material';
import { inkColor } from '../utils/inkColor';
import { actual, factor, increment, matchesDocument, summarize, type Count, type Draft, type Entry } from '../utils/counts';

type Filter = 'all' | 'open' | 'counted' | 'changed' | 'problems';
type DocumentResult = { id: string; number: string; status: string; items: Count[] };
const empty: Draft = { entries: {}, comment: '' };
const difference = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero', maximumFractionDigits: 3 });

function restore(key: string): Draft {
    if (!key) return empty;
    try {
        const saved = JSON.parse(localStorage.getItem(key) || 'null') as Draft | null;
        if (saved && typeof saved.comment === 'string' && saved.entries &&
            Object.values(saved.entries).every(entry => typeof entry.value === 'string' && Number.isFinite(entry.expected))) {
            return saved;
        }
    } catch { /* Storage may be disabled in a private browser. */ }
    return empty;
}

function persist(key: string, value: Draft) {
    if (!key) return false;
    try {
        if (value.pending || value.comment || Object.keys(value.entries).length) localStorage.setItem(key, JSON.stringify(value));
        else localStorage.removeItem(key);
        return true;
    } catch { return false; }
}

function message(error: unknown) {
    if (isAxiosError(error)) return error.response?.data?.message ?? error.response?.data?.title ?? 'Нет ответа от сервера. Проверьте соединение и журнал документов.';
    return error instanceof Error ? error.message : 'Не удалось выполнить операцию.';
}

async function catalog(signal?: AbortSignal) {
    const items = await readStock(async page => (await api.get<CatalogPage>('/stocks/catalog',
        { params: { page, pageSize: 2000 }, signal, timeout: 30000 })).data);
    return items.filter(item => item.isActive);
}

export default function InventoryPage({ oracal = false }: { oracal?: boolean }) {
    const { user } = useAuth();
    const [params, setParams] = useSearchParams();
    const target = params.get('material');
    const storageKey = user?.id ? ['almaz.count.v1', api.defaults.baseURL, user.id, oracal ? 'film' : 'all'].join(':') : '';
    const [draft, setDraft] = useState<Draft>(() => restore(storageKey));
    const [stored, setStored] = useState(!!storageKey);
    const [stock, setItems] = useState<StockItem[] | null>(null);
    const [filter, setFilter] = useState<Filter>('all');
    const [category, setCategory] = useState('');
    const [search, setSearch] = useState('');
    const [focus, setFocus] = useState('');
    const [revision, reload] = useState(0);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [saving, setSaving] = useState(false);
    const review = useRef<HTMLDialogElement>(null);
    const lock = useRef(false);
    const loaded = useRef(false);

    useEffect(() => {
        if (loaded.current) setStored(persist(storageKey, draft));
        loaded.current = true;
    }, [draft, storageKey]);

    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        setItems(null);
        setError('');
        void (async () => {
            const all = await catalog(signal);
            let filmAllowed = oracal || user?.role === 'Administrator';
            if (!filmAllowed && all.some(item => item.kind === 'Oracal641')) {
                const access = await api.get('/users/me/access', { signal, timeout: 15000 });
                filmAllowed = !!access.data.canInventoryOracal;
            }
            if (!signal.aborted) setItems(all.filter(item => item.kind === 'Oracal641' ? filmAllowed : !oracal));
        })().catch(err => { if (!signal.aborted) setError(message(err)); });
        return () => controller.abort();
    }, [revision, oracal, user?.role]);

    // A successful post may have updated the live stock before its response was lost.
    // Review that document against its original quantities, even after a reload.
    const items = useMemo(() => draft.pending ? stock?.map(item => {
        const entry = draft.entries[item.materialId];
        return entry ? { ...item, currentQuantity: entry.expected } : item;
    }) ?? null : stock, [stock, draft.pending, draft.entries]);
    const index = useMemo(() => searchIndex(items ?? []), [items]);
    const byId = useMemo(() => new Map(items?.map(item => [item.materialId, item])), [items]);
    const categories = useMemo(() => new Map(items?.map(item => [item.categoryId, item.categoryName])), [items]);
    const summary = useMemo(() => summarize(items ?? [], draft.entries), [items, draft.entries]);
    const { counts, changed, conflicts, invalid, missing, shortages } = summary;
    const problems = conflicts.size + invalid.size;
    const total = items?.length ?? 0;
    const filters: [Filter, string, number][] = [
        ['all', 'Все', total], ['open', 'Не проверено', total - counts.length],
        ['counted', 'Проверено', counts.length], ['changed', 'Расхождения', changed.size],
    ];
    if (problems) filters.push(['problems', 'Проверить заново', problems]);

    const groups = useMemo(() => {
        const visible = selectStock(index, search, false, null).filter(item => {
            const id = item.materialId;
            if (target && id !== target || category && item.categoryId !== category) return false;
            if (id === focus || filter === 'all') return true;
            if (filter === 'problems') return invalid.has(id) || conflicts.has(id);
            if (filter === 'changed') return changed.has(id);
            const counted = !!draft.entries[id] && !invalid.has(id);
            return filter === 'open' ? !counted : counted;
        });
        if (oracal) visible.sort((a,b) => (a.colorCode || '').localeCompare(b.colorCode || '', 'ru', { numeric: true }));
        return buildCategoryGroups(visible);
    }, [index, search, category, filter, target, focus, invalid, conflicts, changed, draft.entries, oracal]);

    const edit = useCallback((item: StockItem, value: string) => {
        if (lock.current) return;
        setSuccess('');
        setError('');
        setDraft(current => {
            if (current.pending) return current;
            const entries = { ...current.entries };
            if (value === '') delete entries[item.materialId];
            else entries[item.materialId] = { value, expected: item.currentQuantity };
            return { ...current, entries };
        });
    }, []);

    function clearFilters() {
        setCategory('');
        setSearch('');
        setFilter('all');
        setFocus('');
        if (target) setParams({});
    }

    function reset() {
        const prompt = draft.pending
            ? 'Очистить локальный подсчёт? Сохранённый на сервере документ останется в журнале.'
            : 'Удалить подсчёт и комментарий на этом устройстве?';
        if (!window.confirm(prompt)) return;
        setDraft(empty);
        setError('');
        setSuccess('');
        clearFilters();
        reload(v => v + 1);
    }

    async function stockChanged() {
        const fresh = new Map((await catalog()).map(item => [item.materialId, item]));
        const changed = counts.some(line => fresh.get(line.materialId)?.currentQuantity !== line.expectedQuantity);
        if (changed) setItems(current => current?.flatMap(item => fresh.get(item.materialId) ?? []) ?? []);
        return changed;
    }

    async function submit() {
        if (lock.current || !counts.length || problems || missing.size) return;
        lock.current = true;
        setSaving(true);
        setError('');
        let pending = draft.pending;
        try {
            let doc: DocumentResult;
            if (pending) {
                doc = (await api.get<DocumentResult>('/inventory-documents/' + pending.id, { timeout: 20000 })).data;
            } else {
                if (await stockChanged()) {
                    review.current?.close();
                    clearFilters();
                    throw new Error('Остатки изменились. Проверьте отмеченные позиции перед проведением.');
                }
                doc = (await api.post<DocumentResult>('/inventory-documents', {
                    comment: draft.comment.trim() || (oracal ? 'Инвентаризация ORACAL 641' : 'Инвентаризация склада'),
                    items: counts.map(({ materialId, actualQuantity }) => ({ materialId, actualQuantity })),
                }, { timeout: 30000 })).data;
                pending = { id: doc.id, number: doc.number };
                const next = { ...draft, pending };
                persist(storageKey, next);
                setDraft(next);
            }
            if (doc.id !== pending.id || !matchesDocument(counts, doc.items) || doc.status === 'Cancelled') {
                throw new Error('Состав или статус документа изменился. Проверьте его в журнале. Повторное проведение остановлено.');
            }
            if (doc.status === 'Draft') {
                if (draft.pending && await stockChanged()) {
                    throw new Error('Остатки изменились после создания документа. Проведение остановлено. Проверьте документ в журнале.');
                }
                doc = (await api.post<DocumentResult>('/inventory-documents/' + doc.id + '/post', undefined, { timeout: 30000 })).data;
            }
            if (doc.status !== 'Posted') throw new Error('Сервер не подтвердил проведение. Проверьте документ.');
            persist(storageKey, empty);
            setDraft(empty);
            review.current?.close();
            clearFilters();
            window.scrollTo(0, 0);
            setSuccess('Проведён документ ' + doc.number + '. Проверено позиций — ' + counts.length + '.');
            reload(v => v + 1);
        } catch (e) {
            setError(message(e));
        } finally {
            lock.current = false;
            setSaving(false);
        }
    }

    const busy = saving || !!draft.pending;
    const hasDraft = !!(draft.pending || draft.comment || Object.keys(draft.entries).length);
    const canReview = counts.length > 0 && !problems && !missing.size && !saving;
    return <div className="page count-page">
        <div className="page-heading">
            <div><h1>{oracal ? 'Пересчёт ORACAL' : 'Инвентаризация'}</h1>
                <p>{!stored ? 'Локальное сохранение недоступно' : hasDraft ? 'Черновик сохранён на этом устройстве' : 'Нажмите на ширину для подсчёта или введите факт'}</p>
            </div>
            <div className="heading-actions">
                <button className="button secondary" disabled={saving || !hasDraft} onClick={reset}><RotateCcw size={15}/>Сбросить</button>
                <button className="button primary" disabled={!canReview} onClick={() => review.current?.showModal()}>
                    {draft.pending ? 'Проверить документ' : 'Проверить итоги'}<ChevronRight size={17}/>
                </button>
            </div>
        </div>
        {success && <div role="status" className="form-message success">{success}</div>}
        {error && <div role="alert" className="form-message error">{error} {!items &&
            <button className="button secondary" onClick={() => reload(v => v + 1)}>Повторить</button>}</div>}
        {!items && !error && <div className="empty-state">Загрузка остатков…</div>}
        {items && <>
            {draft.pending && <p className="form-message error">Документ {draft.pending.number} уже создан. Показаны остатки на момент подсчёта. Нажмите «Проверить документ» или откройте его <Link to={'/documents?document=' + draft.pending.id}>в журнале</Link>.</p>}
            {missing.size > 0 && <p className="form-message error">Недоступных позиций в черновике — {missing.size}.
                <button className="button secondary" disabled={busy} onClick={() => {
                    if (!window.confirm('Удалить из подсчёта только недоступные позиции?')) return;
                    const entries = { ...draft.entries };
                    missing.forEach(id => delete entries[id]);
                    setDraft({ ...draft, entries });
                }}>Убрать недоступные</button></p>}
            <section className="sheet count-progress">
                <div><strong>{counts.length} из {total}</strong> проверено<span>{total ? Math.floor(counts.length * 100 / total) : 0}%</span></div>
                <progress value={counts.length} max={total || 1} aria-label="Прогресс инвентаризации"/>
                <div className="filter-chips">
                    {filters.map(([id, name, count]) => <button key={id} aria-pressed={id === filter} onClick={() => {
                        setFocus(''); setFilter(id); if (target) setParams({});
                        if (id === 'problems') { setSearch(''); setCategory(''); }
                    }}>{name} <b>{count}</b></button>)}
                </div>
            </section>
            <div className="count-tools">
                <label><Search size={17}/><input aria-label="Поиск для подсчёта" type="search" placeholder="Поиск по названию, ширине или цвету"
                    value={search} onChange={event => { setSearch(event.target.value); if (target) setParams({}); }}/></label>
                {!oracal && <select aria-label="Категория" value={category} onChange={event => {
                    setCategory(event.target.value); if (target) setParams({});
                }}><option value="">Все категории</option>
                    {[...categories].map(([id,name]) => <option value={id} key={id}>{name}</option>)}
                </select>}
                {(target || category || search || filter !== 'all') && <button className="button secondary" onClick={clearFilters}>
                    {target ? 'Показать весь склад' : 'Сбросить фильтры'}
                </button>}
            </div>
            {!groups.length && <div className="empty-state">Нет позиций для этого фильтра</div>}
            {groups.map(group => <section key={group.id} className="count-category">
                <h2>{group.name}</h2>
                {group.materials.map(material => <div key={material.key} className="count-line">
                    <h3>{material.items[0].kind === 'Oracal641' && <i className="tint" style={{ backgroundColor: material.items[0].colorHex || '#888' }}/>}
                        {material.name}</h3>
                    <div className="count-options">{material.items.map(item => <Counter key={item.materialId} item={item}
                        entry={draft.entries[item.materialId]} edit={edit} focus={setFocus} disabled={busy}/>)}</div>
                </div>)}
            </section>)}
            {total > 0 && <div className="count-footer">
                <span>Проверено <b>{counts.length} / {total}</b></span>
                <button className="button primary" disabled={!canReview} onClick={() => review.current?.showModal()}>{draft.pending ? 'Проверить документ' : 'Проверить итоги'}<ChevronRight size={16}/></button>
            </div>}
        </>}
        <dialog ref={review} className="work-dialog review" aria-label="Итоги инвентаризации"
            onCancel={event => { if (saving) event.preventDefault(); }}>
            <div>
                <header><h2>Итоги инвентаризации</h2><button aria-label="Закрыть" disabled={saving} onClick={() => review.current?.close()}><X size={20}/></button></header>
                <div className="summary-cells">
                    <div>Совпало<b>{counts.length - changed.size}</b></div>
                    <div>Недостача<b className="danger">{shortages}</b></div>
                    <div>Излишек<b className="good-text">{changed.size - shortages}</b></div>
                </div>
                <p>Проверено {counts.length} из {total}. {total > counts.length && 'Остальные позиции останутся без изменений.'}</p>
                <div className="review-lines">
                    {counts.map(line => {
                        const item = byId.get(line.materialId)!;
                        return <div className="movement" key={line.materialId}>
                            <span>{materialDisplayName(item)}<small>{item.article}</small></span>
                            <span><b>{qty.format(line.expectedQuantity)} → {qty.format(line.actualQuantity)} {unitLabel(item.unit)}</b>
                                <small>{changed.has(line.materialId) ? difference.format(line.actualQuantity - line.expectedQuantity) : 'Совпало'}</small></span>
                        </div>;
                    })}
                </div>
                <textarea aria-label="Комментарий" placeholder="Комментарий к инвентаризации" disabled={busy}
                    value={draft.comment} onChange={e => setDraft({ ...draft, comment: e.target.value })}/>
                {error && <p role="alert" className="form-message error">{error}</p>}
                {draft.pending && <p>Повторная проверка документа {draft.pending.number}. Новый документ не создаётся.</p>}
                <footer><button className="button secondary" disabled={saving} onClick={() => review.current?.close()}>Назад</button>
                    <button className="button primary" disabled={!canReview} onClick={submit}><CheckCheck size={17}/>
                        {saving ? 'Проверка…' : draft.pending ? 'Проверить и провести' : 'Провести'}
                    </button></footer>
            </div>
        </dialog>
    </div>;
}

const Counter = memo(function Counter({ item, entry, edit, focus, disabled }: {
    item: StockItem; entry?: Entry; disabled: boolean;
    edit: (item: StockItem, value: string) => void; focus: (id: string) => void;
}) {
    const { kind, currentQuantity: expected } = item;
    const unit = unitLabel(item.unit);
    const value = entry ? actual(kind, entry.value) : null;
    const conflict = !!entry && expected !== entry.expected;
    const delta = value === null ? 0 : value - expected;
    const invalid = !!entry && value === null;
    const status = conflict || invalid ? 'warning' : !entry ? '' : delta < 0 ? 'danger' : 'good-text';
    const set = (next: number) => edit(item, String(next).replace('.', ','));
    const step = (direction: number) => set(increment(kind, value ?? 0, direction));
    const label = materialDisplayName(item);
    const stepLabel = qty.format(1 / factor(kind));
    return <article className={'sheet counter' + (entry ? ' checked' : '')} aria-label={label}
        onFocus={() => focus(item.materialId)} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) focus('');
        }}>
        <div className="counter-title">
            <button type="button" className="count-option" title={'Добавить ' + stepLabel + ' · ' + item.article}
                style={kind === 'Ink' ? inkColor(item.colorName || '', item.colorHex) : undefined}
                onClick={() => step(1)} disabled={disabled || invalid || conflict}>{optionName(item)}</button>
            <button className="undo-count" disabled={!entry || disabled} aria-label={'Сбросить ' + label} onClick={() => edit(item, '')}><RotateCcw size={15}/></button>
        </div>
        <div className="expected">По системе <b>{qty.format(expected)} {unit}</b></div>
        <div className="stepper">
            <button aria-label={'Уменьшить на ' + stepLabel} disabled={disabled || conflict || !value} onClick={() => step(-1)}><Minus size={17}/></button>
            <input aria-label={'Факт · ' + label} inputMode={kind === 'Standard' ? 'numeric' : 'decimal'} disabled={disabled}
                placeholder="Факт" aria-invalid={invalid} value={entry?.value ?? ''}
                onFocus={event => event.target.select()} onChange={event => edit(item, event.target.value)}/>
            <button aria-label={'Добавить ' + stepLabel} disabled={disabled || conflict || invalid} onClick={() => step(1)}><Plus size={17}/></button>
        </div>
        {!entry ? <div className="count-shortcuts">
            <button disabled={disabled} onClick={() => { set(expected); focus(''); }}><Check size={15}/>Совпадает</button>
            {expected !== 0 && <button disabled={disabled} onClick={() => { set(0); focus(''); }}>Ноль</button>}
        </div> : <div className={'count-result ' + status}>
            {conflict ? <button disabled={disabled} onClick={() => edit(item, '')}>Остаток изменён · сбросить</button>
                : invalid ? 'Нужен шаг ' + stepLabel
                : delta === 0 ? 'Совпало' : (delta > 0 ? 'Излишек ' : 'Недостача ') + difference.format(delta) + ' ' + unit}
        </div>}
    </article>;
});
