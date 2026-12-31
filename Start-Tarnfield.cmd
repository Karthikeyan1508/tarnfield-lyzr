@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
where.exe node.exe >nul 2>&1 || goto :node
where.exe npm.cmd >nul 2>&1 || goto :node
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number); process.exit(major===24 && minor>=5 ? 0 : 1)"
if errorlevel 1 goto :node
if not exist "package-lock.json" goto :incomplete
if exist "node_modules\next\dist\bin\next" goto :serve
echo Installing Tarnfield dependencies from the lockfile. Internet access is required.
call npm.cmd ci --include=dev --no-audit --no-fund
if errorlevel 1 goto :installfailed

:serve
echo Starting Tarnfield on this computer. Open the local address printed below.
echo Keep this window open. Press Ctrl+C to stop.
call npm.cmd run dev -- --hostname 127.0.0.1
if errorlevel 1 goto :failed
popd
exit /b 0

:incomplete
echo The project is incomplete. Extract the full archive before starting it.
goto :failed

:node
echo Install Node.js 24.x, version 24.5 or later, with npm from https://nodejs.org/
echo Then close this window and run Start-Tarnfield.cmd again.
goto :failed

:installfailed
echo Installation did not finish. Check your connection and the npm error above.
echo From the project folder you can retry with npm.cmd ci --include=dev.

:failed
popd
pause
exit /b 1
