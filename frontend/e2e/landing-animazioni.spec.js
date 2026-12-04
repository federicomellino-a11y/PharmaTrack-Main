import { test, expect } from '@playwright/test';

/**
 * Le animazioni della pagina pubblica, sul bundle vero.
 *
 * Due cose devono restare vere:
 * 1. scorrendo, la sezione che arriva a schermo si vede (opacita' piena). Una
 *    sezione che resta trasparente e' la stessa cosa di una pagina bianca: e'
 *    successo con le animazioni in altre app, quindi si controlla il valore
 *    calcolato, non la classe;
 * 2. chi ha chiesto meno animazioni al sistema la pagina la vede subito, senza
 *    dover scorrere nulla.
 */

test.describe('pagina pubblica: animazioni allo scorrimento', () => {
  test('le sezioni diventano visibili quando si scorre', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();

    const sezione = page.locator('[data-in-vista]').filter({ hasText: 'Funzionalità' }).first();
    await sezione.scrollIntoViewIfNeeded();

    await expect(sezione).toHaveAttribute('data-in-vista', 'si');
    await expect
      .poll(async () => sezione.evaluate((nodo) => getComputedStyle(nodo).opacity))
      .toBe('1');
  });

  test.describe('con meno animazioni richieste', () => {
    // Il sistema dice di ridurre il movimento: la pagina deve essere tutta
    // visibile senza che nessuno scorra.
    test.use({ reducedMotion: 'reduce' });

    test('tutto e visibile senza scorrere', async ({ page }) => {
      await page.goto('/');
      // la pagina si monta dopo il caricamento: si aspetta il titolo, non un timer
      await expect(page.locator('h1')).toBeVisible();

      const sezioni = page.locator('[data-in-vista]');
      const quante = await sezioni.count();
      expect(quante).toBeGreaterThan(3);

      for (let indice = 0; indice < quante; indice += 1) {
        const nodo = sezioni.nth(indice);
        await expect(nodo).toHaveAttribute('data-in-vista', 'si');
        await expect
          .poll(async () => nodo.evaluate((el) => getComputedStyle(el).opacity))
          .toBe('1');
      }
    });
  });
});
