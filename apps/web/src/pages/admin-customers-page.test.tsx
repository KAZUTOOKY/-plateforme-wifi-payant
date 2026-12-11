import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminCustomersPage } from './admin-customers-page';

describe('admin customer list', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  afterEach(() => cleanup());

  it('renders only the masked customer number from the API', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).startsWith('/api/admin/customers?')) {
        return Response.json({
          items: [{
            id: 'customer-1',
            phoneMasked: '+225 ••••••05',
            status: 'ACTIVE',
            createdAt: '2026-12-11T10:00:00.000Z',
            lastLoginAt: null,
            purchaseCount: 2,
            accessPassCount: 1,
          }],
          page: 1,
          pageSize: 20,
          total: 1,
        });
      }
      throw new Error(`Unexpected API request: ${String(input)}`);
    });

    render(
      <MemoryRouter initialEntries={['/admin/customers']}>
        <AdminCustomersPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('link', { name: '+225 ••••••05' })).toBeInTheDocument();
    expect(screen.getByText('2', { selector: 'td' })).toBeInTheDocument();
    expect(screen.queryByText('+2250102030405')).not.toBeInTheDocument();
  });

  it('reports a denied API response without displaying a successful empty state', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ message: 'Accès interdit.' }, { status: 403 }),
    );
    render(
      <MemoryRouter initialEntries={['/admin/customers']}>
        <AdminCustomersPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Accès interdit.');
    expect(screen.queryByText('Aucun compte ne correspond à ces filtres.')).not.toBeInTheDocument();
  });
});
