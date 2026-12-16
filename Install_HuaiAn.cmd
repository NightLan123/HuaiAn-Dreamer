@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
py -3 -c "import sys;sys.exit(sys.version_info<(3,10))" >nul 2>&1
if not errorlevel 1 goto ready
python -c "import sys;sys.exit(sys.version_info<(3,10))" >nul 2>&1
if not errorlevel 1 goto ready
where winget >nul 2>&1
if errorlevel 1 goto manual
echo 安装 Python 3.12 供当前用户使用。请在系统提示时查看并确认安装条款。
winget install -e --id Python.Python.3.12 --scope user --source winget
if errorlevel 1 goto manual
set "PATH=%LocalAppData%\Programs\Python\Python312;%LocalAppData%\Programs\Python\Launcher;%PATH%"
:ready
call "%~dp0Start_HuaiAn.cmd" %*
exit /b %errorlevel%
:manual
echo 未能自动准备 Python。请安装 Python 3.10 或更高版本，勾选 Add Python to PATH 后再运行。
pause
exit /b 2
