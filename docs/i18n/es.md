<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · [日本語](ja.md) · [Deutsch](de.md) · **Español** · [Français](fr.md) · [Русский](ru.md)

[**Versiones en GitHub**](https://github.com/9527SI/n27/releases) · [SHA-256](../releases.md#verify-a-download) · [Comparación interactiva](https://9527si.github.io/n27/) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

# ¿Cuántas copias de TypeScript hay en tu disco?

N27 reduce los archivos de dependencias duplicados entre proyectos Node de un mismo volumen. Cada proyecto conserva sus versiones y su archivo de bloqueo.

**Pruébalo sin instalarlo de forma global.** Con Node.js 22 o posterior y npm, ejecuta este comando en una carpeta nueva y vacía fuera de tus proyectos. Si hace falta, npm descarga la versión indicada de la CLI y la guarda en caché.

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

Cada aplicación temporal debe devolver **42**. Si el volumen admite enlaces físicos, compara los dos valores de la fila **By file ID**. N27 elimina las aplicaciones de prueba y su almacén temporal al terminar.

Para empezar, descarga [N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) y [verifica su SHA-256](../releases.md#verify-a-download). Solo necesitas este archivo y Node.js 22 o posterior. El análisis funciona sin conexión. Sustituye las dos rutas por las de tus proyectos con `node_modules`.

~~~sh
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --link-scope --allocation --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

¿Qué paquete ocupa más espacio? Usa [`scan ../projects --measure --largest-packages 5 --summary`](../audit.md#rank-packages-across-a-folder) para revisar una carpeta entera. Añade `--package-names` solo si quieres ver los nombres en tu equipo.

Usa [`scan ../projects --measure --top 10 --html`](../audit.md#save-a-folder-report) para crear un informe sin rutas ni nombres de paquetes. Guarda la salida en un archivo HTML nuevo. El código de salida 2 indica un análisis parcial.

Añade [`--exclude archive`](../audit.md#exclude-project-folders) para omitir la subcarpeta `archive`. Debe existir dentro de la carpeta elegida. Repite la opción para excluir otras carpetas.

Añade [`--max-read-bytes 67108864`](../audit.md#limit-content-reads) al comparar contenidos para leer hasta 64 MiB en total al calcular los hashes de los proyectos y el almacén. Si la siguiente lectura supera el límite, N27 se detiene sin emitir un informe.

[Comandos de Inspect](../inspect.md) · [Instalar la CLI completa](../../README.md#installation)

Con Node.js 22 o posterior, instala la versión estable desde [npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) si el comando `n27` está libre.

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

**[N27 para Codex y Claude Code](../agents.md)** · [Copiar comandos e instrucciones para tu asistente](https://9527si.github.io/n27/#agents)

Desde alpha.13, usa `n27 skill install` en la CLI completa para ver qué se instalará y `n27 skill install --apply` para configurar Codex. Para Claude Code añade `--agent claude`. Con `n27 scan ./projects --measure` puedes medir las dependencias instaladas sin cambiar archivos. Las rutas se ocultan de forma predeterminada.

Desde alpha.15, [`n27 scan ./projects --measure --package typescript`](../audit.md#find-one-package-across-projects) muestra cuántos proyectos contienen TypeScript y cuántos bytes comparten, sin leer el contenido de los archivos.

### Ejecutar desde el código fuente

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --package typescript ../web ../api
~~~

[`--top-packages 5`](../audit.md#rank-packages) muestra los paquetes con más bytes duplicados. Las copias sin un nombre de paquete inequívoco se cuentan aparte. Usa `--redact` para ocultar los nombres.

En [tres proyectos de prueba en Windows](../performance.md#file-sharing), los enlaces físicos redujeron el tamaño por ID de archivo de 67,69 a 22,59 MiB. La medición excluye el almacén externo. El espacio libre real depende del sistema de archivos.

## Inicio rápido

Con la CLI completa, ejecuta `n27 demo` para comparar copias y enlaces físicos sin conexión en proyectos temporales.

Se necesita Node.js 22 o posterior. Abre una terminal en la carpeta de código fuente de N27. La demostración crea dos proyectos temporales e instala primero en línea y luego sin conexión.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node devuelve `true` y después se muestra la auditoría. La primera ejecución requiere internet.

![Salida real en Windows](../assets/n27-terminal-demo.svg)

### Pruébalo paso a paso

El ejemplo muestra qué archivos comparten los dos proyectos y cómo interpretar la auditoría. [Ejemplo con dos proyectos](../quick-start.md)

## Comandos

Con la CLI completa de GitHub 0.3.0, `n27 optimize ./projects --preview` estima el ahorro y el coste de recuperación. Prueba `n27 demo --share` sin conexión. [Guía](../optimize.md) · [Ahorro medido con npm y copia de recuperación](../performance.md#existing-npm-installs)

Ejecuta estos comandos en el proyecto de destino. Si prefieres el comando corto, puedes habilitarlo antes desde las fuentes de N27 con `npm link --ignore-scripts`.

| CLI | Objetivo |
| --- | --- |
| `n27 install` | Instala las dependencias del proyecto actual. |
| `n27 doctor --prod` → `n27 install --prod` | Comprobar una copia limpia para el despliegue y omitir las dependencias de desarrollo sin cambiar el archivo de bloqueo de pnpm. |
| `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` | [Omitir paquetes opcionales](../migration.md#optional-dependencies). Prueba la aplicación en una copia limpia. |
| `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` | Desde alpha.7 puedes detectar una sola copia del compilador en el despliegue con un [límite por ID de archivo](../audit.md#limit-total-file-size). |
| `n27 add is-odd@3.0.1 -E` | Añade una dependencia y fija su versión. |
| `n27 audit --children ../projects` | Analiza los proyectos instalados en las subcarpetas inmediatas. |
| `n27 doctor --redact ../web ../api` | Comprueba la estructura, la migración y el volumen del almacén antes de instalar. |
| [`n27 doctor --installed --redact ../web`](../migration.md#check-installed-dependencies) | Comprobar los paquetes directos requeridos por la instalación de pnpm. Los enlaces externos se revisan por separado. Desde alpha.12. |
| `n27 audit [project ...]` | Inspecciona uno o más proyectos sin modificar archivos. |
| `n27 audit --top 5 ../web ../api` | Muestra los cinco grupos con más bytes duplicados. |
| `n27 audit --package typescript ../web ../api` | Comparar solo los archivos instalados de TypeScript. |
| `n27 audit --html --top 5 ../web ../api` | Generar un informe sin conexión que omite nombres y rutas. |
| `n27 backups --measure --redact` | Verificar las copias de npm y medir las dependencias antiguas. |
| `n27 backups --compare --redact` | Desde alpha.10, comparar el tamaño de la instalación actual con el de las copias y contar una sola vez los archivos compartidos. |
| `n27 install --import-method clone-or-copy` | Solicitar archivos independientes en una copia limpia del proyecto. |
| `n27 audit --links-only ../web ../api` | Cuenta enlaces duros sin leer el contenido de los archivos. |
| `n27 audit --links-only --largest-packages 5 ../web ../api` | Muestra los paquetes más grandes contando cada ID de archivo una vez. |
| `n27 audit --links-only --project-sharing ../web ../api` | [Compara los archivos compartidos](../audit.md#compare-sharing-across-projects) y los bytes exclusivos de cada proyecto. Desde alpha.12, sustituye `--links-only` por `--include-store ../store --compare-store` para localizar copias por proyecto. |
| `n27 audit --links-only --link-scope ../web` | Detecta [enlaces físicos fuera de la selección](../audit.md#check-for-links-outside-a-scan). |
| `n27 audit --links-only --include-store ../store ../web` | [Suma el proyecto y el almacén de pnpm](../audit.md#include-a-shared-store) sin contar dos veces los archivos compartidos. |
| `n27 audit --links-only --include-store ../store --max-combined-bytes 262144000 ../web` | Limitar los proyectos y el almacén seleccionado a un total de 250 MiB. Desde alpha.10. |
| `n27 audit --redact --json ../web ../api` | Exporta un informe sin rutas de proyectos ni archivos. |
| `n27 refs --package is-number ../web ../api` | Consulta dependencias directas y transitivas. |
| `n27 refs --why is-number ../web` | Muestra rutas desde las dependencias directas hasta el paquete. |
| `n27 install --offline --frozen-lockfile` | Instala sin conexión con el archivo de bloqueo y el almacén ya preparado. |
| `n27 store path` | Muestra el almacén activo del proyecto. |
| `n27 audit --include-store ../store --compare-store --progress ../web` | Detectar copias con el mismo contenido que los archivos del almacén en el mismo volumen y ver el progreso. Desde alpha.11. |
| [`n27 audit --include-store ../store --compare-store --largest-packages 5 ../web`](../audit.md#store-matches-by-package) | Ver cuántos bytes de cada uno de los cinco paquetes más grandes coinciden con archivos separados del almacén. Desde alpha.12. |
| `n27 audit --links-only --package typescript --expect-folder absent ../runtime` | Comprobar que el entorno de ejecución no incluya TypeScript, ni siquiera como dependencia indirecta. Desde alpha.11. |
| [`n27 runtime ../runtime`](../migration.md#prepare-an-offline-runtime) | Desde alpha.11 la CLI completa instala las dependencias de producción sin conexión en un directorio nuevo. Requiere un proyecto independiente con archivo de bloqueo de pnpm 10 y paquetes del registro en el almacén local. Añade los archivos compilados y prueba la aplicación. |
| `n27 demo` | Comparar copias y enlaces físicos sin conexión en aplicaciones temporales. Desde alpha.10. |
| `n27 lock` | Crear el primer archivo de bloqueo de pnpm sin instalar dependencias. Desde alpha.10 en proyectos sin archivos de bloqueo ni `node_modules`. |
| `n27 import` | Importa un archivo de bloqueo de npm y conserva el original. |

## Cómo funciona

N27 usa pnpm para instalar. Los archivos idénticos pueden compartir espacio en el mismo volumen sin que los proyectos usen las mismas versiones. La auditoría no borra archivos.

![Diagrama de diseño](../assets/n27-shared-versions.svg)

## Antes de migrar

> Para [migrar desde npm](../migration.md#preview-then-decide), usa alpha.10 o una versión posterior y nombres de directorio largos en Windows. Conserva una copia de la instalación original.

Prueba primero en una copia limpia y lee la guía. Entre volúmenes puede haber copias. La versión alfa no ejecuta los scripts de instalación. [Guía de migración](../quick-start.md#migrate-an-npm-project)

## Comentarios y contribuciones

Mantenimiento: [9527SI](https://github.com/9527SI). Usa las plantillas de errores y sugerencias. [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## Versión y licencia

Código fuente `0.3.0` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE) · [API](../api.md) `@9527si/n27` · CLI `n27`
