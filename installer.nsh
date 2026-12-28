; ===============================================================================
; AhBi_Simple_Parttion - Custom NSIS Installation Script (v2.2.2)
; Developer : AhBiYout (https://github.com/AhBiYout-all)
; Company   : (주)청운정보시스템 (https://www.cisnet.co.kr)
; Blog      : https://ahbiyoutvibe.blogspot.com/
;
; Features:
;   - Unpacked Multi-File installation (NO unnecessary docs, NO portable EXE)
;   - Force-kills running AhBi_Simple_Parttion.exe & ahbiyout_core.exe
;   - Existing installation detection: prompts user Uninstall vs Overwrite (skipped on /S)
;   - Silent / Unattended installation support (/S)
;   - Silent Windows Firewall registration for ALL required executables
;     using BOTH base name and versioned app name
;   - Clean uninstall removing shortcuts, firewall rules, and app folders
; ===============================================================================

!ifndef APP_VERSION_TAG
  !define APP_VERSION_TAG "v2.2.2"
!endif

!define AHBI_APP_NAME "AhBi_Simple_Parttion"
!define AHBI_MAIN_EXE "AhBi_Simple_Parttion.exe"
!define AHBI_CORE_EXE "ahbiyout_core.exe"

!macro customHeader
  ShowInstDetails show
  ShowUnInstDetails show
!macroend

!macro customInit
  ; 1. Force-kill running instances cleanly
  nsExec::ExecToLog 'taskkill /F /T /IM "${AHBI_MAIN_EXE}"'
  nsExec::ExecToLog 'taskkill /F /T /IM "${AHBI_CORE_EXE}"'

  ; 2. Detect existing installation across HKLM & HKCU (skip prompt in silent /S mode)
  StrCpy $R9 "nsis"
  ReadRegStr $R0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
  StrCmp $R0 "" 0 prompt_existing
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
  StrCmp $R0 "" 0 prompt_existing
  StrCpy $R9 "inno"
  ReadRegStr $R0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\{7B9E4F2A-8D1C-4E63-A5B2-C9F0D3E84A17}_is1" "UninstallString"
  StrCmp $R0 "" 0 prompt_existing
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{7B9E4F2A-8D1C-4E63-A5B2-C9F0D3E84A17}_is1" "UninstallString"
  StrCmp $R0 "" check_done prompt_existing

prompt_existing:
  IfSilent check_done 0
  MessageBox MB_YESNOCANCEL|MB_ICONQUESTION \
    "기존 ${AHBI_APP_NAME} 설치가 감지되었습니다.$\r$\n$\r$\n[예(Yes)]: 기존 앱 삭제 후 새로 설치$\r$\n[아니요(No)]: 기존 설치 위에 덮어쓰기$\r$\n[취소(Cancel)]: 설치 중단$\r$\n$\r$\nExisting installation detected. Uninstall first? (Yes=Uninstall, No=Overwrite, Cancel=Abort)" \
    IDYES do_uninstall_old IDNO check_done
  Abort

do_uninstall_old:
  StrCmp $R9 "inno" 0 +3
  StrCpy $R8 "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART"
  Goto +2
  StrCpy $R8 "/S"

  StrCpy $R1 $R0 1
  StrCmp $R1 '"' uninst_already_quoted uninst_split_unquoted

uninst_already_quoted:
  nsExec::ExecToLog 'cmd /c "$R0 $R8"'
  Goto uninst_wait

uninst_split_unquoted:
  StrCpy $R2 0
uninst_scan_loop:
  IntOp $R2 $R2 + 1
  StrCpy $R3 $R0 2 $R2
  StrCmp $R3 "" uninst_no_args
  StrCmp $R3 " /" uninst_has_args uninst_scan_loop

uninst_has_args:
  StrCpy $R4 $R0 $R2
  IntOp $R2 $R2 + 1
  StrCpy $R5 $R0 "" $R2
  nsExec::ExecToLog 'cmd /c ""$R4" $R5 $R8"'
  Goto uninst_wait

uninst_no_args:
  nsExec::ExecToLog 'cmd /c ""$R0" $R8"'

uninst_wait:
  Sleep 800

check_done:
!macroend

!macro customInstall
  DetailPrint "============================================================"
  DetailPrint "  ${AHBI_APP_NAME} ${APP_VERSION_TAG} - SYSTEM INSTALLATION"
  DetailPrint "============================================================"
  DetailPrint "Target Installation Folder: $INSTDIR"

  ; 1. Remove any stray portable EXE or unneeded docs if accidentally present
  DetailPrint "[1/4] Verifying unpacked multi-file layout..."
  Delete "$INSTDIR\${AHBI_APP_NAME}-Portable*.exe"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\PATCH_NOTES.md"
  Delete "$INSTDIR\WORK_LOG.md"

  ; 2. Ensure native C++ core binary sits inside the bin folder
  DetailPrint "[2/4] Linking Native C++ Core Sidecar..."
  CreateDirectory "$INSTDIR\bin"
  IfFileExists "$INSTDIR\${AHBI_CORE_EXE}" 0 core_ready
    CopyFiles /SILENT "$INSTDIR\${AHBI_CORE_EXE}" "$INSTDIR\bin\${AHBI_CORE_EXE}"
    Delete "$INSTDIR\${AHBI_CORE_EXE}"
core_ready:
  DetailPrint "  -> Core Binary: $INSTDIR\bin\${AHBI_CORE_EXE}"

  ; 3. Register Windows Firewall rules silently (base name + versioned app name)
  DetailPrint "[3/4] Registering Windows Firewall rules..."
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${AHBI_APP_NAME}"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${AHBI_APP_NAME} ${APP_VERSION_TAG}"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="ahbiyout_core"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="ahbiyout_core ${APP_VERSION_TAG}"'

  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${AHBI_APP_NAME}" dir=in action=allow program="$INSTDIR\${AHBI_MAIN_EXE}" enable=yes profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${AHBI_APP_NAME}" dir=out action=allow program="$INSTDIR\${AHBI_MAIN_EXE}" enable=yes profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${AHBI_APP_NAME} ${APP_VERSION_TAG}" dir=in action=allow program="$INSTDIR\${AHBI_MAIN_EXE}" enable=yes profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="${AHBI_APP_NAME} ${APP_VERSION_TAG}" dir=out action=allow program="$INSTDIR\${AHBI_MAIN_EXE}" enable=yes profile=any'

  IfFileExists "$INSTDIR\bin\${AHBI_CORE_EXE}" 0 fw_done
    nsExec::ExecToLog 'netsh advfirewall firewall add rule name="ahbiyout_core" dir=in action=allow program="$INSTDIR\bin\${AHBI_CORE_EXE}" enable=yes profile=any'
    nsExec::ExecToLog 'netsh advfirewall firewall add rule name="ahbiyout_core" dir=out action=allow program="$INSTDIR\bin\${AHBI_CORE_EXE}" enable=yes profile=any'
    nsExec::ExecToLog 'netsh advfirewall firewall add rule name="ahbiyout_core ${APP_VERSION_TAG}" dir=in action=allow program="$INSTDIR\bin\${AHBI_CORE_EXE}" enable=yes profile=any'
    nsExec::ExecToLog 'netsh advfirewall firewall add rule name="ahbiyout_core ${APP_VERSION_TAG}" dir=out action=allow program="$INSTDIR\bin\${AHBI_CORE_EXE}" enable=yes profile=any'
fw_done:
  DetailPrint "  -> Firewall rules registered for base & versioned app names."

  ; 4. Shortcuts
  DetailPrint "[4/4] Creating Start Menu Shortcut (optional Desktop Shortcut)..."
  CreateDirectory "$SMPROGRAMS\${AHBI_APP_NAME}"
  CreateShortCut "$SMPROGRAMS\${AHBI_APP_NAME}\${AHBI_APP_NAME}.lnk" "$INSTDIR\${AHBI_MAIN_EXE}"
  IfSilent create_desktop_shortcut 0
  MessageBox MB_YESNO|MB_ICONQUESTION \
    "바탕화면에 ${AHBI_APP_NAME} 바로가기를 생성하시겠습니까?$\r$\nCreate a Desktop shortcut for ${AHBI_APP_NAME}?" \
    IDNO skip_desktop_shortcut
create_desktop_shortcut:
  CreateShortCut "$DESKTOP\${AHBI_APP_NAME}.lnk" "$INSTDIR\${AHBI_MAIN_EXE}" "" "$INSTDIR\${AHBI_MAIN_EXE}" 0
skip_desktop_shortcut:

  DetailPrint "============================================================"
  DetailPrint "  [SUCCESS] ${AHBI_APP_NAME} ${APP_VERSION_TAG} installed."
  DetailPrint "============================================================"
!macroend

!macro customUnInstall
  DetailPrint "Stopping running processes..."
  nsExec::ExecToLog 'taskkill /F /T /IM "${AHBI_MAIN_EXE}"'
  nsExec::ExecToLog 'taskkill /F /T /IM "${AHBI_CORE_EXE}"'

  DetailPrint "Removing Windows Firewall rules..."
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${AHBI_APP_NAME}"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${AHBI_APP_NAME} ${APP_VERSION_TAG}"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="ahbiyout_core"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="ahbiyout_core ${APP_VERSION_TAG}"'

  DetailPrint "Removing shortcuts and folders..."
  Delete "$DESKTOP\${AHBI_APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${AHBI_APP_NAME}"
  RMDir /r "$INSTDIR\bin"
  RMDir /r "$INSTDIR\Logs"
  DetailPrint "Cleanup completed."
!macroend
