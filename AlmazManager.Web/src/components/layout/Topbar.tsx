import { Bell, Search, Menu, ChevronDown, LogOut, Monitor, Moon, Settings, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import api from '../../api/api';
import { useAuth } from '../../auth/AuthContext';
import { useTheme, type ThemeMode } from '../../theme/ThemeContext';

type NotificationItem = {
    id: string;
    title: string;
    message: string;
    materialId?: string | null;
    supplyInvoiceId?: string | null;
    createdAtUtc: string;
    readAtUtc?: string | null;
};

type NotificationList = {
    unreadCount: number;
    items: NotificationItem[];
};

export default function Topbar({ openMenu }: { openMenu: () => void }) {
    const search = useRef<HTMLInputElement>(null);
    const location = useLocation();
    const navigate = useNavigate();
    const { user, logout } = useAuth();
    const { mode, setMode } = useTheme();
    const [menuOpen, setMenuOpen] = useState(false);
    const [notificationsOpen, setNotificationsOpen] = useState(false);
    const [notifications, setNotifications] = useState<NotificationList>({ unreadCount: 0, items: [] });

    const displayName = user?.name ?? 'Пользователь';
    const firstLetter = displayName.charAt(0).toUpperCase();

    const [notificationError, setNotificationError] = useState(false);
    const revision = useRef(0);
    useEffect(() => {
        setNotificationsOpen(false);
        setMenuOpen(false);
        if (search.current) search.current.value = '';
    }, [location]);

    useEffect(() => {
        function dismiss(event: PointerEvent) {
            const target = event.target as Element;
            if (!target.closest('.profile-wrapper')) setMenuOpen(false);
            if (!target.closest('.notification-wrapper')) setNotificationsOpen(false);
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setMenuOpen(false);
                setNotificationsOpen(false);
            }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                search.current?.focus();
            }
        }
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('keydown', onKey);
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        let pending = false;
        async function load() {
            if (document.hidden || pending) return;
            pending = true;
            const version = revision.current;
            try {
                const { data } = await api.get<NotificationList>('/notifications', {
                    signal: controller.signal, timeout: 15000,
                });
                if (version === revision.current && !controller.signal.aborted) {
                    setNotifications(data);
                    setNotificationError(false);
                }
            } catch {
                if (!controller.signal.aborted) setNotificationError(true);
            } finally {
                pending = false;
            }
        }
        void load();
        const timer = window.setInterval(load, 60_000);
        document.addEventListener('visibilitychange', load);
        return () => {
            controller.abort();
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', load);
        };
    }, []);

    async function markRead(item: NotificationItem) {
        if (!item.readAtUtc) {
            try {
                await api.post(`/notifications/${item.id}/read`);
                revision.current++;
            } catch {
                setNotificationError(true);
                return;
            }
            setNotifications((current) => ({
                unreadCount: current.items.some(entry => entry.id === item.id && !entry.readAtUtc)
                    ? Math.max(0, current.unreadCount - 1) : current.unreadCount,
                items: current.items.map((entry) => entry.id === item.id
                    ? { ...entry, readAtUtc: new Date().toISOString() }
                    : entry),
            }));
        }

        setNotificationsOpen(false);
        if (item.supplyInvoiceId) navigate(`/supplies?invoice=${item.supplyInvoiceId}`);
        else if (item.materialId) navigate(`/stock?material=${item.materialId}`);
    }

    async function cycleTheme() {
        const next: ThemeMode = mode === 'Dark' ? 'Light' : mode === 'Light' ? 'System' : 'Dark';
        await setMode(next);
    }

    function handleLogout() {
        logout();
        navigate('/login', { replace: true });
    }

    const ThemeIcon = mode === 'Dark' ? Moon : mode === 'Light' ? Sun : Monitor;

    return (
        <header className="topbar">
            <button type="button" className="icon-button show-nav" onClick={openMenu} aria-label="Открыть меню"><Menu /></button>
            <form className="quick-search" role="search" onSubmit={event => {
                event.preventDefault();
                const term = search.current?.value.trim();
                if (term) navigate('/stock?q=' + encodeURIComponent(term));
            }}>
                <Search size={17} />
                <input ref={search} type="search" placeholder="Поиск по складу" aria-label="Поиск по складу" />
                <kbd>Ctrl K</kbd>
            </form>
            <div className="topbar-actions">
                <span className="work-date">{new Intl.DateTimeFormat('ru-RU', {
                    weekday: 'short', day: 'numeric', month: 'long', year: 'numeric',
                }).format(new Date())}</span>
                <button className="icon-button" type="button" title={`Тема: ${themeLabel(mode)}`} onClick={() => void cycleTheme()}>
                    <ThemeIcon size={19} />
                </button>

                <div className="notification-wrapper">
                    <button className="icon-button" type="button" title="Уведомления" aria-expanded={notificationsOpen} onClick={() => { setMenuOpen(false); setNotificationsOpen(!notificationsOpen); }}>
                        <Bell size={19} />
                        {notifications.unreadCount > 0 && <span className="notification-badge">{notifications.unreadCount}</span>}
                    </button>

                    {notificationsOpen && (
                        <div className="notification-menu">
                            <div className="notification-menu-header">
                                <strong>Уведомления</strong>
                                <span>{notifications.unreadCount} непрочитанных</span>
                            </div>
                            {notifications.items.slice(0, 8).map((item) => (
                                <button key={item.id} type="button" className={item.readAtUtc ? '' : 'unread'} onClick={() => void markRead(item)}>
                                    <strong>{item.title}</strong>
                                    <span>{item.message}</span>
                                    <small>{new Date(item.createdAtUtc).toLocaleString('ru-RU')}</small>
                                </button>
                            ))}
                            {notificationError && <div role="alert" className="notification-empty">Не удалось обновить уведомления</div>}
                            {!notificationError && notifications.items.length === 0 && <div className="notification-empty">Новых уведомлений нет</div>}
                        </div>
                    )}
                </div>

                <div className="profile-wrapper">
                    <button className="profile-button" type="button" aria-expanded={menuOpen} onClick={() => { setNotificationsOpen(false); setMenuOpen(!menuOpen); }}>
                        <div className="profile-avatar">{firstLetter}<span className="online-dot" /></div>
                        <div className="profile-copy"><strong>{displayName}</strong><span>{roleLabel(user?.role)}</span></div>
                        <ChevronDown size={16} />
                    </button>

                    {menuOpen && (
                        <div className="profile-menu">
                            <button type="button" onClick={() => navigate('/settings')}><Settings size={16} />Настройки</button>
                            <button type="button" onClick={handleLogout}><LogOut size={16} />Выйти</button>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}

function themeLabel(mode: ThemeMode) {
    return mode === 'Dark' ? 'тёмная' : mode === 'Light' ? 'светлая' : 'как в системе';
}

function roleLabel(role?: string) {
    return ({ Administrator: 'Администратор', Printer: 'Печатник', PlotterOperator: 'Оператор плоттера', Viewer: 'Наблюдатель' } as Record<string, string>)[role ?? ''] ?? 'Пользователь';
}
