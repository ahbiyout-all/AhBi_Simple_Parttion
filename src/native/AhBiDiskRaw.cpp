/**
 * AhBi_Simple_Parttion - Native Win32 Disk & Partition Suite
 * Implementation: AhBiDiskRaw.cpp
 * WMI-Free & PowerShell-Free Direct Kernel IOCTL Drive Topology & SMART Engine
 */

#include "AhBiDiskRaw.h"
#include <windows.h>
#include <winioctl.h>
#include <sstream>
#include <vector>
#include <string>
#include <iomanip>
#include <mutex>
#include <cstring>
#include <cstdio>

static std::mutex g_diskMutex;
static std::string g_diskScanJsonCache = "[]";
static std::string g_topologyJsonCache = "{\"disks\":[],\"partitions\":[],\"volumes\":[],\"source\":\"Native\"}";

// NVMe Protocol Constants (compatible across Windows SDK versions)
#ifndef StorageDeviceProtocolSpecificProperty
#define StorageDeviceProtocolSpecificProperty 49
#endif

#ifndef StorageDeviceSeekPenaltyProperty
#define StorageDeviceSeekPenaltyProperty 7
#endif

// winioctl.h defines ProtocolTypeNvme as enum value 3 (ProtocolTypeAta = 2).
// Never use #ifndef ProtocolTypeNvme because enum identifiers are invisible to the preprocessor.
static const int AHBI_PROTOCOL_TYPE_NVME = 3;

#ifndef NVMeDataTypeLogPage
#define NVMeDataTypeLogPage 2
#endif

#pragma pack(push, 1)
struct NVME_HEALTH_INFO_LOG {
    BYTE CriticalWarning;
    WORD CompositeTemperature; // Kelvin
    BYTE AvailableSpare;
    BYTE AvailableSpareThreshold;
    BYTE PercentageUsed;
    BYTE Reserved[26];
    BYTE DataUnitsRead[16];
    BYTE DataUnitsWritten[16];
    BYTE HostReadCommands[16];
    BYTE HostWriteCommands[16];
    BYTE ControllerBusyTime[16];
    BYTE PowerCycles[16];
    BYTE PowerOnHours[16];
    BYTE UnsafeShutdowns[16];
    BYTE MediaAndDataIntegrityErrors[16];
    BYTE NumberOfErrorInformationLogEntries[16];
    DWORD WarningCompositeTemperatureTime;
    DWORD CriticalCompositeTemperatureTime;
    BYTE TemperatureSensor[16];
    BYTE Reserved2[296];
};
#pragma pack(pop)

static std::string WideToUtf8Local(const std::wstring& wstr) {
    if (wstr.empty()) return "";
    int needed = WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), (int)wstr.length(), NULL, 0, NULL, NULL);
    if (needed <= 0) return "";
    std::string out(needed, '\0');
    WideCharToMultiByte(CP_UTF8, 0, wstr.c_str(), (int)wstr.length(), &out[0], needed, NULL, NULL);
    return out;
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
        else if (c < 0x20) {
            char buf[8];
            snprintf(buf, sizeof(buf), "\\u%04x", c);
            out += buf;
        } else {
            out += (char)c;
        }
    }
    return out;
}

static const char* GetBusTypeName(STORAGE_BUS_TYPE busType) {
    switch (busType) {
        case BusTypeScsi: return "SCSI";
        case BusTypeAtapi: return "ATAPI";
        case BusTypeAta: return "ATA";
        case BusType1394: return "1394";
        case BusTypeSsa: return "SSA";
        case BusTypeFibre: return "Fibre";
        case BusTypeUsb: return "USB";
        case BusTypeRAID: return "RAID";
        case BusTypeiScsi: return "iSCSI";
        case BusTypeSas: return "SAS";
        case BusTypeSata: return "SATA";
        case BusTypeSd: return "SD";
        case BusTypeMmc: return "MMC";
        case BusTypeVirtual: return "Virtual";
        case BusTypeFileBackedVirtual: return "FileVirtual";
        case BusTypeSpaces: return "StorageSpaces";
        case BusTypeNvme: return "NVMe";
        case BusTypeSCM: return "SCM";
        case BusTypeUfs: return "UFS";
        default: return "Unknown";
    }
}

static void TrimTrailing(char* str) {
    if (!str) return;
    int len = (int)strlen(str);
    while (len > 0 && (str[len - 1] == ' ' || str[len - 1] == '\t' || str[len - 1] == '\r' || str[len - 1] == '\n')) {
        str[len - 1] = '\0';
        len--;
    }
}

static bool IsSameGuid(const GUID& a, const GUID& b) {
    return memcmp(&a, &b, sizeof(GUID)) == 0;
}

static const char* ResolveGptTypeName(const GUID& g) {
    // EFI System Partition: c12a7328-f81f-11d2-ba4b-00a0c93ec93b
    static const GUID kEfi = { 0xc12a7328, 0xf81f, 0x11d2, { 0xba, 0x4b, 0x00, 0xa0, 0xc9, 0x3e, 0xc9, 0x3b } };
    // Microsoft Reserved (MSR): e3c9e316-0b5c-4db8-817d-f92df00215ae
    static const GUID kMsr = { 0xe3c9e316, 0x0b5c, 0x4db8, { 0x81, 0x7d, 0xf9, 0x2d, 0xf0, 0x02, 0x15, 0xae } };
    // Windows Recovery Environment: de94bba4-06d1-4d40-a16a-bfd50179d6ac
    static const GUID kRec = { 0xde94bba4, 0x06d1, 0x4d40, { 0xa1, 0x6a, 0xbf, 0xd5, 0x01, 0x79, 0xd6, 0xac } };
    // Basic Data Partition: ebd0a0a2-b9e5-4433-87c0-68b6b72699c7
    static const GUID kBasic = { 0xebd0a0a2, 0xb9e5, 0x4433, { 0x87, 0xc0, 0x68, 0xb6, 0xb7, 0x26, 0x99, 0xc7 } };
    // LDM Data / Metadata
    static const GUID kLdm = { 0xaf9b60a0, 0x1431, 0x4f62, { 0xbc, 0x68, 0x33, 0x11, 0x71, 0x4a, 0x69, 0xad } };

    if (IsSameGuid(g, kEfi)) return "EFI System";
    if (IsSameGuid(g, kMsr)) return "Reserved";
    if (IsSameGuid(g, kRec)) return "Recovery";
    if (IsSameGuid(g, kBasic)) return "Basic";
    if (IsSameGuid(g, kLdm)) return "Dynamic";
    return "Basic";
}

static const char* ResolveMbrTypeName(BYTE pType) {
    if (pType == 0x27) return "Recovery";
    if (pType == 0xEF) return "EFI System";
    if (pType == 0x05 || pType == 0x0F) return "Extended";
    if (pType == 0x42) return "Dynamic";
    return "Basic";
}

static bool QueryNvmeSmartLog(HANDLE hDevice, AhBiDiskRawInfo* outInfo) {
    BYTE buffer[sizeof(STORAGE_PROPERTY_QUERY) + sizeof(STORAGE_PROTOCOL_SPECIFIC_DATA) + sizeof(NVME_HEALTH_INFO_LOG)] = { 0 };
    STORAGE_PROPERTY_QUERY* query = (STORAGE_PROPERTY_QUERY*)buffer;
    query->PropertyId = (STORAGE_PROPERTY_ID)StorageDeviceProtocolSpecificProperty;
    query->QueryType = PropertyStandardQuery;

    STORAGE_PROTOCOL_SPECIFIC_DATA* protocolData = (STORAGE_PROTOCOL_SPECIFIC_DATA*)query->AdditionalParameters;
    protocolData->ProtocolType = (STORAGE_PROTOCOL_TYPE)AHBI_PROTOCOL_TYPE_NVME;
    protocolData->DataType = NVMeDataTypeLogPage;
    protocolData->ProtocolDataRequestValue = 2; // SMART / Health Log
    protocolData->ProtocolDataRequestSubValue = 0;
    protocolData->ProtocolDataOffset = sizeof(STORAGE_PROTOCOL_SPECIFIC_DATA);
    protocolData->ProtocolDataLength = sizeof(NVME_HEALTH_INFO_LOG);

    DWORD bytesReturned = 0;
    if (DeviceIoControl(hDevice, IOCTL_STORAGE_QUERY_PROPERTY, buffer, sizeof(buffer), buffer, sizeof(buffer), &bytesReturned, NULL)) {
        STORAGE_PROTOCOL_DATA_DESCRIPTOR* desc = (STORAGE_PROTOCOL_DATA_DESCRIPTOR*)buffer;
        STORAGE_PROTOCOL_SPECIFIC_DATA* resData = &desc->ProtocolSpecificData;
        if (resData->ProtocolDataOffset > 0 && resData->ProtocolDataLength >= sizeof(NVME_HEALTH_INFO_LOG)) {
            NVME_HEALTH_INFO_LOG* health = (NVME_HEALTH_INFO_LOG*)((BYTE*)resData + resData->ProtocolDataOffset);
            int kelvin = health->CompositeTemperature;
            if (kelvin > 200 && kelvin < 420) {
                outInfo->temperatureCelsius = kelvin - 273;
            }
            outInfo->healthPercent = (health->PercentageUsed <= 100) ? (100 - health->PercentageUsed) : 0;
            outInfo->isSmartHealthy = (health->CriticalWarning == 0);
            return true;
        }
    }
    return false;
}

static bool QueryIsSsdViaSeekPenalty(HANDLE hDevice) {
    STORAGE_PROPERTY_QUERY query;
    ZeroMemory(&query, sizeof(query));
    query.PropertyId = (STORAGE_PROPERTY_ID)StorageDeviceSeekPenaltyProperty;
    query.QueryType = PropertyStandardQuery;

    struct {
        DWORD Version;
        DWORD Size;
        BOOLEAN IncursSeekPenalty;
    } desc = { 0 };
    DWORD returned = 0;
    if (DeviceIoControl(hDevice, IOCTL_STORAGE_QUERY_PROPERTY, &query, sizeof(query), &desc, sizeof(desc), &returned, NULL)) {
        return !desc.IncursSeekPenalty;
    }
    return false;
}

static bool QueryAtaSmartBasic(HANDLE hDevice, AhBiDiskRawInfo* outInfo) {
    SENDCMDINPARAMS inParams;
    ZeroMemory(&inParams, sizeof(inParams));
    inParams.cBufferSize = 512;
    inParams.irDriveRegs.bFeaturesReg = 0xD0; // READ_ATTRIBUTES
    inParams.irDriveRegs.bSectorCountReg = 1;
    inParams.irDriveRegs.bSectorNumberReg = 1;
    inParams.irDriveRegs.bCylLowReg = 0x4F;
    inParams.irDriveRegs.bCylHighReg = 0xC2;
    inParams.irDriveRegs.bCommandReg = 0xB0; // SMART_CMD

    BYTE outBuf[sizeof(SENDCMDOUTPARAMS) - 1 + 512] = { 0 };
    DWORD returned = 0;
    if (!DeviceIoControl(hDevice, SMART_RCV_DRIVE_DATA, &inParams, sizeof(inParams), outBuf, sizeof(outBuf), &returned, NULL)) {
        return false;
    }

    SENDCMDOUTPARAMS* outParams = (SENDCMDOUTPARAMS*)outBuf;
    const BYTE* smart = outParams->bBuffer;
    for (int i = 0; i < 30; ++i) {
        const BYTE* attr = smart + 2 + i * 12;
        BYTE id = attr[0];
        if (id == 0) continue;
        unsigned int rawVal = (unsigned int)attr[5] | ((unsigned int)attr[6] << 8) | ((unsigned int)attr[7] << 16) | ((unsigned int)attr[8] << 24);
        if (id == 0xC2 || id == 0xBE) { // Temperature
            int tempC = (int)attr[5];
            if (tempC > 0 && tempC < 100) outInfo->temperatureCelsius = tempC;
        } else if (id == 0x05) { // Reallocated Sectors
            outInfo->reallocatedSectors = rawVal;
            if (rawVal > 50) outInfo->isSmartHealthy = false;
        } else if (id == 0xC5) { // Pending Sectors
            outInfo->pendingSectors = rawVal;
            if (rawVal > 10) outInfo->isSmartHealthy = false;
        } else if (id == 0xE7 && attr[3] > 0 && attr[3] <= 100) { // SSD Life Left
            outInfo->healthPercent = attr[3];
        }
    }
    return true;
}

static HANDLE OpenPhysicalDriveHandle(int driveIndex) {
    wchar_t drivePath[64];
    wsprintfW(drivePath, L"\\\\.\\PhysicalDrive%d", driveIndex);
    HANDLE hDevice = CreateFileW(drivePath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
    if (hDevice == INVALID_HANDLE_VALUE) {
        hDevice = CreateFileW(drivePath, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
    }
    return hDevice;
}

static bool PopulateDiskInfoFromHandle(HANDLE hDevice, int driveIndex, AhBiDiskRawInfo* outInfo) {
    ZeroMemory(outInfo, sizeof(AhBiDiskRawInfo));
    outInfo->driveIndex = driveIndex;
    outInfo->temperatureCelsius = 0;
    outInfo->healthPercent = 100;
    outInfo->isSmartHealthy = true;

    STORAGE_PROPERTY_QUERY query;
    ZeroMemory(&query, sizeof(query));
    query.PropertyId = StorageDeviceProperty;
    query.QueryType = PropertyStandardQuery;

    BYTE buffer[1024] = { 0 };
    DWORD bytesReturned = 0;
    if (DeviceIoControl(hDevice, IOCTL_STORAGE_QUERY_PROPERTY, &query, sizeof(query), buffer, sizeof(buffer), &bytesReturned, NULL)) {
        STORAGE_DEVICE_DESCRIPTOR* desc = (STORAGE_DEVICE_DESCRIPTOR*)buffer;
        strncpy_s(outInfo->busType, sizeof(outInfo->busType), GetBusTypeName(desc->BusType), _TRUNCATE);
        if (desc->BusType == BusTypeNvme) {
            outInfo->isNvme = true;
            outInfo->isSsd = true;
        }
        if (desc->ProductIdOffset != 0 && desc->ProductIdOffset < bytesReturned) {
            strncpy_s(outInfo->model, sizeof(outInfo->model), (const char*)(buffer + desc->ProductIdOffset), _TRUNCATE);
            TrimTrailing(outInfo->model);
        }
        if (desc->SerialNumberOffset != 0 && desc->SerialNumberOffset < bytesReturned) {
            strncpy_s(outInfo->serial, sizeof(outInfo->serial), (const char*)(buffer + desc->SerialNumberOffset), _TRUNCATE);
            TrimTrailing(outInfo->serial);
        }
        if (desc->ProductRevisionOffset != 0 && desc->ProductRevisionOffset < bytesReturned) {
            strncpy_s(outInfo->revision, sizeof(outInfo->revision), (const char*)(buffer + desc->ProductRevisionOffset), _TRUNCATE);
            TrimTrailing(outInfo->revision);
        }
    }

    if (!outInfo->isSsd) {
        outInfo->isSsd = QueryIsSsdViaSeekPenalty(hDevice);
    }

    GET_LENGTH_INFORMATION lengthInfo;
    if (DeviceIoControl(hDevice, IOCTL_DISK_GET_LENGTH_INFO, NULL, 0, &lengthInfo, sizeof(lengthInfo), &bytesReturned, NULL)) {
        outInfo->totalSizeBytes = (unsigned __int64)lengthInfo.Length.QuadPart;
    }

    if (!DeviceIoControl(hDevice, IOCTL_DISK_IS_WRITABLE, NULL, 0, NULL, 0, &bytesReturned, NULL)) {
        if (GetLastError() == ERROR_WRITE_PROTECT) {
            outInfo->isReadOnly = true;
        }
    }

    if (outInfo->isNvme) {
        QueryNvmeSmartLog(hDevice, outInfo);
    } else {
        QueryAtaSmartBasic(hDevice, outInfo);
    }
    return true;
}

AHBI_API bool AhBiDisk_QueryDrive(int driveIndex, AhBiDiskRawInfo* outInfo) {
    if (!outInfo) return false;
    HANDLE hDevice = OpenPhysicalDriveHandle(driveIndex);
    if (hDevice == INVALID_HANDLE_VALUE) return false;
    bool ok = PopulateDiskInfoFromHandle(hDevice, driveIndex, outInfo);
    CloseHandle(hDevice);
    return ok;
}

AHBI_API const char* AhBiDisk_ScanAllDrivesJson() {
    std::lock_guard<std::mutex> lock(g_diskMutex);
    std::ostringstream ss;
    ss << "[";

    int foundCount = 0;
    for (int i = 0; i < 32; ++i) {
        AhBiDiskRawInfo info;
        if (AhBiDisk_QueryDrive(i, &info)) {
            if (foundCount > 0) ss << ",";
            double sizeGb = (double)info.totalSizeBytes / (1024.0 * 1024.0 * 1024.0);
            std::string modelStr = strlen(info.model) > 0 ? info.model : ("Physical Drive " + std::to_string(i));

            ss << "{"
               << "\"driveIndex\":" << info.driveIndex << ","
               << "\"model\":\"" << EscapeJsonLocal(modelStr) << "\","
               << "\"serial\":\"" << EscapeJsonLocal(info.serial) << "\","
               << "\"revision\":\"" << EscapeJsonLocal(info.revision) << "\","
               << "\"busType\":\"" << EscapeJsonLocal(info.busType) << "\","
               << "\"sizeGb\":" << std::fixed << std::setprecision(1) << sizeGb << ","
               << "\"temperature\":" << info.temperatureCelsius << ","
               << "\"healthPercent\":" << info.healthPercent << ","
               << "\"reallocatedSectors\":" << info.reallocatedSectors << ","
               << "\"pendingSectors\":" << info.pendingSectors << ","
               << "\"isNvme\":" << (info.isNvme ? "true" : "false") << ","
               << "\"isSsd\":" << (info.isSsd ? "true" : "false") << ","
               << "\"isReadOnly\":" << (info.isReadOnly ? "true" : "false") << ","
               << "\"isSmartHealthy\":" << (info.isSmartHealthy ? "true" : "false")
               << "}";
            foundCount++;
        }
    }

    ss << "]";
    g_diskScanJsonCache = ss.str();
    return g_diskScanJsonCache.c_str();
}

struct VolumeExtentMap {
    char letter;
    int diskNumber;
    unsigned __int64 startingOffset;
    unsigned __int64 extentLength;
    std::string label;
    std::string fileSystem;
    unsigned __int64 totalBytes;
    unsigned __int64 freeBytes;
    bool isReadOnly;
    bool isSystemOrBoot;
};

static std::vector<VolumeExtentMap> CollectLogicalVolumes() {
    std::vector<VolumeExtentMap> results;
    wchar_t driveStrings[512] = { 0 };
    DWORD len = GetLogicalDriveStringsW(511, driveStrings);
    if (len == 0) return results;

    wchar_t winDir[MAX_PATH] = { 0 };
    GetWindowsDirectoryW(winDir, MAX_PATH);
    char sysLetter = (winDir[0] >= L'A' && winDir[0] <= L'Z') ? (char)winDir[0]
                   : (winDir[0] >= L'a' && winDir[0] <= L'z') ? (char)(winDir[0] - 32)
                   : 0;

    for (wchar_t* p = driveStrings; *p; p += wcslen(p) + 1) {
        UINT dtype = GetDriveTypeW(p);
        if (dtype != DRIVE_FIXED && dtype != DRIVE_REMOVABLE) continue;

        char letter = (char)towupper(p[0]);
        wchar_t volPath[16];
        wsprintfW(volPath, L"\\\\.\\%c:", letter);

        HANDLE hVol = CreateFileW(volPath, 0, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
        if (hVol == INVALID_HANDLE_VALUE) {
            hVol = CreateFileW(volPath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
        }

        int diskNum = -1;
        unsigned __int64 offset = 0;
        unsigned __int64 extLen = 0;
        if (hVol != INVALID_HANDLE_VALUE) {
            BYTE extBuf[sizeof(VOLUME_DISK_EXTENTS) + sizeof(DISK_EXTENT) * 8] = { 0 };
            DWORD returned = 0;
            if (DeviceIoControl(hVol, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS, NULL, 0, extBuf, sizeof(extBuf), &returned, NULL)) {
                VOLUME_DISK_EXTENTS* exts = (VOLUME_DISK_EXTENTS*)extBuf;
                if (exts->NumberOfDiskExtents > 0) {
                    diskNum = (int)exts->Extents[0].DiskNumber;
                    offset = (unsigned __int64)exts->Extents[0].StartingOffset.QuadPart;
                    extLen = (unsigned __int64)exts->Extents[0].ExtentLength.QuadPart;
                }
            }
            CloseHandle(hVol);
        }

        wchar_t wLabel[MAX_PATH] = { 0 };
        wchar_t wFs[64] = { 0 };
        DWORD fsFlags = 0;
        GetVolumeInformationW(p, wLabel, MAX_PATH, NULL, NULL, &fsFlags, wFs, 64);

        ULARGE_INTEGER freeBytesAvail = { 0 }, totalBytes = { 0 }, totalFreeBytes = { 0 };
        GetDiskFreeSpaceExW(p, &freeBytesAvail, &totalBytes, &totalFreeBytes);

        VolumeExtentMap entry;
        entry.letter = letter;
        entry.diskNumber = diskNum;
        entry.startingOffset = offset;
        entry.extentLength = extLen;
        entry.label = WideToUtf8Local(wLabel);
        entry.fileSystem = wFs[0] ? WideToUtf8Local(wFs) : "Unknown";
        entry.totalBytes = totalBytes.QuadPart;
        entry.freeBytes = totalFreeBytes.QuadPart;
        entry.isReadOnly = (fsFlags & FILE_READ_ONLY_VOLUME) != 0;
        entry.isSystemOrBoot = (letter == sysLetter && sysLetter != 'X');
        results.push_back(entry);
    }
    return results;
}

AHBI_API const char* AhBiDisk_ScanTopologyJson() {
    std::lock_guard<std::mutex> lock(g_diskMutex);
    std::vector<VolumeExtentMap> vols = CollectLogicalVolumes();

    std::ostringstream disksSs;
    std::ostringstream partsSs;
    disksSs << "[";
    partsSs << "[";
    int diskCount = 0;
    int partCount = 0;

    for (int i = 0; i < 32; ++i) {
        HANDLE hDevice = OpenPhysicalDriveHandle(i);
        if (hDevice == INVALID_HANDLE_VALUE) continue;

        AhBiDiskRawInfo info;
        PopulateDiskInfoFromHandle(hDevice, i, &info);

        const char* opStatus = (info.totalSizeBytes > 0) ? "Online" : "No Media";
#ifdef IOCTL_DISK_GET_DISK_ATTRIBUTES
        GET_DISK_ATTRIBUTES diskAttrs = { 0 };
        DWORD attrBytes = 0;
        if (DeviceIoControl(hDevice, IOCTL_DISK_GET_DISK_ATTRIBUTES, NULL, 0, &diskAttrs, sizeof(diskAttrs), &attrBytes, NULL)) {
            if (diskAttrs.Attributes & DISK_ATTRIBUTE_OFFLINE) {
                opStatus = "Offline";
            }
        }
#endif

        BYTE layoutBuf[sizeof(DRIVE_LAYOUT_INFORMATION_EX) + sizeof(PARTITION_INFORMATION_EX) * 128] = { 0 };
        DWORD returned = 0;
        const char* style = "RAW";
        bool isSystemDisk = false;

        if (DeviceIoControl(hDevice, IOCTL_DISK_GET_DRIVE_LAYOUT_EX, NULL, 0, layoutBuf, sizeof(layoutBuf), &returned, NULL)) {
            DRIVE_LAYOUT_INFORMATION_EX* layout = (DRIVE_LAYOUT_INFORMATION_EX*)layoutBuf;
            if (layout->PartitionStyle == PARTITION_STYLE_GPT) style = "GPT";
            else if (layout->PartitionStyle == PARTITION_STYLE_MBR) style = "MBR";
            else style = "RAW";

            for (DWORD p = 0; p < layout->PartitionCount; ++p) {
                const PARTITION_INFORMATION_EX& pe = layout->PartitionEntry[p];
                if (pe.PartitionLength.QuadPart <= 0) continue;
                if (pe.PartitionNumber == 0) continue;

                const char* pType = "Basic";
                bool isActive = false;
                bool isBoot = false;
                bool isSystem = false;

                if (pe.PartitionStyle == PARTITION_STYLE_GPT) {
                    pType = ResolveGptTypeName(pe.Gpt.PartitionType);
                    if (strcmp(pType, "EFI System") == 0) {
                        isBoot = true;
                        isSystem = true;
                        isSystemDisk = true;
                    } else if (strcmp(pType, "Reserved") == 0) {
                        isSystem = true;
                    }
                } else if (pe.PartitionStyle == PARTITION_STYLE_MBR) {
                    if (pe.Mbr.PartitionType == 0 || pe.Mbr.PartitionType == 0xEE) continue;
                    pType = ResolveMbrTypeName(pe.Mbr.PartitionType);
                    isActive = pe.Mbr.BootIndicator != FALSE;
                    if (isActive) {
                        isBoot = true;
                        isSystemDisk = true;
                    }
                }

                // Match logical volume by disk number + byte offset + extent length
                const VolumeExtentMap* matched = nullptr;
                for (const auto& v : vols) {
                    if (v.diskNumber == i &&
                        (unsigned __int64)pe.StartingOffset.QuadPart == v.startingOffset &&
                        (v.extentLength == 0 || v.extentLength == (unsigned __int64)pe.PartitionLength.QuadPart)) {
                        matched = &v;
                        break;
                    }
                }
                if (matched && matched->isSystemOrBoot) {
                    isSystem = true;
                    isSystemDisk = true;
                }

                if (partCount > 0) partsSs << ",";
                partsSs << "{"
                        << "\"DiskNumber\":" << i << ","
                        << "\"PartitionNumber\":" << pe.PartitionNumber << ","
                        << "\"DriveLetter\":" << (matched ? ("\"" + std::string(1, matched->letter) + "\"") : "null") << ","
                        << "\"Size\":" << (unsigned __int64)pe.PartitionLength.QuadPart << ","
                        << "\"Type\":\"" << pType << "\","
                        << "\"Offset\":" << (unsigned __int64)pe.StartingOffset.QuadPart << ","
                        << "\"IsBoot\":" << (isBoot ? "true" : "false") << ","
                        << "\"IsSystem\":" << (isSystem ? "true" : "false") << ","
                        << "\"IsActive\":" << (isActive ? "true" : "false") << ","
                        << "\"IsReadOnly\":" << ((info.isReadOnly || (matched && matched->isReadOnly)) ? "true" : "false")
                        << "}";
                partCount++;
            }
        }
        CloseHandle(hDevice);

        std::string modelStr = strlen(info.model) > 0 ? info.model : ("Physical Drive " + std::to_string(i));
        const char* mediaType = info.isSsd ? "SSD" : "HDD";
        if (strcmp(info.busType, "USB") == 0 && !info.isSsd) mediaType = "Removable";

        if (diskCount > 0) disksSs << ",";
        disksSs << "{"
                << "\"Number\":" << i << ","
                << "\"FriendlyName\":\"" << EscapeJsonLocal(modelStr) << "\","
                << "\"BusType\":\"" << EscapeJsonLocal(info.busType) << "\","
                << "\"MediaType\":\"" << mediaType << "\","
                << "\"SerialNumber\":\"" << EscapeJsonLocal(info.serial) << "\","
                << "\"Size\":" << info.totalSizeBytes << ","
                << "\"PartitionStyle\":\"" << style << "\","
                << "\"HealthStatus\":\"" << (info.isSmartHealthy ? "Healthy" : "Warning") << "\","
                << "\"OperationalStatus\":\"" << opStatus << "\","
                << "\"IsReadOnly\":" << (info.isReadOnly ? "true" : "false") << ","
                << "\"IsSystemDisk\":" << (isSystemDisk ? "true" : "false") << ","
                << "\"temp\":" << info.temperatureCelsius << ","
                << "\"smart\":\"" << (info.isSmartHealthy ? "Healthy" : "Warning") << "\""
                << "}";
        diskCount++;
    }

    disksSs << "]";
    partsSs << "]";

    std::ostringstream volsSs;
    volsSs << "[";
    for (size_t vi = 0; vi < vols.size(); ++vi) {
        const auto& v = vols[vi];
        double usagePct = (v.totalBytes > 0)
            ? (((double)(v.totalBytes - v.freeBytes) / (double)v.totalBytes) * 100.0)
            : 0.0;
        if (vi > 0) volsSs << ",";
        volsSs << "{"
               << "\"DriveLetter\":\"" << std::string(1, v.letter) << "\","
               << "\"FileSystemLabel\":\"" << EscapeJsonLocal(v.label) << "\","
               << "\"FileSystem\":\"" << EscapeJsonLocal(v.fileSystem) << "\","
               << "\"Size\":" << v.totalBytes << ","
               << "\"SizeRemaining\":" << v.freeBytes << ","
               << "\"UsagePercent\":" << std::fixed << std::setprecision(2) << usagePct << ","
               << "\"IsReadOnly\":" << (v.isReadOnly ? "true" : "false")
               << "}";
    }
    volsSs << "]";

    std::ostringstream finalSs;
    finalSs << "{\"disks\":" << disksSs.str()
            << ",\"partitions\":" << partsSs.str()
            << ",\"volumes\":" << volsSs.str()
            << ",\"source\":\"Native\"}";

    g_topologyJsonCache = finalSs.str();
    return g_topologyJsonCache.c_str();
}
