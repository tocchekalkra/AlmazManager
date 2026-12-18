import { Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';

import Sidebar from './Sidebar';
import Topbar from './Topbar';

export default function AppLayout() {
    const [compact, setCompact] = useState(() => matchMedia('(max-width: 960px)').matches);
    useEffect(() => {
        const query = matchMedia('(max-width: 960px)');
        const resize = () => setCompact(query.matches);
        query.addEventListener('change', resize);
        return () => query.removeEventListener('change', resize);
    }, []);
    const location = useLocation();
    const drawer = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        drawer.current?.close();
        window.scrollTo(0, 0);
    }, [location.pathname]);

    return (
        <div className="app-shell">
            {!compact ? <Sidebar /> : (
                <dialog className="mobile-nav" ref={drawer} aria-label="Разделы"
                    onClick={event => {
                        if (event.target === event.currentTarget || (event.target as Element).closest('a')) {
                            drawer.current?.close();
                        }
                    }}>
                    <button aria-label="Закрыть меню" type="button" onClick={() => drawer.current?.close()}><X /></button>
                    <Sidebar />
                </dialog>
            )}
            <div className="app-main">
                <Topbar openMenu={() => drawer.current?.showModal()} />
                <main className="app-content">
                    <Suspense fallback={<div role="status" className="empty-state">Загрузка раздела…</div>}>
                        <Outlet />
                    </Suspense>
                </main>
            </div>
        </div>
    );
}
