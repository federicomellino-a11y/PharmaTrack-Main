// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/* La pagina Integrazioni deve indicare come strada principale il programma che
   funziona davvero (lo script PowerShell) e dire la verita' sull'eseguibile:
   e' in prova e su alcuni PC non parte. Se qualcuno rimette l'exe davanti, il
   banco torna a scaricare la cosa che non gli funziona. */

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

  it('il pulsante principale scarica lo script PowerShell', async () => {
    render(<IntegrationsPage />);
    fireEvent.click(screen.getByTestId('scarica-pulsante-magico'));
    await waitFor(() => expect(get).toHaveBeenCalledWith(
      'https://api.test/api/integrations/winfarm/tray/download?base=http%3A%2F%2Flocalhost%3A3000',
      expect.objectContaining({ withCredentials: true }),
    ));
  });

  it("l'eseguibile e' dichiarato in prova e non e' la strada indicata", () => {
    render(<IntegrationsPage />);
    const blocco = screen.getByTestId('eseguibile-in-prova');
    expect(blocco.textContent).toContain('in prova');
    expect(blocco.textContent).toContain('v11');
    expect(blocco.textContent).toContain('dallo schermo');
    expect(screen.getByTestId('scarica-eseguibile')).toBeTruthy();
  });

  it('le istruzioni dicono che non serve selezionare niente in Winfarm', () => {
    render(<IntegrationsPage />);
    const istruzioni = screen.getByTestId('pulsante-magico-istruzioni');
    expect(istruzioni.textContent).toContain('non serve selezionare niente');
    expect(istruzioni.textContent).toContain('Esegui con PowerShell');
    expect(screen.getByTestId('comando-powershell').textContent).toContain('ExecutionPolicy Bypass');
  });
});
