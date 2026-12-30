// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Caricamento, Vuoto, Errore } from '../StatoPagina';

/* I tre stati di un elenco devono avere una forma sola in tutta l'app:
   sto caricando, non c'è niente, è andata storta. */

afterEach(cleanup);

describe('stati di pagina', () => {
  it('il caricamento si annuncia anche a chi usa un lettore di schermo', () => {
    render(<Caricamento righe={3} />);
    expect(screen.getByTestId('stato-caricamento')).toBeTruthy();
    expect(document.body.textContent).toContain('Caricamento in corso');
  });

  it('lo stato vuoto dice cosa manca e cosa fare', () => {
    render(<Vuoto titolo="Nessun cliente registrato" aiuto="Crea il primo profilo." />);
    expect(document.body.textContent).toContain('Nessun cliente registrato');
    expect(document.body.textContent).toContain('Crea il primo profilo.');
  });

  it('lo stato vuoto accetta un azione, se serve', () => {
    const onClick = vi.fn();
    render(<Vuoto titolo="Vuoto" azione={<button onClick={onClick}>Aggiungi</button>} />);
    fireEvent.click(screen.getByText('Aggiungi'));
    expect(onClick).toHaveBeenCalled();
  });

  it('l errore offre di riprovare', () => {
    const riprova = vi.fn();
    render(<Errore aiuto="Il server non risponde." onRiprova={riprova} />);
    expect(screen.getByTestId('stato-errore')).toBeTruthy();
    fireEvent.click(screen.getByText('Riprova'));
    expect(riprova).toHaveBeenCalled();
  });
});
