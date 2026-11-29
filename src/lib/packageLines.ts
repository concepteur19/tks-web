/**
 * Lignes « activités incluses » d'une formule, pour sa carte et sa fiche : une ligne par entrée,
 * un groupe au choix tient sur une ligne (retours du 2026-10-27), une entrée peut porter son
 * propre libellé (2026-11-29). Chaque élément mène à la fiche de la prestation quand elle existe.
 */
import type { CollectionEntry } from 'astro:content';
import { entryServiceIds, type PackageEntry } from '../content/schemas.ts';
import { getRoutePath } from '../i18n/routes.ts';
import { localize, t } from '../i18n/t.ts';
import type { Locale } from '../i18n/types.ts';
import { getExperiences, getOptions } from './catalog.ts';

export type PackageItem = { title: string; href: string | undefined };

export async function packageLines(
  pack: CollectionEntry<'services'>,
  locale: Locale,
): Promise<PackageItem[][]> {
  const [experiences, options] = await Promise.all([getExperiences(), getOptions()]);
  const experienceIds = new Set(experiences.map((entry) => entry.id));
  const toItem = (id: string, label?: PackageItem['title']): PackageItem => {
    const entry = [...experiences, ...options].find((service) => service.id === id)!;
    return {
      title: label ?? localize(entry.data.title, locale),
      href: experienceIds.has(id) ? `${getRoutePath('experiences', locale)}/${id}` : undefined,
    };
  };
  return ((pack.data.serviceIds ?? []) as PackageEntry[]).map((entry) =>
    typeof entry === 'object' && !Array.isArray(entry)
      ? [toItem(entry.serviceId, localize(entry.label, locale))]
      : entryServiceIds(entry).map((id) => toItem(id)),
  );
}

/**
 * Morceaux d'une ligne, en une seule liste pour éviter les espaces parasites :
 * « Kayak, Jet-ski ou Quad, au choix ».
 */
export function lineParts(items: PackageItem[], locale: Locale): (string | PackageItem)[] {
  return items.flatMap((item, index) => [
    ...(index === 0 ? [] : [index === items.length - 1 ? ` ${t(locale, 'packages.or')} ` : ', ']),
    item,
    ...(items.length > 1 && index === items.length - 1
      ? [`, ${t(locale, 'packages.choice')}`]
      : []),
  ]);
}
