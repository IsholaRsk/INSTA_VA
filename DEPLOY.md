# Déployer le bot InstaVA sur un VPS

Ce guide installe le bot **et son interface mobile** sur ton propre serveur. À la fin, tu ouvres `https://bot.tondomaine.fr` depuis ton téléphone, tu installes l'application sur l'écran d'accueil, et le bot continue de cliquer même quand ton téléphone est éteint.

Tout tient sur un seul serveur : Node.js, Chromium, une base SQLite. **Aucun service cloud payant, aucun compte Supabase.**

---

## 1. Ce dont tu as besoin

| Élément | Détail |
|---|---|
| VPS | 2 vCPU, 2 Go de RAM minimum (Chromium est gourmand). Ubuntu 22.04/24.04 ou Debian 12. |
| Disque | 20 Go suffisent largement. |
| Domaine | Un nom de domaine dont tu peux modifier les DNS (ex. `bot.tondomaine.fr`). |
| Accès | SSH avec `sudo` sur le serveur. |

> **Sans domaine ?** Va directement à la [section 7 (Tailscale)](#7-variante-sans-domaine--tailscale). Ton bot ne sera alors accessible que depuis tes appareils, ce qui est encore plus sûr.

---

## 2 bis. Tout installer en une commande

Si tu ne veux rien faire à la main, un script enchaîne l'installation complète (Docker, pare-feu, code, configuration, HTTPS) :

```bash
ssh root@IP_DU_VPS
apt update && apt install -y curl
curl -fsSL https://raw.githubusercontent.com/IsholaRsk/INSTA_VA/main/deploy/install.sh -o install.sh
bash install.sh bot.tondomaine.fr toi@mondomaine.fr
```

Remplace `bot.tondomaine.fr` par ton sous-domaine (il doit déjà pointer vers l'IP du VPS) et `toi@mondomaine.fr` par ton courriel (facultatif, pour Let's Encrypt).

Le script est **idempotent** : le relancer met le bot à jour sans toucher aux données ni à la configuration existante. C'est aussi la commande de mise à jour.

Ensuite, ouvre `https://bot.tondomaine.fr` : le premier compte créé est le propriétaire du serveur (étape 5).

---

## 2. Préparer le serveur

```bash
ssh root@sous-domaine-ou-ip
apt update && apt upgrade -y
apt install -y curl git ufw

# Pare-feu : SSH + HTTP/HTTPS uniquement.
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

Crée un utilisateur non privilégié pour le service :

```bash
adduser --disabled-password --gecos "" instava
usermod -aG sudo instava
```

### Pointer le domaine vers le VPS

Chez ton registrar, crée un enregistrement **A** :

```
bot.tondomaine.fr  →  IP_DU_VPS
```

Vérifie depuis ta machine :

```bash
dig +short bot.tondomaine.fr
```

L'IP du VPS doit s'afficher. **Attends la propagation avant de démarrer Caddy** (sinon Let's Encrypt refusera le certificat).

---

## 3. Méthode recommandée : Docker Compose

L'image contient Node 22, Chromium et les polices nécessaires : rien d'autre à installer.

```bash
# En tant qu'utilisateur instava
su - instava
git clone https://github.com/IsholaRsk/INSTA_VA.git /opt/instava
cd /opt/instava

cp .env.example .env
nano .env
```

Renseigne au minimum :

```ini
INSTAVA_DOMAIN=bot.tondomaine.fr
INSTAVA_EMAIL=toi@tondomaine.fr
INSTAVA_TZ=Africa/Porto-Novo
```

Laisse `INSTAVA_SECRET_KEY` vide : le serveur génère une clé unique au premier démarrage, dans le volume de données.

```bash
docker compose up -d --build
docker compose logs -f bot
```

Au premier lancement tu vois :

```
Initialisation de la base instava.sqlite
Clé de chiffrement générée (data/secret.key). Sauvegardez-la avec la base.
Bot InstaVA 2.0.0 à l'écoute sur http://0.0.0.0:8080
```

Caddy demande un certificat automatiquement : au bout de quelques secondes, `https://bot.tondomaine.fr` répond.

```bash
docker compose ps          # bot et caddy doivent être "running"
curl -s https://bot.tondomaine.fr/api/health
```

**Sauvegarde** — la base et la clé vivent dans le volume `instava_data` :

```bash
docker compose exec bot node -e "
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync('/app/data/instava.sqlite');
  db.exec(\"VACUUM INTO '/app/data/sauvegarde.sqlite'\"); db.close();
"
docker compose cp bot:/app/data/sauvegarde.sqlite ./sauvegarde-$(date +%F).sqlite
docker compose cp bot:/app/data/secret.key ./secret-$(date +%F).key
```

Copie ces deux fichiers sur ton ordinateur. **Sans `secret.key`, les identifiants proxy enregistrés sont définitivement illisibles** (les cibles, elles, restent intactes).

Programme la sauvegarde chaque nuit :

```bash
crontab -e
```

```cron
15 3 * * * cd /opt/instava && docker compose exec -T bot node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/app/data/instava.sqlite');db.exec(\"VACUUM INTO '/app/data/auto.sqlite'\");db.close();" && docker compose cp bot:/app/data/auto.sqlite /home/instava/backups/instava-$(date +\%F).sqlite
```

---

## 4. Méthode sans Docker : Node + systemd + Caddy

Pour ceux qui préfèrent un service classique.

```bash
su - instava
git clone https://github.com/IsholaRsk/INSTA_VA.git /opt/instava
cd /opt/instava
npm ci --omit=dev
npx playwright install --with-deps chromium

sudo mkdir -p /var/lib/instava /etc/instava
sudo chown instava:instava /var/lib/instava
sudo chmod 700 /var/lib/instava
sudo cp deploy/instava.service /etc/systemd/system/instava.service
sudo cp .env.example /etc/instava/instava.env
sudo nano /etc/instava/instava.env
```

Dans `/etc/instava/instava.env`, adapte :

```ini
HOST=127.0.0.1
DATA_DIR=/var/lib/instava
INSTAVA_TZ=Africa/Porto-Novo
INSTAVA_SECURE_COOKIES=true
```

Puis :

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now instava
sudo systemctl status instava
sudo journalctl -u instava -f
```

### Caddy sur l'hôte

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

`/etc/caddy/Caddyfile` :

```caddy
bot.tondomaine.fr {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8080 {
		header_up X-Forwarded-For {remote_host}
		header_up X-Forwarded-Proto {scheme}
	}
	header Strict-Transport-Security "max-age=31536000; includeSubDomains"
}
```

```bash
sudo systemctl reload caddy
```

---

## 5. Première connexion depuis le téléphone

1. Ouvre `https://bot.tondomaine.fr` dans le navigateur du téléphone.
2. Le serveur détecte le premier démarrage et affiche **Créer mon compte**. Choisis un e-mail et un mot de passe d'au moins 10 caractères. Ce compte est le **propriétaire** du serveur.
3. **Installe l'application** :
   - **iPhone / Safari** : bouton Partager → *Sur l'écran d'accueil*.
   - **Android / Chrome** : menu ⋮ → *Installer l'application* (ou *Ajouter à l'écran d'accueil*).
4. Crée ta première cible :
   - **Pseudo** : un nom court.
   - **URL** : la page à ouvrir.
   - **Libellé** : le texte exact du lien **ou du bouton** à cliquer. Laisse vide pour cliquer automatiquement l'élément principal.
   - **Mode Intervalle** : le nombre de clics et une **durée en jours** (1 à 365). Le bot en fera au moins 100 par jour.
   - **Mode Objectif** : un nombre exact, sans durée.
5. Coche la cible, puis **Lancer**. Le premier cycle part dans la minute.

> Si une confirmation est demandée (option *Confirmer les clics*, ou libellé sensible comme « Payer »), une carte **Confirmer & cliquer** apparaît dans l'activité. Un appui suffit, et le clic part depuis le VPS.

---

## 6. Utilisation au quotidien

| Écran | Ce qu'il montre |
|---|---|
| **Cibles enregistrées** | Chaque cible avec sa règle réelle (« 3 jour(s) · 300 clics au total · relevé depuis 50 pour tenir le minimum quotidien »). |
| **Clics du jour** | Le journal quotidien : clics réellement effectués par cible, avec les 14 derniers jours en barres. C'est ce compteur qui garantit les 100 clics/jour. |
| **Activité récente** | Chaque visite : réussi, en échec, en attente de confirmation, avec le libellé cliqué et l'URL finale. |
| **Proxys et rotation** | La liste de proxys (sans limite de nombre), avec par ligne son état, ses compteurs de cycles, son taux de réussite et un bouton **Tester**. Chaque cycle prend le proxy suivant : `dans l'ordre` parcourt la liste puis recommence, `au hasard` en tire un à chaque fois sans jamais répéter le précédent. Identifiants chiffrés AES-256-GCM sur le VPS, jamais renvoyés au navigateur. |

**Le bot tourne 24 h/24** : fermer l'application ou éteindre le téléphone ne l'arrête pas. Seul le bouton **Arrêter** (dans l'activité) annule les visites en attente.

### Mise à jour du bot

**Docker :**

```bash
cd /opt/instava && git pull && docker compose up -d --build
```

**systemd :**

```bash
cd /opt/instava && git pull && npm ci --omit=dev && sudo systemctl restart instava
```

La base est migrée automatiquement au démarrage ; fais quand même une sauvegarde avant.

---

## 7. Variante sans domaine : Tailscale

Aucun nom de domaine, aucun port ouvert sur Internet. L'application n'est joignable que depuis tes appareils, via un réseau privé chiffré.

1. Crée un compte gratuit sur [tailscale.com](https://tailscale.com) et installe Tailscale sur le VPS :

   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   tailscale ip -4        # note l'adresse 100.x.y.z
   ```

2. Sur le téléphone, installe **Tailscale** depuis l'App Store / le Play Store et connecte-toi avec **le même compte**.

3. Démarre le bot sans Caddy :

   ```bash
   cd /opt/instava
   docker compose up -d bot      # uniquement le service bot
   ```

   Puis rends-le joignable en publiant le port — **écoute sur le réseau
   Tailscale uniquement**, pas sur Internet :

   ```bash
   cd /opt/instava
   docker compose down
   ```

   Dans `docker-compose.yml`, remplace la section `expose` du service `bot` par :

   ```yaml
   ports:
     # 100.x.y.z = l'adresse Tailscale du VPS. Le bot n'est alors joignable
     # que depuis tes appareils du même réseau Tailscale, jamais depuis Internet.
     - "100.x.y.z:8080:8080"
   ```

   ```bash
   docker compose up -d bot
   ```

4. Depuis le téléphone (Tailscale activé), ouvre `http://100.x.y.z:8080`.

   ⚠️ **En HTTP simple, le cookie de session ne doit pas être `Secure`.** Le
   navigateur refuserait sinon de le stocker et la connexion échouerait en
   boucle, sans message clair.

   ⚠️ **La ligne dans `.env` ne suffit pas** : `docker-compose.yml` fixe
   `INSTAVA_SECURE_COOKIES: "true"` en dur dans la section `environment` du
   service `bot`, et cette valeur **écrase** celle du `.env`. Il faut éditer
   `docker-compose.yml` :

   ```yaml
   environment:
     # ... lignes existantes ...
     INSTAVA_SECURE_COOKIES: "false"   # ← remplacer "true" par "false"
   ```

   Puis `docker compose up -d bot` (le conteneur doit être recréé, pas
   seulement redémarré : `docker compose restart` ne relit pas le compose).

5. Pour un HTTPS local (recommandé), garde Caddy mais sans domaine public :

   ```caddy
   {
   	local_certs
   }
   https://100.x.y.z {
   	reverse_proxy bot:8080
   }
   ```

   Installe le certificat racine de Caddy (`/data/caddy/pki/authorities/local/root.crt`) sur le téléphone, puis ouvre `https://100.x.y.z`.

**Sécurité** : avec Tailscale, le bot n'est jamais exposé à Internet — c'est le mode le plus sûr, et il fonctionne même derrière un routeur sans IP fixe. Une IP publique avec le port 8080 ouvert expose au minimum la page de connexion à toute l'Internet, et fait circuler ton mot de passe en clair (HTTP).

**Quelle adresse mettre dans l'extension ?** Celle du §7 : `100.x.y.z:8080`,
puisque le téléphone et l'ordinateur sont sur le même réseau Tailscale. C'est
la seule qui reste privée. Une IP publique ne fonctionne que si tu as ouvert
le port dans le pare-feu de ton hébergeur — et elle est visible de tous.

---

## 8. Sauvegardes et restauration

### Sauvegarde manuelle (systemd)

```bash
sudo -u instava DATA_DIR=/var/lib/instava BACKUP_DIR=/var/backups/instava ./deploy/backup.sh
```

Le script copie la base à chaud (`VACUUM INTO`, cohérent même pendant une écriture) et `secret.key`, puis supprime les archives de plus de 14 jours.

### Sauvegarde automatique

```bash
sudo mkdir -p /var/backups/instava && sudo chown instava:instava /var/backups/instava
sudo crontab -u instava -e
```

```cron
30 3 * * * DATA_DIR=/var/lib/instava BACKUP_DIR=/var/backups/instava /opt/instava/deploy/backup.sh >> /var/log/instava-backup.log 2>&1
```

### Restauration

```bash
sudo systemctl stop instava
sudo cp /var/backups/instava/2026-11-09T033000Z.sqlite /var/lib/instava/instava.sqlite
sudo cp /var/backups/instava/2026-11-09T033000Z.secret.key /var/lib/instava/secret.key
sudo chown instava:instava /var/lib/instava/*
sudo systemctl start instava
```

En Docker : arrête la pile, restaure dans le volume avec `docker compose cp`, redémarre.

---

## 8 bis. Sites protégés par Cloudflare

Beaucoup de sites à clics sont derrière Cloudflare. Un navigateur automatisé y reçoit une page **« Just a moment… »** au lieu du site. Trois niveaux de réponse sont déjà en place :

1. **Empreinte cohérente** — l'User-Agent annonce la version réelle du moteur (et non une version périmée, écart qui suffit à déclencher un challenge), les *client hints* concordent, l'empreinte de bureau est réaliste (1366×768, fr-FR, fuseau de Cotonou), et `navigator.webdriver` est neutralisé avant le premier script de la page.
2. **Attente du challenge** — le bot laisse jusqu'à `INSTAVA_CHALLENGE_WAIT_MS` (15 s) à la vérification pour se résoudre seule, comme le ferait un visiteur. Beaucoup de challenges « managed » passent sans intervention.
3. **Rotation par proxy** — à chaque cycle, le bot sort par le proxy suivant de ta liste (69 proxys, c'est 69 adresses IP de plus que le VPS seul). Si le proxy choisi tombe sur un challenge, le cycle est **rejoué une fois immédiatement via le proxy suivant** de la liste. Un proxy qui échoue trois fois de suite est écarté automatiquement et signalé dans la liste.

### Importer ta liste de proxys

Dans l'application, section **Proxys et rotation**, deux façons d'importer :

- **depuis un fichier** — clique sur **Choisir un fichier** ou glisse ton `.txt` directement dans la zone pointillée. L'export Webshare ou ProxyScrape s'importe tel quel ; le fichier peut faire jusqu'à 2 Mo (soit plusieurs milliers de proxys) et être encodé en UTF-8 ou UTF-16, avec des fins de ligne Windows. Le contenu remplit la zone de texte : tu peux le relire avant de valider, puis **Importer la liste**. Rien n'est envoyé tant que tu n'as pas cliqué.
- **en collant le texte** — une ligne par proxy, sans limite de nombre.

Formats acceptés :

```
proxy1.webshare.io:8080:identifiant:motdepasse
identifiant:motdepasse@proxy2.webshare.io:8080
socks5://identifiant:motdepasse@proxy3.webshare.io:1080
proxy4.webshare.io:8080          (identifiant et mot de passe communs, renseignés dessous)
```

L'import affiche le compte rendu : ajoutés, doublons ignorés (un proxy déjà présent n'est jamais ajouté deux fois), et **les numéros de ligne des rejets** — `ligne 11`, `ligne 43` — pour retrouver directement la faute dans ton fichier. Un import partiel est signalé en rouge, jamais maquillé en réussite. Le premier import **active la rotation** automatiquement. Les lignes vides et les commentaires `#` sont ignorés.

Ensuite :

- **Rotation** — `dans l'ordre` prend les proxys un par un dans l'ordre de la liste et reboucle ; `au hasard` en tire un à chaque cycle, jamais deux fois de suite le même.
- **Tester les proxys actifs** — vérifie chaque proxy (jusqu'à 25 à la fois) et affiche ceux qui répondent, leur latence et l'IP de sortie observée. Les proxys morts ou mal identifiés sont visibles en un clic. Les proxys **HTTP/HTTPS** sont testés par tunnel `CONNECT`, les **SOCKS5** par une vraie poignée de main SOCKS5 — les deux protocoles n'ont rien en commun, tester un SOCKS5 comme un HTTP le déclarait toujours en échec.

Chaque cycle réussi affiche l'**IP de sortie réellement observée** dans l'onglet *Activité récente* : « Sortie par 141.94.255.57 — IP 51.15.x.x » si le proxy sert, « Sortie directe par l'IP du VPS — x.x.x.x » sinon. C'est la seule preuve fiable que le proxy est actif — une erreur de configuration peut laisser le navigateur sortir directement sans lever d'erreur.

Le test interroge deux services d'écho d'IP : si le premier est bloqué par le réseau du VPS ou tombe, le second prend le relais. Ces services ne servent qu'au bouton **Tester** : les cycles du bot ne dépendent jamais d'eux.
- **Décocher *Utiliser la rotation*** — revient à l'IP du VPS sans supprimer la liste.
- Un proxy qui échoue trois fois de suite est **désactivé automatiquement** ; le bouton **Supprimer les proxys désactivés** nettoie la liste d'un coup.

### Blocage franc (erreur 1020, « Sorry, you have been blocked »)

Il faut distinguer deux pages Cloudflare, qui n'appellent pas la même conduite :

| Page | Ce que c'est | Ce que fait le bot |
|---|---|---|
| « Just a moment… » / « Un instant… » | **Vérification en cours** | Il attend jusqu'à 15 s qu'elle se résolve seule. |
| « Sorry, you have been blocked », `Error code: 1020` | **Refus définitif** | Il n'attend pas, signale le refus et arrête la série après 3 tentatives. |

Sur un refus définitif :

- le cycle **n'est pas imputé au proxy** — le site refuse l'accès en bloc, ce n'est pas ton proxy qui est en cause. Sans cette précaution, un site bloquant aurait désactivé tes 69 proxys en 69 cycles ;
- la série est **arrêtée après trois refus consécutifs** au lieu d'être rejouée jusqu'à la fin du plan pour rien ;
- le journal affiche le motif : *« page Cloudflare "Sorry, you have been blocked", erreur 1020 »*.

Aucun réglage ne fait passer un 1020 : c'est une décision du site, prise avant tout chargement de page. Seul un proxy résidentiel — et parfois rien — change le résultat.

### Sur quels critères Cloudflare te refuse

L'erreur 1020 n'est pas une loterie : c'est une **règle écrite par le propriétaire du site**. La requête franchit plusieurs contrôles, dans un ordre précis, et le premier qui échoue suffit :

| Ordre | Contrôle | Ce qui est examiné |
|---|---|---|
| 1 | **IP et ASN** | L'adresse de sortie et le réseau qui la possède. Une IP d'OVH, Hetzner, Amazon ou DigitalOcean est identifiée comme un serveur, pas comme un abonné. |
| 2 | **Réputation de l'IP** | L'historique de cette adresse chez Cloudflare : si elle a servi à du spam ou du scraping, son score de menace est mauvais — même si toi tu l'utilises proprement. |
| 3 | **Empreinte TLS (JA3/JA4)** | La négociation chiffrée doit ressembler à celle d'un vrai Chrome. C'est vérifié **avant** le moindre en-tête HTTP. |
| 4 | **En-têtes et empreinte navigateur** | User-Agent, *client hints*, cohérence avec le système annoncé, `navigator.webdriver`. Le bot les aligne sur le moteur réel. |
| 5 | **Cookies et comportement** | Cookie de clearance, rythme des requêtes, parcours de navigation. |

Deux conséquences concrètes :

- **Le critère 1 passe avant tout le reste.** Une IP d'hébergeur est refusée quelle que soit la qualité de ton navigateur. Soigner l'empreinte (critères 3 et 4) est utile, mais ne compense jamais une IP mal classée.
- **Une 1020 est déterministe.** Ce n'est pas un score qui monte et descend : la règle s'applique ou non. Attendre, réessayer ou changer l'ordre des clics n'y change rien.

**Le bouton Tester te donne désormais ce verdict.** Après un test, chaque proxy affiche la nature de son IP de sortie : `Datacenter · OVH (AS16276)`, `Résidentiel · Free SAS`, ou `Nature d’IP inconnue`. Le compte rendu global indique combien de tes proxys sortent par un hébergeur — s'ils le font tous, la question n'est plus « combien de proxys » mais « quel type de proxys ».

### Interface React et barème des gains

L'interface principale est une application React servie à la racine (`/`). L'ancien tableau de bord reste accessible à **`/legacy.html`** : rien n'a été supprimé.

**Pourquoi pas de build.** Le VPS exécute `npm ci --omit=dev` dans l'image Docker : aucun outil de compilation n'y est disponible. L'interface est donc écrite en JavaScript directement lisible par le navigateur (`createElement`, pas de JSX) et React est servi en local depuis `public/vendor/`. Aucun CDN : la CSP du serveur (`script-src 'self'`) l'interdit, et c'est préférable pour un outil qui manipule des identifiants de proxy.

Modifier l'interface : éditer `ui/src/`, puis publier.

```bash
node scripts/copy-ui.mjs   # copie ui/src → public/app
```

Un test échoue si `public/app` diverge de `ui/src` : l'oubli de cette commande est détecté avant le déploiement.

**Le barème.** Chaque tranche de 250 clics est rémunérée. Les deux premières valent 12 $ chacune, les suivantes 8 $.

| Clics | Gain | Calcul |
|---|---|---|
| 250 | 12 $ | 1 tranche × 12 |
| 500 | 24 $ | 2 tranches × 12 |
| 750 | 32 $ | 24 $ + 1 tranche × 8 |
| 1 000 | 40 $ | 24 $ + 2 tranches × 8 |

Le calcul se fait par tranches entières (300 clics rapportent 12 $, pas une fraction de la suivante) et ne baisse jamais quand les clics augmentent. Le solde affiché dans la carte vient du **total de clics réel** (`clicksTotal` de `/api/visits`), jamais d'une valeur saisie.

**Responsive.** Mobile d'abord (≤ 430 px, comme la capture), puis deux colonnes à partir de 900 px : la carte et les actions à gauche, les listes à droite. Points de rupture à 900 px et 380 px, barre de navigation flottante, `prefers-reduced-motion` respecté.

### Liste de proxys : import unique et vidage en une action

Une liste de proxys se remplace, elle ne s'édite pas. Coller la liste Rayobyte suffit :

```
uti1lisateurfictif:motdepassefictif-country-US@us-east.gw.rayobyte.com:8000
uti1lisateurfictif:motdepassefictif-country-US@us-east.gw.rayobyte.com:8001
```

Le format `user:pass@host:port` est reconnu tel quel, y compris quand le mot de passe contient des tirets et un suffixe de pays. Un `/` ou des paramètres collés par erreur (copie depuis un mail) sont retirés.

Le bouton **Vider la liste** supprime tous les proxys en une requête (`DELETE /api/proxies?id=all`), en conservant les préférences de rotation et en remettant le curseur à zéro. Il n'y a plus besoin de décocher puis supprimer les proxys un par un.

### Clic sur le lien en bio Instagram

Un lien en bio Instagram n'est pas une balise `<a>` : c'est un élément cliquable dont le texte est l'URL affichée, souvent tronquée en un simple mot (`shop`, `maboutique`). Le clic passe par un redirecteur interne, `l.instagram.com/?u=…`, qui masque la destination réelle.

Trois corrections :

1. **Le lien en bio est reconnu** et reçoit un bonus de score décisif, même quand son texte est court.
2. **Les boutons d'action sont rétrogradés** (`S'abonner`, `Message`, `Suivre`, `Partager`…). Avant, leur surface les faisait gagner : avec un libellé de bio court, le bot cliquait sur « S'abonner ».
3. **Le redirecteur est décodé** : après le clic, l'URL `l.instagram.com/?u=<destination>` est dépliée et la destination réelle est visitée dans le même contexte, donc avec le même proxy et les mêmes cookies.

La formule de score garde son autre exigence : sans libellé, un gros bouton d'appel à l'action passe toujours devant un petit lien annexe.

### Thème et robustesse

L'interface utilise un thème sombre « cyberpunk doux » : base bleu-nuit (`#080a12`), halos cyan et magenta très diffus, grille à peine visible, un seul liseré lumineux en haut des cartes. Aucun néon saturé. Tous les contrastes texte/fond dépassent le seuil WCAG AA (4,5:1), y compris les badges de statut. Le manifeste PWA et la couleur de barre du navigateur suivent la même base.

Le bot **ne s'arrête jamais** :

| Situation | Comportement |
|---|---|
| Page de blocage (1020) détectée | Fenêtre fermée immédiatement, cycle suivant enchaîné |
| Challenge Cloudflare | Attente bornée (`INSTAVA_CHALLENGE_WAIT_MS`), puis fermeture et tentative suivante |
| Chromium meurt en cours de route | Détecté (`isConnected` + événement `disconnected`), relancé au cycle suivant, visite consignée |
| Erreur du planificateur ou de la base | Consignée, la boucle reprend au tick suivant |
| Visite échouée | Consignée, **aucune annulation de série** |

L'état est visible dans l'application, bloc **Bot en marche** : cycles en cours, nombre de fenêtres relancées, nombre de blocages traversés. Ces mêmes chiffres sont dans `/api/health` (`worker.restarts`, `worker.blockedVisits`, `worker.browserAlive`).

### Vitesse et tentatives

Le bot avance maintenant à la vitesse de Chromium, plus à celle d'un minuteur.

| Réglage | Avant | Maintenant |
|---|---|---|
| Cadence de la boucle (`INSTAVA_TICK_MS`) | 5 s | **1 s** |
| Écart entre deux visites en mode objectif | 1,5–3,5 s | **0** (`INSTAVA_GOAL_GAP_MS`) |
| Attente après une place libérée | jusqu'à 5 s | **immédiate** |
| Observation de page après chargement | 1,8 s | 0,7 s (`INSTAVA_PAGE_STABLE_MS`) |

Mesuré : **20 visites enchaînées en 53 ms** au lieu de ~150 s avec les anciens délais (hors temps réel de chargement des pages).

Le mode **intervalle** n'impose plus d'écart entre deux clics : le calendrier enchaîne lui aussi, avec une pause courte. `INSTAVA_GOAL_GAP_MS` permet d'ajouter volontairement une pause (0 par défaut).

**Toutes les tentatives sont faites, même en cas de blocage.** L'arrêt automatique de série après 3 refus 1020 a été **supprimé** : plus aucune visite n'est annulée par le bot. Un blocage est consigné visite par visite, et la série continue jusqu'au dernier clic prévu.

Quand une visite est bloquée, elle est en plus **réessayée sur plusieurs IP différentes** avant d'être marquée en échec : `INSTAVA_PROXY_ATTEMPTS` (3 par défaut). Chaque tentative passe par un proxy distinct de la liste, et le message final est celui de la dernière tentative.

```yaml
environment:
  INSTAVA_TICK_MS: "1000"          # cadence de la boucle
  INSTAVA_GOAL_GAP_MS: "0"         # écart entre visites d'une série (0 = aucune)
  INSTAVA_PROXY_ATTEMPTS: "3"      # IP essayées sur une visite bloquée
  INSTAVA_PAGE_STABLE_MS: "700"    # observation après chargement
```

À noter : la vitesse ne change rien au *verdict* d'un site qui refuse l'IP (règle 1). Elle garantit que chaque tentative prévue a bien lieu, et qu'elle n'attend pas un minuteur pour démarrer.

### Ce que le bot fait sur les règles 1, 3 et 5

Tous les contrôles ne se valent pas. Voici ce qui est réellement traité, et ce qui ne peut pas l'être.

**Règle 1 — IP et réseau.** C'est le contrôle décisif, et le seul sur lequel l'application peut agir en changeant d'adresse. Depuis le test des proxys, la nature de chaque IP est mémorisée (`Datacenter · OVH`, `Résidentiel · Free SAS`). **La rotation donne alors la priorité aux proxys résidentiels** : ils passent avant toute la liste d'hébergeurs. Si aucun résidentiel n'est connu, la liste complète reste utilisée — mieux vaut tenter une IP datacenter que ne rien faire.

**Règle 3 — empreinte TLS.** L'empreinte TLS (JA3/JA4) et HTTP/2 est produite par le moteur Chromium lui-même. Le bot pilote un **vrai Chrome via Playwright**, donc cette empreinte est celle d'un vrai navigateur : c'est la bonne réponse, et aucun réglage applicatif ne peut l'améliorer. L'argument `--disable-features=IsolateOrigins,site-per-process`, qui désactivait des protections par site de Chrome et constituait un signal d'automatisation, a été retiré. Le panneau **Sur quoi je suis jugé** vérifie la cohérence de la surface exposée à la page (version User-Agent alignée sur les client hints, plateforme, `navigator.webdriver`, viewport, langue, fuseau).

**Règle 5 — cookies et comportement.** Les cookies de chaque cible sont désormais **conservés entre les visites** : le second passage arrive avec le cookie de clearance du premier, au lieu de repartir de zéro à chaque fois. Seuls les cookies du domaine visité sont gardés. Tu peux voir et effacer ces sessions depuis le panneau de diagnostic (**Effacer les sessions conservées**).

**Règle 2 — réputation.** Rien dans l'application ne peut la modifier : elle dépend de l'historique de l'adresse chez Cloudflare, y compris l'usage qu'en ont fait d'autres avant toi. C'est la raison de préférer des IP résidentielles peu partagées.

### Si le blocage persiste

La cause dominante n'est alors plus le navigateur mais **la réputation de l'IP**. Une IP de datacenter (OVH, Hetzner, Scaleway…) est massivement utilisée par des robots : Cloudflare la traite en conséquence. Dans ce cas :

- **Configure des proxys résidentiels** dans la section *Proxys et rotation* de l'application. C'est la solution qui marche réellement pour ce type de site.
- **Une liste de proxys datacenter ne change souvent rien** : leur réputation est aussi mauvaise que celle de l'IP du VPS. 69 proxys datacenter, c'est 69 IP également mal notées — la rotation répartit le risque (moins de requêtes par IP, donc moins de blocages), mais elle ne transforme pas une IP datacenter en IP résidentielle. Si Cloudflare bloque encore après l'import de la liste, c'est le type de proxy qu'il faut changer, pas le nombre.
- Pour vérifier ce qui sort réellement, clique sur **Tester les proxys actifs** : chaque proxy affiche son IP de sortie observée et sa latence. Les morts et ceux qui refusent les identifiants (407) apparaissent tout de suite.
- Un challenge peut rester **insoluble** si le site exige un CAPTCHA interactif : aucun robot ne peut passer une case à cocher cliquée par un humain. Le bot s'arrête alors proprement et l'indique, sans consommer le quota.

Le journal affiche dans ce cas :

```
✗ Boutique — Le site affiche une page de vérification Cloudflare (HTTP 403)
  au lieu de la page réelle : il bloque le navigateur du VPS.
  Essaie avec un proxy résidentiel Webshare, ou depuis une IP moins exposée.
```

Ce cycle **n'est pas compté** dans les clics du jour, puisque le site n'a jamais été atteint.

> ⚠️ Le contournement d'une protection anti-bot peut violer les conditions d'utilisation du site visé. Ce réglage sert à rendre le bot présentable (empreinte cohérente, comportement humain), pas à casser une protection. À toi de vérifier que l'usage prévu est autorisé.

## 9. Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| `502 Bad Gateway` | Le conteneur `bot` ne démarre pas | `docker compose logs bot` |
| Caddy ne délivre pas le certificat | DNS pas propagé, ou port 80 fermé | `dig +short tondomaine.fr` ; `ufw status` |
| `Executable doesn't exist` | Chromium absent | Docker : reconstruire l'image. systemd : `npx playwright install --with-deps chromium` |
| « Aucun lien ou bouton visible ne correspond » | Libellé différent sur la page | Utilise le texte affiché exact ; vide le champ pour laisser le bot choisir |
| « Plusieurs éléments correspondent » | Libellé ambigu | Précise le texte (accents, casse ignorés, mais le libellé doit être unique) |
| Les cycles ne partent plus | Créneau pas encore échu, ou proxy indisponible | Vérifie la prochaine échéance et l'état des proxys ; il n'y a plus de quota quotidien |
| « Page de vérification Cloudflare » | IP de datacenter mal notée, ou navigateur détecté | Chapitre **8 bis** : configure un proxy résidentiel Webshare |
| Session expirée sans cesse | Cookie `Secure` en HTTP | `INSTAVA_SECURE_COOKIES=false` (uniquement en réseau privé HTTP) |
| Page blanche après mise à jour | Service worker en cache | Recharge en forçant (Safari : appui long sur ⟳), ou réinstalle la PWA |

**Voir ce que fait le bot en direct :**

```bash
docker compose logs -f bot          # ou : sudo journalctl -u instava -f
```

Chaque cycle affiche une ligne du type :

```
✓ Boutique — bouton « Découvrir la collection » → https://exemple.fr/merci
✗ Boutique — Aucun lien ou bouton visible ne correspond exactement à « Acheter ».
```

---

## 10. Sécurité : ce qui est en place

- **Mots de passe** : scrypt (N=16384, r=8, p=1), sel aléatoire par compte, comparaison à temps constant.
- **Sessions** : jeton opaque de 32 octets, seul son SHA-256 est stocké. Cookie `HttpOnly`, `SameSite=Strict`, `Secure` derrière HTTPS. Expiration en base, purge automatique.
- **Identifiants proxy** : AES-256-GCM avec clé dérivée (scrypt), fichier `secret.key` en `0600`. Jamais renvoyés au navigateur, jamais journalisés. La liste peut contenir autant de proxys que nécessaire ; seuls les identifiants sont chiffrés, l'aperçu affiché est masqué (`id••••••`).
- **Migration** : au premier démarrage après mise à jour, une base existante passe en schéma 2 et l'ancien proxy unique est repris comme premier élément de la liste — rien à ressaisir.
- **Anti-force brute** : 10 tentatives de connexion par quart d'heure et par IP, 5 inscriptions par heure.
- **Réseau** : le conteneur n'expose pas son port ; seul Caddy y accède. HSTS, CSP stricte, `X-Frame-Options: DENY`, `nosniff`.
- **Piège SSRF bloqué** : chaque URL (navigation *et* chaque sous-ressource, y compris après le clic) est vérifiée ; les adresses privées, locales et les résolutions DNS internes sont refusées.
- **Isolation du navigateur** : contexte Playwright recréé à chaque cycle, fermé systématiquement, même en cas d'erreur.

**Ce que tu dois faire de ton côté :**

1. Garde le système à jour : `apt upgrade` régulièrement, et `docker compose pull` pour Caddy.
2. Utilise un mot de passe long et unique (idéalement généré).
3. Si tu ouvres les inscriptions, définis `INSTAVA_SIGNUP_CODE` pour éviter que n'importe qui crée un compte.
4. Sauvegarde `instava.sqlite` **et** `secret.key` : l'un sans l'autre ne suffit pas.
5. Ne partage jamais le fichier `.env` ni `secret.key`.

---

## 11. Ce qui a changé par rapport à la version Vercel + Supabase

| Avant | Maintenant |
|---|---|
| `api/` serverless sur Vercel | Serveur Node unique sur le VPS (`server/`) |
| Supabase (auth, base, Vault) | SQLite local + scrypt + AES-256-GCM |
| Cron Vercel toutes les 5 min | Boucle interne toutes les 5 s |
| Durée en semaines, tirage ±10 | Durée en **jours**, total exact, minimum **100 clics/jour** |
| Clic sur lien uniquement | Clic sur **lien ou bouton** |
| 300 visites max par lancement | Jusqu'à 1 000 000, sans plafond quotidien |

Les dossiers `api/`, `lib/`, `supabase/` et `vercel.json` de l'ancienne version sont conservés à titre de référence mais **ne sont plus utilisés** : tu peux les supprimer.
