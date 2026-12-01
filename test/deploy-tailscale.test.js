import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * La variante sans domaine (Tailscale).
 *
 * Elle a deux pièges que la documentation ignorait :
 *  1. `docker-compose.yml` fixe `INSTAVA_SECURE_COOKIES: "true"` en dur :
 *     une ligne dans `.env` est écrasée, et la connexion échoue en boucle en
 *     HTTP (le navigateur refuse le cookie `Secure` sans HTTPS).
 *  2. publier `"8080:8080"` expose le bot sur **toutes** les interfaces, donc
 *     sur Internet, alors que Tailscale sert justement à rester privé.
 */

const root = path.resolve(import.meta.dirname, '..');
const deploy = readFileSync(path.join(root, 'DEPLOY.md'), 'utf8');
const compose = readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');

test('le compose fixe bien le cookie Secure : la doc doit le dire', () => {
  // Preuve que le piège existe : si un jour le compose laisse la main au .env,
  // ce test échouera et il faudra mettre la documentation à jour.
  assert.match(compose, /INSTAVA_SECURE_COOKIES:\s*"true"/,
    'le compose force la valeur ; c’est ce que la doc doit signaler');
  // Et la doc doit renvoyer vers l'édition du compose, pas seulement du .env.
  assert.match(deploy, /La ligne dans `\.env` ne suffit pas/);
  assert.match(deploy, /INSTAVA_SECURE_COOKIES: "false"/);
});

test('la publication du port est limitée à l’interface Tailscale', () => {
  const section = deploy.slice(deploy.indexOf('## 7.'));
  // `"8080:8080"` écoute sur 0.0.0.0 → joignable depuis Internet.
  assert.ok(!/"8080:8080"/.test(section),
    'la doc ne doit pas proposer une publication sur toutes les interfaces');
  assert.match(section, /"100\.x\.y\.z:8080:8080"/,
    'le port doit être lié à l’adresse Tailscale');
});

test('la doc explique quelle adresse donner à l’extension', () => {
  // Apostrophe droite dans le titre : on ne dépend pas du style typographique.
  assert.match(deploy, /Quelle adresse mettre dans l'extension/);
  // L'extension accepte une IP nue : c'est le cas d'usage Tailscale.
  const client = readFileSync(path.join(root, 'extension/bridge-client.js'), 'utf8');
  const sandbox = {};
  // eslint-disable-next-line no-new-func
  new Function('globalThis', client)(sandbox);
  assert.equal(sandbox.InstaVABridge.normalizeServerUrl('100.101.102.103:8080'),
    'http://100.101.102.103:8080',
    'une adresse Tailscale doit être acceptée telle quelle');
});

test('le redémarrage après édition du compose recrée le conteneur', () => {
  // `docker compose restart` ne relit pas docker-compose.yml : la doc doit
  // demander un `up -d`, sinon l'utilisateur croit avoir appliqué un réglage
  // qui n'a jamais été pris en compte.
  assert.match(deploy, /docker compose up -d bot/);
  assert.match(deploy, /ne relit pas le compose/);
});
