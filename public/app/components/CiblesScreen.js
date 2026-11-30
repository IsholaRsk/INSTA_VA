import { h, useState } from '../lib.js';
import { formatNumber } from '../domain/format.js';
import { TargetForm, ProxyForm, SecondaryButton } from './Forms.js';
import { IconGlobe } from './icons.js';

const card = (key, children) => h('section', { key, className: 'section' }, children);

/**
 * Onglet « Cibles » : la liste, l'ajout et la suppression.
 *
 * Chaque ligne montre ce que le bot a réellement enregistré (total exécuté,
 * minimum quotidien) et non seulement ce qui a été demandé : c'est la
 * différence entre « 100 clics » saisis et « 100 clics/jour tenus ».
 */
export function CiblesScreen({
  targets = [], onCreate = null, onUpdate = null, onDelete = null,
  busy = false, maxTargets = 50,
} = {}) {
  // Une cible à la fois en édition : sur un écran de téléphone, deux
  // formulaires ouverts côte à côte sont ingérables.
  const [editingId, setEditingId] = useState(null);
  const editing = targets.find((target) => target.id === editingId) || null;

  return h('div', { className: 'stack' },
    card('list', [
      h('div', { className: 'section-head', key: 'head' },
        h('h2', null, 'Mes cibles'),
        h('span', { className: 'badge' }, `${targets.length} / ${maxTargets}`),
      ),
      targets.length
        ? h('div', { className: 'row-list', key: 'rows' },
          targets.map((target) => h('div', { key: target.id, className: 'target-row' },
            h('span', { className: 'row-icon' }, h(IconGlobe)),
            h('div', { className: 'row-main' },
              h('strong', null, target.pseudo || 'Cible'),
              h('small', null, String(target.url || '').replace(/^https?:\/\//, '').slice(0, 42)),
              h('small', { className: 'target-meta' },
                `${formatNumber(target.effective_total ?? target.execution_target ?? 0)} clics`
                + (target.daily_minimum ? ` · ≥ ${formatNumber(target.daily_minimum)}/jour` : '')
                + (target.mode === 'goal' ? ' · série continue' : ` · ${target.duration_days} j`)),
            ),
            h('div', { className: 'row-actions' },
              h('button', {
                className: `icon-button${editingId === target.id ? ' active' : ''}`,
                type: 'button',
                'aria-label': `Modifier ${target.pseudo || 'la cible'}`,
                onClick: () => setEditingId(editingId === target.id ? null : target.id),
                disabled: busy,
              }, '✎'),
              h('button', {
                className: 'icon-button danger',
                type: 'button',
                'aria-label': `Supprimer ${target.pseudo || 'la cible'}`,
                onClick: () => {
                  if (editingId === target.id) setEditingId(null);
                  onDelete?.(target.id);
                },
                disabled: busy,
              }, '×'),
            ),
          )),
        )
        : h('p', { className: 'empty', key: 'empty' },
          'Aucune cible. Ajoute la première ci-dessous : pseudo, lien, puis libellé du bouton.'),
    ]),

    card('form', [
      h('div', { className: 'section-head', key: 'head' },
        h('h2', null, editing ? `Modifier « ${editing.pseudo} »` : 'Ajouter une cible'),
        editing && h('button', {
          key: 'cancel',
          className: 'link',
          type: 'button',
          onClick: () => setEditingId(null),
        }, 'Annuler'),
      ),
      // `key` change avec la cible éditée : React remonte le formulaire, donc
      // les champs repartent des nouvelles valeurs au lieu de garder les
      // anciennes dans leur état interne.
      h(TargetForm, {
        key: editing ? `edit-${editing.id}` : 'create',
        initial: editing,
        onSubmit: (target) => (editing ? onUpdate?.(editing.id, target) : onCreate?.(target)),
        busy,
        maxTargets,
        submitLabel: editing ? 'Enregistrer les modifications' : null,
      }),
    ]),
  );
}

/**
 * Onglet « Proxys » : import de la liste, comptage, purge.
 *
 * Le compteur affiché est le nombre de passerelles distinctes, pas le nombre
 * de lignes : trois lignes derrière la même passerelle Rotating ne donnent
 * qu'une adresse de sortie, et c'est cette vérité-là qui compte.
 */
export function ProxysScreen({
  proxies = [], totals = null, onImport = null, onClear = null, busy = false,
} = {}) {
  const count = proxies.length;
  const gateways = Number(totals?.gateways || 0);
  return h('div', { className: 'stack' },
    card('summary', [
      h('div', { className: 'section-head', key: 'head' },
        h('h2', null, 'Mes proxys'),
        h('span', { className: `badge ${count ? 'good' : 'warn'}` }, count ? `${count} enregistré(s)` : 'aucun'),
      ),
      h('div', { className: 'row-list', key: 'rows' },
        h('div', { className: 'row-item', key: 'gw' },
          h('div', { className: 'row-main' },
            h('strong', null, 'Adresses de sortie distinctes'),
            h('small', null, 'Une passerelle rotative compte pour une adresse.'),
          ),
          h('span', { className: 'row-amount' }, formatNumber(gateways)),
        ),
        h('div', { className: 'row-item', key: 'served' },
          h('div', { className: 'row-main' },
            h('strong', null, 'Déjà utilisées'),
            h('small', null, 'Au moins un cycle effectué.'),
          ),
          h('span', { className: 'row-amount' }, `${formatNumber(totals?.served || 0)} / ${formatNumber(count)}`),
        ),
      ),
    ]),

    card('form', [
      h('div', { className: 'section-head', key: 'head' }, h('h2', null, count ? 'Remplacer la liste' : 'Importer une liste')),
      h(ProxyForm, {
        key: 'proxy-form',
        onSubmit: onImport,
        onClear,
        busy,
        count,
      }),
    ]),

    count > 0 && card('list', [
      h('div', { className: 'section-head', key: 'head' }, h('h2', null, 'Liste')),
      h('div', { className: 'row-list', key: 'rows' },
        proxies.slice(0, 60).map((proxy) => h('div', { key: proxy.id, className: 'row-item' },
          h('div', { className: 'row-main' },
            h('strong', null, String(proxy.label || proxy.host || 'Proxy')),
            h('small', null, `${proxy.host || ''}:${proxy.port || ''} · ${proxy.scheme || 'http'}`),
          ),
          h('span', { className: `badge ${proxy.enabled ? 'good' : ''}` }, proxy.enabled ? 'actif' : 'désactivé'),
        )),
      ),
      proxies.length > 60 && h('p', { className: 'form-note', key: 'more' },
        `… et ${proxies.length - 60} autre(s), non affichés pour garder la page légère.`),
    ]),
  );
}
