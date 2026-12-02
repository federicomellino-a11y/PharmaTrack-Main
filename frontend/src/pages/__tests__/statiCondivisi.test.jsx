// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* Le pagine che finora avevano uno spinner a parte o uno stato vuoto scritto
   a mano: qui si verifica che usino gli stati condivisi, così "sto caricando",
   "non c'è niente" e "è andata storta" si riconoscono allo stesso modo in
   tutto il gestionale. */

vi.mock('@/hooks/queries', () => ({
  useNotesQuery: vi.fn(),
  useDoctorsQuery: vi.fn(),
  useUsefulNumbersQuery: vi.fn(),
  useShiftsQuery: vi.fn(),
  useDriversQuery: vi.fn(),
  usePlanQuery: () => ({ data: { pro: true } }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../components/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }));
vi.mock('../../components/ProGate', () => ({ default: ({ children }) => <div>{children}</div> }));

import NotesPage from '../pharmacy/Notes';
import DoctorsPage from '../pharmacy/Doctors';
import UsefulNumbersPage from '../pharmacy/UsefulNumbers';
import ShiftsPage from '../pharmacy/Shifts';
import {
  useNotesQuery, useDoctorsQuery, useUsefulNumbersQuery, useShiftsQuery, useDriversQuery,
} from '@/hooks/queries';

const disegna = (elemento) => render(<MemoryRouter>{elemento}</MemoryRouter>);

const vuoto = { data: [], isLoading: false };
const caricamento = { data: [], isLoading: true };

beforeEach(() => {
  useNotesQuery.mockReturnValue(vuoto);
  useDoctorsQuery.mockReturnValue(vuoto);
  useUsefulNumbersQuery.mockReturnValue(vuoto);
  useShiftsQuery.mockReturnValue(vuoto);
  useDriversQuery.mockReturnValue(vuoto);
});

afterEach(cleanup);

describe('stati condivisi nelle pagine', () => {
  it('Block Notes: caricamento condiviso e invito a creare la prima nota', () => {
    useNotesQuery.mockReturnValue(caricamento);
    disegna(<NotesPage />);
    expect(screen.getByTestId('stato-caricamento')).toBeTruthy();
    cleanup();

    useNotesQuery.mockReturnValue(vuoto);
    disegna(<NotesPage />);
    expect(screen.getByTestId('note-vuote')).toBeTruthy();
    expect(document.body.textContent).toContain('Nessuna nota');
  });

  it('Medici: stato vuoto condiviso', () => {
    disegna(<DoctorsPage />);
    expect(screen.getByTestId('medici-vuoto')).toBeTruthy();
    expect(document.body.textContent).toContain('Nessun medico registrato');
  });

  it('Numeri utili: stato vuoto condiviso con azione', () => {
    disegna(<UsefulNumbersPage />);
    expect(screen.getByTestId('numeri-vuoto')).toBeTruthy();
    expect(document.body.textContent).toContain('Aggiungi il primo numero');
  });

  it('Turni: il caricamento non è più uno spinner isolato', () => {
    useShiftsQuery.mockReturnValue(caricamento);
    disegna(<ShiftsPage />);
    expect(screen.getByTestId('stato-caricamento')).toBeTruthy();
  });

  it('Turni: senza turni resta la spiegazione della cassa', () => {
    disegna(<ShiftsPage />);
    expect(document.body.textContent).toContain('Nessun turno attivo o registrato');
    expect(document.body.textContent).toContain('cassa centralizzata');
  });
});
