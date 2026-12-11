import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth-context';
import { DashboardPage } from './pages/dashboard-page';
import { LoginPage } from './pages/login-page';
import { PortalApp } from './portal/portal-app';
import { PortalQrPage } from './pages/portal-qr-page';
import { AdminCustomerDetailPage, AdminCustomersPage } from './pages/admin-customers-page';
import { AdminPlanFormPage, AdminPlansPage } from './pages/admin-plans-page';
import { AdminPaymentDetailPage, AdminPaymentsPage } from './pages/admin-payments-page';
import { AdminAccessDetailPage, AdminAccessPage } from './pages/admin-access-page';

function ProtectedAdminManagement({ children }: { children: ReactNode }) {
  const { admin, loading } = useAuth();
  if (loading) return <main className="loading-screen">Chargement de la session…</main>;
  if (!admin) return <Navigate to="/login" replace />;
  if (admin.role !== 'SUPER_ADMIN' && admin.role !== 'ADMIN') {
    return <Navigate to="/" replace />;
  }
  return children;
}

function ProtectedDashboard() {
  const { admin, loading } = useAuth();
  if (loading) return <main className="loading-screen">Chargement de la session…</main>;
  return admin ? <DashboardPage /> : <Navigate to="/login" replace />;
}

function LoginRoute() {
  const { admin, loading } = useAuth();
  if (loading) return <main className="loading-screen">Chargement de la session…</main>;
  return admin ? <Navigate to="/" replace /> : <LoginPage />;
}

function ProtectedPortalQr() {
  const { admin, loading } = useAuth();
  if (loading) return <main className="loading-screen">Chargement de la session…</main>;
  if (!admin) return <Navigate to="/login" replace />;
  if (admin.role !== 'SUPER_ADMIN' && admin.role !== 'ADMIN') {
    return <Navigate to="/" replace />;
  }
  return <PortalQrPage />;
}

function AdminApp() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/" element={<ProtectedDashboard />} />
        <Route path="/admin/portal-qr" element={<ProtectedPortalQr />} />
        <Route path="/admin/customers" element={<ProtectedAdminManagement><AdminCustomersPage /></ProtectedAdminManagement>} />
        <Route path="/admin/customers/:id" element={<ProtectedAdminManagement><AdminCustomerDetailPage /></ProtectedAdminManagement>} />
        <Route path="/admin/plans" element={<ProtectedAdminManagement><AdminPlansPage /></ProtectedAdminManagement>} />
        <Route path="/admin/plans/new" element={<ProtectedAdminManagement><AdminPlanFormPage /></ProtectedAdminManagement>} />
        <Route path="/admin/plans/:id/edit" element={<ProtectedAdminManagement><AdminPlanFormPage /></ProtectedAdminManagement>} />
        <Route path="/admin/payments" element={<ProtectedAdminManagement><AdminPaymentsPage /></ProtectedAdminManagement>} />
        <Route path="/admin/payments/:id" element={<ProtectedAdminManagement><AdminPaymentDetailPage /></ProtectedAdminManagement>} />
        <Route path="/admin/access-passes" element={<ProtectedAdminManagement><AdminAccessPage /></ProtectedAdminManagement>} />
        <Route path="/admin/access-passes/:id" element={<ProtectedAdminManagement><AdminAccessDetailPage /></ProtectedAdminManagement>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/portal/*" element={<PortalApp />} />
        <Route path="*" element={<AdminApp />} />
      </Routes>
    </BrowserRouter>
  );
}
