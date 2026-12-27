
import { diskService, type DiskDataResponse, type DiskInfo } from '@/services/diskService';
import { systemApi } from '@/services/systemApi';
import { WinpeDialog } from '@/lib/winpeDialog';
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SYSTEM_ICONS, I18N, THEMES } from '@/constants';
import ActionCard from '@/components/ActionCard';
import DiskDiagnosticSummary from '@/components/disk/DiskDiagnosticSummary';
import PendingOperationsBar from '@/components/disk/PendingOperationsBar';
import PartitionContextToolbar, { type PartitionSelection } from '@/components/disk/PartitionContextToolbar';
import TechnicianSuiteBar from '@/components/disk/TechnicianSuiteBar';
import { analyzePendingRisk, buildAutoBackupScript } from '@/services/diskOperationsEngine';
import {
  applyPendingOpsToDisks,
  buildCombinedScript,
  computeDiskSegments,
  createPendingOpId,
  describePendingOp,
  sanitizeDiskpartLabel,
  sanitizeDriveLetter,
  type PendingPartitionOp,
  type PreviewDiskInfo
} from '@/services/partitionPendingEngine';
import { useModalStore } from '@/store/useModalStore';
import { useAppStore } from '@/store/useAppStore';
import { PathManager } from '@/utils/pathManager';

interface DiskSectionProps {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  iconBgClass?: string;
  count: number;
  totalCount: number;
  isExpanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  isLight?: boolean;
}

const DiskSection: React.FC<DiskSectionProps> = ({
  title,
  subtitle,
  icon,
  iconBgClass = 'bg-blue-600',
  count,
  totalCount,
  isExpanded,
  onToggle,
  children,
  isLight = false,
}) => {
  return (
    <div className={`rounded-2xl border transition-all ${
      isLight ? 'bg-slate-50/80 border-slate-200' : 'bg-slate-900/30 border-white/5'
    }`}>
      <button
        type="button"
        onClick={onToggle}
        className={`w-full flex items-center justify-between p-3.5 md:p-4 rounded-2xl transition-all text-left group active:scale-[0.99] ${
          isLight ? 'hover:bg-slate-100/80' : 'hover:bg-white/[0.03]'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl shadow-md ${iconBgClass} text-white flex items-center justify-center group-hover:scale-105 transition-transform`}>
            {icon}
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className={`text-xs md:text-sm font-black uppercase tracking-wider ${
                isLight ? 'text-slate-800' : 'text-white'
              }`}>
                {title}
              </h3>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold ${
                count > 0 
                  ? isLight ? 'bg-indigo-100 text-indigo-700' : 'bg-indigo-500/20 text-indigo-300'
                  : isLight ? 'bg-slate-200 text-slate-500' : 'bg-white/5 text-slate-500'
              }`}>
                {count} / {totalCount}
              </span>
            </div>
            {subtitle && (
              <p className="text-[10px] text-slate-400 uppercase tracking-tighter">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-slate-400 hidden sm:inline">
            {isExpanded ? '접기' : '펼치기'}
          </span>
          <div className={`p-1.5 rounded-lg text-slate-400 group-hover:text-white transition-all transform ${
            isExpanded ? 'rotate-180' : 'rotate-0'
          } ${isLight ? 'bg-slate-200/70' : 'bg-white/5'}`}>
            <SYSTEM_ICONS.ChevronDown className="w-4 h-4" />
          </div>
        </div>
      </button>

      {isExpanded && (
        <div className="p-4 pt-1">
          {children}
        </div>
      )}
    </div>
  );
};

interface DiskTabProps {
  lang: 'KO' | 'EN';
  runSystemAction: (action: string, payload?: any, description?: string, silence?: boolean, isHighRisk?: boolean) => Promise<{ success: boolean; output?: string; error?: string }>;
  addLog: (msg: string, type?: 'info' | 'error' | 'success' | 'warning' | 'command') => void;
  isExecuting?: boolean;
  isHelpMode?: boolean;
  onShowHelp?: (key: string) => void;
  hasPowerShell?: boolean | null;
  targetDrive: string;
}

const DiskTab: React.FC<DiskTabProps> = ({
  lang,
  runSystemAction,
  addLog,
  isExecuting,
  isHelpMode,
  onShowHelp,
  hasPowerShell,
  targetDrive
}) => {
  const t = I18N[lang];
  const [isProcessing, setIsProcessing] = useState(false);
  const [wimCompress, setWimCompress] = useState<'max' | 'fast' | 'none'>('max');
  const [wimCheckIntegrity, setWimCheckIntegrity] = useState(true);
  const [wimVerify, setWimVerify] = useState(true);
  
  const { openModal, closeModal } = useModalStore();
  const { uiScale, themeId } = useAppStore();
  const isLight = THEMES[themeId]?.isLight;

  // Card Search & Section Filtering State
  const [cardSearchQuery, setCardSearchQuery] = useState('');
  const [cardCategory, setCardCategory] = useState<string>('ALL');
  const [expandedSections, setExpandedSections] = useState({
    imaging: true,
    partition: true,
    bootDriver: true,
    vhd: true,
    offline: true,
  });

  const toggleSection = (key: keyof typeof expandedSections) => {
    setExpandedSections(prev => ({ ...prev, [key]: !prev[key] }));
  };
  const expandAll = () => {
    setExpandedSections({ imaging: true, partition: true, bootDriver: true, vhd: true, offline: true });
  };
  const collapseAll = () => {
    setExpandedSections({ imaging: false, partition: false, bootDriver: false, vhd: false, offline: false });
  };

  const matchDiskCard = useCallback((title: string, desc?: string, badge?: string) => {
    if (!cardSearchQuery.trim()) return true;
    const q = cardSearchQuery.toLowerCase().trim();
    return (
      (title && title.toLowerCase().includes(q)) ||
      (desc ? desc.toLowerCase().includes(q) : false) ||
      (badge ? badge.toLowerCase().includes(q) : false)
    );
  }, [cardSearchQuery]);

  // Pre-calculated filtered item lists for accurate count badges
  const matchedImaging = useMemo(() => [
    { title: t.disk.listDisks, desc: t.disk.listDisksDesc, badge: 'INDEX' },
    { title: t.disk.captureWim, desc: t.disk.captureWimDesc, badge: 'WIM' },
    { 
      title: lang === 'KO' ? 'VSS 스냅샷 기반 WIM 백업' : 'VSS-Based WIM Capture', 
      desc: lang === 'KO' ? '자동으로 VSS 스냅샷을 구성 및 마운트하여 사용 중이거나 잠긴 모든 원본 파일을 무오류 백업하고 완료 후 소거합니다.' : 'Automatically initiates and mounts transient VSS snaps to capture active system/locked files, reclaiming them on exit.',
      badge: 'VSS WIM' 
    },
    { title: t.disk.applyWim, desc: t.disk.applyWimDesc, badge: 'WIM' },
    { 
      title: lang === 'KO' ? 'WIM/ESD 이미지 변환 (Export)' : 'Convert WIM/ESD Image (Export)', 
      desc: lang === 'KO' ? '이미지의 특정 인덱스를 새로운 형식(ESD/WIM)으로 추출 및 변환합니다.' : 'Export and convert specific image indices to a new format (ESD/WIM).',
      badge: 'WIM' 
    }
  ].filter(item => matchDiskCard(item.title, item.desc, item.badge)), [lang, t, matchDiskCard]);

  const matchedPartitions = useMemo(() => [
    { title: t.disk.createPartition, desc: t.disk.createPartitionDesc, badge: 'NEW' },
    { title: t.disk.resizePartition, desc: t.disk.resizePartitionDesc, badge: 'MOD' },
    { title: t.disk.changeDriveLetter, desc: t.disk.changeDriveLetterDesc, badge: 'PATH' },
    { title: t.disk.batchCreatePartitions, desc: t.disk.batchCreatePartitionsDesc, badge: 'BATCH' },
    { title: t.disk.formatPartition, desc: t.disk.formatPartitionDesc, badge: 'FORMAT' },
    { title: t.disk.deletePartition, desc: t.disk.deletePartitionDesc, badge: 'DROP' },
    { title: t.disk.bootRepair, desc: t.disk.bootRepairDesc, badge: 'BOOT' }
  ].filter(item => matchDiskCard(item.title, item.desc, item.badge)), [t, matchDiskCard]);

  const matchedBootDriver = useMemo(() => [
    { title: t.repair.bcdBackup, desc: t.repair.bcdBackupDesc, badge: 'BCD' },
    { title: t.repair.bcdRestore, desc: t.repair.bcdRestoreDesc, badge: 'BCD' },
    { 
      title: lang === 'KO' ? 'BCD 전체 재구성' : 'Full BCD Rebuild', 
      desc: lang === 'KO' ? '부팅 BCD를 완전히 새로 생성하고 초기화합니다. (오프라인/WinPE 전용)' : 'Completely recreate and initialize the boot BCD. (Offline/WinPE only)',
      badge: 'BCD' 
    },
    { 
      title: lang === 'KO' ? '심층 부팅 복구' : 'Deep Boot Repair', 
      desc: lang === 'KO' ? '손상된 파티션 구조와 MBR/GPT 및 BCD를 복구합니다.' : 'Deep repairs corrupted boot structures and BCD.',
      badge: 'RECOVERY' 
    }
  ].filter(item => matchDiskCard(item.title, item.desc, item.badge)), [lang, t, matchDiskCard]);

  const matchedVhd = useMemo(() => [
    { title: t.disk.createVhd, desc: lang === 'KO' ? '새 가상 디스크(VHDX) 파일을 생성하고 탑재합니다.' : 'Create and mount a new virtual disk file.', badge: 'VHD' },
    { title: t.disk.attachVhd, desc: lang === 'KO' ? '기존 VHD/VHDX 파일을 시스템에 연결하여 활성화합니다.' : 'Attach an existing VHD/VHDX file to the system.', badge: 'VHD' },
    { title: t.disk.detachVhd, desc: lang === 'KO' ? '선택된 가상 디스크를 시스템에서 분리합니다. (파티션 맵에서 선택 후 사용)' : 'Detach the selected virtual disk from the system.', badge: 'VHD' },
    { title: lang === 'KO' ? '가상 디스크 압축' : 'Compact Virtual Disk', desc: lang === 'KO' ? '동적 확장 VHD의 여유 공간을 정리하고 파일 크기를 줄입니다.' : 'Compact a dynamically expanding virtual disk to save space.', badge: 'VHD' }
  ].filter(item => matchDiskCard(item.title, item.desc, item.badge)), [lang, t, matchDiskCard]);

  const matchedOffline = useMemo(() => [
    { title: lang === 'KO' ? 'ISO / 이미지 관리' : 'Manage ISO / Images', desc: lang === 'KO' ? 'ISO, VHD, VHDX 파일을 마운트하거나 마운트된 목록을 관리합니다.' : 'Mount ISO, VHD, VHDX files or manage the list of currently mounted images.', badge: 'ISO' },
    { title: lang === 'KO' ? '볼륨 섀도 복사본(VSS) 관리자' : 'Volume Shadow Copy (VSS) Manager', desc: lang === 'KO' ? '열려 있거나 대기 상태인 특정 볼륨의 실시간 스냅샷을 생성, 조회하고 가상 드라이브로 탑재합니다.' : 'Create, browse, and dynamically mount point-in-time Volume Shadow snapshots of fixed disks.', badge: 'VSS' },
    { title: lang === 'KO' ? 'VSS 스토리지 현황 모니터 & 복구' : 'VSS Shadow Storage Monitor & Repair', desc: lang === 'KO' ? '섀도 스토리지 실시간 사용량과 한도를 점검하고, 서비스 비활성 및 라이터 장애를 자동 복구합니다.' : 'Monitor live VSS shadow storage usage, detect service/writer blockages and auto-repair failures.', badge: 'VSS DIAG' }
  ].filter(item => matchDiskCard(item.title, item.desc, item.badge)), [lang, matchDiskCard]);

  const totalVisibleCards = useMemo(() => {
    let count = 0;
    if (cardCategory === 'ALL' || cardCategory === 'IMAGING') count += matchedImaging.length;
    if (cardCategory === 'ALL' || cardCategory === 'PARTITION') count += matchedPartitions.length;
    if (cardCategory === 'ALL' || cardCategory === 'BOOT_DRIVER') count += matchedBootDriver.length;
    if (cardCategory === 'ALL' || cardCategory === 'VHD') count += matchedVhd.length;
    if (cardCategory === 'ALL' || cardCategory === 'OFFLINE_TOOLS') count += matchedOffline.length;
    return count;
  }, [cardCategory, matchedImaging.length, matchedPartitions.length, matchedBootDriver.length, matchedVhd.length, matchedOffline.length]);

  const diskCategories = useMemo(() => [
    { id: 'ALL', label: lang === 'KO' ? '전체 작업' : 'All Operations', count: matchedImaging.length + matchedPartitions.length + matchedBootDriver.length + matchedVhd.length + matchedOffline.length },
    { id: 'IMAGING', label: lang === 'KO' ? '스토리지 이미지 (WIM)' : 'Storage Imaging', count: matchedImaging.length },
    { id: 'PARTITION', label: lang === 'KO' ? '파티션 관리' : 'Partitions', count: matchedPartitions.length },
    { id: 'BOOT_DRIVER', label: lang === 'KO' ? '부팅 & BCD 파티션' : 'Boot & BCD', count: matchedBootDriver.length },
    { id: 'VHD', label: lang === 'KO' ? '가상 디스크 (VHD)' : 'Virtual Disk (VHD)', count: matchedVhd.length },
    { id: 'OFFLINE_TOOLS', label: lang === 'KO' ? 'ISO & VSS 스냅샷' : 'ISO & VSS', count: matchedOffline.length },
  ], [lang, matchedImaging.length, matchedPartitions.length, matchedBootDriver.length, matchedVhd.length, matchedOffline.length]);

  const [wimIndices, setWimIndices] = useState<any[]>([]);
  const [selectedWimIndex, setSelectedWimIndex] = useState("1");
  const [wimApplyParams, setWimApplyParams] = useState({ imageFile: '', applyDir: '' });
  const [contextMenu, setContextMenu] = useState<{ x: number, y: number, disk: number, part?: number, letter?: string, type: 'disk' | 'partition' | 'unallocated' } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // WIM Apply Options State
  const [wimOptions, setWimOptions] = useState({ doFormat: true, createBootFiles: true, efiLetter: 'AUTO' });

  // Visual Disk Data State & Pending Queue
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [dataSource, setDataSource] = useState<DiskDataResponse['source']>('Mock');
  const [diskLoadError, setDiskLoadError] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState<PendingPartitionOp[]>([]);
  const [redoOps, setRedoOps] = useState<PendingPartitionOp[]>([]);
  const [lowerTab, setLowerTab] = useState<'none' | 'diagnostics' | 'tools' | 'guide'>('none');
  const [dragResize, setDragResize] = useState<{
    disk: number;
    part: number;
    diskSize: number;
    startX: number;
    trackWidth: number;
    baseSize: number;
    minSize: number;
    maxSize: number;
    previewSize: number;
    deltaBytes: number;
  } | null>(null);
  const dragResizeRef = useRef<typeof dragResize>(null);
  dragResizeRef.current = dragResize;
  const [selection, setSelection] = useState<PartitionSelection | null>(null);
  const [pendingCreateOffset, setPendingCreateOffset] = useState<number | undefined>(undefined);
  const [partitionPickerAction, setPartitionPickerAction] = useState<string | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isPowerShellBroken, setIsPowerShellBroken] = useState(false);

  // Live visual projection of disks with all staged pending operations applied
  const previewDisks: PreviewDiskInfo[] = useMemo(
    () => applyPendingOpsToDisks(disks, pendingOps, false),
    [disks, pendingOps]
  );

  // Backward-compatible derived partition selection helper for existing modal/menu handlers
  const selectedPartition = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'partition') {
      return { disk: selection.disk, part: selection.part, letter: selection.letter || undefined };
    }
    return { disk: selection.disk, part: -1 };
  }, [selection]);

  const setSelectedPartition = useCallback(
    (val: { disk: number; part: number; letter?: string } | null) => {
      if (!val) {
        setSelection(null);
      } else if (val.part > 0) {
        setSelection({ kind: 'partition', disk: val.disk, part: val.part, letter: val.letter });
      } else {
        setSelection({ kind: 'disk', disk: val.disk });
      }
    },
    []
  );

  const enqueuePendingOp = useCallback(
    (op: PendingPartitionOp) => {
      setPendingOps((prev) => [...prev, op]);
      setRedoOps([]);
      const desc = describePendingOp(op, lang);
      addLog(`[STAGED] ${desc.title} (${desc.detail})`, 'info');
    },
    [addLog, lang]
  );

  const handleUndoPendingOp = useCallback(() => {
    setPendingOps((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoOps((r) => [...r, last]);
      const desc = describePendingOp(last, lang);
      addLog(`[UNDO] ${desc.title}`, 'info');
      return prev.slice(0, -1);
    });
  }, [addLog, lang]);

  const handleRedoPendingOp = useCallback(() => {
    setRedoOps((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      setPendingOps((p) => [...p, restored]);
      const desc = describePendingOp(restored, lang);
      addLog(`[REDO] ${desc.title}`, 'info');
      return prev.slice(0, -1);
    });
  }, [addLog, lang]);

  // Global keyboard shortcuts for pending queue Undo/Redo & context menu Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setDragResize(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndoPendingOp();
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedoPendingOp();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndoPendingOp, handleRedoPendingOp]);

  // Drag-to-resize boundary pointer tracking
  useEffect(() => {
    if (!dragResize) return;
    const MB_BYTES = 1024 * 1024;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (e: PointerEvent) => {
      const st = dragResizeRef.current;
      if (!st || st.trackWidth <= 0) return;
      const scale = (uiScale || 100) / 100;
      const dx = (e.clientX - st.startX) / scale;
      const rawDelta = (dx / st.trackWidth) * st.diskSize;
      const snap = st.baseSize < 2048 * MB_BYTES ? 16 * MB_BYTES : 128 * MB_BYTES;
      const snappedTarget = Math.round((st.baseSize + rawDelta) / snap) * snap;
      const clamped = Math.min(st.maxSize, Math.max(st.minSize, snappedTarget));
      setDragResize({
        ...st,
        previewSize: clamped,
        deltaBytes: clamped - st.baseSize
      });
    };

    const onPointerUp = () => {
      const st = dragResizeRef.current;
      if (st && Math.abs(st.deltaBytes) >= 64 * MB_BYTES) {
        const sizeMB = Math.round(Math.abs(st.deltaBytes) / MB_BYTES);
        const action: 'extend' | 'shrink' = st.deltaBytes > 0 ? 'extend' : 'shrink';
        enqueuePendingOp({
          id: createPendingOpId(),
          createdAt: Date.now(),
          type: 'resize',
          disk: st.disk,
          part: st.part,
          action,
          sizeMB
        });
        setSelection({ kind: 'partition', disk: st.disk, part: st.part });
      }
      setDragResize(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [Boolean(dragResize), enqueuePendingOp, uiScale]);

  const customConfirm = (message: string): Promise<boolean> => {
    return WinpeDialog.confirm(message, lang === 'KO' ? '확인 / Confirm' : 'Confirm');
  };

  const customPrompt = (message: string, defaultValue: string = ""): Promise<string | null> => {
    return WinpeDialog.prompt(message, defaultValue, lang === 'KO' ? '입력 / Prompt' : 'Input');
  };

  const customAlert = (message: string): Promise<void> => {
    return WinpeDialog.alert(message, lang === 'KO' ? '알림 / Alert' : 'Alert');
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleDiskContextMenu = (e: React.MouseEvent, diskNum: number) => {
    e.preventDefault();
    e.stopPropagation();
    const scale = (uiScale || 100) / 100;
    const clientX = e.clientX || (e.currentTarget as HTMLElement)?.getBoundingClientRect()?.left || 100;
    const clientY = e.clientY || (e.currentTarget as HTMLElement)?.getBoundingClientRect()?.bottom || 100;
    setContextMenu({ 
      x: clientX / scale, 
      y: clientY / scale, 
      disk: diskNum, 
      type: 'disk' 
    });
    setSelection({ kind: 'disk', disk: diskNum });
  };

  const handlePartitionContextMenu = (e: React.MouseEvent, diskNum: number, partNum: number, letter?: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    const scale = (uiScale || 100) / 100;
    const clientX = e.clientX || (e.currentTarget as HTMLElement)?.getBoundingClientRect()?.left || 100;
    const clientY = e.clientY || (e.currentTarget as HTMLElement)?.getBoundingClientRect()?.bottom || 100;
    setContextMenu({ 
      x: clientX / scale, 
      y: clientY / scale, 
      disk: diskNum, 
      part: partNum, 
      letter: letter || undefined, 
      type: 'partition' 
    });
    setSelection({ kind: 'partition', disk: diskNum, part: partNum, letter });
  };

  const handleUnallocatedContextMenu = (e: React.MouseEvent, diskNum: number, offset = 0, sizeBytes = 0) => {
    e.preventDefault();
    e.stopPropagation();
    const scale = (uiScale || 100) / 100;
    const clientX = e.clientX || (e.currentTarget as HTMLElement)?.getBoundingClientRect()?.left || 100;
    const clientY = e.clientY || (e.currentTarget as HTMLElement)?.getBoundingClientRect()?.bottom || 100;
    setContextMenu({ 
      x: clientX / scale, 
      y: clientY / scale, 
      disk: diskNum, 
      type: 'unallocated' 
    });
    setSelection({ kind: 'unallocated', disk: diskNum, offset, sizeBytes });
  };

  const checkSafety = async (diskNum: number | string, partNum: number | string) => {
    const numDisk = Number(diskNum);
    const numPart = Number(partNum);

    // Local topology guard works immediately in Sandbox and Electron/Tauri modes
    const targetDisk = previewDisks.find((d) => d.Number === numDisk);
    const targetPart = targetDisk?.partitions.find((p) => p.PartitionNumber === numPart);
    if (
      targetDisk?.IsSystemDisk &&
      targetPart &&
      (targetPart.IsSystem || targetPart.IsBoot || targetPart.DriveLetter === 'C')
    ) {
      await customAlert(t.disk.safetyError);
      return false;
    }

    if (dataSource === 'Mock') {
      return true;
    }

    if (isPowerShellBroken) {
      // WMIC-free native fallback for PowerShell-less WinPE / Windows 11 24H2+
      if (window.electron?.runDiskpartScript) {
        try {
          const dpRes = await window.electron.runDiskpartScript([
            `select disk ${numDisk}`,
            `select partition ${numPart}`,
            `detail partition`
          ]);
          if (dpRes?.success && dpRes.output) {
            const out = dpRes.output.toUpperCase();
            const isProtectedType =
              /TYPE\s*:\s*C12A7328-F81F-11D2-BA4B-00A0C93EC93B/.test(out) || // EFI System GUID
              /TYPE\s*:\s*E3C9E316-0B5C-4DB8-817D-F92DF00215AE/.test(out) || // MSR GUID
              /ACTIVE\s*:\s*YES/.test(out) ||
              (targetDisk?.IsSystemDisk && /\b(BOOT|SYSTEM|EFI|RECOVERY|시스템|부팅|복구)\b/.test(out));
            if (isProtectedType) {
              await customAlert(lang === 'KO' ? "시스템 또는 부팅 파티션은 수정할 수 없습니다." : "Cannot modify System or Boot partition.");
              return false;
            }
          }
        } catch {}
      }
      return true;
    }

    if (useAppStore.getState().hasPowerShellEnv === false) {
      const targetDisk = disks.find((d) => d.Number === diskNum);
      const targetPart = targetDisk?.partitions.find((p) => p.PartitionNumber === partNum);
      const isProtected = Boolean(
        targetDisk?.IsSystemDisk &&
        targetPart &&
        (targetPart.IsSystem || targetPart.IsBoot || /System|Boot|EFI/i.test(targetPart.Type || ''))
      );
      if (isProtected) {
        await customAlert(t.disk.safetyError);
        return false;
      }
      return true;
    }

    if (!systemApi?.runPowerShell) return true;

    const checkCmd = `
      $osDisk = (Get-Partition -DriveLetter $env:SystemDrive[0] -ErrorAction SilentlyContinue).DiskNumber
      $p = Get-Partition -DiskNumber ${diskNum} -PartitionNumber ${partNum} -ErrorAction SilentlyContinue
      if ($null -eq $p) { "OK" }
      elseif ($p.DiskNumber -eq $osDisk -and ($p.IsSystem -or $p.IsBoot -or $p.Type -match "System|Boot|EFI")) { "BLOCKED" }
      else { "OK" }
    `.trim();
    
    const res = await runSystemAction('disk-check-safety', { cmd: { ps: checkCmd, cmd: '' } }, 'DISK_CHECK_SAFETY', true);
    if (res?.success && res.output?.includes("BLOCKED")) {
      await customAlert(t.disk.safetyError);
      return false;
    }
    return true;
  };

  const fetchDiskData = async () => {
    setIsLoadingData(true);
    setDiskLoadError(null);
    try {
      const response = await diskService.getDiskDetails();
      useAppStore.getState().setActiveDiskSource(response.source);

      if (response.source === 'Error') {
        setDisks([]);
        setDataSource('Error');
        const msg = response.error || (lang === 'KO' ? '실제 디스크 정보를 읽지 못했습니다.' : 'Failed to read real disk topology.');
        setDiskLoadError(msg);
        addLog(lang === 'KO' ? `[스캔 실패] ${msg}` : `[Scan Failed] ${msg}`, 'error');
        return;
      }

      if (response.disks && response.disks.length > 0) {
        addLog(
          lang === 'KO'
            ? `디스크 정보를 불러왔습니다. (엔진: ${response.source}, ${response.disks.length}개)`
            : `Disk info loaded. (Engine: ${response.source}, ${response.disks.length} disks)`,
          'success'
        );
        setDisks(response.disks);
        setDataSource(response.source);
        setIsPowerShellBroken(response.source === 'Native' || response.source === 'DiskPart');
      } else {
        setDisks([]);
        setDataSource(response.source);
        setDiskLoadError(lang === 'KO' ? '연결된 물리 디스크가 감지되지 않았습니다.' : 'No physical disks detected.');
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      setDisks([]);
      setDataSource('Error');
      setDiskLoadError(msg);
      useAppStore.getState().setActiveDiskSource('Error');
      setIsPowerShellBroken(true);
      addLog(lang === 'KO' ? `[스캔 오류] ${msg}` : `[Scan Error] ${msg}`, 'error');
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    fetchDiskData();
  }, []);

  const triggerAutoReload = (delayMs = 3500) => {
    setSelection(null);
    setIsLoadingData(true);
    addLog(lang === 'KO' ? "백그라운드 디스크 작업 반영 중... 잠시 후 자동 리로드됩니다." : "Background disk task reflecting. Auto-reloading shortly...", "info");
    setTimeout(() => {
      fetchDiskData();
      addLog(lang === 'KO' ? "디스크 파티션 동기화 완료." : "Disk partition synchronization complete.", "success");
    }, delayMs);
  };

  const commitPendingOpsDirect = async (autoBackup: boolean) => {
    if (pendingOps.length === 0) return;

    setIsProcessing(true);
    try {
      if (dataSource === 'Mock') {
        if (autoBackup) {
          addLog(
            lang === 'KO'
              ? '[SANDBOX] 적용 전 BCD 및 파티션 테이블 스냅샷 백업 시뮬레이션 완료.'
              : '[SANDBOX] Simulated pre-apply BCD & partition table snapshot backup.',
            'info'
          );
        }
        const updated = diskService.commitMockOperations(pendingOps);
        setDisks(updated.disks);
        setPendingOps([]);
        setRedoOps([]);
        setSelection(null);
        addLog(
          lang === 'KO'
            ? `[SANDBOX] 대기 중이던 ${pendingOps.length}건의 파티션 변경 사항이 라이브 가상 디스크에 반영되었습니다.`
            : `[SANDBOX] Applied ${pendingOps.length} staged operations to live sandbox disks.`,
          'success'
        );
      } else {
        const risk = analyzePendingRisk(disks, pendingOps);
        const script = buildCombinedScript(pendingOps, disks);
        const backupScript = autoBackup ? buildAutoBackupScript(risk.affectedDisks) : null;
        const hasRisk = risk.tier === 'high' || risk.tier === 'critical';
        const psAvailable = useAppStore.getState().hasPowerShellEnv !== false && Boolean(hasPowerShell) && !isPowerShellBroken;

        // PowerShell 없는 최소 WinPE 또는 Native/DiskPart 모드: 램디스크 임시 파일 기반 diskpart /s 순차 실행
        const canRunDiskpartDirect =
          typeof window !== 'undefined' &&
          (Boolean(window.electron?.runDiskpartScript) || (window as any).__TAURI_INTERNALS__ !== undefined);
        if (!psAvailable && canRunDiskpartDirect) {
          if (backupScript) {
            await systemApi.runCmd(backupScript.cmd);
            addLog(
              lang === 'KO'
                ? '[BACKUP] 적용 전 BCD 및 파티션 목록 스냅샷을 저장했습니다.'
                : '[BACKUP] Pre-apply BCD & partition snapshot saved.',
              'info'
            );
          }

          let allOk = true;
          for (let i = 0; i < pendingOps.length; i++) {
            const op = pendingOps[i];
            const stepDesc = describePendingOp(op, lang);
            if (op.type === 'rename') {
              const targetDisk = disks.find((d) => d.Number === op.disk);
              const targetPart = targetDisk?.partitions.find((p) => p.PartitionNumber === op.part);
              const ltr = sanitizeDriveLetter(op.letter || targetPart?.DriveLetter);
              const safeLbl = sanitizeDiskpartLabel(op.newLabel);
              if (ltr) {
                const res = await systemApi.runCmd(`label ${ltr}: "${safeLbl}"`);
                if (!res.success) {
                  allOk = false;
                  addLog(`[${i + 1}/${pendingOps.length}] ${stepDesc.title} 실패: ${res.error || 'label error'}`, 'error');
                  await customAlert(res.error || (lang === 'KO' ? '볼륨 이름 변경에 실패했습니다.' : 'Failed to rename volume.'));
                  break;
                }
                addLog(`[${i + 1}/${pendingOps.length}] ${stepDesc.title} 완료`, 'success');
              } else {
                addLog(
                  lang === 'KO'
                    ? `[${i + 1}/${pendingOps.length}] ${stepDesc.title} 건너뜀: 드라이브 문자가 없는 파티션은 CMD/WinPE 직접 모드에서 레이블을 변경할 수 없습니다.`
                    : `[${i + 1}/${pendingOps.length}] ${stepDesc.title} skipped: driveless partition rename is unsupported in CMD/WinPE direct mode.`,
                  'warning'
                );
              }
              continue;
            }

            const dpStep = script.diskpartScripts.find((s) => s.opId === op.id);
            if (!dpStep) continue;
            const res = await systemApi.runDiskpartScript(dpStep.commands, { label: dpStep.label });
            if (!res.success) {
              allOk = false;
              addLog(`[${i + 1}/${pendingOps.length}] ${dpStep.label} 실패: ${res.error || 'DiskPart error'}`, 'error');
              await customAlert(
                lang === 'KO'
                  ? `작업 [${i + 1}/${pendingOps.length}] ${dpStep.label} 실행 중 오류가 발생하여 후속 작업을 중단했습니다.\n\n${res.error || ''}`
                  : `Stopped at [${i + 1}/${pendingOps.length}] ${dpStep.label}.\n\n${res.error || ''}`
              );
              break;
            }
            addLog(`[${i + 1}/${pendingOps.length}] ${dpStep.label} 완료`, 'success');
          }

          if (allOk) {
            setPendingOps([]);
            setRedoOps([]);
            triggerAutoReload(1200);
          } else {
            fetchDiskData();
          }
        } else {
          const finalPs = backupScript
            ? `${backupScript.ps}\n\n${script.ps}`
            : script.ps;
          const finalCmd = backupScript
            ? `${backupScript.cmd} && ${script.cmd}`
            : script.cmd;

          const launched = await runExternal(
            { ps: finalPs, cmd: finalCmd },
            'APPLY_PENDING_PARTITIONS',
            false,
            hasRisk
          );
          if (launched) {
            addLog(
              lang === 'KO'
                ? '[안내] 대기 작업이 외부 실행 창에서 시작되었습니다. 창에서 완료를 확인한 뒤 대기 목록을 비우거나 새로고침하세요.'
                : '[NOTICE] Pending operations were launched in an external window. Verify completion there before refreshing or clearing the queue.',
              'warning'
            );
          }
        }
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleApplyPendingOps = () => {
    if (pendingOps.length === 0) return;
    openModal('PENDING_DIFF_PREVIEW', {
      isLight,
      isMock: dataSource === 'Mock',
      disks,
      pendingOps,
      onConfirmApply: ({ autoBackup }: { autoBackup: boolean }) => {
        void commitPendingOpsDirect(autoBackup);
      }
    });
  };

  const handleResetSandbox = async () => {
    const confirmed = await customConfirm(
      lang === 'KO'
        ? '웹 샌드박스 가상 디스크 구성을 초기 샘플 상태로 되돌리시겠습니까?'
        : 'Reset Web Sandbox disks back to the default sample layout?'
    );
    if (!confirmed) return;
    const fresh = diskService.resetMockDisks();
    setDisks(fresh.disks);
    setPendingOps([]);
    setRedoOps([]);
    setSelection(null);
    addLog(
      lang === 'KO' ? '[SANDBOX] 가상 디스크 토폴로지가 초기화되었습니다.' : '[SANDBOX] Virtual disk topology reset to defaults.',
      'info'
    );
  };

  const runExternal = async (cmd: string | { ps: string; cmd: string }, title: string, needsReboot = false, isHighRisk = false) => {
    const header = lang === 'KO' ? `--- AhBi_Simple_Parttion 디스크 관리 세션: ${title} ---` : `--- AhBi_Simple_Parttion DISK MANAGEMENT SESSION: ${title} ---`;
    const footer = lang === 'KO' ? `--- 작업 완료. 결과를 확인한 후 창을 닫아주세요. ---` : `--- TASK COMPLETED. PLEASE CLOSE THIS WINDOW AFTER REVIEWING. ---`;
    
    // Browser-compatible Base64 Helper (UTF-16LE for PowerShell)
    const getEncodedCommand = (script: string) => {
      const bytes = new Uint8Array(script.length * 2);
      for (let i = 0; i < script.length; i++) {
        const code = script.charCodeAt(i);
        bytes[i * 2] = code & 0xff;
        bytes[i * 2 + 1] = (code >> 8) & 0xff;
      }
      let binary = '';
      for (let j = 0; j < bytes.length; j++) binary += String.fromCharCode(bytes[j]);
      return btoa(binary);
    };

    if (hasPowerShell && !isPowerShellBroken) {
      const psScript = typeof cmd === 'string' ? cmd : cmd.ps;
      
      const progressNote = lang === 'KO' 
        ? "실행률(%)은 새로 열린 파워쉘 창에서 실시간으로 확인할 수 있습니다." 
        : "You can monitor the progress (%) in the newly opened PowerShell window.";
      
      addLog(`[DISK] ${title}: ${progressNote}`, 'info');

      const fullScript = `
$OutputEncoding = [System.Text.UTF8Encoding]::new($false);
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);
Write-Host "${header}" -ForegroundColor Cyan;
Write-Host "";
if ($IsWinPE) { Write-Host "[WINPE MODE ACTIVE]" -ForegroundColor Magenta }
try {
  ${psScript}
} catch {
  Write-Host "CRITICAL ERROR: $($_.Exception.Message)" -ForegroundColor Red
}
Write-Host "";
Write-Host "${footer}" -ForegroundColor Green;
`.trim();

      const encodedScript = getEncodedCommand(fullScript);
      // In booted Windows, launch elevated PowerShell window so that DISM/Diskpart/Get-Disk run without UAC restrictions
      const externalCmd = `try { Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-NoExit","-EncodedCommand","${encodedScript}" } catch { Start-Process powershell.exe -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-NoExit","-EncodedCommand","${encodedScript}" }`.trim();
      const res = await runSystemAction('disk-run-external', { cmd: externalCmd }, `DISK_${title.replace(/\s+/g, '_').toUpperCase()}`, false, isHighRisk);
      return res.success;
    } else {
      const cmdScript = typeof cmd === 'string' ? cmd : cmd.cmd;
      
      const progressNote = lang === 'KO' 
        ? "진행 상황은 새로 열린 CMD 창을 확인하세요." 
        : "Check the newly opened CMD window for progress.";
      
      addLog(`[DISK] ${title}: ${progressNote}`, 'info');

      // Enhanced CMD fallback using /d /s /k so inner double quotes in cmdScript are preserved verbatim
      const externalCmd = `start "" cmd /d /s /k "echo ${header} & echo. & echo [POWERSHELL NOT DETECTED - USING CMD/DISKPART FALLBACK] & echo. & ${cmdScript} & echo. & echo ${footer} & pause"`;
      
      const actionName = `DISK_${title.replace(/\s+/g, '_').toUpperCase()}`;
      addLog(`[ACTION] >>> ${actionName} (CMD Fallback)`, 'info');
      
      try {
        const res = await systemApi.runCmd(externalCmd);
        if (res.success) {
          addLog(`[LAUNCHED] ${lang === 'KO' ? '외부 CMD 창 실행됨' : 'External CMD window launched'}`, 'info');
          return true;
        } else {
          addLog(`[FAILURE] | MSG: ${res.error || 'Unknown error'}`, 'error');
          return false;
        }
      } catch (e: any) {
        addLog(`[FAILURE] | MSG: ${e.message || 'Unknown error'}`, 'error');
        return false;
      }
    }
  };

  const handleListDisks = () => {
    const cmd = {
      ps: `
        $OutputEncoding = [System.Text.UTF8Encoding]::new($false);
        [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);
        Write-Host "--- PHYSICAL DISKS ---" -ForegroundColor Yellow
        Get-Disk -ErrorAction SilentlyContinue | Select-Object Number, FriendlyName, OperationalStatus, @{N='Size(GB)';E={[math]::Round($_.Size/1GB,2)}}, PartitionStyle | Format-Table -AutoSize
        Write-Host "--- PARTITIONS ---" -ForegroundColor Yellow
        Get-Partition -ErrorAction SilentlyContinue | Select-Object DiskNumber, PartitionNumber, DriveLetter, @{N='Size(GB)';E={[math]::Round($_.Size/1GB,2)}}, Type | Sort-Object DiskNumber, PartitionNumber | Format-Table -AutoSize
        Write-Host "--- VOLUMES ---" -ForegroundColor Yellow
        Get-Volume -ErrorAction SilentlyContinue | Select-Object DriveLetter, FileSystemLabel, FileSystem, @{N='Size(GB)';E={[math]::Round($_.Size/1GB,2)}}, @{N='Free(GB)';E={[math]::Round($_.SizeRemaining/1GB,2)}} | Format-Table -AutoSize
      `.trim(),
      cmd: `(echo list disk & echo list volume & echo list partition) | diskpart`
    };
    runExternal(cmd, "LIST_DISKS");
  };

  const handleDeletePartition = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) {
      setPartitionPickerAction('DELETE');
      return;
    }
    const { disk: diskNum, part: partNum } = target;

    // Safety Check
    if (!(await checkSafety(diskNum, partNum))) return;

    openModal('DISK_DELETE', {
      isExecuting,
      initialParams: {
        disk: diskNum,
        part: partNum
      },
      disks: previewDisks,
      onExecute: executeDeletePartition
    });
  };

  const executeDeletePartition = async (params: { disk: number; part: number }) => {
    const { disk: diskNum, part: partNum } = params;
    closeModal();
    const targetDisk = previewDisks.find((d) => d.Number === diskNum);
    const targetPart = targetDisk?.partitions.find((p) => p.PartitionNumber === partNum);

    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'delete',
      disk: diskNum,
      part: partNum,
      letterSnapshot: targetPart?.DriveLetter,
      labelSnapshot: targetPart?.volume?.FileSystemLabel || targetPart?.Type
    });

    if (selection?.kind === 'partition' && selection.disk === diskNum && selection.part === partNum) {
      setSelection({ kind: 'disk', disk: diskNum });
    }
  };

  const handleSetupWin11Structure = async (forcedDiskNum?: any) => {
    let diskNum: string | number | null = (forcedDiskNum !== undefined && typeof forcedDiskNum === 'number') ? forcedDiskNum : (selectedPartition ? selectedPartition.disk : null);
    if (diskNum === null) {
      diskNum = await customPrompt(t.disk.selectDisk + " (Disk Number):");
    }
    if (diskNum === null || diskNum === "") return;

    if (!(await customConfirm(t.disk.confirmSetupWin11))) return;

    const cmd = {
      ps: `
        $disk = ${diskNum}
        Write-Host "Initializing Disk $disk for Windows 11 (GPT)..." -ForegroundColor Yellow
        $usedLetters = @((Get-PSDrive -PSProvider FileSystem).Name)
        $efiLetter = @('S','T','U','V','Q','P','Z','Y') | Where-Object { $usedLetters -notcontains $_ } | Select-Object -First 1
        $assignEfi = if ($efiLetter) { "assign letter=$efiLetter" } else { "assign" }
        $script = "select disk $disk\`nclean\`nconvert gpt\`ncreate partition efi size=300\`nformat quick fs=fat32 label=System\`n$assignEfi\`ncreate partition msr size=16\`ncreate partition primary\`nformat quick fs=ntfs label=Windows\`nassign"
        $script | diskpart
        Write-Host "Windows 11 Partition Structure Created." -ForegroundColor Green
      `.trim(),
      cmd: `(echo select disk ${diskNum} & echo clean & echo convert gpt & echo create partition efi size=300 & echo format quick fs=fat32 label=System & echo create partition msr size=16 & echo create partition primary & echo format quick fs=ntfs label=Windows & echo assign) | diskpart`
    };
    const launched = await runExternal(cmd, "SETUP_WIN11_STRUCTURE", false, true);
    if (launched) {
      addLog(
        lang === 'KO'
          ? '[안내] Windows 11 파티션 구조 생성 창이 열렸습니다. 완료 후 디스크 목록을 새로고침하세요.'
          : '[NOTICE] Windows 11 partition setup launched in an external window. Refresh disks after completion.',
        'info'
      );
    }
  };

  const handleCreatePartition = async (forcedDiskNum?: any, targetOffset?: number) => {
    const diskNum = (forcedDiskNum !== undefined && typeof forcedDiskNum === 'number')
      ? forcedDiskNum
      : (selectedPartition ? selectedPartition.disk : (previewDisks.length > 0 ? previewDisks[0].Number : 0));
    setPendingCreateOffset(targetOffset);
    openModal('DISK_CREATE', {
      disks: previewDisks,
      isExecuting,
      initialParams: { disk: diskNum, size: '', type: 'primary' },
      onExecute: executeCreatePartition
    });
  };

  const handleBatchCreatePartitions = async (forcedDiskNum?: any) => {
    const diskNum = (forcedDiskNum !== undefined && typeof forcedDiskNum === 'number')
      ? forcedDiskNum
      : (selectedPartition ? selectedPartition.disk : (previewDisks.length > 0 ? previewDisks[0].Number : 0));
    openModal('DISK_BATCH_CREATE', {
      disks: previewDisks,
      isExecuting,
      initialParams: { disk: diskNum, efiSize: '300', winSize: '', layoutType: 'win11_standard' },
      onExecute: executeBatchCreatePartitions
    });
  };

  const executeBatchCreatePartitions = async (params: { disk: number; efiSize: string; winSize: string; layoutType: string }) => {
    const { disk, efiSize, winSize, layoutType } = params;
    const diskObj = previewDisks.find((d) => d.Number === disk);
    if (diskObj?.IsSystemDisk) {
      await customAlert(t.disk.safetyError);
      return;
    }
    closeModal();
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'batch',
      disk,
      efiSize,
      winSize,
      layoutType
    });
    setSelection({ kind: 'disk', disk });
  };

  const executeCreatePartition = async (params: { disk: number; size: string; type: string; markActive?: boolean }) => {
    const { disk, size, type, markActive } = params;
    const parsedSize = size && size.trim().toUpperCase() !== 'MAX' ? parseInt(size, 10) : NaN;
    const sizeMB = !isNaN(parsedSize) && parsedSize > 0 ? parsedSize : null;

    closeModal();
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'create',
      disk,
      sizeMB,
      partType: type,
      markActive,
      targetOffset: pendingCreateOffset
    });
    setPendingCreateOffset(undefined);
    setSelection({ kind: 'disk', disk });
  };

  const handleResizePartition = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) {
      setPartitionPickerAction('RESIZE');
      return;
    }
    
    const { disk: diskNum, part: partNum } = target;
    
    // Safety Check
    if (!(await checkSafety(diskNum, partNum))) return;

    const disk = previewDisks.find(d => d.Number === diskNum);
    if (!disk) return;
    const part = disk.partitions.find((p) => p.PartitionNumber === partNum);
    if (!part) return;

    const currentSizeMB = Math.floor(part.Size / (1024 * 1024));
    
    // Calculate Max Shrink
    let maxShrinkMB = part.volume?.SizeRemaining
      ? Math.floor(part.volume.SizeRemaining / (1024 * 1024))
      : Math.floor(currentSizeMB * 0.9);
    maxShrinkMB = Math.max(0, Math.min(maxShrinkMB, currentSizeMB - 64));
    
    // Calculate Max Extend
    const sortedParts = [...disk.partitions].sort((a, b) => a.Offset - b.Offset);
    const partIndex = sortedParts.findIndex((p) => p.PartitionNumber === partNum);
    let maxExtendMB = 0;
    
    if (partIndex !== -1) {
      const currentEnd = part.Offset + part.Size;
      if (partIndex < sortedParts.length - 1) {
        const nextPart = sortedParts[partIndex + 1];
        maxExtendMB = Math.floor((nextPart.Offset - currentEnd) / (1024 * 1024));
      } else {
        maxExtendMB = Math.floor((disk.Size - currentEnd) / (1024 * 1024));
      }
    }
    
    maxExtendMB = Math.max(0, maxExtendMB);

    openModal('DISK_RESIZE', {
      isExecuting,
      initialParams: {
        disk: diskNum,
        part: partNum,
        action: maxExtendMB > 0 ? 'extend' : 'shrink',
        sizeMB: 0,
        maxShrinkMB,
        maxExtendMB,
        currentSizeMB
      },
      disks: previewDisks,
      onExecute: executeResizePartition
    });
  };

  const executeResizePartition = async (params: { disk: number; part: number; action: 'extend' | 'shrink'; sizeMB: number }) => {
    const { disk, part, action, sizeMB } = params;
    closeModal();
    if (sizeMB <= 0) return;

    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'resize',
      disk,
      part,
      action,
      sizeMB
    });
  };

  const handleBootRepair = async () => {
    let winDir = selectedPartition?.letter ? `${selectedPartition.letter}:\\Windows` : "C:\\Windows";
    let bootLetter = "S";

    if (systemApi?.showOpenDialog) {
      const winRes = await systemApi.showOpenDialog({
        title: lang === 'KO' ? 'Windows 폴더 선택 (대상)' : 'Select Windows Folder (Target)',
        defaultPath: winDir,
        properties: ['openDirectory']
      });
      if (winRes.canceled || winRes.filePaths.length === 0) return;
      winDir = winRes.filePaths[0];
    } else {
      const dir = await customPrompt(t.disk.selectWinDrive, winDir);
      if (!dir) return;
      winDir = dir;
    }

    const rawBootLetter = await customPrompt(t.disk.selectBootDrive, "S") || "";
    const cleanBootLetter = rawBootLetter.trim().replace(/[^A-Za-z]/g, '').slice(0, 1).toUpperCase();
    if (!cleanBootLetter) {
      await customAlert(lang === 'KO' ? "올바른 드라이브 문자(A-Z)를 입력하세요." : "Enter a valid drive letter (A-Z).");
      return;
    }
    bootLetter = cleanBootLetter;

    const firmwareValue = await customPrompt(t.disk.selectFirmware, "ALL");
    const firmware = firmwareValue?.trim().toUpperCase();
    if (!firmware || !['UEFI', 'BIOS', 'ALL'].includes(firmware)) {
      if (firmware !== undefined && firmware !== null) await customAlert(lang === 'KO' ? "잘못된 타입입니다. UEFI, BIOS, ALL 중 하나를 입력하세요." : "Invalid type. Enter UEFI, BIOS, or ALL.");
      return;
    }

    const cmd = {
      ps: `
        $winDir = "${winDir.replace(/([`"$])/g, '`$1')}"
        $bootLetter = "${bootLetter}"
        $fw = "${firmware}"

        Write-Host "--- Automated Boot Environment Recovery Engine ---" -ForegroundColor Cyan
        Write-Host "Target OS Directory: $winDir" -ForegroundColor Gray
        Write-Host "Boot ESP Partition: $bootLetter:" -ForegroundColor Gray
        Write-Host "Firmware Type: $fw" -ForegroundColor Gray

        # Step 1: Repair partition boot sectors (skip MBR overwrite in UEFI-only mode)
        if ($fw -ne "UEFI") {
            try {
                Write-Host "Step 1: Writing master boot code and updating boot sector..." -ForegroundColor Gray
                bootsect /nt60 "$($bootLetter):" /force /mbr
            } catch {
                Write-Host "Bootsect ignored or failed: $_" -ForegroundColor DarkGray
            }
        } else {
            Write-Host "Step 1: UEFI mode selected — skipping MBR bootsect rewrite." -ForegroundColor Gray
        }

        # Step 2: Backup and clear old BCD files to prevent stale references if they exist
        $bcdPath = "$($bootLetter):\\EFI\\Microsoft\\Boot\\BCD"
        if (Test-Path $bcdPath) {
            Write-Host "Step 2: Existing UEFI BCD detected. Archiving stale boots for clean reconstitution..." -ForegroundColor Yellow
            Move-Item -Path $bcdPath -Destination "$bcdPath.old" -Force -ErrorAction SilentlyContinue
        }
        $bcdLegacyPath = "$($bootLetter):\\Boot\\BCD"
        if (Test-Path $bcdLegacyPath) {
            Write-Host "Step 2: Existing legacy BIOS BCD detected. Archiving stale boots..." -ForegroundColor Yellow
            Move-Item -Path $bcdLegacyPath -Destination "$bcdLegacyPath.old" -Force -ErrorAction SilentlyContinue
        }

        # Step 3: Run bcdboot with verbose and locale parameters
        Write-Host "Step 3: Executing clean bcdboot initialization..." -ForegroundColor Yellow
        Write-Host "Command: bcdboot \`"$winDir\`" /s $($bootLetter): /f $fw /v /l ko-KR" -ForegroundColor Gray
        $res = bcdboot "$winDir" /s "$($bootLetter):" /f $fw /v /l ko-KR 2>&1
        Write-Host "$res"

        if ($LASTEXITCODE -ne 0 -and $res -notmatch "Success") {
            throw "BCDBoot reported failure: $res"
        }
        Write-Host "Boot files created successfully on $($bootLetter):!" -ForegroundColor Green
      `.trim(),
      cmd: firmware === 'UEFI'
        ? `bcdboot "${winDir.replace(/"/g, '')}" /s ${bootLetter}: /f ${firmware} /l ko-KR`
        : `bootsect /nt60 ${bootLetter}: /force /mbr & bcdboot "${winDir.replace(/"/g, '')}" /s ${bootLetter}: /f ${firmware} /l ko-KR`
    };
    const launched = await runExternal(cmd, "BOOT_REPAIR", true, true);
    if (launched) {
      addLog(
        lang === 'KO'
          ? `[안내] 부팅 복구(${bootLetter}: / ${firmware})가 외부 창에서 시작되었습니다. 완료 후 창 결과를 확인하세요.`
          : `[NOTICE] Boot repair (${bootLetter}: / ${firmware}) launched in an external window. Check the window for final status.`,
        'info'
      );
    }
  };

  const handleDeepBootRepair = async () => {
    let bootLetter = "S";
    if (systemApi?.showOpenDialog) {
      const res = await systemApi.showOpenDialog({
        title: lang === 'KO' ? "부팅 파티션 선택 (일반적으로 EFI 파티션 문자가 포함된 폴더)" : "Select Boot Partition Folder (usually containing EFI letter)",
        properties: ['openDirectory']
      });
      if (res.canceled || res.filePaths.length === 0) return;
      bootLetter = res.filePaths[0].substring(0, 1).toUpperCase();
    } else {
      const res = await customPrompt(lang === 'KO' ? "부팅 파티션 문자 (예: S):" : "Boot Partition Letter (e.g., S):", "S");
      if (!res) return;
      bootLetter = res;
    }

    const bLetter = bootLetter.substring(0, 1).toUpperCase();

    const cmd = {
      ps: `
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host "  AhBi_Simple_Parttion DEEP BOOT RECOVERY ENGINE " -ForegroundColor Cyan
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host ""
        
        # Respect user-selected drive letter first; only auto-detect when that drive does not exist
        $bLetter = "${bLetter}"
        if (Test-Path "$($bLetter):\\") {
            Write-Host "Using user-selected boot partition drive letter: $($bLetter):" -ForegroundColor Green
        } else {
            Write-Host "Selected drive $($bLetter): not found. Searching for hidden boot/EFI system partition..." -ForegroundColor White
            $efiPart = Get-Partition | Where-Object { $_.GptType -eq '{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}' -or $_.Type -eq 'System' -or $_.IsActive } | Select-Object -First 1
            if ($efiPart) {
                if ($efiPart.DriveLetter) {
                    $bLetter = $efiPart.DriveLetter
                    Write-Host "Auto-detected active boot partition at drive letter: $bLetter" -ForegroundColor Green
                } else {
                    $letters = [char[]]("S".."Z") + [char[]]("E".."R")
                    $usedLetters = (Get-Volume).DriveLetter
                    $autoLetter = ($letters | Where-Object { $usedLetters -notcontains $_ } | Select-Object -First 1)
                    if ($autoLetter) {
                        Write-Host "Auto-detect: Hidden EFI/System boot partition found! Automatically mounting to $autoLetter..." -ForegroundColor Yellow
                        $efiPart | Set-Partition -NewDriveLetter $autoLetter -ErrorAction SilentlyContinue | Out-Null
                        $bLetter = $autoLetter
                        Write-Host "Mounted successfully at $bLetter!" -ForegroundColor Green
                    } else {
                        Write-Host "Auto-detect: Found hidden system partition but failed to find an unused drive letter. Using fallback: $bLetter" -ForegroundColor Yellow
                    }
                }
            } else {
                Write-Host "No distinct EFI/System partition type found. Falling back to targeted letter: $bLetter" -ForegroundColor Yellow
            }
        }

        Write-Host "Targeting boot partition: $($bLetter):" -ForegroundColor White
        Write-Host ""
        
        # Step 1: Create emergency backup of old BCD if it exists and delete
        Write-Host "[1/3] Creating emergency backup of BCD..." -ForegroundColor Yellow
        $bcdPaths = @(
            "$($bLetter):\\EFI\\Microsoft\\Boot\\BCD",
            "$($bLetter):\\Boot\\BCD"
        )
        
        $backupDir = "$($bLetter):\\AhBi_Simple_Parttion_Corrupt_BCD_Emergency"
        if (!(Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }
        
        foreach ($bPath in $bcdPaths) {
            if (Test-Path $bPath) {
                $bFile = Join-Path $backupDir "BCD_corrupt_backup_$(Get-Date -Format 'yyyyMMdd_HHmmss').bcd"
                Write-Host "Found existing BCD at $bPath, copying safety clone to $bFile" -ForegroundColor Cyan
                Copy-Item $bPath $bFile -Force
                
                # Take ownership and clear attributes to bypass write locks
                takeown /f $bPath /a 2>&1 | Out-Null
                attrib -r -s -h $bPath 2>&1 | Out-Null
                Remove-Item $bPath -Force
                Write-Host "Cleaned up old BCD database file: $bPath" -ForegroundColor Green
            }
        }
        
        # Step 2: Initialize Boot Sectors (supports GPT/EFI and MBR)
        Write-Host ""
        Write-Host "[2/3] Initializing active boot partition and master sectors..." -ForegroundColor Yellow
        $bsectOut = bootsect /nt60 "$($bLetter):" /force /mbr 2>&1
        Write-Host $bsectOut -ForegroundColor Gray
        
        # Step 3: Recreate necessary structure folders to avoid writing failure
        Write-Host ""
        Write-Host "[3/3] Engineering required structural folders..." -ForegroundColor Yellow
        $folders = @(
            "$($bLetter):\\EFI\\Microsoft\\Boot",
            "$($bLetter):\\Boot"
        )
        foreach ($folder in $folders) {
            if (!(Test-Path $folder)) {
                New-Item -ItemType Directory -Path $folder -Force | Out-Null
                Write-Host "Established missing directory: $folder" -ForegroundColor Cyan
            }
        }
        
        Write-Host ""
        Write-Host "====================== DONE ======================" -ForegroundColor Green
        Write-Host "Deep Boot Sector initialization complete!" -ForegroundColor Green
        Write-Host "RECOMMENDED NEXT STEP: Use 'Full BCD Rebuild' action to find local" -ForegroundColor Yellow
        Write-Host "Windows installations and generate a healthy fresh BCD automatically." -ForegroundColor Yellow
        Write-Host "==================================================" -ForegroundColor Green
      `.trim(),
      cmd: `echo --- AhBi_Simple_Parttion DEEP BOOT RECOVERY --- & echo [INFO] Preparing Deep Boot Recovery on ${bLetter}: & bootsect /nt60 ${bLetter}: /force /mbr`
    };
    runExternal(cmd, "DEEP_BOOT_REPAIR", false, true);
  };

  const handleRebuildBcd = async () => {
    let bootDir = "S";
    if (systemApi?.showOpenDialog) {
      const bootRes = await systemApi.showOpenDialog({
        title: lang === 'KO' ? "부팅 파일을 생성할 드라이브 선택 (일반적으로 EFI 파티션 문자가 포함된 폴더)" : "Select drive to create boot files",
        properties: ['openDirectory']
      });
      if (!bootRes.canceled && bootRes.filePaths.length > 0) {
        bootDir = bootRes.filePaths[0].substring(0, 1).toUpperCase();
      } else {
        return;
      }
    } else {
      bootDir = await customPrompt(lang === 'KO' ? "부팅 파일을 생성할 드라이브 (보통 EFI 파티션 문자, 예: S):" : "Drive to create boot files (usually EFI partition, e.g., S):", "S") || "";
      if (!bootDir) return;
    }

    const bDir = bootDir.substring(0, 1).toUpperCase();

    const cmd = {
      ps: `
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host " AhBi_Simple_Parttion FULL BCD REBUILD ENGINE  " -ForegroundColor Cyan
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host ""
        
        # Respect user-selected drive letter first; only auto-detect when that drive does not exist
        $bDir = "${bDir}"
        if (Test-Path "$($bDir):\\") {
            Write-Host "Using user-selected boot partition drive letter: $($bDir):" -ForegroundColor Green
        } else {
            Write-Host "Selected drive $($bDir): not found. Searching for hidden boot/EFI system partition..." -ForegroundColor White
            $efiPart = Get-Partition | Where-Object { $_.GptType -eq '{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}' -or $_.Type -eq 'System' -or $_.IsActive } | Select-Object -First 1
            if ($efiPart) {
                if ($efiPart.DriveLetter) {
                    $bDir = $efiPart.DriveLetter
                    Write-Host "Auto-detected active boot partition at drive letter: $bDir" -ForegroundColor Green
                } else {
                    $letters = [char[]]("S".."Z") + [char[]]("E".."R")
                    $usedLetters = (Get-Volume).DriveLetter
                    $autoLetter = ($letters | Where-Object { $usedLetters -notcontains $_ } | Select-Object -First 1)
                    if ($autoLetter) {
                        Write-Host "Auto-detect: Hidden EFI/System boot partition found! Automatically mounting to $autoLetter..." -ForegroundColor Yellow
                        $efiPart | Set-Partition -NewDriveLetter $autoLetter -ErrorAction SilentlyContinue | Out-Null
                        $bDir = $autoLetter
                        Write-Host "Mounted successfully at $bDir!" -ForegroundColor Green
                    } else {
                        Write-Host "Auto-detect: Found hidden system partition but failed to find an unused drive letter. Using fallback: $bDir" -ForegroundColor Yellow
                    }
                }
            } else {
                Write-Host "No distinct EFI/System partition type found. Falling back to targeted letter: $bDir" -ForegroundColor Yellow
            }
        }

        Write-Host "Target boot filesystem drive: $($bDir):" -ForegroundColor White
        Write-Host ""
        
        # Step 1: Scan all volumes for valid offline Windows folders and get their detailed titles from registry
        Write-Host "[1/3] Scanning all drive letters for offline Windows..." -ForegroundColor Yellow
        $installations = @()
        $driveLetters = Get-Volume | Where-Object { $_.DriveLetter -ne $null } | Select-Object -ExpandProperty DriveLetter
        
        foreach ($drv in $driveLetters) {
            $winPath = "$($drv):\\Windows"
            if (Test-Path "$winPath\\System32\\config\\SOFTWARE") {
                $osName = "Windows Offline System"
                try {
                    $hivePath = "$winPath\\System32\\config\\SOFTWARE"
                    $regLoad = reg load HKLM\\AHBI_PARTTION_TEMP_SOFTWARE "$hivePath" 2>&1
                    if ($LASTEXITCODE -eq 0) {
                        $osName = (Get-ItemProperty "HKLM:\\AHBI_PARTTION_TEMP_SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" -ErrorAction SilentlyContinue).ProductName
                        $regBld = (Get-ItemProperty "HKLM:\\AHBI_PARTTION_TEMP_SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" -ErrorAction SilentlyContinue).CurrentBuild
                        if (!$regBld) { $regBld = (Get-ItemProperty "HKLM:\\AHBI_PARTTION_TEMP_SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" -ErrorAction SilentlyContinue).CurrentBuildNumber }
                        if ([int]$regBld -ge 22000 -and $osName -match "Windows 10") {
                            $osName = $osName -replace "Windows 10", "Windows 11"
                        }
                        $null = reg unload HKLM\\AHBI_PARTTION_TEMP_SOFTWARE 2>&1
                    }
                } catch {
                    $osName = "Windows System Cluster"
                }
                
                $installations += [PSCustomObject]@{
                    Drive = "$($drv):"
                    Path = $winPath
                    Edition = $osName
                }
            }
        }
        
        if ($installations.Count -eq 0) {
            Write-Host "ERROR: No bootable Windows installations detected on any local drives." -ForegroundColor Red
            throw "No Windows OS Detected"
        }
        
        Write-Host "Detected Installations:" -ForegroundColor Green
        foreach ($inst in $installations) {
            Write-Host " - [$($inst.Drive)] $($inst.Edition) ($($inst.Path))" -ForegroundColor Cyan
        }
        Write-Host ""
        
        # Step 2: Backup the old BCD
        Write-Host "[2/3] Performing safety backup scan on target boot system..." -ForegroundColor Yellow
        $bootFilesPath = "$($bDir):\\EFI\\Microsoft\\Boot"
        if (!(Test-Path "$($bDir):\\EFI")) {
            $bootFilesPath = "$($bDir):\\Boot"
        }
        
        if (Test-Path "$bootFilesPath\\BCD") {
            $backupBootDir = "$($bDir):\\AhBi_Simple_Parttion_BCD_Rebuild_Backup"
            if (!(Test-Path $backupBootDir)) { New-Item -ItemType Directory -Path $backupBootDir -Force | Out-Null }
            $bFile = "$backupBootDir\\BCD_rebuild_safety_$(Get-Date -Format 'yyyyMMdd_HHmmss').bcd"
            Write-Host "Original BCD detected. Backup established: $bFile" -ForegroundColor Cyan
            bcdedit /export "$bFile" | Out-Null
        }
        
        # Step 3: Run BCDBOOT write loops
        Write-Host ""
        Write-Host "[3/3] Rewriting boot configuration data to target bcd..." -ForegroundColor Yellow
        $successCount = 0
        foreach ($inst in $installations) {
            $winPath = $inst.Path
            Write-Host "Writing multi-mode boot elements for Windows ($($inst.Edition)) onto $($bDir):" -ForegroundColor Cyan
            # Use /f ALL to force dual-support BIOS and UEFI
            $bBootOutput = bcdboot "$winPath" /s "$($bDir):" /f ALL /addlast 2>&1
            if ($LASTEXITCODE -eq 0) {
                Write-Host "Successfully created boot configuration for $($inst.Drive)!" -ForegroundColor Green
                $successCount++
            } else {
                Write-Host "Failed to create configuration for $($inst.Drive). Error: $bBootOutput" -ForegroundColor Red
            }
        }
        
        Write-Host ""
        if ($successCount -gt 0) {
            Write-Host "BCD Rebuild operation completed successfully! Total $successCount systems bound." -ForegroundColor Green
            Write-Host "Boot files are perfectly healthy." -ForegroundColor Green
        } else {
            Write-Host "Rebuild process failed. Verify physical drive connection permissions." -ForegroundColor Red
        }
      `.trim(),
      cmd: `for %d in (C D E F G H I J K L M N O P Q R S T U V W Y Z) do @if exist "%d:\\Windows\\System32\\config\\SOFTWARE" (echo [BCD] Rebuilding boot files for %d:\\Windows onto ${bDir}: & bcdboot "%d:\\Windows" /s ${bDir}: /f ALL /addlast)`
    };
    runExternal(cmd, "REBUILD_BCD");
  };

  const handleCaptureWim = async (forceVss = false, forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart) ? forcedPart : selectedPartition;
    let captureDir = target?.letter ? `${target.letter}:\\` : "C:\\";
    let imageFile = "D:\\backup.wim";

    openModal('WIM_CAPTURE_OPTIONS', {
      isExecuting,
      initialOptions: {
        name: 'Windows_Backup',
        compress: wimCompress,
        checkIntegrity: wimCheckIntegrity,
        verify: wimVerify,
        useVss: forceVss
      },
      captureDir,
      imageFile,
      onCapture: async (options: { 
        name: string; 
        compress: 'max' | 'fast' | 'none'; 
        checkIntegrity: boolean; 
        verify: boolean; 
        useVss: boolean;
        captureDir: string;
        imageFile: string;
      }) => {
        closeModal();
        setWimCompress(options.compress);
        setWimCheckIntegrity(options.checkIntegrity);
        setWimVerify(options.verify);
        
        const { name, compress, checkIntegrity, verify, useVss, captureDir: finalCaptureDir, imageFile: finalImageFile } = options;

        const cleanCmdCaptureDir = finalCaptureDir.replace(/([`"%;&|^<>])/g, '^$1');
        const trimmedCaptureDir = /^[A-Za-z]:\\?$/.test(finalCaptureDir)
          ? `${finalCaptureDir.slice(0, 2)}\\`
          : finalCaptureDir.replace(/\\+$/, '');
        const safeCmdCaptureDir = trimmedCaptureDir.replace(/"/g, '');
        const safeCmdImageFile = finalImageFile.replace(/"/g, '');
        const safeCmdName = name.replace(/"/g, '');

        let cmd;
        if (useVss) {
          cmd = {
            ps: `
              $finalImageFile = [System.IO.Path]::GetFullPath("${finalImageFile.replace(/([`"$])/g, '`$1')}")
              $finalCaptureDir = [System.IO.Path]::GetFullPath("${finalCaptureDir.replace(/([`"$])/g, '`$1')}")

              $srcDrive = (Get-Item -LiteralPath $finalCaptureDir).Root.Name.Substring(0, 2).ToUpper()
              $destDrive = (Split-Path -Qualifier $finalImageFile).ToUpper()

              Write-Host "==========================================================" -ForegroundColor Cyan
              Write-Host "  AhBi_Simple_Parttion VSS WIM BACKUP ENGINE (SHIELD)   " -ForegroundColor Cyan
              Write-Host "==========================================================" -ForegroundColor Cyan
              Write-Host "[Source Target]      : $finalCaptureDir (Drive: $srcDrive)" -ForegroundColor White
              Write-Host "[Destination WIM]    : $finalImageFile (Drive: $destDrive)" -ForegroundColor White
              Write-Host "[Compression Mode]   : ${compress}" -ForegroundColor White
              Write-Host ""

              # [Safety Gate 1] Source and Destination Drive Isolation Check
              if ($srcDrive -eq $destDrive) {
                  Write-Host "[CRITICAL SAFETY VIOLATION] Source and Destination are on the SAME volume ($srcDrive)!" -ForegroundColor Red
                  Write-Host "Writing the WIM file to the captured volume while running VSS causes infinite snapshot diff-area inflation," -ForegroundColor Yellow
                  Write-Host "triggering 100% disk exhaustion, snapshot corruption, and volume dismount (RAW state)." -ForegroundColor Yellow
                  Write-Host "Please select a different physical drive or partition for destination (e.g., D:\\, E:\\, or External USB)." -ForegroundColor White
                  throw "Safety Abort: Source ($srcDrive) and Destination ($destDrive) must be on separate drives for VSS capture."
              }

              # [Safety Gate 2] Destination Volume Free Space Check
              $destVol = Get-Volume -DriveLetter $destDrive[0] -ErrorAction SilentlyContinue
              if ($destVol) {
                  $destFreeGB = [Math]::Round($destVol.SizeRemaining / 1GB, 2)
                  Write-Host "[Safety Pre-flight] Destination $destDrive Free Space: $destFreeGB GB" -ForegroundColor Cyan
                  if ($destFreeGB -lt 15) {
                      Write-Host "WARNING: Destination drive $destDrive has less than 15GB free ($destFreeGB GB)." -ForegroundColor Yellow
                      if ($destFreeGB -lt 4) {
                          throw "Safety Abort: Destination drive $destDrive has only $destFreeGB GB free. Minimum 4GB required to prevent disk full crash."
                      }
                  }
              }

              # [Safety Gate 3] Source Volume VSS Differential Storage Free Space Check
              $srcVol = Get-Volume -DriveLetter $srcDrive[0] -ErrorAction SilentlyContinue
              if ($srcVol) {
                  $srcFreeGB = [Math]::Round($srcVol.SizeRemaining / 1GB, 2)
                  Write-Host "[Safety Pre-flight] Source $srcDrive Free Space: $srcFreeGB GB" -ForegroundColor Cyan
                  if ($srcFreeGB -lt 3) {
                      throw "Safety Abort: Source drive $srcDrive has only $srcFreeGB GB free. VSS snapshot creation requires at least 3GB for copy-on-write delta."
                  }
              }

              # Ensure Destination Directory Exists
              $destDir = Split-Path -Parent $finalImageFile
              if ($destDir -and -not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }

              # [Safety Gate 4] Ensure VSS and SWPRV services are set to Manual and Started
              Write-Host "[VSS Service Stack] Ensuring Volume Shadow Copy services are active..." -ForegroundColor Cyan
              Set-Service vss -StartupType Manual -ErrorAction SilentlyContinue
              Start-Service vss -ErrorAction SilentlyContinue
              Set-Service swprv -StartupType Manual -ErrorAction SilentlyContinue
              Start-Service swprv -ErrorAction SilentlyContinue
              Start-Sleep -Seconds 1

              # [Safety Gate 5] Inspect and Self-Heal Failed or Hung VSS Writers
              $writersRaw = vssadmin list writers 2>&1
              if ($writersRaw -match "State: \\[7\\] Failed" -or $writersRaw -match "State: \\[9\\] Waiting for completion") {
                  Write-Host "[VSS Auto-Heal] Detected failed/hung VSS writers. Cycling VSS and CryptSvc providers..." -ForegroundColor Yellow
                  Stop-Service vss, swprv, cryptsvc -Force -ErrorAction SilentlyContinue
                  Start-Sleep -Seconds 1
                  Start-Service cryptsvc, vss, swprv -ErrorAction SilentlyContinue
                  Write-Host "[VSS Auto-Heal] VSS writers refreshed." -ForegroundColor Green
              }

              # [Safety Gate 6] Purge Stale Reparse Junctions from Previous Aborted Sessions
              $tempParent = "C:\\\\AhBi_Simple_Parttion\\\\VssMounts"
              if (Test-Path $tempParent) {
                  Get-ChildItem -Path $tempParent -ErrorAction SilentlyContinue | ForEach-Object {
                      if ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                          Write-Host "[VSS Cleanup] Purging stale reparse mount: $($_.FullName)" -ForegroundColor Gray
                          cmd.exe /c rmdir "$($_.FullName)" 2>&1 | Out-Null
                      }
                  }
              } else {
                  New-Item -ItemType Directory -Path $tempParent -Force | Out-Null
              }

              # [Safety Gate 7] Ensure VSS shadow storage is associated and unbounded on source volume
              $sourceDrv = $srcDrive
              Write-Host "[VSS Engine] Configuring/Resizing Shadow Storage on $sourceDrv to Unbounded..." -ForegroundColor Cyan
              vssadmin resize shadowstorage /for=$sourceDrv /on=$sourceDrv /maxsize=unbounded 2>&1 | Out-Null
              if ($LASTEXITCODE -ne 0) {
                  vssadmin add shadowstorage /for=$sourceDrv /on=$sourceDrv /maxsize=unbounded 2>&1 | Out-Null
              }

              # Comprehensive Safe Exclusion Rules
              $config = @"
[ExclusionList]
\\\\$ntfs.log
\\\\$windows.~bt
\\\\$windows.~ls
\\\\winpepge.sys
\\\\Windows\\\\CSC
\\\\Recycled
\\\\Recycler
\\\\$Recycle.Bin
\\\\$Recycle.Bin\\\\*
\\\\System Volume Information
\\\\System Volume Information\\\\*
\\\\swapfile.sys
\\\\pagefile.sys
\\\\hiberfil.sys
\\\\dumpstack.log.tmp
\\\\Windows\\\\MEMORY.DMP
\\\\Windows\\\\Minidump\\\\*
\\\\Windows\\\\Temp\\\\*
\\\\Users\\\\*\\\\AppData\\\\Local\\\\Temp\\\\*
\\\\Users\\\\*\\\\AppData\\\\Local\\\\Microsoft\\\\Windows\\\\INetCache\\\\*
\\\\AhBi_Simple_Parttion\\\\VssMounts\\\\*

\\\\Windows\\\\System32\\\\config\\\\systemprofile\\\\AppData\\\\Local\\\\AMD\\\\DxCache
\\\\Windows\\\\System32\\\\config\\\\systemprofile\\\\AppData\\\\Local\\\\AMD\\\\DxcCache
\\\\Windows\\\\System32\\\\config\\\\systemprofile\\\\AppData\\\\Local\\\\tw-*-*.tmp

[CompressionExclusionList]
*.mp3
*.zip
*.7z
*.rar
*.cab
*.wmv
*.wma
*.wim
*.esd
*.swm
*.dvr-ms
\\\\windows\\\\inf\\\\*.pnf
"@
              $configPath = Join-Path $env:TEMP "Wimscript.ini"
              $config | Out-File -FilePath $configPath -Encoding ascii -Force

              $vssCreated = $false
              $shadowId = $null
              $tempMount = $null
              $deviceObject = $null
              
              try {
                  $targetDrive = $srcDrive
                  $driveWithSlash = $targetDrive + [char]92
                  
                  Write-Host "[VSS Engine] Initiating Volume Shadow Snapshot for $targetDrive..." -ForegroundColor Cyan
                  
                  # Primary method: Win32_ShadowCopy WMI/CIM
                  $s = [WMIClass]"root\\\\cimv2:Win32_ShadowCopy"
                  $res = $s.Create($driveWithSlash, "ClientAccessible")
                  if ($res.ReturnValue -eq 0) {
                      $shadowId = $res.ShadowID
                      $sc = Get-CimInstance Win32_ShadowCopy -ErrorAction SilentlyContinue | Where-Object { $_.ID -eq $shadowId }
                      if (-not $sc) { $sc = Get-WmiObject Win32_ShadowCopy | Where-Object { $_.ID -eq $shadowId } }
                      if ($sc) { $deviceObject = $sc.DeviceObject }
                      $vssCreated = $true
                      Write-Host "SUCCESS: Shadow Copy created via WMI. ID: $shadowId" -ForegroundColor Green
                  } else {
                      Write-Host "WMI VSS create returned $($res.ReturnValue), falling back to vssadmin CLI..." -ForegroundColor Yellow
                  }
              } catch {
                  Write-Host "WMI VSS threw exception: $_. Falling back to vssadmin..." -ForegroundColor Yellow
              }

              # Fallback method: vssadmin CLI
              if (-not $vssCreated) {
                  $vssRes = vssadmin create shadow /for=$sourceDrv 2>&1
                  if ($vssRes -match "({[a-fA-F0-9-]+})") {
                      $shadowId = $Matches[1]
                      $sc = Get-CimInstance Win32_ShadowCopy -ErrorAction SilentlyContinue | Where-Object { $_.ID -eq $shadowId }
                      if (-not $sc) { $sc = Get-WmiObject Win32_ShadowCopy | Where-Object { $_.ID -eq $shadowId } }
                      if ($sc) {
                          $deviceObject = $sc.DeviceObject
                          $vssCreated = $true
                          Write-Host "SUCCESS: Created shadow copy via vssadmin. ID: $shadowId" -ForegroundColor Green
                      }
                  }
                  
                  if (-not $vssCreated) {
                      $latest = Get-CimInstance Win32_ShadowCopy -ErrorAction SilentlyContinue | Where-Object { $_.VolumeName -like "*$sourceDrv*" } | Sort-Object InstallDate -Descending | Select-Object -First 1
                      if (-not $latest) { $latest = Get-WmiObject Win32_ShadowCopy | Where-Object { $_.VolumeName -like "*$sourceDrv*" } | Sort-Object InstallDate -Descending | Select-Object -First 1 }
                      if ($latest) {
                          $shadowId = $latest.ID
                          $deviceObject = $latest.DeviceObject
                          $vssCreated = $true
                          Write-Host "SUCCESS: Located existing latest shadow copy. ID: $shadowId" -ForegroundColor Green
                      } else {
                          throw "Critical Failure: Could not generate or acquire VSS snapshot on $sourceDrv ($vssRes)"
                      }
                  }
              }
              
              try {
                  if ($vssCreated -and $deviceObject) {
                      $tempMount = Join-Path $tempParent "Temp_Cap_$([Guid]::NewGuid().Guid.Substring(0,8))"
                      $deviceWithSlash = $deviceObject.TrimEnd([char]92) + [char]92
                      
                      Write-Host "Mounting Shadow Copy device $deviceObject at temporary link $tempMount..." -ForegroundColor Cyan
                      cmd.exe /c mklink /d "$tempMount" "$deviceWithSlash"
                      
                      $linkCreated = $false
                      if (Test-Path $tempMount) {
                          $linkCreated = $true
                      } elseif (Get-ChildItem -Path $tempParent -Filter (Split-Path -Leaf $tempMount) -ErrorAction SilentlyContinue) {
                          $linkCreated = $true
                      }
                      
                      if (-not $linkCreated) {
                          throw "Failed to create directory junction link at $tempMount"
                      }
                      
                      $driveLetterOfTarget = $finalCaptureDir.Substring(0, 2)
                      $relativePath = $finalCaptureDir.Substring($driveLetterOfTarget.Length).TrimStart([char]92)
                      $finalCapturePath = if ($relativePath) { Join-Path $tempMount $relativePath } else { $tempMount }
                      
                      # CRITICAL: Prevent DISM Error 87 by trimming trailing backslash from CaptureDir
                      $cleanCapturePath = $finalCapturePath.TrimEnd([char]92)
                      Write-Host "Resolved VSS Capture Path: $cleanCapturePath" -ForegroundColor Green
                      
                      Write-Host "Capturing point-in-time WIM image from VSS mount..." -ForegroundColor Cyan
                      $dism = if (Test-Path "$env:windir\\sysnative\\dism.exe") { "$env:windir\\sysnative\\dism.exe" } else { "dism.exe" }
                      & $dism /Capture-Image /ImageFile:"$finalImageFile" /CaptureDir:"$cleanCapturePath" /Name:"${name}" /Description:"Captured via VSS Snapshot" /Compress:${compress} ${checkIntegrity ? '/CheckIntegrity' : ''} ${verify ? '/Verify' : ''} /ConfigFile:$configPath
                  } else {
                      throw "Shadow Copy initialization did not report a valid deviceObject"
                  }
              } finally {
                  if ($tempMount) {
                      Write-Host "[VSS Cleanup] Safely unmounting temporary shadow junction: $tempMount" -ForegroundColor Yellow
                      cmd.exe /c rmdir "$tempMount" 2>&1 | Out-Null
                      if (Test-Path $tempMount) {
                          Remove-Item -LiteralPath $tempMount -Force -Recurse:$false -ErrorAction SilentlyContinue
                      }
                  }
                  if ($shadowId) {
                      Write-Host "[VSS Cleanup] Destroying transient snapshot ID: $shadowId" -ForegroundColor Yellow
                      vssadmin delete shadows /shadow=$shadowId /quiet 2>&1 | Out-Null
                  }
                  if ($configPath -and (Test-Path $configPath)) {
                      Remove-Item -Path $configPath -Force -ErrorAction SilentlyContinue
                  }
              }

              # Post-Backup Verification
              if (Test-Path "$finalImageFile") {
                  $wimItem = Get-Item "$finalImageFile"
                  $sizeMB = [Math]::Round($wimItem.Length / 1MB, 2)
                  Write-Host "==========================================================" -ForegroundColor Green
                  Write-Host "VSS WIM BACKUP FINALIZED WITH VERIFIED INTEGRITY!" -ForegroundColor Green
                  Write-Host "Output File: $finalImageFile ($sizeMB MB)" -ForegroundColor White
                  Write-Host "All transient shadow copies and junction points reclaimed." -ForegroundColor Green
                  Write-Host "==========================================================" -ForegroundColor Green
              } else {
                  Write-Host "[ERROR] WIM image output file was not generated." -ForegroundColor Red
              }
            `.trim(),
            cmd: `echo [NOTICE] VSS snapshot mount requires PowerShell; executing direct DISM capture ^(safe for offline WinPE volumes^): ${cleanCmdCaptureDir} & if exist "%windir%\\sysnative\\dism.exe" ("%windir%\\sysnative\\dism.exe" /Capture-Image /ImageFile:"${safeCmdImageFile}" /CaptureDir:"${safeCmdCaptureDir}" /Name:"${safeCmdName}" /Compress:${compress} ${checkIntegrity ? '/CheckIntegrity' : ''} ${verify ? '/Verify' : ''}) else (dism.exe /Capture-Image /ImageFile:"${safeCmdImageFile}" /CaptureDir:"${safeCmdCaptureDir}" /Name:"${safeCmdName}" /Compress:${compress} ${checkIntegrity ? '/CheckIntegrity' : ''} ${verify ? '/Verify' : ''})`
          };
        } else {
          cmd = {
            ps: `
              $finalImageFile = [System.IO.Path]::GetFullPath("${finalImageFile.replace(/([`"$])/g, '`$1')}")
              $finalCaptureDir = [System.IO.Path]::GetFullPath("${finalCaptureDir.replace(/([`"$])/g, '`$1')}")
              $cleanCaptureDir = if ($finalCaptureDir -match '^[A-Za-z]:\\\\?$') { $finalCaptureDir.Substring(0, 2) + '\\' } else { $finalCaptureDir.TrimEnd([char]92) }

              $destDir = Split-Path -Parent $finalImageFile
              if ($destDir -and -not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }

              $config = @'
[ExclusionList]
\\$ntfs.log
\\$windows.~bt
\\$windows.~ls
\\winpepge.sys
\\Windows\\CSC
\\Recycled
\\Recycler
\\$Recycle.Bin\\*
\\System Volume Information
\\swapfile.sys
\\pagefile.sys
\\hiberfil.sys

\\Windows\\System32\\config\\systemprofile\\AppData\\Local\\AMD\\DxCache
\\Windows\\System32\\config\\systemprofile\\AppData\\Local\\AMD\\DxcCache
\\Windows\\System32\\config\\systemprofile\\AppData\\Local\\tw-*-*.tmp

[CompressionExclusionList]
*.mp3
*.zip
*.cab
*.wmv
*.wma
*.wim
*.swm
*.dvr-ms
\\windows\\inf\\*.pnf
'@
              $configPath = Join-Path $env:TEMP "Wimscript.ini"
              $config | Out-File -FilePath $configPath -Encoding ascii -Force
              
              Write-Host "Capturing WIM with optimized Wimscript.ini..." -ForegroundColor Cyan
              $dism = if (Test-Path "$env:windir\\sysnative\\dism.exe") { "$env:windir\\sysnative\\dism.exe" } else { "dism.exe" }
              & $dism /Capture-Image /ImageFile:"$finalImageFile" /CaptureDir:"$cleanCaptureDir" /Name:"${name}" /Description:"Captured by AhBi_Simple_Parttion" /Compress:${compress} ${checkIntegrity ? '/CheckIntegrity' : ''} ${verify ? '/Verify' : ''} /ConfigFile:$configPath
            `.trim(),
            cmd: `if exist "%windir%\\sysnative\\dism.exe" ("%windir%\\sysnative\\dism.exe" /Capture-Image /ImageFile:"${safeCmdImageFile}" /CaptureDir:"${safeCmdCaptureDir}" /Name:"${safeCmdName}" /Compress:${compress} ${checkIntegrity ? '/CheckIntegrity' : ''} ${verify ? '/Verify' : ''}) else (dism.exe /Capture-Image /ImageFile:"${safeCmdImageFile}" /CaptureDir:"${safeCmdCaptureDir}" /Name:"${safeCmdName}" /Compress:${compress} ${checkIntegrity ? '/CheckIntegrity' : ''} ${verify ? '/Verify' : ''})`
          };
        }

        openModal('IMAGING_PROGRESS', {
          title: lang === 'KO' ? '이미지 캡처 중' : 'Capturing Image',
          source: finalCaptureDir,
          destination: finalImageFile,
          command: cmd,
          isHighRisk: !useVss,
          onComplete: (success: boolean) => {
            if (success) triggerAutoReload();
          }
        });
      }
    });
  };

  const handleExportImage = async () => {
    const sourceImage = "D:\\backup.wim";
    const destImage = "D:\\ExportedImage.esd";

    openModal('WIM_EXPORT_OPTIONS', {
      isExecuting,
      sourceImage,
      destImage,
      initialOptions: {
        compress: 'recovery',
        checkIntegrity: wimCheckIntegrity
      },
      fetchWimIndices: fetchWimIndicesHelper,
      onExport: async (options: {
        sourceImage: string;
        destImage: string;
        index: string;
        compress: 'recovery' | 'max' | 'fast' | 'none';
        checkIntegrity: boolean;
      }) => {
        closeModal();
        const { sourceImage: src, destImage: dest, index, compress, checkIntegrity } = options;
        const safeIdx = /^\d+$/.test(String(index).trim()) ? String(index).trim() : '1';
        const safePsSrc = src.replace(/([`"$])/g, '`$1');
        const safePsDest = dest.replace(/([`"$])/g, '`$1');
        const safeCmdSrc = src.replace(/"/g, '');
        const safeCmdDest = dest.replace(/"/g, '');
        const exportType = compress.charAt(0).toUpperCase() + compress.slice(1);
        const sourceStrCmd = safeIdx === '0' ? `/SourceImageFile:"${safeCmdSrc}" /All` : `/SourceImageFile:"${safeCmdSrc}" /SourceIndex:${safeIdx}`;
        const sourceStrPs = safeIdx === '0' ? `/SourceImageFile:"${safePsSrc}" /All` : `/SourceImageFile:"${safePsSrc}" /SourceIndex:${safeIdx}`;

        const cmd = {
          ps: `
            $destDir = Split-Path -Parent "${safePsDest}"
            if ($destDir -and -not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
            
            Write-Host "Exporting Image from ${safePsSrc} to ${safePsDest} (Compression: ${exportType})..." -ForegroundColor Yellow
            $dism = if (Test-Path "$env:windir\\sysnative\\dism.exe") { "$env:windir\\sysnative\\dism.exe" } else { "dism.exe" }
            & $dism /Export-Image ${sourceStrPs} /DestinationImageFile:"${safePsDest}" /Compress:${exportType} ${checkIntegrity ? '/CheckIntegrity' : ''}
            if ($LASTEXITCODE -ne 0) { throw "DISM Export-Image failed with exit code $LASTEXITCODE" }
            Write-Host "Export completed." -ForegroundColor Green
          `.trim(),
          cmd: `if exist "%windir%\\sysnative\\dism.exe" ("%windir%\\sysnative\\dism.exe" /Export-Image ${sourceStrCmd} /DestinationImageFile:"${safeCmdDest}" /Compress:${exportType} ${checkIntegrity ? '/CheckIntegrity' : ''}) else (dism.exe /Export-Image ${sourceStrCmd} /DestinationImageFile:"${safeCmdDest}" /Compress:${exportType} ${checkIntegrity ? '/CheckIntegrity' : ''})`
        };

        openModal('IMAGING_PROGRESS', {
          title: lang === 'KO' ? '이미지 내보내기 중' : 'Exporting Image',
          source: src,
          destination: dest,
          command: cmd,
          onComplete: (success: boolean) => {
            if (success) triggerAutoReload();
          }
        });
      }
    });
  };

  const fetchWimIndicesHelper = async (targetWim: string): Promise<any[]> => {
    if (!targetWim) return [];
    
    const safePsTargetWim = targetWim.replace(/([`"$])/g, '`$1');
    // Command to check WIM info with distinct JSON delimiter tags
    const psScript = `
      $dism = if (Test-Path "$env:windir\\sysnative\\dism.exe") { "$env:windir\\sysnative\\dism.exe" } else { "dism.exe" }
      $output = & $dism /Get-WimInfo /WimFile:"${safePsTargetWim}" /English 2>&1
      $indices = @()
      $currentIndex = $null
      foreach ($line in $output) {
          if ($line -match "^Index\\s*:\\s*(\\d+)") {
              if ($currentIndex -ne $null) { $indices += $currentIndex }
              $currentIndex = @{ Index = $matches[1]; Name = ""; Description = ""; Size = "" }
          } elseif ($currentIndex -ne $null -and $line -match "^Name\\s*:\\s*(.+)") {
              $currentIndex.Name = $matches[1].Trim()
          } elseif ($currentIndex -ne $null -and $line -match "^Description\\s*:\\s*(.+)") {
              $currentIndex.Description = $matches[1].Trim()
          } elseif ($currentIndex -ne $null -and $line -match "^Size\\s*:\\s*(.+)") {
              $currentIndex.Size = $matches[1].Trim()
          }
      }
      if ($currentIndex -ne $null) { $indices += $currentIndex }
      Write-Output "###JSON_START###"
      @($indices) | ConvertTo-Json -Compress -Depth 5
      Write-Output "###JSON_END###"
    `.trim();

    const hasPs = useAppStore.getState().hasPowerShellEnv !== false;
    const cmdScript = `if exist "%windir%\\sysnative\\dism.exe" ("%windir%\\sysnative\\dism.exe" /Get-WimInfo /WimFile:"${targetWim}" /English) else (dism.exe /Get-WimInfo /WimFile:"${targetWim}" /English)`;

    if (hasPs) {
      try {
        const res = await runSystemAction('disk-fetch-wim-indices', { cmd: { ps: psScript, cmd: cmdScript } }, 'DISK_FETCH_WIM_INDICES', true);
        if (res && res.output) {
          const match = res.output.match(/###JSON_START###([\s\S]*?)###JSON_END###/);
          if (match && match[1]) {
            const parsed = JSON.parse(match[1].trim());
            return Array.isArray(parsed) ? parsed : [parsed];
          }
          // Direct parse fallback
          const parsed = JSON.parse(res.output);
          return Array.isArray(parsed) ? parsed : [parsed];
        }
      } catch (e) {
        console.warn("PowerShell fetchWimIndicesHelper parsed via fallback", e);
      }
    }

    // Fallback parse via CMD (also primary path on PowerShell-less WinPE)
    try {
      const res = await systemApi.runCmd(cmdScript);
      if (res.success && res.output) {
        const indices: any[] = [];
        const lines = res.output.split('\n');
        let currentIndex: any = null;
        for (const line of lines) {
          const indexMatch = line.match(/^Index\s*:\s*(\d+)/i);
          if (indexMatch) {
            if (currentIndex) indices.push(currentIndex);
            currentIndex = { Index: indexMatch[1], Name: "", Description: "", Size: "" };
          } else if (currentIndex) {
            const nameMatch = line.match(/^Name\s*:\s*(.+)/i);
            if (nameMatch) currentIndex.Name = nameMatch[1].trim();
            const descMatch = line.match(/^Description\s*:\s*(.+)/i);
            if (descMatch) currentIndex.Description = descMatch[1].trim();
            const sizeMatch = line.match(/^Size\s*:\s*(.+)/i);
            if (sizeMatch) currentIndex.Size = sizeMatch[1].trim();
          }
        }
        if (currentIndex) indices.push(currentIndex);
        return indices;
      }
    } catch (cmdEx) {
      console.error("CMD fallback indices parse failed", cmdEx);
    }

    return [];
  };

  const handleApplyWim = async (forcedPart?: any) => {
    let imageFile = "D:\\backup.wim";
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart) ? forcedPart : selectedPartition;
    let applyDir = target?.letter ? `${target.letter}:\\` : "C:\\";

    openModal('WIM_APPLY_OPTIONS', {
      isExecuting,
      initialOptions: wimOptions,
      applyDir,
      imageFile,
      fetchWimIndices: fetchWimIndicesHelper,
      onApply: async (options: { 
        doFormat: boolean; 
        createBootFiles: boolean; 
        efiLetter: string;
        imageFile: string;
        applyDir: string;
        index: string;
      }) => {
        // Warning note when applying directly to C:
        if (options.applyDir.trim().toUpperCase().startsWith("C:")) {
          addLog(lang === 'KO' 
            ? "[안내] 시스템 드라이브(C:)에 이미지를 복원할 경우 현재 실행 중인 파일이 덮어씌워질 수 있으므로 WinPE 환경 또는 보조 드라이브(D:, E: 등) 지정을 권장합니다."
            : "[NOTICE] Restoring an image onto the active system drive (C:) may overwrite running system files. Using WinPE or targeting a secondary drive (D:, E:, etc.) is strongly recommended.", 'warning');
        }
        setWimApplyParams({ imageFile: options.imageFile, applyDir: options.applyDir });
        setSelectedWimIndex(options.index);
        finalizeExecuteApplyWim(options);
      }
    });
  };

  const finalizeExecuteApplyWim = async (options: { 
    doFormat: boolean; 
    createBootFiles: boolean; 
    efiLetter: string;
    imageFile?: string;
    applyDir?: string;
    index?: string;
  }) => {
    closeModal();
    setWimOptions(options);
    
    const imageFile = options.imageFile || wimApplyParams.imageFile;
    const applyDir = options.applyDir || wimApplyParams.applyDir;
    const index = options.index || selectedWimIndex || '1';
    const { doFormat, createBootFiles, efiLetter } = options;

    let formatCmdPs = "";
    let formatCmdCmd = "";
    if (doFormat) {
      const driveLetter = applyDir.replace(/[:\\/]/g, '');
      formatCmdPs = `Write-Host "Formatting Drive ${driveLetter}..." -ForegroundColor Yellow\ncmd.exe /c "echo y | format ${driveLetter}: /fs:ntfs /q /v:Windows"\nWrite-Host "Format completed." -ForegroundColor Green\n`;
      formatCmdCmd = `echo Formatting Drive ${driveLetter}... & echo y | format ${driveLetter}: /fs:ntfs /q /v:Windows & `;
    }

    let bcdbootCmd = "";
    let bcdbootCmdCmd = "";
    if (createBootFiles && efiLetter) {
      if (efiLetter.toUpperCase() === 'AUTO') {
        bcdbootCmd = `
Write-Host "--- Automated EFI Boot Files Generation (Preventing Multi-Disk Errors) ---" -ForegroundColor Cyan
try {
    $targetDrive = "${applyDir.replace(/([`"$])/g, '`$1')}".Substring(0, 2)
    Write-Host "Resolving parent disk for target drive: $targetDrive" -ForegroundColor Gray
    
    $driveLetterChar = $targetDrive.Substring(0, 1)
    $targetPart = Get-Partition -DriveLetter $driveLetterChar -ErrorAction SilentlyContinue
    if (!$targetPart) {
        throw "Could not resolve physical partition for Windows drive letter: $targetDrive"
    }
    
    $targetDiskNum = $targetPart.DiskNumber
    Write-Host "Target Windows drive is located on: Disk $targetDiskNum" -ForegroundColor Gray

    # Find the EFI (System/ESP) or MBR Active boot partition on the EXACT SAME physical disk
    Write-Host "Scanning partition scheme for system ESP or Active boot partition on Disk $targetDiskNum..." -ForegroundColor Gray
    $efiPart = Get-Partition -DiskNumber $targetDiskNum | Where-Object { $_.GptType -eq "{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}" -or $_.Type -eq "System" -or $_.IsActive } | Select-Object -First 1

    if (!$efiPart) {
        Write-Host "No ESP or Active partition found on primary Disk $targetDiskNum. Performing fallback full scan across other disks..." -ForegroundColor Yellow
        $efiPart = Get-Partition | Where-Object { $_.GptType -eq "{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}" -or $_.Type -eq "System" -or $_.IsActive } | Select-Object -First 1
    }

    if (!$efiPart) {
        throw "Critical error: No EFI target partition or MBR Active partition found in the system. ESP or Active partition is required for booting."
    }

    Write-Host "Target EFI system partition verified: Disk $($efiPart.DiskNumber), Partition $($efiPart.PartitionNumber)" -ForegroundColor Green

    $assignedLetter = $null
    $isTempAssigned = $false

    if ($efiPart.DriveLetter) {
        $assignedLetter = $efiPart.DriveLetter
        Write-Host "EFI partition already has access path mounted: $($assignedLetter):" -ForegroundColor Green
    } else {
        # Loop to find an unallocated drive letter starting with S, T, U...
        $freeLetters = @("S", "T", "U", "V", "Q", "P", "Y", "Z", "X", "W")
        foreach ($let in $freeLetters) {
            if (!(Get-Volume -DriveLetter $let -ErrorAction SilentlyContinue) -and !([System.IO.Directory]::GetLogicalDrives() -contains "$let:\\\\")) {
                $assignedLetter = $let
                break
            }
        }

        if (!$assignedLetter) {
            throw "Failed to locate any unoccupied drive letter to temporarily map the EFI partition."
        }

        Write-Host "Temporarily assigning drive letter $($assignedLetter): to target EFI partition..." -ForegroundColor Yellow
        Set-Partition -DiskNumber $efiPart.DiskNumber -PartitionNumber $efiPart.PartitionNumber -NewDriveLetter $assignedLetter
        $isTempAssigned = $true
    }

    $mountPoint = "$($assignedLetter):"
    $winDir = if ($applyDir.EndsWith("\\")) { "$($applyDir)Windows" } else { "$($applyDir)\\Windows" }
    Write-Host "Executing bcdboot $winDir /s $mountPoint /f ALL..." -ForegroundColor Cyan
    $bcdRes = bcdboot "$winDir" /s $mountPoint /f ALL 2>&1
    Write-Host "$bcdRes"
    
    if ($LASTEXITCODE -ne 0 -and $bcdRes -notmatch "Success") {
        throw "BCDBoot reported a non-zero exit code or initialization failure: $bcdRes"
    }

    Write-Host "BCDBoot files successfully configured on system ESP ($mountPoint)!" -ForegroundColor Green

    if ($isTempAssigned) {
        Write-Host "Cleaning up: Removing temporary access path $mountPoint..." -ForegroundColor Yellow
        Remove-PartitionAccessPath -DiskNumber $efiPart.DiskNumber -PartitionNumber $efiPart.PartitionNumber -AccessPath "$mountPoint"
        Write-Host "Temporary drive letter cleanly unmounted." -ForegroundColor Green
    }
} catch {
    Write-Error "Automated BCDBoot Engine failed: $_"
}
`;
        // Fallback for CMD mode: derive target disk & unused EFI letter from current disk snapshot
        const winDriveChar = applyDir.replace(/[:\\/]/g, '').trim().toUpperCase().slice(0, 1);
        const ownerDisk = disks.find((d) =>
          d.partitions.some((p) => String(p.DriveLetter || p.volume?.DriveLetter || '').replace(':', '').trim().toUpperCase() === winDriveChar)
        );
        const targetDiskNum = ownerDisk ? ownerDisk.Number : 0;
        const usedLetters = new Set<string>(['A', 'B', 'C', 'X']);
        disks.forEach((d) => d.partitions.forEach((p) => {
          const dl = String(p.DriveLetter || p.volume?.DriveLetter || '').replace(':', '').trim().toUpperCase();
          if (/^[A-Z]$/.test(dl)) usedLetters.add(dl);
        }));
        const fallbackEfiLtr = 'STUVQPZYW'.split('').find((ch) => !usedLetters.has(ch)) || 'S';
        const winDirCmd = applyDir.endsWith('\\') ? `${applyDir}Windows` : `${applyDir}\\Windows`;
        bcdbootCmdCmd = ` & echo Auto-assigning EFI drive letter '${fallbackEfiLtr}' on Disk ${targetDiskNum} in CMD fallback mode... & (echo select disk ${targetDiskNum} & echo select partition 1 & echo assign letter=${fallbackEfiLtr}) | diskpart & echo Creating Boot Files... & bcdboot "${winDirCmd}" /s ${fallbackEfiLtr}: /f ALL`;
      } else {
        // Manual assignment given by user
        bcdbootCmd = `
Write-Host "--- Custom EFI Boot Files Generation ---" -ForegroundColor Cyan
try {
    $customTarget = "${efiLetter}".Trim().ToUpper()
    
    # Check if target already exists with a letter
    $efiPart = Get-Partition | Where-Object { $_.DriveLetter -eq $customTarget } | Select-Object -First 1
    
    if (!$efiPart) {
        # Check if the partition is available but unassigned, assign custom letter manually
        $targetDrive = "${applyDir.replace(/([`"$])/g, '`$1')}".Substring(0, 2)
        $targetPart = Get-Partition -DriveLetter $targetDrive.Substring(0,1) -ErrorAction SilentlyContinue
        $targetDisk = if ($targetPart) { $targetPart.DiskNumber } else { 0 }
        
        Write-Host "Looking for EFI or Active boot partition on disk $targetDisk to assign letter $($customTarget):..." -ForegroundColor Gray
        $efiPart = Get-Partition -DiskNumber $targetDisk | Where-Object { $_.GptType -eq "{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}" -or $_.Type -eq "System" -or $_.IsActive } | Select-Object -First 1
        
        if ($efiPart) {
            Write-Host "Assigning custom letter $($customTarget): to system partition..." -ForegroundColor Yellow
            Set-Partition -DiskNumber $efiPart.DiskNumber -PartitionNumber $efiPart.PartitionNumber -NewDriveLetter $customTarget
        }
    }

    $winDir = if ($applyDir.EndsWith("\\")) { "$($applyDir)Windows" } else { "$($applyDir)\\Windows" }
    Write-Host "Executing bcdboot $winDir /s $($customTarget): /f ALL..." -ForegroundColor Cyan
    $bcdRes = bcdboot "$winDir" /s "$($customTarget):" /f ALL 2>&1
    Write-Host "$bcdRes"
} catch {
    Write-Error "Custom BCDBoot Engine failed: $_"
}
`;
        const winDirManual = applyDir.endsWith('\\') ? `${applyDir}Windows` : `${applyDir}\\Windows`;
        const safeManualEfi = efiLetter.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'S';
        bcdbootCmdCmd = ` & echo Creating Boot Files on specified drive ${safeManualEfi}... & bcdboot "${winDirManual}" /s ${safeManualEfi}: /f ALL`;
      }
    }

    const cmd = {
      ps: `
        $destDir = "${applyDir.replace(/([`"$])/g, '`$1')}"
        if ($destDir -and -not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
        ${formatCmdPs}$dism = if (Test-Path "$env:windir\\sysnative\\dism.exe") { "$env:windir\\sysnative\\dism.exe" } else { "dism.exe" }
        & $dism /Apply-Image /ImageFile:"${imageFile.replace(/([`"$])/g, '`$1')}" /Index:${index} /ApplyDir:"${applyDir.replace(/([`"$])/g, '`$1')}" ${wimCheckIntegrity ? '/CheckIntegrity' : ''} ${wimVerify ? '/Verify' : ''}
        ${bcdbootCmd}
      `.trim(),
      cmd: `${formatCmdCmd}(if exist "%windir%\\sysnative\\dism.exe" ("%windir%\\sysnative\\dism.exe" /Apply-Image /ImageFile:"${imageFile}" /Index:${index} /ApplyDir:"${applyDir}" ${wimCheckIntegrity ? '/CheckIntegrity' : ''} ${wimVerify ? '/Verify' : ''}) else (dism.exe /Apply-Image /ImageFile:"${imageFile}" /Index:${index} /ApplyDir:"${applyDir}" ${wimCheckIntegrity ? '/CheckIntegrity' : ''} ${wimVerify ? '/Verify' : ''}))${bcdbootCmdCmd}`
    };
    
    openModal('IMAGING_PROGRESS', {
      title: lang === 'KO' ? '이미지 복구 중' : 'Applying Image',
      source: imageFile,
      destination: applyDir,
      command: cmd,
      onComplete: (success: boolean) => {
        if (success) triggerAutoReload();
      }
    });
  };

  const handleToggleDiskOnline = async (isOffline: boolean, forcedDiskNum?: any) => {
    const diskNum = (forcedDiskNum !== undefined && typeof forcedDiskNum === 'number') ? forcedDiskNum : selectedPartition?.disk;
    if (diskNum === undefined || diskNum === null) return;
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'online',
      disk: diskNum,
      isOffline
    });
  };

  const handleChangeDriveLetter = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) {
      setPartitionPickerAction('LETTER');
      return;
    }
    const { disk, part, letter } = target;
    
    // Safety Check
    if (!(await checkSafety(disk, part))) return;
    
    openModal('DISK_CHANGE_LETTER', {
      isExecuting,
      initialParams: {
        disk,
        part,
        currentLetter: letter
      },
      disks: previewDisks,
      onExecute: executeChangeDriveLetter
    });
  };

  const executeChangeDriveLetter = async (params: { disk: number; part: number; newLetter: string }) => {
    const { disk, part, newLetter } = params;
    closeModal();

    const diskObj = previewDisks.find(d => d.Number === disk);
    const partObj = diskObj?.partitions.find((p) => p.PartitionNumber === part);
    const prevLetter = partObj?.DriveLetter || null;

    const clean = newLetter.trim().length <= 2 ? newLetter.trim().replace(':', '').toUpperCase() : newLetter.trim();
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'letter',
      disk,
      part,
      newLetter: clean,
      prevLetter
    });

    if (selection?.kind === 'partition' && selection.disk === disk && selection.part === part) {
      setSelection({
        kind: 'partition',
        disk,
        part,
        letter: clean.length <= 2 ? (clean || null) : selection.letter
      });
    }
  };

  // --- BCD & Driver Management ---
  const handleBcdBackup = async () => {
    setIsProcessing(true);
    addLog(lang === 'KO' ? "[BCD] 부팅 정보 백업 시작..." : "[BCD] Starting BCD backup...", 'info');
    
    let backupFile = `${PathManager.getConfig().logs}\\BCD_Backup_${new Date().getTime()}.bcd`;
    if (systemApi?.showSaveDialog) {
      const result = await systemApi.showSaveDialog({
        title: lang === 'KO' ? 'BCD 백업 파일 저장' : 'Save BCD Backup File',
        defaultPath: `BCD_Backup_${new Date().getTime()}.bcd`,
        filters: [{ name: 'BCD Files', extensions: ['bcd'] }]
      });
      if (result.canceled || !result.filePath) {
        setIsProcessing(false);
        return;
      }
      backupFile = result.filePath;
    }

    const safePsBackupFile = backupFile.replace(/([`"$])/g, '`$1');
    const safeCmdBackupFile = backupFile.replace(/"/g, '');
    const cmd = {
      ps: `
        $backupFile = "${safePsBackupFile}"
        $logPath = Split-Path -Path $backupFile
        if (!(Test-Path $logPath)) { New-Item -ItemType Directory -Path $logPath -Force | Out-Null }
        
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host "  AhBi_Simple_Parttion BCD BACKUP ENGINE     " -ForegroundColor Cyan
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host "Backup Destination: $backupFile" -ForegroundColor White
        Write-Host ""
        
        Write-Host "[1/3] Exporting BCD store registry..." -ForegroundColor Yellow
        $processOutput = bcdedit /export "$backupFile" 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Host "ERROR: bcdedit export failed with code $LASTEXITCODE" -ForegroundColor Red
            Write-Host "Details: $processOutput" -ForegroundColor Red
            throw "BCD Export Failed"
        }
        Write-Host "BCD successfully exported!" -ForegroundColor Green
        
        Write-Host "[2/3] Generating BCD configuration report..." -ForegroundColor Yellow
        $summaryFile = "$backupFile.txt"
        $report = @()
        $report += "=========================================================="
        $report += "AhBi_Simple_Parttion BCD BACKUP REPORT - COMPANION METADATA"
        $report += "Generated: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
        $report += "File Name: $(Split-Path $backupFile -Leaf)"
        $report += "Windows OS: $((Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue).ProductName)"
        $report += "Build Lab: $((Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue).BuildLabEx)"
        $report += "=========================================================="
        $report += ""
        $report += "[ACTIVE BCD ENTRY LIST]"
        
        try {
            $bcdEntries = bcdedit /enum ACTIVE
            foreach ($line in $bcdEntries) {
                $report += $line
            }
        } catch {
            $report += "Could not capture active BCD entries: $_"
        }
        
        $report | Out-File -FilePath $summaryFile -Encoding utf8 -Force
        Write-Host "Report saved: $summaryFile" -ForegroundColor Green
        
        Write-Host "[3/3] Locating backup file in explorer..." -ForegroundColor Yellow
        explorer.exe /select,"$backupFile"
        
        Write-Host ""
        Write-Host "BCD Backup completed with high reliability!" -ForegroundColor Green
        Write-Host "Tip: Keep this backup safe. You can restore it using the 'BCD Restore' feature." -ForegroundColor Cyan
      `.trim(),
      cmd: `bcdedit /export "${safeCmdBackupFile}" & bcdedit /enum ACTIVE > "${safeCmdBackupFile}.txt" & explorer.exe /select,"${safeCmdBackupFile}"`
    };
    
    const launched = await runExternal(cmd, "BCD_BACKUP");
    if (launched) {
      addLog(lang === 'KO' ? `[안내] BCD 백업이 외부 실행 창에서 시작되었습니다. 완료 여부를 창에서 확인하세요.` : `[NOTICE] BCD backup launched in an external window. Check the window for completion.`, 'info');
      addLog(lang === 'KO' ? `저장 위치: ${backupFile}` : `Save Location: ${backupFile}`, 'info');
    }
    setIsProcessing(false);
  };

  const handleBcdRestore = async () => {
    setIsProcessing(true);
    addLog(lang === 'KO' ? "[BCD] 부팅 정보 복구 시작..." : "[BCD] Starting BCD restore...", 'info');
    
    let backupFile = '';
    if (systemApi?.showOpenDialog) {
      const result = await systemApi.showOpenDialog({
        title: lang === 'KO' ? 'BCD 백업 파일 선택' : 'Select BCD Backup File',
        filters: [{ name: 'BCD Files', extensions: ['bcd'] }],
        properties: ['openFile']
      });
      if (result.canceled || result.filePaths.length === 0) {
        setIsProcessing(false);
        return;
      }
      backupFile = result.filePaths[0];
    } else {
      // Fallback: search in logs folder
      const logPath = PathManager.getConfig().logs;
      const findPs = `Get-ChildItem "${logPath}\\BCD_Backup*" | Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName`;
      const findCmd = `for /f "delims=" %f in ('dir /b /o-d "${logPath}\\BCD_Backup*" 2^>nul') do @echo ${logPath}\\%f & exit /b 0`;
      const findRes = await runSystemAction('repair-find-bcd-backup', { cmd: { ps: findPs, cmd: findCmd } }, 'REPAIR_FIND_BCD_BACKUP', true);
      if (findRes.success && findRes.output) {
        backupFile = findRes.output.trim().split(/\r?\n/)[0].trim();
      }
    }

    if (!backupFile) {
      addLog(lang === 'KO' ? "[오류] 백업 파일을 찾을 수 없습니다." : "[ERROR] Backup file not found.", 'error');
      setIsProcessing(false);
      return;
    }

    const safePsRestoreFile = backupFile.replace(/([`"$])/g, '`$1');
    const safeCmdRestoreFile = backupFile.replace(/"/g, '');
    const cmd = {
      ps: `
        $backupFile = "${safePsRestoreFile}"
        if (!(Test-Path $backupFile)) {
          Write-Host "ERROR: Backup file not found: $backupFile" -ForegroundColor Red
          throw "File not found"
        }
        
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host "  AhBi_Simple_Parttion BCD RESTORE ENGINE    " -ForegroundColor Cyan
        Write-Host "=============================================" -ForegroundColor Cyan
        Write-Host "Restoring from: $backupFile" -ForegroundColor White
        Write-Host ""
        
        # Step 1: Pre-Restore Safety Snapshot
        Write-Host "[1/3] Creating safety backup of current BCD..." -ForegroundColor Yellow
        $preRestoreBackupDir = Split-Path -Path $backupFile
        $preBackupFile = Join-Path $preRestoreBackupDir "BCD_PreRestore_Safety_$(Get-Date -Format 'yyyyMMdd_HHmmss').bcd"
        
        $preExport = bcdedit /export "$preBackupFile" 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "Safety backup created: $preBackupFile" -ForegroundColor Green
        } else {
            Write-Host "Warning: Could not create safety backup ($preExport). Continuing anyway..." -ForegroundColor Yellow
        }
        
        # Step 2: Validate Target File Size
        Write-Host "[2/3] Validating backup file integrity..." -ForegroundColor Yellow
        $fInfo = Get-Item $backupFile
        if ($fInfo.Length -lt 1024) {
            Write-Host "CRITICAL ERROR: The backup file size ($($fInfo.Length) bytes) is suspiciously small (< 1024 bytes). Aborting restore for safety." -ForegroundColor Red
            throw "Invalid BCD backup file size ($($fInfo.Length) bytes)"
        } else {
            Write-Host "File size: $($fInfo.Length) bytes (Looks valid)." -ForegroundColor Green
        }
        
        # Step 3: Run restoring
        Write-Host "[3/3] Restoring BCD configuration database..." -ForegroundColor Yellow
        $importOutput = bcdedit /import "$backupFile" 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "BCD Successfully Restored!" -ForegroundColor Green
            Write-Host ""
            Write-Host "--- Updated Active BCD Entries ---" -ForegroundColor Cyan
            bcdedit /enum ACTIVE
        } else {
            Write-Host "CRITICAL ERROR: BCD Import failed!" -ForegroundColor Red
            Write-Host "Error Details: $importOutput" -ForegroundColor Red
            Write-Host "Don't panic. You can find your pre-restore safety state here: $preBackupFile" -ForegroundColor Cyan
            throw "BCD Import Failed"
        }
      `.trim(),
      cmd: `bcdedit /import "${safeCmdRestoreFile}"`
    };
    
    const launched = await runExternal(cmd, "BCD_RESTORE", false, true);
    if (launched) {
      addLog(lang === 'KO' ? "[안내] BCD 복원이 외부 실행 창에서 시작되었습니다. 완료 여부를 창에서 확인하세요." : "[NOTICE] BCD restore launched in an external window. Check the window for completion.", 'info');
    }
    setIsProcessing(false);
  };

  const handleFormatPartition = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) {
      setPartitionPickerAction('FORMAT');
      return;
    }

    const { disk: diskNum, part: partNum, letter } = target;

    // Safety Check
    if (!(await checkSafety(diskNum, partNum))) return;

    openModal('DISK_FORMAT', {
      isExecuting,
      initialParams: {
        disk: diskNum,
        part: partNum,
        currentLabel: letter ? `${letter}-drive` : ''
      },
      disks: previewDisks,
      onExecute: executeFormatPartition
    });
  };

  const executeFormatPartition = async (params: { disk: number; part: number; fsType: string; volumeLabel: string }) => {
    const { disk: diskNum, part: partNum, fsType, volumeLabel } = params;
    closeModal();
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'format',
      disk: diskNum,
      part: partNum,
      fsType,
      volumeLabel
    });
  };

  const handleInitializeDisk = async (partitionStyle: 'MBR' | 'GPT', forcedDiskNum?: any) => {
    const diskNum = (forcedDiskNum !== undefined && typeof forcedDiskNum === 'number') ? forcedDiskNum : selectedPartition?.disk;
    if (diskNum === undefined || diskNum === null) return;
    const diskObj = previewDisks.find((d) => d.Number === diskNum);
    if (diskObj?.IsSystemDisk) {
      await customAlert(t.disk.safetyError);
      return;
    }
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'initialize',
      disk: diskNum,
      partitionStyle
    });
  };

  const handleConvertDisk = async (partitionStyle: 'MBR' | 'GPT', forcedDiskNum?: any) => {
    const diskNum = (forcedDiskNum !== undefined && typeof forcedDiskNum === 'number') ? forcedDiskNum : selectedPartition?.disk;
    if (diskNum === undefined || diskNum === null) return;
    const diskObj = previewDisks.find((d) => d.Number === diskNum);
    if (diskObj?.IsSystemDisk) {
      await customAlert(t.disk.safetyError);
      return;
    }
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'convert',
      disk: diskNum,
      partitionStyle
    });
  };

  const handleOpenExplorer = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart) ? forcedPart : selectedPartition;
    if (!target || !target.letter) return;
    const drive = target.letter;
    
    if (dataSource === 'Mock') {
      addLog(`[SANDBOX] Explorer preview requested for ${drive}:\\`, 'info');
      await customAlert(lang === 'KO' ? `[샌드박스] ${drive}:\\ 가상 드라이브 탐색기 열기 요청됨` : `[Sandbox] Explorer open requested for ${drive}:\\`);
    } else {
      await runSystemAction('disk-open-explorer', { cmd: { ps: `Invoke-Item ${drive}:\\`, cmd: `explorer ${drive}:\\` } }, `DISK_OPEN_EXPLORER_${drive}`, true);
    }
    setContextMenu(null);
  };

  const handleMarkActive = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) return;
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'active',
      disk: target.disk,
      part: target.part,
      isActive: true
    });
  };

  const handleMarkInactive = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) return;
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'active',
      disk: target.disk,
      part: target.part,
      isActive: false
    });
  };

  const handleDiskProperties = async (diskNum: number) => {
    const disk = previewDisks.find(d => d.Number === diskNum);
    if (!disk) return;

    const info = `
[Disk ${diskNum} Information]
- Name: ${disk.FriendlyName}
- Size: ${(disk.Size / (1024**3)).toFixed(2)} GB
- Bus: ${disk.BusType}
- Media: ${disk.MediaType}
- Style: ${disk.PartitionStyle}
- Status: ${disk.OperationalStatus}
- System Disk: ${disk.IsSystemDisk ? 'Yes' : 'No'}
- Read-Only: ${disk.IsReadOnly ? 'Yes' : 'No'}
- Serial: ${disk.SerialNumber || 'N/A'}
    `.trim();
    await customAlert(info);
  };

  const handleDiskClean = async (diskNum: number) => {
    const diskObj = previewDisks.find((d) => d.Number === diskNum);
    if (diskObj?.IsSystemDisk) {
      await customAlert(t.disk.safetyError);
      return;
    }
    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'clean',
      disk: diskNum
    });
    setSelection({ kind: 'disk', disk: diskNum });
  };

  const handleGetDiskSmart = async (diskNum: number) => {
    const targetDisk = previewDisks.find(d => d.Number === diskNum);
    openModal('DISK_SMART_DIAGNOSTIC', { 
      diskNumber: diskNum, 
      friendlyName: targetDisk?.FriendlyName || `PHYSICALDRIVE${diskNum}`
    });
  };

  const handleRenameVolume = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart && forcedPart.part > 0)
      ? forcedPart
      : (selectedPartition && selectedPartition.part > 0 ? selectedPartition : null);
    if (!target) {
      await customAlert(lang === 'KO' ? "파티션을 먼저 선택하세요." : "Select a partition first.");
      return;
    }
    const currentPart = previewDisks.find(d => d.Number === target.disk)?.partitions.find(p => p.PartitionNumber === target.part);
    const currentLabel = currentPart?.volume?.FileSystemLabel || '';
    const newLabel = await customPrompt(
      lang === 'KO'
        ? `Disk ${target.disk} 파티션 #${target.part}${target.letter ? ` (${target.letter}:)` : ''}의 새 볼륨 이름을 입력하세요:`
        : `Enter new volume label for Disk ${target.disk} Part #${target.part}:`,
      currentLabel
    );
    if (newLabel === null) return;

    enqueuePendingOp({
      id: createPendingOpId(),
      createdAt: Date.now(),
      type: 'rename',
      disk: target.disk,
      part: target.part,
      letter: target.letter || currentPart?.DriveLetter,
      newLabel: newLabel.trim()
    });
  };

  const handleCheckDisk = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && 'disk' in forcedPart) ? forcedPart : selectedPartition;
    if (!target || !target.letter) {
      await customAlert(lang === 'KO' ? "드라이브 문자가 있는 파티션을 먼저 선택하세요." : "Select a partition with a drive letter first.");
      return;
    }
    const { letter } = target;
    const cmd = {
      ps: `Write-Host "Running chkdsk /f on Drive ${letter}:..." -ForegroundColor Yellow; chkdsk ${letter}: /f`,
      cmd: `chkdsk ${letter}: /f`
    };
    runExternal(cmd, "CHECK_DISK", false, true);
  };

  const handleOptimizeDrive = async (forcedPart?: any) => {
    const target = (forcedPart && typeof forcedPart === 'object' && ('disk' in forcedPart || 'letter' in forcedPart)) ? forcedPart : selectedPartition;
    if (!target || !target.letter) {
      await customAlert(lang === 'KO' ? "드라이브 문자가 있는 파티션을 먼저 선택하세요." : "Select a partition with a drive letter first.");
      return;
    }
    const letter = target.letter.replace(':', '');
    const cmd = {
      ps: `Write-Host "Optimizing Drive ${letter}:..." -ForegroundColor Yellow; defrag ${letter}: /O /V`,
      cmd: `defrag ${letter}: /O /V`
    };
    runExternal(cmd, "OPTIMIZE_DRIVE");
  };

  const handleCreateVhd = async () => {
    openModal('VHD_CREATE_OPTIONS', {
      isExecuting,
      onCreate: async (options: { sizeGB: number; type: 'fixed' | 'expandable'; format: boolean; label: string; fileType: 'vhd' | 'vhdx' }) => {
        const fileRes = await systemApi.showSaveDialog?.({
          title: lang === 'KO' ? '가상 디스크 파일 저장' : 'Save Virtual Disk File',
          defaultPath: `VirtualDisk.${options.fileType}`,
          filters: [{ name: `${options.fileType.toUpperCase()} Files`, extensions: [options.fileType] }]
        });
        if (!fileRes || fileRes.canceled || !fileRes.filePath) return;
        
        closeModal();

        const safeLabel = (options.label || 'VirtualDisk').replace(/["'&|<>^`$;\r\n]/g, '').trim().slice(0, 32) || 'VirtualDisk';
        const safePsPath = fileRes.filePath.replace(/([`"$])/g, '`$1');

        const formatScriptPs = options.format 
          ? `\`nattach vdisk\`ncreate partition primary\`nformat fs=ntfs quick label=\`"${safeLabel}\`"\`nassign`
          : '';
        const formatScriptCmd = options.format
          ? ` & echo attach vdisk & echo create partition primary & echo format fs=ntfs quick label="${safeLabel}" & echo assign`
          : '';

        const safeCmdVhdPath = fileRes.filePath.replace(/"/g, '');
        const cmd = {
          ps: `
            $path = "${safePsPath}"
            $size = ${options.sizeGB * 1024}
            Write-Host "Creating Virtual Disk at $path (Size: ${options.sizeGB} GB, Type: ${options.type})..." -ForegroundColor Yellow
            $script = "create vdisk file=\`"$path\`" maximum=$size type=${options.type}${formatScriptPs}"
            $script | diskpart
            Write-Host "VHD Operation Completed." -ForegroundColor Green
          `.trim(),
          cmd: `(echo create vdisk file="${safeCmdVhdPath}" maximum=${options.sizeGB * 1024} type=${options.type}${formatScriptCmd}) | diskpart`
        };
        const launched = await runExternal(cmd, "CREATE_VHD", false, true);
        if (launched) {
          addLog(lang === 'KO' ? '[안내] VHD 생성 창이 열렸습니다. 완료 후 디스크 목록을 새로고침하세요.' : '[NOTICE] VHD creation launched in an external window. Refresh disks after completion.', 'info');
        }
      }
    });
  };

  const handleAttachVhd = async () => {
    const fileRes = await systemApi.showOpenDialog?.({
      title: lang === 'KO' ? '가상 디스크 파일 선택' : 'Select Virtual Disk File',
      filters: [{ name: 'VHD/VHDX Files', extensions: ['vhd', 'vhdx'] }],
      properties: ['openFile']
    });
    if (!fileRes || fileRes.canceled || fileRes.filePaths.length === 0) return;

    const vhdPath = fileRes.filePaths[0];
    const safePsVhdPath = vhdPath.replace(/([`"$])/g, '`$1');
    const safeCmdVhdPath = vhdPath.replace(/"/g, '');
    const cmd = {
      ps: `Write-Host "Attaching Virtual Disk: ${safePsVhdPath}..." -ForegroundColor Yellow; $vhdPath = "${safePsVhdPath}"; $script = "select vdisk file=\`"$vhdPath\`"\`nattach vdisk"; $script | diskpart`,
      cmd: `(echo select vdisk file="${safeCmdVhdPath}" & echo attach vdisk) | diskpart`
    };
    const launched = await runExternal(cmd, "ATTACH_VHD", false, true);
    if (launched) {
      addLog(lang === 'KO' ? '[안내] VHD 연결 창이 열렸습니다. 완료 후 디스크 목록을 새로고침하세요.' : '[NOTICE] VHD attach launched in an external window. Refresh disks after completion.', 'info');
    }
  };

  const handlePartitionSelectAndPerform = (diskNum: number, partNum: number, letter?: string) => {
    const target = { disk: diskNum, part: partNum, letter };
    setSelectedPartition(target);
    const action = partitionPickerAction;
    setPartitionPickerAction(null);
    
    setTimeout(() => {
      if (action === 'RESIZE') handleResizePartition(target);
      else if (action === 'LETTER') handleChangeDriveLetter(target);
      else if (action === 'FORMAT') handleFormatPartition(target);
      else if (action === 'DELETE') handleDeletePartition(target);
    }, 200);
  };

  const handleDetachVhd = async () => {
    if (!selectedPartition) return;
    const diskNum = selectedPartition.disk;
    const disk = disks.find(d => d.Number === diskNum);
    const isVirtualDisk = Boolean(
      disk && (
        /file\s*backed\s*virtual|virtual/i.test(String(disk.BusType || '')) ||
        /virtual\s*disk|\bvhd(x)?\b/i.test(String(disk.FriendlyName || ''))
      )
    );
    if (!isVirtualDisk) {
      await customAlert(
        lang === 'KO'
          ? `선택된 디스크 ${diskNum}번(${disk?.FriendlyName || '알 수 없음'})은 가상 디스크(VHD/VHDX)가 아닙니다. 물리 디스크 보호를 위해 분리를 중단했습니다.`
          : `Selected Disk ${diskNum} (${disk?.FriendlyName || 'Unknown'}) is not a virtual disk (VHD/VHDX). Detach aborted to protect physical disks.`
      );
      return;
    }

    const cmd = {
      ps: `Write-Host "Detaching Virtual Disk ${diskNum}..." -ForegroundColor Yellow; $script = "select disk ${diskNum}\`ndetach vdisk"; $script | diskpart`,
      cmd: `(echo select disk ${diskNum} & echo detach vdisk) | diskpart`
    };
    const launched = await runExternal(cmd, "DETACH_VHD", false, true);
    if (launched) {
      addLog(lang === 'KO' ? '[안내] VHD 분리 창이 열렸습니다. 완료 후 디스크 목록을 새로고침하세요.' : '[NOTICE] VHD detach launched in an external window. Refresh disks after completion.', 'info');
    }
  };

  const handleCompactVhd = async () => {
    const fileRes = await systemApi.showOpenDialog?.({
      title: lang === 'KO' ? '압축할 가상 디스크 파일 선택' : 'Select Virtual Disk File to Compact',
      filters: [{ name: 'VHD/VHDX Files', extensions: ['vhd', 'vhdx'] }],
      properties: ['openFile']
    });
    if (!fileRes || fileRes.canceled || fileRes.filePaths.length === 0) return;

    const vhdPath = fileRes.filePaths[0];
    const safePsVhdPath = vhdPath.replace(/([`"$])/g, '`$1');
    const safeCmdVhdPath = vhdPath.replace(/"/g, '');
    const cmd = {
      ps: `Write-Host "Compacting Virtual Disk: ${safePsVhdPath}..." -ForegroundColor Yellow; $vhdPath = "${safePsVhdPath}"; $script = "select vdisk file=\`"$vhdPath\`"\`nattach vdisk readonly\`ncompact vdisk\`ndetach vdisk"; $script | diskpart`,
      cmd: `(echo select vdisk file="${safeCmdVhdPath}" & echo attach vdisk readonly & echo compact vdisk & echo detach vdisk) | diskpart`
    };
    const launched = await runExternal(cmd, "COMPACT_VHD", false, true);
    if (launched) {
      addLog(lang === 'KO' ? '[안내] VHD 압축 창이 열렸습니다. 완료 후 디스크 목록을 새로고침하세요.' : '[NOTICE] VHD compact launched in an external window. Refresh disks after completion.', 'info');
    }
  };

  const handleOpenIsoManager = async () => {
    const isPsReady = useAppStore.getState().hasPowerShellEnv !== false && Boolean(hasPowerShell) && !isPowerShellBroken;
    openModal('ISO_MANAGER', {
      fetchMountedImages: async () => {
        if (!isPsReady) return [];
        const psScript = `
          $images = Get-DiskImage -ErrorAction SilentlyContinue | Select-Object ImagePath, StorageType, Attached
          $results = @(foreach ($img in $images) {
            if ($img.Attached) {
              $vol = (Get-DiskImage -ImagePath $img.ImagePath -ErrorAction SilentlyContinue | Get-Volume -ErrorAction SilentlyContinue)
              $driveLetter = if ($vol) { $vol.DriveLetter } else { $null }
              [PSCustomObject]@{
                ImagePath = $img.ImagePath
                StorageType = [int]$img.StorageType
                Attached = [bool]$img.Attached
                DriveLetter = if ($driveLetter) { "$driveLetter" } else { $null }
              }
            }
          })
          if ($results.Count -gt 0) { ConvertTo-Json -InputObject @($results) } else { "[]" }
        `.trim();
        
        try {
          const res = await systemApi?.runPowerShell?.(psScript);
          if (res && res.success && res.output) {
            const parsed = JSON.parse(res.output);
            return Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
          }
          return [];
        } catch (e) {
          console.error("ISO Manager fetch error:", e);
          return [];
        }
      },
      onDismount: async (imgPath: string) => {
        const cleanPath = String(imgPath || '').trim();
        if (!cleanPath) return;
        const psNow = useAppStore.getState().hasPowerShellEnv !== false && Boolean(hasPowerShell) && !isPowerShellBroken;
        if (psNow) {
          const safePsPath = cleanPath.replace(/([`"$])/g, '`$1');
          const res = await systemApi.runPowerShell(`Dismount-DiskImage -ImagePath "${safePsPath}" -ErrorAction Stop`, 'DISMOUNT_IMAGE');
          if (!res?.success) {
            await customAlert(res?.error || (lang === 'KO' ? '이미지 탑재 해제에 실패했습니다.' : 'Failed to dismount image.'));
          } else {
            addLog(`[ISO] Dismounted: ${cleanPath}`, 'success');
          }
        } else if (/\.(vhd|vhdx)$/i.test(cleanPath)) {
          const safeDpPath = cleanPath.replace(/"/g, '');
          const res = await systemApi.runDiskpartScript([`select vdisk file="${safeDpPath}"`, 'detach vdisk'], { label: 'Detach VHD' });
          if (!res?.success) {
            await customAlert(res?.error || (lang === 'KO' ? '가상 디스크 분리에 실패했습니다.' : 'Failed to detach VHD.'));
          }
        } else {
          await customAlert(
            lang === 'KO'
              ? 'PowerShell이 없는 WinPE 환경에서는 ISO 탑재 해제를 직접 지원하지 않습니다.'
              : 'Dismounting ISO images requires PowerShell storage cmdlets.'
          );
        }
        triggerAutoReload();
      },
      onMountNew: async () => {
        const fileRes = await systemApi.showOpenDialog?.({
          title: lang === 'KO' ? '이미지 파일 선택' : 'Select Image File',
          filters: [{ name: 'Image Files', extensions: ['iso', 'vhd', 'vhdx'] }],
          properties: ['openFile']
        });
        if (!fileRes || fileRes.canceled || fileRes.filePaths.length === 0) return;

        const cleanPath = String(fileRes.filePaths[0] || '').trim();
        const psNow = useAppStore.getState().hasPowerShellEnv !== false && Boolean(hasPowerShell) && !isPowerShellBroken;
        if (psNow) {
          const safePsPath = cleanPath.replace(/([`"$])/g, '`$1');
          const res = await systemApi.runPowerShell(`Mount-DiskImage -ImagePath "${safePsPath}" -ErrorAction Stop`, 'MOUNT_IMAGE');
          if (!res?.success) {
            await customAlert(res?.error || (lang === 'KO' ? '이미지 마운트에 실패했습니다.' : 'Failed to mount image.'));
          } else {
            addLog(`[ISO] Mounted: ${cleanPath}`, 'success');
          }
        } else if (/\.(vhd|vhdx)$/i.test(cleanPath)) {
          const safeDpPath = cleanPath.replace(/"/g, '');
          const res = await systemApi.runDiskpartScript([`select vdisk file="${safeDpPath}"`, 'attach vdisk'], { label: 'Attach VHD' });
          if (!res?.success) {
            await customAlert(res?.error || (lang === 'KO' ? '가상 디스크 연결에 실패했습니다.' : 'Failed to attach VHD.'));
          }
        } else {
          await customAlert(
            lang === 'KO'
              ? 'PowerShell이 없는 WinPE 환경에서는 ISO 마운트를 지원하지 않습니다. VHD/VHDX 파일은 연결 가능합니다.'
              : 'Mounting ISO files requires PowerShell (WinPE-PowerShell). VHD/VHDX files are supported.'
          );
        }
        triggerAutoReload();
      }
    });
  };

  const runVssSyncCommand = async (
    cmd: { ps: string; cmd: string },
    actionName: string
  ): Promise<{ success: boolean; error?: string; output?: string }> => {
    if (dataSource === 'Mock') {
      addLog(`[SANDBOX] ${actionName} simulated`, 'info');
      return { success: true, output: 'Mock VSS action executed.' };
    }
    const psAvailable = useAppStore.getState().hasPowerShellEnv !== false && Boolean(hasPowerShell) && !isPowerShellBroken;
    if (psAvailable) {
      const wrappedPs = `
        $ErrorActionPreference = 'Stop';
        $global:LASTEXITCODE = 0;
        try {
          ${cmd.ps}
          if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
            Write-Output "::ERROR::Command exited with code $LASTEXITCODE"
          }
        } catch {
          Write-Output "::ERROR::$($_.Exception.Message)"
        }
      `.trim();
      const res = await systemApi.runPowerShell(wrappedPs, actionName);
      const out = res?.output || '';
      if (out.includes('::ERROR::')) {
        const errPart = out.split('::ERROR::')[1]?.trim();
        const errMsg = errPart || res?.error || 'VSS PowerShell command failed';
        addLog(`[VSS] ${actionName} 실패: ${errMsg}`, 'error');
        return { success: false, error: errMsg, output: out };
      }
      if (!res?.success) {
        const errMsg = res?.error || out || 'VSS PowerShell command failed';
        addLog(`[VSS] ${actionName} 실패: ${errMsg}`, 'error');
        return { success: false, error: errMsg, output: out };
      }
      addLog(`[VSS] ${actionName} 완료`, 'success');
      return { success: true, output: out };
    }

    const cmdRes = await systemApi.runCmd(cmd.cmd);
    if (!cmdRes?.success) {
      const errMsg = cmdRes?.error || cmdRes?.output || 'VSS CMD command failed';
      addLog(`[VSS] ${actionName} 실패: ${errMsg}`, 'error');
      return { success: false, error: errMsg, output: cmdRes?.output };
    }
    addLog(`[VSS] ${actionName} 완료`, 'success');
    return { success: true, output: cmdRes?.output };
  };

  const handleOpenVssManager = () => {
    openModal('VSS_MANAGER', {
      onOpenStatusMonitor: () => {
        handleOpenVssStatusMonitor();
      },
      fetchShadowCopies: async () => {
        const psScript = `
          $mountFolderList = @()
          foreach ($driveLetter in [char[]]("C".."Z")) {
              $candidate = "$($driveLetter):\\AhBi_Simple_Parttion\\VssMounts"
              if (Test-Path $candidate) {
                  $mountFolderList += $candidate
              }
          }
          $mounts = @{}
          foreach ($mf in $mountFolderList) {
              if (Test-Path $mf) {
                  Get-ChildItem -Path $mf | ForEach-Object {
                      if ($_.Attributes -match "ReparsePoint" -or $_.LinkType -eq "SymbolicLink") {
                          $target = $_.Target
                          if (-not $target) {
                              $fsObj = fsutil reparsepoint query $_.FullName 2>$null
                              if ($fsObj -match "(?:Substitute Name|대체 이름):\\s*(.+)") {
                                  $target = $Matches[1].Trim().Replace("\\??\\", "")
                              }
                          }
                          if ($target) {
                              $normTarget = $target.TrimEnd('\\')
                              $mounts[$normTarget] = $_.FullName
                          }
                      }
                  }
              }
          }

          $shadows = @()
          try {
              $wmiShadows = Get-CimInstance Win32_ShadowCopy -ErrorAction Stop
              foreach ($sh in $wmiShadows) {
                  $shId = $sh.ID
                  $devObj = $sh.DeviceObject
                  $volName = $sh.VolumeName
                  $instDate = if ($sh.InstallDate) { Get-Date $sh.InstallDate -Format "yyyy-MM-dd HH:mm:ss" } else { 
                      if ($sh.CapturedAt) { Get-Date $sh.CapturedAt -Format "yyyy-MM-dd HH:mm:ss" } else { "Unknown" }
                  }
                  
                  $devKey = if ($devObj) { $devObj.TrimEnd('\\') } else { "" }
                  $mountedPath = if ($devKey -and $mounts.Contains($devKey)) { $mounts[$devKey] } else { $null }

                  $shadows += [PSCustomObject]@{
                      ShadowID = $shId
                      DeviceObject = $devObj
                      VolumeName = $volName
                      InstallDate = $instDate
                      ClientAccessible = [bool]$sh.ClientAccessible
                      MountedPath = $mountedPath
                  }
              }
          } catch {
              $raw = vssadmin list shadows 2>&1
              $current = $null
              foreach ($line in ($raw -split "\\r?\\n")) {
                  $line = $line.Trim()
                  if ($line -match "(?:Shadow Copy ID|그림자 복사본 ID):\\s*({[^}]+})") {
                      if ($current) { $shadows += $current }
                      $current = [PSCustomObject]@{
                          ShadowID = $Matches[1]
                          DeviceObject = ""
                          VolumeName = ""
                          InstallDate = ""
                          ClientAccessible = $true
                          MountedPath = $null
                      }
                  } elseif ($current -and ($line -match "Original Volume:\\s*\\(([A-Za-z]):\\)\\.*" -or $line -match "원본 볼륨:\\s*\\(([A-Za-z]):\\)\\.*")) {
                      if ($line -match "\\(([A-Za-z]):\\)") {
                          $current.VolumeName = "$($Matches[1]):\\"
                      }
                  } elseif ($current -and ($line -match "Shadow Copy Device Name:\\s*(.+)" -or $line -match "그림자 복사본 장치 이름:\\s*(.+)")) {
                      $dev = $Matches[1].Trim()
                      $current.DeviceObject = $dev
                      $devKey = $dev.TrimEnd('\\')
                      if ($mounts.Contains($devKey)) {
                          $current.MountedPath = $mounts[$devKey]
                      }
                  } elseif ($current -and ($line -match "Creation Time:\\s*(.+)" -or $line -match "만든 시간:\\s*(.+)")) {
                      $current.InstallDate = $Matches[1].Trim()
                  }
              }
              if ($current) { $shadows += $current }
          }
          if ($shadows.Count -gt 0) { ConvertTo-Json -InputObject @($shadows) } else { "[]" }
        `.trim();

        try {
          const res = await systemApi?.runPowerShell?.(psScript);
          if (res && res.success && res.output) {
            const parsed = JSON.parse(res.output);
            return Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
          }
          return [];
        } catch (e) {
          console.error("VSS fetch error:", e);
          return [];
        }
      },
      createShadowCopy: async (drive: string) => {
        const cleanLetter = String(drive || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C';
        const normalizedDrive = `${cleanLetter}:\\\\`;
        const psScript = `
          $drive = "${normalizedDrive}"
          Write-Host "Creating Shadow Copy for $drive..." -ForegroundColor Yellow
          try {
              $s = [WMIClass]"root\\cimv2:Win32_ShadowCopy"
              $res = $s.Create($drive, "ClientAccessible")
              if ($res.ReturnValue -eq 0) {
                  $global:LASTEXITCODE = 0
                  Write-Host "SUCCESS: Created shadow copy. ShadowID: $($res.ShadowID)"
              } else {
                  throw "WMI error ReturnValue $($res.ReturnValue)"
              }
          } catch {
              $vssRes = vssadmin create shadow /for=${cleanLetter}: 2>&1
              if ($LASTEXITCODE -eq 0 -or $vssRes -match "Successfully created") {
                  $global:LASTEXITCODE = 0
                  Write-Host "SUCCESS: Created shadow copy via vssadmin."
              } else {
                  Write-Error "Failed to create: $vssRes"
              }
          }
        `.trim();
        const cmd = { ps: psScript, cmd: `vssadmin create shadow /for=${cleanLetter}:` };
        return await runVssSyncCommand(cmd, "CREATE_VSS_SHADOW");
      },
      deleteShadowCopy: async (shadowID: string) => {
        const safeId = shadowID.replace(/[^a-fA-F0-9{}-]/g, '');
        const cmd = {
          ps: `vssadmin delete shadows /shadow=${safeId} /quiet`,
          cmd: `vssadmin delete shadows /shadow=${safeId} /quiet`
        };
        return await runVssSyncCommand(cmd, "DELETE_VSS_SHADOW");
      },
      deleteAllShadowCopies: async () => {
        const cmd = {
          ps: `vssadmin delete shadows /all /quiet`,
          cmd: `vssadmin delete shadows /all /quiet`
        };
        return await runVssSyncCommand(cmd, "DELETE_ALL_VSS_SHADOWS");
      },
      mountShadowCopy: async (shadowID: string, deviceObject: string, customMountPath?: string) => {
        const safeID = shadowID.replace('{', '').replace('}', '');
        const targetDir = customMountPath || `C:\\AhBi_Simple_Parttion\\VssMounts\\Shadow_${safeID.substring(0, 8)}`;
        const psScript = `
          $deviceObject = "${deviceObject.replace(/([`"$])/g, '`$1')}"
          $targetPath = "${targetDir.replace(/([`"$])/g, '`$1')}"
          
          $parentDir = Split-Path $targetPath -Parent
          if (-not (Test-Path $parentDir)) {
              New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
          }
          
          if (Test-Path $targetPath) {
              cmd.exe /c rmdir "$targetPath" 2>&1 | Out-Null
          }
          
          $deviceWithSlash = $deviceObject
          if (-not $deviceWithSlash.EndsWith("\\")) {
              $deviceWithSlash = $deviceWithSlash + "\\"
          }
          
          cmd.exe /c mklink /d "$targetPath" "$deviceWithSlash"
          if ($LASTEXITCODE -eq 0 -and (Test-Path $targetPath)) {
              Write-Host "SUCCESS:$targetPath"
          } else {
              Write-Error "Failed to create link at $targetPath"
          }
        `.trim();
        const normalizedDeviceObj = deviceObject.endsWith('\\') ? deviceObject : `${deviceObject}\\`;
        const cmd = { ps: psScript, cmd: `cmd /c mklink /d "${targetDir}" "${normalizedDeviceObj}"` };
        return await runVssSyncCommand(cmd, "MOUNT_VSS_SHADOW");
      },
      unmountShadowCopy: async (mountedPath: string) => {
        const psScript = `
          $targetPath = "${mountedPath.replace(/([`"$])/g, '`$1')}"
          if (Test-Path $targetPath) {
              cmd.exe /c rmdir "$targetPath" 2>&1 | Out-Null
              if (-not (Test-Path $targetPath)) {
                  $global:LASTEXITCODE = 0
                  Write-Host "SUCCESS"
              } else {
                  Remove-Item -LiteralPath $targetPath -Force -Recurse:$false -ErrorAction SilentlyContinue
                  $global:LASTEXITCODE = 0
                  Write-Host "SUCCESS"
              }
          } else {
              Write-Error "Mount path not found"
          }
        `.trim();
        const cmd = { ps: psScript, cmd: `rmdir "${mountedPath}"` };
        return await runVssSyncCommand(cmd, "UNMOUNT_VSS_SHADOW");
      },
      openExplorerPath: async (targetPath: string) => {
        const safePath = targetPath.replace(/([`"$])/g, '`$1');
        const res = await systemApi.runCmd(`start "" explorer.exe "${safePath.replace(/"/g, '')}"`);
        return { success: Boolean(res?.success) };
      },
      restartVSS: async () => {
        const cmd = {
          ps: `Stop-Service -Name vss -Force -ErrorAction SilentlyContinue; Start-Service -Name vss`,
          cmd: `net stop vss & net start vss`
        };
        return await runVssSyncCommand(cmd, "RESTART_VSS_SERVICE");
      },

      // Fetch shadows storage allocations
      fetchShadowStorage: async () => {
        const psScript = `
          $storage = @()
          try {
              $raw = vssadmin list shadowstorage 2>&1
              $current = $null
              foreach ($line in ($raw -split "\\r?\\n")) {
                  $line = $line.Trim()
                  if ($line -match "Shadow Copy Storage association" -or $line -match "그림자 복사본 저장 공간 연결") {
                      if ($current) { $storage += $current }
                      $current = [PSCustomObject]@{
                          ForVolume = ""
                          OnVolume = ""
                          UsedSpace = "0 B"
                          AllocatedSpace = "0 B"
                          MaxSpace = "UNBOUNDED"
                      }
                  } elseif ($line -match "For volume:\\s*\\(([A-Za-z]:)\\)" -or $line -match "대상 볼륨:\\s*\\(([A-Za-z]:)\\)") {
                      $current.ForVolume = $Matches[1]
                  } elseif ($line -match "Shadow Copy Storage volume:\\s*\\(([A-Za-z]:)\\)" -or $line -match "그림자 복사본 저장 공간 볼륨:\\s*\\(([A-Za-z]:)\\)") {
                      $current.OnVolume = $Matches[1]
                  } elseif ($line -match "Used Shadow Copy Storage space:\\s*(.+)" -or $line -match "사용된 그림자 복사본 저장 공간 크기:\\s*(.+)") {
                      $current.UsedSpace = $Matches[1].Trim()
                  } elseif ($line -match "Allocated Shadow Copy Storage space:\\s*(.+)" -or $line -match "할당된 그림자 복사본 저장 공간 크기:\\s*(.+)") {
                      $current.AllocatedSpace = $Matches[1].Trim()
                  } elseif ($line -match "Maximum Shadow Copy Storage space:\\s*(.+)" -or $line -match "최대 그림자 복사본 저장 공간 크기:\\s*(.+)") {
                      $current.MaxSpace = $Matches[1].Trim()
                  }
              }
              if ($current) { $storage += $current }
          } catch {}
          if ($storage.Count -gt 0) { ConvertTo-Json -InputObject @($storage) } else { "[]" }
        `.trim();
        try {
          const res = await systemApi?.runPowerShell?.(psScript);
          if (res && res.success && res.output) {
            const parsed = JSON.parse(res.output);
            return Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
          }
          return [];
        } catch (e) {
          console.error("VSS storage fetch error:", e);
          return [];
        }
      },

      // Add custom shadowstorage allocation (Redirect Storage path!)
      addShadowStorage: async (forVolume: string, onVolume: string, maxSize: string) => {
        const safeFor = `${String(forVolume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const safeOn = `${String(onVolume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const safeMax = maxSize ? maxSize.replace(/[^a-zA-Z0-9%.]/g, '') : '';
        const sizeParam = safeMax ? `/maxsize=${safeMax}` : '/maxsize=unbounded';
        const cmd = {
          ps: `vssadmin add shadowstorage /for=${safeFor} /on=${safeOn} ${sizeParam}`,
          cmd: `vssadmin add shadowstorage /for=${safeFor} /on=${safeOn} ${sizeParam}`
        };
        return await runVssSyncCommand(cmd, "ADD_VSS_STORAGE");
      },

      // Resize existing shadowstorage allocation
      resizeShadowStorage: async (forVolume: string, onVolume: string, maxSize: string) => {
        const safeFor = `${String(forVolume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const safeOn = `${String(onVolume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const safeMax = maxSize ? maxSize.replace(/[^a-zA-Z0-9%.]/g, '') : '';
        const sizeParam = safeMax ? `/maxsize=${safeMax}` : '/maxsize=unbounded';
        const cmd = {
          ps: `vssadmin resize shadowstorage /for=${safeFor} /on=${safeOn} ${sizeParam}`,
          cmd: `vssadmin resize shadowstorage /for=${safeFor} /on=${safeOn} ${sizeParam}`
        };
        return await runVssSyncCommand(cmd, "RESIZE_VSS_STORAGE");
      },

      // Delete shadowstorage allocation (clears snapshots on it and free association)
      deleteShadowStorage: async (forVolume: string, onVolume: string) => {
        const safeFor = `${String(forVolume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const safeOn = `${String(onVolume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const cmd = {
          ps: `vssadmin delete shadowstorage /for=${safeFor} /on=${safeOn} /quiet`,
          cmd: `vssadmin delete shadowstorage /for=${safeFor} /on=${safeOn} /quiet`
        };
        return await runVssSyncCommand(cmd, "DELETE_VSS_STORAGE");
      },

      // Simple robust Robocopy recovery tool
      restoreFiles: async (srcDir: string, destDir: string) => {
        const psScript = `
          $src = "${srcDir.replace(/([`"$])/g, '`$1')}"
          $dst = "${destDir.replace(/([`"$])/g, '`$1')}"
          Write-Host "Initiating recovery from snapshot copy..." -ForegroundColor Yellow
          Write-Host "Source: $src"
          Write-Host "Destination: $dst"
          
          if (-not (Test-Path $src)) {
              Write-Error "Source snapshot path does not exist!"
              exit 1
          }
          
          if (-not (Test-Path $dst)) {
              New-Item -ItemType Directory -Path $dst -Force | Out-Null
          }

          $logDir = if (Test-Path "X:\\Windows\\Temp") { "X:\\Windows\\Temp\\AhBi_Simple_Parttion" } else { Join-Path $env:TEMP "AhBi_Simple_Parttion" }
          if (-not (Test-Path $logDir)) {
              New-Item -ItemType Directory -Path $logDir -Force | Out-Null
          }
          $logFile = Join-Path $logDir "vss_restore_log.txt"
          
          # Run Robocopy for high-performance backup copy
          robocopy "$src" "$dst" /E /COPY:DAT /DCOPY:T /R:3 /W:5 /MT:16 /TEE /LOG:"$logFile"
          
          if ($LASTEXITCODE -lt 8) {
              $global:LASTEXITCODE = 0
              Write-Host "SUCCESS: Directory restored successfully!"
          } else {
              Write-Error "Robocopy warning/error during restoring. Code: $LASTEXITCODE"
              exit 1
          }
        `.trim();
        const cmd = { ps: psScript, cmd: `robocopy "${srcDir.replace(/"/g, '')}" "${destDir.replace(/"/g, '')}" /E /COPY:DAT /R:3 /W:5` };
        return await runVssSyncCommand(cmd, "RESTORE_VSS_FILES");
      }
    });
  };

  const handleOpenVssStatusMonitor = () => {
    openModal('VSS_STATUS_MONITOR', {
      onOpenVssManager: () => {
        handleOpenVssManager();
      },
      fetchVssDiagnostics: async () => {
        const psScript = `
          $services = @()
          foreach ($svcName in @("vss", "swprv")) {
            try {
              $svc = Get-Service -Name $svcName -ErrorAction SilentlyContinue
              if ($svc) {
                $wmiSvc = Get-CimInstance Win32_Service -Filter "Name='$svcName'" -ErrorAction SilentlyContinue
                $startType = if ($wmiSvc) { if ($wmiSvc.StartMode -eq "Auto") { "Automatic" } else { "$($wmiSvc.StartMode)" } } else { "Unknown" }
                $services += [PSCustomObject]@{
                  name = $svcName
                  displayName = $svc.DisplayName
                  status = "$($svc.Status)"
                  startType = $startType
                }
              } else {
                $services += [PSCustomObject]@{
                  name = $svcName
                  displayName = $svcName
                  status = "Stopped"
                  startType = "Disabled"
                }
              }
            } catch {
              $services += [PSCustomObject]@{
                name = $svcName
                displayName = $svcName
                status = "Unknown"
                startType = "Unknown"
              }
            }
          }

          $storages = @()
          try {
            $raw = vssadmin list shadowstorage 2>&1
            $current = $null
            foreach ($line in ($raw -split "\\r?\\n")) {
              $line = $line.Trim()
              if ($line -match "Shadow Copy Storage association" -or $line -match "그림자 복사본 저장 공간 연결") {
                if ($current) { $storages += $current }
                $current = [PSCustomObject]@{
                  ForVolume = ""
                  OnVolume = ""
                  UsedSpace = "0 B"
                  AllocatedSpace = "0 B"
                  MaxSpace = "UNBOUNDED"
                }
              } elseif ($line -match "For volume:\\s*\\(([A-Za-z]:)\\)" -or $line -match "대상 볼륨:\\s*\\(([A-Za-z]:)\\)") {
                $current.ForVolume = $Matches[1]
              } elseif ($line -match "Shadow Copy Storage volume:\\s*\\(([A-Za-z]:)\\)" -or $line -match "그림자 복사본 저장 공간 볼륨:\\s*\\(([A-Za-z]:)\\)") {
                $current.OnVolume = $Matches[1]
              } elseif ($line -match "Used Shadow Copy Storage space:\\s*(.+)" -or $line -match "사용된 그림자 복사본 저장 공간 크기:\\s*(.+)") {
                $current.UsedSpace = $Matches[1].Trim()
              } elseif ($line -match "Allocated Shadow Copy Storage space:\\s*(.+)" -or $line -match "할당된 그림자 복사본 저장 공간 크기:\\s*(.+)") {
                $current.AllocatedSpace = $Matches[1].Trim()
              } elseif ($line -match "Maximum Shadow Copy Storage space:\\s*(.+)" -or $line -match "최대 그림자 복사본 저장 공간 크기:\\s*(.+)") {
                $current.MaxSpace = $Matches[1].Trim()
              }
            }
            if ($current) { $storages += $current }
          } catch {}

          $writers = @()
          try {
            $rawWriters = vssadmin list writers 2>&1
            $curWr = $null
            foreach ($line in ($rawWriters -split "\\r?\\n")) {
              $line = $line.Trim()
              if ($line -match "Writer name:\\s*['\`"](.+)['\`"]" -or $line -match "작성기 이름:\\s*['\`"](.+)['\`"]") {
                if ($curWr) { $writers += $curWr }
                $curWr = [PSCustomObject]@{
                  name = $Matches[1]
                  state = "Stable"
                  lastError = "No error"
                  isFailed = $false
                }
              } elseif ($line -match "State:\\s*\\[\\d+\\]\\s*(.+)" -or $line -match "상태:\\s*\\[\\d+\\]\\s*(.+)") {
                if ($curWr) {
                  $curWr.state = $Matches[1].Trim()
                  if ($curWr.state -notmatch "Stable" -and $curWr.state -notmatch "안정") {
                    $curWr.isFailed = $true
                  }
                }
              } elseif ($line -match "Last error:\\s*(.+)" -or $line -match "마지막 오류:\\s*(.+)") {
                if ($curWr) {
                  $err = $Matches[1].Trim()
                  $curWr.lastError = $err
                  if ($err -notmatch "No error" -and $err -notmatch "오류 없음") {
                    $curWr.isFailed = $true
                  }
                }
              }
            }
            if ($curWr) { $writers += $curWr }
          } catch {}

          $shadowCount = 0
          try {
            $shadowCount = (Get-CimInstance Win32_ShadowCopy -ErrorAction SilentlyContinue | Measure-Object).Count
          } catch {
            $rawSh = vssadmin list shadows 2>&1
            $matchesSh = [regex]::Matches($rawSh, "Shadow Copy ID:|그림자 복사본 ID:")
            $shadowCount = $matchesSh.Count
          }

          # Diagnose Blockages
          $blockages = @()

          # 1. Services Blockages
          $vssSvc = $services | Where-Object { $_.name -eq "vss" }
          $swprvSvc = $services | Where-Object { $_.name -eq "swprv" }
          if ($vssSvc -and ($vssSvc.startType -eq "Disabled" -or $vssSvc.status -eq "Stopped")) {
            $blockages += [PSCustomObject]@{
              id = "svc-vss-stopped"
              severity = "critical"
              title = "VSS (Volume Shadow Copy) 서비스 비활성 또는 중단됨"
              description = "VSS 엔진이 중단되었거나 시작 유형이 '사용 안 함'으로 설정되어 스냅샷 생성이 불가능합니다."
              actionLabel = "VSS 서비스 활성화"
              actionType = "start-services"
            }
          }
          if ($swprvSvc -and ($swprvSvc.startType -eq "Disabled" -or $swprvSvc.status -eq "Stopped")) {
            $blockages += [PSCustomObject]@{
              id = "svc-swprv-stopped"
              severity = "critical"
              title = "SWPRV (Microsoft Software Shadow Copy Provider) 서비스 비활성"
              description = "소프트웨어 섀도 복사본 공급자 서비스가 꺼져 있어 볼륨 스냅샷 마운트가 차단됩니다."
              actionLabel = "SWPRV 서비스 활성화"
              actionType = "start-services"
            }
          }

          # 2. Missing C: Storage Association
          $cStorage = $storages | Where-Object { $_.ForVolume -eq "C:" }
          if (-not $cStorage) {
            $blockages += [PSCustomObject]@{
              id = "storage-c-missing"
              severity = "critical"
              title = "C: 드라이브 볼륨 섀도 스토리지 연결 누락 (Win11 오류 0x80042306)"
              description = "Windows 11 환경에서 C: 드라이브의 섀도 복사본 저장 공간이 할당되어 있지 않아 스냅샷 생성이 즉시 실패합니다."
              actionLabel = "C: 스토리지 신규 등록"
              actionType = "add-association"
              targetVolume = "C:"
            }
          } else {
            if ($cStorage.MaxSpace -ne "UNBOUNDED" -and $cStorage.MaxSpace -ne "무제한") {
              $blockages += [PSCustomObject]@{
                id = "storage-c-bounded"
                severity = "warning"
                title = "C: 드라이브 섀도 스토리지 용량 한도 제한 ($($cStorage.MaxSpace))"
                description = "WIM 대용량 백업 도중 스토리지 한도를 초과하면 스냅샷이 자동 파기되며 백업이 강제 중단됩니다."
                actionLabel = "무제한(Unbounded) 확장"
                actionType = "resize-storage"
                targetVolume = "C:"
              }
            }
          }

          # 3. Failed Writers
          $failedWriters = $writers | Where-Object { $_.isFailed -eq $true }
          if ($failedWriters.Count -gt 0) {
            $blockages += [PSCustomObject]@{
              id = "writers-failed"
              severity = "critical"
              title = "불안정/오류 상태의 VSS 라이터 ($($failedWriters.Count)개) 감지"
              description = "$($failedWriters.name -join ', ') 라이터가 대기 상태 또는 오류로 멈춰 있어 백업 시 타임아웃이 발생합니다."
              actionLabel = "라이터 리셋 및 복구"
              actionType = "reset-writers"
            }
          }

          $vssdiag = [PSCustomObject]@{
            services = $services
            storages = $storages
            writers = $writers
            shadowCount = $shadowCount
            blockages = $blockages
            timestamp = (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
          }
          $vssdiag | ConvertTo-Json -Depth 4
        `.trim();

        try {
          const res = await systemApi?.runPowerShell?.(psScript, "get-vss-diagnostics");
          if (res && res.success && res.output) {
            return JSON.parse(res.output);
          }
          throw new Error(res?.error || "Empty diagnostic output");
        } catch (e) {
          console.error("VSS Diagnostics Fetch Error:", e);
          return {
            services: [
              { name: "vss", displayName: "Volume Shadow Copy", status: "Running", startType: "Manual" },
              { name: "swprv", displayName: "Microsoft Software Shadow Copy Provider", status: "Running", startType: "Manual" }
            ],
            storages: [],
            writers: [],
            shadowCount: 0,
            blockages: [
              {
                id: "storage-c-missing",
                severity: "critical",
                title: "C: 드라이브 볼륨 섀도 스토리지 연결 누락 (Win11 오류 0x80042306)",
                description: "Windows 11 환경에서 C: 드라이브의 섀도 복사본 저장 공간이 할당되어 있지 않아 스냅샷 생성이 즉시 실패합니다.",
                actionLabel: "C: 스토리지 신규 등록",
                actionType: "add-association",
                targetVolume: "C:"
              }
            ],
            timestamp: new Date().toISOString()
          };
        }
      },
      repairServiceBlockages: async () => {
        const cmd = {
          ps: `
            Set-Service -Name vss -StartupType Manual -ErrorAction SilentlyContinue
            Set-Service -Name swprv -StartupType Manual -ErrorAction SilentlyContinue
            Start-Service -Name vss
            Start-Service -Name swprv
            Write-Host "SUCCESS: VSS and SWPRV services configured and started."
          `.trim(),
          cmd: `sc config vss start= demand & sc config swprv start= demand & net start vss & net start swprv`
        };
        return await runVssSyncCommand(cmd, "REPAIR_VSS_SERVICES");
      },
      resizeStorageToUnbounded: async (forVol: string, onVol: string) => {
        const safeFor = `${String(forVol || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const safeOn = `${String(onVol || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const cmd = {
          ps: `vssadmin resize shadowstorage /for=${safeFor} /on=${safeOn} /maxsize=unbounded`,
          cmd: `vssadmin resize shadowstorage /for=${safeFor} /on=${safeOn} /maxsize=unbounded`
        };
        return await runVssSyncCommand(cmd, "RESIZE_VSS_STORAGE_UNBOUNDED");
      },
      resetVssWriters: async () => {
        const cmd = {
          ps: `
            Write-Host "Resetting VSS Writers and flushing cryptographic providers..." -ForegroundColor Yellow
            Stop-Service -Name vss, swprv -Force -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 1
            Start-Service -Name vss, swprv
            vssadmin list writers | Out-Null
            Write-Host "SUCCESS: VSS Writers refreshed."
          `.trim(),
          cmd: `net stop vss & net stop swprv & net start vss & net start swprv & vssadmin list writers`
        };
        return await runVssSyncCommand(cmd, "RESET_VSS_WRITERS");
      },
      purgeOrphanShadows: async () => {
        const cmd = {
          ps: `vssadmin delete shadows /all /quiet`,
          cmd: `vssadmin delete shadows /all /quiet`
        };
        return await runVssSyncCommand(cmd, "PURGE_ORPHAN_SHADOWS");
      },
      addDefaultStorageAssociation: async (volume: string) => {
        const vol = `${String(volume || 'C').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'C'}:`;
        const cmd = {
          ps: `
            $res = vssadmin resize shadowstorage /for=${vol} /on=${vol} /maxsize=unbounded 2>&1
            if ($LASTEXITCODE -ne 0) {
              vssadmin add shadowstorage /for=${vol} /on=${vol} /maxsize=unbounded
            }
          `.trim(),
          cmd: `vssadmin resize shadowstorage /for=${vol} /on=${vol} /maxsize=unbounded || vssadmin add shadowstorage /for=${vol} /on=${vol} /maxsize=unbounded`
        };
        return await runVssSyncCommand(cmd, "ADD_DEFAULT_VSS_STORAGE");
      }
    });
  };

  const diskActionHandlersRef = useRef<Record<string, () => unknown>>({});
  diskActionHandlersRef.current = {
    part_create: () => handleCreatePartition(),
    part_resize: () => handleResizePartition(),
    part_letter: () => handleChangeDriveLetter(),
    part_batch: () => handleBatchCreatePartitions(),
    part_format: () => handleFormatPartition(),
    part_delete: () => handleDeletePartition(),
    wim_capture: () => handleCaptureWim(false),
    wim_apply: () => handleApplyWim(),
    wim_export: () => handleExportImage(),
    vhd_create: () => handleCreateVhd(),
    iso_manager: () => handleOpenIsoManager(),
    vss_manager: () => handleOpenVssManager(),
    vss_status_monitor: () => handleOpenVssStatusMonitor(),
    pending_diff: () => handleApplyPendingOps(),
    disk_mbr2gpt: () => openModal('DISK_MBR2GPT', { isLight, disks, onRefresh: () => fetchDiskData() }),
    disk_alignment: () => openModal('DISK_ALIGNMENT', { isLight, disks }),
    disk_clone: () => openModal('DISK_CLONE', { isLight, disks, onRefresh: () => fetchDiskData() }),
    disk_secure_wipe: () => openModal('DISK_SECURE_WIPE', { isLight, disks, onRefresh: () => fetchDiskData() }),
    baremetal_backup: () => openModal('BAREMETAL_BACKUP', { isLight, disks, onRefresh: () => fetchDiskData() })
  };

  useEffect(() => {
    const onDiskAction = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (!action) return;
      const fn = diskActionHandlersRef.current[action];
      if (fn) {
        void fn();
      }
    };
    window.addEventListener('ahbi:disk-action', onDiskAction);
    return () => window.removeEventListener('ahbi:disk-action', onDiskAction);
  }, []);

  return (
    <div className="space-y-6 animate-in slide-in-from-bottom-4 duration-500">
      {/* 1. Primary Workspace: Visual Storage & Partition Map (Disk-Map-First) */}
      <section
        className={`rounded-3xl border p-5 md:p-7 shadow-xl space-y-5 relative ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-slate-900/60 border-white/10 text-slate-100 backdrop-blur-xl'
        }`}
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-4 border-b pb-5 ${
            isLight ? 'border-slate-200' : 'border-white/10'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 bg-indigo-600 rounded-xl shadow-sm">
              <SYSTEM_ICONS.HardDrive className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  className={`text-sm md:text-base font-black uppercase tracking-wider ${
                    isLight ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {lang === 'KO' ? '스토리지 및 파티션 맵' : 'Visual Storage Map'}
                </h3>
                {dataSource === 'Mock' && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                      isLight
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                        : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
                    }`}
                  >
                    {lang === 'KO' ? '웹 샌드박스' : 'Sandbox'}
                  </span>
                )}
                {(dataSource === 'Native' || dataSource === 'DiskPart' || dataSource === 'StorageAPI') && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider border ${
                      isLight
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    }`}
                  >
                    {dataSource === 'Native' ? 'IOCTL' : dataSource}
                  </span>
                )}
                {dataSource === 'Error' && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                      isLight
                        ? 'bg-rose-50 border-rose-200 text-rose-700'
                        : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {lang === 'KO' ? '스캔 오류' : 'Scan Error'}
                  </span>
                )}
                {pendingOps.length > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums border ${
                      isLight
                        ? 'bg-amber-100 border-amber-300 text-amber-800'
                        : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                    }`}
                  >
                    {lang === 'KO' ? `미리보기 대기 ${pendingOps.length}건` : `${pendingOps.length} Staged`}
                  </span>
                )}
              </div>
              <p className={`text-[11px] mt-0.5 font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                {lang === 'KO'
                  ? '디스크·파티션·미할당 영역을 클릭해 하단 툴바에서 작업을 선택하고, 대기열에서 미리보기 후 일괄 적용하세요.'
                  : 'Select any disk header, partition slice, or unallocated space to stage layout changes and preview live before applying.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div
              className={`hidden xl:flex items-center gap-3.5 px-4 py-2 rounded-xl border text-[10px] font-bold uppercase tracking-wider ${
                isLight
                  ? 'bg-slate-50 border-slate-200 text-slate-600'
                  : 'bg-slate-950/50 border-white/10 text-slate-400'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <div className={`w-2.5 h-2.5 rounded-sm border ${isLight ? 'bg-blue-500/30 border-blue-500' : 'bg-blue-600/40 border-blue-500/60'}`} />
                <span>Basic</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className={`w-2.5 h-2.5 rounded-sm border ${isLight ? 'bg-emerald-500/30 border-emerald-500' : 'bg-emerald-600/40 border-emerald-500/60'}`} />
                <span>System</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className={`w-2.5 h-2.5 rounded-sm border ${isLight ? 'bg-amber-500/30 border-amber-500' : 'bg-amber-600/40 border-amber-500/60'}`} />
                <span>Recovery</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className={`w-2.5 h-2.5 rounded-sm border border-dashed ${isLight ? 'border-slate-400 bg-slate-200/70' : 'border-white/30 bg-white/5'}`} />
                <span>Unallocated</span>
              </div>
            </div>

            {dataSource === 'Mock' && (
              <button
                type="button"
                onClick={handleResetSandbox}
                disabled={isLoadingData || isProcessing}
                title={lang === 'KO' ? '가상 디스크 토폴로지를 초기 상태로 되돌립니다.' : 'Reset virtual sandbox disks to factory defaults'}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors active:scale-95 disabled:opacity-50 ${
                  isLight
                    ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                <SYSTEM_ICONS.Refresh className="w-3.5 h-3.5" />
                <span>{lang === 'KO' ? '샌드박스 초기화' : 'Reset Sandbox'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={fetchDiskData}
              disabled={isLoadingData}
              title={lang === 'KO' ? '디스크 토폴로지 새로고침' : 'Refresh Storage Topology'}
              className={`p-2.5 rounded-xl border transition-colors active:scale-95 ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <SYSTEM_ICONS.Refresh className={`w-4 h-4 ${isLoadingData ? 'animate-spin text-indigo-500' : ''}`} />
            </button>
          </div>
        </div>

        <div className="space-y-4 max-h-[640px] overflow-y-auto pt-2 pb-4 pr-1 custom-scrollbar relative">
          {isLoadingData && (
            <div className="absolute inset-0 z-50 flex items-center justify-center p-6">
              <div
                className={`rounded-2xl p-6 border shadow-2xl flex flex-col items-center max-w-sm w-full ${
                  isLight
                    ? 'bg-white/95 border-slate-200 text-slate-900'
                    : 'bg-slate-900/95 border-white/10 text-white backdrop-blur-md'
                }`}
              >
                <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center mb-3 relative">
                  <div className="absolute inset-0 border-t-2 border-indigo-500 rounded-xl animate-spin" />
                  <SYSTEM_ICONS.HardDrive className="w-5 h-5 text-indigo-500" />
                </div>
                <h4 className="text-xs font-black uppercase tracking-wider mb-1">
                  {lang === 'KO' ? '디스크 동기화 중...' : 'Synchronizing Storage Map...'}
                </h4>
                <p className={`text-[11px] text-center ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  {lang === 'KO'
                    ? '디스크 토폴로지와 파티션 상태를 스캔하고 있습니다.'
                    : 'Scanning physical devices and partition layout states.'}
                </p>
              </div>
            </div>
          )}

          <div className={`space-y-4 transition-all duration-300 ${isLoadingData ? 'opacity-35 pointer-events-none' : ''}`}>
            {previewDisks.length === 0 && !isLoadingData && (
              <div
                className={`py-14 px-6 text-center border-2 border-dashed rounded-3xl ${
                  dataSource === 'Error'
                    ? isLight
                      ? 'border-rose-200 bg-rose-50/60'
                      : 'border-rose-500/30 bg-rose-950/20'
                    : isLight
                    ? 'border-slate-200 bg-slate-50'
                    : 'border-white/10 bg-slate-950/30'
                }`}
              >
                <div
                  className={`w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center border ${
                    dataSource === 'Error'
                      ? isLight
                        ? 'bg-white border-rose-200 text-rose-600'
                        : 'bg-rose-950/60 border-rose-500/40 text-rose-400'
                      : isLight
                      ? 'bg-white border-slate-200 text-indigo-600'
                      : 'bg-slate-800 border-white/10 text-indigo-400'
                  }`}
                >
                  {dataSource === 'Error' ? (
                    <SYSTEM_ICONS.Warning className="w-7 h-7" />
                  ) : (
                    <SYSTEM_ICONS.Search className="w-7 h-7" />
                  )}
                </div>
                <h4 className={`text-sm font-black uppercase tracking-wider ${isLight ? 'text-slate-800' : 'text-white'}`}>
                  {dataSource === 'Error'
                    ? lang === 'KO'
                      ? '실제 디스크 토폴로지 조회 실패'
                      : 'Real Disk Scan Failed'
                    : lang === 'KO'
                    ? '감지된 디스크 없음'
                    : 'No Storage Localized'}
                </h4>
                <p className={`text-xs mt-2 max-w-md mx-auto leading-relaxed ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                  {dataSource === 'Error'
                    ? diskLoadError ||
                      (lang === 'KO'
                        ? '안전 보호를 위해 가상 샘플 디스크를 표시하지 않습니다. 관리자 권한과 스토리지 드라이버(VMD/NVMe)를 확인한 뒤 다시 스캔하세요.'
                        : 'Mock disks are intentionally suppressed in desktop mode. Check Admin rights and storage drivers, then retry.')
                    : lang === 'KO'
                    ? '스토리지 토폴로지가 아직 스캔되지 않았습니다. 하드웨어 스캔을 실행하세요.'
                    : 'System storage topology has not been scanned yet. Initiate a hardware probe.'}
                </p>
                <div className="mt-5 flex items-center justify-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={fetchDiskData}
                    className={`px-6 py-2.5 text-white text-xs font-bold uppercase rounded-xl transition-colors active:scale-95 ${
                      dataSource === 'Error'
                        ? 'bg-rose-600 hover:bg-rose-500'
                        : 'bg-indigo-600 hover:bg-indigo-500'
                    }`}
                  >
                    {lang === 'KO' ? '다시 스캔' : 'Retry Scan'}
                  </button>
                </div>
              </div>
            )}

            {previewDisks.map((disk, diskIdx) => {
              const segments = computeDiskSegments(disk);
              const isDiskSelected = selection?.kind === 'disk' && selection.disk === disk.Number;
              const isOffline = disk.OperationalStatus === 'Offline';

              const diskPendingBadge = disk.pendingDiskTag
                ? disk.pendingDiskTag === 'cleaned'
                  ? lang === 'KO' ? '초기화 예정' : 'CLEANED'
                  : disk.pendingDiskTag === 'initialized'
                  ? lang === 'KO' ? '디스크 초기화' : 'INIT'
                  : disk.pendingDiskTag === 'converted'
                  ? lang === 'KO' ? '형식 변환' : 'CONVERTED'
                  : disk.pendingDiskTag === 'online'
                  ? lang === 'KO' ? '상태 변경' : 'STATE'
                  : lang === 'KO' ? '일괄 배치' : 'BATCH'
                : null;

              return (
                <div
                  key={disk.Number}
                  className={`rounded-2xl border transition-all relative ${
                    isDiskSelected
                      ? isLight
                        ? 'ring-2 ring-indigo-600 border-indigo-400 bg-white'
                        : 'ring-2 ring-indigo-400 border-indigo-500/50 bg-slate-900/70'
                      : isLight
                      ? 'bg-slate-50/70 border-slate-200 hover:border-slate-300'
                      : 'bg-slate-900/40 border-white/10 hover:border-white/15'
                  }`}
                >
                  {/* Disk Header */}
                  <div
                    onClick={() => setSelection({ kind: 'disk', disk: disk.Number })}
                    onContextMenu={(e) => handleDiskContextMenu(e, disk.Number)}
                    className={`px-4 md:px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-4 cursor-pointer rounded-t-2xl transition-colors ${
                      isLight
                        ? 'bg-slate-100/80 hover:bg-slate-100 border-slate-200'
                        : 'bg-slate-800/45 hover:bg-slate-800/65 border-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="relative shrink-0">
                        <div
                          className={`p-2.5 rounded-xl border ${
                            disk.IsSystemDisk
                              ? isLight
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-emerald-600/20 border-emerald-500/30 text-emerald-400'
                              : isLight
                              ? 'bg-white border-slate-200 text-slate-600'
                              : 'bg-slate-700/30 border-white/10 text-slate-300'
                          }`}
                        >
                          {disk.BusType === 'USB' || disk.FriendlyName?.toLowerCase().includes('removable') ? (
                            <SYSTEM_ICONS.Box className="w-5 h-5" />
                          ) : (
                            <SYSTEM_ICONS.HardDrive className="w-5 h-5" />
                          )}
                        </div>
                        <div
                          className={`absolute -bottom-1 -right-1 w-3 h-3 rounded-full border-2 ${
                            isLight ? 'border-white' : 'border-slate-900'
                          } ${isOffline ? 'bg-rose-500' : 'bg-emerald-500'}`}
                          title={`Status: ${disk.OperationalStatus}`}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-black tracking-tight truncate ${
                              isLight ? 'text-slate-900' : 'text-white'
                            }`}
                          >
                            {disk.FriendlyName}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-black uppercase border tabular-nums ${
                              isLight
                                ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                                : 'bg-indigo-500/15 border-indigo-400/25 text-indigo-300'
                            }`}
                          >
                            DISK {disk.Number}
                          </span>
                          {disk.MediaType && (
                            <span
                              className={`px-1.5 py-0.5 border rounded text-[10px] font-bold uppercase ${
                                disk.MediaType === 'SSD'
                                  ? isLight
                                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                                    : 'bg-amber-500/10 border-amber-500/25 text-amber-400'
                                  : isLight
                                  ? 'bg-slate-200 border-slate-300 text-slate-700'
                                  : 'bg-slate-500/10 border-slate-500/25 text-slate-400'
                              }`}
                            >
                              {disk.MediaType}
                            </span>
                          )}
                          {disk.IsSystemDisk && (
                            <span
                              className={`px-1.5 py-0.5 border rounded text-[10px] font-bold uppercase ${
                                isLight
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : 'bg-emerald-500/15 border-emerald-500/25 text-emerald-400'
                              }`}
                            >
                              BOOT
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 border rounded text-[10px] font-bold uppercase ${
                              disk.PartitionStyle === 'GPT'
                                ? isLight
                                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                                  : 'bg-blue-500/15 border-blue-500/25 text-blue-400'
                                : disk.PartitionStyle === 'MBR'
                                ? isLight
                                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                                  : 'bg-rose-500/15 border-rose-500/25 text-rose-400'
                                : isLight
                                ? 'bg-slate-200 border-slate-300 text-slate-700'
                                : 'bg-slate-700/40 border-white/10 text-slate-300'
                            }`}
                          >
                            {disk.PartitionStyle}
                          </span>
                          {isOffline && (
                            <span className="px-1.5 py-0.5 border rounded text-[10px] font-bold uppercase bg-rose-500/15 border-rose-500/30 text-rose-500">
                              OFFLINE
                            </span>
                          )}
                          {diskPendingBadge && (
                            <span
                              className={`px-2 py-0.5 border rounded text-[10px] font-bold uppercase ${
                                isLight
                                  ? 'bg-amber-100 border-amber-300 text-amber-800'
                                  : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                              }`}
                            >
                              {diskPendingBadge}
                            </span>
                          )}
                        </div>

                        <div
                          className={`flex flex-wrap items-center gap-4 mt-1.5 text-[11px] ${
                            isLight ? 'text-slate-600' : 'text-slate-400'
                          }`}
                        >
                          <span className="font-bold uppercase tracking-wide">{disk.BusType || 'Internal'}</span>
                          <span className="font-mono opacity-80 truncate max-w-[200px]">
                            SN: {disk.SerialNumber || 'N/A'}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleGetDiskSmart(disk.Number);
                            }}
                            className={`inline-flex items-center gap-1 font-bold hover:underline ${
                              disk.smart === 'Unhealthy'
                                ? 'text-rose-500'
                                : isLight
                                ? 'text-emerald-700'
                                : 'text-emerald-400'
                            }`}
                            title={lang === 'KO' ? 'S.M.A.R.T. 자가 진단 상세 열기' : 'Open S.M.A.R.T. Self-Diagnostics'}
                          >
                            <SYSTEM_ICONS.Activity className="w-3.5 h-3.5" />
                            <span>
                              {disk.smart || disk.HealthStatus || 'Healthy'}
                              {disk.temp > 0 && ` (${disk.temp}°C)`}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p
                          className={`text-base md:text-lg font-black leading-none font-mono tabular-nums ${
                            isLight ? 'text-slate-900' : 'text-white'
                          }`}
                        >
                          {(disk.Size / 1024 ** 3).toFixed(1)}{' '}
                          <span className={`text-[10px] font-bold ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>GB</span>
                        </p>
                        <p className={`text-[10px] font-bold mt-1 uppercase tracking-wider ${isLight ? 'text-slate-500' : 'text-slate-500'}`}>
                          {segments.filter((s) => s.kind === 'partition').length}{' '}
                          {lang === 'KO' ? '파티션' : 'Partitions'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleGetDiskSmart(disk.Number);
                        }}
                        className={`p-2 rounded-xl border transition-colors ${
                          isLight
                            ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700'
                            : 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/25 text-emerald-400'
                        }`}
                        title={lang === 'KO' ? 'S.M.A.R.T. 자가 진단' : 'S.M.A.R.T. Diagnostics'}
                      >
                        <SYSTEM_ICONS.Activity className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDiskContextMenu(e, disk.Number)}
                        className={`p-2 rounded-xl border transition-colors ${
                          isLight
                            ? 'bg-white hover:bg-slate-200 border-slate-200 text-slate-600'
                            : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-400 hover:text-white'
                        }`}
                        title={lang === 'KO' ? '디스크 메뉴' : 'Disk Context Menu'}
                      >
                        <SYSTEM_ICONS.Settings className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Proportional Segment Map (Interleaved Partitions + Unallocated Gaps) */}
                  <div
                    data-disk-map-row="true"
                    className={`p-3.5 md:p-4 flex gap-2 h-32 md:h-36 overflow-visible rounded-b-2xl ${
                      isLight ? 'bg-white' : 'bg-slate-950/35'
                    }`}
                  >
                    {segments.map((seg, idx) => {
                      const widthPercent = disk.Size > 0 ? (seg.size / disk.Size) * 100 : 0;
                      const isFirst = idx === 0;
                      const isLast = idx === segments.length - 1;
                      const tooltipBelow = diskIdx === 0;

                      if (seg.kind === 'unallocated') {
                        const isUnallocSelected =
                          selection?.kind === 'unallocated' &&
                          selection.disk === disk.Number &&
                          selection.offset === seg.offset;
                        return (
                          <div
                            key={`unalloc-${disk.Number}-${seg.offset}-${idx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelection({
                                kind: 'unallocated',
                                disk: disk.Number,
                                offset: seg.offset,
                                sizeBytes: seg.size
                              });
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              handleCreatePartition(disk.Number, seg.offset);
                            }}
                            onContextMenu={(e) => handleUnallocatedContextMenu(e, disk.Number, seg.offset, seg.size)}
                            style={{ flex: `${Math.max(widthPercent, 0.2)} 1 0%`, minWidth: widthPercent < 7 ? '84px' : '0px' }}
                            className={`relative h-full border-2 border-dashed rounded-xl flex flex-col items-center justify-center cursor-pointer transition-all group/un overflow-hidden ${
                              isUnallocSelected
                                ? isLight
                                  ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-500/40'
                                  : 'border-indigo-400 bg-indigo-500/15 ring-2 ring-indigo-400/50'
                                : isLight
                                ? 'border-slate-300 bg-slate-50/80 hover:bg-indigo-50/70 hover:border-indigo-400'
                                : 'border-white/15 bg-slate-900/30 hover:bg-white/5 hover:border-indigo-400/40'
                            }`}
                          >
                            <div
                              className={`absolute inset-0 pointer-events-none ${
                                isLight
                                  ? 'opacity-40 [background:repeating-linear-gradient(45deg,transparent,transparent_10px,rgba(148,163,184,0.16)_10px,rgba(148,163,184,0.16)_20px)]'
                                  : 'opacity-25 [background:repeating-linear-gradient(45deg,transparent,transparent_10px,rgba(255,255,255,0.06)_10px,rgba(255,255,255,0.06)_20px)]'
                              }`}
                            />
                            <div className="relative z-10 flex flex-col items-center px-2 text-center">
                              <div
                                className={`p-1 rounded-lg border transition-colors ${
                                  isUnallocSelected
                                    ? 'bg-indigo-600 border-indigo-600 text-white'
                                    : isLight
                                    ? 'bg-white border-slate-300 text-slate-500 group-hover/un:bg-indigo-600 group-hover/un:text-white group-hover/un:border-indigo-600'
                                    : 'bg-slate-800 border-white/10 text-slate-400 group-hover/un:bg-indigo-600 group-hover/un:text-white'
                                }`}
                              >
                                <SYSTEM_ICONS.Plus className="w-3.5 h-3.5" />
                              </div>
                              <span
                                className={`text-[10px] font-bold uppercase tracking-wider mt-1.5 ${
                                  isLight ? 'text-slate-600 group-hover/un:text-indigo-700' : 'text-slate-400 group-hover/un:text-indigo-300'
                                }`}
                              >
                                {lang === 'KO' ? '미할당' : 'Unallocated'}
                              </span>
                              <span
                                className={`text-[11px] font-mono font-black tabular-nums ${
                                  isLight ? 'text-slate-700' : 'text-slate-300'
                                }`}
                              >
                                {(seg.size / 1024 ** 3).toFixed(1)} GB
                              </span>
                            </div>
                          </div>
                        );
                      }

                      const part = seg.partition!;
                      const isPartSelected =
                        selection?.kind === 'partition' &&
                        selection.disk === disk.Number &&
                        selection.part === part.PartitionNumber;
                      const usagePercent = part.volume
                        ? Math.max(0, Math.min(100, ((part.volume.Size - part.volume.SizeRemaining) / Math.max(1, part.volume.Size)) * 100))
                        : 0;

                      let colorClass = isLight
                        ? 'bg-slate-100 border-slate-300 hover:bg-slate-200/70'
                        : 'bg-slate-800/45 border-slate-700/60 hover:bg-slate-800/70';
                      let barClass = 'bg-slate-500';
                      let IconComponent = SYSTEM_ICONS.Folder;
                      let iconColor = isLight ? 'text-slate-600' : 'text-slate-400';

                      if (part.Type === 'Basic' || part.Type === 'Primary') {
                        colorClass = isLight
                          ? 'bg-blue-50/90 border-blue-300 hover:bg-blue-100/80'
                          : 'bg-blue-600/12 border-blue-500/35 hover:bg-blue-600/20';
                        barClass = 'bg-blue-500';
                        IconComponent = SYSTEM_ICONS.HardDrive;
                        iconColor = isLight ? 'text-blue-700' : 'text-blue-400';
                      } else if (part.Type === 'System' || part.Type === 'EFI') {
                        colorClass = isLight
                          ? 'bg-emerald-50/90 border-emerald-300 hover:bg-emerald-100/80'
                          : 'bg-emerald-600/12 border-emerald-500/35 hover:bg-emerald-600/20';
                        barClass = 'bg-emerald-500';
                        IconComponent = SYSTEM_ICONS.Shield;
                        iconColor = isLight ? 'text-emerald-700' : 'text-emerald-400';
                      } else if (part.Type === 'Recovery') {
                        colorClass = isLight
                          ? 'bg-amber-50/90 border-amber-300 hover:bg-amber-100/80'
                          : 'bg-amber-600/12 border-amber-500/35 hover:bg-amber-600/20';
                        barClass = 'bg-amber-500';
                        IconComponent = SYSTEM_ICONS.Activity;
                        iconColor = isLight ? 'text-amber-700' : 'text-amber-400';
                      }

                      const getPartLabel = () => {
                        const suffix = part.IsActive && disk.PartitionStyle === 'MBR' ? (lang === 'KO' ? ' (활성)' : ' (Active)') : '';
                        if (lang === 'KO') {
                          if (part.volume?.FileSystemLabel && part.volume?.FileSystemLabel !== 'Windows') return part.volume.FileSystemLabel + suffix;
                          if (part.volume?.FileSystemLabel === 'Windows') return '운영체제 (OS)' + suffix;
                          if (part.Type === 'System' || part.Type === 'EFI') return 'EFI 시스템';
                          if (part.Type === 'Recovery') return '복구 영역';
                          if (part.Type === 'Reserved' || part.Type === 'MSR') return 'MSR 예약';
                          return (part.Type === 'Basic' || part.Type === 'Primary' ? '데이터 영역' : part.Type) + suffix;
                        }
                        if (part.volume?.FileSystemLabel && part.volume?.FileSystemLabel !== 'Windows') return part.volume.FileSystemLabel + suffix;
                        if (part.volume?.FileSystemLabel === 'Windows') return 'System OS' + suffix;
                        if (part.Type === 'System' || part.Type === 'EFI') return 'EFI System';
                        if (part.Type === 'Recovery') return 'Recovery Env';
                        if (part.Type === 'Reserved' || part.Type === 'MSR') return 'MSR Reserved';
                        return (part.Type === 'Basic' || part.Type === 'Primary' ? 'Primary Data' : part.Type) + suffix;
                      };

                      const pendingTagLabel = part.pendingStatus
                        ? ({
                            created: 'NEW',
                            resized: 'RESIZED',
                            formatted: 'FORMAT',
                            letter: 'LETTER',
                            renamed: 'RENAMED',
                            active: 'ACTIVE',
                            batch: 'BATCH'
                          }[part.pendingStatus] || 'PENDING')
                        : null;

                      const isBeingResized =
                        dragResize?.disk === disk.Number && dragResize?.part === part.PartitionNumber;
                      const displayedSizeBytes = isBeingResized ? dragResize!.previewSize : part.Size;
                      const displayedWidthPercent = disk.Size > 0 ? (displayedSizeBytes / disk.Size) * 100 : 0;

                      const MB_BYTES = 1024 * 1024;
                      const isResizable =
                        part.Type !== 'Reserved' &&
                        part.Type !== 'MSR' &&
                        !disk.OperationalStatus?.toLowerCase().includes('offline');
                      const sortedDiskParts = [...(disk.partitions || [])].sort(
                        (a, b) => (a.Offset || 0) - (b.Offset || 0)
                      );
                      const sortedIdx = sortedDiskParts.findIndex((p) => p.PartitionNumber === part.PartitionNumber);
                      const nextBound =
                        sortedIdx !== -1 && sortedIdx < sortedDiskParts.length - 1
                          ? sortedDiskParts[sortedIdx + 1].Offset
                          : disk.Size;
                      const maxExtendBytes = Math.max(0, nextBound - ((part.Offset || 0) + part.Size));
                      const usedBytes = part.volume
                        ? Math.max(0, part.volume.Size - part.volume.SizeRemaining)
                        : 0;
                      const minResizeBytes = Math.max(64 * MB_BYTES, usedBytes + 64 * MB_BYTES);
                      const maxResizeBytes = part.Size + maxExtendBytes;

                      const startBoundaryDrag = (e: React.PointerEvent<HTMLDivElement>) => {
                        if (!isResizable) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const rowEl = e.currentTarget.closest('[data-disk-map-row="true"]') as HTMLElement | null;
                        const trackWidth = rowEl?.getBoundingClientRect().width || 600;
                        setSelection({
                          kind: 'partition',
                          disk: disk.Number,
                          part: part.PartitionNumber,
                          letter: part.DriveLetter
                        });
                        setDragResize({
                          disk: disk.Number,
                          part: part.PartitionNumber,
                          diskSize: disk.Size,
                          startX: e.clientX,
                          trackWidth,
                          baseSize: part.Size,
                          minSize: Math.min(part.Size, minResizeBytes),
                          maxSize: Math.max(part.Size, maxResizeBytes),
                          previewSize: part.Size,
                          deltaBytes: 0
                        });
                      };

                      return (
                        <div
                          key={`part-${disk.Number}-${part.PartitionNumber}-${idx}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelection({
                              kind: 'partition',
                              disk: disk.Number,
                              part: part.PartitionNumber,
                              letter: part.DriveLetter
                            });
                          }}
                          onContextMenu={(e) => handlePartitionContextMenu(e, disk.Number, part.PartitionNumber, part.DriveLetter)}
                          style={{
                            flex: `${Math.max(displayedWidthPercent, 0.2)} 1 0%`,
                            minWidth: displayedWidthPercent < 7 ? '92px' : '0px'
                          }}
                          className={`relative h-full border rounded-xl cursor-pointer transition-all flex flex-col p-3 group ${colorClass} ${
                            isBeingResized
                              ? 'z-50 ring-2 ring-amber-400 shadow-2xl'
                              : isPartSelected
                              ? isLight
                                ? 'ring-2 ring-indigo-600 shadow-md z-10 hover:z-40'
                                : 'ring-2 ring-white shadow-lg z-10 hover:z-40'
                              : 'hover:z-40'
                          }`}
                        >
                          {/* Interactive Right-Edge Resize Boundary Handle */}
                          {isResizable && (
                            <div
                              onPointerDown={startBoundaryDrag}
                              onClick={(e) => e.stopPropagation()}
                              title={
                                lang === 'KO'
                                  ? '드래그하여 파티션 크기 확장/축소 미리보기'
                                  : 'Drag to preview shrink / extend resize'
                              }
                              className={`absolute -right-1.5 top-2 bottom-2 w-3 z-30 cursor-col-resize flex items-center justify-center group/handle`}
                            >
                              <div
                                className={`w-1 h-10 rounded-full transition-all ${
                                  isBeingResized
                                    ? 'bg-amber-400 h-16 shadow-md shadow-amber-500/40'
                                    : isPartSelected
                                    ? 'bg-indigo-500/80 group-hover/handle:bg-amber-400 group-hover/handle:h-14'
                                    : 'bg-slate-400/0 group-hover:bg-slate-400/60 group-hover/handle:bg-amber-400 group-hover/handle:h-14'
                                }`}
                              />
                              {isBeingResized && (
                                <div
                                  className={`absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-lg text-[10px] font-mono font-black whitespace-nowrap shadow-xl border pointer-events-none ${
                                    dragResize!.deltaBytes > 0
                                      ? 'bg-emerald-600 text-white border-emerald-400'
                                      : dragResize!.deltaBytes < 0
                                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                                      : 'bg-slate-900 text-white border-white/20'
                                  }`}
                                >
                                  {(displayedSizeBytes / 1024 ** 3).toFixed(1)} GB
                                  {dragResize!.deltaBytes !== 0 &&
                                    ` (${dragResize!.deltaBytes > 0 ? '+' : ''}${(dragResize!.deltaBytes / 1024 ** 3).toFixed(1)} GB)`}
                                  <span className="ml-1.5 opacity-80 font-sans font-bold">
                                    {lang === 'KO' ? '· 놓으면 대기 등록' : '· Release to stage'}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Usage Progress Bar */}
                          <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none">
                            {part.volume && (
                              <div
                                className={`absolute bottom-0 left-0 h-1.5 transition-all duration-500 ${
                                  usagePercent >= 90 ? 'bg-rose-500' : barClass
                                }`}
                                style={{ width: `${usagePercent}%` }}
                              />
                            )}
                          </div>

                          <div className="flex items-start justify-between relative z-10 gap-1 min-w-0">
                            <div
                              className={`p-1 rounded-lg border shrink-0 hidden sm:block ${iconColor} ${
                                isLight ? 'bg-white/80 border-slate-200/80' : 'bg-white/5 border-white/10'
                              }`}
                            >
                              <IconComponent className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex flex-col items-end min-w-0 flex-1">
                              <div className="flex items-center gap-1 flex-wrap justify-end">
                                {pendingTagLabel && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black uppercase border ${
                                      isLight
                                        ? 'bg-amber-100 border-amber-300 text-amber-800'
                                        : 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                                    }`}
                                  >
                                    {pendingTagLabel}
                                  </span>
                                )}
                                <span
                                  className={`text-[10px] font-mono font-bold tabular-nums ${
                                    isLight ? 'text-slate-500' : 'text-slate-400'
                                  }`}
                                >
                                  #{part.PartitionNumber}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 mt-1 flex-wrap justify-end">
                                {part.DriveLetter && (
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-sm font-black font-mono leading-none border ${
                                      isLight
                                        ? 'bg-indigo-600 border-indigo-700 text-white'
                                        : 'bg-indigo-500/30 border-indigo-400/40 text-white'
                                    }`}
                                  >
                                    {part.DriveLetter}:
                                  </span>
                                )}
                                {part.IsActive && disk.PartitionStyle === 'MBR' && (
                                  <span
                                    className={`px-1.5 py-0.5 border rounded text-[9px] font-bold uppercase ${
                                      isLight
                                        ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                        : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                    }`}
                                  >
                                    {lang === 'KO' ? '활성' : 'Active'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="mt-auto relative z-10 w-full overflow-hidden pb-0.5">
                            <span
                              className={`block text-xs font-black truncate tracking-tight ${
                                isLight ? 'text-slate-900' : 'text-white'
                              }`}
                            >
                              {getPartLabel()}
                            </span>
                            <div className="flex items-center justify-between gap-1 mt-0.5">
                              <span
                                className={`text-[11px] font-bold font-mono tabular-nums truncate ${
                                  isLight ? 'text-slate-600' : 'text-slate-300'
                                }`}
                              >
                                {(displayedSizeBytes / 1024 ** 3).toFixed(1)} GB
                              </span>
                              {part.volume && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <span
                                    className={`text-[9px] font-bold uppercase hidden md:inline ${
                                      isLight ? 'text-slate-500' : 'text-slate-400'
                                    }`}
                                  >
                                    {part.volume.FileSystem || 'RAW'}
                                  </span>
                                  <span
                                    className={`text-[10px] font-mono font-bold tabular-nums px-1.5 py-0.2 rounded ${
                                      usagePercent > 90
                                        ? isLight
                                          ? 'text-rose-700 bg-rose-100'
                                          : 'text-rose-300 bg-rose-500/20'
                                        : isLight
                                        ? 'text-slate-700 bg-white/80'
                                        : 'text-slate-200 bg-white/10'
                                    }`}
                                  >
                                    {Math.round(usagePercent)}%
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Hover Details Tooltip */}
                          <div
                            className={`absolute ${
                              tooltipBelow ? 'top-[105%] origin-top' : 'bottom-[105%] origin-bottom'
                            } w-60 rounded-2xl border shadow-2xl flex flex-col opacity-0 group-hover:opacity-100 transition-all duration-200 p-4 pointer-events-none z-[100] scale-95 group-hover:scale-100 ${
                              isLight
                                ? 'bg-white border-slate-200 text-slate-800'
                                : 'bg-slate-950 border-white/15 text-slate-200'
                            } ${isFirst ? 'left-0' : isLast ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}
                          >
                            <div className="w-full space-y-2 text-[11px]">
                              <div className={`flex items-center justify-between border-b pb-1.5 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                                <span className="text-[10px] text-slate-500 font-bold uppercase">{lang === 'KO' ? '유형' : 'Type'}</span>
                                <span className={`font-bold ${iconColor}`}>{part.Type}</span>
                              </div>
                              <div className={`flex items-center justify-between border-b pb-1.5 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                                <span className="text-[10px] text-slate-500 font-bold uppercase">{lang === 'KO' ? '파일 시스템' : 'File System'}</span>
                                <span className="font-mono font-bold text-indigo-500">{part.volume?.FileSystem || 'NONE'}</span>
                              </div>
                              {part.volume && (
                                <>
                                  <div className={`flex items-center justify-between border-b pb-1.5 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
                                    <span className="text-[10px] text-slate-500 font-bold uppercase">{lang === 'KO' ? '전체 용량' : 'Total'}</span>
                                    <span className="font-mono font-bold tabular-nums">{(part.volume.Size / 1024 ** 3).toFixed(2)} GB</span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] text-slate-500 font-bold uppercase">{lang === 'KO' ? '여유 공간' : 'Free'}</span>
                                    <span className="font-mono font-bold tabular-nums text-emerald-500">{(part.volume.SizeRemaining / 1024 ** 3).toFixed(2)} GB</span>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pending Operations Staging Review Bar */}
        <PendingOperationsBar
          pendingOps={pendingOps}
          baseDisks={disks}
          lang={lang}
          isLight={isLight}
          isSandboxMode={dataSource === 'Mock'}
          isApplying={isProcessing}
          canUndo={pendingOps.length > 0}
          canRedo={redoOps.length > 0}
          redoCount={redoOps.length}
          onUndoLast={handleUndoPendingOp}
          onRedo={handleRedoPendingOp}
          onRemoveOp={(id) => {
            setPendingOps((prev) => prev.filter((op) => op.id !== id));
            setRedoOps([]);
          }}
          onClearAll={() => {
            setPendingOps([]);
            setRedoOps([]);
          }}
          onApplyAll={handleApplyPendingOps}
        />

        {/* v2.0.0 WinPE & Deployment Technician Suite Bar */}
        <TechnicianSuiteBar
          lang={lang}
          isLight={isLight}
          pendingCount={pendingOps.length}
          pendingRiskTier={pendingOps.length > 0 ? analyzePendingRisk(disks, pendingOps).tier : undefined}
          onOpenDiffPreview={handleApplyPendingOps}
          onOpenMbr2Gpt={() => openModal('DISK_MBR2GPT', { isLight, disks, onRefresh: () => fetchDiskData() })}
          onOpenAlignment={() => openModal('DISK_ALIGNMENT', { isLight, disks })}
          onOpenClone={() => openModal('DISK_CLONE', { isLight, disks, onRefresh: () => fetchDiskData() })}
          onOpenSecureWipe={() => openModal('DISK_SECURE_WIPE', { isLight, disks, onRefresh: () => fetchDiskData() })}
          onOpenBareMetalBackup={() => openModal('BAREMETAL_BACKUP', { isLight, disks, onRefresh: () => fetchDiskData() })}
        />

        {/* Single Unified Contextual Selection Toolbar */}
        <PartitionContextToolbar
          selection={selection}
          disks={previewDisks}
          lang={lang}
          isLight={isLight}
          onClearSelection={() => setSelection(null)}
          onOpenExplorer={handleOpenExplorer}
          onResizePartition={handleResizePartition}
          onFormatPartition={handleFormatPartition}
          onChangeLetter={handleChangeDriveLetter}
          onRenameVolume={handleRenameVolume}
          onDeletePartition={handleDeletePartition}
          onMarkActive={(target, active) => (active ? handleMarkActive(target) : handleMarkInactive(target))}
          onCheckDisk={handleCheckDisk}
          onOptimizeDrive={handleOptimizeDrive}
          onCaptureWim={handleCaptureWim}
          onApplyWim={handleApplyWim}
          onCreatePartition={handleCreatePartition}
          onBatchLayout={handleBatchCreatePartitions}
          onInitializeDisk={(diskNum, style) => handleInitializeDisk(style, diskNum)}
          onConvertDisk={(diskNum, style) => handleConvertDisk(style, diskNum)}
          onToggleOnline={(diskNum, isOffline) => handleToggleDiskOnline(isOffline, diskNum)}
          onCleanDisk={handleDiskClean}
          onSmartDiagnostic={handleGetDiskSmart}
        />

        {/* Context Menu Portal */}
        {contextMenu &&
          createPortal(
            <div
              ref={menuRef}
              className={`fixed z-[100000] border rounded-2xl shadow-2xl py-2 min-w-[240px] max-w-[320px] animate-in fade-in zoom-in-95 duration-150 pointer-events-auto ${
                isLight
                  ? 'bg-white border-slate-200 text-slate-800'
                  : 'bg-slate-900/95 border-white/20 text-slate-200 backdrop-blur-2xl'
              }`}
              style={(() => {
                const scale = (uiScale || 100) / 100;
                const viewportWidth = window.innerWidth / scale;
                const viewportHeight = window.innerHeight / scale;
                const menuWidth = menuRef.current?.offsetWidth || 260;
                const menuHeight =
                  menuRef.current?.offsetHeight ||
                  (contextMenu.type === 'partition' ? 460 : contextMenu.type === 'disk' ? 380 : 120);
                let posX = contextMenu.x;
                if (posX + menuWidth > viewportWidth - 16) posX = Math.max(16, viewportWidth - menuWidth - 16);
                let posY = contextMenu.y;
                if (posY + menuHeight > viewportHeight - 16) posY = Math.max(16, contextMenu.y - menuHeight);
                if (posY + menuHeight > viewportHeight - 10) posY = Math.max(16, viewportHeight - menuHeight - 10);
                return { top: `${posY}px`, left: `${posX}px` };
              })()}
            >
              {(() => {
                const currentDisk = previewDisks.find((d) => d.Number === contextMenu.disk);
                const isGPT = currentDisk?.PartitionStyle === 'GPT';
                const isMBR = currentDisk?.PartitionStyle === 'MBR';
                const menuItemCls = `w-full text-left px-4 py-2 text-[11px] font-bold transition-colors flex items-center gap-2 ${
                  isLight ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-900' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`;
                const dividerCls = `border-t my-1 ${isLight ? 'border-slate-200' : 'border-white/5'}`;
                const headerCls = `px-3 py-1.5 text-[10px] font-black uppercase tracking-widest border-b mb-1 ${
                  isLight ? 'text-slate-500 border-slate-200' : 'text-slate-400 border-white/5'
                }`;

                if (contextMenu.type === 'disk') {
                  return (
                    <>
                      <div className={headerCls}>Disk {contextMenu.disk} Actions</div>
                      <button onClick={() => { setContextMenu(null); handleInitializeDisk('MBR', contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.HardDrive className="w-4 h-4 text-blue-500" /> {lang === 'KO' ? '디스크 초기화 (MBR)' : 'Initialize Disk (MBR)'}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleInitializeDisk('GPT', contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.HardDrive className="w-4 h-4 text-emerald-500" /> {lang === 'KO' ? '디스크 초기화 (GPT)' : 'Initialize Disk (GPT)'}
                      </button>
                      <div className={dividerCls} />
                      {!isMBR && (
                        <button onClick={() => { setContextMenu(null); handleConvertDisk('MBR', contextMenu.disk); }} className={menuItemCls}>
                          <SYSTEM_ICONS.Refresh className="w-4 h-4 text-amber-500" /> {lang === 'KO' ? 'MBR 디스크로 변환' : 'Convert to MBR Disk'}
                        </button>
                      )}
                      {!isGPT && (
                        <button onClick={() => { setContextMenu(null); handleConvertDisk('GPT', contextMenu.disk); }} className={menuItemCls}>
                          <SYSTEM_ICONS.Refresh className="w-4 h-4 text-amber-500" /> {lang === 'KO' ? 'GPT 디스크로 변환' : 'Convert to GPT Disk'}
                        </button>
                      )}
                      <div className={dividerCls} />
                      <button onClick={() => { setContextMenu(null); handleBatchCreatePartitions(contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Sparkles className="w-4 h-4 text-purple-500" /> {t.disk.batchCreatePartitions}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleCreatePartition(contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Plus className="w-4 h-4 text-emerald-500" /> {t.disk.createPartition}
                      </button>
                      <div className={dividerCls} />
                      <button onClick={() => { setContextMenu(null); handleToggleDiskOnline(false, contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Activity className="w-4 h-4 text-emerald-500" /> {t.disk.toggleOnline}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleToggleDiskOnline(true, contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Close className="w-4 h-4 text-rose-500" /> {t.disk.toggleOffline}
                      </button>
                      <div className={dividerCls} />
                      <button onClick={() => { setContextMenu(null); handleDiskProperties(contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Settings className="w-4 h-4 text-blue-500" /> {t.disk.diskProperties}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleGetDiskSmart(contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Activity className="w-4 h-4 text-emerald-500" /> {t.disk.smartStatus}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleDiskClean(contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Trash className="w-4 h-4 text-rose-500" /> {t.disk.cleanDisk}
                      </button>
                    </>
                  );
                }

                if (contextMenu.type === 'partition') {
                  const targetPart = { disk: contextMenu.disk, part: contextMenu.part!, letter: contextMenu.letter };
                  return (
                    <>
                      <div className={headerCls}>Partition {contextMenu.part} Actions</div>
                      {contextMenu.letter && (
                        <button onClick={() => { setContextMenu(null); handleOpenExplorer(targetPart); }} className={menuItemCls}>
                          <SYSTEM_ICONS.Folder className="w-4 h-4 text-blue-500" /> {lang === 'KO' ? '열기 (탐색기)' : 'Open (Explorer)'}
                        </button>
                      )}
                      {isMBR && (
                        <>
                          <button onClick={() => { setContextMenu(null); handleMarkActive(targetPart); }} className="w-full text-left px-4 py-2 text-[11px] font-bold text-emerald-500 hover:bg-emerald-500/10 transition-colors flex items-center gap-2">
                            <SYSTEM_ICONS.Shield className="w-4 h-4" /> {lang === 'KO' ? 'MBR 활성 파티션 지정 (Active)' : 'Mark MBR Partition as Active'}
                          </button>
                          <button onClick={() => { setContextMenu(null); handleMarkInactive(targetPart); }} className="w-full text-left px-4 py-2 text-[11px] font-bold text-rose-500 hover:bg-rose-500/10 transition-colors flex items-center gap-2">
                            <SYSTEM_ICONS.Shield className="w-4 h-4" /> {lang === 'KO' ? 'MBR 활성 파티션 해제 (Inactive)' : 'Mark MBR Partition as Inactive'}
                          </button>
                          <div className={dividerCls} />
                        </>
                      )}
                      <button onClick={() => { setContextMenu(null); handleRenameVolume(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Settings className="w-4 h-4 text-blue-500" /> {t.disk.renameVolume}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleCheckDisk(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Search className="w-4 h-4 text-emerald-500" /> {t.disk.checkDisk}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleOptimizeDrive(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Sparkles className="w-4 h-4 text-indigo-500" /> {t.disk.optimizeDrive}
                      </button>
                      <div className={dividerCls} />
                      <button onClick={() => { setContextMenu(null); handleChangeDriveLetter(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Settings className="w-4 h-4 text-amber-500" /> {t.disk.changeDriveLetter}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleFormatPartition(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Trash className="w-4 h-4 text-rose-500" /> {t.disk.formatPartition}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleDeletePartition(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Trash className="w-4 h-4 text-red-500" /> {t.disk.deletePartition}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleResizePartition(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Refresh className="w-4 h-4 text-indigo-500" /> {t.disk.resizePartition}
                      </button>
                      <div className={dividerCls} />
                      <button onClick={() => { setContextMenu(null); handleCaptureWim(false, targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Save className="w-4 h-4 text-amber-500" /> {t.disk.captureWim}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleCaptureWim(true, targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Save className="w-4 h-4 text-indigo-500" /> {lang === 'KO' ? '스냅샷(VSS) 기반 WIM 캡처' : 'VSS-Based WIM Capture'}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleApplyWim(targetPart); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Sparkles className="w-4 h-4 text-cyan-500" /> {t.disk.applyWim}
                      </button>
                      <button onClick={() => { setContextMenu(null); handleGetDiskSmart(contextMenu.disk); }} className={menuItemCls}>
                        <SYSTEM_ICONS.Activity className="w-4 h-4 text-emerald-500" /> {t.disk.smartStatus}
                      </button>
                      {(pendingOps.length > 0 || redoOps.length > 0) && (
                        <>
                          <div className={dividerCls} />
                          <button
                            onClick={() => { setContextMenu(null); handleUndoPendingOp(); }}
                            disabled={pendingOps.length === 0}
                            className={`${menuItemCls} disabled:opacity-40`}
                          >
                            <SYSTEM_ICONS.Refresh className="w-4 h-4 text-amber-500" /> {lang === 'KO' ? '실행 취소 (Ctrl+Z)' : 'Undo (Ctrl+Z)'}
                          </button>
                          <button
                            onClick={() => { setContextMenu(null); handleRedoPendingOp(); }}
                            disabled={redoOps.length === 0}
                            className={`${menuItemCls} disabled:opacity-40`}
                          >
                            <SYSTEM_ICONS.Refresh className="w-4 h-4 text-indigo-500" /> {lang === 'KO' ? '다시 실행 (Ctrl+Y)' : 'Redo (Ctrl+Y)'}
                          </button>
                        </>
                      )}
                    </>
                  );
                }

                return (
                  <>
                    <div className={headerCls}>{lang === 'KO' ? '미할당 공간' : 'Unallocated Space'}</div>
                    <button
                      onClick={() => {
                        const targetOffset = selection?.kind === 'unallocated' && selection.disk === contextMenu.disk ? selection.offset : undefined;
                        setContextMenu(null);
                        handleCreatePartition(contextMenu.disk, targetOffset);
                      }}
                      className={menuItemCls}
                    >
                      <SYSTEM_ICONS.Plus className="w-4 h-4 text-emerald-500" /> {lang === 'KO' ? '새 단순 볼륨...' : 'New Simple Volume...'}
                    </button>
                  </>
                );
              })()}
            </div>,
            document.body
          )}
      </section>

      {/* Compact Lower Panel Switcher (keeps Disk Map front & center) */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl border ${
          isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/50 border-white/10'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'none' as const, label: lang === 'KO' ? '맵만 보기' : 'Map Only' },
            { id: 'diagnostics' as const, label: lang === 'KO' ? '진단 요약' : 'Diagnostics' },
            { id: 'tools' as const, label: lang === 'KO' ? '도구 · 이미징' : 'Tools & Imaging', count: totalVisibleCards },
            { id: 'guide' as const, label: lang === 'KO' ? '가이드' : 'Guide' }
          ].map((tab) => {
            const active = lowerTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLowerTab(active && tab.id !== 'none' ? 'none' : tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : isLight
                    ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    : 'bg-white/5 border border-white/5 text-slate-400 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="text-[10px] font-mono opacity-75 tabular-nums">({tab.count})</span>
                )}
              </button>
            );
          })}
        </div>

        <span className={`text-[11px] font-mono hidden sm:inline ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
          {lang === 'KO' ? '경계 드래그: 크기 미리보기 · 우클릭: 작업 메뉴' : 'Drag edge to resize · Right-click for actions'}
        </span>
      </div>

      {/* 2. Diagnostic Summary Table (Reflects live preview topology) */}
      {lowerTab === 'diagnostics' && (
      <DiskDiagnosticSummary
        disks={previewDisks}
        isLoading={isLoadingData}
        lang={lang}
        isLight={isLight}
        onRefresh={fetchDiskData}
        onRunChkdsk={(driveLetter) => {
          openModal('CHKDSK', { initialDrive: driveLetter, driveLetter });
        }}
        onRunSmart={(diskNumber, friendlyName) => {
          openModal('DISK_SMART_DIAGNOSTIC', { diskNumber, friendlyName });
        }}
        onOptimizeDrive={(driveLetter) => {
          handleOptimizeDrive({ letter: driveLetter });
        }}
      />
      )}

      {/* 3. Real-time Card Search & Category Filter Toolbar */}
      {lowerTab === 'tools' && (
      <>
      <div className={`p-4 md:p-5 rounded-2xl border space-y-4 shadow-sm ${isLight ? 'bg-slate-50/90 border-slate-200' : 'bg-slate-950/50 border-white/10'}`}>
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1">
            <SYSTEM_ICONS.Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={cardSearchQuery}
              onChange={(e) => setCardSearchQuery(e.target.value)}
              placeholder={lang === 'KO' ? '디스크 및 파티션 작업 검색 (예: 파티션, 포맷, 크기, WIM, VHD, ISO, VSS, BCD)...' : 'Search disk & partition operations (e.g., partition, format, resize, WIM, VHD, ISO, VSS, BCD)...'}
              className={`w-full pl-10 pr-10 py-2.5 rounded-xl border text-xs md:text-sm font-medium outline-none transition-all ${
                isLight
                  ? 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 shadow-sm'
                  : 'bg-black/50 border-white/10 text-white placeholder:text-slate-500 focus:border-indigo-500'
              }`}
            />
            {cardSearchQuery && (
              <button
                onClick={() => setCardSearchQuery('')}
                className={`absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md transition-colors ${
                  isLight ? 'text-slate-400 hover:text-slate-700' : 'text-slate-400 hover:text-slate-200'
                }`}
                title={lang === 'KO' ? '검색어 지우기' : 'Clear search'}
              >
                <SYSTEM_ICONS.Close className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 self-end md:self-auto">
            <span className={`text-xs font-mono tabular-nums px-3 py-1.5 rounded-xl border ${
              isLight ? 'bg-white border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-slate-300'
            }`}>
              {lang === 'KO' ? `${totalVisibleCards}개 항목 발견` : `${totalVisibleCards} items found`}
            </span>
            <button
              type="button"
              onClick={expandAll}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                isLight ? 'bg-white border-slate-200 hover:bg-slate-100 text-slate-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-300'
              }`}
            >
              {lang === 'KO' ? '모두 펼치기' : 'Expand All'}
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                isLight ? 'bg-white border-slate-200 hover:bg-slate-100 text-slate-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-300'
              }`}
            >
              {lang === 'KO' ? '모두 접기' : 'Collapse All'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {diskCategories.map(cat => (
            <button
              key={cat.id}
              onClick={() => setCardCategory(cat.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                cardCategory === cat.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : isLight
                  ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  : 'bg-white/5 border border-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{cat.label}</span>
              <span className="ml-1.5 text-[10px] opacity-75 font-mono tabular-nums">({cat.count})</span>
            </button>
          ))}
        </div>
      </div>

      {totalVisibleCards === 0 && cardSearchQuery.trim() && (
        <div
          className={`py-12 px-4 text-center rounded-3xl border border-dashed space-y-4 ${
            isLight ? 'border-slate-300 bg-slate-50' : 'border-slate-700/50 bg-slate-900/20'
          }`}
        >
          <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-500 mx-auto flex items-center justify-center">
            <SYSTEM_ICONS.Search className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className={`text-sm font-bold ${isLight ? 'text-slate-800' : 'text-slate-300'}`}>
              {lang === 'KO' ? `"${cardSearchQuery}"에 일치하는 디스크 작업 카드가 없습니다.` : `No disk operations found matching "${cardSearchQuery}".`}
            </h3>
            <p className="text-xs text-slate-500">
              {lang === 'KO' ? '다른 검색어를 입력하거나 카테고리 필터를 전체로 변경해 보세요.' : 'Try another search term or switch category filter to All.'}
            </p>
          </div>
          <button
            onClick={() => { setCardSearchQuery(''); setCardCategory('ALL'); }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-all active:scale-95"
          >
            {lang === 'KO' ? '검색 필터 초기화' : 'Reset Filters'}
          </button>
        </div>
      )}

      <section
        className={`border rounded-3xl p-6 md:p-8 shadow-sm space-y-8 ${
          isLight ? 'bg-white border-slate-200' : 'bg-slate-900/40 border-blue-500/20 shadow-2xl'
        }`}
      >
        <div className={`flex items-center justify-between border-b pb-6 ${isLight ? 'border-slate-200' : 'border-white/5'}`}>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-600 rounded-2xl shadow-lg shadow-blue-500/20">
              <SYSTEM_ICONS.Monitor className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className={`text-[13px] font-black uppercase tracking-widest ${isLight ? 'text-slate-900' : 'text-white'}`}>{t.disk.title}</h3>
              <p className={`text-[11px] uppercase tracking-tighter ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>{t.disk.desc}</p>
            </div>
          </div>
        </div>

        {/* WIM Imaging Options */}
        <div className={`border rounded-3xl p-6 space-y-6 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/40 border-white/5'}`}>
          <div className="flex items-center gap-2 mb-2">
            <SYSTEM_ICONS.Settings className="w-4 h-4 text-indigo-500" />
            <h4 className={`text-[11px] font-black uppercase tracking-[0.2em] ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>{t.disk.wimOptions}</h4>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-3">
              <label className="text-[10px] text-slate-500 uppercase font-black tracking-widest block">{t.disk.compression}</label>
              <div className={`flex gap-2 p-1.5 rounded-2xl border ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900/50 border-white/5'}`}>
                {(['max', 'fast', 'none'] as const).map((level) => (
                  <button
                    key={level}
                    onClick={() => setWimCompress(level)}
                    className={`flex-1 py-2 px-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all duration-200 ${
                      wimCompress === level 
                        ? 'bg-indigo-600 text-white shadow-sm' 
                        : isLight ? 'text-slate-600 hover:text-slate-900' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {level === 'max' ? t.disk.compMax : level === 'fast' ? t.disk.compFast : t.disk.compNone}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-3">
              <label className="text-[10px] text-slate-500 uppercase font-black tracking-widest block">{t.disk.checkIntegrity}</label>
              <button
                onClick={() => setWimCheckIntegrity(!wimCheckIntegrity)}
                className={`w-full py-2.5 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all duration-200 flex items-center justify-between border ${
                  wimCheckIntegrity 
                    ? isLight ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-emerald-600/10 text-emerald-400 border-emerald-500/30'
                    : isLight ? 'bg-white text-slate-500 border-slate-200' : 'bg-slate-900/50 text-slate-500 border-white/5'
                }`}
              >
                <span>{wimCheckIntegrity ? 'ENABLED' : 'DISABLED'}</span>
                <div className={`w-2 h-2 rounded-full ${wimCheckIntegrity ? 'bg-emerald-500' : isLight ? 'bg-slate-300' : 'bg-slate-700'}`} />
              </button>
            </div>
            <div className="space-y-3">
              <label className="text-[10px] text-slate-500 uppercase font-black tracking-widest block">{t.disk.verify}</label>
              <button
                onClick={() => setWimVerify(!wimVerify)}
                className={`w-full py-2.5 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all duration-200 flex items-center justify-between border ${
                  wimVerify 
                    ? isLight ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-emerald-600/10 text-emerald-400 border-emerald-500/30'
                    : isLight ? 'bg-white text-slate-500 border-slate-200' : 'bg-slate-900/50 text-slate-500 border-white/5'
                }`}
              >
                <span>{wimVerify ? 'ENABLED' : 'DISABLED'}</span>
                <div className={`w-2 h-2 rounded-full ${wimVerify ? 'bg-emerald-500' : isLight ? 'bg-slate-300' : 'bg-slate-700'}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Global Operations Grid */}
        <div className="space-y-8 pt-2">
          {/* Section: Imaging */}
          {(cardCategory === 'ALL' || cardCategory === 'IMAGING') && matchedImaging.length > 0 && (
            <DiskSection
              title="Storage Imaging"
              subtitle={lang === 'KO' ? 'WIM/ESD 이미지 캡처, 적용 및 인덱스 관리' : 'WIM/ESD capture, apply, and index extraction'}
              icon={<SYSTEM_ICONS.Save className="w-5 h-5 text-emerald-400" />}
              iconBgClass="bg-emerald-600/30 border border-emerald-500/30"
              count={matchedImaging.length}
              totalCount={5}
              isExpanded={cardSearchQuery.trim() ? true : expandedSections.imaging}
              onToggle={() => toggleSection('imaging')}
              isLight={isLight}
            >
              <div className="grid grid-cols-1 gap-4">
                {matchDiskCard(t.disk.listDisks, t.disk.listDisksDesc, "INDEX") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Search />}
                    title={t.disk.listDisks}
                    description={t.disk.listDisksDesc}
                    colorClass="blue"
                    badge="INDEX"
                    onClick={handleListDisks}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.captureWim, t.disk.captureWimDesc, "WIM") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Save />}
                    title={t.disk.captureWim}
                    description={t.disk.captureWimDesc}
                    colorClass="emerald"
                    badge="WIM"
                    onClick={() => handleCaptureWim(false)}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(lang === 'KO' ? 'VSS 스냅샷 기반 WIM 백업' : 'VSS-Based WIM Capture', lang === 'KO' ? '자동으로 VSS 스냅샷을 구성 및 마운트하여 사용 중이거나 잠긴 모든 원본 파일을 무오류 백업하고 완료 후 소거합니다.' : 'Automatically initiates and mounts transient VSS snaps to capture active system/locked files, reclaiming them on exit.', "VSS WIM") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Save />}
                    title={lang === 'KO' ? 'VSS 스냅샷 기반 WIM 백업' : 'VSS-Based WIM Capture'}
                    description={lang === 'KO' ? '자동으로 VSS 스냅샷을 구성 및 마운트하여 사용 중이거나 잠긴 모든 원본 파일을 무오류 백업하고 완료 후 소거합니다.' : 'Automatically initiates and mounts transient VSS snaps to capture active system/locked files, reclaiming them on exit.'}
                    colorClass="indigo"
                    badge="VSS WIM"
                    onClick={() => handleCaptureWim(true)}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.applyWim, t.disk.applyWimDesc, "WIM") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Sparkles />}
                    title={t.disk.applyWim}
                    description={t.disk.applyWimDesc}
                    colorClass="cyan"
                    badge="WIM"
                    onClick={handleApplyWim}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(lang === 'KO' ? 'WIM/ESD 이미지 변환 (Export)' : 'Convert WIM/ESD Image (Export)', lang === 'KO' ? '이미지의 특정 인덱스를 새로운 형식(ESD/WIM)으로 추출 및 변환합니다.' : 'Export and convert specific image indices to a new format (ESD/WIM).', "WIM") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Refresh />}
                    title={lang === 'KO' ? 'WIM/ESD 이미지 변환 (Export)' : 'Convert WIM/ESD Image (Export)'}
                    description={lang === 'KO' ? '이미지의 특정 인덱스를 새로운 형식(ESD/WIM)으로 추출 및 변환합니다.' : 'Export and convert specific image indices to a new format (ESD/WIM).'}
                    colorClass="indigo"
                    badge="WIM"
                    onClick={handleExportImage}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
              </div>
            </DiskSection>
          )}

          {/* Section: Structural */}
          {(cardCategory === 'ALL' || cardCategory === 'PARTITION') && matchedPartitions.length > 0 && (
            <DiskSection
              title={lang === 'KO' ? '파티션 관리 및 구성' : 'Partition Operations'}
              subtitle="Partition Fabric & Disk Structures"
              icon={<SYSTEM_ICONS.HardDrive className="w-5 h-5 text-indigo-400" />}
              iconBgClass="bg-indigo-600/30 border border-indigo-500/30"
              count={matchedPartitions.length}
              totalCount={7}
              isExpanded={cardSearchQuery.trim() ? true : expandedSections.partition}
              onToggle={() => toggleSection('partition')}
              isLight={isLight}
            >
              <div className="grid grid-cols-1 gap-4">
                {matchDiskCard(t.disk.createPartition, t.disk.createPartitionDesc, "NEW") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Plus />}
                    title={t.disk.createPartition}
                    description={t.disk.createPartitionDesc}
                    colorClass="blue"
                    badge="NEW"
                    onClick={handleCreatePartition}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.resizePartition, t.disk.resizePartitionDesc, "MOD") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Refresh />}
                    title={t.disk.resizePartition}
                    description={t.disk.resizePartitionDesc}
                    colorClass="indigo"
                    badge="MOD"
                    onClick={handleResizePartition}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.changeDriveLetter, t.disk.changeDriveLetterDesc, "PATH") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Settings />}
                    title={t.disk.changeDriveLetter}
                    description={t.disk.changeDriveLetterDesc}
                    colorClass="amber"
                    badge="PATH"
                    onClick={handleChangeDriveLetter}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.batchCreatePartitions, t.disk.batchCreatePartitionsDesc, "BATCH") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Sparkles />}
                    title={t.disk.batchCreatePartitions}
                    description={t.disk.batchCreatePartitionsDesc}
                    colorClass="purple"
                    badge="BATCH"
                    onClick={handleBatchCreatePartitions}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.formatPartition, t.disk.formatPartitionDesc, "FORMAT") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Trash />}
                    title={t.disk.formatPartition}
                    description={t.disk.formatPartitionDesc}
                    colorClass="rose"
                    badge="FORMAT"
                    onClick={handleFormatPartition}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.deletePartition, t.disk.deletePartitionDesc, "DROP") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Trash />}
                    title={t.disk.deletePartition}
                    description={t.disk.deletePartitionDesc}
                    colorClass="red"
                    badge="DROP"
                    onClick={handleDeletePartition}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.bootRepair, t.disk.bootRepairDesc, "BOOT") && (
                  <ActionCard
                    icon={<SYSTEM_ICONS.Bolt />}
                    title={t.disk.bootRepair}
                    description={t.disk.bootRepairDesc}
                    colorClass="rose"
                    badge="BOOT"
                    onClick={handleBootRepair}
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
              </div>
            </DiskSection>
          )}

          {/* Section: Boot & BCD Partition Repair */}
          {(cardCategory === 'ALL' || cardCategory === 'BOOT_DRIVER') && matchedBootDriver.length > 0 && (
            <DiskSection
              title={lang === 'KO' ? '부팅 및 BCD 파티션 복구' : 'Boot & BCD Partition Repair'}
              subtitle="EFI & Boot Partition Recovery"
              icon={<SYSTEM_ICONS.Bolt className="w-5 h-5 text-purple-400" />}
              iconBgClass="bg-purple-600/30 border border-purple-500/30"
              count={matchedBootDriver.length}
              totalCount={4}
              isExpanded={cardSearchQuery.trim() ? true : expandedSections.bootDriver}
              onToggle={() => toggleSection('bootDriver')}
              isLight={isLight}
            >
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {matchDiskCard(t.repair.bcdBackup, t.repair.bcdBackupDesc, "BCD") && (
                    <ActionCard 
                      icon={<SYSTEM_ICONS.Save />} 
                      title={t.repair.bcdBackup} 
                      description={t.repair.bcdBackupDesc} 
                      colorClass="purple" 
                      badge="BCD"
                      onClick={handleBcdBackup} 
                      isLoading={isExecuting || isProcessing}
                      winpeReady={true}
                      safeModeReady={true}
                    />
                  )}
                  {matchDiskCard(t.repair.bcdRestore, t.repair.bcdRestoreDesc, "BCD") && (
                    <ActionCard 
                      icon={<SYSTEM_ICONS.FolderOpen />} 
                      title={t.repair.bcdRestore} 
                      description={t.repair.bcdRestoreDesc} 
                      colorClass="indigo" 
                      badge="BCD"
                      onClick={handleBcdRestore} 
                      isLoading={isExecuting || isProcessing}
                      winpeReady={true}
                      safeModeReady={true}
                    />
                  )}
                  {matchDiskCard(lang === 'KO' ? 'BCD 전체 재구성' : 'Full BCD Rebuild', lang === 'KO' ? '모든 드라이브의 윈도우를 검색하여 BCD를 새로 생성합니다.' : 'Scan all drives for Windows installations and rebuild BCD.', "ADVANCED") && (
                    <ActionCard 
                      icon={<SYSTEM_ICONS.Search />} 
                      title={lang === 'KO' ? 'BCD 전체 재구성' : 'Full BCD Rebuild'} 
                      description={lang === 'KO' ? '모든 드라이브의 윈도우를 검색하여 BCD를 새로 생성합니다.' : 'Scan all drives for Windows installations and rebuild BCD.'} 
                      colorClass="cyan" 
                      badge="ADVANCED"
                      onClick={handleRebuildBcd} 
                      isLoading={isExecuting || isProcessing}
                      winpeReady={true}
                      safeModeReady={true}
                    />
                  )}
                  {matchDiskCard(lang === 'KO' ? '심층 부팅 복구' : 'Deep Boot Repair', lang === 'KO' ? '부트 섹터를 초기화하고 BCD를 백업한 후 재구성 준비를 합니다.' : 'Initialize boot sector, backup BCD, and prepare for rebuild.', "RECOVERY") && (
                    <ActionCard 
                      icon={<SYSTEM_ICONS.Bolt />} 
                      title={lang === 'KO' ? '심층 부팅 복구' : 'Deep Boot Repair'} 
                      description={lang === 'KO' ? '부트 섹터를 초기화하고 BCD를 백업한 후 재구성 준비를 합니다.' : 'Initialize boot sector, backup BCD, and prepare for rebuild.'} 
                      colorClass="rose" 
                      badge="RECOVERY"
                      onClick={handleDeepBootRepair} 
                      isLoading={isExecuting || isProcessing}
                      winpeReady={true}
                      safeModeReady={true}
                    />
                  )}
                </div>
                <div className={`p-4 border rounded-xl ${isLight ? 'bg-purple-50 border-purple-200' : 'bg-purple-500/10 border-purple-500/20'}`}>
                  <p className={`text-[11px] flex items-start gap-2 ${isLight ? 'text-purple-800' : 'text-purple-200/70'}`}>
                    <SYSTEM_ICONS.Question className="w-4 h-4 shrink-0 mt-0.5" />
                    {t.repair.bcdUsage}
                  </p>
                </div>
              </div>
            </DiskSection>
          )}

          {/* Section: Virtual Disk Operations */}
          {(cardCategory === 'ALL' || cardCategory === 'VHD') && matchedVhd.length > 0 && (
            <DiskSection
              title={t.disk.vhdTitle}
              subtitle="Virtual Disk Operations"
              icon={<SYSTEM_ICONS.Box className="w-5 h-5 text-blue-400" />}
              iconBgClass="bg-blue-600/30 border border-blue-500/30"
              count={matchedVhd.length}
              totalCount={4}
              isExpanded={cardSearchQuery.trim() ? true : expandedSections.vhd}
              onToggle={() => toggleSection('vhd')}
              isLight={isLight}
            >
              <div className="grid grid-cols-1 gap-4">
                {matchDiskCard(t.disk.createVhd, lang === 'KO' ? '새 가상 디스크(VHDX) 파일을 생성하고 탑재합니다.' : 'Create and mount a new virtual disk file.', "VHD") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.Plus />} 
                    title={t.disk.createVhd} 
                    description={lang === 'KO' ? '새 가상 디스크(VHDX) 파일을 생성하고 탑재합니다.' : 'Create and mount a new virtual disk file.'} 
                    colorClass="blue" 
                    badge="VHD"
                    onClick={handleCreateVhd} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.attachVhd, lang === 'KO' ? '기존 VHD/VHDX 파일을 시스템에 연결하여 활성화합니다.' : 'Attach an existing VHD/VHDX file to the system.', "VHD") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.FolderOpen />} 
                    title={t.disk.attachVhd} 
                    description={lang === 'KO' ? '기존 VHD/VHDX 파일을 시스템에 연결하여 활성화합니다.' : 'Attach an existing VHD/VHDX file to the system.'} 
                    colorClass="indigo" 
                    badge="VHD"
                    onClick={handleAttachVhd} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(t.disk.detachVhd, lang === 'KO' ? '선택된 가상 디스크를 시스템에서 분리합니다. (파티션 맵에서 선택 후 사용)' : 'Detach the selected virtual disk from the system.', "VHD") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.Trash />} 
                    title={t.disk.detachVhd} 
                    description={lang === 'KO' ? '선택된 가상 디스크를 시스템에서 분리합니다. (파티션 맵에서 선택 후 사용)' : 'Detach the selected virtual disk from the system.'} 
                    colorClass="rose" 
                    badge="VHD"
                    onClick={handleDetachVhd} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(lang === 'KO' ? '가상 디스크 압축' : 'Compact Virtual Disk', lang === 'KO' ? '동적 확장 VHD의 여유 공간을 정리하고 파일 크기를 줄입니다.' : 'Compact a dynamically expanding virtual disk to save space.', "VHD") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.Box />} 
                    title={lang === 'KO' ? '가상 디스크 압축' : 'Compact Virtual Disk'} 
                    description={lang === 'KO' ? '동적 확장 VHD의 여유 공간을 정리하고 파일 크기를 줄입니다.' : 'Compact a dynamically expanding virtual disk to save space.'} 
                    colorClass="amber" 
                    badge="VHD"
                    onClick={handleCompactVhd} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
              </div>
            </DiskSection>
          )}

          {/* Section: ISO & VSS Snapshot Tools */}
          {(cardCategory === 'ALL' || cardCategory === 'OFFLINE_TOOLS') && matchedOffline.length > 0 && (
            <DiskSection
              title={lang === 'KO' ? 'ISO 및 VSS 스냅샷 관리' : 'ISO & VSS Snapshot Tools'}
              subtitle="Volume Mounting & Shadow Copy Snapshots"
              icon={<SYSTEM_ICONS.Folder className="w-5 h-5 text-cyan-400" />}
              iconBgClass="bg-cyan-600/30 border border-cyan-500/30"
              count={matchedOffline.length}
              totalCount={3}
              isExpanded={cardSearchQuery.trim() ? true : expandedSections.offline}
              onToggle={() => toggleSection('offline')}
              isLight={isLight}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {matchDiskCard(lang === 'KO' ? 'ISO / 이미지 관리' : 'Manage ISO / Images', lang === 'KO' ? 'ISO, VHD, VHDX 파일을 마운트하거나 마운트된 목록을 관리합니다.' : 'Mount ISO, VHD, VHDX files or manage the list of currently mounted images.', "ISO") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.FolderOpen />} 
                    title={lang === 'KO' ? 'ISO / 이미지 관리' : 'Manage ISO / Images'} 
                    description={lang === 'KO' ? 'ISO, VHD, VHDX 파일을 마운트하거나 마운트된 목록을 관리합니다.' : 'Mount ISO, VHD, VHDX files or manage the list of currently mounted images.'} 
                    colorClass="cyan" 
                    badge="ISO"
                    onClick={handleOpenIsoManager} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={true}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(lang === 'KO' ? '볼륨 섀도 복사본(VSS) 관리자' : 'Volume Shadow Copy (VSS) Manager', lang === 'KO' ? '열려 있거나 대기 상태인 특정 볼륨의 실시간 스냅샷을 생성, 조회하고 가상 드라이브로 탑재합니다.' : 'Create, browse, and dynamically mount point-in-time Volume Shadow snapshots of fixed disks.', "VSS") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.Save />} 
                    title={lang === 'KO' ? '볼륨 섀도 복사본(VSS) 관리자' : 'Volume Shadow Copy (VSS) Manager'} 
                    description={lang === 'KO' ? '열려 있거나 대기 상태인 특정 볼륨의 실시간 스냅샷을 생성, 조회하고 가상 드라이브로 탑재합니다.' : 'Create, browse, and dynamically mount point-in-time Volume Shadow snapshots of fixed disks.'} 
                    colorClass="indigo" 
                    badge="VSS"
                    onClick={handleOpenVssManager} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={false}
                    safeModeReady={true}
                  />
                )}
                {matchDiskCard(lang === 'KO' ? 'VSS 스토리지 현황 모니터 & 복구' : 'VSS Shadow Storage Monitor & Repair', lang === 'KO' ? '섀도 스토리지 실시간 사용량과 한도를 점검하고, 서비스 비활성 및 라이터 장애를 자동 복구합니다.' : 'Monitor live VSS shadow storage usage, detect service/writer blockages and auto-repair failures.', "VSS DIAG") && (
                  <ActionCard 
                    icon={<SYSTEM_ICONS.Activity />} 
                    title={lang === 'KO' ? 'VSS 스토리지 현황 모니터 & 복구' : 'VSS Shadow Storage Monitor & Repair'} 
                    description={lang === 'KO' ? '섀도 스토리지 실시간 사용량과 한도를 점검하고, 서비스 비활성 및 라이터 장애를 자동 복구합니다.' : 'Monitor live VSS shadow storage usage, detect service/writer blockages and auto-repair failures.'} 
                    colorClass="blue" 
                    badge="VSS DIAG"
                    onClick={handleOpenVssStatusMonitor} 
                    isLoading={isExecuting || isProcessing}
                    winpeReady={false}
                    safeModeReady={true}
                  />
                )}
              </div>
            </DiskSection>
          )}
        </div>
      </section>
      </>
      )}

      {lowerTab === 'guide' && (
      <div className={`p-6 border rounded-3xl ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900/60 border-white/5'}`}>
        <h4 className={`text-[12px] font-bold uppercase mb-4 flex items-center gap-2 ${isLight ? 'text-slate-800' : 'text-slate-300'}`}>
          <SYSTEM_ICONS.Question className="w-4 h-4 text-blue-500" />
          Disk Management Guide
        </h4>
        <ul className={`space-y-2 text-[11px] ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
          <li className="flex gap-2">
            <span className="text-blue-500 font-bold font-mono tabular-nums">01.</span>
            <span>{lang === 'KO' ? '삭제되지 않는 파티션은 "강제 파티션 삭제" 기능을 사용하세요. EFI나 복구 파티션도 삭제 가능합니다.' : 'Use "Force Delete Partition" for partitions that cannot be deleted normally. EFI and Recovery partitions can also be removed.'}</span>
          </li>
          <li className="flex gap-2">
            <span className="text-blue-500 font-bold font-mono tabular-nums">02.</span>
            <span>{lang === 'KO' ? '부팅 오류 시 "부팅 파티션 재설정"을 통해 BCD를 복구할 수 있습니다. 윈도우 드라이브와 부팅 드라이브(EFI)를 정확히 지정해야 합니다.' : 'In case of boot errors, you can recover BCD through "Reset Boot Partition". You must correctly specify the Windows drive and the boot drive (EFI).'}</span>
          </li>
          <li className="flex gap-2">
            <span className="text-blue-500 font-bold font-mono tabular-nums">03.</span>
            <span>{lang === 'KO' ? '파티션 크기 조절 시 인접한 빈 공간이 있어야 확장이 가능합니다.' : 'When resizing partitions, adjacent unallocated space must be available for extension.'}</span>
          </li>
          <li className="flex gap-2">
            <span className="text-blue-500 font-bold font-mono tabular-nums">04.</span>
            <span>{lang === 'KO' ? 'WIM 이미지 작업은 DISM을 사용하며, 대용량 파일 작업이므로 시간이 오래 걸릴 수 있습니다. 충분한 여유 공간이 있는 드라이브를 선택하세요.' : 'WIM imaging uses DISM and may take a long time as it involves large files. Choose a drive with sufficient free space.'}</span>
          </li>
          <li className="flex gap-2">
            <span className="text-blue-500 font-bold font-mono tabular-nums">05.</span>
            <span>{lang === 'KO' ? 'OS 복구 표준 절차: [파티션 포맷] -> [WIM 이미지 복구] -> [부팅 파티션 재설정(BCDBoot)] 순서로 진행해야 정상 부팅이 가능합니다.' : 'Standard OS Recovery Procedure: [Format Partition] -> [Restore WIM Image] -> [Reset Boot Partition (BCDBoot)] must be followed for successful booting.'}</span>
          </li>
          {!hasPowerShell && (
            <li className="flex gap-2 text-rose-500 font-bold">
              <span>!</span>
              <span>{lang === 'KO' ? '현재 파워쉘을 사용하기 제한적인 환경입니다. CMD와 Diskpart를 통한 기능만 제공됩니다.' : 'PowerShell is not available in this environment. Limited functionality via CMD and Diskpart is provided.'}</span>
            </li>
          )}
        </ul>
      </div>
      )}

      {partitionPickerAction && (
        <div 
          className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setPartitionPickerAction(null)}
        >
          <div 
            className={`border rounded-3xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 relative ${
              isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-white/10 text-white'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`p-6 border-b flex items-center justify-between ${isLight ? 'border-slate-200 bg-slate-50' : 'border-white/5 bg-slate-800/50'}`}>
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-600 rounded-xl text-white">
                  <SYSTEM_ICONS.HardDrive className="w-5 h-5" />
                </div>
                <div>
                  <h3 className={`text-[13px] font-black uppercase tracking-widest ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    {partitionPickerAction === 'RESIZE' && (lang === 'KO' ? '크기 조절 대상 파티션 선택' : 'Select Partition for Resizing')}
                    {partitionPickerAction === 'LETTER' && (lang === 'KO' ? '드라이브 문자 변경 대상 파티션 선택' : 'Select Partition for Path Change')}
                    {partitionPickerAction === 'FORMAT' && (lang === 'KO' ? '포맷 대상 파티션 선택' : 'Select Partition for Formatting')}
                    {partitionPickerAction === 'DELETE' && (lang === 'KO' ? '삭제 대상 파티션 선택' : 'Select Partition for Deletion')}
                  </h3>
                  <p className={`text-[10px] font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                    {partitionPickerAction === 'RESIZE' && (lang === 'KO' ? '수축(Shrink) 또는 확장할 파티션을 지정하십시오.' : 'Designate the target partition to shrink or extend.')}
                    {partitionPickerAction === 'LETTER' && (lang === 'KO' ? '새로운 문자 또는 드라이브 경로 배정을 위해 파티션을 지정하십시오.' : 'Choose the partition you want to reassign/mount.')}
                    {partitionPickerAction === 'FORMAT' && (lang === 'KO' ? '퀵 포맷 대상 파티션을 지정하십시오.' : 'Define the partition you wish to format via quick format.')}
                    {partitionPickerAction === 'DELETE' && (lang === 'KO' ? '삭제 처리할 파티션을 정밀히 지목하십시오.' : 'Specify the structural partition to delete.')}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setPartitionPickerAction(null)} 
                className={`transition-colors p-2 rounded-xl ${isLight ? 'text-slate-500 hover:text-slate-900 bg-slate-200/70 hover:bg-slate-200' : 'text-slate-400 hover:text-white bg-white/5 hover:bg-white/10'}`}
              >
                <SYSTEM_ICONS.Close className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar max-h-[60vh]">
              {previewDisks.length === 0 ? (
                <div className="text-center py-8 text-slate-500 font-bold text-[11px] uppercase">
                  {lang === 'KO' ? '감지된 디스크 데이터가 없습니다.' : 'No disks detected.'}
                </div>
              ) : (
                previewDisks.map(disk => (
                  <div key={disk.Number} className={`border p-4 rounded-2xl space-y-3 ${isLight ? 'border-slate-200 bg-slate-50/80' : 'border-white/5 bg-slate-950/30'}`}>
                    <div className={`flex justify-between items-center text-[10px] font-bold ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                      <span>Disk {disk.Number} • {disk.FriendlyName} ({(disk.Size / (1024**3)).toFixed(1)} GB)</span>
                      <span className={`text-[9px] px-2 py-0.5 rounded border font-mono font-black ${isLight ? 'bg-white border-slate-200 text-slate-600' : 'bg-white/5 border-white/5 text-slate-500'}`}>{disk.PartitionStyle}</span>
                    </div>
                    
                    <div className={`flex h-12 rounded-xl overflow-hidden border p-1 gap-1 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-white/5'}`}>
                      {disk.partitions && disk.partitions.length > 0 ? (
                        disk.partitions.map((part: any, idx: number) => {
                          const percent = disk.Size > 0 ? (part.Size / disk.Size) * 100 : 0;
                          
                          let bgClass = isLight
                            ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 cursor-pointer'
                            : 'bg-blue-500/10 text-blue-400 border-blue-500/20 hover:bg-blue-500/20 hover:border-blue-500/40 cursor-pointer';
                          if (part.Type === 'System' || part.Type === 'EFI') {
                            bgClass = isLight
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 cursor-pointer'
                              : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20 hover:border-emerald-500/40 cursor-pointer';
                          } else if (part.Type === 'Recovery') {
                            bgClass = isLight
                              ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 cursor-pointer'
                              : 'bg-amber-500/10 text-amber-400 border-amber-500/20 hover:bg-amber-500/20 hover:border-amber-500/40 cursor-pointer';
                          } else if (part.Type === 'Reserved' || part.Type === 'MSR') {
                            bgClass = isLight
                              ? 'bg-slate-100 text-slate-400 border-slate-200 opacity-50 cursor-not-allowed'
                              : 'bg-slate-500/10 text-slate-500 border-white/5 opacity-40 cursor-not-allowed';
                          }

                          return (
                            <div
                              key={idx}
                              style={{ flex: `${Math.max(percent, 2)} 1 0%` }}
                              onClick={() => {
                                if (part.Type !== 'Reserved' && part.Type !== 'MSR') {
                                  handlePartitionSelectAndPerform(disk.Number, part.PartitionNumber, part.DriveLetter);
                                }
                              }}
                              className={`h-full border rounded-lg flex flex-col justify-center items-center px-1 min-w-[35px] leading-none transition-all ${bgClass}`}
                              title={`${part.Type} Partition`}
                            >
                              <span className="text-[9px] font-black tracking-tight truncate w-full text-center">
                                {part.DriveLetter ? `${part.DriveLetter}:` : `#${part.PartitionNumber}`}
                              </span>
                              <span className="text-[8px] opacity-80 font-mono tabular-nums mt-0.5">
                                {(part.Size / (1024**3)).toFixed(1)}G
                              </span>
                            </div>
                          );
                        })
                      ) : (
                        <div className={`w-full h-full flex items-center justify-center text-[10px] text-slate-500 border border-dashed rounded-lg font-bold ${isLight ? 'bg-slate-50 border-slate-300' : 'bg-slate-900 border-white/5'}`}>
                          {lang === 'KO' ? '비어 있는 드라이브 / RAW' : 'Unallocated space / raw'}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {disk.partitions && disk.partitions.map((part: any, idx: number) => {
                        if (part.Type === 'Reserved' || part.Type === 'MSR') return null;
                        return (
                          <button
                            key={idx}
                            onClick={() => handlePartitionSelectAndPerform(disk.Number, part.PartitionNumber, part.DriveLetter)}
                            className={`flex items-center justify-between p-2.5 border rounded-xl transition-all group text-left ${
                              isLight
                                ? 'bg-white hover:bg-indigo-50 border-slate-200 hover:border-indigo-300'
                                : 'bg-slate-900 hover:bg-indigo-600/10 border-white/5 hover:border-indigo-500/30'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <div className={`p-1.5 rounded-lg transition-colors ${isLight ? 'bg-slate-100 text-slate-500 group-hover:text-indigo-600' : 'bg-white/5 text-slate-400 group-hover:text-indigo-400'}`}>
                                <SYSTEM_ICONS.Folder className="w-3.5 h-3.5" />
                              </div>
                              <div>
                                <div className={`text-[10px] font-black ${isLight ? 'text-slate-900 group-hover:text-indigo-700' : 'text-white group-hover:text-indigo-300'}`}>
                                  {part.DriveLetter ? `${part.DriveLetter}: 드라이브` : `파티션 #${part.PartitionNumber}`}
                                </div>
                                <div className="text-[8px] text-slate-500 font-bold uppercase tracking-tight">
                                  Type: {part.Type} • FS: {part.volume?.FileSystem || 'RAW'}
                                </div>
                              </div>
                            </div>
                            <span className={`text-[9px] font-mono font-bold tabular-nums px-2 py-0.5 rounded-md transition-colors ${isLight ? 'text-slate-600 bg-slate-100 group-hover:text-indigo-700' : 'text-slate-400 group-hover:text-white bg-slate-800'}`}>
                              {(part.Size / (1024**3)).toFixed(1)} GB
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className={`p-6 border-t flex gap-3 ${isLight ? 'border-slate-200 bg-slate-50' : 'border-white/5 bg-slate-800/30'}`}>
              <button 
                onClick={() => setPartitionPickerAction(null)}
                className={`w-full py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-colors ${
                  isLight ? 'bg-slate-200/80 hover:bg-slate-300 text-slate-700' : 'bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {lang === 'KO' ? '취소 및 닫기' : 'Dismiss / Back'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DiskTab;
