/**
 * AhBi_Simple_Parttion - Native Win32 Disk & Partition Suite
 * Implementation: AhBiVssLite.cpp
 * Windows Locked Files Direct Copy & VSS Binary Parser Engine
 */

#include "AhBiVssLite.h"
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <sstream>
#include <vector>

#pragma comment(lib, "shlwapi.lib")

static std::string g_vssVolumeListJson = "[]";

// Helper to ensure all parent directories exist for a file path
static void EnsureParentDirectoryExists(const wchar_t* filePath) {
    if (!filePath) return;
    wchar_t dirPath[MAX_PATH] = { 0 };
    wcsncpy_s(dirPath, MAX_PATH, filePath, _TRUNCATE);
    PathRemoveFileSpecW(dirPath);
    
    // Recursive folder creation
    SHCreateDirectoryExW(NULL, dirPath, NULL);
}

AHBI_API bool AhBiVss_EnableBackupPrivileges() {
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
    EnablePriv(L"SeSecurityPrivilege");

    CloseHandle(hToken);
    return true;
}

AHBI_API bool AhBiVss_CopyLockedFile(const wchar_t* sourceFilePath, const wchar_t* destFilePath, AhBiVssCopyResult* result) {
    if (!sourceFilePath || !destFilePath) return false;

    AhBiVss_EnableBackupPrivileges();

    if (result) {
        ZeroMemory(result, sizeof(AhBiVssCopyResult));
        wcsncpy_s(result->sourcePath, MAX_PATH, sourceFilePath, _TRUNCATE);
        wcsncpy_s(result->destinationPath, MAX_PATH, destFilePath, _TRUNCATE);
    }

    // Ensure parent destination directory exists before attempting CreateFileW
    EnsureParentDirectoryExists(destFilePath);

    // 1. First attempt: Direct Win32 CopyFile with elevated backup semantics
    HANDLE hSource = CreateFileW(
        sourceFilePath,
        GENERIC_READ,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        NULL,
        OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_SEQUENTIAL_SCAN,
        NULL
    );

    if (hSource != INVALID_HANDLE_VALUE) {
        HANDLE hDest = CreateFileW(
            destFilePath,
            GENERIC_WRITE,
            0,
            NULL,
            CREATE_ALWAYS,
            FILE_ATTRIBUTE_NORMAL,
            NULL
        );

        if (hDest != INVALID_HANDLE_VALUE) {
            BYTE buffer[65536];
            DWORD bytesRead = 0, bytesWritten = 0;
            unsigned __int64 totalBytes = 0;
            bool copyOk = true;

            while (ReadFile(hSource, buffer, sizeof(buffer), &bytesRead, NULL) && bytesRead > 0) {
                if (!WriteFile(hDest, buffer, bytesRead, &bytesWritten, NULL) || bytesWritten != bytesRead) {
                    copyOk = false;
                    break;
                }
                totalBytes += bytesWritten;
            }

            CloseHandle(hDest);
            CloseHandle(hSource);

            if (copyOk) {
                if (result) {
                    result->success = true;
                    result->bytesCopied = totalBytes;
                }
                return true;
            }
        } else {
            CloseHandle(hSource);
        }
    }

    // 2. Second attempt: If it is a live registry hive on the RUNNING OS drive (not offline WinPE target), use RegSaveKeyExW
    wchar_t runningWinDir[MAX_PATH] = { 0 };
    GetWindowsDirectoryW(runningWinDir, MAX_PATH);
    wchar_t srcDrive = (sourceFilePath[0] != L'\0' && sourceFilePath[1] == L':') ? towupper(sourceFilePath[0]) : L'\0';
    wchar_t runDrive = (runningWinDir[0] != L'\0' && runningWinDir[1] == L':') ? towupper(runningWinDir[0]) : L'\0';
    bool isRunningOsDrive = (srcDrive == L'\0' || srcDrive == runDrive);

    std::wstring srcLower(sourceFilePath);
    for (auto& c : srcLower) c = towlower(c);

    HKEY hTargetRoot = NULL;
    LPCWSTR subKeyToSave = NULL;

    if (isRunningOsDrive) {
        if (srcLower.find(L"system32\\config\\system") != std::wstring::npos) {
            hTargetRoot = HKEY_LOCAL_MACHINE;
            subKeyToSave = L"SYSTEM";
        } else if (srcLower.find(L"system32\\config\\sam") != std::wstring::npos) {
            hTargetRoot = HKEY_LOCAL_MACHINE;
            subKeyToSave = L"SAM";
        } else if (srcLower.find(L"system32\\config\\software") != std::wstring::npos) {
            hTargetRoot = HKEY_LOCAL_MACHINE;
            subKeyToSave = L"SOFTWARE";
        } else if (srcLower.find(L"system32\\config\\security") != std::wstring::npos) {
            hTargetRoot = HKEY_LOCAL_MACHINE;
            subKeyToSave = L"SECURITY";
        }
    }

    if (hTargetRoot && subKeyToSave) {
        HKEY hKey = NULL;
        if (RegOpenKeyExW(hTargetRoot, subKeyToSave, 0, KEY_READ, &hKey) == ERROR_SUCCESS) {
            // Delete destination file if exists before RegSaveKeyExW
            DeleteFileW(destFilePath);
            LONG saveRes = RegSaveKeyExW(hKey, destFilePath, NULL, REG_LATEST_FORMAT);
            RegCloseKey(hKey);

            if (saveRes == ERROR_SUCCESS) {
                WIN32_FILE_ATTRIBUTE_DATA fileData;
                if (GetFileAttributesExW(destFilePath, GetFileExInfoStandard, &fileData)) {
                    ULARGE_INTEGER fileSize;
                    fileSize.LowPart = fileData.nFileSizeLow;
                    fileSize.HighPart = fileData.nFileSizeHigh;
                    if (result) {
                        result->success = true;
                        result->bytesCopied = fileSize.QuadPart;
                    }
                }
                return true;
            }
        }
    }

    if (result) {
        result->success = false;
        result->errorCode = GetLastError();
    }
    return false;
}

AHBI_API bool AhBiVss_DumpCoreSystemHives(const wchar_t* destinationDirectory) {
    if (!destinationDirectory) return false;

    AhBiVss_EnableBackupPrivileges();
    SHCreateDirectoryExW(NULL, destinationDirectory, NULL);

    wchar_t systemRoot[MAX_PATH];
    GetWindowsDirectoryW(systemRoot, MAX_PATH);

    const wchar_t* hives[] = { L"SYSTEM", L"SAM", L"SOFTWARE", L"SECURITY" };
    bool allSuccess = true;

    for (int i = 0; i < 4; ++i) {
        wchar_t src[MAX_PATH] = { 0 };
        wchar_t dst[MAX_PATH] = { 0 };
        int srcLen = _snwprintf_s(src, MAX_PATH, _TRUNCATE, L"%s\\System32\\config\\%s", systemRoot, hives[i]);
        int dstLen = _snwprintf_s(dst, MAX_PATH, _TRUNCATE, L"%s\\%s.bak", destinationDirectory, hives[i]);
        if (srcLen < 0 || dstLen < 0) {
            allSuccess = false;
            continue;
        }

        AhBiVssCopyResult res;
        if (!AhBiVss_CopyLockedFile(src, dst, &res)) {
            allSuccess = false;
        }
    }

    return allSuccess;
}

AHBI_API bool AhBiVss_BackupSystemHives(const wchar_t* destinationDirectory) {
    return AhBiVss_DumpCoreSystemHives(destinationDirectory);
}

static std::string EscapeJsonVss(const std::string& input) {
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

AHBI_API const char* AhBiVss_ListShadowVolumesJson() {
    HANDLE hRead = NULL, hWrite = NULL;
    SECURITY_ATTRIBUTES sa = { sizeof(SECURITY_ATTRIBUTES), NULL, TRUE };
    if (!CreatePipe(&hRead, &hWrite, &sa, 0)) {
        g_vssVolumeListJson = "[]";
        return g_vssVolumeListJson.c_str();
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

    wchar_t cmd[] = L"cmd.exe /d /c vssadmin.exe list shadows";
    if (!CreateProcessW(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        CloseHandle(hWrite);
        CloseHandle(hRead);
        g_vssVolumeListJson = "[]";
        return g_vssVolumeListJson.c_str();
    }
    CloseHandle(hWrite);

    std::string raw;
    char buf[2048];
    DWORD readBytes = 0;
    const ULONGLONG deadline = GetTickCount64() + 10000ULL;
    for (;;) {
        DWORD available = 0;
        if (PeekNamedPipe(hRead, NULL, 0, NULL, &available, NULL)) {
            if (available > 0) {
                DWORD toRead = (available < sizeof(buf)) ? available : (DWORD)sizeof(buf);
                if (ReadFile(hRead, buf, toRead, &readBytes, NULL) && readBytes > 0) {
                    raw.append(buf, readBytes);
                    continue;
                }
            }
        } else {
            break;
        }
        if (WaitForSingleObject(pi.hProcess, 50) == WAIT_OBJECT_0) {
            while (PeekNamedPipe(hRead, NULL, 0, NULL, &available, NULL) && available > 0) {
                DWORD toRead = (available < sizeof(buf)) ? available : (DWORD)sizeof(buf);
                if (!ReadFile(hRead, buf, toRead, &readBytes, NULL) || readBytes == 0) break;
                raw.append(buf, readBytes);
            }
            break;
        }
        if (GetTickCount64() >= deadline) {
            TerminateProcess(pi.hProcess, WAIT_TIMEOUT);
            break;
        }
    }
    CloseHandle(hRead);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);

    std::ostringstream ss;
    ss << "[";
    int count = 0;
    std::istringstream lines(raw);
    std::string line;
    while (std::getline(lines, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        size_t pos = line.find("HarddiskVolumeShadowCopy");
        if (pos != std::string::npos) {
            size_t start = line.find("\\\\?\\GLOBALROOT", 0);
            std::string devPath = (start != std::string::npos) ? line.substr(start) : line.substr(pos);
            while (!devPath.empty() && (devPath.back() == ' ' || devPath.back() == '\t')) devPath.pop_back();
            if (count > 0) ss << ",";
            ss << "{"
               << "\"mountPoint\":\"" << EscapeJsonVss(devPath) << "\","
               << "\"isVssAvailable\":true,"
               << "\"status\":\"ShadowCopy\""
               << "}";
            count++;
        }
    }
    ss << "]";
    g_vssVolumeListJson = ss.str();
    return g_vssVolumeListJson.c_str();
}
