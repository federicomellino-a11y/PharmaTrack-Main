// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';

const invalidateQueries = vi.fn();
const post = vi.fn();
const del = vi.fn();

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries }),
  keepPreviousData: (precedente) => precedente,
}));
vi.mock('@/hooks/queries', () => ({
  useArchiveQuery: vi.fn(),
  useDriversQuery: () => ({ data: [{ driver_id: 'drv-1', name: 'Luca', is_active: true }] }),
}));
vi.mock('@/lib/config', () => ({ API: 'https://api.test/api' }));
vi.mock('axios', () => ({ default: { post: (...a) => post(...a), delete: (...a) => del(...a) } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../components/Layout', () => ({
  Layout: ({ children }) => <div>{children}</div>,
}));

import ArchivePage from '../pharmacy/Archive';
import { useArchiveQuery } from '@/hooks/queries';
import { toast } from 'sonner';

const consegnata = {
  delivery_id: 'd1', customer_name: 'Anna Verdi', customer_address: 'Via Napoli 5',
  status: 'delivered', amount: 12, marker: null,
};
const annullata = {
  delivery_id: 'd2', customer_name: 'Marco Blu', customer_address: 'Via Roma 1',
  status: 'cancelled', marker: 'annullata', cancellation_reason: 'cliente assente',
};
const ripristinata = {
  delivery_id: 'd3', customer_name: 'Sara Gialli', customer_address: 'Via Sole 3',
  status: 'delivered', marker: 'ripristinata', restored_at: '2026-11-02T10:00:00+00:00',
};

describe('ArchivePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    post.mockResolvedValue({ data: {} });
    del.mockResolvedValue({ data: {} });
    useArchiveQuery.mockReturnValue({
      data: { deliveries: [consegnata, annullata, ripristinata], pages: 1, total: 3 },
      isLoading: false,
    });
  });

  afterEach(cleanup);

  it('mostra le etichette di quello che e\' successo alle consegne', () => {
    render(<ArchivePage />);
    expect(screen.getByTestId('marker-ripristinata')).toBeTruthy();
    expect(screen.getByTestId('cancel-reason').textContent).toContain('cliente assente');
  });

  it('offre Ripristina su ogni riga e Elimina solo su quelle annullate', () => {
    render(<ArchivePage />);
    expect(screen.getByTestId('restore-d1')).toBeTruthy();
    expect(screen.getByTestId('restore-d2')).toBeTruthy();
    // una consegnata si annulla, una annullata si elimina: non il contrario
    expect(screen.getByTestId('cancel-d1')).toBeTruthy();
    expect(screen.getByTestId('delete-d2')).toBeTruthy();
    expect(screen.queryByTestId('delete-d1')).toBeNull();
  });

  it('annulla con motivo e invalida archivio, consegne e KPI', async () => {
    render(<ArchivePage />);
    fireEvent.click(screen.getByTestId('cancel-d1'));
    const input = await screen.findByPlaceholderText(/Motivo/i);
    fireEvent.change(input, { target: { value: 'ordine sbagliato' } });
    fireEvent.click(screen.getByText('Annulla consegna'));

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      'https://api.test/api/deliveries/d1/cancel',
      { reason: 'ordine sbagliato' },
      { withCredentials: true },
    ));
    await waitFor(() => expect(invalidateQueries).toHaveBeenCalled());
  });

  it('elimina definitivamente solo dopo conferma', async () => {
    render(<ArchivePage />);
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('delete-d2'));
    fireEvent.click(await screen.findByTestId('conferma-azione'));
    await waitFor(() => expect(del).toHaveBeenCalledWith(
      'https://api.test/api/deliveries/d2', { withCredentials: true },
    ));
  });

  it('la ricerca la chiede al server su tutto l\'archivio, non alla pagina', async () => {
    vi.useFakeTimers();
    render(<ArchivePage />);
    fireEvent.change(screen.getByTestId('search-archive'), { target: { value: 'anna' } });
    // mentre si scrive non parte niente: si aspetta che la mano si fermi
    expect(useArchiveQuery).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ q: '' }), expect.anything());
    act(() => { vi.advanceTimersByTime(400); });
    expect(useArchiveQuery).toHaveBeenLastCalledWith(1, 20, expect.objectContaining({ q: 'anna' }), expect.anything());
    vi.useRealTimers();
  });

  it('mostra quanti documenti ci sono e azzera i filtri accesi', async () => {
    render(<ArchivePage />);
    expect(screen.getByTestId('conteggio-archivio').textContent).toContain('3 consegne');
    expect(screen.queryByTestId('azzera-filtri-archivio')).toBeNull();

    fireEvent.change(screen.getByTestId('search-archive'), { target: { value: 'anna' } });
    const azzera = await screen.findByTestId('azzera-filtri-archivio');
    fireEvent.click(azzera);
    expect(screen.getByTestId('search-archive').value).toBe('');
  });

  it('se la lettura fallisce lo dice e offre di riprovare', () => {
    const rileggi = vi.fn();
    useArchiveQuery.mockReturnValue({
      data: undefined, isLoading: false, isFetching: false,
      isError: true, refetch: rileggi,
    });
    render(<ArchivePage />);
    expect(screen.getByTestId('archivio-errore')).toBeTruthy();
    expect(document.body.textContent).toContain("Non riesco a leggere l'archivio");
    fireEvent.click(screen.getByText('Riprova'));
    expect(rileggi).toHaveBeenCalled();
  });

  it('ripristina e avvisa che la consegna torna in lavorazione', async () => {
    render(<ArchivePage />);
    fireEvent.click(screen.getByTestId('restore-d3'));
    fireEvent.click(await screen.findByTestId('conferma-azione'));
    await waitFor(() => expect(post).toHaveBeenCalledWith(
      'https://api.test/api/deliveries/d3/restore', {}, { withCredentials: true },
    ));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });
});
