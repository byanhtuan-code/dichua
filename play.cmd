@echo off
rem Starts the game: double-click, or "play --lan" to let others on your network join.
cd /d "%~dp0"
set server=instar-server.exe
if not exist %server% set server=target\release\instar-server.exe
if not exist %server% (
  echo The game is not built yet. Run:  sh tools/build.sh
  pause
  exit /b 1
)
start "" http://localhost:8790/
%server% %*
if errorlevel 1 pause
