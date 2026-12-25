@echo off
rem Opened by the app when Claude Code is missing or not signed in. It only runs Anthropic's own program.
title Claude Code
call :find
if defined CLAUDE goto login
echo Getting Claude Code from Anthropic. That takes a minute or two.
echo.
winget install --id Anthropic.ClaudeCode --exact --source winget
call :find
if defined CLAUDE goto login
echo.
echo That didn't work. You can get it here instead: https://claude.com/claude-code
pause
exit /b 1
:login
echo.
echo Now sign in. Your browser opens for that.
echo.
call %CLAUDE% auth login
if errorlevel 1 (
  echo.
  echo The sign-in didn't work. Close this window and try it again.
  pause
  exit /b 1
)
echo.
echo Done. You can close this window and send your message again.
pause
exit /b

:find
set CLAUDE=
if exist "%USERPROFILE%\.local\bin\claude.exe" set CLAUDE="%USERPROFILE%\.local\bin\claude.exe"
if not defined CLAUDE for /f "delims=" %%i in ('where claude.exe 2^>nul') do if not defined CLAUDE set CLAUDE="%%i"
if not defined CLAUDE for /f "delims=" %%i in ('where claude.cmd 2^>nul') do if not defined CLAUDE set CLAUDE="%%i"
if not defined CLAUDE if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\claude.exe" set CLAUDE="%LOCALAPPDATA%\Microsoft\WinGet\Links\claude.exe"
if not defined CLAUDE for /d %%i in ("%LOCALAPPDATA%\Microsoft\WinGet\Packages\Anthropic.ClaudeCode_*") do if exist "%%i\claude.exe" set CLAUDE="%%i\claude.exe"
exit /b
