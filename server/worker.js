import { randomUUID } from 'node:crypto';
import { dayKeyIn } from './time.js';
import { ChallengeError } from './browser.js';
import { randomSessionId } from './proxies.js';
import '../extension/bot-utils.js';

// Mêmes règles de session que l'extension et l'API : une seule définition.
const utils = globalThis.InstaVAUtils;

const LAUNCH_ERROR_RE = /Executable doesn\u2019t exist|Executable doesn't exist|Failed to launch|browserType\.launch/i;

/**
 * Traduit les erreurs techniques en messages actionnables depuis un téléphone,
 * sans exposer de chemins internes ni de détails du serveur.
 */
export function friendlyCycleError(error) {
  const raw = String(error?.message || 'Échec du cycle.');
  if (error instanceof ChallengeError || error?.name === 'ChallengeError') {
    const status = error.httpStatus ? ` (HTTP ${error.httpStatus})` : '';
    // Blocage pare-feu (erreur 1020) : ce n'est pas un challenge à franchir, la
    // décision est déjà prise. Le conseil « réessaie avec un proxy » serait faux.
    if (error.challenge === 'blocked') {
      return `Le site refuse purement et simplement cette connexion${status} : `
        + 'page Cloudflare « Sorry, you have been blocked », erreur 1020. '
        + 'Ce n’est pas une vérification en cours : rien ne se débloquera en attendant. '
        + 'Les proxies datacenter importés sont dans la même situation que le VPS. '
        + 'Un proxy résidentiel est la seule marge de manœuvre, et certains sites restent inaccessibles malgré cela.';
    }
    return `Le site affiche une page de vérification Cloudflare${status} au lieu de la page réelle : `
      + 'il bloque le navigateur du VPS. Essaie avec un proxy résidentiel Webshare, '
      + 'ou depuis une IP moins exposée.';
  }
  if (LAUNCH_ERROR_RE.test(raw)) {
    return 'Chromium n’est pas installé ou ne démarre pas sur le VPS. Lancez « npx playwright install --with-deps chromium » (ou reconstruisez l’image Docker).';
  }
  if (/Timeout .*exceeded|Timeout \d+ms exceeded|net::ERR|NS_ERROR/i.test(raw)) {
    return 'La page n’a pas répondu à temps. Vérifiez l’URL, le proxy, ou augmentez INSTAVA_NAVIGATION_TIMEOUT_MS.';
  }
  if (/Target page, context or browser has been closed/i.test(raw)) {
    return 'Le navigateur a été fermé pendant le cycle. Le prochain essai reprendra normalement.';
  }
  // Un message métier (libellé introuvable, ambigu…) est déjà rédigé pour l’utilisateur.
  return raw.replace(/https?:\/\/[^\s]+/gi, '[URL]').slice(0, 240);
}

/**
 * Boucle d'exécution du bot.
 *
 * Toutes les `tickMs`, elle demande au planificateur la prochaine visite
 * exécutable de chaque propriétaire, puis lance au plus `maxConcurrentCycles`
 * cycles en parallèle. Un seul navigateur est réutilisé pour tous les cycles :
 * chaque cycle ouvre son contexte (proxy, viewport) et le referme.
 */
export function createWorker({
  store,
  config,
  scheduler,
  openBrowser,
  runCycle,
  decryptProxy,
  onProxyOutcome = () => {},
  logger = console,
  onChange = () => {},
  // Quand l'extension Chrome fait le travail, le moteur local ne doit PAS
  // réclamer de visites : sans Chromium sur le VPS, il les marquerait toutes
  // en échec et les consommerait avant que l'extension puisse les prendre.
  delegateToExtension = false,
}) {
  let starting = false;
  let running = false;
  let timer = null;
  let browserPromise = null;
  const active = new Map();
  let iterations = 0;
  // Compteur de « la fenêtre est tombée » : visible dans l'interface, et utile
  // pour distinguer un incident isolé d'un Chromium qui meurt en boucle.
  const stats = { restarts: 0, failedVisits: 0, blockedVisits: 0 };

  async function launchBrowser() {
    const instance = await openBrowser({ chromiumPath: config.chromiumPath, headless: config.headless });
    // Si le moteur meurt en cours de route, la promesse en cache devient un
    // mensonge : on la jette pour que le prochain cycle en relance un neuf.
    try {
      instance.on?.('disconnected', () => {
        browserPromise = null;
        if (running) logger.warn('■ Chromium s’est fermé : il sera relancé au prochain cycle.');
      });
    } catch { /* certaines implémentations de test n'émettent pas d'événement */ }
    return instance;
  }

  async function getBrowser() {
    if (!browserPromise) {
      browserPromise = launchBrowser().catch((error) => {
        browserPromise = null;
        throw error;
      });
    }
    return browserPromise;
  }

  /**
   * Vérifie que le navigateur répond encore ; sinon on repart sur un neuf.
   * Appelé avant chaque cycle : une fenêtre morte ne doit jamais faire échouer
   * une visite, elle doit seulement être remplacée.
   */
  async function ensureBrowser() {
    const instance = await getBrowser();
    let alive = true;
    try { alive = typeof instance.isConnected === 'function' ? instance.isConnected() : true; } catch { alive = false; }
    if (alive) return instance;
    browserPromise = null;
    await instance.close?.().catch(() => {});
    logger.warn('■ Navigateur injoignable : relance.');
    return getBrowser();
  }

  function refreshRunStatus(runId) {
    const counts = store.raw.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('pending','running','approval_required') THEN 1 ELSE 0 END), 0) AS open,
        COALESCE(SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END), 0) AS live,
        COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled,
        COUNT(*) AS total
      FROM visits WHERE run_id = ?`).get(runId);
    const open = Number(counts?.open || 0);
    const total = Number(counts?.total || 0);
    const cancelled = Number(counts?.cancelled || 0);
    let status = 'completed';
    if (open > 0) status = Number(counts?.live || 0) > 0 ? 'running' : 'scheduled';
    else if (total > 0 && cancelled === total) status = 'stopped';
    store.setRunStatus(runId, status, open > 0 ? null : new Date().toISOString());
    onChange({ runId, status });
  }

  async function execute(visit) {
    const target = store.raw.prepare('SELECT * FROM targets WHERE id = ?').get(visit.target_id);
    const run = store.raw.prepare('SELECT * FROM runs WHERE id = ?').get(visit.run_id);
    if (!target || !run) {
      store.finishVisit(visit.id, 'failed', { message: 'La cible ou la session n’existe plus.' });
      scheduler.markCycleDone(visit.target_id);
      refreshRunStatus(visit.run_id);
      return;
    }

    const sensitive = isSensitiveLabel(target.link_label);
    if ((run.confirm_clicks || sensitive) && !visit.approved_at) {
      const message = run.confirm_clicks
        ? 'Une confirmation est requise avant ce clic depuis votre téléphone.'
        : `Le libellé « ${String(target.link_label).slice(0, 100)} » peut déclencher une action sensible. Confirmez avant le clic.`;
      store.markVisitApproval(visit.id, message);
      refreshRunStatus(visit.run_id);
      return;
    }

    // Proxy du cycle : rotation sur la liste activée (aucun si désactivée).
    // `baseProxy` garde les identifiants sans session : chaque nouvelle
    // tentative repart d'une IP fraîche de la même passerelle, plutôt que de
    // consommer une autre entrée de la liste pour la même visite.
    let proxy = null;
    let proxyId = null;
    let baseProxy = null;
    let session = null;
    try {
      const picked = decryptProxy(visit.user_id);
      if (picked && picked.proxy) {
        proxy = picked.proxy;
        proxyId = picked.id;
        baseProxy = picked.baseProxy || picked.proxy;
        session = picked.session || null;
      }
    } catch (error) { logger.warn(`Proxy ignoré pour ${target.pseudo} : ${error.message}`); }

    // Une session figée par exécution : c'est ce qui garantit que la visite
    // entière sort par une seule IP au lieu d'en changer à chaque requête.
    if (session?.specialized) {
      logger.info(`⏸ ${target.pseudo} — ${session.reason}.`);
    }

    // Cookies de la visite précédente sur cette cible : on revient comme un
    // visiteur déjà venu, pas comme un nouveau à chaque fois (règle 5).
    const previousSession = store.getTargetSession?.(visit.user_id, target.id) || null;
    const storageState = previousSession?.storage || null;
    const keepSession = (state) => {
      try {
        const cookies = Array.isArray(state?.cookies) ? state.cookies : [];
        // On ne conserve que les cookies du site visé : garder ceux de tiers
        // n'apporte rien et élargit inutilement ce qui est stocké.
        const siteHost = (() => { try { return new URL(target.url).hostname; } catch { return ''; } })();
        const relevant = cookies.filter((cookie) => {
          const domain = String(cookie.domain || '').replace(/^\./, '');
          return siteHost && (siteHost === domain || siteHost.endsWith(`.${domain}`));
        });
        if (!relevant.length) return;
        store.saveTargetSession?.(visit.user_id, target.id, { cookies: relevant, origins: [] }, relevant.length);
      } catch (error) { logger.warn(`Session non conservée pour ${target.pseudo} : ${error.message}`); }
    };

    try {
      const browser = await ensureBrowser();
      // Toutes les tentatives sont faites : un blocage n'arrête plus la série.
      // On essaie successivement des IP distinctes (nombre fixé par
      // INSTAVA_PROXY_ATTEMPTS), chacune avec les cookies de la cible.
      const maxAttempts = Math.max(1, Number(config.proxyAttempts ?? 3) || 1);
      const triedProxies = new Set(proxyId ? [proxyId] : []);
      let result = null;
      let lastError = null;

      for (let index = 0; index < maxAttempts; index += 1) {
        if (index > 0) {
          // Nouvelle tentative = nouvelle IP. On change d'abord de passerelle
          // (c'est la seule façon d'avoir une IP réellement différente), puis
          // on demande une session neuve pour que la tentative entière reste
          // sur cette IP au lieu d'en changer à chaque requête.
          let next = null;
          try {
            for (let draw = 0; draw < 8 && !next; draw += 1) {
              const candidate = decryptProxy(visit.user_id);
              if (!candidate?.proxy) break;
              if (!triedProxies.has(candidate.id) || draw === 7) next = candidate;
            }
          } catch { next = null; }
          if (next?.proxy) {
            proxy = next.proxy;
            proxyId = next.id;
            baseProxy = next.baseProxy || next.proxy;
            session = next.session || null;
            triedProxies.add(proxyId);
            logger.info(`↻ ${target.pseudo} — tentative ${index + 1}/${maxAttempts} via ${proxy.host}:${proxy.port}${session?.id ? ` (session ${session.id})` : ''}.`);
          } else if (baseProxy) {
            // Liste épuisée : on garde la même passerelle mais on renouvelle la
            // session, ce qui rend une autre adresse du même fournisseur.
            const refreshed = utils.buildProxySession(baseProxy, `r${index}${randomSessionId()}`, { durationMinutes: 5 });
            proxy = refreshed.proxy;
            session = { id: refreshed.sessionId, specialized: refreshed.specialized, reason: refreshed.reason };
            store.setProxySession?.(proxyId, refreshed.sessionId);
            logger.info(`↻ ${target.pseudo} — tentative ${index + 1}/${maxAttempts} via ${proxy.host}:${proxy.port}, IP renouvelée (session ${refreshed.sessionId}).`);
          }
        }

        try {
          result = await runCycle({
            browser,
            url: target.url,
            linkLabel: target.link_label,
            proxy,
            navigationTimeout: config.navigationTimeoutMs,
            challengeWaitMs: config.challengeWaitMs,
            storageState,
            onStorageState: keepSession,
          });
          if (proxyId) onProxyOutcome(proxyId, visit.user_id, { success: true });
          break;
        } catch (error) {
          lastError = error;
          const challenge = error instanceof ChallengeError || error?.name === 'ChallengeError';
          const hardBlock = challenge && error.challenge === 'blocked';
          // Un refus global (1020) ne dit rien de la qualité du proxy : le site
          // refuse l'accès en bloc. Un challenge, lui, est imputable à l'IP.
          if (proxyId && challenge && !hardBlock) {
            onProxyOutcome(proxyId, visit.user_id, { success: false, error: 'Bloqué par Cloudflare' });
          }
          // Une page de vérification doit avoir le temps de se débloquer : c'est
          // un aller-retour facturé au temps du cycle, pas un motif d'arrêt.
          if (!challenge) throw error;
          logger.warn(`✗ ${target.pseudo} — tentative ${index + 1}/${maxAttempts} : ${friendlyCycleError(error)}`);
        }
      }

      if (!result) throw lastError || new Error('Aucune tentative n’a abouti.');

      store.finishVisit(visit.id, 'success', result);
      // Le clic réussi alimente le journal quotidien (quota de 100 clics/jour).
      store.addClick(visit.user_id, target.id, dayKeyIn(config.timeZone), 1);
      // L'IP de sortie est journalisée : c'est la preuve visible que le proxy
      // choisi sert vraiment, et non l'IP du VPS.
      const via = proxy ? `via ${proxy.host}${result.exit_ip ? ` (IP ${result.exit_ip})` : ''}` : 'en direct (IP du VPS)';
      logger.info(`✓ ${target.pseudo} — ${result.click_kind} « ${result.click_label} » → ${String(result.final_url).slice(0, 90)} · ${via}`);
    } catch (error) {
      const message = friendlyCycleError(error);
      stats.failedVisits += 1;
      const crashed = /Target page, context or browser has been closed|Target closed|Browser closed/i.test(String(error?.message || ''));
      if (crashed) {
        // La fenêtre est tombée : on la jette et on continue. Le prochain cycle
        // en relancera une ; cette visite-ci est simplement rejouée par le
        // calendrier comme un échec ordinaire.
        stats.restarts += 1;
        browserPromise = null;
      }
      if (error instanceof ChallengeError || error?.name === 'ChallengeError') stats.blockedVisits += 1;
      store.finishVisit(visit.id, 'failed', { message });
      logger.warn(`✗ ${target.pseudo} — ${message}`);

      // Plus d'arrêt de série : un refus du site est consigné visite par visite
      // et la suite continue. Seul le compte rendu le signale.
      // Seules les erreurs réseau/anti-bot sont imputées au proxy ; une erreur
      // de sélection (libellé introuvable) ou un refus global du site (1020)
      // ne disent rien de sa qualité.
      const siteRefused = error instanceof ChallengeError || error?.name === 'ChallengeError'
        ? error.challenge === 'blocked'
        : false;
      if (proxyId && !siteRefused && !/Aucun lien|Plusieurs éléments|page a changé/i.test(message)) {
        onProxyOutcome(proxyId, visit.user_id, { success: false, error: message });
      }
      if (LAUNCH_ERROR_RE.test(message)) {
        const instance = await browserPromise?.catch(() => null);
        if (instance) await instance.close().catch(() => {});
        browserPromise = null;
      }
    } finally {
      // Le délai de 5 minutes s'applique même après un échec : pas de rafale.
      scheduler.markCycleDone(visit.target_id);
      refreshRunStatus(visit.run_id);
      onChange({ visitId: visit.id, status: 'done' });
    }
  }

  async function tick() {
    iterations += 1;
    if (iterations % 120 === 1) {
      const purged = store.purgeExpiredSessions();
      const limit = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      store.pruneClicksBefore(limit);
      if (purged) logger.info(`Sessions expirées supprimées : ${purged}`);
    }
    // Rien à faire ici : c'est l'extension qui exécute, via /api/bridge/next.
    if (delegateToExtension) return;
    const slots = config.maxConcurrentCycles - active.size;
    if (slots <= 0) return;
    let launched = 0;
    for (const userId of scheduler.ownersWithWork()) {
      if (launched >= slots) break;
      const visit = scheduler.nextRunnable(userId);
      if (!visit) continue;
      if (!store.markVisitRunning(visit.id)) continue;
      const jobId = randomUUID();
      active.set(jobId, visit.id);
      launched += 1;
      execute(visit)
        .catch((error) => logger.error('cycle échoué', error?.message))
        .finally(() => {
          active.delete(jobId);
          onChange({ type: 'free' });
          // Une place s'est libérée : on relance tout de suite au lieu
          // d'attendre le prochain tick. C'est ce qui fait la différence entre
          // une série qui avance au rythme des cycles et une qui avance au
          // rythme du minuteur (5 s d'attente par visite auparavant).
          if (running) setImmediate(() => { tick().catch((error) => logger.error('tick échoué', error?.message)); });
        });
    }
  }

  async function loop() {
    if (!running) return;
    try { await tick(); }
    catch (error) {
      // Rien n'arrête la boucle : une erreur du planificateur ou de la base est
      // consignée, puis le minuteur repart au tour suivant.
      logger.error('tick échoué', error?.message || error);
    }
    if (running) timer = setTimeout(loop, config.tickMs);
  }

  return {
    start() {
      if (starting || running) return;
      starting = true;
      running = true;
      loop().finally(() => { starting = false; });
      logger.info(`Bot démarré : ${config.maxConcurrentCycles} cycle(s) en parallèle, minimum 100 clics/jour par cible.`);
    },
    async stop() {
      running = false;
      if (timer) clearTimeout(timer);
      timer = null;
      const instance = await browserPromise?.catch(() => null);
      browserPromise = null;
      if (instance) await instance.close().catch(() => {});
    },
    /** Réveille la boucle tout de suite (confirmation, nouveau lancement). */
    wake() {
      if (!running) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(loop, 250);
    },
    get activeCount() { return active.size; },
    get isRunning() { return running; },
    get stats() {
      return { ...stats, active: active.size, browserAlive: Boolean(browserPromise), delegateToExtension };
    },
    refreshRunStatus,
    approve(userId, visitId) {
      const visit = store.getVisit(userId, visitId);
      if (!visit) return null;
      if (visit.status !== 'approval_required') return visit;
      store.approveVisit(visitId);
      refreshRunStatus(visit.run_id);
      this.wake();
      return store.getVisit(userId, visitId);
    },
  };
}

const SENSITIVE_PATTERNS = [
  /\b(?:login|log in|sign in|connexion|se connecter|connecter|s?identifier)\b/,
  /\b(?:sign up|register|inscription|creer un compte|ouvrir un compte)\b/,
  /\b(?:buy|purchase|checkout|payer|paiement|commander|acheter|subscribe|abonnement)\b/,
  /\b(?:delete|supprimer|desactiver|logout|deconnexion|log out)\b/,
  /\b(?:confirm|confirmer|valider|submit|envoyer|send|continuer|publish|publier|post|poster|follow|suivre|like|aimer|comment|commenter)\b/,
  /\b(?:password|mot de passe|otp|code|verification|verify|2fa|authentification)\b/,
];

/** Mêmes libellés sensibles que l'extension (valeurs normalisées, sans accents). */
export function isSensitiveLabel(label) {
  const normalized = String(label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(normalized));
}
