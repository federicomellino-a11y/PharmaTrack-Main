// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import StatoSalvataggio from '../StatoSalvataggio';

/* Lo stato del salvataggio deve dire tre cose diverse e distinguibili:
   salvato, in corso, non salvato. Prima restava solo il fumetto. */

afterEach(cleanup);

describe('stato del salvataggio', () => {
  it('conferma quando ha salvato, con l ora', () => {
    render(<StatoSalvataggio stato="ok" alle={new Date('2026-12-01T10:42:00')} />);
    const riga = screen.getByTestId('stato-salvataggio');
    expect(riga.dataset.stato).toBe('ok');
    expect(riga.textContent).toContain('Salvato alle');
  });

  it('dice che sta salvando', () => {
    render(<StatoSalvataggio stato="inCorso" />);
    expect(screen.getByTestId('stato-salvataggio').textContent).toContain('Salvataggio in corso');
  });

  it('riporta il motivo del fallimento', () => {
    render(<StatoSalvataggio stato="errore" messaggio="Fascia oraria non valida" />);
    const riga = screen.getByTestId('stato-salvataggio');
    expect(riga.dataset.stato).toBe('errore');
    expect(riga.textContent).toContain('Fascia oraria non valida');
  });

  it('all apertura dice che non c e niente da salvare', () => {
    render(<StatoSalvataggio stato="idle" />);
    const riga = screen.getByTestId('stato-salvataggio');
    expect(riga.dataset.stato).toBe('idle');
    expect(riga.textContent).toContain('Nessuna modifica da salvare');
  });

  it('uno stato sconosciuto non disegna niente', () => {
    const { container } = render(<StatoSalvataggio stato="boh" />);
    expect(container.firstChild).toBeNull();
  });
});
