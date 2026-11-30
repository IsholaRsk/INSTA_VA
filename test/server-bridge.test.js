import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { openDatabase } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createBridge } from '../server/bridge.js';

/**
 * Le pont serveur → extension.
 *
 * Le bug d'origine : lancer depuis l'interface ne donnait rien à faire à
 * l'extension, qui ignorait jusqu'à l'existence d'une série en cours. Le pont
 * fait de l'extension un exécutant : elle réclame, exécute, rend compte.
 */

function setup() {
  const db = openDatabase(':memory:', { log: () => {} });
  const store = createStore(db);
  const user = store.createUser({ email: 'a@b.fr', passwordHash: 'x', role: 'owner', signupCode: null });
  const target = store.createTarget(user.id, {
    pseudo: 'Boutique', url: 'https://exemple.fr', link_label: 'Acheter', mode: 'goal',
    execution_target: 3, duration_days: 1, effective_total: 3, daily_minimum: 0,
  });
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  const visits = [1, 2, 3].map((number) => ({
    id: randomUUID(),
    run_id: run.id,
    user_id: user.id,
    target_id: target.id,
    pseudo_snapshot: 'Boutique',
    visit_number: number,
    scheduled_at: new Date(Date.now() - 60_000).toISOString(),
  }));
  store.addVisits(visits);
  return { db, store, user, target, run, visits };
}

test('sans travail planifié, l’extension reçoit une réponse vide', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  // Aucune visite due dans le futur.
  store.cancelPendingVisits(user.id, null);
  assert.equal(bridge.claim(user.id), null);
});

test('une visite planifiée est remise à l’extension avec sa cible', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);
  assert.ok(work, 'une visite doit être remise');
  assert.equal(work.target.pseudo, 'Boutique');
  assert.equal(work.target.url, 'https://exemple.fr');
  assert.equal(work.target.linkLabel, 'Acheter');
  assert.ok(work.visit.id);
  // La visite est réservée : elle ne peut pas être réclamée deux fois.
  const second = bridge.claim(user.id);
  assert.notEqual(second?.visit.id, work.visit.id, 'deux réclamations ne donnent pas la même visite');
});

test('un compte rendu réussi alimente le journal des clics', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);
  const before = store.clicksTotal(user.id);

  bridge.report(user.id, { visitId: work.visit.id, status: 'success', clickLabel: 'Acheter' });

  assert.equal(store.getVisit(user.id, work.visit.id).status, 'success');
  assert.equal(store.clicksTotal(user.id), before + 1, 'un clic réussi compte dans le barème');
});

test('un compte rendu en échec ne compte aucun clic', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);
  const before = store.clicksTotal(user.id);

  bridge.report(user.id, { visitId: work.visit.id, status: 'failed', message: 'Libellé introuvable' });

  assert.equal(store.getVisit(user.id, work.visit.id).status, 'failed');
  assert.equal(store.clicksTotal(user.id), before, 'un échec ne doit pas gonfler le solde');
});

test('une annulation remet la visite en attente au lieu de la perdre', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);

  bridge.report(user.id, { visitId: work.visit.id, status: 'cancelled' });
  assert.equal(store.getVisit(user.id, work.visit.id).status, 'pending', 'la visite est rejouable');
});

test('un double envoi ne réécrit pas un résultat déjà enregistré', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);
  bridge.report(user.id, { visitId: work.visit.id, status: 'success' });

  const second = bridge.report(user.id, { visitId: work.visit.id, status: 'failed', message: 'tardif' });
  assert.equal(second.duplicate, true);
  assert.equal(store.getVisit(user.id, work.visit.id).status, 'success', 'le premier résultat fait foi');
});

test('une visite réservée puis abandonnée revient en attente après expiration', () => {
  const { store, user } = setup();
  let now = Date.now();
  const bridge = createBridge({ store, now: () => now });
  const work = bridge.claim(user.id);
  assert.equal(store.getVisit(user.id, work.visit.id).status, 'running');

  // L'onglet a été fermé : rien n'a été rendu.
  now += 4 * 60 * 1000;
  const released = bridge.releaseStale(user.id);
  assert.equal(released, 1, 'la visite doit être reprise');
  assert.equal(store.getVisit(user.id, work.visit.id).status, 'pending');
});

test('une visite neuve n’est pas reprise avant le délai', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  bridge.claim(user.id);
  assert.equal(bridge.releaseStale(user.id), 0, 'pas de reprise prématurée');
});

test('un compte ne peut pas rendre compte de la visite d’un autre', () => {
  const { store, user } = setup();
  const other = store.createUser({ email: 'z@b.fr', passwordHash: 'x', role: 'member', signupCode: null });
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);

  assert.throws(() => bridge.report(other.id, { visitId: work.visit.id, status: 'success' }),
    /introuvable/i);
});

test('un résultat inconnu est refusé au lieu d’être deviné', () => {
  const { store, user } = setup();
  const bridge = createBridge({ store });
  const work = bridge.claim(user.id);
  assert.throws(() => bridge.report(user.id, { visitId: work.visit.id, status: 'peut-etre' }),
    /Résultat inconnu/);
});

test('une cible supprimée pendant la visite rend la visite en échec, pas en boucle', () => {
  const { store, user, target } = setup();
  const bridge = createBridge({ store });
  // La cible disparaît entre la planification et la réclamation.
  store.deleteTarget(user.id, target.id);
  const work = bridge.claim(user.id);
  assert.equal(work, null, 'aucun travail ne doit être remis sans cible');
});
