/**
 * AhBi_Simple_Parttion - Native C++ Sidecar Command Execution Engine
 * File: src/services/ahbiyout-core.cpp
 *
 * Full UTF-8 <-> UTF-16LE support, Unicode CreateProcessW, Direct Win32 IOCTL
 * topology scanning, safe temp-file DiskPart runner, and WinPE environment probe.
 */

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <iostream>
#include <string>
#include <vector>
#include <shlobj.h>
#include <shellapi.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include "../native/AhBiNativeSuite.h"

// -------- UTF-8 / UTF-16LE Conversion --------
static std::wstring Utf8ToWide(const std::string& utf8) {
    if (utf8.empty()) return L"";
    int needed = MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), (int)utf8.length(), NULL, 0);
    if (needed <= 0) return L"";
    std::wstring wide(needed, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8.c_str(), (int)utf8.length(), &wide[0], needed);
    return wide;
}

static std::string WideToUtf8(const std::wstring& wstr) {
    if (wstr.empty()) return "";
    int needed = WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), (int)wstr.length(), NULL, 0, NULL, NULL);
    if (needed <= 0) return "";
    std::string out(needed, '\0');
    WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), (int)wstr.length(), &out[0], needed, NULL, NULL);
    return out;
}

static std::string CodePageToUtf8(const std::string& raw, UINT cp) {
    if (raw.empty() || raw.size() > 0x7FFFFFFFU) return "";
    int needed = MultiByteToWideChar(cp, 0, raw.data(), (int)raw.size(), NULL, 0);
    if (needed <= 0) return "";
    std::wstring wide(needed, L'\0');
    MultiByteToWideChar(cp, 0, raw.data(), (int)raw.size(), &wide[0], needed);
    return WideToUtf8(wide);
}

static std::string EnsureUtf8FromProcessBytes(const std::string& raw) {
    if (raw.empty()) return "";
    if (raw.size() >= 2 && (unsigned char)raw[0] == 0xFF && (unsigned char)raw[1] == 0xFE) {
        size_t wlen = (raw.size() - 2) / 2;
        if (wlen == 0) return "";
        std::wstring wide(wlen, L'\0');
        memcpy(&wide[0], raw.data() + 2, wlen * sizeof(wchar_t));
        return WideToUtf8(wide);
    }
    const std::string payload =
        (raw.size() >= 3 && (unsigned char)raw[0] == 0xEF && (unsigned char)raw[1] == 0xBB && (unsigned char)raw[2] == 0xBF)
        ? raw.substr(3)
        : raw;
    if (payload.empty()) return "";
    if (payload.size() <= 0x7FFFFFFFU &&
        MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, payload.data(), (int)payload.size(), NULL, 0) > 0) {
        return payload;
    }
    UINT oemCp = GetOEMCP();
    if (oemCp != CP_UTF8) {
        std::string converted = CodePageToUtf8(payload, oemCp);
        if (!converted.empty()) return converted;
    }
    UINT acp = GetACP();
    if (acp != CP_UTF8 && acp != oemCp) {
        std::string converted = CodePageToUtf8(payload, acp);
        if (!converted.empty()) return converted;
    }
    return payload;
}

static bool HasDiskpartError(const std::string& outputUtf8) {
    if (outputUtf8.empty()) return false;
    std::string lower;
    lower.reserve(outputUtf8.size());
    for (unsigned char c : outputUtf8) {
        if (c >= 'A' && c <= 'Z') lower.push_back((char)(c - 'A' + 'a'));
        else lower.push_back((char)c);
    }
    static const char* const enPatterns[] = {
        "diskpart has encountered an error",
        "virtual disk service error",
        "the arguments specified for this command are not valid",
        "the disk you specified is not valid",
        "the partition you specified is not valid",
        "there is no disk selected",
        "there is no partition selected",
        "there is no volume selected",
        "access is denied"
    };
    for (const char* pat : enPatterns) {
        if (lower.find(pat) != std::string::npos) return true;
    }
    // Use pure ASCII \uXXXX wide literals so MSVC/MinGW produce identical UTF-8 regardless of source codepage
    static const wchar_t* const koPatterns[] = {
        L"diskpart\uc5d0\uc11c \uc624\ub958\uac00 \ubc1c\uc0dd",
        L"\uac00\uc0c1 \ub514\uc2a4\ud06c \uc11c\ube44\uc2a4 \uc624\ub958",
        L"\uc9c0\uc815\ud55c \ub514\uc2a4\ud06c\uac00 \uc62c\ubc14\ub974\uc9c0 \uc54a\uc2b5\ub2c8\ub2e4",
        L"\uc9c0\uc815\ud55c \ud30c\ud2f0\uc158\uc774 \uc62c\ubc14\ub974\uc9c0 \uc54a\uc2b5\ub2c8\ub2e4",
        L"\uc9c0\uc815\ud55c \ubcfc\ub968\uc774 \uc62c\ubc14\ub974\uc9c0 \uc54a\uc2b5\ub2c8\ub2e4",
        L"\uc120\ud0dd\ud55c \ub514\uc2a4\ud06c\uac00 \uc5c6\uc2b5\ub2c8\ub2e4",
        L"\uc120\ud0dd\ud55c \ud30c\ud2f0\uc158\uc774 \uc5c6\uc2b5\ub2c8\ub2e4",
        L"\uc120\ud0dd\ud55c \ubcfc\ub968\uc774 \uc5c6\uc2b5\ub2c8\ub2e4",
        L"\uc774 \uba85\ub839\uc5d0 \uc9c0\uc815\ud55c \uc778\uc218\uac00 \uc62c\ubc14\ub974\uc9c0 \uc54a\uc2b5\ub2c8\ub2e4",
        L"\uc561\uc138\uc2a4\uac00 \uac70\ubd80\ub418\uc5c8\uc2b5\ub2c8\ub2e4",
        L"\uc0ac\uc6a9\ud560 \uc218 \uc788\ub294 \uacf5\uac04\uc774 \ucda9\ubd84\ud558\uc9c0 \uc54a\uc2b5\ub2c8\ub2e4"
    };
    for (const wchar_t* wpat : koPatterns) {
        std::string u8pat = WideToUtf8(wpat);
        if (!u8pat.empty() && lower.find(u8pat) != std::string::npos) return true;
    }
    return false;
}


// -------- JSON Helpers --------
static std::string EscapeJsonString(const std::string& input) {
    std::string output;
    output.reserve(input.size() + 8);
    for (unsigned char c : input) {
        if (c == '"') output += "\\\"";
        else if (c == '\\') output += "\\\\";
        else if (c == '\b') output += "\\b";
        else if (c == '\f') output += "\\f";
        else if (c == '\n') output += "\\n";
        else if (c == '\r') output += "\\r";
        else if (c == '\t') output += "\\t";
        else if (c < 0x20) {
            char hex[8];
            snprintf(hex, sizeof(hex), "\\u%04x", c);
            output += hex;
        } else {
            output += (char)c;
        }
    }
    return output;
}

static std::string getJsonKeyValue(const std::string& json, const std::string& key) {
    const std::string needle = "\"" + key + "\"";
    size_t searchFrom = 0;
    while (true) {
        size_t keyPos = json.find(needle, searchFrom);
        if (keyPos == std::string::npos) return "";
        size_t afterKey = json.find_first_not_of(" \t\r\n", keyPos + needle.length());
        if (afterKey == std::string::npos) return "";
        if (json[afterKey] != ':') {
            searchFrom = keyPos + needle.length();
            continue;
        }
        size_t startPos = json.find_first_not_of(" \t\r\n", afterKey + 1);
        if (startPos == std::string::npos) return "";

        if (json[startPos] == '"') {
            std::string result;
            bool escaped = false;
            for (size_t i = startPos + 1; i < json.length(); ++i) {
                char c = json[i];
                if (escaped) {
                    if (c == 'n') result += '\n';
                    else if (c == 'r') result += '\r';
                    else if (c == 't') result += '\t';
                    else if (c == 'b') result += '\b';
                    else if (c == 'f') result += '\f';
                    else if (c == '\\') result += '\\';
                    else if (c == '"') result += '"';
                    else if (c == '/') result += '/';
                    else {
                        result += c;
                    }
                    escaped = false;
                } else if (c == '\\') {
                    escaped = true;
                } else if (c == '"') {
                    return result;
                } else {
                    result += c;
                }
            }
            return result;
        } else if (json[startPos] == '{' || json[startPos] == '[') {
            char openCh = json[startPos];
            char closeCh = (openCh == '{') ? '}' : ']';
            int depth = 0;
            bool inStr = false;
            bool esc = false;
            for (size_t i = startPos; i < json.length(); ++i) {
                char c = json[i];
                if (inStr) {
                    if (esc) esc = false;
                    else if (c == '\\') esc = true;
                    else if (c == '"') inStr = false;
                } else {
                    if (c == '"') inStr = true;
                    else if (c == openCh) depth++;
                    else if (c == closeCh) {
                        depth--;
                        if (depth == 0) {
                            return json.substr(startPos, i - startPos + 1);
                        }
                    }
                }
            }
            return "";
        } else {
            size_t endPos = json.find_first_of(", \t\r\n}]", startPos);
            if (endPos == std::string::npos) endPos = json.length();
            return json.substr(startPos, endPos - startPos);
        }
    }
}

struct ResolvedShellCmd {
    std::string command;
    bool isPowerShell;
};

static bool HasPowerShellExecutable() {
    const wchar_t* candidates[] = {
        L"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        L"C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe",
        L"X:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
        L"X:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe"
    };
    for (int i = 0; i < 4; ++i) {
        DWORD attr = GetFileAttributesW(candidates[i]);
        if (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY)) {
            return true;
        }
    }
    wchar_t found[MAX_PATH] = { 0 };
    return SearchPathW(NULL, L"powershell.exe", NULL, MAX_PATH, found, NULL) > 0;
}

static bool IsLongRunningCommand(const std::string& action, const std::string& command) {
    if (action == "disk-imaging-op" || action == "disk-run-external" || action == "repair-run-external") {
        return true;
    }
    std::string lower = command;
    for (char& c : lower) {
        if (c >= 'A' && c <= 'Z') c = (char)(c - 'A' + 'a');
    }
    return lower.find("dism") != std::string::npos ||
           lower.find("chkdsk") != std::string::npos ||
           lower.find("/capture-image") != std::string::npos ||
           lower.find("/apply-image") != std::string::npos ||
           lower.find("/export-image") != std::string::npos ||
           lower.find("compact vdisk") != std::string::npos ||
           lower.find("repair-volume") != std::string::npos;
}

static ResolvedShellCmd ExtractShellCommand(const std::string& payload) {
    const bool hasPs = HasPowerShellExecutable();
    std::string cmdVal = getJsonKeyValue(payload, "cmd");
    std::string psVal = getJsonKeyValue(payload, "ps");
    if (!cmdVal.empty() && cmdVal[0] == '{') {
        std::string innerPs = getJsonKeyValue(cmdVal, "ps");
        std::string innerCmd = getJsonKeyValue(cmdVal, "cmd");
        if (hasPs && !innerPs.empty()) return { innerPs, true };
        if (!innerCmd.empty()) return { innerCmd, false };
        if (!innerPs.empty()) return { innerPs, true };
        return { "", false };
    }
    if (hasPs && !psVal.empty() && psVal[0] != '{') return { psVal, true };
    if (!cmdVal.empty()) return { cmdVal, false };
    if (!psVal.empty() && psVal[0] != '{') return { psVal, true };
    return { "", false };
}

// -------- WinPE & Admin Token Helpers --------
static bool DetectWinPEMiniNt() {
    HKEY hKey = NULL;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"SYSTEM\\CurrentControlSet\\Control\\MiniNT", 0, KEY_READ, &hKey) == ERROR_SUCCESS) {
        RegCloseKey(hKey);
        return true;
    }
    DWORD attr = GetFileAttributesW(L"X:\\Windows\\System32\\winpe.bmp");
    return (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY));
}

static bool IsCurrentProcessElevated() {
    BOOL elevated = FALSE;
    HANDLE hToken = NULL;
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &hToken)) {
        TOKEN_ELEVATION te;
        DWORD size = sizeof(TOKEN_ELEVATION);
        if (GetTokenInformation(hToken, TokenElevation, &te, sizeof(te), &size)) {
            elevated = te.TokenIsElevated != 0;
        }
        CloseHandle(hToken);
    }
    return elevated || DetectWinPEMiniNt();
}

// -------- Unicode Process Execution Helper --------
static std::string ExecuteFullCommandLine(const std::wstring& fullLine, DWORD* outExitCode = nullptr, ULONGLONG timeoutMs = 120000ULL) {
    if (fullLine.empty()) {
        if (outExitCode) *outExitCode = 1;
        return "";
    }

    HANDLE hReadPipe = NULL, hWritePipe = NULL;
    SECURITY_ATTRIBUTES sa;
    sa.nLength = sizeof(SECURITY_ATTRIBUTES);
    sa.bInheritHandle = TRUE;
    sa.lpSecurityDescriptor = NULL;

    if (!CreatePipe(&hReadPipe, &hWritePipe, &sa, 0)) {
        if (outExitCode) *outExitCode = 1;
        return "Error: CreatePipe failed.";
    }
    SetHandleInformation(hReadPipe, HANDLE_FLAG_INHERIT, 0);

    PROCESS_INFORMATION pi;
    STARTUPINFOW si;
    ZeroMemory(&pi, sizeof(pi));
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(STARTUPINFOW);
    si.hStdError = hWritePipe;
    si.hStdOutput = hWritePipe;
    si.dwFlags |= STARTF_USESTDHANDLES;

    std::vector<wchar_t> writable(fullLine.begin(), fullLine.end());
    writable.push_back(L'\0');

    if (!CreateProcessW(NULL, writable.data(), NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        CloseHandle(hWritePipe);
        CloseHandle(hReadPipe);
        if (outExitCode) *outExitCode = 1;
        return "Error: CreateProcessW failed.";
    }

    CloseHandle(hWritePipe);

    std::string raw;
    char buffer[2048];
    DWORD bytesRead = 0;
    const ULONGLONG deadline = GetTickCount64() + timeoutMs;
    bool timedOut = false;

    for (;;) {
        DWORD available = 0;
        if (PeekNamedPipe(hReadPipe, NULL, 0, NULL, &available, NULL)) {
            if (available > 0) {
                DWORD toRead = (available < sizeof(buffer)) ? available : (DWORD)sizeof(buffer);
                if (ReadFile(hReadPipe, buffer, toRead, &bytesRead, NULL) && bytesRead > 0) {
                    raw.append(buffer, bytesRead);
                    continue;
                }
            }
        } else {
            break; // Pipe closed
        }

        DWORD waitState = WaitForSingleObject(pi.hProcess, 50);
        if (waitState == WAIT_OBJECT_0) {
            // Drain any remaining buffered output after process exit
            while (PeekNamedPipe(hReadPipe, NULL, 0, NULL, &available, NULL) && available > 0) {
                DWORD toRead = (available < sizeof(buffer)) ? available : (DWORD)sizeof(buffer);
                if (!ReadFile(hReadPipe, buffer, toRead, &bytesRead, NULL) || bytesRead == 0) break;
                raw.append(buffer, bytesRead);
            }
            break;
        }

        if (GetTickCount64() >= deadline) {
            timedOut = true;
            TerminateProcess(pi.hProcess, WAIT_TIMEOUT);
            break;
        }
    }

    DWORD exitCode = timedOut ? WAIT_TIMEOUT : 0;
    if (!timedOut) {
        GetExitCodeProcess(pi.hProcess, &exitCode);
    }
    if (outExitCode) *outExitCode = exitCode;

    CloseHandle(hReadPipe);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);

    std::string utf8Out = EnsureUtf8FromProcessBytes(raw);
    if (timedOut) {
        utf8Out.append("\n[ERROR] Command timed out after " + std::to_string(timeoutMs / 1000ULL) + " seconds.");
    }
    return utf8Out;
}

static std::string ExecuteCommandAndGetOutput(const std::string& commandUtf8, DWORD* outExitCode = nullptr, ULONGLONG timeoutMs = 120000ULL) {
    std::wstring wCmd = Utf8ToWide(commandUtf8);
    if (wCmd.empty()) {
        if (outExitCode) *outExitCode = 1;
        return "";
    }
    return ExecuteFullCommandLine(L"cmd.exe /d /s /c \"" + wCmd + L"\"", outExitCode, timeoutMs);
}

static std::string ExecutePowerShellTempFile(const std::string& scriptUtf8, DWORD* outExitCode = nullptr, ULONGLONG timeoutMs = 120000ULL) {
    wchar_t tempDir[MAX_PATH] = { 0 };
    if (DetectWinPEMiniNt()) {
        wcscpy_s(tempDir, L"X:\\Windows\\Temp");
        CreateDirectoryW(tempDir, NULL);
    } else if (GetTempPathW(MAX_PATH, tempDir) == 0) {
        wcscpy_s(tempDir, L"C:\\Windows\\Temp");
    }

    wchar_t tmpFile[MAX_PATH] = { 0 };
    if (_snwprintf_s(tmpFile, MAX_PATH, _TRUNCATE, L"%s\\ahbi_core_ps_%lu_%lu.ps1", tempDir, GetCurrentProcessId(), GetTickCount()) < 0) {
        if (outExitCode) *outExitCode = 1;
        return "Error: Temporary PowerShell script path exceeds MAX_PATH.";
    }

    std::string body = "\xEF\xBB\xBF" + scriptUtf8 + "\r\n";
    HANDLE hFile = CreateFileW(tmpFile, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY, NULL);
    if (hFile == INVALID_HANDLE_VALUE) {
        if (outExitCode) *outExitCode = 1;
        return "Error: Failed to create temporary PowerShell script.";
    }
    DWORD written = 0;
    WriteFile(hFile, body.data(), (DWORD)body.size(), &written, NULL);
    CloseHandle(hFile);

    std::wstring psLine = std::wstring(L"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"") + tmpFile + L"\"";
    std::string output = ExecuteFullCommandLine(psLine, outExitCode, timeoutMs);
    DeleteFileW(tmpFile);
    return output;
}

static std::string ExecuteDiskpartTempFile(const std::string& scriptUtf8, DWORD* outExitCode = nullptr) {
    wchar_t tempDir[MAX_PATH] = { 0 };
    if (DetectWinPEMiniNt()) {
        wcscpy_s(tempDir, L"X:\\Windows\\Temp");
        CreateDirectoryW(tempDir, NULL);
    } else if (GetTempPathW(MAX_PATH, tempDir) == 0) {
        wcscpy_s(tempDir, L"C:\\Windows\\Temp");
    }

    wchar_t tmpFile[MAX_PATH] = { 0 };
    if (_snwprintf_s(tmpFile, MAX_PATH, _TRUNCATE, L"%s\\ahbi_core_dp_%lu_%lu.txt", tempDir, GetCurrentProcessId(), GetTickCount()) < 0) {
        if (outExitCode) *outExitCode = 1;
        return "Error: Temporary diskpart script path exceeds MAX_PATH.";
    }

    std::wstring wBody = Utf8ToWide(scriptUtf8 + "\r\nexit\r\n");
    HANDLE hFile = CreateFileW(tmpFile, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY, NULL);
    if (hFile == INVALID_HANDLE_VALUE) {
        if (outExitCode) *outExitCode = 1;
        return "Error: Failed to create temporary diskpart script on RAM/Temp disk.";
    }
    DWORD written = 0;
    const unsigned char utf16Bom[2] = { 0xFF, 0xFE };
    WriteFile(hFile, utf16Bom, 2, &written, NULL);
    if (!wBody.empty()) {
        WriteFile(hFile, wBody.data(), (DWORD)(wBody.size() * sizeof(wchar_t)), &written, NULL);
    }
    CloseHandle(hFile);

    std::wstring cmdW = std::wstring(L"diskpart.exe /s \"") + tmpFile + L"\"";
    std::string output = ExecuteCommandAndGetOutput(WideToUtf8(cmdW), outExitCode);
    DeleteFileW(tmpFile);
    return output;
}

// Convert UTF-8 command line arguments to argv vector safely
int wmain(int argc, wchar_t* wargv[]) {
    SetConsoleOutputCP(CP_UTF8);

    if (argc < 2) {
        std::cout << "{\n  \"success\": false,\n  \"error\": \"Missing execution action parameter.\"\n}" << std::endl;
        return 1;
    }

    std::string action = WideToUtf8(wargv[1]);
    std::string payload = (argc > 2) ? WideToUtf8(wargv[2]) : "{}";

    // Environment Probe (zero PowerShell)
    if (action == "env-probe") {
        bool isPE = DetectWinPEMiniNt();
        bool isAdmin = IsCurrentProcessElevated();
        std::cout << "{\"success\":true,\"output\":\"{\\\"isWinPE\\\":" << (isPE ? "true" : "false")
                  << ",\\\"isAdmin\\\":" << (isAdmin ? "true" : "false") << "}\",\"error\":\"\"}" << std::endl;
        return 0;
    }

    // Direct IOCTL Full Disk/Partition/Volume Topology Scan
    if (action == "disk-raw-topology") {
        const char* json = AhBiDisk_ScanTopologyJson();
        std::cout << "{\"success\":true,\"output\":\"" << EscapeJsonString(json ? json : "{}") << "\",\"error\":\"\"}" << std::endl;
        return 0;
    }

    // Safe Temp-File DiskPart Execution
    if (action == "diskpart-exec") {
        std::string script = getJsonKeyValue(payload, "script");
        if (script.empty()) {
            std::cout << "{\"success\":false,\"output\":\"\",\"error\":\"Empty diskpart script.\"}" << std::endl;
            return 1;
        }
        DWORD exitCode = 0;
        std::string out = ExecuteDiskpartTempFile(script, &exitCode);
        bool ok = (exitCode == 0) && !HasDiskpartError(out);
        std::cout << "{\"success\":" << (ok ? "true" : "false")
                  << ",\"output\":\"" << EscapeJsonString(out)
                  << "\",\"error\":\"" << (ok ? "" : EscapeJsonString(out.empty() ? "DiskPart execution failed." : out)) << "\"}" << std::endl;
        return ok ? 0 : 1;
    }

    bool isSupported = (action == "disk-check-safety" ||
                        action == "disk-fetch-wim-indices" ||
                        action == "disk-imaging-op" ||
                        action == "disk-run-external" ||
                        action == "repair-run-external" ||
                        action == "repair-find-bcd-backup" ||
                        // Module 1: AhBiDiskRaw
                        action == "disk-raw-scan" ||
                        action == "disk-raw-smart" ||
                        // Module 2: AhBiVssLite
                        action == "vss-lite-copy-locked" ||
                        action == "vss-lite-dump-hives" ||
                        action == "vss-lite-list-volumes" ||
                        // Module 3: AhBiBcdBoot
                        action == "bcd-boot-query" ||
                        action == "bcd-esp-mount" ||
                        action == "bcd-esp-unmount" ||
                        action == "bcd-boot-repair" ||
                        // Module 4: AhBiFileUnlock
                        action == "file-unlock-scan" ||
                        action == "file-unlock-close" ||
                        action == "file-unlock-kill" ||
                        // Module 5: AhBiSysRestore
                        action == "sys-restore-create" ||
                        action == "repair-create-custom-restore-point" ||
                        action == "repair-create-restore-point" ||
                        action == "sys-restore-enable" ||
                        action == "repair-enable-system-restore" ||
                        action == "sys-restore-reset" ||
                        action == "repair-reset-system-restore" ||
                        action == "sys-restore-disable" ||
                        action == "sys-restore-status" ||
                        action == "repair-check-system-restore-status" ||
                        action == "sys-restore-list" ||
                        action == "repair-fetch-restore-points" ||
                        action == "sys-restore-delete" ||
                        action == "repair-launch-rstrui");

    if (!isSupported) {
        std::cout << "{\n  \"success\": false,\n  \"error\": \"Action '" << EscapeJsonString(action) << "' is not supported by AhBi_Simple_Parttion C++ Sidecar.\"\n}" << std::endl;
        return 1;
    }

    if (action == "disk-check-safety" || action == "disk-fetch-wim-indices" ||
        action == "disk-run-external" || action == "disk-imaging-op" || action == "repair-run-external") {
        ResolvedShellCmd resolved = ExtractShellCommand(payload);
        if (resolved.command.empty()) {
            if (action == "disk-check-safety") {
                std::cout << "{\"success\":true,\"output\":\"STATUS_SAFE_PROCEED\",\"error\":\"\"}" << std::endl;
                return 0;
            }
            std::cout << "{\"success\":false,\"output\":\"\",\"error\":\"Empty or unsupported command payload.\"}" << std::endl;
            return 1;
        }
        DWORD exitCode = 0;
        const ULONGLONG timeoutMs = IsLongRunningCommand(action, resolved.command) ? 3600000ULL : 120000ULL;
        std::string out = resolved.isPowerShell
            ? ExecutePowerShellTempFile(resolved.command, &exitCode, timeoutMs)
            : ExecuteCommandAndGetOutput(resolved.command, &exitCode, timeoutMs);
        bool ok = (exitCode == 0);
        std::cout << "{\"success\":" << (ok ? "true" : "false")
                  << ",\"output\":\"" << EscapeJsonString(out)
                  << "\",\"error\":\"" << (ok ? "" : EscapeJsonString(out.empty() ? ("Command failed with exit code " + std::to_string(exitCode)) : out))
                  << "\"}" << std::endl;
        return ok ? 0 : 1;
    }

    std::cout << "{\n  \"success\": true,\n  \"output\": \"";

    if (action == "repair-find-bcd-backup") {
        std::string drvStr = getJsonKeyValue(payload, "drive");
        if (drvStr.empty()) drvStr = getJsonKeyValue(payload, "targetDrive");
        if (drvStr.empty()) drvStr = getJsonKeyValue(payload, "windowsDrive");
        wchar_t drv = L'C';
        for (char c : drvStr) {
            if (c >= 'a' && c <= 'z') { drv = (wchar_t)(c - 'a' + 'A'); break; }
            if (c >= 'A' && c <= 'Z') { drv = (wchar_t)c; break; }
        }
        wchar_t candidates[3][MAX_PATH] = {};
        swprintf_s(candidates[0], MAX_PATH, L"%c:\\Windows\\System32\\config\\RegBack\\BCD", drv);
        swprintf_s(candidates[1], MAX_PATH, L"%c:\\Boot\\BCD.bak", drv);
        swprintf_s(candidates[2], MAX_PATH, L"%c:\\Boot\\BCD", drv);
        std::string foundBackup;
        for (int i = 0; i < 3; ++i) {
            DWORD attrs = GetFileAttributesW(candidates[i]);
            if (attrs != INVALID_FILE_ATTRIBUTES && !(attrs & FILE_ATTRIBUTE_DIRECTORY)) {
                foundBackup = WideToUtf8(candidates[i]);
                break;
            }
        }
        std::cout << EscapeJsonString(foundBackup);
    }
    // Module 1: AhBiDiskRaw
    else if (action == "disk-raw-scan") {
        std::cout << EscapeJsonString(AhBiDisk_ScanAllDrivesJson());
    }
    else if (action == "disk-raw-smart") {
        std::string idxStr = getJsonKeyValue(payload, "driveIndex");
        int idx = idxStr.empty() ? 0 : std::atoi(idxStr.c_str());
        AhBiDiskRawInfo info;
        if (AhBiDisk_QueryDrive(idx, &info)) {
            std::string inner = std::string("{\"success\":true,\"model\":\"") + EscapeJsonString(info.model)
                + "\",\"busType\":\"" + EscapeJsonString(info.busType)
                + "\",\"temp\":" + std::to_string(info.temperatureCelsius)
                + ",\"health\":" + std::to_string(info.healthPercent)
                + ",\"isNvme\":" + (info.isNvme ? "true" : "false")
                + ",\"isSsd\":" + (info.isSsd ? "true" : "false")
                + ",\"isReadOnly\":" + (info.isReadOnly ? "true" : "false") + "}";
            std::cout << EscapeJsonString(inner);
        } else {
            std::cout << EscapeJsonString("{\"success\":false,\"error\":\"IOCTL query denied or drive offline\"}");
        }
    }
    // Module 2: AhBiVssLite (UTF-8 Safe)
    else if (action == "vss-lite-copy-locked") {
        std::wstring wSrc = Utf8ToWide(getJsonKeyValue(payload, "source"));
        std::wstring wDst = Utf8ToWide(getJsonKeyValue(payload, "dest"));
        AhBiVssCopyResult res;
        bool ok = AhBiVss_CopyLockedFile(wSrc.c_str(), wDst.c_str(), &res);
        std::cout << EscapeJsonString(ok ? ("{\"success\":true,\"bytesCopied\":" + std::to_string(res.bytesCopied) + "}")
                                         : ("{\"success\":false,\"errorCode\":" + std::to_string(res.errorCode) + "}"));
    }
    else if (action == "vss-lite-dump-hives") {
        std::wstring wDstDir = Utf8ToWide(getJsonKeyValue(payload, "destDir"));
        bool ok = AhBiVss_DumpCoreSystemHives(wDstDir.c_str());
        std::cout << EscapeJsonString(ok ? "{\"success\":true,\"message\":\"Core system hives dumped via VSS/Kernel semantics\"}"
                                         : "{\"success\":false}");
    }
    else if (action == "vss-lite-list-volumes") {
        std::cout << EscapeJsonString(AhBiVss_ListShadowVolumesJson());
    }
    // Module 3: AhBiBcdBoot (UTF-8 Safe)
    else if (action == "bcd-boot-query") {
        AhBiBcdInfo info;
        bool ok = AhBiBcd_QuerySystemBootMode(&info);
        std::string inner = std::string("{\"success\":") + (ok ? "true" : "false")
            + ",\"isUefi\":" + (info.isUefiMode ? "true" : "false")
            + ",\"hasEsp\":" + (info.hasEspPartition ? "true" : "false")
            + ",\"mountedLetter\":\"" + EscapeJsonString(WideToUtf8(info.currentMountedLetter)) + "\""
            + ",\"isBcdValid\":" + (info.isBcdStoreValid ? "true" : "false") + "}";
        std::cout << EscapeJsonString(inner);
    }
    else if (action == "bcd-esp-mount") {
        wchar_t letter[8] = { 0 };
        bool ok = AhBiBcd_MountEspPartition(letter);
        std::cout << EscapeJsonString(ok ? ("{\"success\":true,\"mountedLetter\":\"" + EscapeJsonString(WideToUtf8(letter)) + "\"}")
                                         : "{\"success\":false,\"error\":\"Failed to mount ESP\"}");
    }
    else if (action == "bcd-esp-unmount") {
        std::wstring wLetter = Utf8ToWide(getJsonKeyValue(payload, "letter"));
        bool ok = AhBiBcd_UnmountEspPartition(wLetter.c_str());
        std::cout << EscapeJsonString(ok ? "{\"success\":true}" : "{\"success\":false}");
    }
    else if (action == "bcd-boot-repair") {
        std::string winDir = getJsonKeyValue(payload, "windowsDir");
        if (winDir.empty()) winDir = "C:\\Windows";
        std::wstring wWinDir = Utf8ToWide(winDir);
        wchar_t log[512] = { 0 };
        bool ok = AhBiBcd_RepairBcdStore(wWinDir.c_str(), log, 512);
        std::string u8Log = WideToUtf8(log);
        std::string inner = ok ? ("{\"success\":true,\"message\":\"" + EscapeJsonString(u8Log) + "\"}")
                               : ("{\"success\":false,\"error\":\"" + EscapeJsonString(u8Log) + "\"}");
        std::cout << EscapeJsonString(inner);
    }
    // Module 4: AhBiFileUnlock (UTF-8 Safe)
    else if (action == "file-unlock-scan") {
        std::wstring wPath = Utf8ToWide(getJsonKeyValue(payload, "path"));
        std::cout << EscapeJsonString(AhBiFile_GetLockingProcessesJson(wPath.c_str()));
    }
    else if (action == "file-unlock-close") {
        std::wstring wPath = Utf8ToWide(getJsonKeyValue(payload, "path"));
        int closedCount = 0;
        bool ok = AhBiFile_UnlockPath(wPath.c_str(), &closedCount);
        std::cout << EscapeJsonString(ok ? ("{\"success\":true,\"closedHandles\":" + std::to_string(closedCount) + "}")
                                         : "{\"success\":false,\"error\":\"No matching open handles found or already unlocked\"}");
    }
    else if (action == "file-unlock-kill") {
        std::wstring wPath = Utf8ToWide(getJsonKeyValue(payload, "path"));
        int killedCount = 0;
        bool ok = AhBiFile_ForceKillLockingProcesses(wPath.c_str(), &killedCount);
        std::cout << EscapeJsonString(ok ? ("{\"success\":true,\"killedProcesses\":" + std::to_string(killedCount) + "}")
                                         : "{\"success\":false,\"error\":\"Failed to terminate locking processes\"}");
    }
    // Module 5: AhBiSysRestore (UTF-8 Safe)
    else if (action == "sys-restore-create" || action == "repair-create-custom-restore-point" || action == "repair-create-restore-point") {
        std::string desc = getJsonKeyValue(payload, "description");
        if (desc.empty()) desc = "AhBi_Simple_Parttion Restore Snapshot";
        std::wstring wDesc = Utf8ToWide(desc);
        INT64 seqNum = 0;
        wchar_t errMsg[256] = { 0 };
        bool ok = AhBiSysRestore_CreateRestorePoint(wDesc.c_str(), 100, 12, &seqNum, errMsg, 256);
        std::string inner = ok ? ("{\"success\":true,\"sequenceNumber\":" + std::to_string(seqNum) + ",\"message\":\"Restore point created via srclient.dll\"}")
                               : ("{\"success\":false,\"error\":\"" + EscapeJsonString(WideToUtf8(errMsg)) + "\"}");
        std::cout << EscapeJsonString(inner);
    }
    else if (action == "sys-restore-enable" || action == "repair-enable-system-restore") {
        std::string drive = getJsonKeyValue(payload, "drive");
        if (drive.empty()) drive = "C:\\";
        std::wstring wDrive = Utf8ToWide(drive);
        wchar_t errMsg[256] = { 0 };
        bool ok = AhBiSysRestore_EnableProtection(wDrive.c_str(), errMsg, 256);
        std::string inner = ok ? "{\"success\":true,\"message\":\"System Protection and VSS enabled\"}"
                               : ("{\"success\":false,\"error\":\"" + EscapeJsonString(WideToUtf8(errMsg)) + "\"}");
        std::cout << EscapeJsonString(inner);
    }
    else if (action == "sys-restore-reset" || action == "repair-reset-system-restore") {
        std::string drive = getJsonKeyValue(payload, "drive");
        if (drive.empty()) drive = "C:\\";
        std::wstring wDrive = Utf8ToWide(drive);
        wchar_t errMsg[256] = { 0 };
        bool ok = AhBiSysRestore_ResetAndEnableProtection(wDrive.c_str(), errMsg, 256);
        std::string inner = ok ? "{\"success\":true,\"message\":\"Full System Protection reset and activation successful\"}"
                               : ("{\"success\":false,\"error\":\"" + EscapeJsonString(WideToUtf8(errMsg)) + "\"}");
        std::cout << EscapeJsonString(inner);
    }
    else if (action == "sys-restore-disable") {
        std::wstring wDrive = Utf8ToWide(getJsonKeyValue(payload, "drive"));
        wchar_t errMsg[256] = { 0 };
        bool ok = AhBiSysRestore_DisableProtection(wDrive.c_str(), errMsg, 256);
        std::cout << EscapeJsonString(ok ? "{\"success\":true,\"message\":\"System Protection disabled\"}" : "{\"success\":false}");
    }
    else if (action == "sys-restore-status" || action == "repair-check-system-restore-status") {
        std::wstring wDrive = Utf8ToWide(getJsonKeyValue(payload, "drive"));
        std::cout << EscapeJsonString(AhBiSysRestore_GetStatusJson(wDrive.c_str()));
    }
    else if (action == "sys-restore-list" || action == "repair-fetch-restore-points") {
        std::cout << EscapeJsonString(AhBiSysRestore_EnumeratePointsJson());
    }
    else if (action == "sys-restore-delete") {
        std::string seqStr = getJsonKeyValue(payload, "sequenceNumber");
        DWORD seq = seqStr.empty() ? 0 : (DWORD)std::atoi(seqStr.c_str());
        bool ok = AhBiSysRestore_DeletePoint(seq);
        std::cout << EscapeJsonString(ok ? "{\"success\":true,\"message\":\"Restore point removed\"}"
                                         : "{\"success\":false,\"error\":\"Failed to remove restore point\"}");
    }
    else if (action == "repair-launch-rstrui") {
        ShellExecuteW(NULL, L"open", L"rstrui.exe", NULL, NULL, SW_SHOWNORMAL);
        std::cout << EscapeJsonString("{\"success\":true,\"message\":\"Launched rstrui.exe\"}");
    }

    std::cout << "\",\n  \"error\": \"\"\n}" << std::endl;
    return 0;
}
