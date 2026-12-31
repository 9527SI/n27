<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · [日本語](ja.md) · [Deutsch](de.md) · [Español](es.md) · **Français** · [Русский](ru.md)

[**Versions sur GitHub**](https://github.com/9527SI/n27/releases) · [SHA-256](../releases.md#verify-a-download) · [Comparaison interactive](https://9527si.github.io/n27/) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

# Combien de copies de TypeScript occupent votre disque ?

N27 réduit les fichiers de dépendances en double entre projets Node d’un même volume. Chaque projet garde son fichier de verrouillage et ses versions.

**Essayez N27 sans installation globale.** Avec Node.js 22 ou une version plus récente et npm, exécutez cette commande dans un nouveau dossier vide en dehors de vos projets. Si nécessaire, npm télécharge la version indiquée de la CLI et la conserve dans son cache.

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

Chaque application temporaire doit renvoyer **42**. Si le volume accepte les liens physiques, comparez les deux valeurs de la ligne **By file ID**. N27 supprime ensuite les applications de démonstration et leur dépôt temporaire.

Téléchargez [N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) et [vérifiez sa somme SHA-256](../releases.md#verify-a-download). Ce fichier suffit pour une première analyse hors ligne avec Node.js 22 ou une version plus récente. Remplacez les deux chemins par ceux de vos projets contenant `node_modules`.

~~~sh
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --link-scope --allocation --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

Quel paquet prend le plus de place ? Lancez [`scan ../projects --measure --largest-packages 5 --summary`](../audit.md#rank-packages-across-a-folder) sur un dossier de projets. Ajoutez `--package-names` pour afficher les noms sur votre machine.

Avec [`scan ../projects --measure --top 10 --html`](../audit.md#save-a-folder-report), le rapport masque les chemins et les noms de paquets. Enregistrez la sortie dans un nouveau fichier HTML. Le code de sortie 2 indique une analyse partielle.

Ajoutez [`--exclude archive`](../audit.md#exclude-project-folders) pour ignorer le sous-dossier `archive`. Il doit exister dans le dossier analysé. Répétez l’option pour chaque sous-dossier à exclure.

Pour comparer les contenus, ajoutez [`--max-read-bytes 67108864`](../audit.md#limit-content-reads) afin de limiter les lectures pour le hachage à 64 Mio au total, projets et magasin compris. Si la lecture suivante dépasse ce seuil, N27 s’arrête sans produire de rapport.

[Commandes d’Inspect](../inspect.md) · [Installer la CLI complète](../../README.md#installation)

Avec Node.js 22 ou une version plus récente, installez la version stable depuis [npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) si la commande `n27` est libre.

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

**[N27 pour Codex et Claude Code](../agents.md)** · [Copier les commandes et les consignes pour votre assistant](https://9527si.github.io/n27/#agents)

Depuis alpha.13, la CLI complète propose `n27 skill install` pour prévisualiser les changements et `n27 skill install --apply` pour configurer Codex. Pour Claude Code, ajoutez `--agent claude`. Avec `n27 scan ./projects --measure`, mesurez les dépendances installées sans modifier les fichiers. Les chemins sont masqués par défaut.

Depuis alpha.15, [`n27 scan ./projects --measure --package typescript`](../audit.md#find-one-package-across-projects) indique combien de projets contiennent TypeScript et combien d’octets ils partagent, sans lire le contenu des fichiers.

### Exécution à partir des sources

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --package typescript ../web ../api
~~~

[`--top-packages 5`](../audit.md#rank-packages) classe les paquets selon la taille des copies supplémentaires. Les copies sans attribution unique sont comptées à part. `--redact` masque les noms.

Sur [trois projets de test sous Windows](../performance.md#file-sharing), les liens physiques ont réduit le volume compté par identifiant de fichier de 67,69 à 22,59 Mio. Le magasin externe est exclu. L’espace réellement libéré dépend du système de fichiers.

## Démarrage rapide

Avec la CLI complète, lancez `n27 demo` pour comparer des copies et des liens physiques hors ligne dans des projets temporaires.

Node.js 22 ou plus récent est requis. Ouvrez un terminal dans le dossier des sources de N27. La démo crée deux projets temporaires et installe d’abord en ligne, puis hors connexion.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node affiche `true`, puis les résultats de l’audit. La première exécution nécessite une connexion Internet.

![Sortie réelle sous Windows](../assets/n27-terminal-demo.svg)

### Essayer pas à pas

Le guide montre comment vérifier les fichiers partagés et comment lire les chiffres de l’audit. [Exemple à deux projets](../quick-start.md)

## Commandes

Avec la CLI complète GitHub 0.3.0, `n27 optimize ./projects --preview` estime le gain et la taille des sauvegardes. Testez `n27 demo --share` hors ligne. [Guide](../optimize.md) · [Gain mesuré avec npm, sauvegarde comprise](../performance.md#existing-npm-installs)

Exécutez ces commandes à la racine du projet cible. Pour activer la commande courte, exécutez d’abord `npm link --ignore-scripts` dans les sources de N27.

| CLI | Fonction |
| --- | --- |
| `n27 install` | Installer les dépendances du projet courant. |
| `n27 doctor --prod` → `n27 install --prod` | Vérifier une copie de déploiement vierge et omettre les dépendances de développement en conservant le fichier de verrouillage pnpm. |
| `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` | [Omettre les paquets facultatifs](../migration.md#optional-dependencies). Testez l’application dans une copie vierge. |
| `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` | À partir de la version alpha.7, une [limite par identifiant de fichier](../audit.md#limit-total-file-size) permet de détecter une seule copie du compilateur lors du déploiement. |
| `n27 add is-odd@3.0.1 -E` | Ajouter une dépendance et fixer sa version. |
| `n27 audit --children ../projects` | Analyser les projets installés dans les sous-dossiers directs. |
| `n27 doctor --redact ../web ../api` | Vérifier la structure, les besoins de migration et le volume du magasin avant installation. |
| [`n27 doctor --installed --redact ../web`](../migration.md#check-installed-dependencies) | Vérifier les dépendances directes requises par l’installation pnpm. Contrôler les cibles externes séparément. Dès alpha.12. |
| `n27 audit [project ...]` | Inspecter un ou plusieurs projets en lecture seule. |
| `n27 audit --top 5 ../web ../api` | Afficher les cinq groupes qui comptent le plus d’octets dupliqués. |
| `n27 audit --package typescript ../web ../api` | Comparer uniquement les fichiers TypeScript installés. |
| `n27 audit --html --top 5 ../web ../api` | Produire un rapport hors ligne sans noms ni chemins. |
| `n27 backups --measure --redact` | Vérifier les sauvegardes npm et mesurer les anciennes dépendances. |
| `n27 backups --compare --redact` | Dès alpha.10, comparer l’installation actuelle aux sauvegardes en comptant une seule fois les fichiers partagés. |
| `n27 install --import-method clone-or-copy` | Demander des fichiers indépendants dans une copie propre du projet. |
| `n27 audit --links-only ../web ../api` | Compter les liens physiques sans lire le contenu des fichiers. |
| `n27 audit --links-only --largest-packages 5 ../web ../api` | Repérer les paquets les plus lourds en comptant une fois chaque identifiant de fichier. |
| `n27 audit --links-only --project-sharing ../web ../api` | [Comparer les fichiers partagés](../audit.md#compare-sharing-across-projects) et les octets propres à chaque projet. Dès alpha.12, remplacez `--links-only` par `--include-store ../store --compare-store` pour repérer les copies par projet. |
| `n27 audit --links-only --link-scope ../web` | Détecter les [liens physiques hors sélection](../audit.md#check-for-links-outside-a-scan). |
| `n27 audit --links-only --include-store ../store ../web` | [Mesurer le projet et le magasin pnpm](../audit.md#include-a-shared-store) en comptant une seule fois les fichiers partagés. |
| `n27 audit --links-only --include-store ../store --max-combined-bytes 262144000 ../web` | Limiter les projets et le magasin sélectionné à un total de 250 MiB. Dès alpha.10. |
| `n27 audit --redact --json ../web ../api` | Exporter un rapport sans chemins de projets ni de fichiers. |
| `n27 refs --package is-number ../web ../api` | Lister les dépendances directes et transitives. |
| `n27 refs --why is-number ../web` | Afficher des exemples de chemins depuis les dépendances directes. |
| `n27 install --offline --frozen-lockfile` | Installer hors ligne avec le fichier de verrouillage et le magasin déjà alimenté. |
| `n27 store path` | Afficher le magasin utilisé par le projet. |
| `n27 audit --include-store ../store --compare-store --progress ../web` | Repérer les copies identiques aux fichiers du magasin sur le même volume et suivre la progression. Dès alpha.11. |
| [`n27 audit --include-store ../store --compare-store --largest-packages 5 ../web`](../audit.md#store-matches-by-package) | Mesurer les copies distinctes des fichiers du magasin dans chacun des cinq paquets les plus lourds. Dès alpha.12. |
| `n27 audit --links-only --package typescript --expect-folder absent ../runtime` | Vérifier que le dossier de déploiement ne contient pas TypeScript, même comme dépendance indirecte. Dès alpha.11. |
| [`n27 runtime ../runtime`](../migration.md#prepare-an-offline-runtime) | Dès alpha.11, la CLI complète installe les dépendances de production hors ligne dans un nouveau dossier. Il faut un projet autonome avec un fichier de verrouillage pnpm 10 et les paquets du registre en cache. Ajoutez les fichiers compilés et testez l’application. |
| `n27 demo` | Comparer des copies et des liens physiques hors ligne dans des applications temporaires. Dès alpha.10. |
| `n27 lock` | Créer le premier fichier de verrouillage pnpm sans installer les dépendances. Dès alpha.10, dans un projet sans fichier de verrouillage ni `node_modules`. |
| `n27 import` | Importer un fichier de verrouillage npm sans supprimer l’original. |

## Fonctionnement

N27 utilise pnpm pour l’installation. Les mêmes fichiers peuvent partager l’espace disque sur le même volume sans imposer les mêmes versions aux projets. L’audit ne supprime rien.

![Schéma de conception](../assets/n27-shared-versions.svg)

## Avant de migrer

> Pour [migrer depuis npm](../migration.md#preview-then-decide), utilisez la version alpha.10 ou ultérieure et des noms de dossiers longs sous Windows. Conservez une copie de l’installation d’origine.

Consultez le guide et testez dans une copie propre. Entre volumes, des copies peuvent être créées. Les scripts d’installation sont désactivés dans cette version alpha. [Guide de migration](../quick-start.md#migrate-an-npm-project)

## Retours et contributions

Maintenance: [9527SI](https://github.com/9527SI). Utilisez les modèles de signalement et de proposition. [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## Version et licence

Code source `0.3.0` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE) · [API](../api.md) `@9527si/n27` · CLI `n27`
