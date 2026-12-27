/**
 * AhBi_Simple_Parttion - Native Win32 Disk & Partition Suite
 * Module 8 Implementation: AhBiBcdBoot.cpp
 * Pure Win32 EFI Bootloader, ESP Mount & BCD Repair Engine
 */

#include "AhBiBcdBoot.h"
#include <windows.h>
#include <winioctl.h>
#include <sstream>
#include <string>
#include <vector>

AHBI_API bool AhBiBcd_QuerySystemBootMode(AhBiBcdInfo* outInfo) {
    if (!outInfo) return false;
    ZeroMemory(outInfo, sizeof(AhBiBcdInfo));

    // 1. Detect UEFI vs Legacy BIOS via GetFirmwareType API
    typedef BOOL (WINAPI *pfnGetFirmwareType)(PFIRMWARE_TYPE FirmwareType);
    FIRMWARE_TYPE fwType = FirmwareTypeUnknown;
    HMODULE hKernel = GetModuleHandleW(L"kernel32.dll");
    pfnGetFirmwareType pGetFirmwareType = hKernel ? (pfnGetFirmwareType)GetProcAddress(hKernel, "GetFirmwareType") : NULL;

    if (pGetFirmwareType && pGetFirmwareType(&fwType)) {
        outInfo->isUefiMode = (fwType == FirmwareTypeUefi);
    } else {
        // Fallback: check PE environment variable or GetFirmwareEnvironmentVariableW
        DWORD dummy = 0;
        GetFirmwareEnvironmentVariableW(L"", L"{00000000-0000-0000-0000-000000000000}", &dummy, sizeof(dummy));
        if (GetLastError() != ERROR_INVALID_FUNCTION) {
            outInfo->isUefiMode = true;
        }
    }

    // 2. Scan volumes for EFI System Partition (ESP)
    wchar_t volumeName[MAX_PATH];
    wchar_t fallbackEspGuid[MAX_PATH] = { 0 };
    wchar_t fallbackMountedLetter[8] = { 0 };
    HANDLE hFind = FindFirstVolumeW(volumeName, MAX_PATH);

    if (hFind != INVALID_HANDLE_VALUE) {
        do {
            wchar_t paths[MAX_PATH] = { 0 };
            DWORD charCount = MAX_PATH;
            bool hasMountPath = GetVolumePathNamesForVolumeNameW(volumeName, paths, MAX_PATH, &charCount) && charCount > 1;

            // Preferred match: volume already containing EFI\Microsoft\Boot\BCD
            wchar_t bcdTestPath[MAX_PATH] = { 0 };
            swprintf_s(bcdTestPath, MAX_PATH, L"%sEFI\\Microsoft\\Boot\\BCD", volumeName);
            DWORD attr = GetFileAttributesW(bcdTestPath);
            if (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY)) {
                outInfo->hasEspPartition = true;
                outInfo->isBcdStoreValid = true;
                wcscpy_s(outInfo->espVolumeGuid, MAX_PATH, volumeName);
                if (hasMountPath) {
                    wcsncpy_s(outInfo->currentMountedLetter, 8, paths, 2);
                }
                break;
            }

            // Fallback match when BCD is missing/corrupted: small FAT32 volume (<= 1.1 GB) or has EFI\Boot folder
            if (fallbackEspGuid[0] == L'\0') {
                wchar_t fsName[32] = { 0 };
                ULARGE_INTEGER totalBytes = { 0 };
                if (GetVolumeInformationW(volumeName, NULL, 0, NULL, NULL, NULL, fsName, 32) &&
                    (_wcsicmp(fsName, L"FAT32") == 0 || _wcsicmp(fsName, L"FAT") == 0) &&
                    GetDiskFreeSpaceExW(volumeName, NULL, &totalBytes, NULL) &&
                    totalBytes.QuadPart >= (50ULL * 1024 * 1024) &&
                    totalBytes.QuadPart <= (1100ULL * 1024 * 1024)) {
                    wchar_t efiDir[MAX_PATH] = { 0 };
                    swprintf_s(efiDir, MAX_PATH, L"%sEFI", volumeName);
                    DWORD efiAttr = GetFileAttributesW(efiDir);
                    if (efiAttr != INVALID_FILE_ATTRIBUTES || totalBytes.QuadPart <= (650ULL * 1024 * 1024)) {
                        wcscpy_s(fallbackEspGuid, MAX_PATH, volumeName);
                        if (hasMountPath) {
                            wcsncpy_s(fallbackMountedLetter, 8, paths, 2);
                        }
                    }
                }
            }
        } while (FindNextVolumeW(hFind, volumeName, MAX_PATH));
        FindVolumeClose(hFind);
    }

    if (!outInfo->hasEspPartition && fallbackEspGuid[0] != L'\0') {
        outInfo->hasEspPartition = true;
        outInfo->isBcdStoreValid = false;
        wcscpy_s(outInfo->espVolumeGuid, MAX_PATH, fallbackEspGuid);
        if (fallbackMountedLetter[0] != L'\0') {
            wcscpy_s(outInfo->currentMountedLetter, 8, fallbackMountedLetter);
        }
    }

    return true;
}

// Find an available drive letter from S, T, U, V, Q, P, Z, Y, W (never X: reserved for WinPE RAM disk)
static wchar_t FindAvailableDriveLetter() {
    const wchar_t candidates[] = L"STUVQPZYW";
    DWORD drives = GetLogicalDrives();
    for (int i = 0; candidates[i] != L'\0'; ++i) {
        int bit = candidates[i] - L'A';
        if ((drives & (1 << bit)) == 0) {
            return candidates[i];
        }
    }
    return L'\0';
}

AHBI_API bool AhBiBcd_MountEspPartition(wchar_t* outMountedLetter) {
    if (!outMountedLetter) return false;

    AhBiBcdInfo info;
    if (!AhBiBcd_QuerySystemBootMode(&info) || !info.hasEspPartition) {
        return false;
    }

    // If already mounted, return existing letter
    if (wcslen(info.currentMountedLetter) > 0) {
        wcscpy_s(outMountedLetter, 8, info.currentMountedLetter);
        return true;
    }

    // Find free drive letter
    wchar_t freeLetter = FindAvailableDriveLetter();
    if (freeLetter == L'\0') return false;

    wchar_t mountPoint[8] = { 0 };
    swprintf_s(mountPoint, 8, L"%c:\\", freeLetter);

    // Mount ESP volume to drive letter
    if (SetVolumeMountPointW(mountPoint, info.espVolumeGuid)) {
        wcsncpy_s(outMountedLetter, 8, mountPoint, 2);
        return true;
    }

    return false;
}

AHBI_API bool AhBiBcd_UnmountEspPartition(const wchar_t* mountedLetter) {
    if (!mountedLetter || wcslen(mountedLetter) == 0) return false;

    wchar_t mountPoint[8] = { 0 };
    swprintf_s(mountPoint, 8, L"%c:\\", mountedLetter[0]);

    return (DeleteVolumeMountPointW(mountPoint) != FALSE);
}

AHBI_API bool AhBiBcd_RepairBcdStore(const wchar_t* windowsDir, wchar_t* outLog, int maxLogLen) {
    if (!windowsDir) return false;

    wchar_t mountedLetter[8] = { 0 };
    bool mountedByUs = false;

    AhBiBcdInfo info;
    AhBiBcd_QuerySystemBootMode(&info);

    if (wcslen(info.currentMountedLetter) > 0) {
        wcscpy_s(mountedLetter, 8, info.currentMountedLetter);
    } else {
        if (AhBiBcd_MountEspPartition(mountedLetter)) {
            mountedByUs = true;
        }
    }

    if (wcslen(mountedLetter) == 0) {
        if (outLog && maxLogLen > 0) _snwprintf_s(outLog, (size_t)maxLogLen, _TRUNCATE, L"Failed to detect or mount EFI System Partition (ESP).");
        return false;
    }

    // Resolve absolute path to bcdboot.exe in System32
    wchar_t sysDir[MAX_PATH];
    if (GetSystemDirectoryW(sysDir, MAX_PATH) == 0) {
        wcscpy_s(sysDir, MAX_PATH, L"C:\\Windows\\System32");
    }

    // Detect system default UI locale name (e.g. ko-KR, en-US)
    wchar_t localeName[LOCALE_NAME_MAX_LENGTH] = L"ko-KR";
    if (GetUserDefaultLocaleName(localeName, LOCALE_NAME_MAX_LENGTH) == 0) {
        wcscpy_s(localeName, LOCALE_NAME_MAX_LENGTH, L"ko-KR");
    }

    // Execute bcdboot natively with quoted windowsDir and detected firmware type
    const wchar_t* fwFlag = info.isUefiMode ? L"UEFI" : L"BIOS";
    std::wstring cmdStr = std::wstring(L"\"") + sysDir + L"\\bcdboot.exe\" \"" + windowsDir
        + L"\" /s " + mountedLetter[0] + L": /f " + fwFlag + L" /l " + localeName;
    std::vector<wchar_t> cmdBuf(cmdStr.begin(), cmdStr.end());
    cmdBuf.push_back(L'\0');

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    ZeroMemory(&pi, sizeof(pi));

    bool success = false;
    if (CreateProcessW(NULL, cmdBuf.data(), NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) {
        DWORD waitRes = WaitForSingleObject(pi.hProcess, 15000);
        DWORD exitCode = 1;
        if (waitRes == WAIT_OBJECT_0) {
            GetExitCodeProcess(pi.hProcess, &exitCode);
            success = (exitCode == 0);
            if (outLog && maxLogLen > 0) {
                if (success) {
                    _snwprintf_s(outLog, (size_t)maxLogLen, _TRUNCATE, L"BCD boot files successfully created on %c:\\.", mountedLetter[0]);
                } else {
                    _snwprintf_s(outLog, (size_t)maxLogLen, _TRUNCATE, L"bcdboot returned non-zero exit code: %lu", exitCode);
                }
            }
        } else {
            TerminateProcess(pi.hProcess, WAIT_TIMEOUT);
            if (outLog && maxLogLen > 0) {
                _snwprintf_s(outLog, (size_t)maxLogLen, _TRUNCATE, L"bcdboot execution timed out.");
            }
        }
        CloseHandle(pi.hProcess);
        CloseHandle(pi.hThread);
    } else if (outLog && maxLogLen > 0) {
        _snwprintf_s(outLog, (size_t)maxLogLen, _TRUNCATE, L"Failed to launch bcdboot.exe (error %lu).", GetLastError());
    }

    // Cleanup ephemeral drive letter if mounted by us
    if (mountedByUs) {
        AhBiBcd_UnmountEspPartition(mountedLetter);
    }

    return success;
}
