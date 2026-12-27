@echo off
chcp 65001 >nul
:: ===============================================================================
:: AhBi_Simple_Parttion - Unpacked Multi-File Automated Installer Script
:: Developer  : AhBiYout (https://github.com/AhBiYout-all)
:: Company    : (주)청운정보시스템 (https://www.cisnet.co.kr)
:: Blog       : https://ahbiyoutvibe.blogspot.com/
:: Copyright  : Copyright (c) 1998-2026 AhBiYout. All rights reserved.
:: Usage      : install.bat [/S]
:: ===============================================================================

cd /d "%~dp0"
setlocal enabledelayedexpansion

set "SILENT_MODE=0"
if /I "%~1"=="/S" set "SILENT_MODE=1"
if /I "%~1"=="/VERYSILENT" set "SILENT_MODE=1"

set "APP_NAME=AhBi_Simple_Parttion"
set "APP_EXE=AhBi_Simple_Parttion.exe"
set "CORE_EXE=ahbiyout_core.exe"
set "TARGET_PATH=C:\Program Files\%APP_NAME%"
set "APP_VERSION=2.0.1"

:: Read live version from package.json if available
if exist "package.json" (
    for /f "usebackq delims=" %%V in (`node -e "try{console.log(require('./package.json').version)}catch{}" 2^>nul`) do (
        if not "%%V"=="" set "APP_VERSION=%%V"
    )
)
set "APP_VERSION_TAG=v%APP_VERSION%"

title %APP_NAME% %APP_VERSION_TAG% - System Installer

echo =======================================================================
echo    %APP_NAME% %APP_VERSION_TAG% - UNPACKED MULTI-FILE INSTALLER
echo =======================================================================
echo [*] Target Directory : "%TARGET_PATH%"
echo [*] Developer        : AhBiYout (CISNET)
echo.

:: 1. Force-kill running processes
echo [1/5] Stopping running %APP_NAME% processes...
taskkill /F /T /IM "%APP_EXE%" >nul 2>&1
taskkill /F /T /IM "%CORE_EXE%" >nul 2>&1

:: 2. Create directory structure
echo [2/5] Preparing target installation directories...
if not exist "%TARGET_PATH%" mkdir "%TARGET_PATH%"
if not exist "%TARGET_PATH%\bin" mkdir "%TARGET_PATH%\bin"
if not exist "%TARGET_PATH%\Logs" mkdir "%TARGET_PATH%\Logs"

:: 3. Copy unpacked multi-file package (NO docs, NO portable EXEs)
echo [3/5] Deploying unpacked multi-file application...
if exist "release\win-unpacked\%APP_EXE%" (
    robocopy "release\win-unpacked" "%TARGET_PATH%" /E /XF "*.md" "*.log" "*.tmp" "*.bak" "*.map" "*Portable*.exe" "*Setup*.exe" "LICENSE*.txt" "README*" "PATCH_NOTES*" "WORK_LOG*" /XD "docs" "logs" "Logs" >nul
) else if exist "%APP_EXE%" (
    copy /Y "%APP_EXE%" "%TARGET_PATH%\%APP_EXE%" >nul
) else (
    echo [ERROR] Source package not found. Build release\win-unpacked first.
    if "%SILENT_MODE%"=="0" pause
    exit /b 1
)

if exist "bin\%CORE_EXE%" (
    copy /Y "bin\%CORE_EXE%" "%TARGET_PATH%\bin\%CORE_EXE%" >nul
) else if exist "release\bin\%CORE_EXE%" (
    copy /Y "release\bin\%CORE_EXE%" "%TARGET_PATH%\bin\%CORE_EXE%" >nul
)

:: 4. Register Windows Firewall rules silently (base + versioned names)
echo [4/5] Registering Windows Firewall rules silently...
netsh advfirewall firewall delete rule name="%APP_NAME%" >nul 2>&1
netsh advfirewall firewall delete rule name="%APP_NAME% %APP_VERSION_TAG%" >nul 2>&1
netsh advfirewall firewall delete rule name="ahbiyout_core" >nul 2>&1
netsh advfirewall firewall delete rule name="ahbiyout_core %APP_VERSION_TAG%" >nul 2>&1

netsh advfirewall firewall add rule name="%APP_NAME%" dir=in action=allow program="%TARGET_PATH%\%APP_EXE%" enable=yes profile=any >nul 2>&1
netsh advfirewall firewall add rule name="%APP_NAME%" dir=out action=allow program="%TARGET_PATH%\%APP_EXE%" enable=yes profile=any >nul 2>&1
netsh advfirewall firewall add rule name="%APP_NAME% %APP_VERSION_TAG%" dir=in action=allow program="%TARGET_PATH%\%APP_EXE%" enable=yes profile=any >nul 2>&1
netsh advfirewall firewall add rule name="%APP_NAME% %APP_VERSION_TAG%" dir=out action=allow program="%TARGET_PATH%\%APP_EXE%" enable=yes profile=any >nul 2>&1

if exist "%TARGET_PATH%\bin\%CORE_EXE%" (
    netsh advfirewall firewall add rule name="ahbiyout_core" dir=in action=allow program="%TARGET_PATH%\bin\%CORE_EXE%" enable=yes profile=any >nul 2>&1
    netsh advfirewall firewall add rule name="ahbiyout_core" dir=out action=allow program="%TARGET_PATH%\bin\%CORE_EXE%" enable=yes profile=any >nul 2>&1
    netsh advfirewall firewall add rule name="ahbiyout_core %APP_VERSION_TAG%" dir=in action=allow program="%TARGET_PATH%\bin\%CORE_EXE%" enable=yes profile=any >nul 2>&1
    netsh advfirewall firewall add rule name="ahbiyout_core %APP_VERSION_TAG%" dir=out action=allow program="%TARGET_PATH%\bin\%CORE_EXE%" enable=yes profile=any >nul 2>&1
)

:: 5. Register Windows Add/Remove Programs entry & Desktop shortcut
echo [5/5] Registering Add/Remove Programs and Desktop shortcut...
set "REG_KEY=HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\%APP_NAME%"
reg add "%REG_KEY%" /v "DisplayName" /t REG_SZ /d "%APP_NAME% %APP_VERSION_TAG%" /f >nul 2>&1
reg add "%REG_KEY%" /v "DisplayVersion" /t REG_SZ /d "%APP_VERSION%" /f >nul 2>&1
reg add "%REG_KEY%" /v "Publisher" /t REG_SZ /d "AhBiYout (CISNET)" /f >nul 2>&1
reg add "%REG_KEY%" /v "InstallLocation" /t REG_SZ /d "%TARGET_PATH%" /f >nul 2>&1
reg add "%REG_KEY%" /v "DisplayIcon" /t REG_SZ /d "%TARGET_PATH%\%APP_EXE%" /f >nul 2>&1

set "VBS_TMP=%TEMP%\ahbi_mklnk.vbs"
> "%VBS_TMP%" echo Set sh = WScript.CreateObject("WScript.Shell")
>> "%VBS_TMP%" echo Set lnk = sh.CreateShortcut(sh.SpecialFolders("Desktop") ^& "\%APP_NAME%.lnk")
>> "%VBS_TMP%" echo lnk.TargetPath = "%TARGET_PATH%\%APP_EXE%"
>> "%VBS_TMP%" echo lnk.WorkingDirectory = "%TARGET_PATH%"
>> "%VBS_TMP%" echo lnk.Description = "%APP_NAME% %APP_VERSION_TAG%"
>> "%VBS_TMP%" echo lnk.Save
cscript //nologo "%VBS_TMP%" >nul 2>&1
del /F /Q "%VBS_TMP%" >nul 2>&1

echo.
echo =======================================================================
echo  [SUCCESS] %APP_NAME% %APP_VERSION_TAG% installed to "%TARGET_PATH%"
echo =======================================================================
if "%SILENT_MODE%"=="0" pause
exit /b 0
