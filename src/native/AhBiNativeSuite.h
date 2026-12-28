/**
 * AhBi_Simple_Parttion - Pure Native Win32 Disk & Partition Suite
 * Master Header: AhBiNativeSuite.h
 *
 * Aggregates the 4 core native Win32 disk/partition & recovery modules:
 * 1. AhBiDiskRaw    (WMI-Free Direct Kernel IOCTL SMART & NVMe Diagnostics)
 * 2. AhBiVssLite    (Windows Locked Files Direct Copy & VSS Binary Parser)
 * 3. AhBiBcdBoot    (Pure Win32 EFI Bootloader, ESP Mount & BCD Repair Engine)
 * 4. AhBiSysRestore (Direct Win32 srclient.dll System Protection & Native Restore Point Engine)
 */

#ifndef AHBI_NATIVE_SUITE_H
#define AHBI_NATIVE_SUITE_H

#include "AhBiDiskRaw.h"
#include "AhBiVssLite.h"
#include "AhBiBcdBoot.h"
#include "AhBiSysRestore.h"

#endif // AHBI_NATIVE_SUITE_H
