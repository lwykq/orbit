; Makes Orbit-Setup.exe with Inno Setup. GitHub runs this, see .github/workflows/release.yml and tools/make_setup.py.
; One double-click: no questions, no admin rights, and the app opens when it's done.

#ifndef Version
  #error Say which version it is: /DVersion=1.0.0
#endif

[Setup]
AppId={{5E0C7B1D-94A6-4F0B-8C1E-2B7D6A93F4C8}
AppName=Orbit
AppVersion={#Version}
AppVerName=Orbit {#Version}
AppPublisher=lwykq
AppPublisherURL=https://github.com/lwykq/orbit
AppSupportURL=https://github.com/lwykq/orbit/issues
AppUpdatesURL=https://github.com/lwykq/orbit/releases
VersionInfoVersion={#Version}
VersionInfoDescription=Orbit setup
DefaultDirName={autopf}\lwykq\Orbit
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableFinishedPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.18362
OutputDir=..\out
OutputBaseFilename=Orbit-Setup
SetupIconFile=..\app\icon.ico
UninstallDisplayIcon={app}\Orbit.exe
UninstallDisplayName=Orbit
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=force
RestartApplications=no

[Files]
Source: "..\out\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\app\webview2\LICENSE.txt"; DestDir: "{app}"; DestName: "webview2-license.txt"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Orbit"; Filename: "{app}\Orbit.exe"; Comment: "Your Claude Code chats as a galaxy"
Name: "{autodesktop}\Orbit"; Filename: "{app}\Orbit.exe"; Comment: "Your Claude Code chats as a galaxy"

[Run]
Filename: "{app}\Orbit.exe"; Flags: nowait skipifsilent

[Code]
{ Every page is turned off, but the setup still waits for a click on its button. The double-click was enough, so it presses that itself. }
procedure CurPageChanged(Page: Integer);
begin
  if (Page <= wpReady) and not WizardSilent then
    PostMessage(WizardForm.Handle, $0111, 0, WizardForm.NextButton.Handle);
end;

{ A program that's still running can't be opened for writing. }
function IsFree(Name: String): Boolean;
var
  Stream: TFileStream;
begin
  Result := not FileExists(Name);
  if Result then
    exit;
  try
    Stream := TFileStream.Create(Name, fmOpenReadWrite);
    Stream.Free;
    Result := True;
  except
  end;
end;

{ An open Orbit gets asked to close. After that, the part that reads your chats needs a few seconds to stop. }
function IsClosed: Boolean;
var
  I, Code: Integer;
begin
  Result := False;
  if not IsFree(ExpandConstant('{app}\Orbit.exe')) then
    Exec(ExpandConstant('{app}\Orbit.exe'), '--quit', '', SW_HIDE, ewWaitUntilTerminated, Code);
  for I := 1 to 80 do
  begin
    Result := IsFree(ExpandConstant('{app}\Orbit.exe')) and IsFree(ExpandConstant('{app}\node.exe'));
    if Result then
      exit;
    Sleep(250);
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not IsClosed then
    Result := 'Orbit is still running. Close its window and try again.';
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
begin
  if (Step = usUninstall) and not IsClosed then
  begin
    SuppressibleMsgBox('Orbit is still running. Close its window and try again.', mbError, MB_OK, IDOK);
    Abort;
  end;
  { Only its own counts and window settings. Your chats belong to Claude Code and stay. }
  if Step = usPostUninstall then
    DelTree(ExpandConstant('{localappdata}\lwykq\Orbit'), True, True, True);
  { Another program of mine may use the same folder, so it only goes when it is empty. }
  if Step = usPostUninstall then
    RemoveDir(ExpandConstant('{localappdata}\lwykq'));
end;
