import { test, expect } from '@playwright/test';
import { mockApiResponse, pharmacyUser } from './fixtures';

/**
 * Le rifiniture della home del 7/12, sul bundle vero:
 * - confronto con ieri nei numeri in alto, che si spegne dalle Impostazioni;
 * - media della settimana sul grafico (una linea di riferimento disegnata).
 */

async function prepara(page, utente = pharmacyUser) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(utente) }),
  );
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/me') return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockApiResponse(url.pathname)),
    });
  });
  await page.route('**/ws**', (route) => route.abort());
}

test.describe('home: cruscotto', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('i numeri in alto dicono il confronto con ieri', async ({ page }) => {
    await prepara(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();
    await expect(page.getByTestId('confronto-ieri').first()).toBeVisible();
  });

  test('spegnendo "Confronta con ieri" dalle Impostazioni il confronto sparisce', async ({ page }) => {
    await prepara(page, { ...pharmacyUser, settings: { ...(pharmacyUser.settings || {}), kpi_confronto: false } });
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();
    await expect(page.getByTestId('confronto-ieri')).toHaveCount(0);
  });

  test('il grafico della settimana ha la linea della media', async ({ page }) => {
    await prepara(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();
    const grafico = page.getByTestId('cassa-e-andamento');
    await expect(grafico.locator('svg').first()).toBeVisible();
    // la linea di riferimento e' disegnata tratteggiata e ha l'etichetta "media"
    await expect(grafico.getByText(/media/i)).toBeVisible();
  });
});
