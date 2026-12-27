/**
 * AhBi_Simple_Parttion - Pure Native Win32 Disk & Partition Suite
 * Master Header: AhBiNativeSuite.h
 *
 * Aggregates the 5 core native Win32 disk/partition & recovery modules:
 * 1. AhBiDiskRaw    (WMI-Free Direct Kernel IOCTL SMART & NVMe Diagnostics)
 * 2. AhBiVssLite    (Windows Locked Files Direct Copy & VSS Binary Parser)
 * 3. AhBiBcdBoot    (Pure Win32 EFI Bootloader, ESP Mount & BCD Repair Engine)
 * 4. AhBiFileUnlock (NT Kernel Handle Scanner & Zero-Downtime File Unlock Engine)
 * 5. AhBiSysRestore (Direct Win32 srclient.dll System Protection & Native Restore Point Engine)
 */

#ifndef AHBI_NATIVE_SUITE_H
#define AHBI_NATIVE_SUITE_H

#include "AhBiDiskRaw.h"
#include "AhBiVssLite.h"
#include "AhBiBcdBoot.h"
#include "AhBiFileUnlock.h"
#include "AhBiSysRestore.h"

#endif // AHBI_NATIVE_SUITE_H
