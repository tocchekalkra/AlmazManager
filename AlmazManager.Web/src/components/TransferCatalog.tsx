import { useMemo, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import { searchIndex, selectStock, type StockItem } from '../utils/stockCatalog';
import { buildCategoryGroups, optionName, qty, unitLabel } from '../utils/stockGroups';
import { materialDisplayName } from '../utils/material';
import { inkColor } from '../utils/inkColor';
import { actual } from '../utils/counts';
import type { Transfer } from '../utils/transfers';

type Props = {
    items: StockItem[]; issue: boolean; disabled: boolean; values: Transfer['values'];
    favorites: Set<string>; toggle: (id: string) => void; add: (item: StockItem) => void;
};

const tabs = [
    ['all', 'Все'], ['star', 'Избранное'], ['Standard', 'Материалы'], ['Ink', 'Чернила'], ['Oracal641', 'ORACAL'],
];
const limit = 72;

export default function TransferCatalog({ items, issue, disabled, values, favorites, toggle, add }: Props) {
    const [tab, pick] = useState('all');
    const [search, setSearch] = useState('');
    const [category, select] = useState('');
    const [count, show] = useState(limit);
    const index = useMemo(() => searchIndex(items), [items]);
    const options = useMemo(() => new Map(items.map(item => [item.categoryId, item.categoryName])), [items]);
    const visible = useMemo(() => {
        const result = selectStock(index, search, false, null).filter(item =>
            (!category || category === item.categoryId) &&
            (tab === 'star' ? favorites.has(item.materialId) : tab === 'all' || item.kind === tab));
        if (tab === 'Oracal641') result.sort((a,b) => (a.colorCode || '').localeCompare(b.colorCode || '', 'ru', { numeric: true }));
        return result;
    }, [index, category, tab, favorites, search]);
    const groups = useMemo(() => buildCategoryGroups(visible.slice(0, count)), [visible, count]);
    function change(next: string) {
        pick(next);
        select('');
        setSearch('');
        show(limit);
    }
    return <section className="transfer-catalog" aria-label="Выбор материалов">
        <div className="sheet pick-tools">
            <div className="transfer-search">
                <label><Search size={17}/><input aria-label="Поиск материалов" placeholder="Название, ширина, цвет или артикул"
                    value={search} onChange={e => { setSearch(e.target.value); show(limit); }}/>
                    {search && <button aria-label="Очистить поиск" onClick={() => setSearch('')}><X size={16}/></button>}
                </label>
                <select aria-label="Категория материала" value={category} onChange={e => { select(e.target.value); show(limit); }}>
                    <option value="">Все категории</option>
                    {[...options].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
                </select>
            </div>
            <div className="filter-chips">{tabs.map(([id, name]) =>
                <button key={id} aria-pressed={tab === id} onClick={() => change(id)}>
                    {id === 'star' && <Star size={15}/>} {name}
                </button>)}</div>
        </div>
        {!visible.length && <div className="empty-state">
            {tab === 'star' && !category && !search ? 'Нажмите звезду рядом с нужной шириной или цветом.' : 'Материалы не найдены.'}
            <button className="button secondary" onClick={() => change('all')}>Показать все</button>
        </div>}
        {groups.map(group => <section key={group.id} className="sheet pick-group">
            <h2>{group.name}<small>{group.materials.reduce((n,m) => n + m.items.length,0)} поз.</small></h2>
            {group.materials.map(group => <div key={group.key} className="pick-row">
                <h3>{group.items[0].kind === 'Oracal641' && <i className="tint" style={{ backgroundColor: group.items[0].colorHex || '#999' }}/>}
                    {group.name}</h3>
                <div className="pick-options">{group.items.map(item => {
                    const {materialId: id, currentQuantity, kind} = item;
                    const marked = favorites.has(id);
                    const chosen = Object.hasOwn(values, id);
                    const amount = actual(kind, values[id] ?? '');
                    const name = materialDisplayName(item);
                    const empty = issue && currentQuantity <= (amount || 0);
                    const ink = kind === 'Ink';
                    return <div key={id} className={'pick-tile' + (chosen ? ' chosen' : '')}>
                        <button className="pick-add" disabled={disabled || empty || (chosen && !amount)}
                            title={name + ' · ' + item.article} aria-label={'Добавить ' + name} onClick={() => add(item)}>
                            <strong style={ink ? inkColor(item.colorName || '', item.colorHex) : undefined}>{optionName(item)}</strong>
                            <span className={currentQuantity <= 0 ? 'low' : item.belowMinimum ? 'warn' : ''}>
                                {qty.format(currentQuantity)} {unitLabel(item.unit)}
                            </span>
                            {chosen ? <small><Check size={13}/>{amount ? qty.format(amount) : '?'}</small> : !empty && <Plus size={15}/>}
                        </button>
                        <button className="pick-star" aria-label={'Избранное · ' + name} aria-pressed={marked}
                            title={marked ? 'Убрать из избранного' : 'В избранное'} onClick={() => toggle(id)}>
                            <Star size={16} fill={marked ? 'currentColor' : 'none'}/>
                        </button>
                    </div>;
                })}</div>
            </div>)}
        </section>)}
        {visible.length > count && <button className="button secondary more-picks" onClick={() => show(count + limit)}>
            Ещё {Math.min(limit, visible.length - count)} из {visible.length - count}</button>}
    </section>;
}
