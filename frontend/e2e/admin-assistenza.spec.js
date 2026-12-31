import { test, expect } from '@playwright/test';
import { mockApiResponse, adminUser } from './fixtures';

/**
 * Le schede nuove della console: Azioni, Errori, Assistenza.
 *
 * Sono i pannelli che l'assistenza usa al telefono. Un errore qui non si vede
 * dai test unitari (che montano i componenti uno per uno): serve la pagina
 * vera, con le schede Radix che cambiano al clic.
 */

const apriConsole = async (page) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const percorso = url.pathname.replace(/^\/api/, '');
    let corpo = mockApiResponse(url.pathname);
    if (percorso === '/admin/me') corpo = adminUser;
    if (percorso === '/admin/activity') {
      corpo = {
        items: [{
          audit_id: 'aud_1',
          actor: 'mario@farmacia.it',
          actor_role: 'pharmacy',
          entity: 'consegna',
          entity_id: 'del_8f3a91',
          action: 'elimina',
          esito: 'ok',
          created_at: '2026-12-01T08:00:00+00:00',
          detail: { metodo: 'DELETE', stato: 200, percorso: '/api/deliveries/del_8f3a91' },
        }],
        total: 1, page: 1, pages: 1,
      };
    }
    if (percorso === '/admin/errors') {
      corpo = {
        items: [{ error_id: 'err_1', message: 'Cannot read properties of undefined', level: 'error', url: '/deliveries', created_at: '2026-12-01T08:10:00+00:00' }],
        conteggi: { aperto: 1, in_lavorazione: 0, risolto: 0, ignorato: 0 },
        total: 1, page: 1, pages: 1,
      };
    }
    if (percorso === '/admin/deleted-deliveries') {
      corpo = {
        items: [{
          delivery_id: 'del_8f3a91', customer_name: 'Maria Rossi', amount: 12.5, status: 'cancelled',
          pharmacy_name: 'Farmacia Prova', deleted_at: '2026-12-01T09:00:00+00:00', deleted_by_email: 'mario@farmacia.it',
        }],
        total: 1, page: 1, pages: 1,
      };
    }
    if (percorso === '/admin/drivers') corpo = { items: [], total: 0 };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) });
  });
  await page.route('**/ws**', (route) => route.abort());

  const errori = [];
  page.on('pageerror', (err) => errori.push(err.message));
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Console super admin')).toBeVisible();
  return errori;
};

test('scheda Azioni: mostra chi ha eliminato una consegna', async ({ page }) => {
  const errori = await apriConsole(page);
  // Radix cambia scheda sul mousedown, non sul click.
  await page.getByTestId('scheda-azioni').dispatchEvent('mousedown');

  await expect(page.getByText('Registro azioni')).toBeVisible();
  await expect(page.getByText('mario@farmacia.it')).toBeVisible();
  // Compare sia come identificativo sia dentro il percorso: si cerca quello esatto.
  await expect(page.getByText('del_8f3a91', { exact: true })).toBeVisible();
  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});

test('scheda Errori: mostra il messaggio e permette di chiuderlo', async ({ page }) => {
  const errori = await apriConsole(page);
  await page.getByTestId('scheda-errori').dispatchEvent('mousedown');

  await expect(page.getByText('Errori delle applicazioni')).toBeVisible();
  await expect(page.getByText('Cannot read properties of undefined')).toBeVisible();
  await expect(page.getByText('Risolto')).toBeVisible();
  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});

test('scheda Assistenza: consegne eliminate e percorsi', async ({ page }) => {
  const errori = await apriConsole(page);
  await page.getByTestId('scheda-assistenza').dispatchEvent('mousedown');

  await expect(page.getByText('Consegne eliminate', { exact: true })).toBeVisible();
  await expect(page.getByText('Maria Rossi')).toBeVisible();
  await expect(page.getByText('Percorso di un fattorino')).toBeVisible();
  await expect(page.getByText('Scegli un fattorino per vedere il percorso.')).toBeVisible();
  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});
