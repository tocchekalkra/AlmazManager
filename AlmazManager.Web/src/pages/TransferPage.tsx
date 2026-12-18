import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { ArrowDownToLine, ArrowUpFromLine, Check, ChevronRight, ClipboardList, History,
    Minus, Plus, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import api from '../api/api';
import { useAuth } from '../auth/AuthContext';
import TransferCatalog from '../components/TransferCatalog';
import { readStock, type CatalogPage, type StockItem } from '../utils/stockCatalog';
import { qty, unitLabel } from '../utils/stockGroups';
import { materialDisplayName } from '../utils/material';
import { actual, factor, increment } from '../utils/counts';
import { newTransfer, previewTransfer, recentDocuments, repeatTransfer, requestBody, unchanged,
    type Direction, type Rows, type Transfer, type WarehouseDocument } from '../utils/transfers';
import '../styles/transfers.css';

async function catalog(signal?: AbortSignal) {
    const all = await readStock(async page => (await api.get<CatalogPage>('/stocks/catalog',
        { params: { page, pageSize: 2000 }, signal, timeout: 30000 })).data);
    return all.filter(item => item.isActive);
}

function restore(key: string) {
    try {
        const draft: Transfer = key && JSON.parse(sessionStorage.getItem(key) || 'null');
        if (draft && draft.values && Object.values(draft.values).every(v => typeof v === 'string') &&
            [draft.date, draft.party, draft.invoice, draft.comment].every(v => typeof v === 'string')) return draft;
    } catch { /* The form also works without storage. */ }
    return newTransfer();
}

function message(error: unknown) {
    if (isAxiosError(error)) return error.response?.data?.message || error.response?.data?.title ||
        'Не удалось получить ответ. Проверьте соединение и журнал документов.';
    return error instanceof Error ? error.message : 'Ошибка загрузки. Попробуйте ещё раз.';
}

function totals(rows: Rows) {
    const units = new Map<string, number>();
    for (const {item,quantity} of rows) {
        if (!item || !quantity) continue;
        const unit = unitLabel(item.unit);
        units.set(unit, (units.get(unit) || 0) + quantity);
    }
    return [...units].map(([unit,amount]) => qty.format(amount) + ' ' + unit).join(' · ');
}

export default function TransferPage({type}: { type: Direction }) {
    const {user} = useAuth();
    const prefix = user?.id ? ['almaz.transfer.v1', api.defaults.baseURL, user.id].join(':') : '';
    return <TransferForm key={prefix + type} type={type} prefix={prefix}/>;
}

function TransferForm({type, prefix}: {type: Direction; prefix: string}) {
    const issue = type === 'Issue';
    const title = issue ? 'Расход' : 'Приход';
    const Icon = issue ? ArrowUpFromLine : ArrowDownToLine;
    const key = prefix && prefix + ':' + type;
    const [draft, setDraft] = useState<Transfer>(() => restore(key));
    const [stored, setStored] = useState(!!key);
    const [favorites, favorite] = useState<Set<string>>(() => {
        try { return new Set(prefix ? JSON.parse(localStorage.getItem(prefix) || '[]') : []); }
        catch { return new Set(); }
    });
    const [stock, setStock] = useState<StockItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [revision, refresh] = useState(0);
    const [recent, setRecent] = useState<WarehouseDocument[] | null>(null);
    const [historyError, setHistoryError] = useState('');
    const [success, setSuccess] = useState<WarehouseDocument | null>(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [basket, showBasket] = useState(false);
    const [lineSearch, findLine] = useState('');
    const lock = useRef(false);
    const review = useRef<HTMLDialogElement>(null);
    const history = useRef<HTMLDialogElement>(null);
    const pending = draft.pendingId;
    const disabled = !!pending || saving;
    const byId = useMemo(() => new Map(stock.map(item => [item.materialId, item])), [stock]);
    const rows = useMemo(() => previewTransfer(type, draft.values, byId), [draft.values, type, byId]);
    const lineQuery = lineSearch.trim().toLowerCase().replaceAll('ё', 'е').replaceAll(',', '.');
    const shown = !lineQuery ? rows : rows.filter(({item, error}) => error || (item &&
        (materialDisplayName(item) + ' ' + item.article + ' ' + item.categoryName)
            .toLowerCase().replaceAll('ё', 'е').replaceAll(',', '.').includes(lineQuery)));
    const dirty = Boolean(rows.length || draft.party || draft.comment || draft.invoice || pending);
    const ready = !saving && (pending || (!!rows.length && !rows.some(r => r.error) && !loadError && !loading));

    function storeDraft(value: Transfer) {
        if (!key) return;
        try {
            if (value.pendingId || Object.keys(value.values).length || value.party || value.invoice || value.comment)
                sessionStorage.setItem(key, JSON.stringify(value));
            else sessionStorage.removeItem(key);
        } catch { setStored(false); }
    }

    function update(value: Transfer) {
        if (Object.keys(value.values).length < 6) findLine('');
        storeDraft(value);
        setDraft(value);
        setError('');
        setSuccess(null);
    }

    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        setLoading(true);
        setLoadError('');
        catalog(signal).then(items => {
            if (!signal.aborted) setStock(items);
        }).catch(e => {
            if (!signal.aborted) setLoadError(message(e));
        }).finally(() => { if (!signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [revision]);

    function toggle(id: string) {
        const next = new Set(favorites);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        favorite(next);
        try { if (prefix) localStorage.setItem(prefix, JSON.stringify([...next])); }
        catch { setError('Избранное доступно только до закрытия страницы.'); }
    }

    function edit(id: string, value: string | null) {
        if (disabled) return;
        const values = { ...draft.values };
        if (value === null) delete values[id];
        else values[id] = value;
        update({ ...draft, values });
    }

    function add(item: StockItem) {
        const {materialId: id, kind, currentQuantity} = item;
        const amount = actual(kind, draft.values[id] || '0') ?? 0;
        // A tile adds up to one unit. Fractional stock can be selected in full.
        const scale = factor(kind);
        const step = issue ? Math.min(scale, Math.floor((currentQuantity - amount) * scale + 1e-8)) : scale;
        if (step <= 0) return;
        findLine('');
        edit(id, String(increment(kind, amount, step)).replace('.', ','));
    }

    async function openHistory() {
        if (!history.current?.open) history.current?.showModal();
        setHistoryError('');
        setRecent(null);
        try {
            const result = await api.get<WarehouseDocument[]>('/documents', { timeout: 25000 });
            setRecent(recentDocuments(result.data, type));
        } catch (e) { setHistoryError(message(e)); }
    }

    function repeat(doc: WarehouseDocument) {
        if (disabled || (dirty && !window.confirm('Заменить текущий черновик позициями выбранного документа?'))) return;
        try {
            findLine('');
            update(repeatTransfer(doc));
            history.current?.close();
            showBasket(true);
            window.scrollTo(0,0);
        } catch (e) { setHistoryError(message(e)); }
    }

    function clear() {
        if (!window.confirm(pending ? 'Убрать документ из этой вкладки? Он останется в журнале.' : 'Очистить черновик вместе с реквизитами?')) return;
        update(newTransfer());
        showBasket(false);
        if (pending) refresh(n => n + 1);
    }

    async function submit() {
        if (lock.current || !ready || !draft.date) return;
        lock.current = true;
        setError('');
        setSaving(true);
        let id = pending;
        try {
            let doc: WarehouseDocument | undefined;
            if (id) {
                doc = (await api.get<WarehouseDocument>('/documents/' + id, { timeout: 20000 })).data;
                if (doc.id !== id || !unchanged(doc, type, draft)) throw new Error('Документ изменён. Проверьте его в журнале.');
            }
            if (!doc || doc.status === 'Draft') {
                const fresh = await catalog();
                setStock(fresh);
                const current = previewTransfer(type, draft.values, new Map(fresh.map(i => [i.materialId, i])));
                if (current.some((row,i) => row.error || row.item?.currentQuantity !== rows[i].item?.currentQuantity)) {
                    throw new Error('Остатки изменились. Проверьте новые значения перед проведением.');
                }
                if (!doc) {
                    const body = requestBody(type, draft, current);
                    doc = (await api.post<WarehouseDocument>('/documents', body, { timeout: 30000 })).data;
                    id = doc.id;
                    if (!id) throw new Error('Номер документа не получен. Проверьте журнал.');
                    const next = { ...draft, pendingId: id };
                    storeDraft(next);
                    setDraft(next);
                    if (!unchanged(doc, type, draft)) throw new Error('Документ отличается от черновика. Проверьте журнал.');
                }
                if (doc.status === 'Draft') {
                    doc = (await api.post<WarehouseDocument>('/documents/' + id + '/post', undefined, { timeout: 30000 })).data;
                }
            }
            if (doc.status !== 'Posted' || doc.id !== id) throw new Error('Проведение не подтверждено. Проверьте статус в журнале.');
            update(newTransfer());
            setSuccess(doc);
            review.current?.close();
            setStock([]);
            showBasket(false);
            refresh(n => n + 1);
            window.scrollTo(0, 0);
        } catch (e) {
            setError(message(e));
        } finally {
            lock.current = false;
            setSaving(false);
        }
    }

    function switchView(show: boolean) {
        showBasket(show);
        window.scrollTo(0, 0);
    }

    return <div className={'page transfers' + (basket ? ' show-cart' : '')}>
        <div className="page-heading">
            <div><h1>{title} материалов</h1>
                <p>Нажмите на ширину или цвет, чтобы добавить в документ.</p></div>
            <div className="heading-actions">
                <button className="button secondary" onClick={openHistory}><History size={16}/>Повторить операцию</button>
                <button className="button secondary" disabled={saving || loading} onClick={() => refresh(n => n + 1)}
                    aria-label="Обновить остатки"><RefreshCw size={16}/></button>
            </div>
        </div>
        {success && <div role="status" className="form-message success">Проведён документ <Link to={'/documents?document=' + success.id}>{success.number}</Link>.</div>}
        {loadError && <p role="alert" className="form-message error">{loadError} Обновите остатки.</p>}
        {error && <p role="alert" className="form-message error">{error}</p>}
        {pending && <p className="form-message error">Документ уже создан. Проверьте статус в итогах или <Link to={'/documents?document=' + pending}>в журнале</Link>.</p>}
        {loading && !stock.length && <div className="empty-state">Загрузка материалов…</div>}
        <div className="transfer-grid">
            <TransferCatalog items={stock} values={draft.values} favorites={favorites} add={add} toggle={toggle}
                issue={issue} disabled={disabled || loading || !!loadError}/>
            <aside className="sheet transfer-cart" aria-label="Состав документа">
                <header><Icon size={19}/><h2>{title}</h2><span>{rows.length} поз.</span>
                    {dirty && <button aria-label="Очистить черновик" disabled={saving} onClick={clear}><RotateCcw size={16}/></button>}
                </header>
                {draft.source && <p className="repeat-note">Из документа {draft.source}. Проверьте доступные позиции и реквизиты.</p>}
                {rows.length >= 6 && <label className="line-search">
                    <input type="search" aria-label="Поиск в документе" placeholder="Поиск в документе" value={lineSearch}
                        onChange={event => findLine(event.target.value)}/>
                    {lineQuery && <small>Показано {shown.length} из {rows.length}. Итоги по всем позициям.</small>}
                </label>}
                {!rows.length ? <div className="cart-empty">
                    <ClipboardList size={32} strokeWidth={1.4}/><strong>Документ пока пуст</strong>
                    <span>Выберите материалы в каталоге или повторите одну из последних операций.</span>
                </div> : <div className="cart-lines">
                    {shown.map(({materialId: id, raw, item, quantity, error, after}) => {
                        const name = item ? materialDisplayName(item) : 'Недоступный материал';
                        const unit = item ? unitLabel(item.unit) : '';
                        const step = item ? 1 / factor(item.kind) : 1;
                        const move = (delta: number) => item && edit(id, String(increment(item.kind, quantity || 0, delta)).replace('.', ','));
                        return <article key={id} className="cart-line">
                            <div><strong>{name}</strong><button disabled={disabled} aria-label={'Убрать ' + name} onClick={() => edit(id,null)}><Trash2 size={16}/></button></div>
                            {item && <div><div className="stepper">
                                <button aria-label={'Уменьшить ' + name} disabled={disabled || !quantity || quantity <= step} onClick={() => move(-1)}><Minus size={16}/></button>
                                <input aria-label={'Количество · ' + name} aria-invalid={!!error} disabled={disabled}
                                    value={raw} inputMode={item.kind === 'Standard' ? 'numeric' : 'decimal'} onFocus={e => e.target.select()} onChange={e => edit(id,e.target.value)}/>
                                <button aria-label={'Увеличить ' + name} disabled={disabled || (quantity == null && !!raw) || (issue && increment(item.kind,quantity || 0,1) > item.currentQuantity)}
                                    onClick={() => move(1)}><Plus size={16}/></button>
                            </div>
                            <span>{unit}</span>
                            <small>{qty.format(item.currentQuantity)}{!pending && after !== null && ' → ' + qty.format(after)} {unit}</small></div>}
                            {error && !pending && <p className="low">{error}</p>}
                        </article>;
                    })}
                </div>}
                <div className="cart-base">
                    {rows.length > 0 && <div className="cart-total"><span>Итого</span><strong>{totals(rows)}</strong></div>}
                    <button className="button primary" disabled={!ready} onClick={() => { setError(''); review.current?.showModal(); }}>
                        {pending ? 'Проверить документ' : 'Проверить и оформить'}<ChevronRight size={17}/>
                    </button>
                    {dirty && <small>{stored ? 'Черновик сохранён в этой вкладке' : 'Черновик доступен до обновления страницы'}</small>}
                </div>
            </aside>
        </div>
        <div className="mobile-cart"><button className="button primary" onClick={() => switchView(!basket)}>
            {basket ? 'К материалам' : title + ' · ' + rows.length + ' поз.'} <b>{totals(rows)}</b><ChevronRight size={17}/></button></div>
        <dialog ref={history} className="work-dialog history-drawer" aria-label="Повторить операцию">
            <div><header><h2>{issue ? 'Последние расходы' : 'Последние приходы'}</h2>
                <button aria-label="Закрыть" onClick={() => history.current?.close()}><X size={20}/></button></header>
                <p>В новый черновик попадут доступные позиции и {issue ? 'получатель' : 'поставщик'}. Проведение нужно подтвердить отдельно.</p>
                {historyError ? <p className="low">{historyError} <button className="button secondary" onClick={openHistory}>Повторить запрос</button></p>
                    : !recent ? <p>Загрузка…</p> : !recent.length && <p>Проведённых документов пока нет.</p>}
                {recent?.map((doc,i) => <article key={doc.id} className="last-transfer">
                    <Link to={'/documents?document=' + doc.id}>{doc.number} ↗</Link>
                    <p>{doc.recipient || doc.supplier || 'Без контрагента'} · {doc.items.length} поз. · {new Date(doc.postedAtUtc || doc.createdAtUtc).toLocaleString('ru-RU')}</p>
                    {doc.comment && <p>{doc.comment}</p>}
                    {doc.items.slice(0,3).map(line => {
                        const item = byId.get(line.materialId);
                        return <div key={line.materialId}>{item ? materialDisplayName(item) : 'Недоступный материал'} × {qty.format(line.quantity)} {item && unitLabel(item.unit)}</div>;
                    })}
                    {doc.items.length > 3 && <p>Ещё {doc.items.length - 3} поз.</p>}
                    <button className="button secondary" disabled={disabled || loading || !!loadError} onClick={() => repeat(doc)}>
                        <RotateCcw size={15}/>{i === 0 ? 'Повторить последнюю' : 'В черновик'}</button>
                </article>)}
                <Link to={'/documents?type=' + type}>Все документы →</Link>
            </div>
        </dialog>
        <dialog ref={review} className="work-dialog review" aria-label="Проверка документа" onCancel={e => { if (saving) e.preventDefault(); }}>
            <div><header><h2>{title} · {rows.length} поз.</h2><button aria-label="Закрыть" disabled={saving} onClick={() => review.current?.close()}><X size={20}/></button></header>
                <div className="transfer-fields">
                    <label>{issue ? 'Получатель' : 'Поставщик'}<input value={draft.party} disabled={disabled} maxLength={250}
                        onChange={e => update({ ...draft, party: e.target.value })}/></label>
                    <label>Дата документа<input type="date" disabled={disabled} value={draft.date} onChange={e => update({ ...draft, date: e.target.value })}/></label>
                    {!issue && <label>Номер накладной<input value={draft.invoice} maxLength={100} disabled={disabled} onChange={e => update({ ...draft, invoice: e.target.value })}/></label>}
                    <label>Комментарий<input value={draft.comment} maxLength={1000} disabled={disabled} onChange={e => update({ ...draft, comment: e.target.value })}/></label>
                </div>
                <div className="review-lines">{rows.map(({materialId, item, raw, error, after}) =>
                    <div className="movement" key={materialId}>
                        <span>{item ? materialDisplayName(item) : 'Недоступный материал'}<small>{item?.article}</small></span>
                        <span><b>{raw} {item && unitLabel(item.unit)}</b>
                            {!pending && <small className={error ? 'low' : ''}>{error || (item && after !== null && qty.format(item.currentQuantity) + ' → ' + qty.format(after))}</small>}</span>
                    </div>)}</div>
                <div className="cart-total"><span>Итого</span><strong>{totals(rows)}</strong></div>
                {pending && <p>Проверим созданный документ. Если он остался черновиком, проведём его после проверки остатков.</p>}
                {error && <p role="alert" className="form-message error">{error} <Link to="/documents">Журнал</Link></p>}
                <footer><button className="button secondary" disabled={saving} onClick={() => review.current?.close()}>Назад</button>
                    <button className="button primary" disabled={!ready || !draft.date} onClick={submit}><Check size={16}/>
                        {saving ? 'Проверка…' : pending ? 'Проверить и провести' : issue ? 'Провести расход' : 'Провести приход'}
                    </button></footer>
            </div>
        </dialog>
    </div>;
}
