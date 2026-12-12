@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "N27_OLD_CP="
for /f "tokens=2 delims=:" %%A in ('chcp 2^>nul') do for /f "tokens=1" %%B in ("%%A") do set "N27_OLD_CP=%%B"
if defined N27_OLD_CP if not "%N27_OLD_CP%"=="65001" chcp 65001 >nul 2>&1
node.exe "%~dp0bin\n27.mjs" %*
set "N27_EXIT=%errorlevel%"
if defined N27_OLD_CP if not "%N27_OLD_CP%"=="65001" chcp %N27_OLD_CP% >nul 2>&1
exit /b %N27_EXIT%
