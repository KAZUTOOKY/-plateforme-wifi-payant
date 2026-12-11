import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app';

const plan = {
  id: 'plan-1',
  name: 'Forfait journée',
  shortDescription: 'Accès pour la journée.',
  description: 'Un accès confortable pour la journée.',
  icon: null,
  price: 500,
  currency: 'XOF',
  durationSeconds: 3_600,
  validitySeconds: 86_400,
  validityStartRule: 'PAYMENT_CONFIRMED',
  featured: false,
  conditions: null,
};

const portalConfiguration = {
  networkName: 'Réseau test',
  networkId: 'network-test',
  publicPortalUrl: null,
  simulationMode: true,
  networkAvailability: 'UNKNOWN',
};

describe('client Wi-Fi portal', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/portal');
  });

  it('prepares an authenticated pending purchase and shows a clearly simulated payment state', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/portal/config') return Response.json(portalConfiguration);
      if (url === '/api/plans') return Response.json([plan]);
      if (url === `/api/plans/${plan.id}`) return Response.json(plan);
      if (url === '/api/payments/config') return Response.json({
        provider: 'MOCK',
        liveEnabled: false,
        simulationMode: true,
        currency: 'XOF',
        methods: ['ORANGE_MONEY', 'MTN_MOBILE_MONEY', 'WAVE'],
      });
      if (url === '/api/customer/me/purchases/purchase-1/payments' && init?.method === 'POST') {
        return Response.json({
          id: 'payment-1',
          purchaseId: 'purchase-1',
          merchantTransactionReference: 'WIFI-MOCK-1',
          provider: 'SIMULATED',
          paymentMethod: 'ORANGE_MONEY',
          amount: 500,
          currency: 'XOF',
          status: 'PENDING',
          checkoutUrl: null,
          confirmedAt: null,
          expiresAt: '2026-12-11T10:15:00.000Z',
          createdAt: '2026-12-11T10:00:00.000Z',
          simulationMode: true,
        });
      }
      if (url.startsWith('/api/customer/me/payments/payment-1/simulate/')) {
        const status = url.split('/').at(-1);
        return Response.json({
          id: 'payment-1',
          purchaseId: 'purchase-1',
          merchantTransactionReference: 'WIFI-MOCK-1',
          provider: 'SIMULATED',
          paymentMethod: 'ORANGE_MONEY',
          amount: 500,
          currency: 'XOF',
          status,
          checkoutUrl: null,
          confirmedAt: status === 'CONFIRMED' ? '2026-12-11T10:01:00.000Z' : null,
          expiresAt: '2026-12-11T10:15:00.000Z',
          createdAt: '2026-12-11T10:00:00.000Z',
          simulationMode: true,
        });
      }
      if (url === '/api/customer/me/purchases' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ planId: plan.id });
        return Response.json({
          id: 'purchase-1',
          planId: plan.id,
          planNameSnapshot: plan.name,
          amount: plan.price,
          currency: plan.currency,
          durationSeconds: plan.durationSeconds,
          validitySecondsSnapshot: plan.validitySeconds,
          validityStartRule: plan.validityStartRule,
          status: 'PENDING',
          createdAt: '2026-12-11T10:00:00.000Z',
        });
      }
      if (url === '/api/customer/me/purchases/purchase-1') {
        return Response.json({
          id: 'purchase-1',
          planId: plan.id,
          amount: plan.price,
          currency: plan.currency,
          durationSeconds: plan.durationSeconds,
          validitySeconds: plan.validitySeconds,
          validityStartRule: plan.validityStartRule,
          status: 'PENDING',
          createdAt: '2026-12-11T10:00:00.000Z',
          plan: {
            name: plan.name,
            shortDescription: plan.shortDescription,
            description: plan.description,
          },
          conditions: plan.conditions,
        });
      }
      throw new Error(`Unexpected API request: ${String(input)}`);
    });

    render(<App />);
    expect(await screen.findByRole('heading', { name: /Votre connexion/i })).toBeInTheDocument();
    expect(await screen.findByText('Réseau test')).toBeInTheDocument();
    expect(screen.getByText(/ne signifie pas que vous êtes connecté à Internet/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /Voir les forfaits/i }));

    expect(await screen.findByRole('heading', { name: 'Les forfaits disponibles' })).toBeInTheDocument();
    expect(screen.getByText('Forfait journée')).toBeInTheDocument();
    expect(screen.getByText('500 FCFA')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Choisir ce forfait' }));

    expect(await screen.findByRole('heading', { name: 'Récapitulatif' })).toBeInTheDocument();
    expect(screen.getByText('1h')).toBeInTheDocument();
    expect(screen.getByText(/un seul appareil/i)).toBeInTheDocument();
    const prepareOrderButton = screen.getByRole('button', { name: 'Préparer la commande' });
    fireEvent.click(prepareOrderButton);
    fireEvent.click(prepareOrderButton);

    expect(await screen.findByRole('heading', { name: 'Payer le forfait' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Orange Money/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Continuer vers le paiement' }));
    expect(await screen.findByRole('heading', { name: 'Paiement en attente' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aperçu confirmé' }));
    expect(await screen.findByRole('heading', { name: 'Paiement confirmé' })).toBeInTheDocument();
    expect(screen.getByText(/droit d’accès a été enregistré/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/customer/me/purchases')).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/customer/me/purchases/purchase-1')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/customer/me/purchases',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
  });

  it('shows API failures without substituting demo plans', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('network failure'));
    window.history.replaceState({}, '', '/portal/plans');
    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de joindre le serveur');
    expect(screen.queryByRole('link', { name: 'Choisir ce forfait' })).not.toBeInTheDocument();
  });

  it('shows an explicit empty state when the server has no active plans', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
      String(input) === '/api/portal/config'
        ? Response.json(portalConfiguration)
        : Response.json([])
    ));
    window.history.replaceState({}, '', '/portal/plans');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Aucun forfait disponible' })).toBeInTheDocument();
  });

  it('rejects malformed plan responses instead of showing invented data', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
      String(input) === '/api/portal/config'
        ? Response.json(portalConfiguration)
        : new Response('{"plans":[]}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    ));
    window.history.replaceState({}, '', '/portal/plans');
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('La liste des forfaits renvoyée par le serveur est invalide');
    expect(fetchMock).toHaveBeenCalledWith('/api/plans', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it('renders server-provided session data and separately labels local status previews', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => (
      String(input) === '/api/portal/config'
        ? Response.json(portalConfiguration)
        : Response.json({
          id: 'pass-1',
          status: 'ACTIVE',
          initialSeconds: 3_600,
          remainingSeconds: 300,
          remainingSecondsAt: '2026-12-11T11:00:00.000Z',
          activatedAt: '2026-12-11T10:00:00.000Z',
          sessionStartedAt: '2026-12-11T10:55:00.000Z',
          deviceBindingStatus: 'ACTIVE',
          expiresAt: null,
        })
    ));
    window.history.replaceState({}, '', '/portal/session');
    render(<App />);

    const previewStates = [
      'En attente d’activation',
      'Connecté (état serveur)',
      'En pause',
      'Forfait expiré',
      'Accès suspendu',
    ];
    for (const status of previewStates) {
      fireEvent.click(await screen.findByRole('button', { name: status }));
      expect(screen.getByText(status, { selector: 'strong' })).toBeInTheDocument();
      expect(screen.getByText(/données du forfait ne sont pas disponibles/i)).toBeInTheDocument();
    }

    fireEvent.change(screen.getByLabelText('Référence de l’accès'), {
      target: { value: '00000000-0000-4000-8000-000000000001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Consulter mon accès' }));

    expect(await screen.findByRole('heading', { name: 'Connecté (état serveur)' })).toBeInTheDocument();
    expect(screen.getByText('5min')).toBeInTheDocument();
    expect(screen.getByText('Associé (identifiant masqué)')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/simulation/access/00000000-0000-4000-8000-000000000001',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    ));
  });

  it('shows help and a portal-specific not-found page', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(portalConfiguration));
    window.history.replaceState({}, '', '/portal/help');
    const { unmount } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'Aide et assistance' })).toBeInTheDocument();
    expect(screen.getByText(/ne sont pas encore configurées/i)).toBeInTheDocument();

    unmount();
    window.history.replaceState({}, '', '/portal/unknown');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Cette page n’existe pas.' })).toBeInTheDocument();
  });

  it('keeps QR administration behind administrator authentication', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ message: 'Session expirée.' }, { status: 401 }),
    );
    window.history.replaceState({}, '', '/admin/portal-qr');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Connexion administrateur' })).toBeInTheDocument();
  });

  it('submits only recognized redirect context and removes it from the visible URL', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/portal/config') return Response.json(portalConfiguration);
      if (String(input) === '/api/portal/context') {
        expect(JSON.parse(String(init?.body))).toEqual({
          networkId: 'demo-network',
          routerId: 'demo-router',
          clientIp: '192.0.2.10',
          sessionId: 'demo-session',
          deviceId: 'demo-device',
        });
        return Response.json({
          simulationMode: true,
          trusted: false,
          networkName: 'Réseau test',
          networkId: 'demo-network',
          networkIdMatchesConfiguration: false,
          routerId: 'demo-router',
          routerIdMatchesConfiguration: false,
          clientIp: '192.0.2.10',
          sessionId: 'demo-session',
          deviceIdentifierReceived: true,
          returnUrlValidated: null,
        });
      }
      if (String(input) === '/api/plans') return Response.json([]);
      throw new Error(`Unexpected API request: ${String(input)}`);
    });
    window.history.replaceState(
      {},
      '',
      '/portal?networkId=demo-network&routerId=demo-router&ip=192.0.2.10&sessionId=demo-session&mac=demo-device&username=ignored',
    );
    render(<App />);

    expect(await screen.findByText(/CONTEXTE HOTSPOT — SIMULATION NON VÉRIFIÉE/i)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Contexte de redirection' })).toHaveTextContent('non vérifié');
    expect(screen.getByText(/identifiant technique a été reçu/i)).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
