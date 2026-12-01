import { test, expect } from '@playwright/test';
import { mockApiResponse, delivery } from './fixtures';

/**
 * Il giro del fattorino, visto dal telefono.
 *
 * Tre cose che prima non c'erano o non si vedevano: quale consegna viene
 * adesso, se il telefono ha mandato quello che è stato fatto, e il pulsante
 * che chiude la consegna sempre sotto il pollice.
 */

const apriFattorino = async (page, percorso = '/driver') => {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockApiResponse(url.pathname)),
    });
  });
  await page.route('**/ws**', (route) => route.abort());
  const errori = [];
  page.on('pageerror', (err) => errori.push(err.message));
  await page.goto(percorso, { waitUntil: 'domcontentloaded' });
  return errori;
};

test('dashboard: la prossima consegna è riconoscibile e la barra è fissa', async ({ page }) => {
  const errori = await apriFattorino(page);

  await expect(page.getByTestId('driver-dashboard')).toBeVisible();
  await expect(page.getByTestId('etichetta-prossima')).toBeVisible();
  await expect(page.getByTestId(`carta-consegna-${delivery.delivery_id}`)).toHaveAttribute('data-prossima', 'si');

  const barra = page.getByTestId('barra-azione-fissa');
  await expect(barra).toBeVisible();
  await expect(page.getByTestId('apri-prossima-consegna')).toContainText('Anna Verdi');
  await expect(page.getByTestId('barra-naviga')).toBeVisible();
  await expect(page.getByTestId('barra-chiama')).toBeVisible();

  // La barra sta in fondo allo schermo e non copre la navigazione dell'app:
  // due barre sovrapposte renderebbero intoccabile una delle due.
  const posizione = await barra.boundingBox();
  const navigazione = await page.locator('.mobile-nav').boundingBox();
  const altezza = page.viewportSize().height;
  expect(posizione.y).toBeGreaterThan(altezza / 2);
  expect(posizione.y + posizione.height).toBeLessThanOrEqual(navigazione.y + 1);

  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});

test('dashboard: lo stato della sincronizzazione si vede', async ({ page }) => {
  const errori = await apriFattorino(page);

  const stato = page.getByTestId('stato-sincronizzazione');
  await expect(stato).toBeVisible();
  await expect(stato).toHaveAttribute('data-stato', 'ok');
  await expect(stato).toContainText('Sincronizzato');

  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});

test('dettaglio: conferma, naviga e chiama stanno nella barra in basso', async ({ page }) => {
  const errori = await apriFattorino(page, `/driver/delivery/${delivery.delivery_id}`);

  await expect(page.getByTestId('delivery-detail')).toBeVisible();
  await expect(page.getByTestId('barra-azione-fissa')).toBeVisible();
  await expect(page.getByTestId('update-status-picked_up')).toBeVisible();
  await expect(page.getByTestId('barra-naviga')).toBeVisible();
  await expect(page.getByTestId('barra-chiama')).toBeVisible();
  // Le note compaiono una volta sola.
  await expect(page.getByText('Citofono 3')).toHaveCount(1);

  expect(errori, `errori JS: ${errori.join(' | ')}`).toHaveLength(0);
});
