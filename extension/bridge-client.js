/**
 * Client du pont vers le serveur InstaVA.
 *
 * Pourquoi ce fichier existe : l'extension cliquait avec ses propres cibles
 * locales, le serveur avec sa base. Lancer depuis l'interface web ne donnait
 * donc **rien à faire à l'extension** — elle n'était pas au courant. Ce client
 * fait de l'extension un exécutant : elle réclame la visite suivante au
 * serveur, la fait depuis son Chrome, puis rend compte.
 *
 * Script classique (IIFE + globalThis), comme `traffic.js` : le panneau le
 * charge par une balise `<script src>` et la CSP de l'extension n'autorise que
 * `'self'`. Aucun appel réseau ici : ce module ne fait que parler au serveur
 * via l'API `chrome` fournie, ce qui le rend testable sous Node.
 */
(function attachBridgeClient(global) {
  "use strict";

  const STORAGE_BRIDGE_KEY = "bridgeSettings";

  /** Délai entre deux sondages quand rien n'est planifié. */
  const DEFAULT_POLL_MS = 2000;
  /** Délai après une erreur réseau : on ne martèle pas un serveur éteint. */
  const DEFAULT_ERROR_BACKOFF_MS = 5000;

  function normalizeServerUrl(value) {
    const raw = String(value == null ? "" : value).trim();
    if (!raw) return "";
    // Un protocole explicite qui n'est ni http ni https est refusé AVANT tout
    // ajout : « ftp://exemple.fr » devenait sinon « http://ftp » — une adresse
    // valide en apparence, mais qui ne pointe nulle part.
    const explicitScheme = raw.match(/^([a-z][a-z0-9+.-]*):\/\//i);
    if (explicitScheme && !/^https?$/i.test(explicitScheme[1])) return "";
    // On accepte « 69.10.53.68:8080 » comme « http://69.10.53.68:8080 » :
    // exiger le protocole est une source d'erreur sur un clavier de téléphone.
    const withScheme = explicitScheme ? raw : `http://${raw}`;
    try {
      const url = new URL(withScheme);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      // Le chemin est ignoré : l'API est toujours à la racine du serveur.
      return `${url.protocol}//${url.host}`;
    } catch {
      return "";
    }
  }

  /** Erreur réseau ou HTTP, avec le message que l'utilisateur doit lire. */
  function describeError(error) {
    const message = String(error && error.message ? error.message : error || "");
    if (/failed to fetch|networkerror|load failed/i.test(message)) {
      return "Serveur injoignable. Vérifie l’adresse et que le bot tourne.";
    }
    if (/401|non authentifi|connecte-toi/i.test(message)) {
      return "Session expirée : reconnecte-toi au serveur.";
    }
    return message || "Erreur inconnue.";
  }

  /**
   * Crée un client lié à un serveur et un jeton.
   *
   * `fetchImpl` est injectable : c'est ce qui permet de tester tout le
   * protocole (en-têtes, corps, erreurs) sans réseau.
   */
  function createBridgeClient({ serverUrl, token, fetchImpl, pollMs = DEFAULT_POLL_MS, errorBackoffMs = DEFAULT_ERROR_BACKOFF_MS } = {}) {
    const base = normalizeServerUrl(serverUrl);
    let authToken = String(token || "");

    async function request(path, body) {
      if (!base) throw new Error("Adresse du serveur invalide.");
      if (!authToken) throw new Error("Aucun jeton : connecte-toi d’abord au serveur.");
      const doFetch = fetchImpl || global.fetch;
      if (typeof doFetch !== "function") throw new Error("fetch est indisponible dans l’extension.");
      let response;
      try {
        response = await doFetch(`${base}${path}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            // Le cookie de session est `HttpOnly` : une extension ne peut pas
            // le lire. C'est ce jeton, obtenu à la connexion, qui fait foi.
            authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(body || {}),
        });
      } catch (error) {
        throw new Error(describeError(error));
      }
      const text = await response.text().catch(() => "");
      let payload = null;
      if (text) {
        try { payload = JSON.parse(text); } catch { payload = null; }
      }
      if (!response.ok) {
        const message = (payload && payload.error) || `Erreur ${response.status}.`;
        throw new Error(describeError(message));
      }
      return payload || {};
    }

    return {
      serverUrl: base,
      get token() { return authToken; },
      setToken(value) { authToken = String(value || ""); },
      pollMs,
      errorBackoffMs,

      /** Réclame la visite suivante. Renvoie `{ work: null }` s'il n'y a rien. */
      async next() {
        const payload = await request("/api/bridge/next", {});
        return { work: payload.work || null, retryAfterMs: Number(payload.retryAfterMs) || pollMs };
      },

      /** Rend compte d'une visite : `success`, `failed` ou `cancelled`. */
      async report({ visitId, status, message = "", clickLabel = "", proxyId = null }) {
        return request("/api/bridge/report", { visitId, status, message, clickLabel, proxyId });
      },

      /** Vérifie que le serveur répond et que le jeton est encore valide. */
      async ping() {
        return request("/api/bridge/next", {});
      },
    };
  }

  /**
   * Traduit un proxy au format d'import du serveur
   * (`http://user:pass@host:port`) vers l'objet attendu par le panneau.
   * Renvoie `null` si la ligne est inutilisable : une entrée cassée ne doit
   * pas empêcher d'utiliser les autres.
   */
  function parseServerProxyLine(line) {
    const raw = String(line || "").trim();
    if (!raw) return null;
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`);
      const scheme = String(url.protocol || "").replace(":", "") || "http";
      const port = Number(url.port) || (scheme === "socks5" || scheme === "socks5h" ? 1080 : 8000);
      const username = decodeURIComponent(url.username || "");
      const password = decodeURIComponent(url.password || "");
      if (!url.hostname) return null;
      return { scheme, host: url.hostname, port, username, password };
    } catch {
      return null;
    }
  }

  global.InstaVABridge = {
    STORAGE_BRIDGE_KEY,
    DEFAULT_POLL_MS,
    DEFAULT_ERROR_BACKOFF_MS,
    normalizeServerUrl,
    describeError,
    createBridgeClient,
    parseServerProxyLine,
  };

  // Compatibilité avec les tests Node, qui chargent ce fichier par `require`.
  if (typeof module !== "undefined" && module.exports) module.exports = global.InstaVABridge;
})(typeof globalThis !== "undefined" ? globalThis : this);
