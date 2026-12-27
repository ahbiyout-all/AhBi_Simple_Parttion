/**
 * AhBi_Simple_Parttion - Native Win32 Disk & Partition Suite
 * Module 15 Implementation: AhBiSysRestore.cpp
 * Direct srclient.dll System Protection & Native Restore Point Engine
 */

#include "AhBiSysRestore.h"
#include <windows.h>
#include <winsvc.h>
#include <string>
#include <sstream>
#include <vector>
#include <mutex>
#include <cwctype>
#include <shlwapi.h>

#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "shlwapi.lib")

#pragma pack(push, 1)
typedef struct _RESTOREPOINTINFOW {
    DWORD dwEventType;
    DWORD dwRestorePtType;
    INT64 llSequenceNumber;
    WCHAR szDescription[MAX_PATH];
} RESTOREPOINTINFOW, *PRESTOREPOINTINFOW;

typedef struct _STATEMGRSTATUS {
    DWORD nStatus;
    INT64 llSequenceNumber;
} STATEMGRSTATUS, *PSTATEMGRSTATUS;
#pragma pack(pop)

typedef BOOL (WINAPI *pfnSRSetRestorePointW)(PRESTOREPOINTINFOW pRestorePointInfo, PSTATEMGRSTATUS pSMgrStatus);
typedef DWORD (WINAPI *pfnSRRemoveRestorePoint)(DWORD dwRPNum);

static std::mutex g_restoreMutex;
static std::string g_statusJsonCache = "{}";
static std::string g_pointsJsonCache = "[]";

// Helper to enable required privileges for restore point creation and service configuration
static bool EnableRestorePrivileges() {
    HANDLE hToken = NULL;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &hToken)) {
        return false;
    }

    auto EnablePriv = [hToken](LPCWSTR privName) {
        LUID luid;
        if (LookupPrivilegeValueW(NULL, privName, &luid)) {
            TOKEN_PRIVILEGES tp;
            tp.PrivilegeCount = 1;
            tp.Privileges[0].Luid = luid;
            tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
            AdjustTokenPrivileges(hToken, FALSE, &tp, sizeof(TOKEN_PRIVILEGES), NULL, NULL);
        }
    };

    EnablePriv(L"SeBackupPrivilege");
    EnablePriv(L"SeRestorePrivilege");
    EnablePriv(L"SeShutdownPrivilege");
    EnablePriv(L"SeSystemtimePrivilege");

    CloseHandle(hToken);
    return true;
}

// Helper to set registry value in both 64-bit and 32-bit registry views
static bool SetRegistryDwordBothViews(HKEY hRoot, LPCWSTR subKey, LPCWSTR valName, DWORD value) {
    auto SetWithView = [&](DWORD samDesired) {
        HKEY hKey = NULL;
        if (RegCreateKeyExW(hRoot, subKey, 0, NULL, REG_OPTION_NON_VOLATILE, KEY_SET_VALUE | samDesired, NULL, &hKey, NULL) == ERROR_SUCCESS) {
            RegSetValueExW(hKey, valName, 0, REG_DWORD, (const BYTE*)&value, sizeof(DWORD));
            RegCloseKey(hKey);
            return true;
        }
        return false;
    };
    bool ok64 = SetWithView(KEY_WOW64_64KEY);
    bool ok32 = SetWithView(KEY_WOW64_32KEY);
    return ok64 || ok32;
}

// Bypasses the default 24-hour frequency restriction between consecutive restore points (64-bit & 32-bit)
static void EnsureFrequencyBypass() {
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"SystemRestorePointCreationFrequency", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"RPSessionInterval", 1);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore\\Cfg", L"DisableSR", 0);
}

// Checks and starts a Windows service via SCM if not running
static bool EnsureServiceRunning(const wchar_t* serviceName, DWORD targetStartup = SERVICE_DEMAND_START) {
    SC_HANDLE hSCM = OpenSCManagerW(NULL, NULL, SC_MANAGER_ALL_ACCESS);
    if (!hSCM) return false;

    SC_HANDLE hService = OpenServiceW(hSCM, serviceName, SERVICE_START | SERVICE_CHANGE_CONFIG | SERVICE_QUERY_STATUS);
    if (!hService) {
        CloseServiceHandle(hSCM);
        return false;
    }

    // Ensure not disabled
    ChangeServiceConfigW(hService, SERVICE_NO_CHANGE, targetStartup, SERVICE_NO_CHANGE, NULL, NULL, NULL, NULL, NULL, NULL, NULL);

    SERVICE_STATUS_PROCESS ssp;
    DWORD bytesNeeded = 0;
    if (QueryServiceStatusEx(hService, SC_STATUS_PROCESS_INFO, (LPBYTE)&ssp, sizeof(ssp), &bytesNeeded)) {
        if (ssp.dwCurrentState != SERVICE_RUNNING && ssp.dwCurrentState != SERVICE_START_PENDING) {
            StartServiceW(hService, 0, NULL);
        }
    }

    CloseServiceHandle(hService);
    CloseServiceHandle(hSCM);
    return true;
}

// Silently executes a command line and waits for completion, checking real exit code
static bool RunProcessSilent(const wchar_t* commandLine, DWORD timeoutMs = 5000, DWORD* outExitCode = nullptr) {
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    ZeroMemory(&pi, sizeof(pi));

    if (!commandLine || commandLine[0] == L'\0') {
        if (outExitCode) *outExitCode = 1;
        return false;
    }

    size_t cmdLen = wcslen(commandLine);
    std::vector<wchar_t> cmdBuffer(commandLine, commandLine + cmdLen + 1);

    if (CreateProcessW(NULL, cmdBuffer.data(), NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        DWORD waitRes = WaitForSingleObject(pi.hProcess, timeoutMs);
        DWORD exitCode = 1;
        if (waitRes == WAIT_OBJECT_0) {
            GetExitCodeProcess(pi.hProcess, &exitCode);
        } else {
            TerminateProcess(pi.hProcess, WAIT_TIMEOUT);
            WaitForSingleObject(pi.hProcess, 2000);
            exitCode = WAIT_TIMEOUT;
        }
        if (outExitCode) *outExitCode = exitCode;
        CloseHandle(pi.hProcess);
        CloseHandle(pi.hThread);
        return (waitRes == WAIT_OBJECT_0 && exitCode == 0);
    }
    if (outExitCode) *outExitCode = 1;
    return false;
}

static std::wstring EscapePsSingleQuote(const wchar_t* input) {
    std::wstring out;
    if (!input) return out;
    for (const wchar_t* p = input; *p != L'\0'; ++p) {
        if (*p == L'\'') out += L"''";
        else out += *p;
    }
    return out;
}

static std::string EscapeJsonSr(const std::string& input) {
    std::string out;
    out.reserve(input.size() + 8);
    for (unsigned char c : input) {
        if (c == '"') out += "\\\"";
        else if (c == '\\') out += "\\\\";
        else if (c == '\b') out += "\\b";
        else if (c == '\f') out += "\\f";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else if (c == '\t') out += "\\t";
        else if (c >= 0x20) out += (char)c;
    }
    return out;
}

static std::string RunProcessCaptureUtf8(const wchar_t* commandLine, DWORD timeoutMs = 15000, DWORD* outExitCode = nullptr) {
    if (!commandLine || commandLine[0] == L'\0') {
        if (outExitCode) *outExitCode = 1;
        return "";
    }
    HANDLE hRead = NULL, hWrite = NULL;
    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), NULL, TRUE };
    if (!CreatePipe(&hRead, &hWrite, &sa, 0)) {
        if (outExitCode) *outExitCode = 1;
        return "";
    }
    SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0);

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    ZeroMemory(&pi, sizeof(pi));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    si.hStdOutput = hWrite;
    si.hStdError = hWrite;

    std::wstring cmdStr(commandLine);
    std::vector<wchar_t> cmdBuffer(cmdStr.begin(), cmdStr.end());
    cmdBuffer.push_back(L'\0');

    if (!CreateProcessW(NULL, cmdBuffer.data(), NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        CloseHandle(hWrite);
        CloseHandle(hRead);
        if (outExitCode) *outExitCode = 1;
        return "";
    }
    CloseHandle(hWrite);

    std::string raw;
    char buf[2048];
    DWORD bytesRead = 0;
    const ULONGLONG deadline = GetTickCount64() + (ULONGLONG)timeoutMs;
    bool timedOut = false;

    for (;;) {
        DWORD available = 0;
        if (PeekNamedPipe(hRead, NULL, 0, NULL, &available, NULL)) {
            if (available > 0) {
                DWORD toRead = (available < sizeof(buf)) ? available : (DWORD)sizeof(buf);
                if (ReadFile(hRead, buf, toRead, &bytesRead, NULL) && bytesRead > 0) {
                    raw.append(buf, bytesRead);
                    continue;
                }
            }
        } else {
            break;
        }

        if (WaitForSingleObject(pi.hProcess, 50) == WAIT_OBJECT_0) {
            while (PeekNamedPipe(hRead, NULL, 0, NULL, &available, NULL) && available > 0) {
                DWORD toRead = (available < sizeof(buf)) ? available : (DWORD)sizeof(buf);
                if (!ReadFile(hRead, buf, toRead, &bytesRead, NULL) || bytesRead == 0) break;
                raw.append(buf, bytesRead);
            }
            break;
        }

        if (GetTickCount64() >= deadline) {
            timedOut = true;
            TerminateProcess(pi.hProcess, WAIT_TIMEOUT);
            break;
        }
    }

    DWORD exitCode = timedOut ? WAIT_TIMEOUT : 1;
    if (!timedOut) GetExitCodeProcess(pi.hProcess, &exitCode);
    if (outExitCode) *outExitCode = exitCode;

    CloseHandle(hRead);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return raw;
}

extern "C" {

bool AhBiSysRestore_CreateRestorePoint(
    const wchar_t* description,
    DWORD eventType,
    DWORD restorePointType,
    INT64* outSequenceNumber,
    wchar_t* outErrorMessage,
    DWORD maxErrorChars
) {
    std::lock_guard<std::mutex> lock(g_restoreMutex);
    EnableRestorePrivileges();
    EnsureFrequencyBypass();

    // 1. Ensure DisableSR is 0 in both 64-bit and 32-bit registry views & group policies
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore\\Cfg", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableConfig", 0);

    // 2. Ensure VSS, srservice, and swprv services are active
    EnsureServiceRunning(L"VSS", SERVICE_DEMAND_START);
    EnsureServiceRunning(L"srservice", SERVICE_AUTO_START);
    EnsureServiceRunning(L"swprv", SERVICE_DEMAND_START);
    EnsureServiceRunning(L"sppsvc", SERVICE_DEMAND_START);

    // 3. Ensure VSS shadow storage is allocated for current system drive
    wchar_t sysDriveEnv[16] = L"C:";
    DWORD envLen = GetEnvironmentVariableW(L"SystemDrive", sysDriveEnv, 16);
    wchar_t activeDrv = (envLen > 0 && ((sysDriveEnv[0] >= L'A' && sysDriveEnv[0] <= L'Z') || (sysDriveEnv[0] >= L'a' && sysDriveEnv[0] <= L'z')))
        ? sysDriveEnv[0] : L'C';
    if (activeDrv >= L'a' && activeDrv <= L'z') activeDrv = (wchar_t)(activeDrv - L'a' + L'A');
    wchar_t addStorageCmd[256] = { 0 };
    swprintf_s(addStorageCmd, L"cmd.exe /c vssadmin add shadowstorage /for=%c: /on=%c: /maxsize=10%% >nul 2>&1", activeDrv, activeDrv);
    RunProcessSilent(addStorageCmd, 3000);

    HMODULE hSrClient = LoadLibraryW(L"srclient.dll");
    if (!hSrClient) {
        if (outErrorMessage && maxErrorChars > 0) {
            wcsncpy_s(outErrorMessage, maxErrorChars, L"srclient.dll could not be loaded on this system.", _TRUNCATE);
        }
        return false;
    }

    pfnSRSetRestorePointW pSRSetRestorePointW = (pfnSRSetRestorePointW)GetProcAddress(hSrClient, "SRSetRestorePointW");
    if (!pSRSetRestorePointW) {
        FreeLibrary(hSrClient);
        if (outErrorMessage && maxErrorChars > 0) {
            wcsncpy_s(outErrorMessage, maxErrorChars, L"SRSetRestorePointW export was not found in srclient.dll.", _TRUNCATE);
        }
        return false;
    }

    RESTOREPOINTINFOW rpInfo;
    ZeroMemory(&rpInfo, sizeof(rpInfo));
    // 100 = BEGIN_SYSTEM_CHANGE, 102 = BEGIN_NESTED_SYSTEM_CHANGE
    rpInfo.dwEventType = (eventType != 0) ? eventType : 100;
    // 12 = MODIFY_SETTINGS, 0 = APPLICATION_INSTALL
    rpInfo.dwRestorePtType = (restorePointType != 0) ? restorePointType : 12;
    rpInfo.llSequenceNumber = 0;

    const wchar_t* desc = (description && wcslen(description) > 0) 
        ? description 
        : L"AhBiYout System Restore Snapshot";
    wcsncpy_s(rpInfo.szDescription, MAX_PATH, desc, _TRUNCATE);

    STATEMGRSTATUS smStatus;
    ZeroMemory(&smStatus, sizeof(smStatus));

    BOOL res = pSRSetRestorePointW(&rpInfo, &smStatus);

    if (res && smStatus.nStatus == ERROR_SUCCESS) {
        if (outSequenceNumber) {
            *outSequenceNumber = smStatus.llSequenceNumber;
        }

        // CRITICAL: Win32 SRSetRestorePoint requires END_SYSTEM_CHANGE to finalize and commit the snapshot
        RESTOREPOINTINFOW endInfo;
        ZeroMemory(&endInfo, sizeof(endInfo));
        endInfo.dwEventType = 101; // END_SYSTEM_CHANGE
        endInfo.dwRestorePtType = (restorePointType != 0) ? restorePointType : 12;
        endInfo.llSequenceNumber = smStatus.llSequenceNumber;
        wcsncpy_s(endInfo.szDescription, MAX_PATH, desc, _TRUNCATE);

        STATEMGRSTATUS endStatus;
        ZeroMemory(&endStatus, sizeof(endStatus));
        pSRSetRestorePointW(&endInfo, &endStatus);

        FreeLibrary(hSrClient);

        if (outErrorMessage && maxErrorChars > 0) {
            wcsncpy_s(outErrorMessage, maxErrorChars, L"Restore point created and committed successfully.", _TRUNCATE);
        }
        return true;
    }

    FreeLibrary(hSrClient);

    // If srclient fails with volume locked or shadow storage error, attempt automated PowerShell fallback
    if (smStatus.nStatus != ERROR_SUCCESS) {
        std::wstring safeDesc = EscapePsSingleQuote(desc);
        std::wstring psCmd =
            std::wstring(L"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"try { Enable-ComputerRestore -Drive '")
            + activeDrv + L":\\'; Checkpoint-Computer -Description '" + safeDesc
            + L"' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop; exit 0 } catch { exit 1 }\"";
        DWORD psExit = 1;
        if (RunProcessSilent(psCmd.c_str(), 30000, &psExit) && psExit == 0) {
            if (outSequenceNumber) *outSequenceNumber = 0;
            if (outErrorMessage && maxErrorChars > 0) {
                wcsncpy_s(outErrorMessage, maxErrorChars, L"Restore point created successfully via secondary engine.", _TRUNCATE);
            }
            return true;
        }
    }

    if (outErrorMessage && maxErrorChars > 0) {
        std::wostringstream wss;
        wss << L"Restore point creation failed with code: 0x" << std::hex << smStatus.nStatus;
        if (smStatus.nStatus == 0x80042306) {
            wss << L" (VSS shadow storage quota reached or volume locked)";
        } else if (smStatus.nStatus == 0x80070422) {
            wss << L" (System Restore service is disabled in Windows)";
        }
        wcsncpy_s(outErrorMessage, maxErrorChars, wss.str().c_str(), _TRUNCATE);
    }

    return false;
}

static wchar_t NormalizeRestoreDriveLetter(const wchar_t* driveLetter) {
    if (driveLetter) {
        for (int i = 0; driveLetter[i] != L'\0'; ++i) {
            wchar_t ch = driveLetter[i];
            if (ch >= L'a' && ch <= L'z') return (wchar_t)(ch - L'a' + L'A');
            if (ch >= L'A' && ch <= L'Z') return ch;
        }
    }
    return L'C';
}

bool AhBiSysRestore_EnableProtection(
    const wchar_t* driveLetter,
    wchar_t* outErrorMessage,
    DWORD maxErrorChars
) {
    std::lock_guard<std::mutex> lock(g_restoreMutex);
    EnableRestorePrivileges();

    wchar_t drv = NormalizeRestoreDriveLetter(driveLetter);

    // 1. Reset DisableSR and bypass frequency in both 64-bit and 32-bit registry views
    bool regOk = SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"SystemRestorePointCreationFrequency", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"RPSessionInterval", 1);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore\\Cfg", L"DisableSR", 0);

    // 2. Remove group policy restrictions in both views
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableConfig", 0);

    // 3. Start VSS, srservice, swprv, and sppsvc
    bool vssOk = EnsureServiceRunning(L"VSS", SERVICE_DEMAND_START);
    EnsureServiceRunning(L"srservice", SERVICE_AUTO_START);
    EnsureServiceRunning(L"swprv", SERVICE_DEMAND_START);
    EnsureServiceRunning(L"sppsvc", SERVICE_DEMAND_START);

    // 4. Ensure VSS shadow storage is allocated for requested drive
    wchar_t resizeCmd[256] = { 0 };
    wchar_t addCmd[256] = { 0 };
    wchar_t psCmd[320] = { 0 };
    swprintf_s(resizeCmd, L"cmd.exe /c vssadmin resize shadowstorage /for=%c: /on=%c: /maxsize=10%% >nul 2>&1", drv, drv);
    swprintf_s(addCmd, L"cmd.exe /c vssadmin add shadowstorage /for=%c: /on=%c: /maxsize=10%% >nul 2>&1", drv, drv);
    swprintf_s(psCmd, L"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"try { Enable-ComputerRestore -Drive '%c:\\' -ErrorAction Stop } catch { exit 1 }\"", drv);
    RunProcessSilent(resizeCmd, 3000);
    RunProcessSilent(addCmd, 3000);

    // 5. Windows PowerShell computer restore drive binding
    RunProcessSilent(psCmd, 4000);

    bool ok = (regOk && vssOk);
    if (outErrorMessage && maxErrorChars > 0) {
        wcsncpy_s(outErrorMessage, maxErrorChars,
            ok ? L"System Protection, VSS shadow storage and services enabled successfully."
               : L"Failed to update System Restore registry keys or VSS service.",
            _TRUNCATE);
    }
    return ok;
}

bool AhBiSysRestore_ResetAndEnableProtection(
    const wchar_t* driveLetter,
    wchar_t* outErrorMessage,
    DWORD maxErrorChars
) {
    std::lock_guard<std::mutex> lock(g_restoreMutex);
    EnableRestorePrivileges();

    // 1. Force kill any hung VSS / srservice processes
    RunProcessSilent(L"cmd.exe /c taskkill /f /im vssvc.exe >nul 2>&1", 2000);

    // 2. Re-register core Volume Shadow Copy COM DLLs
    RunProcessSilent(L"cmd.exe /c regsvr32.exe /s ole32.dll & regsvr32.exe /s vss_ps.dll & vssvc.exe /Register >nul 2>&1", 3000);

    // 3. Set services to healthy startup modes and start
    bool vssOk = EnsureServiceRunning(L"VSS", SERVICE_DEMAND_START);
    EnsureServiceRunning(L"srservice", SERVICE_AUTO_START);
    EnsureServiceRunning(L"swprv", SERVICE_DEMAND_START);
    EnsureServiceRunning(L"sppsvc", SERVICE_DEMAND_START);

    // 4. Wipe all blocking policies and set full enable flags across 64-bit and 32-bit registry
    bool regOk = SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"SystemRestorePointCreationFrequency", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"RPSessionInterval", 1);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore\\Cfg", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableSR", 0);
    SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableConfig", 0);

    // 5. Reconfigure VSS shadow storage (10% allocation) for requested drive
    wchar_t drv = NormalizeRestoreDriveLetter(driveLetter);
    wchar_t resizeCmd[256] = { 0 };
    wchar_t addCmd[256] = { 0 };
    wchar_t psCmd[384] = { 0 };
    swprintf_s(resizeCmd, L"cmd.exe /c vssadmin resize shadowstorage /for=%c: /on=%c: /maxsize=10%% >nul 2>&1", drv, drv);
    swprintf_s(addCmd, L"cmd.exe /c vssadmin add shadowstorage /for=%c: /on=%c: /maxsize=10%% >nul 2>&1", drv, drv);
    swprintf_s(psCmd, L"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"try { Enable-ComputerRestore -Drive '%c:\\' -ErrorAction Stop } catch { try { Enable-ComputerRestore -Drive $env:SystemDrive -ErrorAction Stop } catch { exit 1 } }\"", drv);
    RunProcessSilent(resizeCmd, 3000);
    RunProcessSilent(addCmd, 3000);

    // 6. Explicit Enable-ComputerRestore on target drive (with SystemDrive fallback)
    RunProcessSilent(psCmd, 5000);

    bool ok = (regOk && vssOk);
    if (outErrorMessage && maxErrorChars > 0) {
        wcsncpy_s(outErrorMessage, maxErrorChars,
            ok ? L"Complete System Protection reset and re-activation completed successfully."
               : L"Failed to reset System Protection registry keys or VSS service.",
            _TRUNCATE);
    }
    return ok;
}

bool AhBiSysRestore_DisableProtection(
    const wchar_t* driveLetter,
    wchar_t* outErrorMessage,
    DWORD maxErrorChars
) {
    std::lock_guard<std::mutex> lock(g_restoreMutex);
    EnableRestorePrivileges();

    bool hasSpecificDrive = (driveLetter && driveLetter[0] != L'\0');
    wchar_t drv = NormalizeRestoreDriveLetter(driveLetter);

    if (hasSpecificDrive) {
        wchar_t psCmd[320] = { 0 };
        swprintf_s(psCmd, L"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"try { Disable-ComputerRestore -Drive '%c:\\' -ErrorAction Stop } catch { exit 1 }\"", drv);
        RunProcessSilent(psCmd, 4000);
        wchar_t sysDriveEnv[8] = { 0 };
        DWORD sysLen = GetEnvironmentVariableW(L"SystemDrive", sysDriveEnv, 8);
        wchar_t sysLetter = (sysLen > 0 && sysDriveEnv[0] != L'\0') ? towupper(sysDriveEnv[0]) : L'C';
        if (towupper(drv) == sysLetter) {
            SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", 1);
        }
    } else {
        SetRegistryDwordBothViews(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", 1);
    }

    if (outErrorMessage && maxErrorChars > 0) {
        wcsncpy_s(outErrorMessage, maxErrorChars, L"System Protection disabled.", _TRUNCATE);
    }
    return true;
}

const char* AhBiSysRestore_GetStatusJson(const wchar_t* driveLetter) {
    std::lock_guard<std::mutex> lock(g_restoreMutex);

    DWORD disableSR = 0;
    DWORD freq = 1440;

    // Read with 64-bit registry view first
    auto ReadDwordWithView = [](HKEY hRoot, LPCWSTR subKey, LPCWSTR valName, DWORD samDesired, DWORD* outVal) {
        HKEY hKey = NULL;
        if (RegOpenKeyExW(hRoot, subKey, 0, KEY_READ | samDesired, &hKey) == ERROR_SUCCESS) {
            DWORD dwSize = sizeof(DWORD);
            RegQueryValueExW(hKey, valName, NULL, NULL, (LPBYTE)outVal, &dwSize);
            RegCloseKey(hKey);
            return true;
        }
        return false;
    };

    if (!ReadDwordWithView(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", KEY_WOW64_64KEY, &disableSR)) {
        ReadDwordWithView(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"DisableSR", KEY_WOW64_32KEY, &disableSR);
    }

    if (!ReadDwordWithView(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"SystemRestorePointCreationFrequency", KEY_WOW64_64KEY, &freq)) {
        ReadDwordWithView(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore", L"SystemRestorePointCreationFrequency", KEY_WOW64_32KEY, &freq);
    }

    // Check group policy override
    DWORD policyDisableSR = 0;
    if (!ReadDwordWithView(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableSR", KEY_WOW64_64KEY, &policyDisableSR)) {
        ReadDwordWithView(HKEY_LOCAL_MACHINE, L"SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore", L"DisableSR", KEY_WOW64_32KEY, &policyDisableSR);
    }

    // Query VSS, srservice, and swprv status
    std::string vssState = "Unknown";
    std::string srState = "Unknown";
    std::string swprvState = "Unknown";

    SC_HANDLE hSCM = OpenSCManagerW(NULL, NULL, SC_MANAGER_CONNECT);
    if (hSCM) {
        auto CheckState = [hSCM](const wchar_t* svcName) -> std::string {
            SC_HANDLE hSvc = OpenServiceW(hSCM, svcName, SERVICE_QUERY_STATUS);
            if (!hSvc) return "Not Installed";
            SERVICE_STATUS_PROCESS ssp;
            DWORD needed = 0;
            std::string state = "Stopped";
            if (QueryServiceStatusEx(hSvc, SC_STATUS_PROCESS_INFO, (LPBYTE)&ssp, sizeof(ssp), &needed)) {
                if (ssp.dwCurrentState == SERVICE_RUNNING) state = "Running";
                else if (ssp.dwCurrentState == SERVICE_START_PENDING) state = "Starting";
                else if (ssp.dwCurrentState == SERVICE_PAUSED) state = "Paused";
            }
            CloseServiceHandle(hSvc);
            return state;
        };

        vssState = CheckState(L"VSS");
        srState = CheckState(L"srservice");
        swprvState = CheckState(L"swprv");
        CloseServiceHandle(hSCM);
    }

    bool isEnabled = (disableSR == 0 && policyDisableSR == 0);
    wchar_t wDriveCh = (driveLetter && driveLetter[0] != L'\0') ? driveLetter[0] : L'C';
    if (wDriveCh >= L'a' && wDriveCh <= L'z') wDriveCh = wDriveCh - L'a' + L'A';
    char driveChar = (wDriveCh >= L'A' && wDriveCh <= L'Z') ? (char)wDriveCh : 'C';
    std::string targetDrive = std::string(1, driveChar) + ":";

    wchar_t vssCheckCmd[128] = { 0 };
    swprintf_s(vssCheckCmd, L"cmd.exe /d /c vssadmin.exe list shadowstorage /for=%c:", (wchar_t)driveChar);
    DWORD vssCheckExit = 1;
    std::string vssOut = RunProcessCaptureUtf8(vssCheckCmd, 5000, &vssCheckExit);
    // Locale-independent check: vssadmin prints storage association metrics with '%' or size units on success
    bool hasMetrics = (vssOut.find('%') != std::string::npos ||
                       vssOut.find("GB") != std::string::npos ||
                       vssOut.find("MB") != std::string::npos ||
                       vssOut.find("KB") != std::string::npos ||
                       vssOut.find("TB") != std::string::npos);
    bool shadowAllocated = (vssCheckExit == 0 && hasMetrics && vssOut.find("No items") == std::string::npos);

    std::ostringstream ss;
    ss << "{"
       << "\"success\":true,"
       << "\"isProtectionEnabled\":" << (isEnabled ? "true" : "false") << ","
       << "\"disableSR\":" << disableSR << ","
       << "\"policyDisableSR\":" << policyDisableSR << ","
       << "\"creationFrequency\":" << freq << ","
       << "\"vssServiceState\":\"" << EscapeJsonSr(vssState) << "\","
       << "\"srServiceState\":\"" << EscapeJsonSr(srState) << "\","
       << "\"swprvServiceState\":\"" << EscapeJsonSr(swprvState) << "\","
       << "\"shadowStorageAllocated\":" << (shadowAllocated ? "true" : "false") << ","
       << "\"drive\":\"" << targetDrive << "\""
       << "}";

    g_statusJsonCache = ss.str();
    return g_statusJsonCache.c_str();
}

const char* AhBiSysRestore_EnumeratePointsJson() {
    std::lock_guard<std::mutex> lock(g_restoreMutex);

    DWORD exitCode = 1;
    std::string out = RunProcessCaptureUtf8(
        L"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"$ErrorActionPreference='SilentlyContinue'; $pts = @(Get-ComputerRestorePoint | Select-Object @{n='sequenceNumber';e={$_.SequenceNumber}},@{n='description';e={$_.Description}},@{n='eventType';e={[string]$_.EventType}},@{n='restorePointType';e={[string]$_.RestorePointType}},@{n='creationTime';e={if($_.CreationTime){$_.ConvertToDateTime($_.CreationTime).ToString('yyyy-MM-dd HH:mm:ss')}else{''}}}); if($pts.Count -gt 0){ $pts | ConvertTo-Json -Compress } else { '[]' }\"",
        12000,
        &exitCode
    );

    size_t arrStart = out.find('[');
    size_t objStart = out.find('{');
    if (exitCode == 0) {
        if (arrStart != std::string::npos) {
            size_t arrEnd = out.rfind(']');
            if (arrEnd != std::string::npos && arrEnd >= arrStart) {
                g_pointsJsonCache = out.substr(arrStart, arrEnd - arrStart + 1);
                return g_pointsJsonCache.c_str();
            }
        } else if (objStart != std::string::npos) {
            size_t objEnd = out.rfind('}');
            if (objEnd != std::string::npos && objEnd >= objStart) {
                g_pointsJsonCache = "[" + out.substr(objStart, objEnd - objStart + 1) + "]";
                return g_pointsJsonCache.c_str();
            }
        }
    }

    g_pointsJsonCache = "[]";
    return g_pointsJsonCache.c_str();
}

bool AhBiSysRestore_DeletePoint(DWORD sequenceNumber) {
    HMODULE hSrClient = LoadLibraryW(L"srclient.dll");
    if (!hSrClient) return false;

    pfnSRRemoveRestorePoint pSRRemoveRestorePoint = (pfnSRRemoveRestorePoint)GetProcAddress(hSrClient, "SRRemoveRestorePoint");
    if (!pSRRemoveRestorePoint) {
        FreeLibrary(hSrClient);
        return false;
    }

    DWORD res = pSRRemoveRestorePoint(sequenceNumber);
    FreeLibrary(hSrClient);
    return (res == ERROR_SUCCESS);
}

} // extern "C"
