// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/* La pagina Integrazioni deve offrire tutti e due i modi per installare la
   consegna veloce (script PowerShell e programma .exe), alla pari, ognuno con i
   suoi passi. Prima l'exe era nascosto in una riga "in prova": chi preferisce
   un programma normale non capiva che esisteva. */

const get = vi.fn();

vi.mock('axios', () => ({ default: { get: (...a) => get(...a), post: vi.fn() } }));
vi.mock('@/lib/config', () => ({ API: 'https://api.test/api' }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
// Lo stato deve essere lo stesso oggetto a ogni render: la pagina lo copia in
// uno stato locale con useEffect, e un oggetto nuovo a ogni giro la farebbe
// rigirare all'infinito.
const statoWinfarm = {
  data: { badge: 'Collegato', token_configurato: true, token_preview: 'wf_abc…' },
  isLoading: false,
};
vi.mock('@/hooks/queries', () => ({
  useWinfarmStatusQuery: () => statoWinfarm,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../components/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }));
vi.mock('../../components/ProGate', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { settings: {} }, updateProfile: vi.fn() }),
}));
vi.mock('../../components/settings/PulsanteMagicoCard', () => ({ default: () => <div /> }));
vi.mock('../../components/settings/StatoSalvataggio', () => ({ default: () => <div /> }));

import IntegrationsPage from '../pharmacy/Integrations';

describe('Integrazioni: quale programma scaricare', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({ data: new Blob(['x']) });
    window.URL.createObjectURL = vi.fn(() => 'blob:finto');
    window.URL.revokeObjectURL = vi.fn();
  });
  afterEach(cleanup);

  it('lo script si scarica dal suo pulsante', async () => {
    render(<IntegrationsPage />);
    fireEvent.click(screen.getByTestId('scarica-pulsante-magico'));
    await waitFor(() => expect(get).toHaveBeenCalledWith(
      'https://api.test/api/integrations/winfarm/tray/download?base=http%3A%2F%2Flocalhost%3A3000',
      expect.objectContaining({ withCredentials: true }),
    ));
  });

  it("l'eseguibile si scarica dal suo pulsante (zip)", async () => {
    render(<IntegrationsPage />);
    fireEvent.click(screen.getByTestId('scarica-eseguibile'));
    await waitFor(() => expect(get).toHaveBeenCalledWith(
      'https://api.test/api/integrations/winfarm/app/download?base=http%3A%2F%2Flocalhost%3A3000',
      expect.objectContaining({ withCredentials: true }),
    ));
  });

  it('i due modi stanno alla pari, ognuno con i suoi passi', () => {
    render(<IntegrationsPage />);
    const script = screen.getByTestId('opzione-script');
    const exe = screen.getByTestId('opzione-exe');
    expect(script.textContent).toContain('Opzione 1');
    expect(exe.textContent).toContain('Opzione 2');
    expect(script.textContent).toContain('.ps1');
    expect(exe.textContent).toContain('.exe');
    // i passi di installazione sono diversi e ci sono tutti e due
    expect(screen.getByTestId('passi-script').textContent).toContain('Esegui con PowerShell');
    expect(screen.getByTestId('passi-exe').textContent).toContain('cartella vera');
  });

  it("le istruzioni comuni dicono che non serve selezionare niente in Winfarm", () => {
    render(<IntegrationsPage />);
    const comuni = screen.getByTestId('pulsante-magico-istruzioni');
    expect(comuni.textContent).toContain('non serve selezionare niente');
    expect(comuni.textContent).toContain('Avvio automatico');
    expect(screen.getByTestId('comando-powershell').textContent).toContain('ExecutionPolicy Bypass');
  });
});
