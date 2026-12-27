/**
 * AhBi_Simple_Parttion - Native Win32 Disk & Partition Suite
 * Module 10 Implementation: AhBiFileUnlock.cpp
 * NT Kernel Handle Scanner & Zero-Downtime File Unlock Engine
 */

#include "AhBiFileUnlock.h"
#include <windows.h>
#include <psapi.h>
#include <tlhelp32.h>
#include <sstream>
#include <vector>
#include <string>
#include <mutex>
#include <algorithm>
#include <memory>

#pragma comment(lib, "ntdll.lib")
#pragma comment(lib, "kernel32.lib")
#pragma comment(lib, "psapi.lib")

// NT definitions
#ifndef _NTDEF_
typedef LONG NTSTATUS;
#endif
#define STATUS_INFO_LENGTH_MISMATCH ((NTSTATUS)0xC0000004L)
#define STATUS_SUCCESS ((NTSTATUS)0x00000000L)

typedef enum _SYSTEM_INFORMATION_CLASS_EX {
    SystemExtendedHandleInformation = 64
} SYSTEM_INFORMATION_CLASS_EX;

typedef struct _SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX {
    PVOID Object;
    ULONG_PTR UniqueProcessId;
    ULONG_PTR HandleValue;
    ULONG GrantedAccess;
    USHORT CreatorBackTraceIndex;
    USHORT ObjectTypeIndex;
    ULONG HandleAttributes;
    ULONG Reserved;
} SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX;

typedef struct _SYSTEM_HANDLE_INFORMATION_EX {
    ULONG_PTR NumberOfHandles;
    ULONG_PTR Reserved;
    SYSTEM_HANDLE_TABLE_ENTRY_INFO_EX Handles[1];
} SYSTEM_HANDLE_INFORMATION_EX;

typedef NTSTATUS (NTAPI *pfnNtQuerySystemInformation)(
    ULONG SystemInformationClass,
    PVOID SystemInformation,
    ULONG SystemInformationLength,
    PULONG ReturnLength
);

static pfnNtQuerySystemInformation g_pNtQuerySysInfo = nullptr;
static std::mutex g_unlockMutex;
static std::string g_lockingProcJsonCache = "[]";

static void EnsureNtQuerySysInfo() {
    if (!g_pNtQuerySysInfo) {
        HMODULE hNtdll = GetModuleHandleW(L"ntdll.dll");
        if (hNtdll) {
            g_pNtQuerySysInfo = (pfnNtQuerySystemInformation)GetProcAddress(hNtdll, "NtQuerySystemInformation");
        }
    }
}

AHBI_API bool AhBiFile_EnableDebugPrivilege() {
    HANDLE hToken = NULL;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &hToken)) {
        return false;
    }

    LUID luid;
    if (LookupPrivilegeValueW(NULL, L"SeDebugPrivilege", &luid)) {
        TOKEN_PRIVILEGES tp;
        tp.PrivilegeCount = 1;
        tp.Privileges[0].Luid = luid;
        tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        AdjustTokenPrivileges(hToken, FALSE, &tp, sizeof(TOKEN_PRIVILEGES), NULL, NULL);
    }

    CloseHandle(hToken);
    return true;
}

// Get Process Name by PID
static std::string GetProcessNameFromPid(DWORD pid) {
    if (pid == 0) return "System Idle Process";
    if (pid == 4) return "System";

    char name[MAX_PATH] = "Unknown Process";
    HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, FALSE, pid);
    if (hProc) {
        if (GetProcessImageFileNameA(hProc, name, MAX_PATH)) {
            char* lastSlash = strrchr(name, '\\');
            if (lastSlash) {
                std::string res = lastSlash + 1;
                CloseHandle(hProc);
                return res;
            }
        }
        CloseHandle(hProc);
    }
    return name;
}

static std::string EscapeJsonLocal(const std::string& input) {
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

// Normalized path comparison helper (exact file or strict directory boundary)
static bool PathsMatch(const std::wstring& path1, const std::wstring& targetPath) {
    if (path1.empty() || targetPath.empty()) return false;
    std::wstring p1 = path1;
    std::wstring p2 = targetPath;
    std::transform(p1.begin(), p1.end(), p1.begin(), ::towlower);
    std::transform(p2.begin(), p2.end(), p2.begin(), ::towlower);

    // Strip \\?\ prefix if present
    if (p1.rfind(L"\\\\?\\", 0) == 0) p1 = p1.substr(4);
    if (p2.rfind(L"\\\\?\\", 0) == 0) p2 = p2.substr(4);

    // Trim trailing backslashes (preserve drive root like "c:\")
    while (p1.size() > 3 && p1.back() == L'\\') p1.pop_back();
    while (p2.size() > 3 && p2.back() == L'\\') p2.pop_back();

    if (p1 == p2) return true;
    if (p2.size() >= 3 && p2.back() == L'\\') {
        return p1.rfind(p2, 0) == 0;
    }
    return p1.size() > p2.size() && p1.rfind(p2, 0) == 0 && p1[p2.size()] == L'\\';
}

// Thread-safe query for file handle path (with timeout protection to avoid hanging on named pipes)
struct HandlePathQueryContext {
    HANDLE hDupWorker;
    wchar_t outPath[MAX_PATH];
    bool success;
};

static DWORD WINAPI QueryHandlePathWorker(LPVOID lpParam) {
    auto* holder = static_cast<std::shared_ptr<HandlePathQueryContext>*>(lpParam);
    std::shared_ptr<HandlePathQueryContext> ctx = *holder;
    delete holder;

    DWORD res = GetFinalPathNameByHandleW(ctx->hDupWorker, ctx->outPath, MAX_PATH, FILE_NAME_NORMALIZED);
    if (res > 0 && res < MAX_PATH) {
        ctx->success = true;
    } else {
        ctx->success = false;
    }
    CloseHandle(ctx->hDupWorker);
    ctx->hDupWorker = NULL;
    return 0;
}

static bool SafeGetHandlePath(HANDLE hDup, std::wstring& outPath) {
    HANDLE hDupWorker = NULL;
    if (!DuplicateHandle(GetCurrentProcess(), hDup, GetCurrentProcess(), &hDupWorker, 0, FALSE, DUPLICATE_SAME_ACCESS)) {
        return false;
    }

    auto ctx = std::make_shared<HandlePathQueryContext>();
    ctx->hDupWorker = hDupWorker;
    ZeroMemory(ctx->outPath, sizeof(ctx->outPath));
    ctx->success = false;

    auto* holder = new std::shared_ptr<HandlePathQueryContext>(ctx);
    HANDLE hThread = CreateThread(NULL, 0, QueryHandlePathWorker, holder, 0, NULL);
    if (!hThread) {
        delete holder;
        CloseHandle(hDupWorker);
        return false;
    }

    // Wait max 250ms; never use TerminateThread to prevent heap/loader critical-section deadlocks
    DWORD wait = WaitForSingleObject(hThread, 250);
    if (wait == WAIT_OBJECT_0) {
        bool ok = ctx->success;
        if (ok) outPath = ctx->outPath;
        CloseHandle(hThread);
        return ok;
    }

    CancelSynchronousIo(hThread);
    CloseHandle(hThread);
    return false;
}

AHBI_API const char* AhBiFile_GetLockingProcessesJson(const wchar_t* targetFilePath) {
    std::lock_guard<std::mutex> lock(g_unlockMutex);
    AhBiFile_EnableDebugPrivilege();
    EnsureNtQuerySysInfo();

    if (!g_pNtQuerySysInfo || !targetFilePath) {
        g_lockingProcJsonCache = "[]";
        return g_lockingProcJsonCache.c_str();
    }

    wchar_t fullTargetPath[MAX_PATH] = { 0 };
    GetFullPathNameW(targetFilePath, MAX_PATH, fullTargetPath, NULL);
    std::wstring targetStr(fullTargetPath);

    ULONG bufSize = 1024 * 1024 * 4; // Initial 4MB
    std::vector<BYTE> buffer;
    NTSTATUS status = STATUS_INFO_LENGTH_MISMATCH;

    for (int retry = 0; retry < 5; ++retry) {
        buffer.resize(bufSize);
        ULONG returnLength = 0;
        status = g_pNtQuerySysInfo(SystemExtendedHandleInformation, buffer.data(), bufSize, &returnLength);
        if (status == STATUS_SUCCESS) break;
        if (status == STATUS_INFO_LENGTH_MISMATCH) {
            bufSize = returnLength + (1024 * 256);
        } else {
            break;
        }
    }

    if (status != STATUS_SUCCESS) {
        g_lockingProcJsonCache = "[]";
        return g_lockingProcJsonCache.c_str();
    }

    SYSTEM_HANDLE_INFORMATION_EX* handleInfo = (SYSTEM_HANDLE_INFORMATION_EX*)buffer.data();
    DWORD currentPid = GetCurrentProcessId();

    std::ostringstream ss;
    ss << "[";
    int matchCount = 0;

    for (ULONG_PTR i = 0; i < handleInfo->NumberOfHandles; ++i) {
        const auto& entry = handleInfo->Handles[i];
        DWORD pid = (DWORD)entry.UniqueProcessId;

        // Skip current process, Idle, System
        if (pid == currentPid || pid <= 4) continue;

        HANDLE hProcess = OpenProcess(PROCESS_DUP_HANDLE, FALSE, pid);
        if (!hProcess) continue;

        HANDLE hDup = NULL;
        if (DuplicateHandle(hProcess, (HANDLE)entry.HandleValue, GetCurrentProcess(), &hDup, 0, FALSE, DUPLICATE_SAME_ACCESS)) {
            // Check if this object is a disk file
            if (GetFileType(hDup) == FILE_TYPE_DISK) {
                std::wstring resolvedPath;
                if (SafeGetHandlePath(hDup, resolvedPath)) {
                    if (PathsMatch(resolvedPath, targetStr)) {
                        if (matchCount > 0) ss << ",";
                        std::string procName = GetProcessNameFromPid(pid);

                        int u8Size = WideCharToMultiByte(CP_UTF8, 0, resolvedPath.c_str(), -1, NULL, 0, NULL, NULL);
                        std::string u8Path(u8Size > 0 ? u8Size - 1 : 0, 0);
                        if (u8Size > 1) WideCharToMultiByte(CP_UTF8, 0, resolvedPath.c_str(), -1, &u8Path[0], u8Size, NULL, NULL);

                        ss << "{"
                           << "\"pid\":" << pid << ","
                           << "\"processName\":\"" << EscapeJsonLocal(procName) << "\","
                           << "\"handle\":" << entry.HandleValue << ","
                           << "\"path\":\"" << EscapeJsonLocal(u8Path) << "\""
                           << "}";
                        matchCount++;
                    }
                }
            }
            CloseHandle(hDup);
        }
        CloseHandle(hProcess);
    }

    ss << "]";
    g_lockingProcJsonCache = ss.str();
    return g_lockingProcJsonCache.c_str();
}

AHBI_API bool AhBiFile_UnlockPath(const wchar_t* targetFilePath, int* outClosedHandlesCount) {
    std::lock_guard<std::mutex> lock(g_unlockMutex);
    AhBiFile_EnableDebugPrivilege();
    EnsureNtQuerySysInfo();

    if (outClosedHandlesCount) *outClosedHandlesCount = 0;
    if (!g_pNtQuerySysInfo || !targetFilePath) return false;

    wchar_t fullTargetPath[MAX_PATH] = { 0 };
    GetFullPathNameW(targetFilePath, MAX_PATH, fullTargetPath, NULL);
    std::wstring targetStr(fullTargetPath);

    ULONG bufSize = 1024 * 1024 * 4;
    std::vector<BYTE> buffer;
    NTSTATUS status = STATUS_INFO_LENGTH_MISMATCH;

    for (int retry = 0; retry < 5; ++retry) {
        buffer.resize(bufSize);
        ULONG returnLength = 0;
        status = g_pNtQuerySysInfo(SystemExtendedHandleInformation, buffer.data(), bufSize, &returnLength);
        if (status == STATUS_SUCCESS) break;
        if (status == STATUS_INFO_LENGTH_MISMATCH) {
            bufSize = returnLength + (1024 * 256);
        } else {
            break;
        }
    }

    if (status != STATUS_SUCCESS) return false;

    SYSTEM_HANDLE_INFORMATION_EX* handleInfo = (SYSTEM_HANDLE_INFORMATION_EX*)buffer.data();
    DWORD currentPid = GetCurrentProcessId();
    int closedCount = 0;

    for (ULONG_PTR i = 0; i < handleInfo->NumberOfHandles; ++i) {
        const auto& entry = handleInfo->Handles[i];
        DWORD pid = (DWORD)entry.UniqueProcessId;
        if (pid == currentPid || pid <= 4) continue;

        HANDLE hProcess = OpenProcess(PROCESS_DUP_HANDLE, FALSE, pid);
        if (!hProcess) continue;

        HANDLE hDup = NULL;
        if (DuplicateHandle(hProcess, (HANDLE)entry.HandleValue, GetCurrentProcess(), &hDup, 0, FALSE, DUPLICATE_SAME_ACCESS)) {
            if (GetFileType(hDup) == FILE_TYPE_DISK) {
                std::wstring resolvedPath;
                if (SafeGetHandlePath(hDup, resolvedPath)) {
                    if (PathsMatch(resolvedPath, targetStr)) {
                        // Close remote handle via DUPLICATE_CLOSE_SOURCE!
                        HANDLE hDummy = NULL;
                        if (DuplicateHandle(hProcess, (HANDLE)entry.HandleValue, GetCurrentProcess(), &hDummy, 0, FALSE, DUPLICATE_CLOSE_SOURCE)) {
                            if (hDummy) CloseHandle(hDummy);
                            closedCount++;
                        }
                    }
                }
            }
            CloseHandle(hDup);
        }
        CloseHandle(hProcess);
    }

    if (outClosedHandlesCount) *outClosedHandlesCount = closedCount;
    return (closedCount > 0);
}

AHBI_API bool AhBiFile_ForceKillLockingProcesses(const wchar_t* targetFilePath, int* outKilledProcessesCount) {
    if (outKilledProcessesCount) *outKilledProcessesCount = 0;
    if (!targetFilePath) return false;

    // Collect locking PIDs BEFORE unlocking handles so processes are not missed after handle closure
    const char* json = AhBiFile_GetLockingProcessesJson(targetFilePath);
    std::string s = json ? json : "";

    // Attempt graceful handle unlock first
    AhBiFile_UnlockPath(targetFilePath, nullptr);

    if (s.length() <= 2) return true; // No locking processes found
    std::vector<DWORD> pidsToKill;
    size_t pos = 0;
    while ((pos = s.find("\"pid\":", pos)) != std::string::npos) {
        pos += 6;
        DWORD pid = (DWORD)std::strtoul(s.c_str() + pos, NULL, 10);
        if (pid > 4 && pid != GetCurrentProcessId()) {
            if (std::find(pidsToKill.begin(), pidsToKill.end(), pid) == pidsToKill.end()) {
                pidsToKill.push_back(pid);
            }
        }
    }

    int killedCount = 0;
    for (DWORD pid : pidsToKill) {
        HANDLE hProc = OpenProcess(PROCESS_TERMINATE, FALSE, pid);
        if (hProc) {
            if (TerminateProcess(hProc, 1)) {
                killedCount++;
            }
            CloseHandle(hProc);
        }
    }

    if (outKilledProcessesCount) *outKilledProcessesCount = killedCount;
    return (killedCount > 0);
}
