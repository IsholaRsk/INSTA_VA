import { h, useState } from '../lib.js';
import { tierProgress, formatMoney, MIN_CLICKS_PER_DAY, EARNINGS_WINDOW_DAYS } from '../domain/earnings.js';
import { formatNumber } from '../domain/format.js';
import { PrimaryButton, SecondaryButton, TextInput, Field } from './Forms.js';
import { IconBolt, IconGlobe, IconTopUp } from './icons.js';

const row = (key, label, value, extra = null) => h('div', { key, className: 'row-item' },
  h('div', { className: 'row-main' },
    h('strong', null, label),
    h('small', null, value),
  ),
  extra,
);

/**
 * Choix du mode de lancement + bouton de démarrage.
 *
 * Le mode est un choix explicite, pas une case cachée : « palier » fait viser
 * un rang du barème, « objectif » enchaîne un nombre de clics fixe, et
 * « intervalle » répartit ce nombre sur plusieurs jours.
 */
export function LaunchPanel({ targets = [], dailyAverage = 0, busy = false, running = false, onLaunch = null, onStop = null } = {}) {
  const [mode, setMode] = useState('goal');
  const [clicks, setClicks] = useState(String(MIN_CLICKS_PER_DAY));
  const [days, setDays] = useState('7');
  const progress = tierProgress(dailyAverage);

  const modes = [
    { id: 'goal', title: 'Objectif', copy: 'Enchaîne N clics d’affilée, sans durée.', icon: IconBolt },
    { id: 'interval', title: 'Intervalle', copy: 'N clics répartis sur D jours, sans plafond.', icon: IconGlobe },
    { id: 'palier', title: 'Palier', copy: 'Vise un rang du barème chaque jour.', icon: IconTopUp },
  ];

  return h('section', { className: 'section' },
    h('div', { className: 'section-head' },
      h('h2', null, 'Lancer le bot'),
      h('span', { className: `badge ${running ? 'good' : 'warn'}` }, running ? 'en marche' : 'à l’arrêt'),
    ),

    h('div', { className: 'mode-grid' },
      modes.map(({ id, title, copy, icon: Icon }) => h('button', {
        key: id,
        type: 'button',
        className: `mode-card${mode === id ? ' active' : ''}`,
        onClick: () => setMode(id),
        'aria-pressed': mode === id ? 'true' : 'false',
      },
        h('span', { className: 'mode-icon' }, h(Icon)),
        h('strong', null, title),
        h('small', null, copy),
      )),
    ),

    h('div', { className: 'field-row', style: { marginTop: '14px' } },
      h(Field, { key: 'clicks', label: 'Clics par jour visés' },
        h(TextInput, { value: clicks, onInput: setClicks, inputMode: 'numeric' })),
      mode === 'interval' && h(Field, { key: 'days', label: 'Sur combien de jours' },
        h(TextInput, { value: days, onInput: setDays, inputMode: 'numeric' })),
    ),

    h('div', { className: 'tier-mini' },
      h('div', { className: 'tier-labels' },
        h('span', null, progress.tier
          ? `Palier tenu : ${formatMoney(progress.tier.weekly)}/semaine`
          : `Sous ${MIN_CLICKS_PER_DAY} clics/jour : pas encore payé`),
        h('span', null, progress.next
          ? `+${formatMoney(progress.next.weekly)} à ${formatNumber(progress.next.min)}/jour`
          : 'palier maximum'),
      ),
      h('div', {
        className: 'tier-track',
        role: 'progressbar',
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': Math.round(progress.progress * 100),
        'aria-label': 'Progression vers le palier suivant',
      }, h('div', { className: 'tier-fill', style: { width: `${Math.round(progress.progress * 100)}%` } })),
      progress.needed > 0 && h('p', { className: 'tier-foot' },
        `Encore ${formatNumber(progress.needed)} clics/jour sur ${EARNINGS_WINDOW_DAYS} jours pour passer au palier suivant.`),
    ),

    h('div', { className: 'launch-actions' },
      h(PrimaryButton, {
        key: 'run',
        onClick: () => onLaunch?.({
          mode: mode === 'palier' ? 'goal' : mode,
          executionTarget: Math.max(1, Math.floor(Number(clicks) || 0)),
          durationDays: Math.max(1, Math.floor(Number(days) || 7)),
        }),
        disabled: !targets.length || running,
        busy,
      }, `Lancer sur ${targets.length} cible(s)`),
      running && h(SecondaryButton, { key: 'stop', onClick: onStop }, 'Arrêter'),
    ),
    !targets.length && h('p', { className: 'form-note' }, 'Ajoute d’abord une cible dans l’onglet « Cibles ».'),
  );
}

/** État du moteur : ce qui tourne, ce qui échoue, sans chiffre inventé. */
export function WorkerStatus({ worker = null } = {}) {
  return row('worker', 'Moteur', worker?.running
    ? `${Number(worker.active || 0)} cycle(s) en cours · ${Number(worker.blockedVisits || 0)} blocage(s) traversé(s)`
    : 'à l’arrêt',
  worker?.running ? h('span', { className: 'badge good' }, 'actif') : h('span', { className: 'badge' }, '—'));
}
