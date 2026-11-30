import { h } from '../lib.js';
import { formatMoney, MIN_CLICKS_PER_DAY, tierProgress } from '../domain/earnings.js';
import { formatNumber, shortDate } from '../domain/format.js';
import { IconTopUp } from './icons.js';

/**
 * La carte principale : le solde, qui augmente avec les clics.
 * La carte jaune derrière rappelle la seconde carte de la capture.
 */
export function BalanceCard({ clicks = 0, dailyAverage = 0, user = null, onTopUp = null, now } = {}) {
  // Le solde suit le palier tenu sur la semaine, pas le cumul de clics : un
  // total élevé obtenu en un jour ne vaut pas le même montant que le même
  // total tenu chaque jour.
  const detail = tierProgress(dailyAverage);
  const earned = detail.tier?.weekly ?? 0;
  const target = detail.next ? detail.next.min : (detail.tier?.max ?? MIN_CLICKS_PER_DAY);
  const number = `•••• •••• •••• ${String(4821).padStart(4, '0')}`;
  return h('div', { className: 'card-stack' },
    h('div', { className: 'mini-card', 'aria-hidden': 'true' },
      h('div', null,
        h('div', null, number),
        h('div', { className: 'mini-label' }, 'Carte de réserve'),
      ),
      h('div', { className: 'brand-mark' }, 'IV'),
    ),
    h('div', { className: 'balance-card' },
      h('div', { className: 'balance-head' },
        h('div', { className: 'card-brand' },
          h('span', { 'aria-hidden': 'true' }, '◈'),
          h('span', null, 'InstaVA'),
        ),
        h('div', { className: 'card-number' }, number),
      ),
      h('div', { className: 'balance-body' },
        h('div', null,
          h('p', { className: 'balance-label' }, 'Solde'),
          h('p', { className: 'balance-amount' }, formatMoney(earned)),
        ),
        h('div', { style: { textAlign: 'right' } },
          h('p', { className: 'balance-meta' }, 'Validé le'),
          h('p', { className: 'balance-meta-value' }, shortDate(null, now)),
        ),
      ),
      h('div', { className: 'tier' },
        h('div', { className: 'tier-labels' },
          h('span', null, detail.tier
            ? `${formatNumber(Math.round(dailyAverage))} clics/jour`
            : `${formatNumber(Math.round(dailyAverage))} / ${formatNumber(MIN_CLICKS_PER_DAY)} clics/jour`),
          h('span', null, detail.next
            ? `+${formatMoney(detail.next.weekly)} à ${formatNumber(target)} clics/jour`
            : 'palier maximum'),
        ),
        h('div', {
          className: 'tier-track',
          role: 'progressbar',
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': Math.round(detail.progress * 100),
          'aria-label': `Progression vers le palier suivant : ${Math.round(detail.progress * 100)} %`,
        },
          h('div', { className: 'tier-fill', style: { width: `${Math.round(detail.progress * 100)}%` } }),
        ),
      ),
      h('div', { className: 'balance-foot' },
        h('div', null,
          h('p', { className: 'balance-meta' }, 'Titulaire'),
          h('p', { className: 'balance-meta-value' }, user?.email ? String(user.email).split('@')[0] : 'Compte InstaVA'),
        ),
        h('button', {
          className: 'add-button',
          type: 'button',
          onClick: onTopUp || undefined,
          disabled: !onTopUp,
          title: onTopUp ? 'Ajouter des clics' : 'Disponible après connexion',
        },
          h('span', { className: 'plus', 'aria-hidden': 'true' }, '+'),
          h('span', null, 'Ajouter des clics'),
        ),
      ),
    ),
  );
}
