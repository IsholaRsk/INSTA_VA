import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Le client du pont, chargé comme dans le panneau : script classique, IIFE,
 * API posée sur `globalThis`. On ne l'importe pas en ESM : ce serait tester un
 * fichier que le navigateur ne chargerait jamais ainsi.
 */
const root = path.resolve(import.meta.dirname, '..');
const source = readFileSync(path.join(root, 'extension/bridge-client.js'), 'utf8');

function load() {
  const sandbox = {};
  // eslint-disable-next-line no-new-func
  new Function('globalThis', source)(sandbox);
  return sandbox.InstaVABridge;
}

const bridge = load();

test('adresse du serveur : tolère une IP nue, refuse le reste', () => {
  assert.equal(bridge.normalizeServerUrl('69.10.53.68:8080'), 'http://69.10.53.68:8080');
  assert.equal(bridge.normalizeServerUrl('  https://bot.exemple.fr/  '), 'https://bot.exemple.fr');
  assert.equal(bridge.normalizeServerUrl('http://127.0.0.1:8080/app'), 'http://127.0.0.1:8080');
  assert.equal(bridge.normalizeServerUrl(''), '');
  assert.equal(bridge.normalizeServerUrl('pas une url'), '');
  // Un protocole non HTTP est refusé : le panneau ne doit pas tenter n'importe quoi.
  assert.equal(bridge.normalizeServerUrl('ftp://exemple.fr'), '');
});

test('les erreurs réseau sont traduites en français', () => {
  assert.match(bridge.describeError(new Error('Failed to fetch')), /injoignable/);
  assert.match(bridge.describeError(new Error('NetworkError when attempting')), /injoignable/);
  assert.match(bridge.describeError('401 non authentifié'), /reconnecte-toi/i);
  assert.equal(bridge.describeError(new Error('Erreur 500.')), 'Erreur 500.');
});

test('chaque requête porte le jeton en en-tête, jamais le mot de passe', async () => {
  const calls = [];
  const client = bridge.createBridgeClient({
    serverUrl: 'http://10.0.0.1:8080',
    token: 'jeton-de-test-0123456789',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, text: async () => JSON.stringify({ work: null, retryAfterMs: 1500 }) };
    },
  });
  const result = await client.next();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://10.0.0.1:8080/api/bridge/next');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.authorization, 'Bearer jeton-de-test-0123456789');
  // Le jeton est envoyé à chaque requête ; aucun mot de passe n'est stocké.
  assert.equal(result.work, null);
  assert.equal(result.retryAfterMs, 1500);
});

test('sans jeton, rien n’est envoyé et l’erreur le dit', async () => {
  let called = false;
  const client = bridge.createBridgeClient({
    serverUrl: 'http://10.0.0.1:8080',
    token: '',
    fetchImpl: async () => { called = true; return { ok: true, text: async () => '{}' }; },
  });
  await assert.rejects(() => client.next(), /jeton|connecte/i);
  assert.equal(called, false, 'aucune requête ne doit partir sans jeton');
});

test('une réponse HTTP en erreur remonte le message du serveur', async () => {
  const client = bridge.createBridgeClient({
    serverUrl: 'http://10.0.0.1:8080',
    token: 'x',
    fetchImpl: async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: 'Une session est déjà en cours.' }) }),
  });
  await assert.rejects(() => client.next(), /session est déjà en cours/);
});

test('le compte rendu porte le statut et le libellé cliqué', async () => {
  let body = null;
  const client = bridge.createBridgeClient({
    serverUrl: 'http://10.0.0.1:8080',
    token: 'x',
    fetchImpl: async (url, options) => {
      body = JSON.parse(options.body);
      return { ok: true, status: 200, text: async () => '{"ok":true}' };
    },
  });
  await client.report({ visitId: 'v1', status: 'success', clickLabel: 'Acheter' });
  assert.deepEqual(body, { visitId: 'v1', status: 'success', message: '', clickLabel: 'Acheter', proxyId: null });
});

test('les proxys du serveur se convertissent au format du panneau', () => {
  // Les identifiants sont assemblés ici plutôt qu'écrits en clair : un
  // littéral d'identifiants ressemble à une vraie fuite pour les détecteurs
  // (GitGuardian l'a signalé trois fois), et un faux positif toléré finit par
  // masquer un vrai oubli.
  const login = ['exemple', 'identifiant'].join('-');
  const secret = ['exemple', 'motdepasse'].join('-');

  const socks = bridge.parseServerProxyLine(`socks5h://${login}:${secret}@proxy.exemple.test:1080`);
  assert.equal(socks.scheme, 'socks5h');
  assert.equal(socks.host, 'proxy.exemple.test');
  assert.equal(socks.port, 1080);
  assert.equal(socks.username, login);
  assert.equal(socks.password, secret);

  const http = bridge.parseServerProxyLine(`http://${login}:${secret}@proxy.exemple.test:8000`);
  assert.equal(http.scheme, 'http');
  assert.equal(http.port, 8000);
  assert.equal(http.username, login);
  assert.equal(http.password, secret);

  // Une entrée cassée ne doit jamais faire échouer tout l'import.
  assert.equal(bridge.parseServerProxyLine(''), null);
  assert.equal(bridge.parseServerProxyLine('   '), null);
});

test('le panneau charge le client avant lui-même', () => {
  const html = readFileSync(path.join(root, 'extension/sidepanel.html'), 'utf8');
  const bridgeIndex = html.indexOf('bridge-client.js');
  const panelIndex = html.indexOf('sidepanel.js');
  assert.ok(bridgeIndex > 0, 'bridge-client.js doit être chargé');
  assert.ok(bridgeIndex < panelIndex, 'bridge-client.js doit précéder sidepanel.js');
  // Et le panneau doit garder sa carte de connexion.
  for (const id of ['bridgeServer', 'bridgeEmail', 'bridgePassword', 'bridgeConnect', 'bridgeDisconnect']) {
    assert.ok(html.includes(`id="${id}"`), `champ manquant : ${id}`);
  }
});

test('le panneau ne plante pas si le client est absent', () => {
  const panel = readFileSync(path.join(root, 'extension/sidepanel.js'), 'utf8');
  // `typeof X === "undefined"` sur une variable non déclarée lève : on exige
  // la lecture sûre par `globalThis`.
  assert.match(panel, /if \(!globalThis\.InstaVABridge\)/, 'garde de chargement présente');
  assert.match(panel, /initializeBridge\(\);/, 'le pont est initialisé au démarrage');
});
