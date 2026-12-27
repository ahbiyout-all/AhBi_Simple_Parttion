/**
 * AhBi_Simple_Parttion - Native Win32 Disk & Partition Suite
 * Module 1: AhBiDiskRaw (WMI-Free Direct IOCTL Disk Topology & SMART Diagnostic Engine)
 *
 * Directly queries physical drives, GPT/MBR partition layouts, logical volumes,
 * and NVMe/ATA health via Win32 Kernel IOCTLs without PowerShell or WMIC.
 */

#ifndef AHBI_DISK_RAW_H
#define AHBI_DISK_RAW_H

#include <windows.h>

#ifdef AHBI_EXPORTS
#define AHBI_API extern "C" __declspec(dllexport)
#else
#define AHBI_API extern "C"
#endif

struct AhBiDiskRawInfo {
    int driveIndex;
    char model[128];
    char serial[64];
    char revision[32];
    char busType[32]; // NVMe, SATA, USB, RAID
    unsigned __int64 totalSizeBytes;
    int temperatureCelsius;
    int healthPercent;       // 100% = Perfect, 0% = Dying
    unsigned int reallocatedSectors;
    unsigned int pendingSectors;
    unsigned __int64 totalBytesWrittenTBW;
    bool isNvme;
    bool isSsd;
    bool isReadOnly;
    bool isSmartHealthy;
};

AHBI_API bool AhBiDisk_QueryDrive(int driveIndex, AhBiDiskRawInfo* outInfo);
AHBI_API const char* AhBiDisk_ScanAllDrivesJson();
AHBI_API const char* AhBiDisk_ScanTopologyJson();

#endif // AHBI_DISK_RAW_H
