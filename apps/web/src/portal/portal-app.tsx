import { Route, Routes } from 'react-router';
import { PortalLayout, PortalNotFound } from './components';
import { CheckoutPage } from './pages/checkout-page';
import { HelpPage } from './pages/help-page';
import { PortalHomePage } from './pages/home-page';
import { PaymentPage } from './pages/payment-page';
import { PlansPage } from './pages/plans-page';
import { SessionPage } from './pages/session-page';
import {
  CustomerAccountPage,
  CustomerHistoryPage,
  CustomerOtpLoginPage,
} from './pages/customer-pages';
import { PortalRuntimeProvider } from './portal-runtime';

export function PortalApp() {
  return (
    <PortalRuntimeProvider>
      <Routes>
        <Route path="/" element={<PortalLayout />}>
          <Route index element={<PortalHomePage />} />
          <Route path="plans" element={<PlansPage />} />
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="payment" element={<PaymentPage />} />
          <Route path="session" element={<SessionPage />} />
          <Route path="account/login" element={<CustomerOtpLoginPage />} />
          <Route path="account" element={<CustomerAccountPage />} />
          <Route path="account/history" element={<CustomerHistoryPage />} />
          <Route path="help" element={<HelpPage />} />
          <Route path="*" element={<PortalNotFound />} />
        </Route>
      </Routes>
    </PortalRuntimeProvider>
  );
}
