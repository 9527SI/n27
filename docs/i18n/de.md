<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · [日本語](ja.md) · **Deutsch** · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

[**GitHub-Releases**](https://github.com/9527SI/n27/releases) · [SHA-256](../releases.md#verify-a-download) · [Interaktiver Vergleich](https://9527si.github.io/n27/) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

# Wie viele Kopien von TypeScript liegen auf deiner Festplatte?

N27 reduziert doppelte Abhängigkeitsdateien von Node-Projekten auf demselben Volume. Jedes Projekt behält seine Lockdatei und seine Versionen.

**Ohne globale Installation ausprobieren.** Führe den Befehl mit Node.js 22 oder neuer und npm in einem neuen, leeren Ordner außerhalb deiner Projekte aus. npm lädt bei Bedarf die angegebene CLI-Version in seinen Cache.

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

Jede Test-App sollte **42** zurückgeben. Unterstützt das Volume Hardlinks, vergleiche die beiden Werte in der Zeile **By file ID**. N27 entfernt danach die Test-Apps und ihren temporären Store.

Für den ersten Scan genügt eine Datei. Lade [N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) herunter und [prüfe die SHA-256-Summe](../releases.md#verify-a-download). Ab Node.js 22 läuft die Prüfung offline. Ersetze die beiden Pfade durch Projekte mit vorhandenem `node_modules`.

~~~sh
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --link-scope --allocation --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

Welches Paket ist das größte? Mit [`scan ../projects --measure --largest-packages 5 --summary`](../audit.md#rank-packages-across-a-folder) prüfst du einen ganzen Ordner. Paketnamen bleiben verborgen, bis du `--package-names` hinzufügst.

Mit [`scan ../projects --measure --top 10 --html`](../audit.md#save-a-folder-report) bekommst du einen Offlinebericht ohne Pfade oder Paketnamen. Speichere die Ausgabe in einer neuen HTML-Datei. Bei Exitcode 2 ist die Analyse unvollständig.

Mit [`--exclude archive`](../audit.md#exclude-project-folders) lässt du den Unterordner `archive` aus. Er muss im Scanordner vorhanden sein. Für weitere Ordner kannst du die Option wiederholen.

Mit [`--max-read-bytes 67108864`](../audit.md#limit-content-reads) liest N27 beim Inhaltsvergleich höchstens 64 MiB für die Hashberechnung über alle Projekte und den Paketspeicher hinweg. Würde der nächste Lesevorgang das Limit überschreiten, stoppt N27 ohne Bericht.

[Alle Inspect-Befehle](../inspect.md) · [Installation der vollständigen CLI](../../README.md#installation)

Mit Node.js 22 oder neuer kannst du die Version 0.3.0 von [npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) installieren, wenn der Befehl `n27` noch frei ist.

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

**[N27 für Codex und Claude Code](../agents.md)** · [Befehle und Prompts für den gewählten Assistenten kopieren](https://9527si.github.io/n27/#agents)

Ab alpha.13 zeigt `n27 skill install` in der vollständigen CLI eine Vorschau. Mit `n27 skill install --apply` richtest du Codex für neue Projekte ein. Für Claude Code ergänze `--agent claude`. `n27 scan ./projects --measure` misst installierte Abhängigkeiten, ohne Dateien zu ändern. Pfade bleiben standardmäßig verborgen.

Ab alpha.15 zeigt [`n27 scan ./projects --measure --package typescript`](../audit.md#find-one-package-across-projects), wie viele Projekte TypeScript enthalten und wie viele Bytes sie gemeinsam nutzen. Die Prüfung liest keine Dateiinhalte.

### Aus dem Quellcode ausführen

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --package typescript ../web ../api
~~~

Mit [`--top-packages 5`](../audit.md#rank-packages) findest du die Pakete mit den meisten doppelten Bytes. Kopien ohne eindeutige Zuordnung stehen separat. `--redact` blendet die Paketnamen aus.

In [drei Testprojekten unter Windows](../performance.md#file-sharing) sank die nach Datei-ID gezählte Datenmenge mit Hardlinks von 67,69 auf 22,59 MiB. Der externe Speicher ist ausgenommen. Wie viel Platz tatsächlich frei wird, hängt vom Dateisystem ab.

## Schnellstart

Du hast die vollständige CLI? Mit `n27 demo` vergleichst du Kopien und Hardlinks offline in temporären Projekten.

Node.js 22 oder neuer ist erforderlich. Öffne ein Terminal im N27-Quellordner. Die Demo erstellt zwei temporäre Projekte und installiert zuerst online, danach offline.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node gibt `true` aus. Danach folgt die Speicheranalyse. Nur der erste Durchlauf braucht Internet.

![Windows-Ausgabe](../assets/n27-terminal-demo.svg)

### Schritt für Schritt

Das Beispiel zeigt, welche Dateien beide Projekte teilen und was die Messwerte bedeuten. [Beispiel mit zwei Projekten](../quick-start.md)

## Befehle

Mit der vollständigen GitHub-Version 0.3.0 zeigt `n27 optimize ./projects --preview` die geschätzte Ersparnis samt Sicherungsaufwand. `n27 demo --share` testet die Wiederherstellung offline. [Anleitung](../optimize.md) · [Messung mit npm und Sicherung](../performance.md#existing-npm-installs)

Führe diese Befehle im Zielprojekt aus. Den Kurzbefehl kannst du vorher im N27-Quellordner mit `npm link --ignore-scripts` aktivieren.

| CLI | Zweck |
| --- | --- |
| `n27 install` | Abhängigkeiten des aktuellen Projekts installieren. |
| `n27 doctor --prod` → `n27 install --prod` | Eine neue Bereitstellungskopie prüfen und mit fester pnpm-Lockdatei ohne Entwicklungsabhängigkeiten installieren. |
| `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` | [Optionale Pakete auslassen](../migration.md#optional-dependencies). Teste die Anwendung in einer neuen Bereitstellungskopie. |
| `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` | Ab alpha.7 erkennt das [Größenlimit nach Datei-ID](../audit.md#limit-total-file-size) bereits eine installierte Compilerkopie im Zielordner. |
| `n27 add is-odd@3.0.1 -E` | Eine Abhängigkeit hinzufügen und die Version festlegen. |
| `n27 audit --children ../projects` | Direkte Unterordner mit installierten Projekten schreibgeschützt prüfen. |
| `n27 doctor --redact ../web ../api` | Projektlayout, mögliche Migration und Speicherlaufwerk vor der Installation prüfen. |
| [`n27 doctor --installed --redact ../web`](../migration.md#check-installed-dependencies) | Prüfen, ob die benötigten direkten pnpm-Pakete vorhanden sind. Externe Linkziele bleiben ungeprüft. Ab alpha.12. |
| `n27 audit [project ...]` | Ein oder mehrere Projekte schreibgeschützt analysieren. |
| `n27 audit --top 5 ../web ../api` | Die fünf größten Gruppen nach mehrfach belegten Bytes anzeigen. |
| `n27 audit --package typescript ../web ../api` | Nur die installierten TypeScript-Dateien vergleichen. |
| `n27 audit --html --top 5 ../web ../api` | Offline-Bericht ohne Paketnamen und Pfade ausgeben. |
| `n27 backups --measure --redact` | Gesicherte npm-Dateien prüfen und alte Abhängigkeiten messen. |
| `n27 backups --compare --redact` | Ab alpha.10 den gemeinsamen und den getrennten Platzbedarf der aktuellen Installation und der Sicherungen messen. |
| `n27 install --import-method clone-or-copy` | Für einen neuen Checkout unabhängige Dateien anfordern. |
| `n27 audit --links-only ../web ../api` | Hardlinks zählen, ohne Dateiinhalte zu lesen. |
| `n27 audit --links-only --largest-packages 5 ../web ../api` | Die größten Pakete ermitteln. Jede Datei-ID zählt einmal. |
| `n27 audit --links-only --project-sharing ../web ../api` | [Gemeinsame Dateien](../audit.md#compare-sharing-across-projects) und die nur in einem Projekt erfassten Bytes vergleichen. Ab alpha.12 zeigt `--include-store ../store --compare-store` anstelle von `--links-only` auch die separaten Kopien pro Projekt. |
| `n27 audit --links-only --link-scope ../web` | Dateien mit [Hardlinks außerhalb der Auswahl](../audit.md#check-for-links-outside-a-scan) erkennen. |
| `n27 audit --links-only --include-store ../store ../web` | [Projekt und pnpm-Speicher zusammen messen](../audit.md#include-a-shared-store). Gemeinsame Dateien zählen nur einmal. |
| `n27 audit --links-only --include-store ../store --max-combined-bytes 262144000 ../web` | Projekte und gewählten Store zusammen auf 250 MiB begrenzen. Ab alpha.10 verfügbar. |
| `n27 audit --redact --json ../web ../api` | Einen Bericht ohne Projekt- und Dateipfade exportieren. |
| `n27 refs --package is-number ../web ../api` | Direkte und transitive Abhängigkeiten anzeigen. |
| `n27 refs --why is-number ../web` | Beispielpfade von direkten Abhängigkeiten zum Paket anzeigen. |
| `n27 install --offline --frozen-lockfile` | Mit vorhandener Lockdatei und gefülltem Speicher offline installieren. |
| `n27 store path` | Den für dieses Projekt aktiven Speicher anzeigen. |
| `n27 audit --include-store ../store --compare-store --progress ../web` | Dateikopien mit gleichem Inhalt im Store auf demselben Volume finden und den Fortschritt anzeigen. Ab alpha.11. |
| [`n27 audit --include-store ../store --compare-store --largest-packages 5 ../web`](../audit.md#store-matches-by-package) | Bei den fünf größten Paketen prüfen, wie viele Bytes als separate Kopien im Store vorliegen. Ab alpha.12. |
| `n27 audit --links-only --package typescript --expect-folder absent ../runtime` | Prüfen, ob TypeScript auch als indirekte Abhängigkeit im Zielverzeichnis fehlt. Ab alpha.11. |
| [`n27 runtime ../runtime`](../migration.md#prepare-an-offline-runtime) | Ab alpha.11 installiert die vollständige CLI die Laufzeitpakete offline in einem neuen Ordner. Voraussetzung sind ein Einzelprojekt mit pnpm-10-Lockdatei und Registry-Pakete im lokalen Store. Build-Dateien ergänzen und testen. |
| `n27 demo` | Kopien und Hardlinks offline in temporären Apps vergleichen. Ab alpha.10 verfügbar. |
| `n27 lock` | Erste pnpm-Lockdatei ohne Installation erstellen. Ab alpha.10 für neue Projekte ohne Lockdateien und ohne `node_modules`. |
| `n27 import` | Eine npm-Lockdatei importieren und das Original behalten. |

## Funktionsweise

N27 verwendet pnpm zur Installation. Gleiche Dateien können auf demselben Volume gemeinsam gespeichert werden, ohne die Versionen der Projekte zu vereinheitlichen. Die Analyse löscht nichts.

![Entwurfsdiagramm](../assets/n27-shared-versions.svg)

## Vor der Migration

> Verwende für die [Migration von npm](../migration.md#preview-then-decide) alpha.10 oder neuer und unter Windows lange Verzeichnisnamen. Bewahre die ursprüngliche Installation als Sicherung auf.

Zuerst in einer sauberen Kopie testen und den Migrationsleitfaden lesen. Zwischen Volumes können Dateien kopiert werden. Installationsskripte sind in der Alpha deaktiviert. [Migration](../quick-start.md#migrate-an-npm-project)

## Feedback und Beiträge

Betreuung: [9527SI](https://github.com/9527SI). Verwende die Vorlagen für Fehlerberichte und Vorschläge. [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## Version und Lizenz

Quellcode `0.3.0` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE) · [API](../api.md) `@9527si/n27` · CLI `n27`
