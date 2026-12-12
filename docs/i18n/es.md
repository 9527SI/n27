<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · [日本語](ja.md) · [Deutsch](de.md) · **Español** · [Français](fr.md) · [Русский](ru.md)

[**Vista previa en GitHub 0.1.0-alpha.3**](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.3) · [SHA-256](../releases.md#verify-a-download)

# ¿Qué es N27?

N27 reduce los archivos de dependencias duplicados entre proyectos Node de un mismo volumen. Cada proyecto conserva sus versiones y su archivo de bloqueo.

Solo necesitas Node.js 22 o posterior para analizar proyectos desde el código fuente. Para instalar paquetes, configura el motor como se indica abajo. [Instalación](../../README.md#installation)

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
~~~

## Inicio rápido

Se necesita Node.js 22 o posterior. Abre una terminal en la carpeta de código fuente de N27. La demostración crea dos proyectos temporales e instala primero en línea y luego sin conexión.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node devuelve `true` y después se muestra la auditoría. La primera ejecución requiere internet. Esta versión alfa se instala desde el código fuente.

![Salida real en Windows](../assets/n27-terminal-demo.svg)

### Pruébalo paso a paso

El ejemplo muestra qué archivos comparten los dos proyectos y cómo interpretar la auditoría. [Ejemplo con dos proyectos](../quick-start.md)

## Comandos

Ejecuta estos comandos en el proyecto de destino. Si prefieres el comando corto, puedes habilitarlo antes desde las fuentes de N27 con `npm link --ignore-scripts`.

| CLI | Action |
| --- | --- |
| `n27 install` | Instala las dependencias del proyecto actual. |
| `n27 add is-odd@3.0.1 -E` | Añade una dependencia y fija su versión. |
| `n27 audit --children ../projects` | (Código fuente) Analiza los proyectos instalados en las subcarpetas inmediatas. |
| `n27 doctor --redact ../web ../api` | Comprueba la estructura, la migración y el volumen del almacén antes de instalar. |
| `n27 audit [project ...]` | Inspecciona uno o más proyectos sin modificar archivos. |
| `n27 audit --top 5 ../web ../api` | Muestra los cinco grupos con más bytes duplicados. |
| `n27 audit --links-only ../web ../api` | Cuenta enlaces duros sin leer el contenido de los archivos. |
| `n27 audit --redact --json ../web ../api` | Exporta un informe sin rutas de proyectos ni archivos. |
| `n27 refs --package is-number ../web ../api` | Consulta dependencias directas y transitivas. |
| `n27 install --offline --frozen-lockfile` | Instala sin conexión con el archivo de bloqueo y el almacén ya preparado. |
| `n27 store path` | Muestra el almacén activo del proyecto. |
| `n27 import` | Importa un archivo de bloqueo de npm y conserva el original. |

## Cómo funciona

N27 usa pnpm para instalar. Los archivos idénticos pueden compartir espacio en el mismo volumen sin que los proyectos usen las mismas versiones. La auditoría no borra archivos.

![Diagrama de diseño](../assets/n27-shared-versions.svg)

## Antes de migrar

Prueba primero en una copia limpia y lee la guía. Entre volúmenes puede haber copias. La versión alfa no ejecuta los scripts de instalación. [Guía de migración](../quick-start.md#migrate-an-npm-project)

## Comentarios y contribuciones

Mantenimiento: [9527SI](https://github.com/9527SI). Usa las plantillas de errores y sugerencias. [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## Versión y licencia

Código fuente `0.1.0-alpha.4` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE). El paquete aún no está publicado en el registro npm.
