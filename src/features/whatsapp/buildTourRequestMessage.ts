/**
 * Message « Personnaliser ce parcours » (010, FR-009) ou « cette formule » (2026-11-29) :
 * titre, nombre de personnes, adresse.
 */
import { t } from '../../i18n/t.ts';
import type { Locale } from '../../i18n/types.ts';

export function buildTourRequestMessage({
  title,
  persons,
  url,
  locale,
  kind = 'tour',
}: {
  title: string;
  persons: number;
  url: string;
  locale: Locale;
  kind?: 'tour' | 'package';
}): string {
  const key = kind === 'package' ? 'packages.customisePackMessage' : 'packages.customiseMessage';
  return t(locale, key, { title, persons, url });
}
