import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Boxes, CalendarClock, ChevronRight, RefreshCw, PackageCheck, FileText, MoveRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import api from '../api/api';
import { inkColor } from '../utils/inkColor';
import { filmMarkerText } from '../utils/material';

type AttentionMaterial = { materialId: string; name: string; article: string; category: string; quantity: number; minimumQuantity: number; unit: string; status: string };
type RecentDocument = { documentId: string; number: string; type: string; createdAtUtc: string; postedAtUtc?: string | null; userFullName: string; recipient?: string | null; itemCount: number; summary: string };
type ConsumptionDay = { date: string; documentCount: number; itemCount: number; topMaterial?: string | null };
type InkMachine = { machineName: string; totalLiters: number; colors: { colorName: string; colorHex: string; quantityLiters: number; minimumLiters: number; belowMinimum: boolean }[] };
type DashboardResponse = {
    totalMaterials: number; activeMaterials: number; belowMinimumCount: number;
    receivingToday: number; issueToday: number; issueYesterday: number;
    attentionMaterials: AttentionMaterial[]; recentDocuments: RecentDocument[]; consumptionDays: ConsumptionDay[]; inkByMachine: InkMachine[];
};

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const docDate = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
const dayNumber = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit' });
const lowStock = '/stock?belowMinimum=true';

export default function DashboardPage() {
    const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
    const [updated, setUpdated] = useState<Date | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [revision, refresh] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setError('');
        api.get<DashboardResponse>('/dashboard', { signal, timeout: 20000 })
            .then(({ data }) => {
                if (signal.aborted) return;
                if (!data || !Array.isArray(data.attentionMaterials) || !Array.isArray(data.recentDocuments)) {
                    throw new Error('Некорректный ответ');
                }
                setDashboard(data);
                setUpdated(new Date());
            })
            .catch(() => {
                if (!signal.aborted) setError('Не удалось обновить обзор склада.');
            })
            .finally(() => { if (!signal.aborted) setLoading(false); });
        return () => controller.abort();
    }, [revision]);

    return (
        <div className="page overview">
            <div className="overview-title">
                <div className="horizon" aria-hidden="true"><i /></div>
                <div>
                    <h1>Обзор склада</h1>
                    <button className="sync" onClick={() => refresh(v => v + 1)} disabled={loading} title="Обновить данные">
                        <RefreshCw size={14} />
                        {loading ? 'Обновление…' : error ? 'Повторить загрузку' : updated && 'Обновлено в ' + time.format(updated)}
                    </button>
                </div>
                <div className="heading-actions">
                    <Link to="/issue" className="button secondary"><ArrowUpRight size={18} />Расход</Link>
                    <Link to="/receiving" className="button primary"><ArrowDownLeft size={18} />Приход</Link>
                </div>
            </div>
            {error && <div role="alert" className="form-message error">{error}
                {updated && ' Показаны сохранённые данные на ' + docDate.format(updated) + '.'}</div>}
            {!dashboard && loading && <div role="status" className="empty-state">Загрузка обзора…</div>}
            {dashboard && <Summary data={dashboard} />}
        </div>
    );
}

function Summary({ data }: { data: DashboardResponse }) {
    const stats = [
        { icon: Boxes, tone: 'forest', value: data.activeMaterials, label: 'Материалов', to: '/stock' },
        { icon: AlertTriangle, tone: 'amber', value: data.belowMinimumCount, label: 'Ниже минимума', to: lowStock },
        { icon: ArrowDownLeft, tone: 'mint', value: data.receivingToday, label: 'Приход сегодня', to: '/documents?type=Receiving' },
        { icon: ArrowUpRight, tone: 'pine', value: data.issueToday, label: 'Расход сегодня', to: '/documents?type=Issue' },
        { icon: CalendarClock, tone: 'slate', value: data.issueYesterday, label: 'Расход вчера', to: '/consumption' },
    ];
    return <>
        <section className="overview-stats" aria-label="Сводка по позициям">
            {stats.map(({ icon: Icon, tone, label, value, to }) => (
                <Link key={label} to={to} className="metric sheet" title={label + ' · позиций'}>
                    <span className={'symbol ' + tone}><Icon size={21} /></span>
                    <span>{label}<strong>{number.format(value)}</strong></span>
                </Link>
            ))}
        </section>
        <div className="overview-grid">
            <Consumption days={data.consumptionDays ?? []} />
            <Ink machines={data.inkByMachine ?? []} />
            <section className="sheet">
                <div className="sheet-head">
                    <h2>Требуют внимания</h2>
                    <Link to={lowStock}>Все позиции <MoveRight size={16} /></Link>
                </div>
                {data.attentionMaterials.slice(0, 3).map(item => (
                    <Link className="entry" key={item.materialId} to={'/stock?material=' + encodeURIComponent(item.materialId)}>
                        <span className={'stock-signal ' + (item.quantity <= 0 ? 'out' : '')} />
                        <span className="entry-copy">
                            <strong>{[item.name, filmMarkerText(item.category)].filter(Boolean).join(' · ')}</strong>
                            <small>{[item.article, item.category].filter(Boolean).join(' · ')}</small>
                        </span>
                        <span className="balance">
                            <strong className={item.quantity <= 0 ? 'out' : ''}>{number.format(item.quantity)} {unitLabel(item.unit)}</strong>
                            <small>мин. {number.format(item.minimumQuantity)} {unitLabel(item.unit)}</small>
                        </span>
                    </Link>
                ))}
                {!data.attentionMaterials.length && <div className="empty-state"><PackageCheck />Все остатки в норме</div>}
            </section>
            <section className="sheet">
                <div className="sheet-head">
                    <h2>Последние документы</h2>
                    <Link to="/documents">Все документы <MoveRight size={16} /></Link>
                </div>
                {data.recentDocuments.slice(0, 3).map(doc => {
                    const incoming = doc.type === 'Receiving';
                    return <Link className="entry" key={doc.documentId} to={'/documents?document=' + encodeURIComponent(doc.documentId)}>
                        <span className={'symbol ' + (incoming ? 'mint' : 'pine')}>
                            {incoming ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                        </span>
                        <span className="entry-copy">
                            <strong>{doc.number} · {incoming ? 'Приход' : 'Расход'}</strong>
                            <small>{[doc.summary, doc.recipient || doc.userFullName].filter(Boolean).join(' · ')}</small>
                        </span>
                        <time>{docDate.format(new Date(doc.postedAtUtc ?? doc.createdAtUtc))}</time>
                    </Link>;
                })}
                {!data.recentDocuments.length && <div className="empty-state"><FileText />Операций пока нет</div>}
            </section>
        </div>
    </>;
}

function Consumption({ days }: { days: ConsumptionDay[] }) {
    const max = Math.max(1, ...days.map(day => day.itemCount));
    return (
        <section className="sheet consumption-week">
            <div className="sheet-head">
                <h2>Расход материалов</h2>
                <Link to="/consumption">Подробнее <MoveRight size={16} /></Link>
            </div>
            <div className="chart-caption">Количество позиций за 7 дней</div>
            {days.length ? <Link to="/consumption" className="week" aria-label="Статистика расхода за неделю">
                {days.map((day, index) => {
                    const date = new Date(day.date.slice(0, 10) + 'T00:00:00');
                    return <div className="day" key={day.date}
                        title={dayNumber.format(date) + ' · документов: ' + day.documentCount + (day.topMaterial ? ' · ' + day.topMaterial : '')}>
                        <div className="bar" style={{ height: (day.itemCount / max * 100) + '%' }}>
                            <b>{day.itemCount}</b>
                        </div>
                        <small>{index === days.length - 1 ? 'Сегодня' : dayLabel.format(date)}<span>{dayNumber.format(date)}</span></small>
                    </div>;
                })}
            </Link> : <div className="empty-state">Нет данных за неделю</div>}
        </section>
    );
}

function Ink({ machines }: { machines: InkMachine[] }) {
    return <section className="sheet ink-panel">
        <div className="sheet-head"><h2>Чернила по станкам</h2><span>Остаток, л</span></div>
        {machines.map(machine => (
            <Link className="machine" key={machine.machineName} to={'/stock?category=ink&machine=' + encodeURIComponent(machine.machineName)}>
                <span className="machine-top">
                    <strong>{machine.machineName}</strong>
                    <b>{number.format(machine.totalLiters)} л</b><ChevronRight size={15} />
                </span>
                <span className="colors">
                    {machine.colors.map(color => {
                        const liters = number.format(color.quantityLiters);
                        const label = color.colorName + ' · ' + liters + ' л · минимум ' +
                            number.format(color.minimumLiters) + ' л' + (color.belowMinimum ? ' · ниже минимума' : '');
                        return (
                            <span key={color.colorName} role="img" title={label} aria-label={label}
                                className={'ink-cell' + (color.belowMinimum ? ' shortage' : '')}
                                style={{ ...inkColor(color.colorName, color.colorHex),
                                    minWidth: `max(44px, ${liters.length + 2.25}ch)` }}>
                                <span>{liters} л</span>
                                {color.belowMinimum && <AlertTriangle size={16} aria-hidden="true" />}
                            </span>
                        );
                    })}
                </span>
            </Link>
        ))}
        {!machines.length && <div className="empty-state">Нет данных о чернилах</div>}
    </section>;
}

function unitLabel(unit: string) {
    return ({ pcs: 'шт.', m: 'м', m2: 'м²', kg: 'кг', l: 'л', roll: 'рул.', sheet: 'лист' } as Record<string, string>)[unit] ?? unit;
}
