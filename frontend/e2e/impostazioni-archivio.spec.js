import { test, expect } from '@playwright/test';
import { mockApiResponse, delivery, pharmacyUser } from './fixtures';
import { AREE_IMPOSTAZIONI } from '../src/lib/areeImpostazioni.js';

/**
 * Impostazioni e Archivio, dopo il riordino.
 *
 * Le due sezioni sono state riorganizzate (cinque aree in Impostazioni, schede
 * documento in Archivio). Il rischio di un riordino è che una parte sparisca:
 * qui si controlla che ogni area si apra davvero e che la riga dell'archivio
 * mostri importo, metodo e fattorino.
 */

const apri = async (page, percorso) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const cammino = url.pathname.replace(/^\/api/, '');
    let corpo = mockApiResponse(url.pathname);
    if (cammino === '/auth/me') corpo = pharmacyUser;
    if (cammino === '/archive') {
      corpo = {
        deliveries: [{
          ...delivery,
          status: 'delivered',
          amount: 12.5,
          payment_method: 'pos',
          driver_name: 'Luca Bianchi',
          actual_delivery: '2026-11-28T10:15:00Z',
        }],
        pages: 1,
        total: 1,
      };
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) });
  });
  await page.route('**/ws**', (route) => route.abort());
  const errori = [];
  page.on('pageerror', (err) => errori.push(err.message));
  await page.goto(percorso, { waitUntil: 'domcontentloaded' });
  return errori;
};

test('Impostazioni: le cinque aree si aprono tutte', async ({ page }) => {
  const errori = await apri(page, '/settings');
  await expect(page.getByTestId('settings-page')).toBeVisible();

  for (const area of AREE_IMPOSTAZIONI) {
    const pillola = page.getByTestId(`scheda-${area.valore}`);
    await expect(pillola).toBeVisible();
    await expect(pillola).toContainText(area.etichetta);
    // Radix cambia scheda sul mousedown, non sul click.
    await pillola.dispatchEvent('mousedown');
    await expect(page.getByTestId('descrizione-area')).toContainText(area.descrizione.slice(0, 18));
  }

  // Lo stato del salvataggio ha un posto fisso: non è più solo un fumetto.
  await expect(page.getByTestId('stato-salvataggio')).toBeVisible();
  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});

test('Impostazioni: le integrazioni si gestiscono solo nella loro pagina', async ({ page }) => {
  await apri(page, '/settings');
  await page.getByTestId('scheda-dati').dispatchEvent('mousedown');

  // In Impostazioni resta il rimando, non la configurazione duplicata.
  await expect(page.getByTestId('rimando-integrazioni')).toBeVisible();
  await expect(page.getByTestId('apri-integrazioni')).toHaveAttribute('href', '/integrations');
  await expect(page.getByTestId('pulsante-magico-impostazioni')).toHaveCount(0);
});

test('Archivio: la scheda documento mostra importo, metodo e fattorino', async ({ page }) => {
  const errori = await apri(page, '/archive');

  await expect(page.getByTestId(`importo-${delivery.delivery_id}`)).toContainText('12,50');
  await expect(page.getByTestId(`pagamento-${delivery.delivery_id}`)).toContainText('POS');
  await expect(page.getByTestId(`fattorino-${delivery.delivery_id}`)).toContainText('Luca Bianchi');
  // Ricerca e filtri restano al loro posto.
  await expect(page.getByTestId('search-archive')).toBeVisible();
  await expect(page.getByTestId('filtro-periodo')).toBeVisible();
  await expect(page.getByTestId('filtro-stato')).toBeVisible();
  await expect(page.getByTestId('filtro-fattorino')).toBeVisible();
  await expect(page.getByTestId('filtro-pagamento')).toBeVisible();
  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});
