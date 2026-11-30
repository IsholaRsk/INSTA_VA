import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorker } from '../server/worker.js';
import { createScheduler } from '../server/scheduler.js';
import { openDatabase } from '../server/db.js';
import { createStore } from '../server/store.js';
import { loadConfig } from '../server/config.js';

/**
 * Quand l'exécution est déléguée à l'extension, le moteur local ne doit
 * **rien** réclamer.
 *
 * Sans cette garde, un VPS sans Chromium marquait chaque visite en échec au
 * moment où il essayait de lancer le navigateur : les visites étaient
 * consommées avant que l'extension puisse les prendre, et l'utilisateur voyait
 * une série entièrement échouée alors que son navigateur était prêt à cliquer.
 */

function setup() {
  const config = loadConfig({ INSTAVA_SECRET_KEY: 'k', DATA_DIR: '/tmp/instava-test' });
  const db = openDatabase(':memory:', { log: () => {} });
  const store = createStore(db, { secretKey: config.secretKey });
  const scheduler = createScheduler({ store, config, log: () => {} });
  const user = store.createUser({ email: 'a@b.fr', passwordHash: 'x', role: 'owner', signupCode: null });
  const target = store.createTarget(user.id, {
    pseudo: 'Boutique', url: 'https://exemple.fr', link_label: '', mode: 'goal',
    execution_target: 2, duration_days: 1, effective_total: 2, daily_minimum: 0,
  });
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  store.addVisits([{
    id: 'visit-1', run_id: run.id, user_id: user.id, target_id: target.id,
    pseudo_snapshot: 'Boutique', visit_number: 1,
    scheduled_at: new Date(Date.now() - 60_000).toISOString(),
  }]);
  return { config, store, scheduler, user };
}

test('délégué à l’extension : le moteur local ne lance aucun cycle', async () => {
  const { config, store, scheduler, user } = setup();
  let launched = 0;
  const worker = createWorker({
    store, config, scheduler, logger: { info() {}, warn() {}, error() {}, debug() {} },
    openBrowser: async () => { launched += 1; throw new Error('openBrowser ne doit pas être appelé'); },
    runCycle: async () => { launched += 1; throw new Error('runCycle ne doit pas être appelé'); },
    delegateToExtension: true,
  });
  await worker.tick?.();
  await new Promise((resolve) => setTimeout(resolve, 200));

  assert.equal(launched, 0, 'aucun cycle ne doit être tenté');
  assert.equal(store.getVisit(user.id, 'visit-1').status, 'pending', 'la visite reste pour l’extension');
  assert.equal(worker.stats.delegateToExtension, true, 'le mode est visible dans l’interface');
});

test('le mode par défaut reste le moteur local', async () => {
  // `tick` n'est pas exposé : on vérifie la garde à la source, et on s'assure
  // qu'elle est bien conditionnée par l'option plutôt que posée en dur.
  const source = (await import('node:fs')).readFileSync(new URL('../server/worker.js', import.meta.url), 'utf8');
  const guard = source.match(/if \(delegateToExtension\) return;/);
  assert.ok(guard, 'la garde doit exister');
  // Elle est placée AVANT toute prise de visite, sinon elle ne servirait à rien.
  assert.ok(source.indexOf('if (delegateToExtension) return;') < source.indexOf('scheduler.ownersWithWork()'),
    'la garde doit précéder la prise de travail');
  // Défaut à false : le VPS garde son moteur Chromium.
  const config = (await import('node:fs')).readFileSync(new URL('../server/config.js', import.meta.url), 'utf8');
  assert.match(config, /delegateToExtension: readFlag\(env\.INSTAVA_DELEGATE_EXTENSION, false\)/);
});
