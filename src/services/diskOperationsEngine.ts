/**
 * AhBi_Simple_Parttion v2.0.0 — Technician Disk Operations & Safety Engine
 * Pure, deterministic analyzers and script generators for WinPE / Windows deployment workflows:
 * - Risk & typed-confirmation analyzer + automatic BCD/partition backup scripts
 * - 4K / 1MB partition alignment auditor
 * - Non-destructive MBR to GPT conversion (mbr2gpt) pre-flight validator & scripts
 * - OS disk clone & partition migration scripts
 * - Secure disk wipe & zero-fill scripts
 * - One-click Windows backup & bare-metal restore scripts
 */

import type { DiskInfo, PartitionInfo } from './diskService';
import type { PendingPartitionOp } from './partitionPendingEngine';

export type RiskTier = 'low' | 'medium' | 'high' | 'critical';

export interface RiskAnalysisResult {
  tier: RiskTier;
  affectedDisks: number[];
  touchesSystemDisk: boolean;
  destructiveOps: PendingPartitionOp[];
  requiresTypedConfirmation: boolean;
  confirmationPhrase: string;
  autoBackupRecommended: boolean;
  reasonsKo: string[];
  reasonsEn: string[];
}

export interface CommandBundle {
  ps: string;
  cmd: string;
  diskpartText?: string;
}

const ALIGN_4K = 4096;
const ALIGN_1M = 1048576;

export function sanitizeDiskNumber(raw: number | string): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function sanitizeWinPath(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\r\n\0"&|<>^;`$]/g, '')
    .trim();
}

export function sanitizeDriveLetterSimple(raw: string | undefined | null): string {
  const clean = String(raw || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  return clean.length === 1 ? clean : '';
}

export function extractUsedDriveLetters(disks: DiskInfo[] | undefined): string[] {
  const used = new Set<string>(['A', 'B', 'X']);
  for (const d of disks || []) {
    for (const p of d.partitions || []) {
      const dl = sanitizeDriveLetterSimple(p.DriveLetter || p.volume?.DriveLetter);
      if (dl) used.add(dl);
    }
  }
  return Array.from(used);
}

export function pickFreeDriveLetter(usedLetters: string[] | undefined, preferred: string[]): string {
  const used = new Set<string>(['A', 'B', 'X']);
  for (const l of usedLetters || []) {
    const clean = sanitizeDriveLetterSimple(l);
    if (clean) used.add(clean);
  }
  for (const p of preferred) {
    const clean = sanitizeDriveLetterSimple(p);
    if (clean && !used.has(clean)) return clean;
  }
  for (const ch of 'TSWZYVURQPONMLKJIHGFED') {
    if (!used.has(ch)) return ch;
  }
  return preferred[0] || 'W';
}

export function normalizeWinDir(raw: string | undefined | null, fallback = 'D:\\AhBiBackups'): string {
  const clean = sanitizeWinPath(raw);
  if (!clean) return fallback;
  // Preserve drive root like "D:\" while trimming extra trailing slashes from subfolders
  if (/^[A-Za-z]:\\*$/.test(clean)) {
    return `${clean[0].toUpperCase()}:`;
  }
  return clean.replace(/\\+$/, '');
}

export function sanitizeBackupName(raw: string | undefined | null, fallback = 'Windows_Backup'): string {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 64);
  return cleaned.replace(/[_.-]/g, '').length > 0 ? cleaned : fallback;
}

export function formatBytesShort(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val >= 100 || i === 0 ? Math.round(val) : val.toFixed(1)} ${units[i]}`;
}

export function pickBackupBaseDirExpr(): { ps: string; cmd: string } {
  return {
    ps: `$bakRoot = if ($env:SystemDrive -eq 'X:') { 'X:\\Windows\\Temp\\AhBi_Simple_Parttion\\Backups' } else { Join-Path $env:TEMP 'AhBi_Simple_Parttion\\Backups' }`,
    cmd: `if /I "%SystemDrive%"=="X:" (set "BAKROOT=X:\\Windows\\Temp\\AhBi_Simple_Parttion\\Backups") else (set "BAKROOT=%TEMP%\\AhBi_Simple_Parttion\\Backups")`
  };
}

/* ============================================================================
 * 1. Risk & Safety Analyzer + Auto-Backup BCD & Partition Table
 * ========================================================================== */

export function analyzePendingRisk(
  disks: DiskInfo[],
  ops: PendingPartitionOp[]
): RiskAnalysisResult {
  const affectedSet = new Set<number>();
  const destructiveOps: PendingPartitionOp[] = [];
  const reasonsKo: string[] = [];
  const reasonsEn: string[] = [];
  let touchesSystemDisk = false;
  let hasCleanOrBatch = false;
  let hasConvertOrInit = false;
  let hasFormatOrDelete = false;
  let hasResize = false;

  const diskMap = new Map<number, DiskInfo>();
  disks.forEach((d) => diskMap.set(d.Number, d));

  for (const op of ops) {
    affectedSet.add(op.disk);
    const d = diskMap.get(op.disk);
    const isSys = !!d?.IsSystemDisk;
    if (isSys) touchesSystemDisk = true;

    if (op.type === 'clean' || op.type === 'batch') {
      destructiveOps.push(op);
      hasCleanOrBatch = true;
    } else if (op.type === 'delete' || op.type === 'format') {
      destructiveOps.push(op);
      hasFormatOrDelete = true;
    } else if (op.type === 'convert' || op.type === 'initialize') {
      destructiveOps.push(op);
      hasConvertOrInit = true;
    } else if (op.type === 'resize') {
      hasResize = true;
    }
  }

  let tier: RiskTier = 'low';
  if ((hasCleanOrBatch || hasConvertOrInit || hasFormatOrDelete) && touchesSystemDisk) {
    tier = 'critical';
  } else if (hasCleanOrBatch || hasConvertOrInit) {
    tier = 'critical';
  } else if (hasFormatOrDelete || touchesSystemDisk) {
    tier = 'high';
  } else if (hasResize || ops.some((o) => o.type === 'active' || o.type === 'online')) {
    tier = 'medium';
  }

  if (touchesSystemDisk) {
    reasonsKo.push('시스템(OS) 디스크가 작업 대상에 포함되어 있습니다.');
    reasonsEn.push('The active OS / System disk is included in staged operations.');
  }
  if (hasCleanOrBatch) {
    reasonsKo.push('디스크 전체 초기화(clean) 또는 배치 레이아웃 재생성 작업이 포함되어 있습니다.');
    reasonsEn.push('Contains full disk clean or destructive batch layout rebuild.');
  }
  if (hasConvertOrInit) {
    reasonsKo.push('파티션 테이블(MBR/GPT) 초기화 또는 변환 작업이 포함되어 있습니다.');
    reasonsEn.push('Contains partition table (MBR/GPT) initialization or conversion.');
  }
  if (hasFormatOrDelete) {
    reasonsKo.push(`파티션 삭제 또는 포맷 작업(${destructiveOps.filter((o) => o.type === 'delete' || o.type === 'format').length}건)이 데이터 손실을 유발할 수 있습니다.`);
    reasonsEn.push(`Contains ${destructiveOps.filter((o) => o.type === 'delete' || o.type === 'format').length} format/delete operation(s) that erase volume data.`);
  }
  if (reasonsKo.length === 0) {
    reasonsKo.push('비파괴 메타데이터/크기 변경 작업이지만 실행 전 스크립트 검토를 권장합니다.');
    reasonsEn.push('Non-destructive metadata/size changes; review generated scripts before apply.');
  }

  const affectedDisks = Array.from(affectedSet).sort((a, b) => a - b);
  const destructiveSysDisk = destructiveOps.find((op) => diskMap.get(op.disk)?.IsSystemDisk)?.disk;
  const primaryDisk = destructiveSysDisk ?? destructiveOps[0]?.disk ?? affectedDisks[0] ?? 0;

  let confirmationPhrase = '';
  let requiresTypedConfirmation = false;
  if (tier === 'critical') {
    requiresTypedConfirmation = true;
    confirmationPhrase = `APPLY DISK ${primaryDisk}`;
  } else if (tier === 'high') {
    requiresTypedConfirmation = true;
    confirmationPhrase = 'APPLY';
  }

  return {
    tier,
    affectedDisks,
    touchesSystemDisk,
    destructiveOps,
    requiresTypedConfirmation,
    confirmationPhrase,
    autoBackupRecommended: tier === 'high' || tier === 'critical' || touchesSystemDisk,
    reasonsKo,
    reasonsEn
  };
}

export function buildAutoBackupScript(affectedDisks: number[]): CommandBundle {
  const { ps: bakPs, cmd: bakCmd } = pickBackupBaseDirExpr();
  const safeDisks = Array.from(new Set(affectedDisks.map(sanitizeDiskNumber)));
  const dpList =
    safeDisks.length > 0
      ? safeDisks.map((n) => `select disk ${n}\`ndetail disk\`nlist partition`).join('\`n')
      : 'list disk`nlist volume';

  const ps = [
    `$ErrorActionPreference = 'Continue'`,
    bakPs,
    `$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'`,
    `$bakDir = Join-Path $bakRoot "pre_apply_$stamp"`,
    `New-Item -ItemType Directory -Force -Path $bakDir | Out-Null`,
    `Write-Host "[BACKUP] Saving partition table snapshot to $bakDir" -ForegroundColor Cyan`,
    `try { Get-Disk | Select-Object Number,FriendlyName,SerialNumber,PartitionStyle,Size,IsBoot,IsSystem | ConvertTo-Json -Depth 3 | Set-Content (Join-Path $bakDir 'disks.json') -Encoding UTF8 } catch {}`,
    `try { Get-Partition | Select-Object DiskNumber,PartitionNumber,DriveLetter,Offset,Size,Type,GptType,IsActive,IsBoot,IsSystem | ConvertTo-Json -Depth 3 | Set-Content (Join-Path $bakDir 'partitions.json') -Encoding UTF8 } catch {}`,
    `try { "${dpList}" | diskpart | Out-File (Join-Path $bakDir 'diskpart_snapshot.txt') -Encoding UTF8 } catch {}`,
    `if (Get-Command bcdedit.exe -ErrorAction SilentlyContinue) {`,
    `  & bcdedit.exe /export (Join-Path $bakDir 'BCD_backup') 2>&1 | Out-File (Join-Path $bakDir 'bcd_export.log') -Encoding UTF8`,
    `}`,
    `Write-Host "[BACKUP] Snapshot complete: $bakDir" -ForegroundColor Green`
  ].join('\n');

  // Locale-safe timestamp without slash/dot/space characters (works on KO/EN/WinPE)
  const cmd = [
    bakCmd,
    `set "DATESTAMP=%DATE:/=-%"`,
    `set "DATESTAMP=%DATESTAMP:.=-%"`,
    `set "DATESTAMP=%DATESTAMP: =_%"`,
    `set "TIMESTAMP=%TIME: =0%"`,
    `set "TIMESTAMP=%TIMESTAMP::=%"`,
    `set "TIMESTAMP=%TIMESTAMP:.=%"`,
    `set "BAKDIR=%BAKROOT%\\pre_apply_%DATESTAMP%_%TIMESTAMP%"`,
    `mkdir "%BAKDIR%" 2>nul`,
    `(echo list disk & echo list volume) | diskpart > "%BAKDIR%\\diskpart_snapshot.txt"`,
    `bcdedit /export "%BAKDIR%\\BCD_backup" > "%BAKDIR%\\bcd_export.log" 2>&1`
  ].join(' && ');

  return { ps, cmd };
}

/* ============================================================================
 * 2. 4K / 1MB Alignment Auditor
 * ========================================================================== */

export type AlignmentStatus = 'aligned-1m' | 'aligned-4k' | 'misaligned';

export interface PartitionAlignmentReport {
  diskNumber: number;
  diskName: string;
  mediaType: string;
  partitionStyle: string;
  partitionNumber: number;
  driveLetter: string | null;
  label: string;
  type: string;
  offsetBytes: number;
  sizeBytes: number;
  mod4k: number;
  mod1m: number;
  status: AlignmentStatus;
}

export interface DiskAlignmentSummary {
  totalPartitions: number;
  aligned1mCount: number;
  aligned4kCount: number;
  misalignedCount: number;
  rows: PartitionAlignmentReport[];
}

export function auditDiskAlignment(disks: DiskInfo[]): DiskAlignmentSummary {
  const rows: PartitionAlignmentReport[] = [];
  let aligned1mCount = 0;
  let aligned4kCount = 0;
  let misalignedCount = 0;

  for (const d of disks || []) {
    for (const p of d.partitions || []) {
      const offset = Math.max(0, Math.floor(Number(p.Offset) || 0));
      const mod4k = offset % ALIGN_4K;
      const mod1m = offset % ALIGN_1M;
      let status: AlignmentStatus = 'misaligned';
      if (offset === 0) {
        status = 'misaligned';
        misalignedCount++;
      } else if (mod1m === 0) {
        status = 'aligned-1m';
        aligned1mCount++;
      } else if (mod4k === 0) {
        status = 'aligned-4k';
        aligned4kCount++;
      } else {
        status = 'misaligned';
        misalignedCount++;
      }

      rows.push({
        diskNumber: d.Number,
        diskName: d.FriendlyName || `Disk ${d.Number}`,
        mediaType: d.MediaType || 'Unknown',
        partitionStyle: d.PartitionStyle || 'UNKNOWN',
        partitionNumber: p.PartitionNumber,
        driveLetter: p.DriveLetter || p.volume?.DriveLetter || null,
        label: p.volume?.FileSystemLabel || '',
        type: p.Type || 'Basic',
        offsetBytes: offset,
        sizeBytes: p.Size || 0,
        mod4k,
        mod1m,
        status
      });
    }
  }

  return {
    totalPartitions: rows.length,
    aligned1mCount,
    aligned4kCount,
    misalignedCount,
    rows
  };
}

export function buildAlignmentOptimizeScript(row: PartitionAlignmentReport): CommandBundle {
  const diskNum = sanitizeDiskNumber(row.diskNumber);
  const partNum = Math.max(1, Math.floor(Number(row.partitionNumber) || 1));
  const targetOffsetKB = 1024; // 1MB = 1024KB boundary
  const dp = [
    `select disk ${diskNum}`,
    `detail disk`,
    `select partition ${partNum}`,
    `detail partition`
  ].join('\n');

  const ps = [
    `# === 4K / 1MB Alignment Optimization Guide for Disk ${diskNum} Partition ${partNum} ===`,
    `# Current Offset: ${row.offsetBytes} bytes (Offset % 4096 = ${row.mod4k}, Offset % 1048576 = ${row.mod1m})`,
    `# NOTE: Windows DiskPart aligns newly created partitions to 1MB (align=${targetOffsetKB}) automatically.`,
    `# Back up data on this partition before recreating with align=1024!`,
    `"select disk ${diskNum}\`nselect partition ${partNum}\`ndetail partition" | diskpart`,
    `# After backup & deletion of Partition ${partNum}, run:`,
    `# "select disk ${diskNum}\`ncreate partition primary align=${targetOffsetKB}\`nformat fs=ntfs quick" | diskpart`
  ].join('\n');

  const cmd = `(echo select disk ${diskNum} & echo select partition ${partNum} & echo detail partition) | diskpart`;
  return { ps, cmd, diskpartText: dp };
}

/* ============================================================================
 * 3. Non-Destructive MBR -> GPT (mbr2gpt) Validator & Scripts
 * ========================================================================== */

export interface Mbr2GptCheckItem {
  id: string;
  passed: boolean;
  labelKo: string;
  labelEn: string;
  detailKo: string;
  detailEn: string;
}

export interface Mbr2GptValidation {
  canConvert: boolean;
  checks: Mbr2GptCheckItem[];
}

export function validateMbr2Gpt(disk: DiskInfo | undefined): Mbr2GptValidation {
  if (!disk) {
    return {
      canConvert: false,
      checks: [
        {
          id: 'exists',
          passed: false,
          labelKo: '대상 디스크 선택',
          labelEn: 'Target disk selected',
          detailKo: '변환할 MBR 디스크를 선택하세요.',
          detailEn: 'Select an MBR disk to validate.'
        }
      ]
    };
  }

  const isMbr = disk.PartitionStyle === 'MBR';
  const partCount = (disk.partitions || []).length;
  const max3Parts = partCount <= 3;
  const hasOsLike = (disk.partitions || []).some(
    (p: PartitionInfo) => p.IsBoot || p.IsSystem || (p.DriveLetter || '').toUpperCase().startsWith('C')
  );
  const notReadOnly = !disk.IsReadOnly;
  const healthy = disk.HealthStatus !== 'Unhealthy';

  const checks: Mbr2GptCheckItem[] = [
    {
      id: 'mbr',
      passed: isMbr,
      labelKo: '현재 파티션 스타일 MBR',
      labelEn: 'Partition style is MBR',
      detailKo: `현재 상태: ${disk.PartitionStyle}`,
      detailEn: `Current style: ${disk.PartitionStyle}`
    },
    {
      id: 'count',
      passed: max3Parts,
      labelKo: '파티션 개수 3개 이하 (MBR2GPT 조건)',
      labelEn: 'At most 3 primary partitions (MBR2GPT rule)',
      detailKo: `감지된 파티션: ${partCount}개 (EFI 생성 공간 확보 필요)`,
      detailEn: `Detected partitions: ${partCount} (max 3 recommended)`
    },
    {
      id: 'os',
      passed: hasOsLike,
      labelKo: 'Windows OS / 부트 파티션 포함',
      labelEn: 'Contains Windows OS / boot partition',
      detailKo: hasOsLike ? 'OS 또는 부트 볼륨 확인됨' : 'OS 볼륨 없음 (일반 데이터 디스크는 DiskPart/서드파티 도구 권장)',
      detailEn: hasOsLike ? 'OS/boot volume detected' : 'No OS volume detected (data-only MBR requires backup/convert)'
    },
    {
      id: 'ro',
      passed: notReadOnly,
      labelKo: '디스크 쓰기 가능 상태',
      labelEn: 'Disk is writable (not Read-Only)',
      detailKo: notReadOnly ? '쓰기 가능' : '읽기 전용 해제 필요',
      detailEn: notReadOnly ? 'Writable' : 'Clear read-only attribute first'
    },
    {
      id: 'health',
      passed: healthy,
      labelKo: '디스크 상태 정상',
      labelEn: 'Disk health status OK',
      detailKo: `상태: ${disk.HealthStatus}`,
      detailEn: `Status: ${disk.HealthStatus}`
    }
  ];

  return {
    canConvert: isMbr && max3Parts && hasOsLike && notReadOnly && healthy,
    checks
  };
}

export function buildMbr2GptScript(options: {
  diskNumber: number;
  action: 'validate' | 'convert';
  allowFullOs: boolean;
  skipRecovery?: boolean;
}): CommandBundle {
  const diskNum = sanitizeDiskNumber(options.diskNumber);
  const args = [
    `/${options.action}`,
    `/disk:${diskNum}`,
    ...(options.allowFullOs ? ['/allowFullOS'] : []),
    ...(options.skipRecovery ? ['/skipRecovery'] : [])
  ].join(' ');

  const cmd = `mbr2gpt.exe ${args}`;
  const ps = [
    `Write-Host "[MBR2GPT] Running: ${cmd}" -ForegroundColor Cyan`,
    `if (-not (Get-Command mbr2gpt.exe -ErrorAction SilentlyContinue)) { Write-Error "mbr2gpt.exe not found on this OS/WinPE image."; exit 1 }`,
    `& mbr2gpt.exe ${args}`,
    `$rc = $LASTEXITCODE`,
    `Write-Host "[MBR2GPT] ExitCode = $rc" -ForegroundColor ($rc -eq 0 ? 'Green' : 'Red')`,
    options.action === 'convert'
      ? `Write-Host "[NEXT STEP] Reboot and switch firmware BIOS/UEFI mode from Legacy/CSM to UEFI." -ForegroundColor Yellow`
      : `Write-Host "[DRY-RUN] No disk bytes were modified during /validate." -ForegroundColor Green`,
    `exit $rc`
  ].join('\n');

  // Fix PowerShell 5.1 compatibility (no ternary operator '?')
  const ps51 = ps.replace(
    `($rc -eq 0 ? 'Green' : 'Red')`,
    `$(if ($rc -eq 0) { 'Green' } else { 'Red' })`
  );

  return { ps: ps51, cmd };
}

/* ============================================================================
 * 4. OS Disk Clone & Partition Migration Scripts
 * ========================================================================== */

export type CloneMode = 'os-uefi-clone' | 'os-mbr-clone' | 'data-mirror';

export function buildDiskCloneScript(options: {
  sourceDisk: number;
  targetDisk: number;
  sourceLetter: string;
  targetLetter?: string;
  mode: CloneMode;
  verifyAfterCopy?: boolean;
  usedLetters?: string[];
}): CommandBundle {
  const srcDisk = sanitizeDiskNumber(options.sourceDisk);
  const dstDisk = sanitizeDiskNumber(options.targetDisk);
  const srcLtr = sanitizeDriveLetterSimple(options.sourceLetter) || 'C';
  const dstLtr = sanitizeDriveLetterSimple(options.targetLetter) || pickFreeDriveLetter(options.usedLetters, ['W', 'V', 'Y']);
  const efiLtr = pickFreeDriveLetter([...(options.usedLetters || []), srcLtr, dstLtr], ['S', 'T', 'U', 'Q']);

  if (options.mode === 'data-mirror') {
    const cmd = `robocopy "${srcLtr}:\\" "${dstLtr}:\\" /MIR /COPY:DATSO /DCOPY:DAT /XJ /R:2 /W:2 /MT:16 /V /TEE`;
    const ps = [
      `Write-Host "[CLONE] Mirroring ${srcLtr}:\\ -> ${dstLtr}:\\ (Disk ${srcDisk} -> Disk ${dstDisk})..." -ForegroundColor Cyan`,
      `robocopy "${srcLtr}:\\" "${dstLtr}:\\" /MIR /COPY:DATSO /DCOPY:DAT /XJ /R:2 /W:2 /MT:16 /NP`,
      `$rc = $LASTEXITCODE`,
      `if ($rc -ge 8) { Write-Error "Robocopy failed with exit code $rc"; exit $rc }`,
      `Write-Host "[CLONE] Data mirror complete (Robocopy code $rc)." -ForegroundColor Green`,
      `exit 0`
    ].join('\n');
    return { ps, cmd };
  }

  const dpCmds =
    options.mode === 'os-uefi-clone'
      ? [
          `select disk ${dstDisk}`,
          `clean`,
          `convert gpt`,
          `create partition efi size=300`,
          `format quick fs=fat32 label="System"`,
          `assign letter=${efiLtr}`,
          `create partition msr size=16`,
          `create partition primary`,
          `format quick fs=ntfs label="Windows"`,
          `assign letter=${dstLtr}`
        ]
      : [
          `select disk ${dstDisk}`,
          `clean`,
          `convert mbr`,
          `create partition primary size=500`,
          `format quick fs=ntfs label="System"`,
          `active`,
          `assign letter=${efiLtr}`,
          `create partition primary`,
          `format quick fs=ntfs label="Windows"`,
          `assign letter=${dstLtr}`
        ];

  const bcdCmd =
    options.mode === 'os-uefi-clone'
      ? `bcdboot ${dstLtr}:\\Windows /s ${efiLtr}: /f UEFI`
      : `bcdboot ${dstLtr}:\\Windows /s ${efiLtr}: /f BIOS`;

  const ps = [
    `$ErrorActionPreference = 'Stop'`,
    `Write-Host "[CLONE] Step 1/3: Preparing target Disk ${dstDisk} (${options.mode})..." -ForegroundColor Cyan`,
    `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`,
    `if ($LASTEXITCODE -ne 0) { throw "DiskPart layout failed on Disk ${dstDisk}" }`,
    `Write-Host "[CLONE] Step 2/3: Cloning OS volume ${srcLtr}:\\ -> ${dstLtr}:\\..." -ForegroundColor Cyan`,
    `robocopy "${srcLtr}:\\" "${dstLtr}:\\" /E /COPYALL /XJ /R:1 /W:1 /MT:16 /XD "System Volume Information" "\`$RECYCLE.BIN" /XF pagefile.sys hiberfil.sys swapfile.sys`,
    `$rc = $LASTEXITCODE`,
    `if ($rc -ge 8) { throw "Robocopy returned error code $rc" }`,
    `Write-Host "[CLONE] Step 3/3: Rebuilding boot records (${bcdCmd})..." -ForegroundColor Cyan`,
    bcdCmd,
    `if ($LASTEXITCODE -ne 0) { throw "BCDBoot failed" }`,
    options.verifyAfterCopy
      ? `Write-Host "[VERIFY] Checking target boot volume ${dstLtr}:..." -ForegroundColor Yellow\nchkdsk ${dstLtr}: /scan\nif ($LASTEXITCODE -ne 0) { Write-Warning "chkdsk /scan returned code $LASTEXITCODE" }`
      : `# Verification skipped`,
    `Write-Host "[CLONE] OS Migration completed cleanly!" -ForegroundColor Green`
  ].join('\n');

  const cmd = `(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart && robocopy "${srcLtr}:\\" "${dstLtr}:\\" /E /COPYALL /XJ /R:1 /W:1 /MT:16 /XD "System Volume Information" "$RECYCLE.BIN" /XF pagefile.sys hiberfil.sys swapfile.sys & (if errorlevel 8 (echo [ERROR] Robocopy failed & exit /b %errorlevel%) else (${bcdCmd}))`;

  return { ps, cmd, diskpartText: dpCmds.join('\n') };
}

/* ============================================================================
 * 5. Secure Disk Wipe & Zero-Fill Utility
 * ========================================================================== */

export type WipeMethod = 'quick-clean' | 'zero-fill-1pass' | 'dod-3pass';

export function buildSecureWipeScript(options: {
  diskNumber: number;
  method: WipeMethod;
  initializeAs?: 'none' | 'GPT' | 'MBR';
  usedLetters?: string[];
}): CommandBundle {
  const diskNum = sanitizeDiskNumber(options.diskNumber);
  const tmpLtr = pickFreeDriveLetter(options.usedLetters, ['Z', 'Y', 'V', 'W']);
  const initCmd =
    options.initializeAs && options.initializeAs !== 'none'
      ? `convert ${options.initializeAs.toLowerCase()}`
      : null;

  const dpCmds = [
    `select disk ${diskNum}`,
    `attributes disk clear readonly`,
    options.method === 'quick-clean' ? `clean` : `clean all`,
    ...(initCmd ? [initCmd] : [])
  ];

  const dpText = dpCmds.join('\n');

  if (options.method === 'dod-3pass') {
    const passLines = [
      `Write-Host "[WIPE] Pass 1/3: Zero-fill (DiskPart clean all)..." -ForegroundColor Yellow`,
      `"select disk ${diskNum}\`nattributes disk clear readonly\`nclean all" | diskpart`,
      `if ($LASTEXITCODE -ne 0) { Write-Error "Pass 1 failed ($LASTEXITCODE)"; exit $LASTEXITCODE }`,
      `Write-Host "[WIPE] Pass 2/3: Random/FF overwrite on temp NTFS volume (${tmpLtr}:)..." -ForegroundColor Yellow`,
      `"select disk ${diskNum}\`nconvert gpt\`ncreate partition primary\`nformat quick fs=ntfs label=WIPE_TMP\`nassign letter=${tmpLtr}" | diskpart`,
      `if ($LASTEXITCODE -ne 0) { Write-Error "Pass 2 layout failed ($LASTEXITCODE)"; exit $LASTEXITCODE }`,
      `if ((Test-Path "${tmpLtr}:\\") -and (Get-Command cipher.exe -ErrorAction SilentlyContinue)) {`,
      `  & cipher.exe /w:${tmpLtr}:\\`,
      `} else {`,
      `  Write-Warning "cipher.exe unavailable in this WinPE image; skipping Pass 2 overwrite."`,
      `}`,
      `Write-Host "[WIPE] Pass 3/3: Final Zero-fill (DiskPart clean all)..." -ForegroundColor Yellow`,
      `"${dpCmds.join('`n')}" | diskpart`,
      `if ($LASTEXITCODE -ne 0) { Write-Error "Pass 3 failed ($LASTEXITCODE)"; exit $LASTEXITCODE }`,
      `Write-Host "[WIPE] 3-Pass wipe finished for Disk ${diskNum}." -ForegroundColor Green`
    ];
    return {
      ps: passLines.join('\n'),
      cmd: `(echo select disk ${diskNum} & echo attributes disk clear readonly & echo clean all) | diskpart && (echo select disk ${diskNum} & echo convert gpt & echo create partition primary & echo format quick fs=ntfs label=WIPE_TMP & echo assign letter=${tmpLtr}) | diskpart && (if exist ${tmpLtr}:\\ (cipher /w:${tmpLtr}:\\)) && (${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`,
      diskpartText: dpText
    };
  }

  const ps = [
    `Write-Host "[WIPE] Executing ${options.method} on Disk ${diskNum}..." -ForegroundColor Red`,
    `"${dpCmds.join('`n')}" | diskpart`,
    `if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`,
    `Write-Host "[WIPE] Disk ${diskNum} wiped successfully." -ForegroundColor Green`
  ].join('\n');

  const cmd = `(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`;
  return { ps, cmd, diskpartText: dpText };
}

/* ============================================================================
 * 6. One-Click Windows Backup & Bare-Metal Restore
 * ========================================================================== */

export function buildBareMetalBackupScript(options: {
  sourceDrive: string;
  destinationDir: string;
  backupName: string;
  compress: 'fast' | 'max';
  includeBcd: boolean;
}): CommandBundle {
  const srcLtr = sanitizeDriveLetterSimple(options.sourceDrive) || 'C';
  const dstDir = normalizeWinDir(options.destinationDir, 'D:\\AhBiBackups');
  const safeName = sanitizeBackupName(options.backupName, 'Windows_Backup');
  const wimPath = `${dstDir}\\${safeName}.wim`;
  const manifestPath = `${dstDir}\\${safeName}.manifest.json`;

  const ps = [
    `$ErrorActionPreference = 'Stop'`,
    `New-Item -ItemType Directory -Force -Path "${dstDir}\\" | Out-Null`,
    `Write-Host "[BACKUP] Capturing ${srcLtr}:\\ -> ${wimPath} (compress=${options.compress})..." -ForegroundColor Cyan`,
    `dism /Capture-Image /ImageFile:"${wimPath}" /CaptureDir:${srcLtr}:\\ /Name:"${safeName}" /Compress:${options.compress} /CheckIntegrity /Verify`,
    `if ($LASTEXITCODE -ne 0) { throw "DISM Capture failed with exit code $LASTEXITCODE" }`,
    options.includeBcd
      ? `if (Get-Command bcdedit.exe -ErrorAction SilentlyContinue) { & bcdedit.exe /export "${dstDir}\\${safeName}.bcd" }`
      : `# BCD backup skipped`,
    `$meta = [ordered]@{ name = "${safeName}"; createdAt = (Get-Date -Format o); source = "${srcLtr}:"; wimFile = "${wimPath}"; compress = "${options.compress}" }`,
    `$meta | ConvertTo-Json | Set-Content -Path "${manifestPath}" -Encoding UTF8`,
    `Write-Host "[BACKUP] Bare-metal backup saved: ${wimPath}" -ForegroundColor Green`
  ].join('\n');

  const cmd = `mkdir "${dstDir}\\" 2>nul & dism /Capture-Image /ImageFile:"${wimPath}" /CaptureDir:${srcLtr}:\\ /Name:"${safeName}" /Compress:${options.compress} /CheckIntegrity /Verify`;

  return { ps, cmd };
}

export function buildBareMetalRestoreScript(options: {
  wimFilePath: string;
  imageIndex: number;
  targetDisk: number;
  firmwareMode: 'UEFI' | 'BIOS';
  repartitionDisk: boolean;
  targetOsLetter?: string;
  usedLetters?: string[];
}): CommandBundle {
  const wimPath = sanitizeWinPath(options.wimFilePath);
  const index = Math.max(1, Math.floor(Number(options.imageIndex) || 1));
  const diskNum = sanitizeDiskNumber(options.targetDisk);
  const osLtr = sanitizeDriveLetterSimple(options.targetOsLetter) || pickFreeDriveLetter(options.usedLetters, ['W', 'V', 'Y']);
  const efiLtr = pickFreeDriveLetter([...(options.usedLetters || []), osLtr], ['S', 'T', 'U', 'Q']);

  const dpCmds = options.repartitionDisk
    ? options.firmwareMode === 'UEFI'
      ? [
          `select disk ${diskNum}`,
          `clean`,
          `convert gpt`,
          `create partition efi size=300`,
          `format quick fs=fat32 label="System"`,
          `assign letter=${efiLtr}`,
          `create partition msr size=16`,
          `create partition primary`,
          `format quick fs=ntfs label="Windows"`,
          `assign letter=${osLtr}`
        ]
      : [
          `select disk ${diskNum}`,
          `clean`,
          `convert mbr`,
          `create partition primary size=500`,
          `format quick fs=ntfs label="System"`,
          `active`,
          `assign letter=${efiLtr}`,
          `create partition primary`,
          `format quick fs=ntfs label="Windows"`,
          `assign letter=${osLtr}`
        ]
    : [];

  // When keeping existing partition layout, let BCDBoot auto-locate the existing system partition
  const bcdCmd = options.repartitionDisk
    ? options.firmwareMode === 'UEFI'
      ? `bcdboot ${osLtr}:\\Windows /s ${efiLtr}: /f UEFI`
      : `bcdboot ${osLtr}:\\Windows /s ${efiLtr}: /f BIOS`
    : `bcdboot ${osLtr}:\\Windows /f ${options.firmwareMode}`;

  const ps = [
    `$ErrorActionPreference = 'Stop'`,
    ...(dpCmds.length > 0
      ? [
          `Write-Host "[RESTORE] Step 1/3: Rebuilding Disk ${diskNum} (${options.firmwareMode}) layout..." -ForegroundColor Cyan`,
          `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`,
          `if ($LASTEXITCODE -ne 0) { throw "DiskPart layout failed" }`
        ]
      : [`Write-Host "[RESTORE] Step 1/3: Using existing partition layout on ${osLtr}:..." -ForegroundColor Yellow`]),
    `Write-Host "[RESTORE] Step 2/3: Applying WIM index ${index} to ${osLtr}:\\..." -ForegroundColor Cyan`,
    `dism /Apply-Image /ImageFile:"${wimPath}" /Index:${index} /ApplyDir:${osLtr}:\\ /CheckIntegrity /Verify`,
    `if ($LASTEXITCODE -ne 0) { throw "DISM Apply failed with exit code $LASTEXITCODE" }`,
    `Write-Host "[RESTORE] Step 3/3: Rebuilding bootloader (${bcdCmd})..." -ForegroundColor Cyan`,
    bcdCmd,
    `if ($LASTEXITCODE -ne 0) { throw "BCDBoot failed" }`,
    `Write-Host "[RESTORE] Bare-metal restore completed cleanly!" -ForegroundColor Green`
  ].join('\n');

  const cmd = [
    ...(dpCmds.length > 0 ? [`(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`] : []),
    `dism /Apply-Image /ImageFile:"${wimPath}" /Index:${index} /ApplyDir:${osLtr}:\\ /CheckIntegrity /Verify`,
    bcdCmd
  ].join(' && ');

  return { ps, cmd, diskpartText: dpCmds.join('\n') || undefined };
}
