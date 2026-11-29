/**
 * Règles de la sélection « Mon séjour » (FR-SEL-1 à 7, data-model 004). Fonctions pures, sans
 * Astro, Preact ni DOM, couvertes à 100 % (constitution, principe III). Le store ne fait que
 * les appliquer.
 */
import type { Pricing, QuantityRule } from '../../content/schemas.ts';
import type { Catalog, IslandService, IslandTier } from './islandCatalog.ts';

export const SELECTION_VERSION = 1;
export const MAX_AGE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DATES_LENGTH = 80;
const MAX_TRAVELERS = 50;
export const MAX_SESSIONS = 10;

export type SelectedLine = {
  serviceId: string;
  quantities: number[];
  /** Nombre de sessions (010, US6), seulement pour une prestation qui compte des personnes ; absent = 1. */
  sessions?: number | undefined;
  tierId?: string | undefined;
  optionIds: string[];
};

export type Stay = {
  /** Texte libre des séjours enregistrés avant la 010, conservé pour le message. */
  dates?: string | undefined;
  /** Arrivée et départ, « AAAA-MM-JJ » (010) ; le départ n'est jamais avant l'arrivée. */
  arrival?: string | undefined;
  departure?: string | undefined;
  travelers?: number | undefined;
};

export type Selection = {
  version: typeof SELECTION_VERSION;
  items: SelectedLine[];
  stay: Stay;
  updatedAt: string;
};

export type SelectionEvent =
  | { type: 'added' | 'updated' | 'alreadyThere' | 'removed'; serviceId: string }
  | { type: 'merged'; serviceId: string; capped: boolean }
  | { type: 'cleared' }
  | { type: 'purged'; serviceIds: string[] }
  | { type: 'storageUnavailable' };

export type Result = { selection: Selection; event: SelectionEvent };

export function emptySelection(now: Date): Selection {
  return { version: SELECTION_VERSION, items: [], stay: {}, updatedAt: now.toISOString() };
}

/** Tarif choisi, s'il existe. */
function tierOf(service: IslandService, tierId: string | undefined) {
  return tierId === undefined ? undefined : service.tiers?.find((tier) => tier.id === tierId);
}

/** Premier tarif chiffré sans règle de quantité propre : celui d'une ligne enregistrée sans tarif. */
function legacyTierOf(service: IslandService): string | undefined {
  return service.tiers?.find((tier) => !tier.quantity && tier.pricing.kind !== 'quote')?.id;
}

/** Règle de quantité effective : celle du tarif choisi, sinon celle du service. */
export function quantityRuleOf(service: IslandService, tierId?: string): QuantityRule {
  return tierOf(service, tierId)?.quantity ?? service.quantity;
}

/** Prix effectif : celui du tarif choisi, sinon celui du service. */
export function pricingOf(service: IslandService, tierId?: string): Pricing | undefined {
  return tierOf(service, tierId)?.pricing ?? service.pricing;
}

/** Une ligne sans quantité ou sur devis ne se duplique pas (FR-SEL-4). */
export function isDuplicable(service: IslandService, tierId?: string): boolean {
  return (
    quantityRuleOf(service, tierId).dimensions.length > 0 &&
    pricingOf(service, tierId)?.kind !== 'quote'
  );
}

/** Ramène chaque quantité dans ses bornes ; une valeur absente ou illisible prend la valeur par défaut. */
export function clampQuantities(rule: QuantityRule, quantities: readonly number[]): number[] {
  return rule.dimensions.map((dimension, index) => {
    const value = quantities[index];
    if (typeof value !== 'number' || !Number.isFinite(value)) return dimension.default;
    return Math.min(dimension.max, Math.max(dimension.min, Math.round(value)));
  });
}

/**
 * Ligne par défaut : quantités par défaut, tarif le moins cher, aucune option (ajout rapide).
 * Avec le nombre de voyageurs du séjour, la dimension des personnes en part, dans ses bornes (010).
 */
export function defaultLine(service: IslandService, travelers?: number): SelectedLine {
  type PricedTier = IslandTier & { pricing: Exclude<Pricing, { kind: 'quote' }> };
  const priced = (service.tiers ?? [])
    .filter((tier): tier is PricedTier => tier.pricing.kind !== 'quote')
    .sort((a, b) => a.pricing.amount - b.pricing.amount);
  const tierId = priced[0]?.id ?? service.tiers?.[0]?.id;
  const rule = quantityRuleOf(service, tierId);
  return {
    serviceId: service.id,
    quantities: rule.dimensions.map((dimension) =>
      dimension.kind === 'persons' && travelers !== undefined
        ? Math.min(dimension.max, Math.max(dimension.min, travelers))
        : dimension.default,
    ),
    ...(tierId !== undefined ? { tierId } : {}),
    optionIds: [],
  };
}

const countsPersons = (rule: QuantityRule) =>
  rule.dimensions.some((dimension) => dimension.kind === 'persons');

/** Sessions bornées de 1 à 10 ; une valeur illisible vaut 1. */
const clampSessions = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_SESSIONS, Math.max(1, Math.round(value)))
    : 1;

/**
 * Ligne nettoyée. Les sessions n'existent que pour une prestation qui compte des personnes, et
 * ne sont écrites qu'au-delà de 1 (US6).
 */
function normalize(line: SelectedLine, service: IslandService, catalog: Catalog): SelectedLine {
  const tierId = tierOf(service, line.tierId)?.id;
  const rule = quantityRuleOf(service, tierId);
  const sessions = countsPersons(rule) ? clampSessions(line.sessions) : 1;
  return {
    serviceId: service.id,
    quantities: clampQuantities(rule, line.quantities),
    ...(sessions > 1 ? { sessions } : {}),
    ...(tierId !== undefined ? { tierId } : {}),
    optionIds: [...new Set(line.optionIds)].filter((id) => catalog.get(id)?.isOption === true),
  };
}

const touch = (selection: Selection, items: SelectedLine[], now: Date): Selection => ({
  ...selection,
  items,
  updatedAt: now.toISOString(),
});

const sameLine = (a: SelectedLine, b: SelectedLine) =>
  a.tierId === b.tierId &&
  a.quantities.join() === b.quantities.join() &&
  [...a.optionIds].sort().join() === [...b.optionIds].sort().join();

/**
 * Ajoute une ligne, ou fusionne avec la ligne existante du même service (FR-SEL-2). Pour une
 * prestation qui compte des personnes, la fusion ajoute des sessions et garde les personnes de
 * l'ajout (US6) ; les unités s'additionnent, les durées sont remplacées.
 */
export function addLine(
  selection: Selection,
  line: SelectedLine,
  catalog: Catalog,
  now: Date,
): Result {
  const service = catalog.get(line.serviceId);
  if (!service || service.isOption)
    return { selection, event: { type: 'removed', serviceId: line.serviceId } };
  const incoming = normalize(line, service, catalog);
  const index = selection.items.findIndex((item) => item.serviceId === service.id);
  if (index === -1) {
    return {
      selection: touch(selection, [...selection.items, incoming], now),
      event: { type: 'added', serviceId: service.id },
    };
  }
  const existing = selection.items[index] as SelectedLine;
  let merged: SelectedLine;
  let event: SelectionEvent;
  const rule = quantityRuleOf(service, incoming.tierId);
  if (!isDuplicable(service, incoming.tierId) || existing.tierId !== incoming.tierId) {
    if (sameLine(existing, incoming))
      return { selection, event: { type: 'alreadyThere', serviceId: service.id } };
    merged = normalize({ ...incoming, sessions: existing.sessions }, service, catalog);
    event = { type: 'updated', serviceId: service.id };
  } else {
    let capped = false;
    const quantities = rule.dimensions.map((dimension, i) => {
      // Les deux lignes sont normalisées : une quantité par dimension, déjà bornée.
      const before = existing.quantities[i] as number;
      const added = incoming.quantities[i] as number;
      if (dimension.kind !== 'units') return added;
      if (before + added > dimension.max) capped = true;
      return Math.min(dimension.max, before + added);
    });
    const sessions = (existing.sessions ?? 1) + (incoming.sessions ?? 1);
    if (countsPersons(rule) && sessions > MAX_SESSIONS) capped = true;
    merged = normalize({ ...incoming, quantities, sessions }, service, catalog);
    event = { type: 'merged', serviceId: service.id, capped };
  }
  const items = selection.items.map((item, i) => (i === index ? merged : item));
  return { selection: touch(selection, items, now), event };
}

/** Modifie une ligne existante : quantités, tarif ou options (FR-SEL-3). */
export function updateLine(
  selection: Selection,
  serviceId: string,
  patch: Partial<Omit<SelectedLine, 'serviceId'>>,
  catalog: Catalog,
  now: Date,
): Result {
  const service = catalog.get(serviceId);
  const existing = selection.items.find((item) => item.serviceId === serviceId);
  if (!service || !existing) return { selection, event: { type: 'removed', serviceId } };
  const updated = normalize({ ...existing, ...patch, serviceId }, service, catalog);
  const items = selection.items.map((item) => (item.serviceId === serviceId ? updated : item));
  return { selection: touch(selection, items, now), event: { type: 'updated', serviceId } };
}

export function removeLine(selection: Selection, serviceId: string, now: Date): Result {
  return {
    selection: touch(
      selection,
      selection.items.filter((item) => item.serviceId !== serviceId),
      now,
    ),
    event: { type: 'removed', serviceId },
  };
}

export function clearSelection(selection: Selection, now: Date): Result {
  return {
    selection: { ...emptySelection(now), stay: selection.stay },
    event: { type: 'cleared' },
  };
}

/** Date réelle au format « AAAA-MM-JJ » (pas de 2026-13-40). */
function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * Nombre de voyageurs saisi : arrondi et ramené de 1 à 50 (60 donne 50) ; vide ou illisible,
 * aucun nombre. La relecture du stockage (`cleanStay`) écarte au contraire une valeur hors bornes.
 */
export function clampTravelers(input: string): number | undefined {
  const value = Number(input);
  if (input.trim() === '' || !Number.isFinite(value)) return undefined;
  return Math.min(MAX_TRAVELERS, Math.max(1, Math.round(value)));
}

function cleanStay(stay: unknown): Stay {
  if (!stay || typeof stay !== 'object') return {};
  const { dates, arrival, departure, travelers } = stay as Record<string, unknown>;
  const result: Stay = {};
  if (typeof dates === 'string' && dates.trim() !== '') {
    result.dates = dates.trim().slice(0, MAX_DATES_LENGTH);
  }
  if (isIsoDate(arrival)) result.arrival = arrival;
  if (isIsoDate(departure) && !(result.arrival && departure < result.arrival)) {
    result.departure = departure;
  }
  if (typeof travelers === 'number' && Number.isInteger(travelers)) {
    if (travelers >= 1 && travelers <= MAX_TRAVELERS) result.travelers = travelers;
  }
  return result;
}

/**
 * Dates et voyageurs (entier 1 à 50), facultatifs (FR-SEL-10). Avec le catalogue, un nouveau
 * nombre de voyageurs devient celui de chaque ligne qui compte des personnes, dans ses bornes (US6).
 */
export function setStay(selection: Selection, stay: Stay, now: Date, catalog?: Catalog): Selection {
  const cleaned = cleanStay(stay);
  const travelers = cleaned.travelers;
  const items =
    catalog && travelers !== undefined && travelers !== selection.stay.travelers
      ? selection.items.map((item) => {
          const service = catalog.get(item.serviceId);
          if (!service) return item;
          const rule = quantityRuleOf(service, item.tierId);
          const quantities = rule.dimensions.map((dimension, index) =>
            dimension.kind === 'persons'
              ? Math.min(dimension.max, Math.max(dimension.min, travelers))
              : (item.quantities[index] ?? dimension.default),
          );
          return { ...item, quantities };
        })
      : selection.items;
  return { ...selection, items, stay: cleaned, updatedAt: now.toISOString() };
}

/**
 * Relit une sélection enregistrée : illisible, d'une autre version ou trop ancienne → vide ;
 * lignes d'un service disparu ou d'un tarif disparu → retirées et signalées (FR-SEL-5, FR-SEL-6).
 */
export function parseSelection(
  raw: unknown,
  catalog: Catalog,
  now: Date,
): { selection: Selection; purged: string[] } {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return { selection: emptySelection(now), purged: [] };
    }
  }
  if (!data || typeof data !== 'object') return { selection: emptySelection(now), purged: [] };
  const record = data as Record<string, unknown>;
  const updatedAt = typeof record.updatedAt === 'string' ? Date.parse(record.updatedAt) : NaN;
  if (
    record.version !== SELECTION_VERSION ||
    !Array.isArray(record.items) ||
    Number.isNaN(updatedAt) ||
    now.getTime() - updatedAt > MAX_AGE_DAYS * DAY_MS
  ) {
    return { selection: emptySelection(now), purged: [] };
  }
  const purged: string[] = [];
  const items: SelectedLine[] = [];
  for (const entry of record.items as unknown[]) {
    if (!entry || typeof entry !== 'object') continue;
    const line = entry as Record<string, unknown>;
    const serviceId = typeof line.serviceId === 'string' ? line.serviceId : undefined;
    if (!serviceId || items.some((item) => item.serviceId === serviceId)) continue;
    const service = catalog.get(serviceId);
    const storedTierId = typeof line.tierId === 'string' ? line.tierId : undefined;
    if (
      !service ||
      service.isOption ||
      (storedTierId !== undefined && !tierOf(service, storedTierId))
    ) {
      purged.push(serviceId);
      continue;
    }
    // Ligne enregistrée avant que la prestation ait des tarifs : elle reprend le tarif qui garde
    // la règle de quantité de la prestation, donc les mêmes quantités.
    const tierId = storedTierId ?? legacyTierOf(service);
    if (service.tiers && tierId === undefined) {
      purged.push(serviceId);
      continue;
    }
    const optionIds = Array.isArray(line.optionIds)
      ? line.optionIds.filter((id): id is string => typeof id === 'string')
      : [];
    const missing = optionIds.filter((id) => catalog.get(id)?.isOption !== true);
    purged.push(...missing);
    items.push(
      normalize(
        {
          serviceId,
          quantities: Array.isArray(line.quantities) ? (line.quantities as number[]) : [],
          sessions: line.sessions as number | undefined,
          ...(tierId !== undefined ? { tierId } : {}),
          optionIds,
        },
        service,
        catalog,
      ),
    );
  }
  return {
    selection: {
      version: SELECTION_VERSION,
      items,
      stay: cleanStay(record.stay),
      updatedAt: new Date(updatedAt).toISOString(),
    },
    purged,
  };
}
