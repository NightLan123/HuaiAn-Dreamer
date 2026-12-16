@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"
py -3 -c "import sys;sys.exit(sys.version_info<(3,10))" >nul 2>&1
if errorlevel 1 goto use_python
py -3 -u "%~dp0launcher.py"  %*
goto finished
:use_python
python -c "import sys;sys.exit(sys.version_info<(3,10))" >nul 2>&1
if errorlevel 1 goto no_python
python -u "%~dp0launcher.py"  %*
goto finished
:no_python
echo Run Install_HuaiAn.cmd to install Python first.
pause
exit /b 2
:finished
set "APP_EXIT=%ERRORLEVEL%"
if not "%APP_EXIT%"=="0" pause
exit /b %APP_EXIT%
