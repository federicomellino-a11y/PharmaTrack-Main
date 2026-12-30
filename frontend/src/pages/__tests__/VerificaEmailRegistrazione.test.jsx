// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* La verifica dell'email e' vera: chi si registra non entra subito, e chi prova
   a entrare senza aver confermato legge un messaggio chiaro con il pulsante per
   farsi rimandare il link. Prima l'account entrava subito e la verifica era solo
   un'informazione. */

const post = vi.fn();
vi.mock('axios', () => ({ default: { post: (...a) => post(...a), get: vi.fn() } }));
vi.mock('@/lib/config', () => ({ API: 'https://api.test/api' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/AddressAutocomplete', () => ({ default: () => <div /> }));
vi.mock('@/lib/googleAuth', () => ({
  isGoogleConfigured: () => false,
  loadGoogleSignIn: vi.fn(),
  setGoogleCredentialCallback: vi.fn(),
  promptGoogleSignIn: vi.fn(),
  currentOrigin: () => 'https://app.test',
  currentClientId: () => '',
}));

const register = vi.fn();
const login = vi.fn();
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: null, register, login, loginWithGoogle: vi.fn() }),
}));

import RegisterPage from '@/pages/RegisterPage';
import LoginPage from '@/pages/LoginPage';

describe('registrazione con verifica email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(cleanup);

  it('dopo la registrazione mostra "controlla la posta" invece di entrare', async () => {
    register.mockResolvedValue({
      utente: { email: 'nuovo@farmacia.it' },
      verifica_richiesta: true,
      messaggio: 'Ti abbiamo mandato un email',
    });
    render(<MemoryRouter><RegisterPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/Nome e cognome/i), { target: { value: 'Mario Rossi' } });
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'nuovo@farmacia.it' } });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'Password123' } });
    fireEvent.change(screen.getByLabelText(/Conferma/i), { target: { value: 'Password123' } });
    fireEvent.click(screen.getByRole('button', { name: /Crea account|Registrati/i }));

    await waitFor(() => expect(screen.getByTestId('registrazione-conferma-email')).toBeTruthy());
    expect(screen.getByTestId('registrazione-conferma-email').textContent).toContain('nuovo@farmacia.it');
    expect(screen.getByTestId('rimanda-verifica')).toBeTruthy();
  });

  it('il rimando senza sessione manda l indirizzo al server', async () => {
    register.mockResolvedValue({ utente: { email: 'nuovo@farmacia.it' }, verifica_richiesta: true });
    post.mockResolvedValue({ data: { message: 'ok' } });
    render(<MemoryRouter><RegisterPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/Nome e cognome/i), { target: { value: 'Mario Rossi' } });
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'nuovo@farmacia.it' } });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'Password123' } });
    fireEvent.change(screen.getByLabelText(/Conferma/i), { target: { value: 'Password123' } });
    fireEvent.click(screen.getByRole('button', { name: /Crea account|Registrati/i }));
    await waitFor(() => expect(screen.getByTestId('rimanda-verifica')).toBeTruthy());
    fireEvent.click(screen.getByTestId('rimanda-verifica'));
    await waitFor(() => expect(post).toHaveBeenCalledWith(
      'https://api.test/api/auth/resend-verification',
      { email: 'nuovo@farmacia.it' },
    ));
  });
});

describe('accesso con indirizzo non confermato', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('mostra il messaggio della conferma e il pulsante per rimandare', async () => {
    login.mockRejectedValue({
      response: { data: { detail: { codice: 'email_da_verificare', messaggio: 'Conferma il tuo indirizzo email' } } },
    });
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'nuovo@farmacia.it' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'Password123' } });
    fireEvent.click(screen.getByRole('button', { name: /Accedi/i }));

    await waitFor(() => expect(screen.getByTestId('email-da-confermare')).toBeTruthy());
    expect(screen.getByTestId('email-da-confermare').textContent).toContain('nuovo@farmacia.it');
    expect(screen.getByTestId('rimanda-verifica-login')).toBeTruthy();
  });
});
