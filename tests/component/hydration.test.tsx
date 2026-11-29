/**
 * Reprise du HTML du serveur (2026-11-29) : le serveur rend sans le séjour du visiteur, Preact ne
 * corrige ni la valeur d'un champ ni `disabled` en reprenant ce HTML. Chaque test rend l'îlot
 * comme le serveur, puis le reprend avec `hydrate`, comme Astro dans le navigateur.
 */
import { act, cleanup } from '@testing-library/preact';
import { hydrate as hydrateDom, type VNode } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ExperienceConfigurator from '../../src/features/selection/ExperienceConfigurator.tsx';
import LineCustomizer from '../../src/features/selection/LineCustomizer.tsx';
import QuickAdd from '../../src/features/selection/QuickAdd.tsx';
import RequestBar from '../../src/features/selection/RequestBar.tsx';
import TourActions from '../../src/features/selection/TourActions.tsx';
import { $draft } from '../../src/features/selection/draft.ts';
import { EARLY_CLICK_SCRIPT } from '../../src/features/selection/hydration.tsx';
import { $selection, add, clear, hydrate, setStay } from '../../src/features/selection/store.ts';
import { CATALOG } from '../fixtures/catalog.ts';

const service = (id: string) => CATALOG.get(id)!;
let containers: HTMLElement[] = [];

/**
 * Rend comme le serveur, qui ne connaît pas le séjour (sélection vide), puis applique le séjour
 * du visiteur : l'îlot n'est pas encore prêt.
 */
function serverOnly(island: VNode, visitor: () => void = () => {}): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = renderToString(island);
  document.body.append(container);
  containers.push(container);
  visitor();
  return container;
}

/** Idem, puis reprend le HTML dans le document, comme Astro. */
async function serverThenHydrate(
  island: VNode,
  visitor: () => void = () => {},
): Promise<HTMLElement> {
  const container = serverOnly(island, visitor);
  await act(() => hydrateDom(island, container));
  return container;
}

const tourActions = (
  <TourActions
    service={service('essentiel-de-kribi')}
    locale="fr"
    title="L'Essentiel de Kribi"
    url="https://kibreeze.example/formules/essentiel-de-kribi"
    whatsappNumber="237697135388"
  />
);
const addButton = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>('button[data-guide="add"]')!;
const field = (container: HTMLElement) => container.querySelector('input')!;

// Le script en ligne du layout, installé une seule fois pour le document de test.
new Function(EARLY_CLICK_SCRIPT)();

beforeEach(() => {
  hydrate(CATALOG);
  clear();
  setStay({});
  $draft.set(null);
});
afterEach(() => {
  cleanup();
  for (const container of containers) container.remove();
  containers = [];
});

describe('reprise du HTML du serveur', () => {
  it('fiche de parcours : le champ affiche les voyageurs du séjour, et le même nombre est ajouté', async () => {
    const container = await serverThenHydrate(tourActions, () => setStay({ travelers: 5 }));
    expect(field(container).value).toBe('5');
    await act(() => addButton(container).click());
    expect($selection.get().items).toEqual([
      { serviceId: 'essentiel-de-kribi', quantities: [5], optionIds: [] },
    ]);
  });

  it('carte de parcours : le champ affiche les voyageurs du séjour', async () => {
    const container = await serverThenHydrate(
      <LineCustomizer
        service={service('essentiel-de-kribi')}
        locale="fr"
        title="L'Essentiel de Kribi"
        buttonLabel="Ajouter à mon séjour"
      />,
      () => setStay({ travelers: 6 }),
    );
    expect(field(container).value).toBe('6');
  });

  it('fiche d’expérience : les quantités suivent les voyageurs, même si un autre îlot a déjà écrit la configuration', async () => {
    const props = { service: service('excursion-en-pirogue'), options: [], locale: 'fr' as const };
    const page = <ExperienceConfigurator {...props} variant="page" />;
    const cardIsland = <ExperienceConfigurator {...props} variant="card" />;
    const first = serverOnly(page);
    const card = serverOnly(cardIsland, () => setStay({ travelers: 4 }));
    await act(() => hydrateDom(page, first));
    await act(() => hydrateDom(cardIsland, card));
    expect(field(first).value).toBe('4');
    expect(field(card).value).toBe('4');
  });

  it('« Déjà dans mon séjour » est vraiment désactivé sur la carte et dans la barre de la fiche', async () => {
    const card = await serverThenHydrate(
      <QuickAdd service={service('formule-evasion')} locale="fr" title="Formule Évasion" />,
      () => add({ serviceId: 'formule-evasion', quantities: [], optionIds: [] }),
    );
    expect(addButton(card).textContent).toBe('Déjà dans mon séjour');
    expect(addButton(card).disabled).toBe(true);
    const bar = await serverThenHydrate(
      <RequestBar
        service={service('jet-ski')}
        options={[]}
        locale="fr"
        variant="card"
        pageUrl="https://kibreeze.example/experiences/jet-ski"
        whatsappNumber="237697135388"
        eurToXaf={655.957}
      />,
      () => add({ serviceId: 'jet-ski', quantities: [], optionIds: [] }),
    );
    expect(addButton(bar).disabled).toBe(true);
  });
});

describe('clic avant que l’îlot soit prêt', () => {
  it('est noté, puis rejoué une fois l’îlot prêt, avec les voyageurs du séjour', async () => {
    const container = serverOnly(tourActions, () => setStay({ travelers: 3 }));
    addButton(container).click();
    expect(addButton(container).hasAttribute('data-pending')).toBe(true);
    expect($selection.get().items).toEqual([]);
    await act(() => hydrateDom(tourActions, container));
    expect(addButton(container).hasAttribute('data-pending')).toBe(false);
    expect($selection.get().items).toEqual([
      { serviceId: 'essentiel-de-kribi', quantities: [3], optionIds: [] },
    ]);
  });

  it('n’ajoute rien de plus quand la prestation est déjà dans le séjour', async () => {
    const island = (
      <QuickAdd service={service('formule-evasion')} locale="fr" title="Formule Évasion" />
    );
    const container = serverOnly(island, () =>
      add({ serviceId: 'formule-evasion', quantities: [], optionIds: [] }),
    );
    addButton(container).click();
    await act(() => hydrateDom(island, container));
    expect($selection.get().items).toHaveLength(1);
  });

  it('un clic reçu juste après le branchement de l’îlot est traité une fois, pas rejoué', async () => {
    const container = serverOnly(tourActions);
    // Îlot branché, mais rendu suivant (et `data-ready`) pas encore passé.
    hydrateDom(tourActions, container);
    expect(addButton(container).hasAttribute('data-ready')).toBe(false);
    addButton(container).click();
    // Laisse passer le rendu suivant puis ses effets, où un rejeu aurait lieu.
    for (let i = 0; i < 3; i += 1) await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(addButton(container).hasAttribute('data-ready')).toBe(true);
    expect($selection.get().items).toEqual([
      { serviceId: 'essentiel-de-kribi', quantities: [2], optionIds: [] },
    ]);
  });

  it('un clic sur un îlot prêt n’est pas noté', async () => {
    const container = await serverThenHydrate(tourActions);
    await act(() => addButton(container).click());
    expect(addButton(container).hasAttribute('data-pending')).toBe(false);
    expect($selection.get().items).toHaveLength(1);
  });
});
