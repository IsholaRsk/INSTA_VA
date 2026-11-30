import { randomUUID } from 'node:crypto';
import { HttpError } from './errors.js';
import { buildVisitSchedule } from './schedule.js';
import { decryptSecret } from './crypto.js';

const ISO = () => new Date().toISOString();

function parseJson(text, fallback = {}) {
  if (!text) return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}

export function publicTarget(row) {
  if (!row) return null;
  return {
    id: row.id,
    pseudo: row.pseudo,
    url: row.url,
    link_label: row.link_label,
    mode: row.mode,
    execution_target: Number(row.execution_target),
    duration_days: Number(row.duration_days),
    effective_total: Number(row.effective_total),
    daily_minimum: Number(row.daily_minimum),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function publicVisit(row) {
  if (!row) return null;
  return {
    id: row.id,
    run_id: row.run_id,
    target_id: row.target_id,
    pseudo: row.pseudo_snapshot,
    visit_number: Number(row.visit_number),
    scheduled_at: row.scheduled_at,
    status: row.status,
    approved_at: row.approved_at,
    started_at: row.started_at,
    completed_at: row.completed_at,
    result: parseJson(row.result),
  };
}

export function publicProxy(row) {
  if (!row) return null;
  return {
    id: row.id,
    label: row.label || '',
    scheme: row.scheme,
    host: row.host,
    port: Number(row.port),
    username: row.username_masked,
    enabled: Boolean(row.enabled),
    cycles: Number(row.cycles || 0),
    successes: Number(row.successes || 0),
    failures: Number(row.failures || 0),
    consecutive_failures: Number(row.consecutive_failures || 0),
    ip_kind: row.ip_kind || null,
    asn: row.asn === null || row.asn === undefined ? null : Number(row.asn),
    org: row.org || null,
    ip_checked_at: row.ip_checked_at || null,
    last_error: row.last_error || null,
    last_used_at: row.last_used_at || null,
    usage_key: row.usage_key || '',
    last_session: row.last_session || null,
    created_at: row.created_at,
  };
}

export function publicRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    confirm_clicks: Boolean(row.confirm_clicks),
    created_at: row.created_at,
    finished_at: row.finished_at,
    target_snapshot: parseJson(row.target_snapshot),
  };
}

/**
 * Accès aux données. Toutes les méthodes reçoivent l'utilisateur courant en
 * premier argument et filtrent dessus : aucune requête ne peut lire les
 * données d'un autre compte.
 */
export function createStore(db, { secretKey = null } = {}) {
  const stmt = (sql) => db.prepare(sql);

  /** Refuse tôt un paramètre non scalaire : l'erreur SQLite brute est illisible. */
  function bind(statement, params, context = 'requête') {
    const values = Array.isArray(params) ? params : [params];
    for (const value of values) {
      if (value === undefined) throw new Error(`Paramètre indéfini dans ${context}.`);
    }
    return statement.run(...values);
  }

  return {
    raw: db,

    /* ------------------------------- utilisateurs ------------------------------ */
    countUsers() {
      return Number(stmt('SELECT COUNT(*) AS total FROM users').get().total);
    },

    findUserByEmail(email) {
      return stmt('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(String(email).trim()) || null;
    },

    findUserById(id) {
      return stmt('SELECT * FROM users WHERE id = ?').get(id) || null;
    },

    createUser({ email, passwordHash, role = 'owner' }) {
      const user = { id: randomUUID(), email: String(email).trim(), password_hash: passwordHash, role, created_at: ISO() };
      stmt(`INSERT INTO users (id, email, password_hash, role, created_at)
            VALUES (:id, :email, :password_hash, :role, :created_at)`).run(user);
      return this.findUserById(user.id);
    },

    touchLogin(userId) {
      stmt('UPDATE users SET last_login_at = ? WHERE id = ?').run(ISO(), userId);
    },

    updateUserPassword(userId, passwordHash) {
      stmt('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
    },

    listUsers() {
      return stmt('SELECT id, email, role, created_at, last_login_at FROM users ORDER BY created_at').all();
    },

    /* -------------------------------- sessions -------------------------------- */
    createSession({ id, userId, tokenHash, expiresAt, userAgent }) {
      const now = ISO();
      stmt(`INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at, user_agent)
            VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, userId, tokenHash, now, expiresAt, now, String(userAgent || '').slice(0, 300));
    },

    findSessionByTokenHash(tokenHash) {
      return stmt(`SELECT s.*, u.email AS user_email, u.role AS user_role
                   FROM sessions s JOIN users u ON u.id = s.user_id
                   WHERE s.token_hash = ?`).get(tokenHash) || null;
    },

    touchSession(sessionId) {
      stmt('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(ISO(), sessionId);
    },

    deleteSession(sessionId) {
      stmt('DELETE FROM sessions WHERE id = ?').run(sessionId);
    },

    deleteSessionsForUser(userId, exceptId = '') {
      stmt('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(userId, exceptId);
    },

    purgeExpiredSessions() {
      const info = stmt('DELETE FROM sessions WHERE expires_at < ?').run(ISO());
      return Number(info.changes || 0);
    },

    /* --------------------------------- cibles --------------------------------- */
    listTargets(userId) {
      return stmt('SELECT * FROM targets WHERE user_id = ? ORDER BY created_at DESC').all(userId).map(publicTarget);
    },

    getTarget(userId, id) {
      return publicTarget(stmt('SELECT * FROM targets WHERE user_id = ? AND id = ?').get(userId, id));
    },

    countTargets(userId) {
      return Number(stmt('SELECT COUNT(*) AS total FROM targets WHERE user_id = ?').get(userId).total);
    },

    createTarget(userId, data) {
      const id = randomUUID();
      const now = ISO();
      stmt(`INSERT INTO targets (id, user_id, pseudo, url, link_label, mode, execution_target,
              duration_days, effective_total, daily_minimum, created_at, updated_at)
            VALUES (:id, :user_id, :pseudo, :url, :link_label, :mode, :execution_target,
              :duration_days, :effective_total, :daily_minimum, :created_at, :updated_at)`).run({
        id, user_id: userId, created_at: now, updated_at: now, ...data,
      });
      return this.getTarget(userId, id);
    },

    updateTarget(userId, id, data) {
      const columns = Object.keys(data);
      if (!columns.length) return this.getTarget(userId, id);
      const assignments = columns.map((column) => `${column} = :${column}`).join(', ');
      stmt(`UPDATE targets SET ${assignments}, updated_at = :updated_at WHERE user_id = :user_id AND id = :id`)
        .run({ ...data, updated_at: ISO(), user_id: userId, id });
      return this.getTarget(userId, id);
    },

    deleteTarget(userId, id) {
      const info = stmt('DELETE FROM targets WHERE user_id = ? AND id = ?').run(userId, id);
      return Number(info.changes || 0) > 0;
    },

    /* --------------------------------- sessions -------------------------------- */
    listRuns(userId, limit = 20) {
      return stmt('SELECT * FROM runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(userId, limit).map(publicRun);
    },

    getRun(userId, id) {
      return publicRun(stmt('SELECT * FROM runs WHERE user_id = ? AND id = ?').get(userId, id));
    },

    /**
     * Session réellement en cours, ou null.
     *
     * Le statut stocké sur `runs` peut mentir : une visite annulée alors
     * qu'aucune autre n'était ouverte laissait la session à `scheduled`, et
     * l'utilisateur se voyait refuser tout nouveau lancement (« une session
     * est déjà en cours ») sans pouvoir rien arrêter — `/api/stop` ne trouvait
     * plus de visite à annuler. La vérité est donc dans `visits` : une session
     * n'est active que s'il reste au moins une visite non terminée.
     */
    activeRun(userId) {
      return publicRun(stmt(`SELECT r.* FROM runs r
        WHERE r.user_id = ? AND r.status IN ('scheduled','running')
          AND EXISTS (
            SELECT 1 FROM visits v WHERE v.run_id = r.id
              AND v.status IN ('pending','running','approval_required')
          )
        ORDER BY r.created_at DESC LIMIT 1`).get(userId));
    },

    /**
     * Ferme les sessions dont plus aucune visite n'est ouverte.
     *
     * Réparateur, pas correcteur : il s'exécute au démarrage et à chaque
     * lancement, pour rattraper aussi les bases déjà bloquées. Une session
     * dont toutes les visites ont été annulées devient `stopped` ; une session
     * dont les visites sont terminées devient `completed`.
     */
    closeOrphanRuns(userId = null) {
      const scope = userId ? 'AND r.user_id = ?' : '';
      const params = userId ? [userId] : [];
      // Base commune : sessions ouvertes, ayant des visites, dont AUCUNE n'est
      // encore ouverte (ni en attente, ni en cours, ni à confirmer).
      // Aucune condition « a des visites » : une session créée mais jamais
      // remplie (cas d'un plantage entre les deux écritures) est justement la
      // plus bloquante de toutes, puisqu'aucun bouton ne peut l'arrêter.
      const orphans = `SELECT r.id FROM runs r
        WHERE r.status IN ('scheduled','running') ${scope}
          AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.run_id = r.id
                          AND v.status IN ('pending','running','approval_required'))`;
      // Toutes annulées → `stopped`. Sinon (des visites ont abouti ou échoué)
      // → `completed`, qui est la lecture juste d'une session terminée.
      const stopped = stmt(`UPDATE runs SET status = 'stopped', finished_at = COALESCE(finished_at, ?)
        WHERE id IN (${orphans}
          AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.run_id = r.id AND v.status IN ('success','failed')))`)
        .run(ISO(), ...params);
      const completed = stmt(`UPDATE runs SET status = 'completed', finished_at = COALESCE(finished_at, ?)
        WHERE id IN (${orphans}
          AND EXISTS (SELECT 1 FROM visits v WHERE v.run_id = r.id AND v.status IN ('success','failed')))`)
        .run(ISO(), ...params);
      return Number(stopped.changes || 0) + Number(completed.changes || 0);
    },

    /**
     * Remplace les visites **jamais commencées** d'une cible par un nouveau
     * plan. Les visites déjà exécutées restent : le journal ne se réécrit pas.
     */
    replacePendingVisits(userId, runId, target, { startAt = Date.now() } = {}) {
      const pending = stmt(`SELECT id FROM visits WHERE run_id = ? AND target_id = ? AND status = 'pending'`)
        .all(runId, target.id).map((row) => row.id);
      if (!pending.length) return 0;
      const times = buildVisitSchedule({
        effectiveTotal: target.effective_total,
        durationDays: target.mode === 'goal' ? 1 : target.duration_days,
        startAt,
      });
      // Les visites supprimées libèrent leur numéro : on réattribue à partir de
      // 0 pour que `visit_number` reste unique par (run, cible).
      db.exec('BEGIN');
      try {
        for (const id of pending) stmt('DELETE FROM visits WHERE id = ?').run(id);
        const insert = stmt(`INSERT INTO visits (id, run_id, user_id, target_id, pseudo_snapshot,
                visit_number, scheduled_at, status)
              VALUES (:id, :run_id, :user_id, :target_id, :pseudo_snapshot, :visit_number, :scheduled_at, 'pending')`);
        // On repart du plus grand numéro jamais utilisé, pas du nombre de
        // visites réussies : une visite échouée ou annulée occupe déjà son
        // numéro, et la contrainte UNIQUE (run, cible, numéro) refuserait
        // l'insertion. Réutiliser un numéro écraserait une ligne du journal.
        const maxUsed = Number(stmt(`SELECT COALESCE(MAX(visit_number), 0) AS top FROM visits
          WHERE run_id = ? AND target_id = ?`).get(runId, target.id)?.top || 0);
        times.forEach((timestamp, index) => insert.run({
          id: randomUUID(),
          run_id: runId,
          user_id: userId,
          target_id: target.id,
          pseudo_snapshot: target.pseudo,
          visit_number: maxUsed + index + 1,
          scheduled_at: new Date(timestamp).toISOString(),
        }));
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return times.length;
    },

    countPendingVisits(runId, targetId) {
      return Number(stmt(`SELECT COUNT(*) AS total FROM visits
        WHERE run_id = ? AND target_id = ? AND status = 'pending'`).get(runId, targetId)?.total || 0);
    },

    createRun(userId, { confirmClicks, targetSnapshot }) {
      const id = randomUUID();
      stmt(`INSERT INTO runs (id, user_id, status, confirm_clicks, target_snapshot, created_at)
            VALUES (?, ?, 'scheduled', ?, ?, ?)`)
        .run(id, userId, confirmClicks ? 1 : 0, JSON.stringify(targetSnapshot), ISO());
      return this.getRun(userId, id);
    },

    /** Passe une visite en cours et marque sa session `running` dans la foulée. */
    markVisitRunningAndRun(visitId) {
      const marked = this.markVisitRunning(visitId);
      if (!marked) return false;
      const row = stmt('SELECT run_id FROM visits WHERE id = ?').get(visitId);
      if (row?.run_id) stmt("UPDATE runs SET status = 'running' WHERE id = ? AND status = 'scheduled'").run(row.run_id);
      return true;
    },

    setRunStatus(runId, status, finishedAt = null) {
      stmt('UPDATE runs SET status = ?, finished_at = ? WHERE id = ?').run(status, finishedAt, runId);
    },

    /* --------------------------------- visites -------------------------------- */
    addVisits(rows) {
      const insert = stmt(`INSERT INTO visits (id, run_id, user_id, target_id, pseudo_snapshot,
              visit_number, scheduled_at, status)
            VALUES (:id, :run_id, :user_id, :target_id, :pseudo_snapshot, :visit_number, :scheduled_at, 'pending')`);
      db.exec('BEGIN');
      try {
        for (const row of rows) insert.run(row);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return rows.length;
    },

    listVisits(userId, { limit = 60, runId = null, status = null } = {}) {
      const filters = ['user_id = :user_id'];
      const params = { user_id: userId, limit };
      if (runId) { filters.push('run_id = :run_id'); params.run_id = runId; }
      if (status) { filters.push('status = :status'); params.status = status; }
      return stmt(`SELECT * FROM visits WHERE ${filters.join(' AND ')}
                   ORDER BY COALESCE(completed_at, started_at, scheduled_at) DESC LIMIT :limit`)
        .all(params).map(publicVisit);
    },

    getVisit(userId, id) {
      return publicVisit(stmt('SELECT * FROM visits WHERE user_id = ? AND id = ?').get(userId, id));
    },

    getVisitById(id) {
      return stmt('SELECT * FROM visits WHERE id = ?').get(id) || null;
    },

    /** Visite due pour un propriétaire : la plus ancienne dont le quota du jour n'est pas atteint. */
    nextDueVisit(userId, nowIso) {
      return stmt(`SELECT * FROM visits
                   WHERE user_id = :user_id AND status = 'pending' AND scheduled_at <= :now
                   ORDER BY scheduled_at ASC LIMIT 1`).get({ user_id: userId, now: nowIso }) || null;
    },

    countPending(userId) {
      return Number(stmt("SELECT COUNT(*) AS total FROM visits WHERE user_id = ? AND status IN ('pending','running','approval_required')")
        .get(userId).total);
    },

    markVisitRunning(visitId) {
      if (!visitId) throw new Error('markVisitRunning : identifiant de visite manquant.');
      const info = stmt(`UPDATE visits SET status = 'running', started_at = ?
                         WHERE id = ? AND status = 'pending'`).run(ISO(), visitId);
      return Number(info.changes || 0) > 0;
    },

    markVisitApproval(visitId, message) {
      stmt(`UPDATE visits SET status = 'approval_required', started_at = NULL, result = ?
            WHERE id = ?`).run(JSON.stringify({ message }), visitId);
    },

    approveVisit(visitId) {
      const info = stmt(`UPDATE visits SET status = 'pending', approved_at = ?, result = '{}'
                         WHERE id = ? AND status = 'approval_required'`).run(ISO(), visitId);
      return Number(info.changes || 0) > 0;
    },

    finishVisit(visitId, status, result) {
      if (!visitId) throw new Error('finishVisit : identifiant de visite manquant.');
      stmt('UPDATE visits SET status = ?, result = ?, completed_at = ? WHERE id = ?')
        .run(status, JSON.stringify(result || {}), ISO(), visitId);
    },

    cancelPendingVisits(userId, runId = null) {
      const sql = runId
        ? "UPDATE visits SET status = 'cancelled', completed_at = ? WHERE user_id = ? AND run_id = ? AND status IN ('pending','approval_required')"
        : "UPDATE visits SET status = 'cancelled', completed_at = ? WHERE user_id = ? AND status IN ('pending','approval_required')";
      const info = runId ? stmt(sql).run(ISO(), userId, runId) : stmt(sql).run(ISO(), userId);
      // On referme tout de suite les sessions vidées : laisser une session
      // « en cours » sans aucune visite à exécuter, c'est exactement le bug
      // qui empêchait de relancer ensuite.
      this.closeOrphanRuns(userId);
      return Number(info.changes || 0);
    },

    resetStaleRunning(maxAgeMinutes = 10) {
      const threshold = new Date(Date.now() - maxAgeMinutes * 60_000).toISOString();
      const message = JSON.stringify({ message: 'Cycle interrompu par un redémarrage du serveur.' });
      return Number(stmt(`UPDATE visits SET status = 'failed', completed_at = ?, result = ?
                 WHERE status = 'running' AND started_at < ?`).run(ISO(), message, threshold).changes || 0);
    },

    /* ------------------------------ journal de clics --------------------------- */
    clicksOnDay(userId, targetId, day) {
      const row = stmt('SELECT clicks FROM daily_clicks WHERE user_id = ? AND target_id = ? AND day = ?')
        .get(userId, targetId, day);
      return Number(row?.clicks || 0);
    },

    addClick(userId, targetId, day, delta = 1) {
      if (!userId || !targetId) throw new Error('addClick : identifiant manquant.');
      stmt(`INSERT INTO daily_clicks (user_id, target_id, day, clicks, updated_at)
            VALUES (:user_id, :target_id, :day, :delta, :updated_at)
            ON CONFLICT (user_id, target_id, day)
            DO UPDATE SET clicks = clicks + :delta, updated_at = :updated_at`)
        .run({ user_id: userId, target_id: targetId, day, delta, updated_at: ISO() });
    },

    clicksBetween(userId, targetId, fromDay, toDay) {
      const row = stmt(`SELECT COALESCE(SUM(clicks), 0) AS total FROM daily_clicks
                        WHERE user_id = ? AND target_id = ? AND day >= ? AND day <= ?`)
        .get(userId, targetId, fromDay, toDay);
      return Number(row?.total || 0);
    },

    /** Total de clics depuis toujours, toutes cibles confondues (base des gains). */
    clicksTotal(userId) {
      const row = stmt('SELECT COALESCE(SUM(clicks), 0) AS total FROM daily_clicks WHERE user_id = ?').get(userId);
      return Number(row?.total || 0);
    },

    dailyClicksForUser(userId, day) {
      const row = stmt('SELECT COALESCE(SUM(clicks), 0) AS total FROM daily_clicks WHERE user_id = ? AND day = ?')
        .get(userId, day);
      return Number(row?.total || 0);
    },

    clicksTotalForTarget(userId, targetId) {
      const row = stmt('SELECT COALESCE(SUM(clicks), 0) AS total FROM daily_clicks WHERE user_id = ? AND target_id = ?')
        .get(userId, targetId);
      return Number(row?.total || 0);
    },

    dailyClicksByTarget(userId, targetId, limitDays = 14) {
      return stmt(`SELECT day, clicks FROM daily_clicks WHERE user_id = ? AND target_id = ?
                   ORDER BY day DESC LIMIT ?`).all(userId, targetId, limitDays);
    },

    pruneClicksBefore(day) {
      const info = stmt('DELETE FROM daily_clicks WHERE day < ?').run(day);
      return Number(info.changes || 0);
    },

    /* --------------------------------- proxys --------------------------------- */
    listProxies(userId) {
      return stmt('SELECT * FROM proxies WHERE user_id = ? ORDER BY created_at, host')
        .all(userId).map(publicProxy);
    },

    getProxy(userId, id) {
      const row = stmt('SELECT * FROM proxies WHERE user_id = ? AND id = ?').get(userId, id);
      return row ? publicProxy(row) : null;
    },

    /* ------------------------------ pont extension ----------------------------- */

    /**
     * Réserve la prochaine visite exécutable pour l'extension.
     *
     * Le `UPDATE ... RETURNING` rend la réservation atomique : deux onglets qui
     * sondent en même temps ne peuvent pas recevoir la même visite.
     */
    claimNextVisit(userId) {
      const events = stmt(`UPDATE visits SET status = 'running', started_at = ?
        WHERE id = (
          SELECT id FROM visits
          WHERE user_id = ? AND status = 'pending' AND scheduled_at <= ?
          ORDER BY scheduled_at ASC LIMIT 1
        )
        RETURNING *`).all(ISO(), userId, ISO());
      const row = events[0];
      if (!row) return null;
      // La session doit refléter qu'un cycle tourne, comme pour le moteur local.
      stmt("UPDATE runs SET status = 'running' WHERE id = ? AND status = 'scheduled'").run(row.run_id);
      return publicVisit(row);
    },

    /** Remet une visite réclamée en attente (annulation ou compte rendu tardif). */
    releaseVisit(visitId) {
      const info = stmt(`UPDATE visits SET status = 'pending', started_at = NULL
        WHERE id = ? AND status = 'running'`).run(visitId);
      return Number(info.changes || 0) > 0;
    },

    /**
     * Remet en attente les visites réclamées depuis trop longtemps.
     *
     * Un onglet fermé pendant un cycle laissait la visite en `running` pour
     * toujours : plus jamais exécutée, et rien ne le signalait.
     */
    releaseStaleClaims(userId, threshold) {
      const info = stmt(`UPDATE visits SET status = 'pending', started_at = NULL
        WHERE user_id = ? AND status = 'running' AND started_at IS NOT NULL AND started_at < ?`)
        .run(userId, threshold);
      return Number(info.changes || 0);
    },

    /**
     * Proxys de l'utilisateur au format d'import commun aux deux moteurs.
     *
     * Le mot de passe est déchiffré à la demande, jamais stocké côté extension.
     */
    bridgeProxyLines(userId) {
      // Sans clé de chiffrement (tests, base isolée), on ne peut rien
      // déchiffrer : renvoyer une liste vide vaut mieux que planter.
      if (!secretKey) return [];
      const rows = stmt('SELECT * FROM proxies WHERE user_id = ? AND enabled = 1 ORDER BY created_at, host').all(userId);
      const lines = [];
      for (const row of rows) {
        try {
          const secret = JSON.parse(decryptSecret(row.secret_box, secretKey));
          const credentials = secret.username || secret.password
            ? `${secret.username || ''}:${secret.password || ''}@`
            : '';
          lines.push(`${row.scheme || 'http'}://${credentials}${row.host}:${row.port}`);
        } catch {
          // Un proxy illisible ne doit pas priver l'utilisateur de tous les
          // autres : on l'ignore silencieusement ici, la liste reste utilisable.
        }
      }
      return lines;
    },

    /** Ligne interne (avec le secret chiffré), jamais exposée telle quelle. */
    getProxyRow(userId, id) {
      return stmt('SELECT * FROM proxies WHERE user_id = ? AND id = ?').get(userId, id) || null;
    },

    countProxies(userId) {
      return Number(stmt('SELECT COUNT(*) AS total FROM proxies WHERE user_id = ?').get(userId).total);
    },

    insertProxies(userId, rows) {
      const insert = stmt(`INSERT INTO proxies (id, user_id, label, scheme, host, port,
              username_masked, secret_box, created_at, usage_key)
            VALUES (:id, :user_id, :label, :scheme, :host, :port,
              :username_masked, :secret_box, :created_at, :usage_key)`);
      const now = ISO();
      db.exec('BEGIN');
      try {
        for (const row of rows) {
          // La clé vient de l'import (elle inclut la session quand l'entrée en
          // porte une). Repli sur hôte seul pour un appelant qui n'en fournit
          // pas : la ligne reste utilisable, elle compte alors comme la
          // passerelle entière.
          const usageKey = row.usage_key
            || `${String(row.scheme || 'http').toLowerCase()}://${String(row.host || '').toLowerCase()}`;
          insert.run({ user_id: userId, created_at: now, label: '', ...row, usage_key: usageKey });
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return rows.length;
    },

    updateProxy(userId, id, data) {
      const columns = Object.keys(data);
      if (!columns.length) return this.getProxy(userId, id);
      const assignments = columns.map((column) => `${column} = :${column}`).join(', ');
      stmt(`UPDATE proxies SET ${assignments} WHERE user_id = :user_id AND id = :id`)
        .run({ ...data, user_id: userId, id });
      return this.getProxy(userId, id);
    },

    deleteProxy(userId, id) {
      return Number(stmt('DELETE FROM proxies WHERE user_id = ? AND id = ?').run(userId, id).changes || 0) > 0;
    },

    deleteDisabledProxies(userId) {
      return Number(stmt('DELETE FROM proxies WHERE user_id = ? AND enabled = 0').run(userId).changes || 0);
    },

    /**
     * Vide la liste. La liste de proxys est un import unique et remplaçable :
     * coller une nouvelle liste doit pouvoir repartir de zéro en une action,
     * sans effacer un par un des dizaines de proxys.
     */
    deleteAllProxies(userId) {
      const info = stmt('DELETE FROM proxies WHERE user_id = ?').run(userId);
      // Le curseur de rotation pointerait dans le vide : on le remet à zéro,
      // en conservant les préférences (rotation, seuil de désactivation).
      stmt('UPDATE proxy_state SET cursor = 0, last_proxy_id = NULL WHERE user_id = ?').run(userId);
      return Number(info.changes || 0);
    },

    getProxyState(userId) {
      const row = stmt('SELECT * FROM proxy_state WHERE user_id = ?').get(userId);
      if (row) {
        return {
          enabled: Boolean(row.enabled),
          rotation: row.rotation === 'random' ? 'random' : 'order',
          cursor: Number(row.cursor || 0),
          disableAfter: Number(row.disable_after || 3),
          lastProxyId: row.last_proxy_id || null,
          passes: Number(row.passes || 0),
        };
      }
      return { enabled: false, rotation: 'order', cursor: 0, disableAfter: 3, lastProxyId: null, passes: 0 };
    },

    saveProxyState(userId, patch) {
      const current = this.getProxyState(userId);
      const next = { ...current, ...patch };
      stmt(`INSERT INTO proxy_state (user_id, enabled, rotation, cursor, disable_after, last_proxy_id, passes, updated_at)
            VALUES (:user_id, :enabled, :rotation, :cursor, :disable_after, :last_proxy_id, :passes, :updated_at)
            ON CONFLICT (user_id) DO UPDATE SET
              enabled = excluded.enabled, rotation = excluded.rotation, cursor = excluded.cursor,
              disable_after = excluded.disable_after, last_proxy_id = excluded.last_proxy_id,
              passes = excluded.passes, updated_at = excluded.updated_at`)
        .run({
          user_id: userId,
          enabled: next.enabled ? 1 : 0,
          rotation: next.rotation === 'random' ? 'random' : 'order',
          cursor: Math.max(0, Math.floor(Number(next.cursor) || 0)),
          last_proxy_id: next.lastProxyId ? String(next.lastProxyId) : null,
          disable_after: Math.min(20, Math.max(1, Math.floor(Number(next.disableAfter) || 3))),
          passes: Math.max(0, Math.floor(Number(next.passes) || 0)),
          updated_at: ISO(),
        });
      return this.getProxyState(userId);
    },

    /** Enregistre la nature de l'IP de sortie d'un proxy (après un test). */
    setProxyIpInfo(userId, proxyId, { ipKind = null, asn = null, org = null } = {}) {
      stmt(`UPDATE proxies SET ip_kind = :ip_kind, asn = :asn, org = :org, ip_checked_at = :now
            WHERE user_id = :user_id AND id = :id`).run({
        ip_kind: ipKind, asn: asn === null ? null : Number(asn), org: org || null,
        now: ISO(), user_id: userId, id: proxyId,
      });
      return this.getProxy(userId, proxyId);
    },

    /* ------------------------ sessions par cible --------------------------- */

    getTargetSession(userId, targetId) {
      const row = stmt('SELECT * FROM target_sessions WHERE user_id = ? AND target_id = ?').get(userId, targetId);
      if (!row) return null;
      try {
        return { storage: JSON.parse(row.storage), cookieCount: Number(row.cookie_count || 0), updatedAt: row.updated_at };
      } catch { return null; }
    },

    saveTargetSession(userId, targetId, storage, cookieCount = 0) {
      stmt(`INSERT INTO target_sessions (target_id, user_id, storage, cookie_count, updated_at)
            VALUES (:target_id, :user_id, :storage, :cookie_count, :updated_at)
            ON CONFLICT (target_id) DO UPDATE SET
              storage = excluded.storage, cookie_count = excluded.cookie_count, updated_at = excluded.updated_at`)
        .run({ target_id: targetId, user_id: userId, storage: JSON.stringify(storage), cookie_count: cookieCount, updated_at: ISO() });
    },

    deleteTargetSession(userId, targetId) {
      const info = stmt('DELETE FROM target_sessions WHERE user_id = ? AND target_id = ?').run(userId, targetId);
      return Number(info.changes || 0);
    },

    listTargetSessions(userId) {
      return stmt('SELECT target_id, cookie_count, updated_at FROM target_sessions WHERE user_id = ?').all(userId)
        .map((row) => ({ targetId: row.target_id, cookieCount: Number(row.cookie_count || 0), updatedAt: row.updated_at }));
    },

    /** Cycles servis, par passerelle (scheme://host), pour la rotation équitable. */
    getProxyUsage(userId) {
      const rows = stmt('SELECT usage_key, cycles FROM proxy_usage WHERE user_id = ?').all(userId);
      return Object.fromEntries(rows.map((row) => [row.usage_key, Number(row.cycles || 0)]));
    },

    /**
     * Enregistre l'usage d'une passerelle. Séparé de `recordProxyOutcome` :
     * l'usage décrit ce qui a été *tenté*, pas ce qui a réussi. Un cycle
     * bloqué par le site a bien consommé cette passerelle.
     */
    recordProxyUsage(userId, usageKey) {
      const key = String(usageKey || '').trim();
      if (!key) return null;
      const now = ISO();
      stmt(`INSERT INTO proxy_usage (user_id, usage_key, cycles, last_used_at)
            VALUES (:user_id, :usage_key, 1, :now)
            ON CONFLICT (user_id, usage_key) DO UPDATE SET
              cycles = cycles + 1, last_used_at = :now`)
        .run({ user_id: userId, usage_key: key, now });
      return this.getProxyUsage(userId)[key] || 0;
    },

    /** Mémorise la session figée utilisée au dernier cycle sur ce proxy. */
    setProxySession(proxyId, sessionId) {
      if (!proxyId) return;
      stmt('UPDATE proxies SET last_session = :session WHERE id = :id')
        .run({ id: proxyId, session: sessionId ? String(sessionId).slice(0, 64) : null });
    },

    recordProxyOutcome(proxyId, { success, error = null, disableAfter = 3 }) {
      const row = stmt('SELECT * FROM proxies WHERE id = ?').get(proxyId);
      if (!row) return null;
      const consecutive = success ? 0 : Number(row.consecutive_failures || 0) + 1;
      // Un proxy qui échoue plusieurs fois de suite est écarté automatiquement.
      const disable = Boolean(!success && consecutive >= disableAfter);
      stmt(`UPDATE proxies SET cycles = cycles + 1,
              successes = successes + :ok, failures = failures + :ko,
              consecutive_failures = :consecutive, last_error = :last_error,
              last_used_at = :now, enabled = :enabled
            WHERE id = :id`).run({
        ok: success ? 1 : 0,
        ko: success ? 0 : 1,
        consecutive,
        last_error: error ? String(error).slice(0, 160) : null,
        now: ISO(),
        enabled: disable ? 0 : row.enabled,
        id: proxyId,
      });
      return { disabled: disable, consecutive };
    },

    /* ----------------------------- maintenance -------------------------------- */
    stats(userId) {
      const visits = stmt(`SELECT status, COUNT(*) AS total FROM visits WHERE user_id = ? GROUP BY status`).all(userId);
      const counts = Object.fromEntries(visits.map((row) => [row.status, Number(row.total)]));
      return {
        targets: this.countTargets(userId),
        pending: this.countPending(userId),
        visits: counts,
      };
    },

    assertOwned(targetId, userId) {
      const row = stmt('SELECT id FROM targets WHERE id = ? AND user_id = ?').get(targetId, userId);
      if (!row) throw new HttpError(404, 'Cible introuvable.');
    },
  };
}
