@echo off
chcp 65001 >nul
:: AHBI_SIMPLE_PARTTION - C++ NATIVE SIDECAR ENGINE BUILD PIPELINE
:: Compiles only the 5 active partition/recovery modules with static CRT/libgcc for WinPE.

setlocal enabledelayedexpansion
cd /d "%~dp0"

title AhBi_Simple_Parttion - C++ Native Engine Builder
color 0E

echo =======================================================================
echo       [PART 1] C++ NATIVE ENGINE SIDECAR BUILD PIPELINE (WinPE)
echo =======================================================================
echo [*] Compiling ahbiyout_core.exe (UTF-8 / Direct IOCTL / DiskPart)...
echo [*] Working Directory: %CD%
echo =======================================================================

set "CORE_SOURCES=src/services/ahbiyout-core.cpp src/native/AhBiDiskRaw.cpp src/native/AhBiVssLite.cpp src/native/AhBiBcdBoot.cpp src/native/AhBiFileUnlock.cpp src/native/AhBiSysRestore.cpp"

:: 1. DETECT C++ COMPILER
set "CPP_COMPILER="
where cl >nul 2>&1
if %ERRORLEVEL% EQU 0 set "CPP_COMPILER=cl"

if not defined CPP_COMPILER if defined VCINSTALLDIR set "CPP_COMPILER=cl"

if not defined CPP_COMPILER (
    where g++ >nul 2>&1
    if !ERRORLEVEL! EQU 0 set "CPP_COMPILER=g++"
)

if not defined CPP_COMPILER (
    where clang++ >nul 2>&1
    if !ERRORLEVEL! EQU 0 set "CPP_COMPILER=clang++"
)

if "!CPP_COMPILER!"=="cl" goto COMPILE_WITH_MSVC
if "!CPP_COMPILER!"=="g++" goto COMPILE_WITH_GCC
if "!CPP_COMPILER!"=="clang++" goto COMPILE_WITH_CLANG

echo [WARNING] No C++ compiler (MSVC cl.exe, MinGW g++, or Clang) detected.
echo           Checking for pre-existing ahbiyout_core.exe binary...
goto CHECK_EXISTING_CPP

:COMPILE_WITH_MSVC
echo [STATUS] MSVC compiler (cl.exe) detected. Building static /MT UTF-8 binary...
set "BUILD_CMD=cl.exe /O2 /EHsc /MT /utf-8 /std:c++17 %CORE_SOURCES% /link /out:ahbiyout_core.exe Advapi32.lib User32.lib Shell32.lib Ole32.lib Shlwapi.lib Psapi.lib Version.lib"
goto EXECUTE_COMPILATION

:COMPILE_WITH_GCC
echo [STATUS] MinGW g++ detected. Building static Unicode (-municode) binary...
set "BUILD_CMD=g++ -O2 -static -static-libgcc -static-libstdc++ -std=c++17 -municode %CORE_SOURCES% -o ahbiyout_core.exe -ladvapi32 -luser32 -lshell32 -lole32 -lshlwapi -lpsapi -lversion"
goto EXECUTE_COMPILATION

:COMPILE_WITH_CLANG
echo [STATUS] Clang C++ detected. Building static Unicode binary...
set "BUILD_CMD=clang++ -O2 -static -std=c++17 -municode %CORE_SOURCES% -o ahbiyout_core.exe -ladvapi32 -luser32 -lshell32 -lole32 -lshlwapi -lpsapi -lversion"
goto EXECUTE_COMPILATION

:EXECUTE_COMPILATION
echo.
echo [RUNNING] !BUILD_CMD!
cmd /c !BUILD_CMD!

if %ERRORLEVEL% EQU 0 (
    echo [SUCCESS] C++ Native compilation completed successfully.
) else (
    echo [ERROR] Compilation failed with code %ERRORLEVEL%.
    goto CPP_ERROR_EXIT
)

:CHECK_EXISTING_CPP
if not exist "bin" mkdir bin
if not exist "release" mkdir release
if not exist "release\bin" mkdir "release\bin"
if not exist "src-tauri\bin" mkdir "src-tauri\bin"

if not exist "ahbiyout_core.exe" (
    if exist "bin\ahbiyout_core.exe" (
        copy /Y "bin\ahbiyout_core.exe" "release\bin\ahbiyout_core.exe" >nul
        copy /Y "bin\ahbiyout_core.exe" "release\ahbiyout_core.exe" >nul
        copy /Y "bin\ahbiyout_core.exe" "src-tauri\bin\ahbiyout_core.exe" >nul
        echo [OK] Reused verified binary from bin\ahbiyout_core.exe.
        goto CPP_BUILD_SUCCESS
    )
    echo [ERROR] ahbiyout_core.exe not found. Please install Visual Studio C++ Build Tools or MinGW-w64.
    goto CPP_ERROR_EXIT
)

copy /Y "ahbiyout_core.exe" "bin\ahbiyout_core.exe" >nul
copy /Y "ahbiyout_core.exe" "release\bin\ahbiyout_core.exe" >nul
copy /Y "ahbiyout_core.exe" "release\ahbiyout_core.exe" >nul
copy /Y "ahbiyout_core.exe" "src-tauri\bin\ahbiyout_core.exe" >nul

echo [OK] ahbiyout_core.exe staged to:
echo      - bin\ahbiyout_core.exe
echo      - release\bin\ahbiyout_core.exe
echo      - release\ahbiyout_core.exe
echo      - src-tauri\bin\ahbiyout_core.exe

:CPP_BUILD_SUCCESS
echo.
echo [SUCCESS] [PART 1] C++ Native Engine Sidecar Ready!
if "%BUILD_CALLER%"=="MASTER" exit /b 0
pause
exit /b 0

:CPP_ERROR_EXIT
echo.
echo [ERROR] [PART 1] C++ Native Engine build failed.
if "%BUILD_CALLER%"=="MASTER" exit /b 1
pause
exit /b 1
