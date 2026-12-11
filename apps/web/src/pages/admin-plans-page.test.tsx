import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPlanFormPage, AdminPlansPage } from './admin-plans-page';

const createdPlan = {
  id: 'plan-1',
  name: 'Forfait matin',
  shortDescription: null,
  description: null,
  icon: null,
  price: 250,
  currency: 'XOF',
  durationSeconds: 3_723,
  validitySeconds: 172_800,
  validityStartRule: 'FIRST_CONNECTION',
  downloadSpeedLimitKbps: null,
  uploadSpeedLimitKbps: null,
  dataQuotaBytes: null,
  conditions: null,
  status: 'DRAFT',
  displayOrder: 0,
  featured: false,
  archivedAt: null,
  createdAt: '2026-12-11T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
  purchaseCount: 0,
};

describe('admin plan management', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  afterEach(() => cleanup());

  it('shows draft plans and keeps network settings explicitly unapplied', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      items: [createdPlan],
      page: 1,
      pageSize: 20,
      total: 1,
    }));

    render(
      <MemoryRouter initialEntries={['/admin/plans']}>
        <AdminPlansPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: 'Forfait matin' })).toBeInTheDocument();
    expect(screen.getByText('Brouillon', { selector: '.plan-status-badge' })).toBeInTheDocument();
    expect(screen.getByText(/aucun routeur ne les applique/i)).toBeInTheDocument();
  });

  it('converts the entered duration and prepares a new plan as a draft', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/admin/plans' && init?.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({
          name: 'Forfait matin',
          shortDescription: null,
          description: null,
          icon: null,
          price: 250,
          currency: 'XOF',
          durationHours: 1,
          durationMinutes: 2,
          durationSecondsRemainder: 3,
          validityAmount: 2,
          validityUnit: 'DAYS',
          validityStartRule: 'FIRST_CONNECTION',
          downloadSpeedLimitKbps: null,
          uploadSpeedLimitKbps: null,
          dataQuotaBytes: null,
          conditions: null,
          displayOrder: 0,
          featured: false,
        });
        return Response.json(createdPlan);
      }
      throw new Error(`Unexpected API request: ${String(input)}`);
    });

    render(
      <MemoryRouter initialEntries={['/admin/plans/new']}>
        <Routes>
          <Route path="/admin/plans/new" element={<AdminPlanFormPage />} />
          <Route path="/admin/plans/:id/edit" element={<h1>Brouillon créé</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Nom du forfait'), {
      target: { value: 'Forfait matin' },
    });
    fireEvent.change(screen.getByLabelText('Prix (FCFA, entier)'), {
      target: { value: '250' },
    });
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Secondes'), { target: { value: '3' } });
    fireEvent.click(screen.getByLabelText(/Configurer une date limite d’utilisation/));
    fireEvent.change(screen.getByLabelText('Durée'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Unité'), { target: { value: 'DAYS' } });
    fireEvent.change(screen.getByLabelText('Début de validité'), {
      target: { value: 'FIRST_CONNECTION' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Créer le brouillon' }));

    expect(await screen.findByRole('heading', { name: 'Brouillon créé' })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
