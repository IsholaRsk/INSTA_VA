/**
 * Pont entre le serveur et l'extension Chrome.
 *
 * Jusqu'ici les deux moteurs s'ignoraient : l'extension cliquait depuis le
 * navigateur de l'utilisateur avec ses propres cibles locales, le serveur
 * cliquait depuis le VPS avec la base. Lancer depuis l'interface ne donnait
 * donc **rien à faire à l'extension** — elle n'était même pas au courant.
 *
 * Le principe retenu est le plus simple qui règle le problème : le serveur
 * reste la seule source de vérité (cibles, plan, journal), et l'extension
 * devient un **exécutant** qui réclame la visite suivante, la fait depuis son
 * Chrome (donc avec la vraie session Instagram de l'utilisateur), puis rend
 * compte. Aucune donnée n'est dupliquée : l'extension ne stocke rien.
 *
 * Pourquoi ce sens-là et pas l'inverse : le serveur ne peut pas joindre le
 * navigateur de l'utilisateur (pas de port ouvert, pas d'abonnement push dans
 * une extension MV3), alors que le navigateur peut joindre le serveur.
 */
import { HttpError } from './errors.js';
import { dayKeyIn } from './time.js';

/** Une visite réclamée mais jamais rendue compte est reprise après ce délai. */
export const CLAIM_TIMEOUT_MS = 3 * 60 * 1000;

/**
 * Types de résultat acceptés en retour.
 *
 * Le vocabulaire de l'extension est traduit ici, une fois : `success` et
 * `failed` sont ceux de la base ; `cancelled` (arrêt demandé) est traité comme
 * un abandon, pas comme un échec dont on accuserait le proxy.
 */
const RESULT_STATUSES = new Set(['success', 'failed']);

export function createBridge({ store, worker = null, timeZone = 'Africa/Porto-Novo', now = () => Date.now() }) {
  /**
   * Réclame la prochaine visite exécutable.
   *
   * Renvoie `null` quand il n'y a rien à faire : l'extension attend alors le
   * prochain sondage. Une visite est marquée `running` **avant** d'être
   * rendue, ce qui la réserve : deux onglets d'extension ne peuvent pas
   * exécuter la même.
   */
  function claim(userId) {
    // Un moteur local déjà en train d'exécuter cette visite ne doit pas la
    // voir partir sous ses pieds : on ne réclame que du `pending`.
    const visit = store.claimNextVisit(userId);
    if (!visit) return null;

    const target = store.getTarget(userId, visit.target_id);
    if (!target) {
      // La cible a été supprimée entre la planification et l'exécution.
      store.finishVisit(visit.id, 'failed', { message: 'La cible de cette visite n’existe plus.' });
      worker?.refreshRunStatus(visit.run_id);
      return null;
    }

    return {
      visit: {
        id: visit.id,
        runId: visit.run_id,
        targetId: visit.target_id,
        pseudo: visit.pseudo,
        scheduledAt: visit.scheduled_at,
      },
      target: {
        pseudo: target.pseudo,
        url: target.url,
        linkLabel: target.link_label,
        mode: target.mode,
      },
      // Les proxys de l'utilisateur, au format d'import reconnu par les deux
      // côtés (`hôte:port:identifiant:motdepasse`). Le mot de passe est déchiffré
      // ici, à la demande, et jamais stocké côté extension.
      proxies: store.bridgeProxyLines(userId),
    };
  }

  /**
   * Enregistre le compte rendu d'une visite.
   *
   * `status === 'cancelled'` n'existe pas dans la base : la visite est remise
   * en attente, comme si elle n'avait jamais été réclamée. C'est ce qui se
   * passe quand l'utilisateur arrête la série pendant un cycle.
   */
  function report(userId, body = {}) {
    const visitId = String(body.visitId || '');
    if (!visitId) throw new HttpError(400, 'Identifiant de visite manquant.');

    const visit = store.getVisit(userId, visitId);
    if (!visit) throw new HttpError(404, 'Visite introuvable.');
    if (visit.status === 'success' || visit.status === 'failed') {
      // Double envoi (l'extension réessaie après une coupure réseau) : on ne
      // réécrit pas un résultat déjà enregistré, on confirme.
      return { ok: true, duplicate: true, status: visit.status };
    }

    const status = String(body.status || '');
    if (status === 'cancelled') {
      store.releaseVisit(visitId);
      worker?.refreshRunStatus(visit.run_id);
      return { ok: true, status: 'pending', released: true };
    }
    if (!RESULT_STATUSES.has(status)) {
      throw new HttpError(400, 'Résultat inconnu : attendu success, failed ou cancelled.');
    }

    const message = body.message ? String(body.message).slice(0, 500) : '';
    store.finishVisit(visitId, status, {
      message,
      click_label: body.clickLabel ? String(body.clickLabel).slice(0, 120) : '',
      // Ce qui distingue une erreur réseau (imputable au proxy) d'une erreur
      // de sélection (libellé introuvable), comme le fait le moteur serveur.
      via_bridge: true,
    });

    // Le journal des clics ne compte que les réussites : une visite échouée
    // n'a rapporté aucun clic, et la compter fausserait la moyenne du barème.
    // La journée est celle du serveur (`INSTAVA_TZ`), comme pour le moteur
    // local : les deux chemins alimentent le même compteur.
    if (status === 'success') store.addClick(userId, visit.target_id, dayKeyIn(timeZone), 1);

    if (message) {
      worker?.noteBridgeFailure?.(visit.user_id, { status, message, proxyId: body.proxyId || null });
    }
    worker?.refreshRunStatus(visit.run_id);
    return { ok: true, status };
  }

  /**
   * Remet en attente les visites réclamées mais jamais rendues.
   *
   * Sans cela, un onglet fermé au mauvais moment bloquait la visite en
   * `running` pour toujours : elle n'était plus jamais exécutée, sans que rien
   * ne le signale.
   */
  function releaseStale(userId, olderThanMs = CLAIM_TIMEOUT_MS) {
    const threshold = new Date(now() - olderThanMs).toISOString();
    return store.releaseStaleClaims(userId, threshold);
  }

  return { claim, report, releaseStale };
}
