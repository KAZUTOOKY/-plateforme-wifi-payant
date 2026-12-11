import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app';

describe('admin application', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/login');
  });

  it('authenticates and displays API-backed dashboard statistics with the simulation notice', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/refresh') {
        return Response.json({ message: 'Session expirée.' }, { status: 401 });
      }
      if (url === '/api/auth/login') {
        expect(JSON.parse(String(init?.body))).toEqual({
          email: 'admin@example.test',
          password: 'a-secure-password',
        });
        return Response.json({
          accessToken: 'test-access-token',
          admin: { id: 'admin-1', email: 'admin@example.test', role: 'SUPER_ADMIN' },
        });
      }
      if (url === '/api/dashboard/stats') {
        return Response.json({
          customers: 8,
          plans: 3,
          activeSessions: 2,
          pausedPasses: 1,
          expiredPasses: 4,
          simulationMode: true,
        });
      }
      if (url.startsWith('/api/admin/dashboard/overview')) {
        return Response.json({
          period: { period: '30d', start: '2026-11-12T00:00:00.000Z', end: '2026-12-11T00:00:00.000Z', timezone: 'Africa/Abidjan' },
          customers: { total: 8, today: 1, week: 3, month: 6, suspended: 1 },
          sales: { today: 2, week: 5, month: 7, pending: 1, cancelled: 1 },
          revenue: { today: 500, week: 1500, month: 3000, historical: 8000, period: 3000, confirmedCount: 8, currency: 'XOF' },
          wifi: { activeSessions: 2, pausedPasses: 1, activePasses: 2, expiredPasses: 4, provisioningErrors: 0 },
          network: { routersConfigured: 0, routersConnected: 0, routersDisconnected: 0, wireGuard: 'NOT_CONFIGURED', radius: 'NOT_CONFIGURED', tasksPending: 0, lastCommunicationAt: null },
          mode: 'SIMULATION',
          generatedAt: '2026-12-11T10:00:00.000Z',
        });
      }
      if (url.startsWith('/api/admin/dashboard/revenue')) return Response.json({ items: [], currency: 'XOF', period: {} });
      if (url.startsWith('/api/admin/dashboard/sales')) return Response.json({ items: [] });
      if (url.startsWith('/api/admin/dashboard/sessions')) return Response.json([]);
      if (url.startsWith('/api/admin/dashboard/payment-methods')) return Response.json([]);
      if (url.startsWith('/api/admin/dashboard/popular-plans')) return Response.json([]);
      if (url.startsWith('/api/admin/dashboard/activity')) return Response.json({ items: [], page: 1, pageSize: 20, total: 0 });
      if (url.startsWith('/api/admin/dashboard/alerts')) return Response.json({ items: [], generatedAt: '2026-12-11T10:00:00.000Z' });
      if (url.startsWith('/api/admin/dashboard/system-health')) return Response.json({
        components: [{ name: 'API backend', status: 'OPERATIONAL', lastCheckedAt: '2026-12-11T10:00:00.000Z', details: 'Processus NestJS actif.' }],
        generatedAt: '2026-12-11T10:00:00.000Z',
      });
      throw new Error(`Unexpected API request: ${url}`);
    });

    render(<App />);
    fireEvent.change(await screen.findByLabelText('Adresse e-mail'), {
      target: { value: 'admin@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Mot de passe'), {
      target: { value: 'a-secure-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    expect(await screen.findByRole('heading', { name: 'Tableau de bord' })).toBeInTheDocument();
    expect(await screen.findByText('Clients inscrits')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Forfaits' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'QR codes' })).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getAllByText('MODE SIMULATION').length).toBeGreaterThan(0);
    expect(screen.getByText('Aucune connexion Internet réelle n’est contrôlée.')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/admin/dashboard/overview'),
      expect.objectContaining({ credentials: 'include' }),
    ));
  });
});
