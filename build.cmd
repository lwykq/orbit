@echo off
rem Makes the app in out\app with the C# compiler that comes with Windows.
rem Node (node.exe) has to be on this PC. It goes into the app folder, so nobody else needs it.
rem   build                 makes "out\app\Galaxy Brain.exe"
rem   build "Other Name"    gives the program another name, for a copy with its own edition.json
setlocal
cd /d "%~dp0"
set NAME=%~1
if "%NAME%"=="" set NAME=Galaxy Brain
set NET=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319
if not exist "%NET%\csc.exe" echo The compiler isn't where it should be: %NET%\csc.exe & exit /b 1
set NODE=
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined NODE set NODE=%%i
if not defined NODE echo Node is missing. Get it from https://nodejs.org & exit /b 1
if not exist out\app\page mkdir out\app\page
"%NET%\csc.exe" /nologo /warn:4 /warnaserror /optimize+ /platform:x64 /target:winexe /win32icon:app\icon.ico /win32manifest:app\app.manifest /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:app\webview2\Microsoft.Web.WebView2.Core.dll /r:app\webview2\Microsoft.Web.WebView2.WinForms.dll /out:"out\app\%NAME%.exe" app\*.cs || exit /b 1
copy /y app\webview2\*.dll out\app >nul || exit /b 1
copy /y *.mjs out\app >nul || exit /b 1
copy /y setup-claude.cmd out\app >nul || exit /b 1
copy /y page\*.* out\app\page >nul || exit /b 1
if not exist out\app\node.exe copy /y "%NODE%" out\app\node.exe >nul || exit /b 1
for %%i in ("%NODE%") do if exist "%%~dpiLICENSE" copy /y "%%~dpiLICENSE" out\app\node-license.txt >nul
echo Made out\app\%NAME%.exe
