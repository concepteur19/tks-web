import { expect, test } from '@playwright/test';
import { reveal, waitForIslands } from './stay.ts';

const PAGES = ['/', '/contact', '/mentions-legales'];

for (const [label, width, container] of [
  ['l’onglet, sur téléphone', 360, 'tab-bar'],
  ['l’icône de l’en-tête, sur ordinateur', 1440, 'site-header'],
] as const) {
  test(`le compteur de ${label} affiche 2 après deux ajouts, sur toutes les pages`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/experiences/activites');
    await waitForIslands(page);
    for (const title of ['Kayak', 'Paddle']) {
      const button = page.getByRole('button', { name: `Ajouter à mon séjour : ${title}` });
      await reveal(button);
      await button.click();
    }
    for (const path of PAGES) {
      await page.goto(path);
      await waitForIslands(page);
      const badge = page.getByTestId(container).getByTestId('stay-badge');
      await expect(badge).toBeVisible();
      await expect(badge).toContainText('2');
    }
  });
}

test('le catalogue des îlots est dans l’en-tête, lu avant tout îlot', async ({ page }) => {
  // Scripts en cache et réseau lent : un îlot peut démarrer avant la fin du HTML. Un catalogue
  // en bas de page n'était pas encore lu, et le séjour enregistré était vidé (2026-11-30).
  for (const path of ['/', '/formules', '/experiences/jet-ski', '/sejour']) {
    await page.goto(path);
    const order = await page.evaluate(() => {
      const catalog = document.head.querySelector('#kibreeze-catalog');
      const island = document.querySelector('astro-island');
      return {
        inHead: catalog !== null,
        beforeIslands:
          catalog !== null &&
          island !== null &&
          (catalog.compareDocumentPosition(island) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      };
    });
    expect(order, path).toEqual({ inHead: true, beforeIslands: true });
  }
});

test('l’apparition du compteur ne décale pas la mise en page', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'layout-shift n’est mesuré que par Chromium');
  // On n'observe que l'apparition du compteur, sur une page déjà chargée : un ajout fait dans un
  // autre onglet arrive par l'événement storage, sans geste de l'utilisateur qui masquerait un
  // décalage. Mesurer depuis le chargement compterait aussi une peinture à mi-lecture de
  // l'en-tête (0,0013, une fois sur dix environ) qui ne doit rien au compteur.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/contact');
  await waitForIslands(page);
  await expect(page.getByTestId('tab-bar').getByTestId('stay-badge')).toHaveCount(0);
  await page.evaluate(() => {
    const target = window as Window & { layoutShift?: number };
    target.layoutShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        target.layoutShift! += (entry as PerformanceEntry & { value: number }).value;
      }
    }).observe({ type: 'layout-shift' });
  });

  const other = await context.newPage();
  await other.goto('/contact');
  await other.evaluate(() =>
    localStorage.setItem(
      'kibreeze.selection.v1',
      JSON.stringify({
        version: 1,
        items: [{ serviceId: 'kayak', quantities: [2], optionIds: [] }],
        stay: {},
        updatedAt: new Date().toISOString(),
      }),
    ),
  );
  await other.close();

  await expect(page.getByTestId('tab-bar').getByTestId('stay-badge')).toBeVisible();
  await page.waitForTimeout(500);
  const shift = await page.evaluate(
    () => (window as Window & { layoutShift?: number }).layoutShift,
  );
  expect(shift).toBe(0);
});
