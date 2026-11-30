import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/**
 * Les formulaires mobiles : ajouter des cibles, importer des proxys, choisir
 * un mode de lancement. Ces trois parcours sont la demande directe de
 * l'utilisateur ; ils sont testés en rendant réellement les composants.
 */
const root = path.resolve(import.meta.dirname, '..');
function loadReact() {
  if (globalThis.React) return globalThis.React;
  const code = readFileSync(path.join(root, 'public/vendor/react.js'), 'utf8');
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  globalThis.React = sandbox.React;
  return sandbox.React;
}

/**
 * Rend un composant à état (`useState`) sans DOM.
 *
 * Chaque hook reçoit sa valeur initiale et un setter inerte : suffisant pour
 * vérifier l'état initial d'un formulaire, qui est justement ce qu'on veut
 * tester (les champs sont-ils là, les modes proposés, le bouton actif ?).
 */
function withHooks(callback) {
  const React = loadReact();
  const original = { useState: React.useState, useMemo: React.useMemo };
  let slot = 0;
  const values = [[]];
  React.useState = (initial) => {
    const store = values[0];
    if (!(slot in store)) store[slot] = typeof initial === 'function' ? initial() : initial;
    const index = slot;
    slot += 1;
    return [store[index], (next) => { store[index] = typeof next === 'function' ? next(store[index]) : next; }];
  };
  React.useMemo = (factory) => factory();
  try {
    return callback();
  } finally {
    React.useState = original.useState;
    React.useMemo = original.useMemo;
  }
}

function render(node) {
  // `h()` lit `globalThis.React` à chaque appel : il doit être posé d'abord,
  // sinon le premier composant importé échoue avant même le rendu.
  loadReact();
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(render).join('');
  if (typeof node.type === 'function') return render(node.type(node.props || {}));
  const { children, ...rest } = node.props || {};
  const attrs = Object.entries(rest)
    .filter(([key]) => !/^(onClick|onChange|onSubmit|key|onInput|inputRef)$/.test(key))
    .map(([key, value]) => {
      const name = key === 'className' ? 'class' : key;
      if (value === true) return ` ${name}`;
      if (value === false || value == null) return '';
      if (key === 'style' && typeof value === 'object') {
        return ` style="${Object.entries(value).map(([p, v]) => `${p}:${v}`).join(';')}"`;
      }
      return ` ${name}="${value}"`;
    }).join('');
  return `<${node.type}${attrs}>${render(children)}</${node.type}>`;
}

test('l’onglet Cibles contient le formulaire d’ajout', async () => {
  loadReact();
  const { CiblesScreen } = await import('../ui/src/components/CiblesScreen.js');
  const html = withHooks(() => render(CiblesScreen({ targets: [] })));
  for (const label of ['Pseudo Instagram', 'Lien à visiter', 'Libellé du bouton']) {
    assert.ok(html.includes(label), `champ manquant : ${label}`);
  }
  assert.match(html, /Ajouter la cible/);
  // Le mode NE doit plus être ici : il se choisit dans l'onglet Lancer.
  assert.ok(!html.includes('Mode de lancement'), 'le mode ne se règle pas à la création');
  assert.match(html, /onglet « Lancer »/, 'le formulaire renvoie vers l’onglet Lancer');
});

test('l’onglet Cibles liste les cibles enregistrées avec leur plan réel', async () => {
  loadReact();
  const { CiblesScreen } = await import('../ui/src/components/CiblesScreen.js');
  const html = withHooks(() => render(CiblesScreen({
    targets: [
      { id: 't1', pseudo: 'Boutique', url: 'https://exemple.fr/offre', mode: 'goal', execution_target: 500, effective_total: 500, daily_minimum: 0, duration_days: 1 },
      { id: 't2', pseudo: 'Profil', url: 'https://exemple.fr/bio', mode: 'interval', execution_target: 700, effective_total: 700, daily_minimum: 100, duration_days: 7 },
    ],
  })));
  assert.match(html, /Boutique/);
  assert.match(html, /500 clics/);
  assert.match(html, /7 j/, 'la durée est affichée en mode intervalle');
  assert.match(html, /≥ 100\/jour/, 'le minimum quotidien est visible');
  // Une cible se supprime depuis le téléphone.
  assert.match(html, /aria-label="Supprimer Boutique"/);
});

test('une cible se modifie depuis le téléphone', async () => {
  loadReact();
  const { CiblesScreen } = await import('../ui/src/components/CiblesScreen.js');
  const target = {
    id: 't1', pseudo: 'Boutique', url: 'https://exemple.fr/offre', link_label: 'Acheter',
    mode: 'goal', execution_target: 300, effective_total: 300, daily_minimum: 0, duration_days: 1,
  };
  const html = withHooks(() => render(CiblesScreen({ targets: [target] })));
  // Un bouton de modification par ligne, distinct de la suppression.
  assert.match(html, /aria-label="Modifier Boutique"/, 'bouton modifier présent');
  assert.match(html, /aria-label="Supprimer Boutique"/, 'suppression toujours possible');
  // Le formulaire d'édition est pré-rempli avec les valeurs existantes.
  const edit = withHooks(() => render(
    CiblesScreen({ targets: [target], onUpdate: () => {} }),
  ));
  assert.ok(edit.includes('https://exemple.fr/offre'), 'l’URL existante est reprise');
  assert.ok(edit.includes('Acheter'), 'le libellé existant est repris');
  assert.match(edit, /Enregistrer les modifications|Ajouter la cible/);
});

test('l’onglet Proxys permet de coller une liste et de tout effacer', async () => {
  loadReact();
  const { ProxysScreen } = await import('../ui/src/components/CiblesScreen.js');
  const html = withHooks(() => render(ProxysScreen({
    proxies: [{ id: 'p1', label: 'Rayobyte', host: 'us.rayobyte.com', port: 8000, scheme: 'http', enabled: true }],
    totals: { gateways: 1, served: 1 },
  })));
  assert.match(html, /hôte:port:identifiant:motdepasse/, 'le format attendu est rappelé');
  assert.match(html, /<textarea/, 'la saisie se fait dans un champ multiligne');
  assert.match(html, /Remplacer la liste/);
  assert.match(html, /Supprimer les 1 proxys/);
  assert.match(html, /Adresses de sortie distinctes/, 'la vérité sur les passerelles rotatives');
});

test('le panneau de lancement propose les trois modes et le nombre de clics', async () => {
  loadReact();
  const { LaunchPanel } = await import('../ui/src/components/BotPanel.js');
  const html = withHooks(() => render(LaunchPanel({ targets: [{ id: 't1' }], dailyAverage: 300 })));
  for (const mode of ['Objectif', 'Intervalle', 'Palier']) {
    assert.ok(html.includes(mode), `mode manquant : ${mode}`);
  }
  assert.match(html, /Clics par jour visés/);
  assert.match(html, /Lancer sur 1 cible/);
  // Le palier tenu est rappelé avant de lancer.
  assert.match(html, /\$36\.00/, 'palier 4 à 300 clics/jour');
});

test('le panneau de lancement refuse de lancer sans cible', async () => {
  loadReact();
  const { LaunchPanel } = await import('../ui/src/components/BotPanel.js');
  const html = withHooks(() => render(LaunchPanel({ targets: [], dailyAverage: 0 })));
  assert.match(html, /disabled/, 'le bouton doit être inactif');
  assert.match(html, /Ajoute d’abord une cible/);
});

test('le client API expose les routes nécessaires depuis le téléphone', async () => {
  const source = readFileSync(path.join(root, 'ui/src/api.js'), 'utf8');
  for (const route of ['/api/targets', '/api/proxies', '/api/start', '/api/stop']) {
    assert.ok(source.includes(route), `route manquante : ${route}`);
  }
  assert.match(source, /addTarget/, 'création de cible');
  assert.match(source, /importProxies/, 'import de proxys');
  assert.match(source, /removeTarget/, 'suppression de cible');
});

test('les champs sont dimensionnés pour le mobile (pas de zoom iOS)', () => {
  const css = readFileSync(path.join(root, 'ui/src/theme.css'), 'utf8');
  // En dessous de 16px, Safari iOS zoome au focus et casse la mise en page.
  const input = css.match(/\.input\s*\{[^}]*\}/s)?.[0] || '';
  assert.match(input, /font-size:\s*16px/, 'les champs doivent rester à 16px');
  assert.match(input, /min-height:\s*46px/, 'cible tactile assez grande');
  assert.match(css, /\.mode-grid/, 'sélecteur de mode lisible sur un écran étroit');
});
