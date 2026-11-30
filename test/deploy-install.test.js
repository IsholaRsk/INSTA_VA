import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const INSTALL = new URL('../deploy/install.sh', import.meta.url);
const SOURCE = readFileSync(INSTALL, 'utf8');

test('le script d’installation est un bash valide', () => {
  // `bash -n` analyse sans exécuter : une faute de syntaxe est détectée ici
  // plutôt que sur le VPS de l'utilisateur, au milieu de l'installation.
  assert.doesNotThrow(() => execFileSync('bash', ['-n', INSTALL.pathname], { stdio: 'pipe' }));
});

test('le script refuse de tourner sans domaine', () => {
  // Sans argument, il doit s'arrêter avec un message d'usage plutôt que
  // d'installer un service qui n'aura jamais de certificat.
  assert.match(SOURCE, /usage : sudo bash install\.sh <domaine> \[email\]/);
});

test('l’installation est idempotente', () => {
  // Relancer la commande doit mettre à jour, pas casser une installation
  // existante : c'est la promesse « une seule commande ».
  assert.match(SOURCE, /if \[ -d "\$INSTALL_DIR\/\.git" \]/, 'le dépôt existant doit être réutilisé');
  assert.match(SOURCE, /git -C "\$INSTALL_DIR" pull --ff-only/, 'une mise à jour doit être un fast-forward');
  assert.match(SOURCE, /if \[ ! -f \.env \]/, 'le .env existant ne doit pas être écrasé');
  assert.match(SOURCE, /if ! command -v docker/, 'Docker déjà installé ne doit pas être réinstallé');
});

test('le pare-feu ne laisse que SSH, 80 et 443', () => {
  const rules = [...SOURCE.matchAll(/ufw allow ([A-Za-z0-9\/]+)/g)].map((match) => match[1]);
  assert.deepEqual(rules.sort(), ['443/tcp', '80/tcp', 'OpenSSH'].sort(),
    `règles ouvertes : ${rules.join(', ')}`);
});

test('la configuration écrite correspond au docker-compose', () => {
  // docker-compose exige INSTAVA_DOMAIN et lit INSTAVA_EMAIL ; le conteneur
  // écoute sur 0.0.0.0 avec /app/data en volume.
  assert.match(SOURCE, /INSTAVA_DOMAIN=\$\{DOMAIN\}/, 'le domaine doit être écrit dans .env');
  assert.match(SOURCE, /INSTAVA_EMAIL=\$\{EMAIL\}/);
  assert.match(SOURCE, /\^HOST=\.\*\|HOST=0\.0\.0\.0/, 'en Docker le serveur écoute sur le réseau interne');
  assert.match(SOURCE, /\^DATA_DIR=\.\*\|DATA_DIR=\/app\/data/, 'les données doivent aller dans le volume');

  const compose = readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  assert.match(compose, /INSTAVA_DOMAIN: \$\{INSTAVA_DOMAIN:\?/, 'compose exige bien INSTAVA_DOMAIN');
});

test('le .env contient des secrets : permissions restreintes', () => {
  assert.match(SOURCE, /chmod 600 \.env/);
});

test('le script vérifie le HTTPS au lieu de supposer qu’il marche', () => {
  assert.match(SOURCE, /api\/health/, 'une sonde de santé doit être interrogée');
  assert.match(SOURCE, /docker compose logs caddy/, 'un diagnostic doit être proposé en cas d’échec');
});
