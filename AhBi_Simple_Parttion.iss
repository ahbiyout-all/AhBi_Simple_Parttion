; ===============================================================================
; AhBi_Simple_Parttion - Dedicated Inno Setup Installer Script (Unpacked Multi-File)
; Developer  : AhBiYout (https://github.com/AhBiYout-all)
; Company    : (주)청운정보시스템 (https://www.cisnet.co.kr)
; Blog       : https://ahbiyoutvibe.blogspot.com/
; Copyright  : Copyright (c) 1998-2026 AhBiYout. All rights reserved.
;
; Install Sequence:
;   1. Force-kill existing running app processes (AhBi_Simple_Parttion.exe, ahbiyout_core.exe)
;   2. Detect & uninstall any previous installed version cleanly
;   3. Show bilingual License Agreement (Korean / English)
;   4. Install unpacked multi-file package (NO docs, NO portable EXE bundled)
;   5. Optional Desktop shortcut checkbox
;   6. Register Windows Firewall rules silently (base name + versioned name for ALL required exes)
;   7. Formal Windows Add/Remove Programs registration
;   8. Optional post-install app launch
;
; Silent / Unattended Install Options:
;   AhBi_Simple_Parttion-Setup-v2.2.2.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART
;   AhBi_Simple_Parttion-Setup-v2.2.2.exe /SILENT /DIR="C:\Program Files\AhBi_Simple_Parttion"
; ===============================================================================

#define MyAppName "AhBi_Simple_Parttion"
#define MyAppVersion "2.2.2"
#define MyAppVersionTag "v" + MyAppVersion
#define MyAppPublisher "AhBiYout (CISNET / (주)청운정보시스템)"
#define MyAppURL "https://github.com/AhBiYout-all/AhBi_Simple_Parttion"
#define MyAppBlogURL "https://ahbiyoutvibe.blogspot.com/"
#define MyAppCompanyURL "https://www.cisnet.co.kr"
#define MyAppExeName "AhBi_Simple_Parttion.exe"
#define MyCoreExeName "ahbiyout_core.exe"
#define MyAppId "{{7B9E4F2A-8D1C-4E63-A5B2-C9F0D3E84A17}"
#define MyAppSourceDir "release\win-unpacked"
#define MyCoreSourceFile "bin\ahbiyout_core.exe"

[Setup]
AppId={#MyAppId}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersionTag}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppCompanyURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
AppCopyright=Copyright (c) 1998-2026 AhBiYout. All rights reserved.
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
AllowNoIcons=yes
LicenseFile=docs\LICENSE_KO_EN.txt
OutputDir=Output
OutputBaseFilename={#MyAppName}-Setup-{#MyAppVersionTag}
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName} {#MyAppVersionTag}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=force
RestartApplications=no
MinVersion=10.0
VersionInfoVersion={#MyAppVersion}.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoDescription={#MyAppName} Installer ({#MyAppVersionTag})
VersionInfoCopyright=Copyright (c) 1998-2026 AhBiYout. All rights reserved.

[Languages]
#ifndef NO_KOREAN
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"
#endif
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
; Unpacked multi-file installation ONLY (strictly exclude unnecessary docs, logs, and portable EXEs)
Source: "{#MyAppSourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.md,*.markdown,*.log,*.tmp,*.bak,*.map,docs\*,logs\*,Logs\*,*Portable*.exe,*Setup*.exe,LICENSE*.txt,README*,PATCH_NOTES*,WORK_LOG*"
; Include native C++ core sidecar binary if compiled and present
Source: "{#MyCoreSourceFile}"; DestDir: "{app}\bin"; Flags: ignoreversion skipifsourcedoesntexist

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
; 1. Silently clean any stale firewall rules before adding current ones
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#MyAppName}"""; Flags: runhidden waituntilterminated skipifdoesntexist
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#MyAppName} {#MyAppVersionTag}"""; Flags: runhidden waituntilterminated skipifdoesntexist
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""ahbiyout_core"""; Flags: runhidden waituntilterminated skipifdoesntexist
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""ahbiyout_core {#MyAppVersionTag}"""; Flags: runhidden waituntilterminated skipifdoesntexist

; 2. Register Windows Firewall rules for main app (BOTH base name AND versioned app name)
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#MyAppName}"" dir=in action=allow program=""{app}\{#MyAppExeName}"" enable=yes profile=any"; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#MyAppName}"" dir=out action=allow program=""{app}\{#MyAppExeName}"" enable=yes profile=any"; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#MyAppName} {#MyAppVersionTag}"" dir=in action=allow program=""{app}\{#MyAppExeName}"" enable=yes profile=any"; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#MyAppName} {#MyAppVersionTag}"" dir=out action=allow program=""{app}\{#MyAppExeName}"" enable=yes profile=any"; Flags: runhidden waituntilterminated

; 3. Register Windows Firewall rules for native C++ sidecar (BOTH base name AND versioned name)
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""ahbiyout_core"" dir=in action=allow program=""{app}\bin\{#MyCoreExeName}"" enable=yes profile=any"; Check: CoreExeExists; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""ahbiyout_core"" dir=out action=allow program=""{app}\bin\{#MyCoreExeName}"" enable=yes profile=any"; Check: CoreExeExists; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""ahbiyout_core {#MyAppVersionTag}"" dir=in action=allow program=""{app}\bin\{#MyCoreExeName}"" enable=yes profile=any"; Check: CoreExeExists; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""ahbiyout_core {#MyAppVersionTag}"" dir=out action=allow program=""{app}\bin\{#MyCoreExeName}"" enable=yes profile=any"; Check: CoreExeExists; Flags: runhidden waituntilterminated

; 4. Post-install launch option (skipped automatically in silent/unattended mode)
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
; Force-kill running processes before uninstalling files
Filename: "{sys}\taskkill.exe"; Parameters: "/F /T /IM {#MyAppExeName}"; Flags: runhidden waituntilterminated
Filename: "{sys}\taskkill.exe"; Parameters: "/F /T /IM {#MyCoreExeName}"; Flags: runhidden waituntilterminated

; Clean up all Windows Firewall rules (base + versioned)
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#MyAppName}"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#MyAppName} {#MyAppVersionTag}"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""ahbiyout_core"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""ahbiyout_core {#MyAppVersionTag}"""; Flags: runhidden waituntilterminated

[UninstallDelete]
Type: filesandordirs; Name: "{app}\Logs"
Type: filesandordirs; Name: "{app}\bin"

[Code]
function CoreExeExists(): Boolean;
begin
  Result := FileExists(ExpandConstant('{app}\bin\{#MyCoreExeName}'));
end;

procedure KillRunningAppProcesses();
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM {#MyAppExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM {#MyCoreExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(400);
end;

function GetExistingUninstallString(): String;
var
  UninstallPath: String;
  Keys: array[0..2] of String;
  Roots: array[0..1] of Integer;
  I, J: Integer;
begin
  Result := '';
  Keys[0] := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#MyAppId}_is1';
  Keys[1] := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\8fccaa04-02be-57e0-a6f0-bd3a01666068';
  Keys[2] := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\com.ahbiyout.simplepartition';
  Roots[0] := HKEY_LOCAL_MACHINE;
  Roots[1] := HKEY_CURRENT_USER;

  for I := 0 to 1 do
  begin
    for J := 0 to 2 do
    begin
      if RegQueryStringValue(Roots[I], Keys[J], 'UninstallString', UninstallPath) then
      begin
        if UninstallPath <> '' then
        begin
          Result := UninstallPath;
          Exit;
        end;
      end;
      if RegQueryStringValue(Roots[I], Keys[J], 'QuietUninstallString', UninstallPath) then
      begin
        if UninstallPath <> '' then
        begin
          Result := UninstallPath;
          Exit;
        end;
      end;
    end;
  end;
end;

procedure SplitUninstallCommand(const RawCmd: String; var ExePath: String; var ExtraArgs: String);
var
  S: String;
  CloseQuotePos: Integer;
  ArgPos: Integer;
begin
  S := Trim(RawCmd);
  ExePath := '';
  ExtraArgs := '';
  if S = '' then
    Exit;

  if S[1] = '"' then
  begin
    Delete(S, 1, 1);
    CloseQuotePos := Pos('"', S);
    if CloseQuotePos > 0 then
    begin
      ExePath := Copy(S, 1, CloseQuotePos - 1);
      ExtraArgs := Trim(Copy(S, CloseQuotePos + 1, Length(S)));
    end
    else
      ExePath := S;
  end
  else
  begin
    ArgPos := Pos(' /', S);
    if ArgPos > 0 then
    begin
      ExePath := Trim(Copy(S, 1, ArgPos - 1));
      ExtraArgs := Trim(Copy(S, ArgPos + 1, Length(S)));
    end
    else
      ExePath := S;
  end;
end;

procedure UninstallPreviousVersion();
var
  UninstallStr: String;
  ExePath: String;
  ExtraArgs: String;
  Params: String;
  ResultCode: Integer;
begin
  UninstallStr := GetExistingUninstallString();
  if UninstallStr = '' then
    Exit;

  SplitUninstallCommand(UninstallStr, ExePath, ExtraArgs);
  if (ExePath = '') or (not FileExists(ExePath)) then
    Exit;

  if Pos('unins', LowerCase(ExtractFileName(ExePath))) > 0 then
    Params := '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
  else
    Params := '/S';

  if ExtraArgs <> '' then
    Params := ExtraArgs + ' ' + Params;

  Exec(ExePath, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(600);
end;

function InitializeSetup(): Boolean;
begin
  // Step 1: Force-kill running instances of the app and sidecar
  KillRunningAppProcesses();

  // Step 2: Automatically remove any previous installed version before installing
  UninstallPreviousVersion();

  Result := True;
end;
