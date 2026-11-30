/**
 * Barème des gains : 14 paliers de clics par jour.
 *
 * Chaque palier est un **total de clics sur la journée**, et il rapporte un
 * forfait par semaine. Les bornes basses ne sont pas régulières (100, 150,
 * 202, 252…) : elles reprennent le barème officiel, on ne les recalcule pas.
 *
 *   100 à 150 clics/jour   →  15 $/semaine
 *   150 à 200 clics/jour   →  20 $/semaine
 *   202 à 250 clics/jour   →  26 $/semaine
 *   …
 *   2252 à 2500 clics/jour → 246 $/semaine
 *
 * Deux règles de lecture, celles du barème :
 *
 * 1. **Le palier se tient sur la semaine entière.** Un jour à 1200 clics ne
 *    suffit pas pour toucher le palier 9 : il faut tenir le rythme chaque jour.
 *    On calcule donc le gain sur la **moyenne** de clics par jour.
 * 2. **Sous 100 clics/jour, le palier ne paie pas.** C'est la première borne.
 *
 * Le total du jour est remis à zéro à minuit dans le fuseau du serveur
 * (`INSTAVA_TZ`, Africa/Porto-Novo par défaut) : la moyenne est recalculée à
 * partir de l'historique, elle ne dépend donc pas de l'heure de consultation.
 */

/** Les 14 paliers, du plus bas au plus haut. `max: null` = pas de plafond connu. */
export const TIERS = [
  { min: 100, max: 150, weekly: 15 },
  { min: 150, max: 200, weekly: 20 },
  { min: 202, max: 250, weekly: 26 },
  { min: 252, max: 300, weekly: 36 },
  { min: 302, max: 450, weekly: 46 },
  { min: 452, max: 600, weekly: 56 },
  { min: 602, max: 700, weekly: 71 },
  { min: 702, max: 900, weekly: 86 },
  { min: 902, max: 1150, weekly: 106 },
  { min: 1152, max: 1500, weekly: 126 },
  { min: 1502, max: 1750, weekly: 146 },
  { min: 1752, max: 2000, weekly: 176 },
  { min: 2002, max: 2250, weekly: 206 },
  { min: 2252, max: 2500, weekly: 246 },
];

/** Nombre de jours retenus pour établir le rythme (la semaine de paie). */
export const EARNINGS_WINDOW_DAYS = 7;

/** Premier seuil à tenir pour être payé. */
export const MIN_CLICKS_PER_DAY = TIERS[0].min;

/**
 * Palier atteint pour une moyenne de clics/jour.
 *
 * En dessous du premier seuil : aucun palier (`null`), donc aucun gain — on ne
 * promet pas un montant qui ne serait pas payé.
 */
export function tierForDailyAverage(clicksPerDay) {
  const average = Number(clicksPerDay);
  if (!Number.isFinite(average) || average < MIN_CLICKS_PER_DAY) return null;
  // Du plus haut au plus bas : le premier palier dont le minimum est atteint.
  for (let index = TIERS.length - 1; index >= 0; index -= 1) {
    if (average >= TIERS[index].min) return { ...TIERS[index], index };
  }
  return null;
}

/** Palier visé par un objectif quotidien fixé à l'avance (sans calcul de moyenne). */
export function tierForGoal(clicksPerDay) {
  return tierForDailyAverage(clicksPerDay);
}

/** Ce que rapporte une moyenne de clics/jour, en $ par semaine. */
export function weeklyEarningsForDailyAverage(clicksPerDay) {
  return tierForDailyAverage(clicksPerDay)?.weekly ?? 0;
}

/**
 * Bilan complet, calculé sur les totaux **journaliers** des derniers jours.
 *
 * `dailyClicks` est une liste de `{ day: 'YYYY-MM-DD', clicks }` (peu importe
 * l'ordre). Les jours sans activité sont conservés à zéro : une semaine à trois
 * jours travaillés ne doit pas être présentée comme une semaine pleine.
 */
export function earningsFromDailyClicks(dailyClicks = [], { windowDays = EARNINGS_WINDOW_DAYS } = {}) {
  const days = Math.max(1, Math.floor(Number(windowDays) || EARNINGS_WINDOW_DAYS));
  const byDay = new Map();
  for (const entry of dailyClicks) {
    const day = String(entry?.day || '');
    if (!day) continue;
    byDay.set(day, (byDay.get(day) || 0) + Math.max(0, Math.floor(Number(entry.clicks) || 0)));
  }
  const sorted = [...byDay.keys()].sort().slice(-days);
  if (!sorted.length) {
    return {
      windowDays: days, observedDays: 0, elapsedDays: 0, totalClicks: 0,
      average: 0, tier: null, weekly: 0, next: nextTier(null),
    };
  }
  const totalClicks = sorted.reduce((sum, day) => sum + byDay.get(day), 0);
  // Le diviseur est le nombre de jours réellement écoulés entre le premier et
  // le dernier jour de la fenêtre : un compte qui vient de démarrer avec une
  // seule journée à 1200 clics ne doit pas être présenté comme « 1200/jour ».
  const first = Date.parse(`${sorted[0]}T00:00:00Z`);
  const last = Date.parse(`${sorted[sorted.length - 1]}T00:00:00Z`);
  const spanDays = Math.round((last - first) / 86400000) + 1;
  const elapsedDays = Math.max(1, Math.min(days, spanDays));
  const average = totalClicks / elapsedDays;
  const tier = tierForDailyAverage(average);
  return {
    windowDays: days,
    observedDays: sorted.length,
    elapsedDays,
    totalClicks,
    average,
    tier,
    weekly: tier?.weekly ?? 0,
    next: nextTier(tier),
  };
}

/** Le palier juste au-dessus, avec les clics/jour à atteindre. */
export function nextTier(tier) {
  const index = tier ? tier.index + 1 : 0;
  const target = TIERS[index];
  return target ? { ...target, index } : null;
}

/** Progression dans le palier courant (0 → 1) et clics restants avant le suivant. */
export function tierProgress(clicksPerDay) {
  const average = Math.max(0, Number(clicksPerDay) || 0);
  const tier = tierForDailyAverage(average);
  const next = nextTier(tier);
  if (!tier) {
    const needed = MIN_CLICKS_PER_DAY - average;
    return { tier: null, next: TIERS[0], progress: Math.min(1, average / MIN_CLICKS_PER_DAY), needed: Math.max(0, Math.ceil(needed)) };
  }
  const span = (next ? next.min : tier.max) - tier.min;
  const done = average - tier.min;
  return {
    tier,
    next,
    progress: span > 0 ? Math.max(0, Math.min(1, done / span)) : 1,
    needed: next ? Math.max(0, Math.ceil(next.min - average)) : 0,
  };
}

/** Formatage monétaire simple, sans dépendre d'Intl.NumberFormat côté tests. */
export function formatMoney(amount, { currency = '$' } = {}) {
  const value = Number(amount) || 0;
  const [whole, cents] = value.toFixed(2).split('.');
  return `${currency}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
}
