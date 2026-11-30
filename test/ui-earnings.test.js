import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TIERS, tierForDailyAverage, weeklyEarningsForDailyAverage, earningsFromDailyClicks,
  tierProgress, nextTier, formatMoney, MIN_CLICKS_PER_DAY,
} from '../ui/src/domain/earnings.js';

test('barème : les 14 paliers officiels, dans l’ordre', () => {
  assert.equal(TIERS.length, 14);
  assert.deepEqual(TIERS[0], { min: 100, max: 150, weekly: 15 });
  assert.deepEqual(TIERS[1], { min: 150, max: 200, weekly: 20 });
  assert.deepEqual(TIERS[2], { min: 202, max: 250, weekly: 26 });
  assert.deepEqual(TIERS[13], { min: 2252, max: 2500, weekly: 246 });
  // Les bornes montent strictement : un palier ne recule jamais.
  for (let index = 1; index < TIERS.length; index += 1) {
    assert.ok(TIERS[index].min >= TIERS[index - 1].min, `palier ${index + 1} incohérent`);
    assert.ok(TIERS[index].weekly > TIERS[index - 1].weekly, `gain non croissant au palier ${index + 1}`);
  }
});

test('barème : le montant correspond au palier tenu', () => {
  assert.equal(weeklyEarningsForDailyAverage(100), 15);
  assert.equal(weeklyEarningsForDailyAverage(149), 15);
  assert.equal(weeklyEarningsForDailyAverage(150), 20, 'la borne basse suffit');
  assert.equal(weeklyEarningsForDailyAverage(250), 26);
  assert.equal(weeklyEarningsForDailyAverage(300), 36);
  assert.equal(weeklyEarningsForDailyAverage(1500), 126);
  assert.equal(weeklyEarningsForDailyAverage(2500), 246);
  assert.equal(weeklyEarningsForDailyAverage(9999), 246, 'au-delà du dernier palier, pas de gain inventé');
});

test('barème : sous 100 clics/jour, aucun gain', () => {
  assert.equal(tierForDailyAverage(99), null);
  assert.equal(weeklyEarningsForDailyAverage(99), 0);
  assert.equal(weeklyEarningsForDailyAverage(0), 0);
  assert.equal(MIN_CLICKS_PER_DAY, 100);
});

test('barème : entrées douteuses ramenées à zéro', () => {
  for (const value of [null, undefined, NaN, -100, 'inconnu', {}]) {
    assert.equal(weeklyEarningsForDailyAverage(value), 0, `entrée ${String(value)}`);
  }
  assert.equal(weeklyEarningsForDailyAverage('150'), 20, 'une chaîne numérique reste exploitable');
});

test('gains : la moyenne se calcule sur les jours réellement écoulés', () => {
  // Sept jours pleins à 300 clics : palier 4 (252–300), 36 $/semaine.
  const week = Array.from({ length: 7 }, (_, index) => ({
    day: `2026-11-0${index + 1}`, clicks: 300,
  }));
  const result = earningsFromDailyClicks(week);
  assert.equal(result.elapsedDays, 7);
  assert.equal(result.average, 300);
  assert.equal(result.weekly, 36);

  // Un seul jour à 1200 clics n'est pas « 1200 clics/jour tenus » : la moyenne
  // porte sur un seul jour, mais un pic isolé ne représente pas une semaine.
  const single = earningsFromDailyClicks([{ day: '2026-11-07', clicks: 1200 }]);
  assert.equal(single.elapsedDays, 1);
  assert.equal(single.average, 1200);
  assert.equal(single.observedDays, 1, 'l’interface doit pouvoir dire sur combien de jours');
});

test('gains : un trou dans l’historique compte comme un jour à zéro', () => {
  // Trois jours d'activité, dont un trou : la moyenne divise par les jours
  // écoulés, pas par les jours travaillés.
  const result = earningsFromDailyClicks([
    { day: '2026-11-01', clicks: 400 },
    { day: '2026-11-02', clicks: 0 },
    { day: '2026-11-03', clicks: 200 },
  ]);
  assert.equal(result.elapsedDays, 3);
  assert.equal(result.totalClicks, 600);
  assert.equal(result.average, 200, '600 clics sur 3 jours = 200/jour');
  assert.equal(result.weekly, 20);
});

test('gains : plusieurs cibles le même jour sont additionnées', () => {
  const result = earningsFromDailyClicks([
    { day: '2026-11-06', clicks: 60 },
    { day: '2026-11-06', clicks: 60 },
  ]);
  assert.equal(result.totalClicks, 120, 'deux cibles à 60 = 120 clics dans la journée');
  assert.equal(result.weekly, 15);
});

test('gains : historique vide, aucun gain affiché', () => {
  const result = earningsFromDailyClicks([]);
  assert.equal(result.totalClicks, 0);
  assert.equal(result.average, 0);
  assert.equal(result.weekly, 0);
  assert.equal(result.tier, null);
  assert.equal(result.next.weekly, 15, 'le premier palier reste proposé comme objectif');
});

test('gains : la fenêtre de paie se limite aux 7 derniers jours', () => {
  const days = Array.from({ length: 10 }, (_, index) => ({
    day: `2026-10-${String(index + 20).padStart(2, '0')}`, clicks: 1000,
  }));
  const result = earningsFromDailyClicks(days);
  assert.equal(result.elapsedDays, 7, 'seuls les 7 jours les plus récents comptent');
  assert.equal(result.observedDays, 7);
});

test('progression : ce qu’il reste pour monter d’un palier', () => {
  const progress = tierProgress(200);
  assert.equal(progress.tier.weekly, 20);
  assert.equal(progress.next.weekly, 26);
  assert.equal(progress.needed, 2, '202 - 200 = 2 clics/jour');
  assert.ok(progress.progress > 0 && progress.progress < 1);

  // Sous le premier palier, la progression vise 100 clics/jour.
  const under = tierProgress(60);
  assert.equal(under.tier, null);
  assert.equal(under.needed, 40);
  assert.equal(under.next.min, 100);

  // Au dernier palier, plus rien à viser.
  const top = tierProgress(2600);
  assert.equal(top.tier.weekly, 246);
  assert.equal(top.next, null);
  assert.equal(top.needed, 0);
});

test('progression : le palier suivant est celui juste au-dessus', () => {
  assert.equal(nextTier(null).weekly, 15);
  assert.equal(nextTier({ index: 0, min: 100, max: 150, weekly: 15 }).weekly, 20);
  assert.equal(nextTier({ index: 13, min: 2252, max: 2500, weekly: 246 }), null);
});

test('le montant est formaté comme une devise, séparateur de milliers inclus', () => {
  assert.equal(formatMoney(0), '$0.00');
  assert.equal(formatMoney(15), '$15.00');
  assert.equal(formatMoney(246), '$246.00');
  assert.equal(formatMoney(1234.5), '$1,234.50');
  assert.equal(formatMoney(null), '$0.00');
});
