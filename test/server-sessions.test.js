import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { openDatabase } from '../server/db.js';
import { createStore } from '../server/store.js';

/**
 * Le bug « une session est en cours » alors qu'il n'y en a pas.
 *
 * Cause : `runs.status` était la seule source de vérité. Une session dont
 * toutes les visites étaient annulées — ou qui n'avait jamais reçu de visite —
 * restait `scheduled` pour toujours. `/api/start` la refusait, et `/api/stop`
 * ne trouvait plus rien à annuler : l'utilisateur était bloqué sans recours.
 *
 * La vérité est désormais dans `visits` : une session n'est active que s'il
 * reste au moins une visite non terminée.
 */

function setup() {
  // Chaque test a sa propre base : `:memory:` ouvert deux fois dans le même
  // processus peut se retrouver partagé selon le pilote, et les tests
  // s'observaient entre eux (numéros de visite hérités du test précédent).
  const db = openDatabase(':memory:', { log: () => {} });
  const store = createStore(db);
  const user = store.createUser({ email: 'a@b.fr', passwordHash: 'x', role: 'owner', signupCode: null });
  const target = store.createTarget(user.id, {
    pseudo: 'Boutique', url: 'https://exemple.fr', link_label: '', mode: 'goal',
    execution_target: 100, duration_days: 1, effective_total: 100, daily_minimum: 0,
  });
  return { db, store, user, target };
}

function addVisit(store, user, target, runId, number = 1) {
  store.addVisits([{
    id: randomUUID(),
    run_id: runId,
    user_id: user.id,
    target_id: target.id,
    pseudo_snapshot: 'Boutique',
    visit_number: number,
    scheduled_at: new Date().toISOString(),
  }]);
}

test('une session fantôme ne bloque plus le lancement', () => {
  const { store, user } = setup();
  // Session créée mais jamais remplie : exactement l'état que laissait un
  // plantage entre les deux écritures.
  store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  assert.equal(store.activeRun(user.id), null, 'aucune visite ouverte = aucune session active');

  store.closeOrphanRuns(user.id);
  assert.equal(store.activeRun(user.id), null);
  // Le nettoyage ne laisse pas la session traîner en `scheduled`.
  const statuses = store.listRuns(user.id).map((run) => run.status);
  assert.ok(statuses.every((status) => status !== 'scheduled'), `statuts restants : ${statuses.join(', ')}`);
});

test('une session dont toutes les visites sont annulées est refermée', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  addVisit(store, user, target, run.id);
  assert.ok(store.activeRun(user.id), 'une visite en attente = session active');

  store.cancelPendingVisits(user.id, run.id);
  assert.equal(store.activeRun(user.id), null, 'plus rien à exécuter, donc plus de session');
  assert.equal(store.getRun(user.id, run.id).status, 'stopped');
});

test('une visite en Cours (running) garde la session active', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  addVisit(store, user, target, run.id);
  store.markVisitRunningAndRun(store.listVisits(user.id, { limit: 5 })[0].id);

  // Elle est en cours : on ne doit ni la fermer, ni permettre un 2e lancement.
  assert.ok(store.activeRun(user.id), 'un cycle en cours est une vraie session active');
  assert.equal(store.closeOrphanRuns(user.id), 0, 'aucune session à refermer');
  assert.equal(store.getRun(user.id, run.id).status, 'running');
});

test('une visite à confirmer garde la session active', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  addVisit(store, user, target, run.id);
  const visit = store.listVisits(user.id, { limit: 5 })[0];
  store.markVisitApproval(visit.id, 'Confirme avant le clic.');

  // En attente de confirmation : la session attend l'utilisateur, elle est
  // bien vivante. La fermer perdrait le clic qu'il devait valider.
  assert.ok(store.activeRun(user.id));
  assert.equal(store.closeOrphanRuns(user.id), 0);
});

test('une session terminée normalement passe à completed, pas stopped', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  addVisit(store, user, target, run.id);
  store.finishVisit(store.listVisits(user.id, { limit: 5 })[0].id, 'success', { ok: true });

  assert.equal(store.activeRun(user.id), null);
  store.closeOrphanRuns(user.id);
  assert.equal(store.getRun(user.id, run.id).status, 'completed', 'une réussite n’est pas un arrêt');
});

test('la réparation ne touche pas les sessions des autres comptes', () => {
  const { store, user, target } = setup();
  const other = store.createUser({ email: 'z@b.fr', passwordHash: 'x', role: 'member', signupCode: null });
  const otherTarget = store.createTarget(other.id, {
    pseudo: 'Autre', url: 'https://autre.fr', link_label: '', mode: 'goal',
    execution_target: 100, duration_days: 1, effective_total: 100, daily_minimum: 0,
  });
  const otherRun = store.createRun(other.id, { confirmClicks: false, targetSnapshot: {} });
  addVisit(store, other, otherTarget, otherRun.id);

  store.closeOrphanRuns(user.id);
  assert.ok(store.activeRun(other.id), 'la session d’un autre compte doit survivre');
  assert.equal(store.getRun(other.id, otherRun.id).status, 'scheduled');
});

test('une base déjà bloquée est réparée au démarrage', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  addVisit(store, user, target, run.id);
  // État laissé par l'ancienne version : visite annulée, session jamais mise à jour.
  store.raw.prepare("UPDATE visits SET status = 'cancelled' WHERE run_id = ?").run(run.id);

  assert.equal(store.getRun(user.id, run.id).status, 'scheduled', 'état de départ corrompu');
  const fixed = store.closeOrphanRuns();
  assert.equal(fixed, 1);
  assert.equal(store.getRun(user.id, run.id).status, 'stopped');
  assert.equal(store.activeRun(user.id), null);
});

/* ------------------------- édition d'une cible ---------------------------- */

test('modifier une cible met à jour tout son plan, pas seulement son libellé', () => {
  const { store, user, target } = setup();
  // Le bug : `updateTarget` recevait les nouvelles colonnes mais l'ancien
  // `effective_total` restait, donc le moteur visait toujours l'ancien total.
  const updated = store.updateTarget(user.id, target.id, {
    pseudo: 'Boutique 2',
    url: 'https://exemple.fr/nouveau',
    link_label: 'Acheter',
    mode: 'interval',
    execution_target: 700,
    duration_days: 7,
    effective_total: 700,
    daily_minimum: 100,
  });
  assert.equal(updated.execution_target, 700);
  assert.equal(updated.effective_total, 700, 'le total réellement exécuté doit suivre');
  assert.equal(updated.daily_minimum, 100);
  assert.equal(updated.pseudo, 'Boutique 2');
  assert.equal(updated.link_label, 'Acheter');
  assert.equal(updated.duration_days, 7);
});

test('modifier une cible replanifie les visites en attente', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  for (let index = 1; index <= 3; index += 1) addVisit(store, user, target, run.id, index);

  const replanned = store.replacePendingVisits(user.id, run.id, { ...target, effective_total: 5 });
  assert.equal(replanned, 5, 'le nouveau plan compte 5 visites');
  assert.equal(store.countPendingVisits(run.id, target.id), 5, 'les 3 anciennes sont remplacées');
  // Une seule visite par numéro : la contrainte d'unicité doit tenir.
  const numbers = store.raw.prepare('SELECT visit_number FROM visits WHERE run_id = ? ORDER BY visit_number')
    .all(run.id).map((row) => row.visit_number);
  assert.deepEqual(numbers, [1, 2, 3, 4, 5]);
});

test('replanifier ne supprime jamais une visite déjà exécutée', () => {
  const { store, user, target } = setup();
  const run = store.createRun(user.id, { confirmClicks: false, targetSnapshot: {} });
  for (let index = 1; index <= 3; index += 1) addVisit(store, user, target, run.id, index);
  // On désigne la visite 1 explicitement : `listVisits` trie par horodatage et
  // trois visites créées dans la même milliseconde sortent dans un ordre
  // arbitraire. Le test doit vérifier la numérotation, pas l'ordre de la liste.
  const first = store.raw.prepare('SELECT id FROM visits WHERE run_id = ? AND visit_number = 1').get(run.id);
  store.finishVisit(first.id, 'success', { ok: true });

  // Nouveau plan : 2 visites seulement, alors que 3 existaient.
  const planned = store.replacePendingVisits(user.id, run.id, { ...target, effective_total: 2 });
  assert.equal(planned, 2);

  const success = store.raw.prepare("SELECT COUNT(*) AS total FROM visits WHERE run_id = ? AND status = 'success'")
    .get(run.id).total;
  assert.equal(Number(success), 1, 'le journal ne se réécrit pas');

  // Les nouvelles visites portent les numéros 2 et 3 : elles continuent la
  // série sans jamais reprendre le 1, déjà utilisé par la visite réussie.
  const pending = store.raw.prepare("SELECT visit_number FROM visits WHERE run_id = ? AND status = 'pending' ORDER BY visit_number")
    .all(run.id).map((row) => row.visit_number);
  assert.deepEqual(pending, [2, 3]);
  assert.ok(!pending.includes(1), 'le numéro d’une visite exécutée n’est jamais réutilisé');
});
