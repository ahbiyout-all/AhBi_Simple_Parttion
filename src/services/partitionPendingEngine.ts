import type { DiskInfo, PartitionInfo } from './diskService';

export interface DiskpartScriptStep {
  opId: string;
  label: string;
  commands: string[];
  disk: number;
  opType: string;
}

const ALLOWED_FS = new Set(['ntfs', 'fat32', 'exfat', 'refs', 'fat']);

export function sanitizeDiskpartLabel(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\r\n\0"&|<>^;%]/g, '')
    .trim()
    .slice(0, 32);
}

export function sanitizeDriveLetter(raw: string | undefined | null): string {
  const clean = String(raw || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  return clean.length === 1 ? clean : '';
}

export function sanitizeFsType(raw: string | undefined | null): string {
  const lower = String(raw || 'ntfs').toLowerCase().trim();
  return ALLOWED_FS.has(lower) ? lower : 'ntfs';
}

export function sanitizeMountPath(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw).replace(/[\r\n\0"&|<>^;]/g, '').trim();
}

export type PendingStatusTag =
  | 'created'
  | 'resized'
  | 'formatted'
  | 'letter'
  | 'renamed'
  | 'active'
  | 'batch';

export type DiskPendingTag =
  | 'cleaned'
  | 'initialized'
  | 'converted'
  | 'batch'
  | 'online';

export interface PreviewPartitionInfo extends PartitionInfo {
  pendingStatus?: PendingStatusTag;
  pendingTags?: PendingStatusTag[];
}

export interface PreviewDiskInfo extends Omit<DiskInfo, 'partitions'> {
  partitions: PreviewPartitionInfo[];
  pendingDiskTag?: DiskPendingTag;
}

export type PendingPartitionOp =
  | {
      id: string;
      createdAt: number;
      type: 'create';
      disk: number;
      sizeMB: number | null; // null = MAX available unallocated
      partType: string;
      markActive?: boolean;
      targetOffset?: number;
    }
  | {
      id: string;
      createdAt: number;
      type: 'resize';
      disk: number;
      part: number;
      action: 'extend' | 'shrink';
      sizeMB: number;
    }
  | {
      id: string;
      createdAt: number;
      type: 'format';
      disk: number;
      part: number;
      fsType: string;
      volumeLabel: string;
    }
  | {
      id: string;
      createdAt: number;
      type: 'delete';
      disk: number;
      part: number;
      letterSnapshot?: string | null;
      labelSnapshot?: string;
    }
  | {
      id: string;
      createdAt: number;
      type: 'letter';
      disk: number;
      part: number;
      newLetter: string; // '' = remove, 'F' = letter, 'C:\\Mnt' = folder mount
      prevLetter?: string | null;
    }
  | {
      id: string;
      createdAt: number;
      type: 'rename';
      disk: number;
      part: number;
      letter?: string | null;
      newLabel: string;
    }
  | {
      id: string;
      createdAt: number;
      type: 'batch';
      disk: number;
      efiSize: string;
      winSize: string;
      layoutType: string;
    }
  | {
      id: string;
      createdAt: number;
      type: 'initialize';
      disk: number;
      partitionStyle: 'MBR' | 'GPT';
    }
  | {
      id: string;
      createdAt: number;
      type: 'convert';
      disk: number;
      partitionStyle: 'MBR' | 'GPT';
    }
  | {
      id: string;
      createdAt: number;
      type: 'clean';
      disk: number;
    }
  | {
      id: string;
      createdAt: number;
      type: 'active';
      disk: number;
      part: number;
      isActive: boolean;
    }
  | {
      id: string;
      createdAt: number;
      type: 'online';
      disk: number;
      isOffline: boolean;
    };

const MB = 1024 * 1024;
const ONE_MB_ALIGN = 1048576;

export const createPendingOpId = (): string =>
  `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export interface DiskSegment {
  kind: 'partition' | 'unallocated';
  diskNumber: number;
  offset: number;
  size: number;
  partition?: PreviewPartitionInfo;
}

/**
 * Computes ordered visual layout segments (partitions + any interleaved/trailing unallocated gaps)
 * sorted by byte Offset.
 */
export function computeDiskSegments(disk: PreviewDiskInfo): DiskSegment[] {
  const sorted = [...(disk.partitions || [])].sort((a, b) => (a.Offset || 0) - (b.Offset || 0));
  const segments: DiskSegment[] = [];
  let cursor = ONE_MB_ALIGN;
  const minUnalloc = 16 * MB; // Ignore tiny alignment padding (< 16 MB)

  for (const part of sorted) {
    const start = Math.max(cursor, part.Offset || cursor);
    if (start - cursor >= minUnalloc) {
      segments.push({
        kind: 'unallocated',
        diskNumber: disk.Number,
        offset: cursor,
        size: start - cursor
      });
    }
    segments.push({
      kind: 'partition',
      diskNumber: disk.Number,
      offset: start,
      size: part.Size || 0,
      partition: part
    });
    cursor = start + (part.Size || 0);
  }

  const remaining = Math.max(0, (disk.Size || 0) - cursor);
  if (remaining >= minUnalloc || sorted.length === 0) {
    const trailingSize = sorted.length === 0 ? (disk.Size || 0) : remaining;
    if (trailingSize > 0) {
      segments.push({
        kind: 'unallocated',
        diskNumber: disk.Number,
        offset: sorted.length === 0 ? 0 : cursor,
        size: trailingSize
      });
    }
  }

  return segments;
}

function findNextAvailableDriveLetter(allDisks: PreviewDiskInfo[]): string | null {
  const used = new Set<string>(['A', 'B']);
  for (const d of allDisks) {
    for (const p of d.partitions || []) {
      if (p.DriveLetter) {
        used.add(p.DriveLetter.replace(':', '').toUpperCase());
      }
    }
  }
  const candidates = 'FGHIJKLMNOPQRSTUVWXYZDE'.split('');
  for (const ch of candidates) {
    if (!used.has(ch)) return ch;
  }
  return null;
}

function addPendingTag(part: PreviewPartitionInfo, tag: PendingStatusTag) {
  const existing = part.pendingTags || [];
  if (!existing.includes(tag)) {
    part.pendingTags = [...existing, tag];
  }
  part.pendingStatus = tag;
}

function deepCloneDisks(disks: DiskInfo[]): PreviewDiskInfo[] {
  return (disks || []).map((d) => ({
    ...d,
    partitions: (d.partitions || []).map((p) => ({
      ...p,
      volume: p.volume ? { ...p.volume } : undefined
    }))
  }));
}

/**
 * Pure deterministic reducer projecting pending partition operations onto a cloned disk topology.
 */
export function applyPendingOpsToDisks(
  baseDisks: DiskInfo[],
  ops: PendingPartitionOp[],
  stripPendingFlags = false
): PreviewDiskInfo[] {
  const next = deepCloneDisks(baseDisks);

  for (const op of ops) {
    const disk = next.find((d) => d.Number === op.disk);
    if (!disk) continue;

    switch (op.type) {
      case 'clean': {
        disk.partitions = [];
        disk.pendingDiskTag = 'cleaned';
        break;
      }

      case 'initialize': {
        disk.partitions = [];
        disk.PartitionStyle = op.partitionStyle;
        disk.pendingDiskTag = 'initialized';
        break;
      }

      case 'convert': {
        disk.PartitionStyle = op.partitionStyle;
        disk.pendingDiskTag = 'converted';
        break;
      }

      case 'online': {
        disk.OperationalStatus = op.isOffline ? 'Offline' : 'Online';
        disk.pendingDiskTag = 'online';
        break;
      }

      case 'create': {
        const segments = computeDiskSegments(disk);
        const unallocSegments = segments.filter((s) => s.kind === 'unallocated' && s.size >= 16 * MB);
        if (unallocSegments.length === 0) break;

        let chosen = unallocSegments[unallocSegments.length - 1];
        if (op.targetOffset !== undefined) {
          const exact = unallocSegments.find((s) => Math.abs(s.offset - op.targetOffset!) < ONE_MB_ALIGN * 2);
          if (exact) chosen = exact;
        } else if (op.sizeMB) {
          const fit = unallocSegments.find((s) => s.size >= op.sizeMB! * MB);
          if (fit) chosen = fit;
        }

        const maxAllocBytes = chosen.size;
        const desiredBytes = op.sizeMB && op.sizeMB > 0 ? Math.min(maxAllocBytes, op.sizeMB * MB) : maxAllocBytes;
        const nextPartNum =
          disk.partitions.reduce((max, p) => Math.max(max, p.PartitionNumber || 0), 0) + 1;

        const normType =
          op.partType.toLowerCase() === 'efi'
            ? 'EFI System'
            : op.partType.toLowerCase() === 'msr'
            ? 'Reserved'
            : op.partType.toLowerCase() === 'recovery'
            ? 'Recovery'
            : op.partType.toLowerCase() === 'logical'
            ? 'Logical'
            : op.partType.toLowerCase() === 'extended'
            ? 'Extended'
            : 'Basic';

        const getsVolume = normType === 'Basic' || normType === 'Logical';
        const assignedLetter = getsVolume ? findNextAvailableDriveLetter(next) : null;

        const newPart: PreviewPartitionInfo = {
          DiskNumber: disk.Number,
          PartitionNumber: nextPartNum,
          DriveLetter: assignedLetter,
          Size: desiredBytes,
          Type: normType,
          Offset: Math.max(ONE_MB_ALIGN, chosen.offset),
          IsBoot: normType === 'EFI System',
          IsSystem: normType === 'EFI System' || normType === 'Reserved',
          IsActive: Boolean(op.markActive && disk.PartitionStyle === 'MBR'),
          IsReadOnly: false,
          volume: getsVolume
            ? {
                DriveLetter: assignedLetter,
                FileSystemLabel: 'New Volume',
                FileSystem: 'NTFS',
                Size: desiredBytes,
                SizeRemaining: Math.floor(desiredBytes * 0.99),
                UsagePercent: 1,
                IsReadOnly: false
              }
            : undefined
        };
        addPendingTag(newPart, 'created');
        disk.partitions.push(newPart);
        disk.partitions.sort((a, b) => (a.Offset || 0) - (b.Offset || 0));
        break;
      }

      case 'resize': {
        const sorted = [...disk.partitions].sort((a, b) => (a.Offset || 0) - (b.Offset || 0));
        const idx = sorted.findIndex((p) => p.PartitionNumber === op.part);
        if (idx === -1) break;
        const part = sorted[idx];
        const deltaBytes = op.sizeMB * MB;

        if (op.action === 'shrink') {
          const minSize = 64 * MB;
          const nextSize = Math.max(minSize, part.Size - deltaBytes);
          const actualDelta = part.Size - nextSize;
          part.Size = nextSize;
          if (part.volume) {
            const usedBytes = Math.max(0, part.volume.Size - part.volume.SizeRemaining);
            part.volume.Size = nextSize;
            part.volume.SizeRemaining = Math.max(0, nextSize - Math.min(usedBytes, nextSize));
            part.volume.UsagePercent = nextSize > 0 ? Number(((usedBytes / nextSize) * 100).toFixed(2)) : 0;
          }
          if (actualDelta > 0) addPendingTag(part, 'resized');
        } else {
          const nextBound = idx < sorted.length - 1 ? sorted[idx + 1].Offset : disk.Size;
          const maxExtendBytes = Math.max(0, nextBound - (part.Offset + part.Size));
          const actualDelta = Math.min(maxExtendBytes, deltaBytes);
          const nextSize = part.Size + actualDelta;
          part.Size = nextSize;
          if (part.volume) {
            const usedBytes = Math.max(0, part.volume.Size - part.volume.SizeRemaining);
            part.volume.Size = nextSize;
            part.volume.SizeRemaining = Math.max(0, nextSize - usedBytes);
            part.volume.UsagePercent = nextSize > 0 ? Number(((usedBytes / nextSize) * 100).toFixed(2)) : 0;
          }
          if (actualDelta > 0) addPendingTag(part, 'resized');
        }
        break;
      }

      case 'format': {
        const part = disk.partitions.find((p) => p.PartitionNumber === op.part);
        if (!part) break;
        const cleanLabel = op.volumeLabel?.trim() || 'LocalDisk';
        const usedTiny = Math.floor(part.Size * 0.005);
        part.volume = {
          DriveLetter: part.DriveLetter,
          FileSystemLabel: cleanLabel,
          FileSystem: op.fsType.toUpperCase(),
          Size: part.Size,
          SizeRemaining: Math.max(0, part.Size - usedTiny),
          UsagePercent: 0.5,
          IsReadOnly: false
        };
        addPendingTag(part, 'formatted');
        break;
      }

      case 'delete': {
        disk.partitions = disk.partitions.filter((p) => p.PartitionNumber !== op.part);
        break;
      }

      case 'letter': {
        const part = disk.partitions.find((p) => p.PartitionNumber === op.part);
        if (!part) break;
        const input = op.newLetter.trim();
        if (input === '') {
          part.DriveLetter = null;
          if (part.volume) part.volume.DriveLetter = null;
        } else if (input.length <= 2) {
          const clean = input.replace(':', '').toUpperCase();
          part.DriveLetter = clean;
          if (part.volume) part.volume.DriveLetter = clean;
        } else {
          // Folder mount path keeps DriveLetter as folder hint or retains clean display
          if (part.volume && !part.volume.FileSystemLabel) {
            part.volume.FileSystemLabel = input;
          }
        }
        addPendingTag(part, 'letter');
        break;
      }

      case 'rename': {
        const part = disk.partitions.find((p) => p.PartitionNumber === op.part);
        if (!part) break;
        if (!part.volume) {
          part.volume = {
            DriveLetter: part.DriveLetter,
            FileSystemLabel: op.newLabel,
            FileSystem: 'NTFS',
            Size: part.Size,
            SizeRemaining: part.Size,
            UsagePercent: 0,
            IsReadOnly: false
          };
        } else {
          part.volume.FileSystemLabel = op.newLabel;
        }
        addPendingTag(part, 'renamed');
        break;
      }

      case 'active': {
        if (op.isActive) {
          disk.partitions.forEach((p) => {
            p.IsActive = p.PartitionNumber === op.part;
          });
        } else {
          const part = disk.partitions.find((p) => p.PartitionNumber === op.part);
          if (part) part.IsActive = false;
        }
        const targetPart = disk.partitions.find((p) => p.PartitionNumber === op.part);
        if (targetPart) addPendingTag(targetPart, 'active');
        break;
      }

      case 'batch': {
        const total = disk.Size || 0;
        if (total <= 0) break;
        disk.pendingDiskTag = 'batch';

        if (op.layoutType === 'mbr_legacy') {
          disk.PartitionStyle = 'MBR';
          const sysSize = Math.min(total * 0.2, 500 * MB);
          const winDesired = op.winSize && parseInt(op.winSize) > 0 ? parseInt(op.winSize) * MB : Math.max(0, total - sysSize - ONE_MB_ALIGN);
          const winSize = Math.min(winDesired, Math.max(0, total - sysSize - ONE_MB_ALIGN));

          const p1: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 1,
            DriveLetter: 'S',
            Size: sysSize,
            Type: 'Primary',
            Offset: ONE_MB_ALIGN,
            IsBoot: true,
            IsSystem: true,
            IsActive: true,
            IsReadOnly: false,
            volume: {
              DriveLetter: 'S',
              FileSystemLabel: 'System',
              FileSystem: 'NTFS',
              Size: sysSize,
              SizeRemaining: Math.floor(sysSize * 0.9),
              UsagePercent: 10,
              IsReadOnly: false
            }
          };
          const p2: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 2,
            DriveLetter: 'W',
            Size: winSize,
            Type: 'Primary',
            Offset: ONE_MB_ALIGN + sysSize,
            IsBoot: false,
            IsSystem: false,
            IsActive: false,
            IsReadOnly: false,
            volume: {
              DriveLetter: 'W',
              FileSystemLabel: 'Windows',
              FileSystem: 'NTFS',
              Size: winSize,
              SizeRemaining: Math.floor(winSize * 0.99),
              UsagePercent: 1,
              IsReadOnly: false
            }
          };
          addPendingTag(p1, 'batch');
          addPendingTag(p2, 'batch');
          disk.partitions = [p1, p2];
        } else if (op.layoutType === 'win11_standard') {
          disk.PartitionStyle = 'GPT';
          const efiSize = 300 * MB;
          const msrSize = 16 * MB;
          const recSize = Math.min(600 * MB, Math.floor(total * 0.05));
          const winSize = Math.max(0, total - efiSize - msrSize - recSize - ONE_MB_ALIGN);

          const p1: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 1,
            DriveLetter: 'S',
            Size: efiSize,
            Type: 'EFI System',
            Offset: ONE_MB_ALIGN,
            IsBoot: true,
            IsSystem: true,
            IsActive: false,
            IsReadOnly: false,
            volume: {
              DriveLetter: 'S',
              FileSystemLabel: 'System',
              FileSystem: 'FAT32',
              Size: efiSize,
              SizeRemaining: Math.floor(efiSize * 0.85),
              UsagePercent: 15,
              IsReadOnly: false
            }
          };
          const p2: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 2,
            DriveLetter: null,
            Size: msrSize,
            Type: 'Reserved',
            Offset: ONE_MB_ALIGN + efiSize,
            IsBoot: false,
            IsSystem: true,
            IsActive: false,
            IsReadOnly: false
          };
          const p3: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 3,
            DriveLetter: 'W',
            Size: winSize,
            Type: 'Basic',
            Offset: ONE_MB_ALIGN + efiSize + msrSize,
            IsBoot: false,
            IsSystem: false,
            IsActive: false,
            IsReadOnly: false,
            volume: {
              DriveLetter: 'W',
              FileSystemLabel: 'Windows',
              FileSystem: 'NTFS',
              Size: winSize,
              SizeRemaining: Math.floor(winSize * 0.99),
              UsagePercent: 1,
              IsReadOnly: false
            }
          };
          const p4: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 4,
            DriveLetter: null,
            Size: recSize,
            Type: 'Recovery',
            Offset: ONE_MB_ALIGN + efiSize + msrSize + winSize,
            IsBoot: false,
            IsSystem: false,
            IsActive: false,
            IsReadOnly: false
          };
          [p1, p2, p3, p4].forEach((p) => addPendingTag(p, 'batch'));
          disk.partitions = [p1, p2, p3, p4];
        } else {
          disk.PartitionStyle = 'GPT';
          const efiMB = Math.max(100, parseInt(op.efiSize || '300', 10) || 300);
          const efiSize = efiMB * MB;
          const msrSize = 16 * MB;
          const maxWin = Math.max(0, total - efiSize - msrSize - ONE_MB_ALIGN);
          const winSize =
            op.winSize && parseInt(op.winSize, 10) > 0
              ? Math.min(maxWin, parseInt(op.winSize, 10) * MB)
              : maxWin;

          const p1: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 1,
            DriveLetter: 'S',
            Size: efiSize,
            Type: 'EFI System',
            Offset: ONE_MB_ALIGN,
            IsBoot: true,
            IsSystem: true,
            IsActive: false,
            IsReadOnly: false,
            volume: {
              DriveLetter: 'S',
              FileSystemLabel: 'System',
              FileSystem: 'FAT32',
              Size: efiSize,
              SizeRemaining: Math.floor(efiSize * 0.85),
              UsagePercent: 15,
              IsReadOnly: false
            }
          };
          const p2: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 2,
            DriveLetter: null,
            Size: msrSize,
            Type: 'Reserved',
            Offset: ONE_MB_ALIGN + efiSize,
            IsBoot: false,
            IsSystem: true,
            IsActive: false,
            IsReadOnly: false
          };
          const p3: PreviewPartitionInfo = {
            DiskNumber: disk.Number,
            PartitionNumber: 3,
            DriveLetter: 'W',
            Size: winSize,
            Type: 'Basic',
            Offset: ONE_MB_ALIGN + efiSize + msrSize,
            IsBoot: false,
            IsSystem: false,
            IsActive: false,
            IsReadOnly: false,
            volume: {
              DriveLetter: 'W',
              FileSystemLabel: 'Windows',
              FileSystem: 'NTFS',
              Size: winSize,
              SizeRemaining: Math.floor(winSize * 0.99),
              UsagePercent: 1,
              IsReadOnly: false
            }
          };
          [p1, p2, p3].forEach((p) => addPendingTag(p, 'batch'));
          disk.partitions = [p1, p2, p3];
        }
        break;
      }
    }
  }

  if (stripPendingFlags) {
    for (const d of next) {
      delete d.pendingDiskTag;
      for (const p of d.partitions) {
        delete p.pendingStatus;
        delete p.pendingTags;
      }
    }
  }

  return next;
}

export interface PendingOpDescription {
  title: string;
  detail: string;
  risk: 'high' | 'medium' | 'low';
}

export function describePendingOp(op: PendingPartitionOp, lang: 'KO' | 'EN'): PendingOpDescription {
  switch (op.type) {
    case 'create': {
      const sizeStr = op.sizeMB ? `${(op.sizeMB / 1024).toFixed(1)} GB (${op.sizeMB} MB)` : lang === 'KO' ? '최대 가용 공간' : 'Max Unallocated';
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 새 파티션 생성` : `Create Partition on Disk ${op.disk}`,
        detail: `${op.partType.toUpperCase()} · ${sizeStr}${op.markActive ? ' · ACTIVE' : ''}`,
        risk: 'medium'
      };
    }
    case 'resize': {
      const act = op.action === 'extend' ? (lang === 'KO' ? '확장' : 'Extend') : lang === 'KO' ? '축소' : 'Shrink';
      const sign = op.action === 'extend' ? '+' : '-';
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 파티션 #${op.part} 크기 ${act}` : `${act} Disk ${op.disk} Part #${op.part}`,
        detail: `${sign}${(op.sizeMB / 1024).toFixed(2)} GB (${sign}${op.sizeMB} MB)`,
        risk: 'medium'
      };
    }
    case 'format':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 파티션 #${op.part} 빠른 포맷` : `Format Disk ${op.disk} Part #${op.part}`,
        detail: `${op.fsType.toUpperCase()} · "${op.volumeLabel || 'LocalDisk'}"`,
        risk: 'high'
      };
    case 'delete':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 파티션 #${op.part} 삭제` : `Delete Disk ${op.disk} Part #${op.part}`,
        detail: op.letterSnapshot
          ? `${op.letterSnapshot}: ${op.labelSnapshot || ''}`.trim()
          : `Partition #${op.part}`,
        risk: 'high'
      };
    case 'letter':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 파티션 #${op.part} 문자/경로 변경` : `Mount Path on Disk ${op.disk} Part #${op.part}`,
        detail:
          op.newLetter === ''
            ? lang === 'KO'
              ? `${op.prevLetter || ''}: 문자 할당 해제`
              : `Remove letter ${op.prevLetter || ''}`
            : op.newLetter.length <= 2
            ? `${op.prevLetter ? `${op.prevLetter}: → ` : ''}${op.newLetter.toUpperCase()}:`
            : `Mount → ${op.newLetter}`,
        risk: 'low'
      };
    case 'rename':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 파티션 #${op.part} 이름 변경` : `Rename Disk ${op.disk} Part #${op.part}`,
        detail: `${op.letter ? `${op.letter}: ` : ''}"${op.newLabel}"`,
        risk: 'low'
      };
    case 'batch':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 일괄 파티션 레이아웃 구성` : `Batch Layout Disk ${op.disk}`,
        detail: `${op.layoutType} · Wipes existing layout`,
        risk: 'high'
      };
    case 'initialize':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 초기화 (${op.partitionStyle})` : `Initialize Disk ${op.disk} (${op.partitionStyle})`,
        detail: `Clean & Initialize ${op.partitionStyle}`,
        risk: 'high'
      };
    case 'convert':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} ${op.partitionStyle} 변환` : `Convert Disk ${op.disk} to ${op.partitionStyle}`,
        detail: `Partition Style → ${op.partitionStyle}`,
        risk: 'high'
      };
    case 'clean':
      return {
        title: lang === 'KO' ? `Disk ${op.disk} 전체 초기화 (Clean)` : `Clean Disk ${op.disk}`,
        detail: lang === 'KO' ? '모든 파티션 테이블 제거' : 'Erase all partition records',
        risk: 'high'
      };
    case 'active':
      return {
        title: lang === 'KO'
          ? `Disk ${op.disk} 파티션 #${op.part} ${op.isActive ? '활성 지정' : '활성 해제'}`
          : `Mark Disk ${op.disk} Part #${op.part} ${op.isActive ? 'Active' : 'Inactive'}`,
        detail: op.isActive ? 'MBR Active Boot Flag ON' : 'MBR Active Boot Flag OFF',
        risk: 'medium'
      };
    case 'online':
      return {
        title: lang === 'KO'
          ? `Disk ${op.disk} ${op.isOffline ? '오프라인 전환' : '온라인 전환'}`
          : `Set Disk ${op.disk} ${op.isOffline ? 'Offline' : 'Online'}`,
        detail: op.isOffline ? 'OperationalStatus → Offline' : 'OperationalStatus → Online',
        risk: 'low'
      };
  }
}

/**
 * Compiles all queued operations into PowerShell, CMD fallback, and safe temp-file DiskPart steps.
 */
export function buildCombinedScript(
  ops: PendingPartitionOp[],
  baseDisks: DiskInfo[]
): { ps: string; cmd: string; summaryLines: string[]; diskpartScripts: DiskpartScriptStep[] } {
  const psLines: string[] = [
    '$ErrorActionPreference = "Stop"',
    'Write-Host "=== AHBI_SIMPLE_PARTTION BATCH TRANSACTION START ===" -ForegroundColor Cyan'
  ];
  const cmdParts: string[] = [];
  const summaryLines: string[] = [];
  const diskpartScripts: DiskpartScriptStep[] = [];

  // Simulate progressively so relative values like resize targets stay consistent
  let currentDisks = deepCloneDisks(baseDisks);

  ops.forEach((op, idx) => {
    const stepTag = `[${idx + 1}/${ops.length}]`;
    const diskObj = currentDisks.find((d) => d.Number === op.disk);
    const diskNum = Math.max(0, Math.floor(Number(op.disk) || 0));

    switch (op.type) {
      case 'clean': {
        summaryLines.push(`${stepTag} clean disk ${diskNum}`);
        psLines.push(
          `Write-Host "${stepTag} Cleaning Disk ${diskNum}..." -ForegroundColor Yellow`,
          `"select disk ${diskNum}\`nclean" | diskpart`
        );
        cmdParts.push(`(echo select disk ${diskNum} & echo clean) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Clean Disk ${diskNum}`,
          disk: diskNum,
          opType: op.type,
          commands: [`select disk ${diskNum}`, 'clean']
        });
        break;
      }

      case 'initialize': {
        const style = op.partitionStyle === 'MBR' ? 'mbr' : 'gpt';
        summaryLines.push(`${stepTag} initialize disk ${diskNum} (${op.partitionStyle})`);
        psLines.push(
          `Write-Host "${stepTag} Initializing Disk ${diskNum} as ${op.partitionStyle}..." -ForegroundColor Yellow`,
          `"select disk ${diskNum}\`nclean\`nconvert ${style}" | diskpart`
        );
        cmdParts.push(`(echo select disk ${diskNum} & echo clean & echo convert ${style}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Initialize Disk ${diskNum} (${op.partitionStyle})`,
          disk: diskNum,
          opType: op.type,
          commands: [`select disk ${diskNum}`, 'clean', `convert ${style}`]
        });
        break;
      }

      case 'convert': {
        const style = op.partitionStyle === 'MBR' ? 'mbr' : 'gpt';
        summaryLines.push(`${stepTag} convert disk ${diskNum} to ${op.partitionStyle}`);
        psLines.push(
          `Write-Host "${stepTag} Converting Disk ${diskNum} to ${op.partitionStyle}..." -ForegroundColor Yellow`,
          `"select disk ${diskNum}\`nconvert ${style}" | diskpart`
        );
        cmdParts.push(`(echo select disk ${diskNum} & echo convert ${style}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Convert Disk ${diskNum} to ${op.partitionStyle}`,
          disk: diskNum,
          opType: op.type,
          commands: [`select disk ${diskNum}`, `convert ${style}`]
        });
        break;
      }

      case 'online': {
        const mode = op.isOffline ? 'offline' : 'online';
        summaryLines.push(`${stepTag} set disk ${diskNum} ${mode}`);
        psLines.push(
          `Write-Host "${stepTag} Setting Disk ${diskNum} ${mode}..." -ForegroundColor Yellow`,
          `Set-Disk -Number ${diskNum} -IsOffline $${op.isOffline}`
        );
        cmdParts.push(`(echo select disk ${diskNum} & echo ${mode} disk) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Set Disk ${diskNum} ${mode}`,
          disk: diskNum,
          opType: op.type,
          commands: [`select disk ${diskNum}`, `${mode} disk`]
        });
        break;
      }

      case 'create': {
        const safeType = ['primary', 'logical', 'extended', 'efi', 'msr', 'recovery'].includes(op.partType.toLowerCase())
          ? op.partType.toLowerCase()
          : 'primary';
        const isRecovery = safeType === 'recovery';
        const dpCreateType = isRecovery ? 'primary' : safeType;
        const sizeInt = op.sizeMB && op.sizeMB > 0 ? Math.floor(op.sizeMB) : 0;
        const sizeClause = sizeInt > 0 ? `size=${sizeInt}` : '';
        const isVol = safeType === 'primary' || safeType === 'logical';
        const isGpt = (diskObj?.PartitionStyle || 'GPT').toUpperCase() === 'GPT';
        const recoveryExtraCmds = isRecovery
          ? isGpt
            ? ['format fs=ntfs quick label="Recovery"', 'set id=de94bba4-06d1-4d40-a16a-bfd50179d6ac', 'gpt attributes=0x8000000000000001']
            : ['format fs=ntfs quick label="Recovery"', 'set id=27']
          : [];
        const dpCmds = [`select disk ${diskNum}`, `create partition ${dpCreateType}${sizeClause ? ` ${sizeClause}` : ''}`];
        if (op.markActive && safeType === 'primary') dpCmds.push('active');
        if (isVol) {
          dpCmds.push('format fs=ntfs quick', 'assign');
        } else if (isRecovery) {
          dpCmds.push(...recoveryExtraCmds);
        }
        summaryLines.push(`${stepTag} create partition ${safeType} on disk ${diskNum} ${sizeClause}`.trim());
        psLines.push(
          `Write-Host "${stepTag} Creating ${safeType} partition on Disk ${diskNum}..." -ForegroundColor Yellow`,
          `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`
        );
        cmdParts.push(`(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Create ${safeType.toUpperCase()} Partition on Disk ${diskNum}`,
          disk: diskNum,
          opType: op.type,
          commands: dpCmds
        });
        break;
      }

      case 'resize': {
        const partNum = Math.max(1, Math.floor(Number(op.part) || 1));
        const sizeInt = Math.max(1, Math.floor(Number(op.sizeMB) || 1));
        const partObj = diskObj?.partitions.find((p) => p.PartitionNumber === partNum);
        const curMB = partObj ? Math.floor(partObj.Size / MB) : 0;
        const newMB = op.action === 'extend' ? curMB + sizeInt : Math.max(64, curMB - sizeInt);
        const dpVerb = op.action === 'extend' ? `extend size=${sizeInt}` : `shrink desired=${sizeInt}`;
        summaryLines.push(`${stepTag} ${op.action} disk ${diskNum} part ${partNum} by ${sizeInt} MB`);
        psLines.push(
          `Write-Host "${stepTag} Resizing Disk ${diskNum} Partition ${partNum} (${op.action} ${sizeInt} MB)..." -ForegroundColor Yellow`,
          `try { Resize-Partition -DiskNumber ${diskNum} -PartitionNumber ${partNum} -Size (${newMB} * 1MB) -ErrorAction Stop } catch { "select disk ${diskNum}\`nselect partition ${partNum}\`n${dpVerb}" | diskpart }`
        );
        cmdParts.push(`(echo select disk ${diskNum} & echo select partition ${partNum} & echo ${dpVerb}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `${op.action === 'extend' ? 'Extend' : 'Shrink'} Disk ${diskNum} Part #${partNum} (${sizeInt} MB)`,
          disk: diskNum,
          opType: op.type,
          commands: [`select disk ${diskNum}`, `select partition ${partNum}`, dpVerb]
        });
        break;
      }

      case 'format': {
        const partNum = Math.max(1, Math.floor(Number(op.part) || 1));
        const safeLabel = sanitizeDiskpartLabel(op.volumeLabel);
        const label = safeLabel ? ` label="${safeLabel}"` : '';
        const fsLower = sanitizeFsType(op.fsType);
        const dpCmds = [
          `select disk ${diskNum}`,
          `select partition ${partNum}`,
          'attributes disk clear readonly',
          'attributes volume clear readonly',
          `format fs=${fsLower} quick${label}`
        ];
        summaryLines.push(`${stepTag} format disk ${diskNum} part ${partNum} fs=${fsLower}${label}`);
        psLines.push(
          `Write-Host "${stepTag} Formatting Disk ${diskNum} Partition ${partNum} (${fsLower.toUpperCase()})..." -ForegroundColor Yellow`,
          `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`
        );
        cmdParts.push(`(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Format Disk ${diskNum} Part #${partNum} (${fsLower.toUpperCase()})`,
          disk: diskNum,
          opType: op.type,
          commands: dpCmds
        });
        break;
      }

      case 'delete': {
        const partNum = Math.max(1, Math.floor(Number(op.part) || 1));
        const isGpt = diskObj?.PartitionStyle === 'GPT';
        const targetPartDel = diskObj?.partitions.find((p) => p.PartitionNumber === partNum);
        const delTypeLower = String(targetPartDel?.Type || '').toLowerCase();
        const isProtectedGpt = isGpt && (delTypeLower.includes('recovery') || delTypeLower.includes('efi') || delTypeLower.includes('reserved'));
        const protectedFallback = isProtectedGpt
          ? `; if ($LASTEXITCODE -ne 0) { "select disk ${diskNum}\`nselect partition ${partNum}\`nset id=ebd0a0a2-b9e5-4433-87c0-68b6b72699c7\`ndelete partition override" | diskpart }`
          : '';
        summaryLines.push(`${stepTag} delete disk ${diskNum} part ${partNum} override`);
        psLines.push(
          `Write-Host "${stepTag} Deleting Disk ${diskNum} Partition ${partNum}..." -ForegroundColor Yellow`,
          `try { Remove-Partition -DiskNumber ${diskNum} -PartitionNumber ${partNum} -Confirm:$false -ErrorAction Stop } catch { "select disk ${diskNum}\`nselect partition ${partNum}\`nattributes disk clear readonly\`ndelete partition override" | diskpart${protectedFallback} }`
        );
        const dpCmds = [
          `select disk ${diskNum}`,
          `select partition ${partNum}`,
          'attributes disk clear readonly',
          'delete partition override'
        ];
        cmdParts.push(`(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Delete Disk ${diskNum} Part #${partNum}`,
          disk: diskNum,
          opType: op.type,
          commands: dpCmds
        });
        break;
      }

      case 'letter': {
        const partNum = Math.max(1, Math.floor(Number(op.part) || 1));
        const val = op.newLetter.trim();
        summaryLines.push(`${stepTag} letter/path disk ${diskNum} part ${partNum} -> ${val || 'REMOVE'}`);
        if (val === '') {
          psLines.push(
            `Write-Host "${stepTag} Removing drive letter on Disk ${diskNum} Part ${partNum}..." -ForegroundColor Yellow`,
            `"select disk ${diskNum}\`nselect partition ${partNum}\`nremove" | diskpart`
          );
          cmdParts.push(`(echo select disk ${diskNum} & echo select partition ${partNum} & echo remove) | diskpart`);
          diskpartScripts.push({
            opId: op.id,
            label: `Remove Letter Disk ${diskNum} Part #${partNum}`,
            disk: diskNum,
            opType: op.type,
            commands: [`select disk ${diskNum}`, `select partition ${partNum}`, 'remove']
          });
        } else if (val.length > 2) {
          const safeMount = sanitizeMountPath(val);
          psLines.push(
            `Write-Host "${stepTag} Mounting Disk ${diskNum} Part ${partNum} to ${safeMount}..." -ForegroundColor Yellow`,
            `"select disk ${diskNum}\`nselect partition ${partNum}\`nassign mount=\`"${safeMount}\`"" | diskpart`
          );
          cmdParts.push(`(echo select disk ${diskNum} & echo select partition ${partNum} & echo assign mount="${safeMount}") | diskpart`);
          diskpartScripts.push({
            opId: op.id,
            label: `Mount Disk ${diskNum} Part #${partNum} -> ${safeMount}`,
            disk: diskNum,
            opType: op.type,
            commands: [`select disk ${diskNum}`, `select partition ${partNum}`, `assign mount="${safeMount}"`]
          });
        } else {
          const clean = sanitizeDriveLetter(val);
          if (clean) {
            psLines.push(
              `Write-Host "${stepTag} Assigning ${clean}: to Disk ${diskNum} Part ${partNum}..." -ForegroundColor Yellow`,
              `"select disk ${diskNum}\`nselect partition ${partNum}\`nremove\`nassign letter=${clean}" | diskpart`
            );
            cmdParts.push(`(echo select disk ${diskNum} & echo select partition ${partNum} & echo remove & echo assign letter=${clean}) | diskpart`);
            diskpartScripts.push({
              opId: op.id,
              label: `Assign ${clean}: to Disk ${diskNum} Part #${partNum}`,
              disk: diskNum,
              opType: op.type,
              commands: [`select disk ${diskNum}`, `select partition ${partNum}`, 'remove', `assign letter=${clean}`]
            });
          }
        }
        break;
      }

      case 'rename': {
        const partNum = Math.max(1, Math.floor(Number(op.part) || 1));
        const targetPart = diskObj?.partitions.find((p) => p.PartitionNumber === partNum);
        const ltr = sanitizeDriveLetter(op.letter || targetPart?.DriveLetter);
        const safeLabel = sanitizeDiskpartLabel(op.newLabel);
        summaryLines.push(`${stepTag} rename ${ltr ? `${ltr}:` : `disk ${diskNum} part ${partNum}`} -> "${safeLabel}"`);
        if (ltr) {
          psLines.push(
            `Write-Host "${stepTag} Renaming ${ltr}: to '${safeLabel}'..." -ForegroundColor Yellow`,
            `Set-Volume -DriveLetter "${ltr}" -NewFileSystemLabel "${safeLabel}" -ErrorAction SilentlyContinue`
          );
          cmdParts.push(`label ${ltr}: "${safeLabel}"`);
          diskpartScripts.push({
            opId: op.id,
            label: `Rename ${ltr}: to "${safeLabel}"`,
            disk: diskNum,
            opType: op.type,
            commands: [`select volume ${ltr}`, 'attributes volume clear readonly']
          });
        } else {
          // Driveless partition: resolve volume label update in PowerShell via Get-Partition | Get-Volume
          psLines.push(
            `Write-Host "${stepTag} Renaming Disk ${diskNum} Part ${partNum} to '${safeLabel}'..." -ForegroundColor Yellow`,
            `$v = Get-Partition -DiskNumber ${diskNum} -PartitionNumber ${partNum} -ErrorAction SilentlyContinue | Get-Volume -ErrorAction SilentlyContinue; if ($v) { Set-Volume -InputObject $v -NewFileSystemLabel "${safeLabel}" -ErrorAction SilentlyContinue }`
          );
          cmdParts.push(`echo [INFO] Rename Disk ${diskNum} Part ${partNum} skipped in CMD mode (no drive letter assigned)`);
          diskpartScripts.push({
            opId: op.id,
            label: `Rename Disk ${diskNum} Part ${partNum} (clear readonly before relabel)`,
            disk: diskNum,
            opType: op.type,
            commands: [`select disk ${diskNum}`, `select partition ${partNum}`, 'attributes volume clear readonly']
          });
        }
        break;
      }

      case 'active': {
        const partNum = Math.max(1, Math.floor(Number(op.part) || 1));
        const verb = op.isActive ? 'active' : 'inactive';
        summaryLines.push(`${stepTag} mark disk ${diskNum} part ${partNum} ${verb}`);
        psLines.push(
          `Write-Host "${stepTag} Marking Disk ${diskNum} Part ${partNum} ${verb}..." -ForegroundColor Yellow`,
          `"select disk ${diskNum}\`nselect partition ${partNum}\`n${verb}" | diskpart`
        );
        cmdParts.push(`(echo select disk ${diskNum} & echo select partition ${partNum} & echo ${verb}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Mark Disk ${diskNum} Part #${partNum} ${verb}`,
          disk: diskNum,
          opType: op.type,
          commands: [`select disk ${diskNum}`, `select partition ${partNum}`, verb]
        });
        break;
      }

      case 'batch': {
        const winInt = op.winSize ? Math.floor(Number(op.winSize) || 0) : 0;
        const winSizeCmd = winInt > 0 ? `size=${winInt}` : '';
        const efiInt = Math.max(100, Math.floor(Number(op.efiSize) || 300));
        const usedLetters = new Set<string>(['A', 'B', 'C', 'X']);
        currentDisks.forEach((d) => {
          d.partitions.forEach((p) => {
            const dl = String(p.DriveLetter || p.volume?.DriveLetter || '').replace(':', '').trim().toUpperCase();
            if (/^[A-Z]$/.test(dl)) usedLetters.add(dl);
          });
        });
        const pickFreeLetter = (preferred: string): string => {
          if (!usedLetters.has(preferred)) {
            usedLetters.add(preferred);
            return preferred;
          }
          for (const ch of 'ZYVUTSRQPONMLKJIHGFED') {
            if (!usedLetters.has(ch)) {
              usedLetters.add(ch);
              return ch;
            }
          }
          return '';
        };
        const efiLetter = pickFreeLetter('S');
        const winLetter = pickFreeLetter('W');
        const assignEfiCmd = efiLetter ? `assign letter=${efiLetter}` : 'assign';
        const assignWinCmd = winLetter ? `assign letter=${winLetter}` : 'assign';
        summaryLines.push(`${stepTag} batch layout (${op.layoutType}) on disk ${diskNum}`);
        let dpCmds: string[];
        if (op.layoutType === 'win11_standard') {
          dpCmds = [
            `select disk ${diskNum}`,
            'clean',
            'convert gpt',
            'create partition efi size=300',
            'format quick fs=fat32 label="System"',
            assignEfiCmd,
            'create partition msr size=16',
            'create partition primary',
            'format quick fs=ntfs label="Windows"',
            'shrink minimum=600',
            assignWinCmd,
            'create partition primary',
            'format quick fs=ntfs label="Recovery"',
            'set id="de94bba4-06d1-4d40-a16a-bfd50179d6ac"',
            'gpt attributes=0x8000000000000001'
          ];
          psLines.push(
            `Write-Host "${stepTag} Batch GPT Win11 layout on Disk ${diskNum}..." -ForegroundColor Yellow`,
            `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`
          );
        } else if (op.layoutType === 'mbr_legacy') {
          dpCmds = [
            `select disk ${diskNum}`,
            'clean',
            'convert mbr',
            'create partition primary size=500',
            'format quick fs=ntfs label="System"',
            'active',
            assignEfiCmd,
            `create partition primary${winSizeCmd ? ` ${winSizeCmd}` : ''}`,
            'format quick fs=ntfs label="Windows"',
            assignWinCmd
          ];
          psLines.push(
            `Write-Host "${stepTag} Batch MBR Legacy layout on Disk ${diskNum}..." -ForegroundColor Yellow`,
            `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`
          );
        } else {
          dpCmds = [
            `select disk ${diskNum}`,
            'clean',
            'convert gpt',
            `create partition efi size=${efiInt}`,
            'format quick fs=fat32 label="System"',
            assignEfiCmd,
            'create partition msr size=16',
            `create partition primary${winSizeCmd ? ` ${winSizeCmd}` : ''}`,
            'format quick fs=ntfs label="Windows"',
            assignWinCmd
          ];
          psLines.push(
            `Write-Host "${stepTag} Batch Custom GPT layout on Disk ${diskNum}..." -ForegroundColor Yellow`,
            `"${dpCmds.join('`n').replace(/"/g, '`"')}" | diskpart`
          );
        }
        cmdParts.push(`(${dpCmds.map((c) => `echo ${c}`).join(' & ')}) | diskpart`);
        diskpartScripts.push({
          opId: op.id,
          label: `Batch Layout (${op.layoutType}) on Disk ${diskNum}`,
          disk: diskNum,
          opType: op.type,
          commands: dpCmds
        });
        break;
      }
    }

    currentDisks = applyPendingOpsToDisks(currentDisks, [op], true);
  });

  psLines.push('Write-Host "=== ALL PENDING OPERATIONS APPLIED ===" -ForegroundColor Green');

  return {
    ps: psLines.join('\n'),
    cmd: cmdParts.join(' && '),
    summaryLines,
    diskpartScripts
  };
}
