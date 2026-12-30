import { test, expect } from '@playwright/test';
import { mockApiResponse, pharmacyUser } from './fixtures';

/**
 * La home del 7/12 pomeriggio, chiesta da Federico:
 * - un solo pannello con i numeri della giornata e le cose da gestire (prima
 *   erano due blocchi con la stessa funzione);
 * - un solo grafico con il selettore settimana / mese / anno;
 * - via "Annullate" e "Tot. consegne" dai totali in coda;
 * - il contatore clienti deve dire lo stesso numero dell'anagrafica.
 */

async function prepara(page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pharmacyUser) }),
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

test.describe('home unificata', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('numeri e cose da gestire stanno in un pannello solo', async ({ page }) => {
    await prepara(page);
    await page.goto('/dashboard');
    const pannello = page.getByTestId('pannello-oggi');
    await expect(pannello).toBeVisible();
    await expect(pannello.getByTestId('kpi-home')).toBeVisible();
    await expect(pannello.getByTestId('da-gestire-ora')).toBeVisible();
  });

  test('il grafico cambia periodo dal selettore', async ({ page }) => {
    await prepara(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('periodo-settimanale')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('periodo-annuale').click();
    await expect(page.getByTestId('periodo-annuale')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('periodo-settimanale')).toHaveAttribute('aria-pressed', 'false');
    // il grafico resta disegnato dopo il cambio
    await expect(page.getByTestId('cassa-e-andamento').locator('svg').first()).toBeVisible();
  });

  test('i totali in coda non ci sono piu', async ({ page }) => {
    await prepara(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();
    await expect(page.getByTestId('totali-storici')).toHaveCount(0);
    await expect(page.getByText('Annullate')).toHaveCount(0);
    await expect(page.getByText('Tot. consegne')).toHaveCount(0);
  });

  test('il contatore clienti dice il numero dell anagrafica', async ({ page }) => {
    await prepara(page);
    await page.goto('/dashboard');
    const kpiClienti = page.getByTestId('kpi-clienti');
    await expect(kpiClienti).toBeVisible();
    // la fixture ha un cliente in anagrafica: il riquadro deve dire 1, non 0
    await expect(kpiClienti).toContainText('Clienti');
    await expect(kpiClienti).not.toContainText('0');
  });
});
