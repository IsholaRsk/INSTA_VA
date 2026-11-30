import { h } from '../lib.js';
import { TIERS, formatMoney, MIN_CLICKS_PER_DAY, EARNINGS_WINDOW_DAYS } from '../domain/earnings.js';
import { formatNumber } from '../domain/format.js';
import { IconUser } from './icons.js';

const card = (children) => h('section', { className: 'section' }, children);
const row = (key, label, value) => h('div', { key, className: 'row-item' },
  h('div', { className: 'row-main' },
    h('strong', null, label),
    h('small', null, value),
  ),
);

/** Onglet « Gains » : les 14 paliers du barème, et où en est le compte. */
export function ClicksScreen({ earnings = null, clicksTotal = 0, targets = [], todayTotal = 0 } = {}) {
  const average = Number(earnings?.average || 0);
  const current = earnings?.tier || null;
  const next = earnings?.next || null;

  return h('div', { className: 'stack' },
    card([
      h('div', { className: 'section-head', key: 'head' },
        h('h2', null, 'Gain de la semaine'),
        h('span', { className: `badge ${current ? 'good' : 'warn'}` }, current ? formatMoney(current.weekly) : '—'),
      ),
      h('div', { className: 'row-list', key: 'rows' },
        row('avg', 'Moyenne par jour', `${formatNumber(Math.round(average))} clics`),
        row('today', 'Aujourd’hui', `${formatNumber(todayTotal)} clics`),
        row('tier', 'Palier tenu', current
          ? `${formatNumber(current.min)} – ${formatNumber(current.max)} clics/jour`
          : `moins de ${formatNumber(MIN_CLICKS_PER_DAY)} clics/jour`),
        row('next', 'Palier suivant', next
          ? `${formatMoney(next.weekly)}/semaine à ${formatNumber(next.min)} clics/jour`
          : 'palier maximum atteint'),
        row('total', 'Clics cumulés', `${formatNumber(clicksTotal)} clics`),
      ),
      h('p', { className: 'form-note', key: 'rule' },
        `Le gain suit le palier tenu sur ${EARNINGS_WINDOW_DAYS} jours. Un pic isolé ne suffit pas : `
        + `c’est la moyenne quotidienne qui compte. Le total du jour repart de zéro à minuit.`),
    ]),

    card([
      h('div', { className: 'section-head', key: 'head' }, h('h2', null, 'Les 14 paliers')),
      h('div', { className: 'tier-list', key: 'rows' },
        TIERS.map((tier, index) => h('div', {
          key: `tier-${index}`,
          className: `tier-item${current && current.index === index ? ' active' : ''}`,
        },
          h('span', { className: 'tier-rank' }, String(index + 1).padStart(2, '0')),
          h('div', { className: 'row-main' },
            h('strong', null, `${formatNumber(tier.min)} à ${formatNumber(tier.max)} clics/jour`),
            h('small', null, `${formatMoney(tier.weekly / 7)} par jour`),
          ),
          h('span', { className: 'tier-pay' }, formatMoney(tier.weekly)),
        )),
      ),
    ]),

    card([
      h('div', { className: 'section-head', key: 'head' }, h('h2', null, 'Détail par cible')),
      targets.length
        ? h('div', { className: 'row-list', key: 'rows' },
          targets.map((target) => row(
            target.target_id,
            target.pseudo || 'Cible',
            `${formatNumber(target.today || 0)} aujourd’hui · ${formatNumber(target.clicksTotal || 0)} au total`,
          )),
        )
        : h('p', { className: 'empty', key: 'empty' }, 'Aucune cible enregistrée.'),
    ]),
  );
}

/** Onglet « Compte ». */
export function AccountScreen({ user = null, onSignOut = null, server = null } = {}) {
  return h('div', { className: 'secondary', style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
    card([
      h('div', { className: 'section-head', key: 'head' }, h('h2', null, 'Compte')),
      h('div', { className: 'row-list', key: 'rows' },
        h('div', { className: 'row-item', key: 'email' },
          h('span', { className: 'row-icon' }, h(IconUser)),
          h('div', { className: 'row-main' },
            h('strong', null, String(user?.email || '—').split('@')[0]),
            h('small', null, user?.email || ''),
          ),
          h('span', { className: 'badge' }, user?.role || 'membre'),
        ),
        row('version', 'Version du serveur', `InstaVA ${server?.version || '—'}`),
        row('tz', 'Fuseau des quotas', server?.timeZone || '—'),
      ),
      onSignOut && h('button', {
        key: 'out',
        type: 'button',
        onClick: onSignOut,
        style: {
          marginTop: '14px', width: '100%', borderRadius: '14px', padding: '13px',
          background: 'var(--surface-2)', border: '1px solid var(--line-strong)',
          color: 'var(--text)', fontWeight: 600, fontSize: '12.5px', cursor: 'pointer',
        },
      }, 'Se déconnecter'),
    ]),
  );
}
