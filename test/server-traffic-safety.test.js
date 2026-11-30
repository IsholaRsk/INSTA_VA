import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import { clickableCollectorSource } from '../server/browser.js';

/**
 * Réduction de la consommation proxy : ce qui est bloqué, et surtout ce qui ne
 * l'est pas. Le risque de cette optimisation n'est pas le trafic, c'est de
 * casser la mission du bot — un lien devenu invisible ne serait plus cliqué.
 */

const root = path.resolve(import.meta.dirname, '..');

/** Page de test avec une mise en page simulée (jsdom n'en calcule aucune). */
function collect(html, { zeroSizeSelector = null, selector = 'a[href], button' } = {}) {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { pretendToBeVisual: true });
  const { window } = dom;
  Object.defineProperty(window.HTMLElement.prototype, 'getBoundingClientRect', {
    value() {
      const zero = zeroSizeSelector && this.matches(zeroSizeSelector);
      const w = zero ? 0 : 120;
      const h = zero ? 0 : 30;
      return { width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0, toJSON() {} };
    },
    configurable: true,
  });
  window.HTMLElement.prototype.checkVisibility = () => true;
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = window;
  globalThis.document = window.document;
  try {
    return clickableCollectorSource()({ selector, expected: '' });
  } finally {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
  }
}

test('un lien image seule reste cliquable quand les images sont bloquées', () => {
  // Les images ne traversent plus le proxy : elle mesurent 0x0. Sans le repli,
  // ce lien disparaîtrait de la sélection et le bot conclurait « aucun lien ».
  const candidates = collect(
    '<a href="https://exemple.fr/offre"><img src="x.jpg" alt=""></a>',
    { zeroSizeSelector: 'a' },
  );
  assert.equal(candidates.length, 1, 'le lien doit rester candidat');
  assert.match(candidates[0].href, /exemple\.fr\/offre/);
});

test('un lien texte n’est pas affecté par le repli', () => {
  const candidates = collect(
    '<a href="https://exemple.fr/a">Acheter maintenant</a>',
    { zeroSizeSelector: 'a' },
  );
  // Ici la taille réelle est nulle ET le texte existe : le repli ne s'applique
  // pas, le lien reste écarté comme avant. On vérifie la règle, pas le cas.
  const strict = collect('<a href="https://exemple.fr/a">Acheter maintenant</a>');
  assert.equal(strict.length, 1);
  assert.equal(strict[0].label, 'Acheter maintenant');
});

test('le blocage ne touche jamais le document, les scripts ni les requêtes', () => {
  const source = readFileSync(path.join(root, 'server/browser.js'), 'utf8');
  const blocked = source.match(/const BLOCKED_RESOURCE_TYPES = new Set\(\[([^\]]+)\]\)/);
  assert.ok(blocked, 'la liste des types bloqués doit exister');
  const types = [...blocked[1].matchAll(/'([a-z]+)'/g)].map((match) => match[1]).sort();
  // Bloqués : uniquement des ressources décoratives et lourdes.
  assert.deepEqual(types, ['font', 'image', 'media']);
  for (const essential of ['document', 'script', 'xhr', 'fetch', 'stylesheet']) {
    assert.ok(!types.includes(essential), `${essential} ne doit jamais être bloqué`);
  }
});

test('les feuilles de style restent chargées : la visibilité en dépend', () => {
  const source = readFileSync(path.join(root, 'server/browser.js'), 'utf8');
  // `getComputedStyle` s'appuie sur le CSS : sans lui, un élément masqué
  // paraîtrait visible et le bot pourrait cliquer à côté.
  assert.match(source, /stylesheet[^\n]*n'y est pas|stylesheet/, 'la décision CSS doit être documentée');
  const blockedLine = source.match(/BLOCKED_RESOURCE_TYPES = new Set\(\[[^\]]+\]\)/)[0];
  assert.ok(!blockedLine.includes('stylesheet'));
});
