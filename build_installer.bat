@echo off
chcp 65001 >nul
:: AHBI_SIMPLE_PARTTION - UNPACKED MULTI-FILE WINDOWS INSTALLER BUILDER
:: Builds NSIS Setup + Inno Setup (AhBi_Simple_Parttion.iss) from release\win-unpacked

setlocal enabledelayedexpansion
cd /d "%~dp0"

title AhBi_Simple_Parttion - Windows Installer Packager
color 0D

echo =======================================================================
echo    AhBi_Simple_Parttion - Unpacked Multi-File Installer Pipeline
echo =======================================================================

where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
  echo [ERROR] Node.js is required for installer packaging.
  goto INSTALLER_ERROR_EXIT
)

for /f "tokens=*" %%V in ('node -e "try { const p=require('./package.json'); console.log('v'+p.version); } catch(e) { console.log('v2.1.0'); }"') do set "PATCH_VERSION=%%V"
if not defined PATCH_VERSION set "PATCH_VERSION=v2.1.0"

echo [*] Target Version: !PATCH_VERSION!

if not exist "bin" mkdir "bin"
if not exist "release" mkdir "release"
if not exist "release\installer" mkdir "release\installer"
if not exist "Output" mkdir "Output"

if exist "ahbiyout_core.exe" copy /Y "ahbiyout_core.exe" "bin\ahbiyout_core.exe" >nul

echo [*] Step 1/2: Building unpacked app & NSIS Setup (electron-builder --win)...
call npm run electron:build
if %ERRORLEVEL% NEQ 0 (
  echo [ERROR] electron-builder failed with code %ERRORLEVEL%.
  goto INSTALLER_ERROR_EXIT
)

if exist "release\AhBi_Simple_Parttion-NSIS-Setup-!PATCH_VERSION!.exe" (
  move /Y "release\AhBi_Simple_Parttion-NSIS-Setup-!PATCH_VERSION!.exe" "release\installer\AhBi_Simple_Parttion-NSIS-Setup-!PATCH_VERSION!.exe" >nul
)

echo [*] Step 2/2: Building Inno Setup Installer (AhBi_Simple_Parttion.iss)...
set "ISCC_EXE="
where iscc >nul 2>&1
if %ERRORLEVEL% EQU 0 set "ISCC_EXE=iscc"
if not defined ISCC_EXE if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set "ISCC_EXE=%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if not defined ISCC_EXE if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set "ISCC_EXE=%ProgramFiles%\Inno Setup 6\ISCC.exe"

if defined ISCC_EXE (
  "!ISCC_EXE!" "AhBi_Simple_Parttion.iss"
  if !ERRORLEVEL! NEQ 0 (
    echo [ERROR] Inno Setup compilation failed with code !ERRORLEVEL!.
    goto INSTALLER_ERROR_EXIT
  )
  if exist "Output\AhBi_Simple_Parttion-Setup-!PATCH_VERSION!.exe" (
    copy /Y "Output\AhBi_Simple_Parttion-Setup-!PATCH_VERSION!.exe" "release\installer\AhBi_Simple_Parttion-Setup-!PATCH_VERSION!.exe" >nul
  )
) else (
  echo [INFO] Inno Setup 6 (ISCC.exe) not installed. Skipping .iss compilation.
)

echo.
echo =======================================================================
echo [SUCCESS] Installer Packaging Finished!
if exist "release\installer\AhBi_Simple_Parttion-Setup-!PATCH_VERSION!.exe" echo   - Inno Setup: release\installer\AhBi_Simple_Parttion-Setup-!PATCH_VERSION!.exe
if exist "release\installer\AhBi_Simple_Parttion-NSIS-Setup-!PATCH_VERSION!.exe" echo   - NSIS Setup: release\installer\AhBi_Simple_Parttion-NSIS-Setup-!PATCH_VERSION!.exe
echo =======================================================================
if "%BUILD_CALLER%"=="MASTER" exit /b 0
pause
exit /b 0

:INSTALLER_ERROR_EXIT
if "%BUILD_CALLER%"=="MASTER" exit /b 1
pause
exit /b 1
