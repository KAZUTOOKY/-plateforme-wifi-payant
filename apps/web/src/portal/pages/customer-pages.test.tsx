import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerAccountPage, CustomerOtpLoginPage } from './customer-pages';

const customer = {
  id: 'customer-1',
  phoneMasked: '+225 ••••••05',
  phoneVerified: true,
  status: 'ACTIVE',
  createdAt: '2026-12-11T10:00:00.000Z',
};

const page = { items: [], page: 1, pageSize: 10, total: 0 };

describe('customer account pages', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  afterEach(() => cleanup());

  it('shows that OTP delivery is simulated and only navigates after server verification', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/customer-auth/request-otp') {
        expect(JSON.parse(String(init?.body))).toEqual({ phone: '+225 01 02 03 04 05' });
        return Response.json({
          message: 'Code de test créé. Aucun SMS réel n’a été envoyé.',
          phoneMasked: '+225 ••••••05',
          expiresAt: '2026-12-11T10:05:00.000Z',
          resendAfterSeconds: 60,
          simulationMode: true,
          testCode: '123456',
        });
      }
      if (String(input) === '/api/customer-auth/verify-otp') {
        expect(JSON.parse(String(init?.body))).toEqual({ phone: '+225 01 02 03 04 05', code: '123456' });
        return Response.json({ customer, simulationMode: true });
      }
      throw new Error(`Unexpected API request: ${String(input)}`);
    });

    render(
      <MemoryRouter initialEntries={['/portal/account/login']}>
        <Routes>
          <Route path="/portal/account/login" element={<CustomerOtpLoginPage />} />
          <Route path="/portal/account" element={<h1>Compte authentifié</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Numéro de téléphone'), {
      target: { value: '+225 01 02 03 04 05' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Demander un code de vérification' }));
    expect(await screen.findByText('Aucun SMS n’a été envoyé et ce code ne vérifie pas réellement la propriété du numéro.')).toBeInTheDocument();
    expect(screen.getByText('123456')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Code à 6 chiffres'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier et continuer' }));

    expect(await screen.findByRole('heading', { name: 'Compte authentifié' })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/customer-auth/verify-otp',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('does not navigate on a rejected OTP and surfaces the server error', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
      String(input) === '/api/customer-auth/request-otp'
        ? Response.json({
          message: 'Code de test créé.',
          phoneMasked: '+225 ••••••05',
          expiresAt: '2026-12-11T10:05:00.000Z',
          resendAfterSeconds: 60,
          simulationMode: true,
          testCode: '123456',
        })
        : Response.json({ message: 'Code invalide ou expiré.' }, { status: 401 })
    ));

    render(
      <MemoryRouter initialEntries={['/portal/account/login']}>
        <Routes>
          <Route path="/portal/account/login" element={<CustomerOtpLoginPage />} />
          <Route path="/portal/account" element={<h1>Compte authentifié</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Numéro de téléphone'), {
      target: { value: '+2250102030405' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Demander un code de vérification' }));
    fireEvent.change(await screen.findByLabelText('Code à 6 chiffres'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier et continuer' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Code invalide ou expiré.');
    expect(screen.queryByRole('heading', { name: 'Compte authentifié' })).not.toBeInTheDocument();
  });

  it('loads customer-owned records and logs out through the server', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/customer/me') {
        return Response.json({
          ...customer,
          updatedAt: '2026-12-11T10:00:00.000Z',
          lastLoginAt: null,
        });
      }
      if (url === '/api/customer/me/purchases?page=1&pageSize=10') {
        return Response.json({
          ...page,
          items: [{
            id: 'purchase-1',
            planId: 'plan-1',
            amount: 500,
            currency: 'XOF',
            durationSeconds: 3600,
            validitySeconds: null,
            validityStartRule: 'PAYMENT_CONFIRMED',
            status: 'PAID',
            createdAt: '2026-12-11T10:00:00.000Z',
            plan: {
              name: 'Forfait journée',
              shortDescription: null,
              description: null,
            },
            conditions: null,
          }],
          total: 1,
        });
      }
      if (url === '/api/customer/me/access-passes?page=1&pageSize=10') {
        return Response.json({
          ...page,
          items: [{
            id: 'pass-1',
            purchaseId: 'purchase-1',
            planName: 'Forfait journée',
            amount: 500,
            currency: 'XOF',
            purchaseStatus: 'PAID',
            purchasedAt: '2026-12-11T10:00:00.000Z',
            initialSeconds: 3600,
            remainingSeconds: 300,
            remainingSecondsAt: '2026-12-11T10:00:00.000Z',
            status: 'PAUSED',
            activatedAt: null,
            expiresAt: null,
          }],
          total: 1,
        });
      }
      if (url === '/api/customer-auth/logout') return Response.json({ loggedOut: true });
      throw new Error(`Unexpected API request: ${url}`);
    });

    render(
      <MemoryRouter initialEntries={['/portal/account']}>
        <Routes>
          <Route path="/portal/account" element={<CustomerAccountPage />} />
          <Route path="/portal/account/login" element={<h1>Connexion client</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('+225 ••••••05')).toBeInTheDocument();
    expect(screen.getAllByText('Forfait journée')).toHaveLength(2);
    expect(screen.getByText('5min')).toBeInTheDocument();
    expect(screen.getByText(/Le navigateur ne calcule pas le temps restant/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Déconnexion' }));
    expect(await screen.findByRole('heading', { name: 'Connexion client' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/customer-auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('shows an authenticated-session error instead of presenting empty account data', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ message: 'Session client invalide.' }, { status: 401 }));
    render(
      <MemoryRouter initialEntries={['/portal/account']}>
        <Routes>
          <Route path="/portal/account" element={<CustomerAccountPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Session client invalide.');
    expect(screen.getByRole('link', { name: 'Se connecter par OTP' })).toBeInTheDocument();
  });
});
