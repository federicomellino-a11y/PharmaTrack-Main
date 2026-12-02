import { test, expect } from '@playwright/test';
import { mockApiResponse, pharmacyUser } from './fixtures';

/**
 * Report e sezioni amministrative raggiungibili.
 *
 * Dopo il riordino di Impostazioni e Archivio e le modifiche al Report, questa
 * prova apre le pagine vere e verifica che ci siano ancora: una sezione che
 * smette di caricare non si vede dai test dei singoli componenti.
 */

const apri = async (page, percorso) => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const cammino = url.pathname.replace(/^\/api/, '');
    let corpo = mockApiResponse(url.pathname);
    if (cammino === '/auth/me') corpo = pharmacyUser;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(corpo) });
  });
  await page.route('**/ws**', (route) => route.abort());
  const errori = [];
  page.on('pageerror', (err) => errori.push(err.message));
  await page.goto(percorso, { waitUntil: 'domcontentloaded' });
  return errori;
};

test('Report: cinque schede, periodo "Oggi" e confronto che si spegne', async ({ page }) => {
  const errori = await apri(page, '/reports');
  await expect(page.getByTestId('reports-page')).toBeVisible();

  // Le cinque schede restano tutte.
  for (const nome of ['Panoramica', 'Incassi', 'Clienti', 'Consegne', 'Squadra']) {
    await expect(page.getByRole('tab', { name: nome })).toBeVisible();
  }

  // I periodi: c'è anche oggi, e il confronto si può nascondere.
  await expect(page.getByTestId('periodo-day')).toBeVisible();
  await expect(page.getByTestId('periodo-year')).toBeVisible();
  const confrontoPrima = await page.getByTestId('confronto-periodo').count();
  const nonDisponibile = await page.getByTestId('confronto-non-disponibile').count();
  expect(confrontoPrima + nonDisponibile).toBeGreaterThan(0);

  await page.getByTestId('toggle-confronto').click();
  await expect(page.getByTestId('confronto-periodo')).toHaveCount(0);
  await expect(page.getByTestId('confronto-non-disponibile')).toHaveCount(0);

  // Le schede continuano a funzionare senza confronto.
  await page.getByRole('tab', { name: 'Incassi' }).dispatchEvent('mousedown');
  await expect(page.getByText('Come sono entrati i soldi', { exact: false })).toBeVisible();

  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});

for (const sezione of [
  { percorso: '/dashboard', nome: 'Dashboard' },
  { percorso: '/deliveries', nome: 'Consegne' },
  { percorso: '/customers', nome: 'Clienti' },
  { percorso: '/drivers', nome: 'Fattorini' },
  { percorso: '/archive', nome: 'Archivio' },
  { percorso: '/settings', nome: 'Impostazioni' },
  { percorso: '/integrations', nome: 'Integrazioni' },
  { percorso: '/chat', nome: 'Chat' },
  { percorso: '/shifts', nome: 'Turni' },
  { percorso: '/tracking', nome: 'Tracking' },
  { percorso: '/notes', nome: 'Block Notes' },
  { percorso: '/doctors', nome: 'Medici' },
  { percorso: '/useful-numbers', nome: 'Numeri Utili' },
]) {
  test(`${sezione.nome}: la sezione si apre e non resta vuota`, async ({ page }) => {
    const errori = await apri(page, sezione.percorso);
    // Il titolo della sezione c'è: la pagina non è un contenitore vuoto.
    await expect(page.getByTestId('titolo-pagina')).toContainText(sezione.nome);
    await expect(page.locator('body')).not.toHaveText(/^\s*$/);
    await expect(page.getByText('La schermata bianca è stata intercettata')).toHaveCount(0);
    expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
  });
}
