@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" goto setup
start "HuaiAn Dreamer" /min "%ComSpec%" /d /c call Install_HuaiAn.cmd --desktop %*
exit /b 0
:setup
call "%~dp0Install_HuaiAn.cmd" --desktop %*
exit /b %errorlevel%
