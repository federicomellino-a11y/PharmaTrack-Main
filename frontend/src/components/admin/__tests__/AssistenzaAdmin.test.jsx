// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* I tre pannelli dell'assistenza: registro azioni, errori, consegne eliminate.
   Si prova ciò che l'assistenza fa davvero: leggere chi ha fatto cosa, chiudere
   un errore, rimettere in elenco una consegna cancellata. */

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/hooks/queries', () => ({
  useAdminAttivitaQuery: vi.fn(),
  useAdminErroriQuery: vi.fn(),
  useAdminConsegneEliminateQuery: vi.fn(),
  useAdminFattoriniQuery: vi.fn(),
  useAdminPercorsoQuery: vi.fn(),
}));
// lib/config.js registra un interceptor sull'istanza axios: il finto deve
// avere interceptors.response.use, altrimenti l'import esplode prima dei test.
vi.mock('axios', () => {
  const istanza = {
    put: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    get: vi.fn(() => Promise.resolve({ data: {} })),
    interceptors: { response: { use: vi.fn() }, request: { use: vi.fn() } },
  };
  return { default: istanza };
});

import axios from 'axios';
import RegistroAzioni from '../RegistroAzioni';
import ErroriClient from '../ErroriClient';
import ConsegneEliminate from '../ConsegneEliminate';
import {
  useAdminAttivitaQuery, useAdminErroriQuery, useAdminConsegneEliminateQuery,
  useAdminFattoriniQuery, useAdminPercorsoQuery,
} from '@/hooks/queries';

const azione = {
  audit_id: 'aud_1',
  actor: 'mario@farmacia.it',
  actor_role: 'pharmacy',
  entity: 'consegna',
  entity_id: 'del_8f3a91',
  action: 'elimina',
  esito: 'ok',
  created_at: '2026-12-01T08:00:00+00:00',
  detail: { metodo: 'DELETE', stato: 200, percorso: '/api/deliveries/del_8f3a91', ip: '10.0.0.1', durata_ms: 40 },
};

const errore = {
  error_id: 'err_1',
  message: 'Cannot read properties of undefined',
  level: 'error',
  url: '/deliveries',
  created_at: '2026-12-01T08:10:00+00:00',
  stack: 'TypeError: x\n  at DeliveryRow',
};

const eliminata = {
  delivery_id: 'del_8f3a91',
  customer_name: 'Maria Rossi',
  customer_address: 'Via Roma 12',
  amount: 12.5,
  status: 'cancelled',
  pharmacy_name: 'Farmacia Prova',
  deleted_at: '2026-12-01T09:00:00+00:00',
  deleted_by_email: 'mario@farmacia.it',
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAdminAttivitaQuery.mockReturnValue({ data: { items: [azione], total: 1, pages: 1 }, isLoading: false, isFetching: false });
  useAdminErroriQuery.mockReturnValue({ data: { items: [errore], conteggi: { aperto: 1 }, total: 1 }, isLoading: false, isFetching: false });
  useAdminConsegneEliminateQuery.mockReturnValue({ data: { items: [eliminata] }, isLoading: false });
  useAdminFattoriniQuery.mockReturnValue({ data: { items: [] }, isLoading: false });
  useAdminPercorsoQuery.mockReturnValue({ data: undefined, isLoading: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const conRouter = (nodo) => render(<MemoryRouter>{nodo}</MemoryRouter>);

describe('registro azioni', () => {
  it('dice chi ha eliminato una consegna e con che esito', () => {
    conRouter(<RegistroAzioni />);
    const testo = document.body.textContent;
    expect(testo).toContain('mario@farmacia.it');
    expect(testo).toContain('elimina');
    expect(testo).toContain('del_8f3a91');
    expect(testo).toContain('DELETE 200');
  });

  it('quando non c e niente lo dice invece di restare vuoto', () => {
    useAdminAttivitaQuery.mockReturnValue({ data: { items: [], total: 0, pages: 1 }, isLoading: false, isFetching: false });
    conRouter(<RegistroAzioni />);
    expect(screen.getByTestId('registro-vuoto')).toBeTruthy();
  });
});

describe('errori delle applicazioni', () => {
  it('mostra il messaggio e il dettaglio tecnico', () => {
    conRouter(<ErroriClient />);
    expect(document.body.textContent).toContain('Cannot read properties of undefined');
    expect(document.body.textContent).toContain('/deliveries');
    expect(document.body.textContent).toContain('Dettaglio tecnico');
  });

  it('chiudere un errore scrive lo stato sul server', async () => {
    conRouter(<ErroriClient />);
    fireEvent.click(screen.getByText('Risolto'));
    await waitFor(() => expect(axios.put).toHaveBeenCalled());
    expect(axios.put.mock.calls[0][0]).toContain('/admin/errors/err_1');
    expect(axios.put.mock.calls[0][1]).toMatchObject({ stato: 'risolto' });
  });
});

describe('consegne eliminate', () => {
  it('dice chi l ha cancellata e quando', () => {
    conRouter(<ConsegneEliminate />);
    const testo = document.body.textContent;
    expect(testo).toContain('Maria Rossi');
    expect(testo).toContain('mario@farmacia.it');
    expect(testo).toContain('Farmacia Prova');
  });

  it('ripristinare chiama il recupero della consegna', async () => {
    conRouter(<ConsegneEliminate />);
    fireEvent.click(screen.getByTestId('ripristina-del_8f3a91'));
    await waitFor(() => expect(axios.post).toHaveBeenCalled());
    expect(axios.post.mock.calls[0][0]).toContain('/admin/deleted-deliveries/del_8f3a91/restore');
  });
});
