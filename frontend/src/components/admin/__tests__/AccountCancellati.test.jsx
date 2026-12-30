// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/* Account chiusi: cosa resta di una farmacia che ha eliminato l'account.
   Chiesto da Federico il 4/12: i registri restano un po' a disposizione del
   super amministratore, non spariscono con l'account. */

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('axios', () => {
  const istanza = {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    interceptors: { response: { use: vi.fn() }, request: { use: vi.fn() } },
  };
  return { default: istanza };
});
vi.mock('@/hooks/queries', () => ({
  useAdminAccountCancellatiQuery: vi.fn(),
  useAdminAccountCancellatoQuery: vi.fn(),
}));

import AccountCancellati from '../AccountCancellati';
import { useAdminAccountCancellatiQuery, useAdminAccountCancellatoQuery } from '@/hooks/queries';

const voce = {
  pharmacy_id: 'user_chiusa',
  email: 'chiusa@farmacia.it',
  nome: 'Farmacia Chiusa',
  cancellato_il: '2026-12-01T09:00:00+00:00',
  conservati: { posizioni: 12, consegne_eliminate: 2, azioni: 30 },
  giorni_rimasti: 60,
};

describe('account chiusi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAdminAccountCancellatiQuery.mockReturnValue({ data: { items: [] }, isLoading: false });
    useAdminAccountCancellatoQuery.mockReturnValue({ data: null, isLoading: false });
  });
  afterEach(cleanup);

  it('senza account chiusi lo dice, invece di mostrare una tabella vuota', () => {
    render(<AccountCancellati />);
    expect(screen.getByTestId('nessun-account-chiuso')).toBeTruthy();
  });

  it('mostra cosa resta e per quanto tempo', () => {
    useAdminAccountCancellatiQuery.mockReturnValue({ data: { items: [voce] }, isLoading: false });
    render(<AccountCancellati />);
    const card = screen.getByTestId('account-cancellati');
    expect(card.textContent).toContain('Farmacia Chiusa');
    expect(card.textContent).toContain('60 giorni di archivio');
    expect(card.textContent).toContain('2 consegne eliminate');
    expect(card.textContent).toContain('12 punti GPS');
  });

  it('aprendo un account si vedono consegne eliminate e percorsi', async () => {
    useAdminAccountCancellatiQuery.mockReturnValue({ data: { items: [voce] }, isLoading: false });
    useAdminAccountCancellatoQuery.mockReturnValue({
      isLoading: false,
      data: {
        registro: voce,
        consegne_eliminate: [{
          delivery_id: 'del_1',
          deleted_at: '2026-12-01T10:00:00+00:00',
          deleted_by_email: 'chiusa@farmacia.it',
          delivery: { customer_name: 'Rossi', amount: 18.5 },
        }],
        percorsi: [{ driver_id: 'drv_1', giorno: '2026-12-01', punti: 8, km: 4.2 }],
      },
    });
    render(<AccountCancellati />);
    fireEvent.click(screen.getByTestId('apri-account-user_chiusa'));

    await waitFor(() => expect(screen.getByTestId('dettaglio-account-user_chiusa')).toBeTruthy());
    const dettaglio = screen.getByTestId('dettaglio-account-user_chiusa');
    expect(dettaglio.textContent).toContain('Rossi');
    expect(dettaglio.textContent).toContain('2026-12-01');
    expect(dettaglio.textContent).toContain('8 punti');
    expect(dettaglio.textContent).toContain('4.2 km');
  });
});
