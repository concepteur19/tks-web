import { expect, test } from '@playwright/test';
import { decodedMessage, plain, seedSelection, waitForIslands } from './stay.ts';

/** Page Formules (005) : parcours de visite (US2), puis formules d'activités (US3). */
test.describe('parcours de visite', () => {
  test('la page Tourisme mène aux parcours', async ({ page }) => {
    await page.goto('/experiences');
    await page.getByTestId('tours-entry').click();
    await expect(page).toHaveURL(/\/formules#parcours$/);
  });

  for (const [path, lang, from, minimum, quote, note] of [
    [
      '/formules',
      'fr',
      'À partir de 30 000 FCFA',
      'Minimum 2 personnes',
      'Sur devis',
      'Prix de départ par personne',
    ],
    [
      '/en/packages',
      'en',
      'From 30,000 FCFA',
      'Minimum 2 people',
      'On request',
      'Starting price per person',
    ],
  ] as const) {
    test(`six parcours, étapes, prix et mentions (${lang})`, async ({ page }) => {
      await page.goto(path);
      // Six parcours, puis les trois de Culture & Découverte (2026-11-29).
      await expect(
        page.locator('[data-section="tours"] > ul').getByTestId('tour-card'),
      ).toHaveCount(6);
      await expect(page.getByTestId('tour-card')).toHaveCount(9);
      const essentiel = page.locator('[id="essentiel-de-kribi"]');
      const text = plain(await essentiel.textContent());
      expect(text).toContain(from);
      expect(text).toContain(minimum);
      expect(text).toContain(note);
      await expect(essentiel.locator('[data-degressive]')).toHaveCount(1);
      await expect(essentiel.locator('ol li')).toHaveCount(4);
      await expect(essentiel.locator('ol li a')).toHaveCount(4);
      // Tarifs donnés par Franck en novembre 2026 : plus aucun parcours sur devis.
      for (const [id, price] of [
        ['kribi-et-ebodje', lang === 'fr' ? '65 000 FCFA' : '65,000 FCFA'],
        ['au-fil-de-l-eau', lang === 'fr' ? '15 000 FCFA' : '15,000 FCFA'],
      ] as const) {
        const card = page.locator(`[id="${id}"]`);
        expect(plain(await card.textContent())).toContain(price);
        expect(plain(await card.textContent())).not.toContain(quote);
        await expect(card.getByTestId('line-customizer')).toHaveCount(1);
      }
      // « Fleuve Lobé » n'a pas de fiche : texte sans lien.
      const nature = page.locator('[id="nature-et-littoral"] ol li');
      await expect(nature).toHaveCount(4);
      await expect(nature.nth(1).locator('a')).toHaveCount(0);
    });
  }

  test('ajouter L’Essentiel pour 4 depuis sa carte : une ligne, 120 000 FCFA, total estimatif', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/formules');
    await waitForIslands(page);
    const card = page.locator('[id="essentiel-de-kribi"]');
    await card.scrollIntoViewIfNeeded();
    await expect(
      card.getByTestId('line-customizer').locator('xpath=ancestor::astro-island[1]'),
    ).not.toHaveAttribute('ssr', /.*/);
    const more = card.getByRole('button', { name: 'Augmenter : Nombre de personnes' });
    await more.click();
    await more.click();
    // « Personnaliser ce parcours » est désormais réservé à WhatsApp, sur la fiche (010).
    const add = card.getByRole('button', { name: /^Ajouter à mon séjour/ });
    // Centré avant le clic : en bas de l'écran, la barre d'onglets fixe le recouvre.
    await add.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await add.click();
    await expect(page.getByTestId('toast')).toContainText('ajouté');
    await page.goto('/sejour');
    const line = page.getByTestId('stay-line');
    await expect(line).toHaveCount(1);
    expect(plain(await line.textContent())).toContain('4 personnes');
    expect(plain(await line.textContent())).toContain('120 000 FCFA');
    expect(plain(await page.locator('[data-testid="stay-total"]:visible').textContent())).toContain(
      'Total estimatif',
    );
  });

  test('Kribi & Ebodjé pour 3 : ligne à 195 000 FCFA', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await seedSelection(page, [{ serviceId: 'kribi-et-ebodje', quantities: [3] }]);
    expect(plain(await page.getByTestId('stay-line').textContent())).toContain('195 000 FCFA');
  });

  test('sans JavaScript, chaque parcours se demande sur WhatsApp', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/formules');
    const link = page
      .locator('[id="essentiel-de-kribi"]')
      .getByRole('link', { name: 'Demander sur WhatsApp' });
    await expect(link).toHaveAttribute('href', /^https:\/\/wa\.me\//);
    expect(decodedMessage(await link.getAttribute('href'))).toContain("L'Essentiel de Kribi");
    await context.close();
  });

  test('Culture & Découverte : texte de Franck, trois formules, tarifs fixes', async ({ page }) => {
    await page.goto('/formules');
    const group = page.locator('[id="culture-decouverte"]');
    await expect(group.getByRole('heading', { level: 3 })).toHaveText('Culture & Découverte');
    await expect(group).toContainText('Kribi ne se résume pas à ses plages.');
    await expect(group.getByTestId('tour-card')).toHaveCount(3);
    for (const [id, title, price, steps] of [
      ['kribi-terre-d-histoire', 'Kribi, terre d’histoire', '30 000 FCFA / personne', 3],
      ['au-coeur-des-traditions', 'Au cœur des traditions', '35 000 FCFA / personne', 4],
      ['l-ame-des-pecheurs', 'L’âme des pêcheurs', '55 000 FCFA / personne', 3],
    ] as const) {
      const card = group.locator(`[id="${id}"]`);
      const text = plain(await card.textContent());
      expect(text).toContain(title);
      expect(text).toContain(price);
      expect(text).not.toContain('À partir de');
      expect(text).not.toContain('Prix de départ');
      await expect(card.locator('ol li')).toHaveCount(steps);
      await expect(card.getByRole('button', { name: /^Ajouter à mon séjour/ })).toHaveCount(1);
    }
  });

  test('pas de défilement horizontal à 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/formules');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});

test.describe('formules d’activités', () => {
  test('après les parcours : base de 2 personnes, quatre formules, badge, groupes', async ({
    page,
  }) => {
    await page.goto('/formules');
    const text = plain(await page.locator('main').innerText());
    expect(text.indexOf('Parcours de visite')).toBeLessThan(text.indexOf("Formules d'activités"));
    expect(text).toContain('Tous nos forfaits sont calculés sur une base de 2 personnes.');
    const cards = page.locator('[data-section="packages"]').getByTestId('package-card');
    await expect(cards).toHaveCount(4);
    // Plus les 12 Packs Chutes de la Lobé, dans leur section (2026-11-29).
    await expect(page.getByTestId('package-card')).toHaveCount(16);
    const evasion = page.locator('[id="formule-evasion"]');
    expect(plain(await evasion.textContent())).toContain('35 000 FCFA / 2 personnes');
    // Kayak, jet-ski ou quad au choix : une ligne, trois liens (retours du 2026-10-27).
    await expect(evasion.locator('ul li')).toHaveCount(5);
    await expect(evasion.locator('ul a')).toHaveCount(7);
    expect(plain(await evasion.textContent())).toContain('Kayak, Jet-ski ou Quad, au choix');
    await expect(page.locator('[id="formule-premium"]')).toContainText('Le plus complet');
    await expect(page.locator('[data-section="groups"]').getByRole('link')).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\//,
    );
  });

  test('Packs Chutes de la Lobé : quatre familles, douze packs, tarifs par personne', async ({
    page,
  }) => {
    await page.goto('/formules');
    const section = page.locator('[id="packs-chutes-de-la-lobe"]');
    await expect(section.getByRole('heading', { level: 2 })).toHaveText('Packs Chutes de la Lobé');
    for (const [family, title, count] of [
      ['escapades', 'Kibreeze Escapades', 3],
      ['aventure-plus', 'Kibreeze Aventure+', 4],
      ['horizons', 'Kibreeze Horizons', 3],
      ['adrenaline', 'Kibreeze Adrénaline', 2],
    ] as const) {
      const block = section.locator(`[id="${family}"]`);
      await expect(block.getByRole('heading', { level: 3 })).toHaveText(title);
      await expect(block.getByTestId('package-card')).toHaveCount(count);
    }
    // Tarifs transmis par Franck le 2026-11-29, par personne.
    for (const [id, price] of [
      ['pack-escapades-1', '10 000 FCFA / personne'],
      ['pack-escapades-3', '20 000 FCFA / personne'],
      ['pack-aventure-plus-3', '25 000 FCFA / personne'],
      ['pack-aventure-plus-4', '50 000 FCFA / personne'],
      ['pack-horizons-1', '25 000 FCFA / personne'],
    ] as const) {
      const text = plain(await section.locator(`[id="${id}"]`).textContent());
      expect(text, id).toContain(price);
      expect(text, id).not.toContain('Sur devis');
    }
    for (const [id, price, last] of [
      ['pack-adrenaline-1', '40 000 FCFA / personne', 'Bouée tractée'],
      ['pack-adrenaline-2', '45 000 FCFA / personne', 'Bulle tractée'],
    ] as const) {
      const card = section.locator(`[id="${id}"]`);
      expect(plain(await card.textContent())).toContain(price);
      const items = card.locator('ul li');
      await expect(items).toHaveCount(4);
      await expect(items.nth(0)).toHaveText('Visite guidée des chutes de la Lobé en pirogue');
      // L'excursion en bateau mène aux chutes, qui proposent pirogue et chaloupe (vocal du 2026-11-29).
      await expect(items.nth(1).getByRole('link')).toHaveAttribute(
        'href',
        '/experiences/chutes-de-la-lobe',
      );
      await expect(items.nth(3)).toHaveText(last);
    }
  });

  test('chaque formule a sa fiche : activités incluses, tarif, ajout et personnalisation', async ({
    page,
  }) => {
    await page.goto('/formules');
    await page.locator('[id="formule-premium"]').getByTestId('package-link').click();
    await expect(page).toHaveURL(/\/formules\/formule-premium$/);
    await expect(page.getByTestId('package-items').locator('li')).toHaveCount(8);
    await expect(page.locator('nav[aria-label*="Ariane"] a')).toHaveAttribute(
      'href',
      '/formules#formules',
    );
    await page.goto('/formules/pack-horizons-1');
    await expect(page.locator('h1')).toHaveText('Horizons 1');
    await expect(page.getByTestId('package-items')).toContainText('Visite du village Bagyeli');
    await expect(page.locator('main')).toContainText('25 000 FCFA / personne');
    await expect(page.getByRole('link', { name: 'Personnaliser cette formule' })).toBeVisible();
    await expect(page.locator('nav[aria-label*="Ariane"] a')).toHaveAttribute(
      'href',
      '/formules#packs-chutes-de-la-lobe',
    );
    await page.goto('/en/packages/pack-adrenaline-1');
    await expect(page.locator('main')).toContainText('40,000 FCFA / person');
    await expect(page.getByRole('link', { name: 'Customise this package' })).toBeVisible();
  });

  test('ajouter Évasion : une ligne, puis « Déjà dans mon séjour »', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/formules');
    await waitForIslands(page);
    const button = page.locator('[id="formule-evasion"]').getByTestId('quick-add');
    await button.scrollIntoViewIfNeeded();
    await expect(button.locator('xpath=ancestor::astro-island[1]')).not.toHaveAttribute(
      'ssr',
      /.*/,
    );
    await expect(button).toHaveText('Ajouter à mon séjour');
    await button.click();
    await expect(button).toHaveText('Déjà dans mon séjour');
    await page.goto('/sejour');
    const line = page.getByTestId('stay-line');
    await expect(line).toHaveCount(1);
    expect(plain(await line.textContent())).toContain('35 000 FCFA');
  });

  test('séjour logement + parcours + formule + expérience : message complet', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await seedSelection(page, [
      { serviceId: 'studio-40000', quantities: [3] },
      { serviceId: 'essentiel-de-kribi', quantities: [4] },
      { serviceId: 'formule-evasion', quantities: [] },
      { serviceId: 'kayak', quantities: [2] },
    ]);
    await expect(page.getByTestId('stay-line')).toHaveCount(4);
    const message = decodedMessage(
      await page.locator('[data-testid="send-stay"]:visible').getAttribute('href'),
    );
    expect(message).toContain('Studio, à partir de 40 000 FCFA la nuit — 3 nuits');
    expect(message).toContain("L'Essentiel de Kribi — 4 personnes");
    expect(message).toContain('Formule Évasion');
    expect(message).toContain('Kayak — 2 personnes');
  });

  test('l’accueil affiche les prix des formules, tirés des formules', async ({ page }) => {
    await page.goto('/');
    const teaser = plain(await page.locator('[data-section="packages"]').textContent());
    expect(teaser).toContain('55 000 FCFA');
    expect(teaser).toContain('60 000 FCFA');
  });
});
