import { test, expect } from '@playwright/test';
import { mockApiResponse, pharmacyUser } from './fixtures';

/**
 * Sul PC la pagina non scorre: scorre solo il contenuto, e il menu a sinistra
 * resta fermo dov'e'. La home deve entrare tutta nello schermo, senza scorrere.
 *
 * Chiesto da Federico il 4/12: "imposta tutte le grandezze delle pagine in modo
 * che entri tutto sullo schermo del pc, senza dover scrollare; tieni il menu a
 * sinistra fisso se si scrolla". Prima la cornice era min-h-screen: cresceva con
 * il contenuto, quindi scorreva la pagina intera e la barra laterale se ne
 * andava via.
 */

async function preparaFarmacia(page) {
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

test.describe('cornice sul PC', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('la pagina non scorre: scorre solo il contenuto', async ({ page }) => {
    await preparaFarmacia(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();

    const misure = await page.evaluate(() => ({
      pagina: document.documentElement.scrollHeight,
      schermo: document.documentElement.clientHeight,
    }));
    expect(misure.pagina).toBeLessThanOrEqual(misure.schermo + 1);
  });

  test('la home entra tutta nello schermo, senza scorrere', async ({ page }) => {
    await preparaFarmacia(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();
    await page.waitForTimeout(500); // il grafico prende le misure

    const eccesso = await page.evaluate(() => {
      const main = document.querySelector('main');
      return main.scrollHeight - main.clientHeight;
    });
    expect(eccesso).toBeLessThanOrEqual(2);
  });

  test('scorrendo una pagina lunga il menu a sinistra resta fermo', async ({ page }) => {
    await preparaFarmacia(page);
    await page.goto('/customers');
    await expect(page.locator('main')).toBeVisible();
    await page.waitForTimeout(400);

    const menu = page.locator('aside');
    const prima = await menu.boundingBox();
    expect(prima.y).toBeLessThanOrEqual(1);
    expect(prima.height).toBeGreaterThan(700); // occupa tutta l'altezza

    // si scorre il contenuto fino in fondo
    await page.evaluate(() => {
      const main = document.querySelector('main');
      main.scrollTop = main.scrollHeight;
    });
    await page.waitForTimeout(300);

    const dopo = await menu.boundingBox();
    expect(dopo.y).toBeLessThanOrEqual(1);
    await expect(menu).toBeVisible();
  });

  test('nessun testo esce dalle card della home', async ({ page }) => {
    // Il 4/12, stringendo la home, i cinque riquadri di "Da gestire ora" sono
    // finiti in una colonna troppo stretta e le scritte uscivano dalle card.
    // Qui si controlla il riquadro vero, non la classe: ogni elemento di testo
    // deve stare dentro il proprio spazio.
    await preparaFarmacia(page);
    await page.goto('/dashboard');
    await expect(page.getByTestId('pharmacy-dashboard')).toBeVisible();
    await page.waitForTimeout(400);

    const sbordano = await page.evaluate(() => {
      const radice = document.querySelector('[data-testid="pharmacy-dashboard"]');
      const trovati = [];
      for (const nodo of radice.querySelectorAll('*')) {
        const stile = getComputedStyle(nodo);
        if (stile.display === 'none' || stile.visibility === 'hidden') continue;
        if (stile.overflowX !== 'visible') continue;
        if (nodo.scrollWidth > nodo.clientWidth + 2 && nodo.clientWidth > 0) {
          trovati.push((nodo.textContent || '').trim().slice(0, 40));
        }
      }
      return trovati.slice(0, 5);
    });
    expect(sbordano).toEqual([]);
  });
});
