import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/**
 * Les composants utilisent `globalThis.React` (voir ui/src/lib.js). On le
 * charge ici depuis public/vendor — le même fichier que sert le serveur — pour
 * tester le rendu réel, sans navigateur ni outil de compilation.
 */
const root = path.resolve(import.meta.dirname, '..');
function loadReact() {
  if (globalThis.React) return globalThis.React;
  const code = readFileSync(path.join(root, 'public/vendor/react.js'), 'utf8');
  // Le bundle est UMD : sans objet `module`, il s'attache à globalThis, comme
  // dans le navigateur. On reproduit exactement ces conditions.
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const React = sandbox.React;
  assert.ok(React && typeof React.createElement === 'function', 'React doit être exposé sur globalThis');
  globalThis.React = React;
  return React;
}

/** Rend un arbre React en HTML lisible, sans DOM. */
function renderToStatic(node) {
  const React = loadReact();
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(renderToStatic).join('');
  if (typeof node.type === 'function') return renderToStatic(node.type(node.props || {}));
  if (typeof node.type === 'string') {
    const { children, ...rest } = node.props || {};
    // On reproduit ce que React écrit réellement dans le DOM : `className`
    // devient `class`, `style` devient une chaîne CSS.
    const attributeName = (key) => (key === 'className' ? 'class' : key === 'htmlFor' ? 'for' : key);
    const attributeValue = (key, value) => {
      if (key === 'style' && value && typeof value === 'object') {
        return Object.entries(value).map(([prop, val]) => {
          const cssProp = prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
          return `${cssProp}:${val}`;
        }).join(';');
      }
      return String(value);
    };
    const attrs = Object.entries(rest)
      .filter(([key]) => !/^(onClick|onChange|onSubmit|key)$/.test(key))
      .map(([key, value]) => (value === true
        ? ` ${attributeName(key)}`
        : value === false || value == null
          ? ''
          : ` ${attributeName(key)}="${attributeValue(key, value)}"`))
      .join('');
    return `<${node.type}${attrs}>${renderToStatic(children)}</${node.type}>`;
  }
  return '';
}

test('React est servi en local et exporte createElement', () => {
  const React = loadReact();
  assert.equal(typeof React.createElement, 'function');
  assert.equal(typeof React.useState, 'function');
  // Le fichier servi est bien la version de production (pas de warn de dev).
  const source = readFileSync(path.join(root, 'public/vendor/react.js'), 'utf8');
  assert.match(source, /@license React/);
  assert.ok(!source.includes('react.development'), 'la version de développement ne doit pas être servie');
});

test('la carte de solde affiche le gain du palier tenu', async () => {
  const { BalanceCard } = await import('../ui/src/components/BalanceCard.js');
  // 300 clics/jour tenus = palier 4 (252–300) = 36 $/semaine.
  const at300 = renderToStatic(BalanceCard({ clicks: 2100, dailyAverage: 300, user: { email: 'nasara@exemple.com' } }));
  assert.match(at300, /\$36\.00/, 'gain du palier 4');
  assert.match(at300, /Titulaire/);
  assert.match(at300, /nasara/);

  // 120 clics/jour = palier 1, 15 $.
  const at120 = renderToStatic(BalanceCard({ clicks: 840, dailyAverage: 120, user: null }));
  assert.match(at120, /\$15\.00/, 'gain du palier 1');

  // Sous 100 clics/jour, rien n'est acquis : on ne montre pas un faux solde.
  const at0 = renderToStatic(BalanceCard({ clicks: 0, dailyAverage: 0 }));
  assert.match(at0, /\$0\.00/);
  assert.match(at0, /role="progressbar"/);
  assert.match(at0, /aria-valuemax="100"/);
});

test('la barre de progression suit la moyenne quotidienne', async () => {
  const { BalanceCard } = await import('../ui/src/components/BalanceCard.js');
  // 125 clics/jour : palier 1 (100–150), à mi-chemin vers 150.
  const html = renderToStatic(BalanceCard({ clicks: 875, dailyAverage: 125 }));
  assert.match(html, /width:50%/, '125 sur 100–150 = moitié du palier');
  assert.match(html, /125 clics\/jour/);
});

test('les 14 paliers du barème sont lisibles dans l’onglet Gains', async () => {
  const { ClicksScreen } = await import('../ui/src/components/Screens.js');
  const html = renderToStatic(ClicksScreen({
    earnings: { average: 300, tier: { index: 3, min: 252, max: 300, weekly: 36 }, next: { index: 4, min: 302, max: 450, weekly: 46 } },
    clicksTotal: 2100,
    todayTotal: 300,
    targets: [],
  }));
  assert.match(html, /100 à 150 clics\/jour/, 'premier palier');
  // `toLocaleString('fr-FR')` insère une espace insécable dans « 2 252 ».
  assert.match(html, /2\s?252 à 2\s?500 clics\/jour/, 'dernier palier');
  assert.match(html, /\$246\.00/, 'gain du dernier palier');
  assert.match(html, /\$36\.00/, 'gain du palier tenu');
  assert.match(html, /\$46\.00/, 'palier suivant');
});

test('les quatre actions rapides et la barre d’onglets sont présentes', async () => {
  const { QuickActions } = await import('../ui/src/components/QuickActions.js');
  const { TabBar } = await import('../ui/src/components/TabBar.js');
  const actions = renderToStatic(QuickActions({ onRun: () => {}, onRefresh: () => {}, onProxies: () => {}, onMore: () => {} }));
  for (const label of ['Lancer', 'Actualiser', 'Proxys', 'Plus']) {
    assert.ok(actions.includes(label), `action manquante : ${label}`);
  }
  const tabs = renderToStatic(TabBar({ active: 'clicks' }));
  for (const label of ['Accueil', 'Cibles', 'Proxys', 'Lancer', 'Gains', 'Compte']) {
    assert.ok(tabs.includes(label), `onglet manquant : ${label}`);
  }
  assert.match(tabs, /class="tab active" aria-current="page"/);
});

test('le fil d’activité traduit les états en français', async () => {
  const { RecentActivity } = await import('../ui/src/components/ActivityList.js');
  const html = renderToStatic(RecentActivity({
    visits: [
      { id: '1', status: 'success', pseudo_snapshot: 'Boutique', result: { click_label: 'Acheter' }, completed_at: new Date().toISOString() },
      { id: '2', status: 'failed', pseudo_snapshot: 'Profil', result: { message: 'erreur 1020' }, completed_at: new Date().toISOString() },
    ],
  }));
  assert.ok(html.includes('réussi'));
  assert.ok(html.includes('échoué'));
  assert.match(html, /badge good/);
  assert.match(html, /badge bad/);
});
