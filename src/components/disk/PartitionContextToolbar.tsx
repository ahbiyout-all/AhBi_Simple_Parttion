import React from 'react';
import {
  Activity,
  Edit3,
  Eraser,
  FolderOpen,
  HardDrive,
  Layers,
  MousePointerClick,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import type { PreviewDiskInfo, PreviewPartitionInfo } from '@/services/partitionPendingEngine';

export type PartitionSelection =
  | { kind: 'disk'; disk: number }
  | { kind: 'partition'; disk: number; part: number; letter?: string | null }
  | { kind: 'unallocated'; disk: number; offset: number; sizeBytes: number };

interface PartitionContextToolbarProps {
  selection: PartitionSelection | null;
  disks: PreviewDiskInfo[];
  lang: 'KO' | 'EN';
  isLight?: boolean;
  onClearSelection: () => void;
  // Partition actions
  onOpenExplorer: (target: { disk: number; part: number; letter?: string | null }) => void;
  onResizePartition: (target: { disk: number; part: number; letter?: string | null }) => void;
  onFormatPartition: (target: { disk: number; part: number; letter?: string | null }) => void;
  onChangeLetter: (target: { disk: number; part: number; letter?: string | null }) => void;
  onRenameVolume: (target: { disk: number; part: number; letter?: string | null }) => void;
  onDeletePartition: (target: { disk: number; part: number; letter?: string | null }) => void;
  onMarkActive: (target: { disk: number; part: number }, active: boolean) => void;
  onCheckDisk: (target: { disk: number; part: number; letter?: string | null }) => void;
  onOptimizeDrive: (target: { disk: number; part: number; letter?: string | null }) => void;
  onCaptureWim: (useVss: boolean, target: { disk: number; part: number; letter?: string | null }) => void;
  onApplyWim: (target: { disk: number; part: number; letter?: string | null }) => void;
  // Unallocated / Disk actions
  onCreatePartition: (disk: number, targetOffset?: number) => void;
  onBatchLayout: (disk: number) => void;
  onInitializeDisk: (disk: number, style: 'GPT' | 'MBR') => void;
  onConvertDisk: (disk: number, style: 'GPT' | 'MBR') => void;
  onToggleOnline: (disk: number, isOffline: boolean) => void;
  onCleanDisk: (disk: number) => void;
  onSmartDiagnostic: (disk: number) => void;
}

const fmtGB = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0.0 GB';
  const gb = bytes / (1024 ** 3);
  return gb >= 1000 ? `${(gb / 1024).toFixed(2)} TB` : `${gb.toFixed(1)} GB`;
};

export const PartitionContextToolbar: React.FC<PartitionContextToolbarProps> = ({
  selection,
  disks,
  lang,
  isLight = false,
  onClearSelection,
  onOpenExplorer,
  onResizePartition,
  onFormatPartition,
  onChangeLetter,
  onRenameVolume,
  onDeletePartition,
  onMarkActive,
  onCheckDisk,
  onOptimizeDrive,
  onCaptureWim,
  onApplyWim,
  onCreatePartition,
  onBatchLayout,
  onInitializeDisk,
  onConvertDisk,
  onToggleOnline,
  onCleanDisk,
  onSmartDiagnostic
}) => {
  const btnBase = isLight
    ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    : 'bg-slate-900/70 border-white/10 text-slate-200 hover:bg-slate-800 hover:text-white';

  const primaryBtn =
    'bg-indigo-600 hover:bg-indigo-500 border-indigo-500 text-white';

  const dangerBtn = isLight
    ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-600 hover:text-white'
    : 'bg-rose-500/10 border-rose-500/25 text-rose-300 hover:bg-rose-600 hover:text-white';

  if (!selection) {
    return (
      <div
        className={`rounded-2xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isLight
            ? 'bg-slate-50 border-slate-200 text-slate-600'
            : 'bg-slate-900/40 border-white/10 text-slate-400'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
              isLight
                ? 'bg-white border-slate-200 text-indigo-600'
                : 'bg-slate-800 border-white/10 text-indigo-400'
            }`}
          >
            <MousePointerClick className="w-4 h-4" />
          </div>
          <div>
            <p
              className={`text-xs font-bold ${
                isLight ? 'text-slate-800' : 'text-slate-200'
              }`}
            >
              {lang === 'KO'
                ? '상단 디스크 맵에서 디스크 헤더, 파티션 또는 미할당 공간을 선택하세요'
                : 'Select a disk header, partition slice, or unallocated space above'}
            </p>
            <p className="text-[11px] text-slate-500">
              {lang === 'KO'
                ? '선택한 대상에 따라 크기 조절, 포맷, 문자 변경, 새 파티션 생성 등 맞춤 작업 도구 모음이 활성화됩니다.'
                : 'Contextual resize, format, drive letter, split, and imaging actions appear immediately for your selection.'}
            </p>
          </div>
        </div>
        {disks.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onBatchLayout(disks[0].Number)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <Layers className="w-3.5 h-3.5 text-purple-500" />
              <span>{lang === 'KO' ? '일괄 레이아웃' : 'Batch Layout'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSmartDiagnostic(disks[0].Number)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              <span>SMART</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  const disk = disks.find((d) => d.Number === selection.disk);
  if (!disk) return null;

  // 1. Unallocated Space Selected
  if (selection.kind === 'unallocated') {
    const freeMB = Math.floor(selection.sizeBytes / (1024 * 1024));
    return (
      <div
        className={`rounded-2xl border px-4 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          isLight
            ? 'bg-emerald-50/70 border-emerald-200 text-slate-900'
            : 'bg-slate-900/60 border-emerald-500/25 text-slate-100'
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Plus className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-black tracking-tight">
                {lang === 'KO'
                  ? `Disk ${disk.Number} · 미할당 공간`
                  : `Disk ${disk.Number} · Unallocated Space`}
              </span>
              <span className="text-xs font-mono font-bold tabular-nums text-emerald-500">
                {fmtGB(selection.sizeBytes)} ({freeMB.toLocaleString()} MB)
              </span>
            </div>
            <p
              className={`text-[11px] font-mono mt-0.5 ${
                isLight ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              {disk.FriendlyName} · {disk.PartitionStyle} · Offset{' '}
              {(selection.offset / (1024 * 1024)).toFixed(0)} MB
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onCreatePartition(disk.Number, selection.offset)}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${primaryBtn}`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '새 단순 볼륨 만들기' : 'Create Simple Volume'}</span>
          </button>
          <button
            type="button"
            onClick={() => onBatchLayout(disk.Number)}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Layers className="w-3.5 h-3.5 text-purple-500" />
            <span>{lang === 'KO' ? '디스크 일괄 구성' : 'Batch Layout'}</span>
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            title={lang === 'KO' ? '선택 해제' : 'Clear Selection'}
            className={`p-2 rounded-xl border transition-colors ${btnBase}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // 2. Physical Disk Header Selected
  if (selection.kind === 'disk') {
    const isOffline = disk.OperationalStatus?.toLowerCase().includes('offline');
    return (
      <div
        className={`rounded-2xl border px-4 py-4 space-y-3 ${
          isLight
            ? 'bg-slate-50 border-slate-300 text-slate-900'
            : 'bg-slate-900/60 border-indigo-500/25 text-slate-100'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                disk.IsSystemDisk
                  ? 'bg-emerald-600 text-white'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-black tracking-tight truncate">
                  Disk {disk.Number} · {disk.FriendlyName}
                </h4>
                <span className="text-xs font-mono font-bold tabular-nums text-indigo-500">
                  {fmtGB(disk.Size)}
                </span>
              </div>
              <p
                className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                  isLight ? 'text-slate-600' : 'text-slate-400'
                }`}
              >
                {disk.BusType} · {disk.MediaType} · {disk.PartitionStyle} ·{' '}
                {disk.OperationalStatus} · SN {disk.SerialNumber || 'N/A'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClearSelection}
            className={`self-start lg:self-auto px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition-colors ${btnBase}`}
          >
            <X className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '선택 해제' : 'Deselect'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-500/15">
          <button
            type="button"
            onClick={() => onCreatePartition(disk.Number)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${primaryBtn}`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '새 파티션' : 'New Partition'}</span>
          </button>
          <button
            type="button"
            onClick={() => onBatchLayout(disk.Number)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Layers className="w-3.5 h-3.5 text-purple-500" />
            <span>{lang === 'KO' ? '일괄 파티션 구성' : 'Batch Layout'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onConvertDisk(disk.Number, disk.PartitionStyle === 'GPT' ? 'MBR' : 'GPT')
            }
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
            <span>
              {disk.PartitionStyle === 'GPT'
                ? lang === 'KO'
                  ? 'MBR 변환'
                  : 'Convert to MBR'
                : lang === 'KO'
                ? 'GPT 변환'
                : 'Convert to GPT'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onInitializeDisk(disk.Number, 'GPT')}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            <span>{lang === 'KO' ? 'GPT 초기화' : 'Init GPT'}</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleOnline(disk.Number, !isOffline)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Activity className="w-3.5 h-3.5 text-emerald-500" />
            <span>
              {isOffline
                ? lang === 'KO'
                  ? '온라인 전환'
                  : 'Set Online'
                : lang === 'KO'
                ? '오프라인 전환'
                : 'Set Offline'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSmartDiagnostic(disk.Number)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Search className="w-3.5 h-3.5 text-emerald-500" />
            <span>S.M.A.R.T.</span>
          </button>
          <button
            type="button"
            onClick={() => onCleanDisk(disk.Number)}
            disabled={disk.IsSystemDisk}
            title={
              disk.IsSystemDisk
                ? lang === 'KO'
                  ? '시스템 OS 디스크는 Clean할 수 없습니다'
                  : 'System OS disk cannot be cleaned'
                : undefined
            }
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${dangerBtn}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{lang === 'KO' ? '디스크 초기화(Clean)' : 'Clean Disk'}</span>
          </button>
        </div>
      </div>
    );
  }

  // 3. Partition Slice Selected
  const part: PreviewPartitionInfo | undefined = disk.partitions.find(
    (p) => p.PartitionNumber === selection.part
  );
  if (!part) return null;

  const isMBR = disk.PartitionStyle === 'MBR';
  const letter = part.DriveLetter || part.volume?.DriveLetter || null;
  const label =
    part.volume?.FileSystemLabel ||
    part.Type ||
    `Partition ${part.PartitionNumber}`;
  const fs = part.volume?.FileSystem || (part.Type.includes('EFI') ? 'FAT32' : 'RAW');
  const usagePct =
    part.volume && part.volume.Size > 0
      ? Math.round(((part.volume.Size - part.volume.SizeRemaining) / part.volume.Size) * 100)
      : null;
  const isProtected = part.IsSystem || part.IsBoot;
  const targetPayload = {
    disk: disk.Number,
    part: part.PartitionNumber,
    letter: letter || undefined
  };

  return (
    <div
      className={`rounded-2xl border px-4 py-4 space-y-3 ${
        isLight
          ? 'bg-white border-indigo-200 text-slate-900'
          : 'bg-slate-900/70 border-indigo-500/30 text-slate-100'
      }`}
    >
      {/* Top Info Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${
              letter
                ? 'bg-indigo-600 text-white'
                : isLight
                ? 'bg-slate-200 text-slate-700'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {letter ? `${letter}:` : `#${part.PartitionNumber}`}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-black tracking-tight truncate">
                {label}
              </h4>
              <span
                className={`text-xs font-mono tabular-nums font-bold ${
                  isLight ? 'text-indigo-700' : 'text-indigo-300'
                }`}
              >
                {fmtGB(part.Size)}
              </span>
              {part.pendingStatus && (
                <span
                  className={`text-[10px] font-mono font-black uppercase px-1.5 py-0.5 rounded border ${
                    isLight
                      ? 'bg-amber-100 border-amber-300 text-amber-800'
                      : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                  }`}
                >
                  STAGED · {part.pendingStatus}
                </span>
              )}
            </div>

            <p
              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                isLight ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              Disk {disk.Number} · Part #{part.PartitionNumber} · {part.Type} ·{' '}
              {fs}
              {usagePct !== null &&
                ` · ${lang === 'KO' ? '사용' : 'Used'} ${usagePct}% (${fmtGB(
                  part.volume!.SizeRemaining
                )} ${lang === 'KO' ? '여유' : 'free'})`}
              {isProtected &&
                ` · ${lang === 'KO' ? '시스템/부트 보호됨' : 'System/Boot'}`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClearSelection}
          className={`self-start lg:self-auto px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition-colors ${btnBase}`}
        >
          <X className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '선택 해제' : 'Deselect'}</span>
        </button>
      </div>

      {/* Contextual Action Toolbar */}
      <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-500/15">
        <button
          type="button"
          onClick={() => onResizePartition(targetPayload)}
          className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${primaryBtn}`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '크기 조절 (확장/축소)' : 'Resize / Move'}</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeLetter(targetPayload)}
          className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
        >
          <HardDrive className="w-3.5 h-3.5 text-sky-500" />
          <span>{lang === 'KO' ? '문자/경로 변경' : 'Change Letter'}</span>
        </button>

        {letter && (
          <button
            type="button"
            onClick={() => onRenameVolume(targetPayload)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Edit3 className="w-3.5 h-3.5 text-indigo-500" />
            <span>{lang === 'KO' ? '레이블 변경' : 'Rename'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onFormatPartition(targetPayload)}
          className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
        >
          <Eraser className="w-3.5 h-3.5 text-amber-500" />
          <span>{lang === 'KO' ? '포맷' : 'Format'}</span>
        </button>

        {isMBR && (
          <button
            type="button"
            onClick={() =>
              onMarkActive(
                { disk: disk.Number, part: part.PartitionNumber },
                !part.IsActive
              )
            }
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
          >
            <Shield className="w-3.5 h-3.5 text-emerald-500" />
            <span>
              {part.IsActive
                ? lang === 'KO'
                  ? '활성 해제'
                  : 'Deactivate'
                : lang === 'KO'
                ? '활성 지정'
                : 'Mark Active'}
            </span>
          </button>
        )}

        {letter && (
          <>
            <button
              type="button"
              onClick={() => onCheckDisk(targetPayload)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <Search className="w-3.5 h-3.5 text-emerald-500" />
              <span>Chkdsk</span>
            </button>
            <button
              type="button"
              onClick={() => onOptimizeDrive(targetPayload)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <Sparkles className="w-3.5 h-3.5 text-purple-500" />
              <span>{lang === 'KO' ? '최적화' : 'Optimize'}</span>
            </button>
            <button
              type="button"
              onClick={() => onCaptureWim(true, targetPayload)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <Save className="w-3.5 h-3.5 text-blue-500" />
              <span>{lang === 'KO' ? 'WIM 백업' : 'WIM Backup'}</span>
            </button>
            <button
              type="button"
              onClick={() => onApplyWim(targetPayload)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <Layers className="w-3.5 h-3.5 text-cyan-500" />
              <span>{lang === 'KO' ? 'WIM 복원' : 'Apply WIM'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenExplorer(targetPayload)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${btnBase}`}
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
              <span>{lang === 'KO' ? '탐색기' : 'Explorer'}</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => onDeletePartition(targetPayload)}
          className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ml-auto ${dangerBtn}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{lang === 'KO' ? '삭제' : 'Delete'}</span>
        </button>
      </div>
    </div>
  );
};

export default PartitionContextToolbar;
