<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · [日本語](ja.md) · **Deutsch** · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

# Was ist N27?

N27 reduziert doppelte Abhängigkeitsdateien von Node-Projekten auf demselben Volume. Jedes Projekt behält seine Lockdatei und seine Versionen.


Die globale npm-Installation wird empfohlen; eine manuelle Windows-Installation bleibt verfügbar. [Installation](../../README.md#installation)

## Schnellstart

Node.js 22 oder neuer ist erforderlich. Öffne ein Terminal im N27-Quellordner. Die Demo erstellt zwei temporäre Projekte und installiert zuerst online, danach offline.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node gibt `true` aus; danach folgt die Speicheranalyse. Der erste Durchlauf braucht Internet. Diese Alpha wird aus dem Quellcode installiert.

![Windows-Ausgabe](../assets/n27-terminal-demo.svg)

### Schritt für Schritt

Das Beispiel zeigt, welche Dateien beide Projekte teilen und was die Messwerte bedeuten. [Beispiel mit zwei Projekten](../quick-start.md)

## Befehle

Führe diese Befehle im Zielprojekt aus. Den Kurzbefehl kannst du vorher im N27-Quellordner mit `npm link --ignore-scripts` aktivieren.

| CLI | Action |
| --- | --- |
| `n27 install` | Abhängigkeiten des aktuellen Projekts installieren. |
| `n27 add is-odd@3.0.1 -E` | Eine Abhängigkeit hinzufügen und die Version festlegen. |
| `n27 audit [project ...]` | Ein oder mehrere Projekte schreibgeschützt analysieren. |
| `n27 store path` | Den für dieses Projekt aktiven Speicher anzeigen. |
| `n27 import` | Eine npm-Lockdatei importieren und das Original behalten. |

## Funktionsweise

N27 verwendet pnpm zur Installation. Gleiche Dateien können auf demselben Volume gemeinsam gespeichert werden, ohne die Versionen der Projekte zu vereinheitlichen. Die Analyse löscht nichts.

![Entwurfsdiagramm](../assets/n27-shared-versions.svg)

## Vor der Migration

Zuerst in einer sauberen Kopie testen und den Migrationsleitfaden lesen. Zwischen Volumes können Dateien kopiert werden. Installationsskripte sind in der Alpha deaktiviert. [Migration](../quick-start.md#migrate-an-npm-project)

## Feedback und Beiträge

Betreuung: [9527SI](https://github.com/9527SI). Verwende die Vorlagen für Fehlerberichte und Vorschläge. [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## Version und Lizenz

`0.1.0-alpha.2` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE). Lokale Alpha, noch nicht auf npm veröffentlicht.
