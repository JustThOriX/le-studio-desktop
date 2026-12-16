# Le Studio pour Windows — application bureau

L'application bureau du Boss : une coque sombre façon « Jarvis » autour du poste de pilotage **Le Studio**.

- **Téléchargement direct (HTTPS)** : <https://github.com/JustThOriX/le-studio-desktop/releases/latest/download/Le-Studio-Setup.exe>
- **Dépôt et code source** : <https://github.com/JustThOriX/le-studio-desktop>
- **Site affiché** : <https://le-studio-lgk2jf.freebuff.site/>

## Le site en ligne est la seule source du contenu

L'application ne recopie jamais le site dans son paquet. Au lancement, elle charge **toujours la version en ligne** de <https://le-studio-lgk2jf.freebuff.site/> dans une vue applicative (Electron `WebContentsView`).

Conséquence : **chaque mise à jour du site est immédiatement dans l'application installée**, sans réinstallation ni nouvelle version de l'application. Un simple redémarrage de l'application, un clic sur **Actualiser** ou la touche **F5** suffit pour voir la dernière version du site. Les cartes, les filtres, les compteurs, les boutons Valider / Refuser et la page `/ajouter` sont ceux du site, sans modification.

## Ce que fait l'application

- **Habillage Jarvis** : fond noir profond, disques et réacteurs lumineux animés bleu cyan, typographie technique (Rajdhani et Share Tech Mono), horloge et date, salutation « Bonjour, Boss », indicateur **En ligne / Hors ligne** et bouton **Actualiser**.
- **Poste de pilotage au centre** : le site occupe toute la largeur disponible sous le bandeau. Toutes ses actions restent utilisables.
- **Plein écran** : **F11** (ou le bouton dédié) pour entrer et sortir du plein écran ; **Échap** quitte aussi le plein écran. Aucune barre de menu classique : seuls le bandeau de l'application et la barre de titre Windows restent.
- **Bouton Actualiser** : recharge la page du site (raccourci **F5** ou **Ctrl+R**).
- **Hors ligne** : si le site ne répond plus, un écran « Connexion au Studio interrompue » apparaît avec un bouton **Réessayer maintenant**. L'application retente automatiquement toutes les 12 secondes. La connexion est aussi vérifiée périodiquement quand le site est affiché.
- **Réglages** (roue crantée) :
  - **Démarrage automatique** : option **désactivée par défaut** pour lancer Le Studio à l'ouverture de Windows. Le réglage n'est actif que dans l'application Windows installée ; il s'appuie sur le mécanisme officiel de Windows (`app.setLoginItemSettings`).
  - **Mises à jour** : version installée, état de la vérification et bouton **Vérifier les mises à jour**.
- **Liens externes** : les liens du site qui sortent de `le-studio-lgk2jf.freebuff.site` (fichiers, vidéos, images) s'ouvrent dans le navigateur par défaut. La vue applicative reste sur le site.

## Installation côté Boss

1. Télécharger l'installateur : <https://github.com/JustThOriX/le-studio-desktop/releases/latest/download/Le-Studio-Setup.exe>.
2. Exécuter `Le-Studio-Setup.exe`. L'installation se fait pour l'utilisateur courant (pas besoin de droits administrateur) et lance l'application à la fin.
3. Si Windows affiche un avertissement SmartScreen (« éditeur inconnu »), cliquer sur **Informations complémentaires** puis **Exécuter quand même**. L'installateur n'est pas signé par un certificat commercial ; c'est attesté plus bas.
4. Rien d'autre à installer : ni clé, ni navigateur, ni base de données. Le poste de pilotage s'ouvre directement sur le site en ligne.

L'application se trouve ensuite dans le menu Démarrer et sur le Bureau, sous le nom **Le Studio**. Elle s'installe dans `%LOCALAPPDATA%\Programs\Le Studio` et se désinstalle depuis **Paramètres Windows → Applications**.

## Mises à jour de l'application elle-même

L'application utilise `electron-updater` avec les **GitHub Releases** du dépôt public `JustThOriX/le-studio-desktop`.

1. Au lancement (environ 4 secondes après l'ouverture), puis toutes les 6 heures, l'application vérifie si une version plus récente est publiée.
2. Si c'est le cas, elle télécharge l'installateur en arrière-plan et affiche une barre de progression discrète dans le bandeau.
3. Une fois le téléchargement terminé, le bandeau **« Une nouvelle version est prête »** apparaît avec deux choix :
   - **Redémarrer maintenant** : l'application se ferme, l'installateur s'exécute en silence et la nouvelle version se relance ;
   - **Plus tard** : la mise à jour s'installe automatiquement à la prochaine fermeture de l'application.
4. Le Boss n'a jamais à retélécharger ni à réinstaller à la main.

La mise à jour est vérifiée par `electron-updater` à partir du fichier `latest.yml` publié sur la release GitHub (empreinte SHA-512 de l'installateur). Seules les releases **publiées** (ni brouillon, ni pré-release) et dont le tag correspond à la version de `package.json` sont prises en compte.

### Publier une nouvelle version de l'application

Le déclenchement est automatique depuis GitHub Actions (`.github/workflows/release.yml`) :

1. Dans `desktop/` (ou la racine du dépôt `le-studio-desktop`), incrémenter la version :
   ```bash
   npm version patch --no-git-tag-version
   npm install --package-lock-only
   ```
   (`minor` ou `major` selon le changement ; le tag GitHub devra être `v` + cette version.)
2. Committer et pousser sur `main`. Le workflow construit l'installateur Windows et vérifie que l'application s'ouvre bien sur le site en ligne.
3. Dans GitHub, créer une **release publiée** sur le tag `vX.Y.Z` (par exemple `v1.0.1`). Le workflow se déclenche alors sur `release: published`, reconstruit l'installateur, refait la vérification, puis envoie sur la release :
   - `Le-Studio-Setup.exe` (installateur NSIS x64, nom fixe pour un lien de téléchargement stable) ;
   - `Le-Studio-Setup.exe.blockmap` (téléchargement différentiel) ;
   - `latest.yml` (flux lu par `electron-updater`).
4. Les applications installées voient la nouvelle version à leur prochaine vérification et l'installent sans réinstallation manuelle.

> Important : ne pas créer l'application avec un tag différent de `package.json` ; le workflow s'arrête si le tag ne correspond pas. Ne pas publier en pré-release.

### Publication manuelle (solution de repli)

Avec Node.js et un jeton GitHub (`repo` ou `contents: write`) sur une machine Windows :

```bash
cd desktop
npm install
GH_TOKEN=... npm run release:win
```

`electron-builder` construit et envoie lui-même `Le-Studio-Setup.exe`, son `.blockmap` et `latest.yml` sur la release du tag courant.

## Pourquoi le binaire est construit par GitHub Actions

Le poste de développement de ce projet est Linux sans Wine : `electron-builder` sait fabriquer le dossier Windows (`--dir`), mais l'empaquetage NSIS final a besoin d'exécuter des outils Windows. Le workflow GitHub Actions utilise donc un runner `windows-latest` officiel pour produire et vérifier le véritable installateur. Le même workflow peut être rejoué sur `workflow_dispatch`.

## Vérifications automatiques

À chaque poussée sur `main`, et à chaque release publiée, le workflow :

1. installe les dépendances avec `npm install` (versions directes épinglées dans `package.json`) et vérifie la syntaxe ;
2. construit `Le-Studio-Setup.exe` ;
3. lance l'exécutable construit avec `--smoke-test=<fichier>` : l'application démarre, charge réellement le site en ligne dans sa vue applicative, attend l'affichage des cartes d'amorçage, vérifie que l'API des productions répond et que les boutons de décision sont présents, puis écrit un rapport JSON. Le workflow échoue si ce rapport n'est pas `ok` ;
4. installe l'installateur en silence (`Le-Studio-Setup.exe /S`) et refait cette vérification avec l'application installée.

Lors d'une release publiée, un second job (`verify-update`) installe automatiquement la release précédente, lance son application installée et vérifie qu'elle détecte et télécharge la nouvelle version. À partir de la version 1.0.1, le test va jusqu'au bout : l'application appelle l'installation automatique, puis le job contrôle que l'exécutable installé est bien passé à la nouvelle version.

Modes de vérification intégrés à l'application :

- `--smoke-test=<fichier>` : ouvre le poste de pilotage, vérifie la coque, les polices, le site en ligne, les cartes et l'API, puis écrit un rapport JSON et se ferme ;
- `--smoke-update=<fichier>` : vérifie que l'application installée détecte et télécharge la dernière release, puis écrit un rapport et se ferme ;
- `--smoke-update-install=<fichier>` : même chose, puis lance réellement l'installation silencieuse et le redémarrage.

## Architecture du code

```text
desktop/
├─ package.json                 version, configuration electron-builder, publish GitHub
├─ package-lock.json
├─ build/
│  └─ icon.svg                  source de l'icône (icon.png et icon.ico sont générés au build)
├─ scripts/
│  └─ make-icon.mjs             génère build/icon.png et build/icon.ico avec sharp
├─ .github/workflows/release.yml
└─ src/
   ├─ main.js                   fenêtre, WebContentsView sur le site en ligne, état, mises à jour
   ├─ preload.js                pont sécurisé (contextBridge) entre la coque et le processus principal
   └─ renderer/
      ├─ index.html             structure du bandeau Jarvis, des voiles et des réglages
      ├─ styles.css             design sombre, réacteurs animés, adaptatif 960 → 1440 px et plus
      ├─ app.js                 horloge, états en ligne/hors ligne, mise à jour, réglages
      └─ fonts/
         ├─ familjen-grotesk.woff2
         ├─ rajdhani-500.woff2
         ├─ rajdhani-600.woff2
         ├─ rajdhani-700.woff2
         └─ share-tech-mono.woff2
```

Le dépôt GitHub public ne versionne ni les fichiers de police binaires ni le fichier `package-lock.json` : le workflow télécharge les polices depuis le site du Studio et vérifie leur empreinte SHA-256 avant chaque construction. Dans le projet local, les polices sont déjà dans `desktop/src/renderer/fonts/` et le fichier `package-lock.json` est présent.

Points techniques :

- La coque locale est une page statique sans dépendance réseau. Le site est chargé dans un `WebContentsView` placé sous le bandeau ; la hauteur du bandeau et du tiroir de réglages lui est communiquée par IPC pour qu'il occupe toujours toute la largeur et la hauteur restantes.
- Le processus de rendu de la coque est isolé (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) et protégé par une CSP stricte. Aucune API Node n'est exposée au site.
- La vue du site tourne dans une session persistante séparée, avec toutes les permissions refusées, navigation limitée à l'origine du site et ouverture des liens externes dans le navigateur du système.
- Aucune clé d'écriture du Studio n'est stockée dans l'application : consulter et valider ne demande pas de clé.
- L'installateur n'est pas signé par un certificat de code : SmartScreen peut afficher un avertissement. Pour le supprimer, il faudra un certificat de signature de code Windows et l'ajouter aux secrets GitHub (`CSC_LINK`, `CSC_KEY_PASSWORD`), puis retirer `signExecutable: false` de `package.json`.

## Développement local

```bash
cd desktop
npm install
npm start            # lance Electron avec la coque et le site en ligne
npm run check        # vérifie la syntaxe des fichiers JavaScript
npm run build:win    # installateur NSIS Windows (nécessite Windows, ou Linux avec Wine)
```

Sur Linux sans Wine, `npm run build:win` échoue à l'étape NSIS ; c'est le workflow GitHub Actions sur `windows-latest` qui fait foi.

## Limites connues

- Windows x64 uniquement (pas de build ARM64 ni 32 bits).
- L'application n'affiche pas le site hors ligne : sans réseau, elle montre l'écran de reconnexion. Le site reste disponible dans un navigateur si besoin.
- L'installateur n'est pas signé (voir plus haut) ; l'application n'utilise pas de certificat.
- Les mises à jour automatiques dépendent de la disponibilité de GitHub Releases.
- Le démarrage automatique n'est proposé que dans l'application Windows installée ; il est désactivé par défaut.
