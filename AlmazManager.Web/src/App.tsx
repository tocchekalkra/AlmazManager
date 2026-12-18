import { lazy } from 'react';
import {
    Navigate,
    Route,
    Routes,
} from 'react-router-dom';

import ProtectedRoute from './auth/ProtectedRoute';
import AuthorizationRoute from './auth/AuthorizationRoute';

import AppLayout from './components/layout/AppLayout';

import DashboardPage from './pages/DashboardPage';
import LoginPage from './pages/LoginPage';

const CategoriesPage = lazy(() => import('./pages/CategoriesPage'));
const ConsumptionPage = lazy(() => import('./pages/ConsumptionPage'));
const DocumentsPage = lazy(() => import('./pages/DocumentsPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const IssuePage = lazy(() => import('./pages/IssuePage'));
const MaterialsPage = lazy(() => import('./pages/MaterialsPage'));
const OperationsPage = lazy(() => import('./pages/OperationsPage'));
const OracalInventoryPage = lazy(() => import('./pages/OracalInventoryPage'));
const ReceivingPage = lazy(() => import('./pages/ReceivingPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const StockPage = lazy(() => import('./pages/StockPage'));
const SuppliesPage = lazy(() => import('./pages/SuppliesPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));

export default function App() {
    return (
        <Routes>
            <Route
                path="/login"
                element={<LoginPage />}
            />

            <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                    <Route
                        path="/"
                        element={<DashboardPage />}
                    />

                    <Route
                        path="/stock"
                        element={<StockPage />}
                    />

                    <Route
                        path="/consumption"
                        element={<ConsumptionPage />}
                    />

                    <Route
                        path="/materials"
                        element={<MaterialsPage />}
                    />

                    <Route element={<AuthorizationRoute administratorOnly />}>
                        <Route
                            path="/categories"
                            element={<CategoriesPage />}
                        />
                    </Route>

                    <Route
                        path="/receiving"
                        element={<ReceivingPage />}
                    />

                    <Route
                        path="/issue"
                        element={<IssuePage />}
                    />

                    <Route
                        element={
                            <AuthorizationRoute
                                permission="canInventoryStandard"
                            />
                        }
                    >
                        <Route
                            path="/inventory"
                            element={<InventoryPage />}
                        />
                    </Route>

                    <Route
                        element={
                            <AuthorizationRoute
                                permission="canInventoryOracal"
                            />
                        }
                    >
                        <Route
                            path="/inventory/oracal"
                            element={<OracalInventoryPage />}
                        />
                    </Route>

                    <Route
                        path="/documents"
                        element={<DocumentsPage />}
                    />

                    <Route
                        path="/operations"
                        element={<OperationsPage />}
                    />

                    <Route element={<AuthorizationRoute permission="canManageSupplies" />}>
                        <Route path="/supplies" element={<SuppliesPage />} />
                    </Route>

                    <Route
                        path="/settings"
                        element={<SettingsPage />}
                    />

                    <Route element={<AuthorizationRoute administratorOnly />}>
                        <Route
                            path="/users"
                            element={<UsersPage />}
                        />

                    </Route>
                </Route>
            </Route>

            <Route
                path="*"
                element={
                    <Navigate
                        to="/"
                        replace
                    />
                }
            />
        </Routes>
    );
}
