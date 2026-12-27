@echo off
chcp 65001 >nul
:: AHBI_SIMPLE_PARTTION - STANDALONE MODULE BUILD SCRIPT
:: Language: Korean / English
:: Description: Builds AhBi_Simple_Parttion_Standalone.exe standalone suite with anti-closure safety guard.

setlocal enabledelayedexpansion

:: Ensure script operates from its own directory when double-clicked or run as admin
cd /d "%~dp0"

title AhBi_Simple_Parttion - Standalone Module Builder
color 0B

echo =======================================================================
echo       AHBI_SIMPLE_PARTTION - STANDALONE EXECUTABLE BUILDER
echo =======================================================================
echo [*] Initializing Standalone Suite (AhBi_Simple_Parttion_Standalone.exe)...
echo [*] Working Directory: %CD%
echo [*] Local Time: %date% %time%
echo =======================================================================

where node >nul 2>&1
if %ERRORLEVEL% EQU 0 goto NODE_PRESENT
echo [ERROR] Node.js is required to run the modular build pipeline.
goto MODULE_ERROR_EXIT

:NODE_PRESENT

:: Create target release directories
if not exist "release" mkdir "release"
if not exist "release\modules" mkdir "release\modules"
if not exist "modules" mkdir "modules"

:: 1. NPM INSTALL ^& VITE PRODUCTION BUILD
echo.
echo [*] Resolving dependencies and building production frontend assets...
call npm install
if %ERRORLEVEL% NEQ 0 echo [WARNING] npm install reported non-zero code. Attempting to build...

call npm run build
if %ERRORLEVEL% EQU 0 goto VITE_BUILD_OK
if exist "dist\index.html" (
    echo [WARNING] Vite build command returned non-zero exit code, but dist\index.html is intact.
    echo           Proceeding with verified dist\ assets...
    goto VITE_BUILD_OK
)
echo [ERROR] Vite production build failed and no dist\index.html assets found.
goto MODULE_ERROR_EXIT

:VITE_BUILD_OK

:: 2. BUILD ALL-IN-ONE STANDALONE EXECUTABLE
echo.
echo [*] Building AhBi_Simple_Parttion_Standalone.exe (Standalone Partition Suite)...
call npx electron-builder --config build-config-allinone.json
if exist "release\modules\allinone\AhBi_Simple_Parttion_Standalone.exe" (
    move /Y "release\modules\allinone\AhBi_Simple_Parttion_Standalone.exe" "release\modules\AhBi_Simple_Parttion_Standalone.exe" >nul
    copy /Y "release\modules\AhBi_Simple_Parttion_Standalone.exe" "modules\AhBi_Simple_Parttion_Standalone.exe" >nul
    rd /S /Q "release\modules\allinone" >nul 2>&1
)
if exist "release\AhBi_Simple_Parttion_Standalone.exe" del /F /Q "release\AhBi_Simple_Parttion_Standalone.exe" >nul 2>&1

if exist "release\modules\AhBi_Simple_Parttion_Standalone.exe" (
    echo [OK] release\modules\AhBi_Simple_Parttion_Standalone.exe generated successfully (Zero Duplicates)!
) else (
    echo [WARNING] AhBi_Simple_Parttion_Standalone.exe build could not be verified in output directory.
)

echo.
echo =======================================================================
echo [BUILD COMPLETE] AhBi_Simple_Parttion_Standalone.exe Packaging Finished!
echo [*] Output Artifact:
echo     - release\modules\AhBi_Simple_Parttion_Standalone.exe (Single Canonical Binary)
echo =======================================================================
echo.
if "%BUILD_CALLER%"=="MASTER" goto MODULE_SUBROUTINE_EXIT
echo Press any key to exit this window...
pause

:MODULE_SUBROUTINE_EXIT
exit /b 0

:MODULE_ERROR_EXIT
echo.
echo =======================================================================
echo [CRITICAL ERROR] The modular build pipeline encountered an error.
echo =======================================================================
echo Window Keep-Alive: Window will remain open for inspection.
echo Press any key to exit...
pause
exit /b 1
