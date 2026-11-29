/**
 * Reprise du HTML du serveur par les îlots de la sélection (2026-11-29).
 *
 * 1. Le serveur ne connaît pas le séjour du visiteur, et Preact, en reprenant ce HTML, ne corrige
 *    ni la valeur d'un champ ni `disabled`. Le premier rendu reprend donc l'état du serveur
 *    (`useSelection`) ; le séjour enregistré s'applique au rendu suivant, qui corrige le DOM.
 * 2. Un bouton d'ajout est affiché avant que son îlot soit prêt. Un clic dans cet intervalle est
 *    noté par `EARLY_CLICK_SCRIPT` (script en ligne du layout), puis rejoué par l'îlot.
 */
import { useStore } from '@nanostores/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { emptySelection, type Selection } from './selection.ts';
import { $selection } from './store.ts';

/** Sélection vue par le serveur : vide, sans séjour. */
const SERVER_SELECTION: Selection = emptySelection(new Date(0));

/** Faux au premier rendu (celui qui reprend le HTML du serveur), vrai ensuite. */
export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/** La sélection, telle que le serveur l'a vue au premier rendu, puis l'enregistrée. */
export function useSelection(mounted: boolean): Selection {
  const selection = useStore($selection);
  return mounted ? selection : SERVER_SELECTION;
}

/** Attributs posés sur un bouton d'ajout ; `data-ready` signale l'îlot prêt. */
export const EARLY_CLICK_ATTRIBUTE = 'data-early-click';
const PENDING_ATTRIBUTE = 'data-pending';

/**
 * Script en ligne, exécuté avant tout îlot : un clic sur un bouton d'ajout pas encore prêt est
 * marqué `data-pending` (repère visuel dans global.css).
 */
export const EARLY_CLICK_SCRIPT = `document.addEventListener('click',function(e){var t=e.target;var b=t instanceof Element&&t.closest('[${EARLY_CLICK_ATTRIBUTE}]:not([data-ready])');if(b)b.setAttribute('${PENDING_ATTRIBUTE}','')},true);`;

/**
 * Attributs, référence et clic d'un bouton d'ajout. Une fois l'îlot prêt, un clic noté avant est
 * rejoué sur le bouton, avec l'état à jour (un bouton devenu « Déjà dans mon séjour » l'ignore).
 * Le gestionnaire efface la marque : un clic reçu entre la reprise du HTML et le rendu suivant
 * (îlot branché, `data-ready` pas encore posé) est traité une fois, jamais rejoué.
 */
export function useEarlyClick(mounted: boolean, onClick: () => void) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = ref.current;
    if (!mounted || !button?.hasAttribute(PENDING_ATTRIBUTE)) return;
    button.click();
  }, [mounted]);
  return {
    ref,
    [EARLY_CLICK_ATTRIBUTE]: '',
    'data-ready': mounted ? '' : undefined,
    onClick: () => {
      ref.current?.removeAttribute(PENDING_ATTRIBUTE);
      onClick();
    },
  } as const;
}
