// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';

/* Le animazioni della pagina pubblica: le sezioni entrano allo scorrimento e gli
   aloni si muovono in parallasse. Due regole non negoziabili: chi ha chiesto meno
   animazioni al sistema non deve vedere niente muoversi, e se il browser non sa
   dire quando un elemento e' a schermo la pagina si vede lo stesso (mai una
   sezione invisibile per sempre). */

let osservatori = [];
class OsservatoreFinto {
  constructor(callback, opzioni) {
    this.callback = callback;
    this.opzioni = opzioni;
    this.elementi = [];
    osservatori.push(this);
  }
  observe(elemento) { this.elementi.push(elemento); }
  disconnect() { this.elementi = []; }
  // quello che farebbe il browser quando la sezione arriva a schermo
  mostra(inVista = true) { this.callback([{ isIntersecting: inVista, target: this.elementi[0] }]); }
}

const mediaQuery = { matches: false };

beforeEach(() => {
  osservatori = [];
  mediaQuery.matches = false;
  globalThis.IntersectionObserver = OsservatoreFinto;
  window.matchMedia = vi.fn(() => mediaQuery);
});

afterEach(() => {
  cleanup();
  delete globalThis.IntersectionObserver;
});

import { RevealSection, Parallasse, movimentoRidotto } from '../Rivelazione';

describe('rivelazione delle sezioni', () => {
  it('parte nascosta e si mostra quando arriva a schermo, una volta sola', () => {
    const { container } = render(<RevealSection className="prova">contenuto</RevealSection>);
    const nodo = container.firstChild;

    expect(nodo.className).toContain('rivela');
    expect(nodo.className).toContain('rivela-su');
    expect(nodo.dataset.inVista).toBe('no');

    act(() => osservatori[0].mostra());
    expect(nodo.className).toContain('rivela-in-vista');
    expect(nodo.dataset.inVista).toBe('si');
    // l'osservatore si stacca: tornando indietro non si rianima
    expect(osservatori[0].elementi).toHaveLength(0);
  });

  it('la direzione e il ritardo si possono scegliere', () => {
    const { container } = render(
      <RevealSection direzione="sinistra" delay={120}>x</RevealSection>,
    );
    const nodo = container.firstChild;
    expect(nodo.className).toContain('rivela-sinistra');
    expect(nodo.style.transitionDelay).toBe('120ms');
  });

  it('con meno animazioni richieste la sezione e subito visibile', () => {
    mediaQuery.matches = true;
    const { container } = render(<RevealSection>x</RevealSection>);
    expect(container.firstChild.dataset.inVista).toBe('si');
    expect(movimentoRidotto()).toBe(true);
  });

  it('senza IntersectionObserver la pagina si vede lo stesso', () => {
    delete globalThis.IntersectionObserver;
    const { container } = render(<RevealSection>x</RevealSection>);
    expect(container.firstChild.dataset.inVista).toBe('si');
  });
});

describe('parallasse', () => {
  it('sposta solo il livello decorativo, con una trasformazione', () => {
    const { container } = render(
      <Parallasse velocita={0.1} className="alone"><div /></Parallasse>,
    );
    const nodo = container.firstChild;
    expect(nodo.className).toContain('parallasse');
    // aria-hidden: sono aloni, non contenuto da leggere
    expect(nodo.getAttribute('aria-hidden')).toBe('true');
    expect(nodo.style.getPropertyValue('--parallasse')).toMatch(/px$/);
  });

  it('con meno animazioni richieste resta fermo', () => {
    mediaQuery.matches = true;
    const { container } = render(<Parallasse velocita={0.1}><div /></Parallasse>);
    expect(container.firstChild.style.getPropertyValue('--parallasse')).toBe('');
  });
});
