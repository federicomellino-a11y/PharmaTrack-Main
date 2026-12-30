// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* Le tre rifiniture della home chieste il 7/12:
   - "Da gestire ora" a zero si stringe in una riga verde (prima restavano
     cinque riquadri a zero che rubavano il posto alle consegne);
   - il confronto con ieri nei numeri in alto, che si accende dalle Impostazioni.
   Il grafico con la media si prova sul bundle vero, in E2E: qui Recharts non
   disegna niente in jsdom. */

vi.mock('@/hooks/queries', () => ({}));

import DaGestireOra from '../dashboard/DaGestireOra';

afterEach(cleanup);

const voce = (chiave, conteggio) => ({
  chiave,
  conteggio,
  etichetta: chiave,
  dettaglio: 'dettaglio',
  descrizione: 'da fare',
  to: '/deliveries',
  tono: 'ambra',
  righe: [],
});

describe('Da gestire ora', () => {
  it('con tutto a posto e una riga sola, non cinque riquadri a zero', () => {
    render(
      <MemoryRouter>
        <DaGestireOra
          voci={[voce('ritardo', 0), voce('da_assegnare', 0), voce('incassi', 0)]}
          totale={0}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Niente da gestire')).toBeTruthy();
    expect(screen.getByTestId('da-gestire-ora').getAttribute('data-testid-stato')).toBe('vuoto');
    // nessun riquadro numerato
    expect(screen.queryByTestId('da-gestire-ritardo')).toBeNull();
  });

  it('con qualcosa da fare mostra i riquadri come prima', () => {
    render(
      <MemoryRouter>
        <DaGestireOra
          voci={[voce('ritardo', 2), voce('incassi', 0)]}
          totale={2}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Niente da gestire')).toBeNull();
    expect(screen.getByTestId('da-gestire-ritardo')).toBeTruthy();
  });
});
