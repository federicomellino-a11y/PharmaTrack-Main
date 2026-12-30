// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, screen, cleanup } from '@testing-library/react';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/printLabel', () => ({ printDeliveryLabel: vi.fn() }));
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { settings: { etichette_consegna: [{ id: 'frigo', nome: 'Frigorifero', colore: 'blu' }] } } }),
}));

import DeliveryRow from '../DeliveryRow';

const consegna = {
  delivery_id: 'd1',
  status: 'da_preparare',
  priority: 'normal',
  customer_name: 'ROSSI MARIO',
  customer_address: 'Via Roma 1',
  customer_phone: '3331234567',
  amount: 12.5,
  payment_method: 'cash',
  created_at: '2026-11-13T09:00:00Z',
  external_ref: 'A-89/13/11/2026',
  notes: 'Sacchetto: CARDIOASPIRIN*30CPR; 2x TACHIPIRINA*20CPR',
};

const gestori = {
  handleConfirmPayment: vi.fn(),
  handleDisputePayment: vi.fn(),
  handleAdvanceStatus: vi.fn(),
  handleCancel: vi.fn(),
  handleRestore: vi.fn(),
  shareDelivery: vi.fn(),
  onPrintSlip: vi.fn(),
  apriModifica: vi.fn(),
  apriPronta: vi.fn(),
  apriAssegna: vi.fn(),
};

const disegna = (extra = {}) => render(
  <DeliveryRow d={consegna} drivers={[]} inRitardo={() => false} handlers={gestori} {...extra} />
);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('riga della consegna', () => {
  it('si evidenzia quando si arriva da un avviso della home', () => {
    const { container } = disegna({ evidenziata: true });
    expect(container.querySelector('[data-testid="riga-consegna-d1"]')).toBeTruthy();
    expect(screen.getByTestId('riga-consegna-d1').className).toMatch(/ring-2/);
  });

  it('senza evidenziazione resta normale', () => {
    disegna();
    expect(screen.getByTestId('riga-consegna-d1').className).not.toMatch(/ring-2/);
  });

  it('i dettagli restano chiusi finche non si tocca la riga', () => {
    disegna();
    expect(screen.queryByTestId('dettagli-d1')).toBeNull();
    fireEvent.click(screen.getByTestId('riga-consegna-d1'));
    expect(screen.getByTestId('dettagli-d1').textContent).toContain('CARDIOASPIRIN*30CPR');
    fireEvent.click(screen.getByTestId('riga-consegna-d1'));
    expect(screen.queryByTestId('dettagli-d1')).toBeNull();
  });

  it('un pulsante della riga non apre i dettagli', () => {
    disegna();
    fireEvent.click(screen.getByTestId('edit-delivery-d1'));
    expect(screen.queryByTestId('dettagli-d1')).toBeNull();
    expect(gestori.apriModifica).toHaveBeenCalledTimes(1);
  });

  it('da preparare: Modifica e Pronta in vista, Elimina mai sulla riga', () => {
    disegna();
    expect(screen.getByTestId('edit-delivery-d1').className).toMatch(/h-9/);
    expect(screen.getByTestId('mark-pronta-d1').className).toMatch(/h-9/);
    expect(screen.queryByTestId('cancel-delivery-d1')).toBeNull();
    expect(screen.queryByTestId('print-label-d1')).toBeNull();
    expect(screen.getByTestId('more-actions-d1')).toBeTruthy();
  });

  it('pronta: Modifica ed Etichetta in vista, niente Pronta', () => {
    render(<DeliveryRow d={{ ...consegna, status: 'pronta' }} drivers={[]} inRitardo={() => false} handlers={gestori} />);
    expect(screen.getByTestId('edit-delivery-d1')).toBeTruthy();
    expect(screen.getByTestId('print-label-d1').textContent).toContain('Etichetta');
    expect(screen.queryByTestId('mark-pronta-d1')).toBeNull();
    expect(screen.queryByTestId('cancel-delivery-d1')).toBeNull();
  });

  it('le etichette scelte compaiono con il loro nome', () => {
    render(<DeliveryRow d={{ ...consegna, etichette: ['frigo'] }} drivers={[]} inRitardo={() => false} handlers={gestori} />);
    expect(screen.getByTestId('etichette-consegna').textContent).toContain('Frigorifero');
  });

  it('una consegna senza note non ha niente da aprire', () => {
    render(<DeliveryRow d={{ ...consegna, notes: '' }} drivers={[]} inRitardo={() => false} handlers={gestori} />);
    expect(screen.queryByTestId('apri-dettagli-d1')).toBeNull();
  });
});
