import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useModalStore, ModalType } from '@/store/useModalStore';
import {
  Search,
  X,
  CornerDownLeft,
  Wrench,
  HardDrive,
  Layers,
  RotateCcw,
  Activity,
  Sliders,
  FileText
} from 'lucide-react';

interface QuickModalLauncherProps {
  isOpen: boolean;
  onClose: () => void;
  lang: 'KO' | 'EN';
}

interface ModalItem {
  id: ModalType;
  titleKo: string;
  titleEn: string;
  descKo: string;
  descEn: string;
  category: 'disk' | 'repair' | 'shell';
  badgeKo: string;
  badgeEn: string;
  color: string;
  icon: React.ReactNode;
  defaultPayload?: any;
}

const MODAL_ITEMS: ModalItem[] = [
  {
    id: 'DISK_SMART_DIAGNOSTIC',
    titleKo: '물리 디스크 SMART IOCTL 실시간 정밀 진단',
    titleEn: 'Physical Disk SMART IOCTL Diagnostic',
    descKo: 'SSD/NVMe 수명율, 배드섹터, 재할당 섹터 카운트, NVMe 온도 실시간 조회',
    descEn: 'SSD/NVMe health percentage, bad sectors, reallocated counts & temp',
    category: 'disk',
    badgeKo: 'SMART 진단',
    badgeEn: 'SMART IOCTL',
    color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    icon: <HardDrive className="w-4 h-4" />,
    defaultPayload: { diskNumber: 0, driveIndex: 0, friendlyName: 'PhysicalDrive 0' }
  },
  {
    id: 'DISK_CREATE',
    titleKo: '새 단순 볼륨 및 파티션 생성기',
    titleEn: 'New Partition & Volume Creator',
    descKo: '미할당 디스크 영역에 Primary 주 파티션 또는 EFI/MSR/복구 볼륨 생성',
    descEn: 'Create primary, EFI, MSR, or recovery partitions on unallocated disk space',
    category: 'disk',
    badgeKo: '파티션 생성',
    badgeEn: 'CREATE PART',
    color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'DISK_RESIZE',
    titleKo: '파티션 볼륨 용량 확장 / 축소 (Resize)',
    titleEn: 'Partition Volume Resize & Extend',
    descKo: '디스크 공간 손실 없이 파티션 크기를 축소하거나 인접 미할당 공간으로 확장',
    descEn: 'Safely shrink or extend volume into unallocated space without data loss',
    category: 'disk',
    badgeKo: '용량 조절',
    badgeEn: 'RESIZE',
    color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    icon: <Sliders className="w-4 h-4" />
  },
  {
    id: 'DISK_CHANGE_LETTER',
    titleKo: '드라이브 문자(Letter) 변경 및 할당기',
    titleEn: 'Drive Letter Assignment & Change',
    descKo: '충돌하거나 누락된 볼륨의 마운트 문자(C~Z) 재할당 및 경로 탑재',
    descEn: 'Assign or reassign drive letter (C-Z) to resolve volume mount conflicts',
    category: 'disk',
    badgeKo: '드라이브 문자',
    badgeEn: 'DRIVE LETTER',
    color: 'text-purple-400 bg-purple-500/10 border-purple-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'DISK_BATCH_CREATE',
    titleKo: '디스크 파티션 일괄 분할 및 포맷 생성기',
    titleEn: 'Batch Disk Partition & Format Creator',
    descKo: 'EFI 100MB, MSR 16MB, Windows OS, 데이터 파티션 1클릭 일괄 생성',
    descEn: 'Batch create standard EFI, MSR, OS, and Data partitions in 1 click',
    category: 'disk',
    badgeKo: '일괄 분할',
    badgeEn: 'BATCH PART',
    color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'DISK_FORMAT',
    titleKo: '파티션 포맷 및 파일시스템(NTFS/FAT32/exFAT) 초기화',
    titleEn: 'Partition Format & Filesystem Init',
    descKo: 'NTFS, ReFS, FAT32, exFAT 파일 시스템 선택 포맷 및 볼륨 라벨 설정',
    descEn: 'Format volume to NTFS, FAT32, or exFAT with custom allocation unit size',
    category: 'disk',
    badgeKo: '포맷',
    badgeEn: 'FORMAT',
    color: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'DISK_DELETE',
    titleKo: '파티션 삭제 및 미할당 공간 회수',
    titleEn: 'Delete Partition & Space Recovery',
    descKo: '불필요한 OEM 복구 파티션 또는 더미 볼륨을 강제 삭제하여 공간 회수',
    descEn: 'Force delete partition or OEM recovery partition to reclaim unallocated space',
    category: 'disk',
    badgeKo: '파티션 삭제',
    badgeEn: 'DELETE PART',
    color: 'text-rose-500 bg-rose-500/10 border-rose-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'WIM_CAPTURE_OPTIONS',
    titleKo: 'WIM 이미지 캡처 & 옵션 설정',
    titleEn: 'WIM Image Capture & Build Options',
    descKo: '설치된 Windows 파티션을 install.wim 파일로 직접 캡처 및 압축',
    descEn: 'Capture active or offline Windows partition to install.wim archive',
    category: 'disk',
    badgeKo: 'WIM 캡처',
    badgeEn: 'WIM CAPTURE',
    color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    icon: <Layers className="w-4 h-4" />
  },
  {
    id: 'WIM_APPLY_OPTIONS',
    titleKo: 'WIM / ESD 이미지 적용 & OS 배포 옵션',
    titleEn: 'WIM / ESD Image Apply & OS Deployment',
    descKo: 'WIM 이미지를 타겟 파티션에 압축 해제하고 EFI 부팅 파일을 자동 생성',
    descEn: 'Apply WIM/ESD images to target partition with EFI boot file generation',
    category: 'disk',
    badgeKo: 'WIM 적용',
    badgeEn: 'WIM APPLY',
    color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    icon: <Layers className="w-4 h-4" />
  },
  {
    id: 'WIM_EXPORT_OPTIONS',
    titleKo: 'WIM / ESD 이미지 내보내기 & 압축 변환',
    titleEn: 'WIM / ESD Image Export & Compression',
    descKo: 'WIM 이미지를 ESD(Recovery) 포맷으로 변환하거나 원하는 인덱스만 추출',
    descEn: 'Export WIM/ESD images, convert to recovery compression, and extract indices',
    category: 'disk',
    badgeKo: 'WIM 변환',
    badgeEn: 'WIM EXPORT',
    color: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    icon: <Layers className="w-4 h-4" />
  },
  {
    id: 'WIM_INDEX_SELECT',
    titleKo: 'WIM 이미지 내 다중 인덱스(SKU) 선택기',
    titleEn: 'WIM Image Index (SKU) Selector',
    descKo: 'Home, Pro, Enterprise 등 WIM 파일 내부의 에디션 인덱스 목록 조회 및 선택',
    descEn: 'Inspect and select specific Windows edition index within multi-SKU WIM files',
    category: 'disk',
    badgeKo: '인덱스 선택',
    badgeEn: 'WIM INDEX',
    color: 'text-sky-400 bg-sky-500/10 border-sky-500/30',
    icon: <Layers className="w-4 h-4" />
  },
  {
    id: 'VHD_CREATE_OPTIONS',
    titleKo: 'VHD / VHDX 가상 하드디스크 생성기',
    titleEn: 'VHD / VHDX Virtual Disk Creator',
    descKo: '동적 확장 또는 고정 크기 VHDX 파일 생성 및 디스크 파티션 자동 초기화',
    descEn: 'Create dynamic/fixed VHDX virtual disks with auto-partitioning',
    category: 'disk',
    badgeKo: 'VHD 생성',
    badgeEn: 'VHD CREATE',
    color: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'ISO_MANAGER',
    titleKo: 'ISO 이미지 가상 드라이브 마운트 & 추출',
    titleEn: 'ISO Virtual Disk Mount & Extraction',
    descKo: 'Windows 설치 ISO 파일 마운트, sources 폴더 접근 및 마운트 해제',
    descEn: 'Mount ISO images, access sources directory, and dismount virtual drives',
    category: 'disk',
    badgeKo: 'ISO 마운트',
    badgeEn: 'ISO MANAGER',
    color: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    icon: <Layers className="w-4 h-4" />
  },
  {
    id: 'VSS_MANAGER',
    titleKo: 'VSS 볼륨 섀도 복사본 및 스토리지 관리',
    titleEn: 'VSS Volume Shadow Copy & Storage Manager',
    descKo: '드라이브별 볼륨 섀도 스냅샷 조회, 용량 할당 제어 및 마운트 관리',
    descEn: 'Inspect VSS snapshots, configure shadow storage, and mount/rollback',
    category: 'disk',
    badgeKo: 'VSS 섀도',
    badgeEn: 'VSS SHADOW',
    color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
    icon: <RotateCcw className="w-4 h-4" />
  },
  {
    id: 'VSS_STATUS_MONITOR',
    titleKo: 'VSS 볼륨 섀도 복사본 실시간 진단 모니터',
    titleEn: 'VSS Volume Shadow Copy Live Diagnostics',
    descKo: 'VSS 라이터 오류 검출, 섀도 볼륨 스토리지 한도 재조정 및 서비스 블록 해제',
    descEn: 'Real-time VSS writer diagnostics, shadow storage resizing & lock clearing',
    category: 'disk',
    badgeKo: 'VSS 모니터',
    badgeEn: 'VSS MONITOR',
    color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
    icon: <RotateCcw className="w-4 h-4" />
  },
  {
    id: 'IMAGING_PROGRESS',
    titleKo: '디스크 백업 및 복원 실시간 진행 모니터',
    titleEn: 'Disk Imaging & Restore Progress Monitor',
    descKo: 'WIM 백업, 복원, VSS 스냅샷 작업의 진행률(%) 및 전송 상태 모니터링',
    descEn: 'Real-time percentage and throughput monitor for disk imaging',
    category: 'disk',
    badgeKo: '이미징 모니터',
    badgeEn: 'IMAGING',
    color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    icon: <Activity className="w-4 h-4" />
  },
  {
    id: 'CHKDSK',
    titleKo: 'CHKDSK 파일 시스템 복구 위저드',
    titleEn: 'CHKDSK File System Repair Wizard',
    descKo: 'NTFS/FAT 파일 시스템 불량 섹터 정밀 검사 및 파일 레코드 복구',
    descEn: 'NTFS/FAT file system bad sector scan and record repair',
    category: 'repair',
    badgeKo: '디스크 검사',
    badgeEn: 'CHKDSK',
    color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    icon: <HardDrive className="w-4 h-4" />
  },
  {
    id: 'BOOT_REPAIR',
    titleKo: '부팅 BCD 수리 및 EFI 부트로더 재건',
    titleEn: 'Boot BCD & EFI Loader Repair',
    descKo: '손상된 BCD 스토어 복구, UEFI EFI 부팅 파티션 재작성 및 부팅 순서 복원',
    descEn: 'Repair corrupted BCD store, rebuild EFI system partition and boot flow',
    category: 'repair',
    badgeKo: '부팅 수리',
    badgeEn: 'BCD REPAIR',
    color: 'text-orange-400 bg-orange-500/10 border-orange-500/30',
    icon: <Wrench className="w-4 h-4" />
  },
  {
    id: 'HELP_DETAIL',
    titleKo: '디스크 & 파티션 엔지니어 가이드',
    titleEn: 'Disk & Partition Engineering Guide',
    descKo: 'WIM 캡처/적용, 파티션 포맷, VSS 복구 및 부팅 파티션 기술 설명서',
    descEn: 'Technical guides for WIM capture/apply, partition formatting, and boot repair',
    category: 'shell',
    badgeKo: '가이드',
    badgeEn: 'DOCS',
    color: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    icon: <FileText className="w-4 h-4" />,
    defaultPayload: { helpKey: 'captureWim', topicKey: 'disk' }
  }
];

export const QuickModalLauncher: React.FC<QuickModalLauncherProps> = ({ isOpen, onClose, lang }) => {
  const { openModal } = useModalStore();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const isKo = lang === 'KO';

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  const filteredItems = useMemo(() => {
    const q = query.toLowerCase().trim();
    return MODAL_ITEMS.filter(item => {
      if (activeCategory !== 'all' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const matchKo = item.titleKo.toLowerCase().includes(q) || item.descKo.toLowerCase().includes(q);
      const matchEn = item.titleEn.toLowerCase().includes(q) || item.descEn.toLowerCase().includes(q);
      const matchId = item.id.toLowerCase().includes(q);
      const matchBadge = item.badgeKo.toLowerCase().includes(q) || item.badgeEn.toLowerCase().includes(q);
      return matchKo || matchEn || matchId || matchBadge;
    });
  }, [query, activeCategory]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredItems.length]);

  const DISK_ACTION_MODAL_MAP: Partial<Record<ModalType, string>> = {
    DISK_CREATE: 'part_create',
    DISK_RESIZE: 'part_resize',
    DISK_CHANGE_LETTER: 'part_letter',
    DISK_BATCH_CREATE: 'part_batch',
    DISK_FORMAT: 'part_format',
    DISK_DELETE: 'part_delete',
    WIM_CAPTURE_OPTIONS: 'wim_capture',
    WIM_APPLY_OPTIONS: 'wim_apply',
    WIM_EXPORT_OPTIONS: 'wim_export',
    VHD_CREATE_OPTIONS: 'vhd_create',
    ISO_MANAGER: 'iso_manager',
    VSS_MANAGER: 'vss_manager',
    VSS_STATUS_MONITOR: 'vss_status_monitor'
  };

  const handleLaunch = (item: ModalItem) => {
    onClose();
    const diskAction = DISK_ACTION_MODAL_MAP[item.id];
    if (diskAction) {
      window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: diskAction } }));
      return;
    }
    openModal(item.id, item.defaultPayload);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1) % Math.max(1, filteredItems.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        handleLaunch(filteredItems[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  useEffect(() => {
    if (listRef.current) {
      const activeEl = listRef.current.children[selectedIndex] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[99999] bg-black/75 backdrop-blur-md flex items-start justify-center pt-[10vh] p-4 animate-in fade-in duration-150 cursor-pointer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[80vh] cursor-default animate-in zoom-in-95 duration-150"
      >
        <div className="p-4 border-b border-white/10 flex items-center gap-3 bg-slate-950/60">
          <Search className="w-5 h-5 text-indigo-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isKo ? '파티션 & 디스크 도구 검색... (예: 포맷, 리사이즈, WIM, VHD, ISO, VSS, BCD, SMART)' : 'Search partition & disk modals... (Format, Resize, WIM, VHD, ISO, VSS, BCD, SMART)'}
            className="flex-1 bg-transparent text-sm font-medium text-slate-100 placeholder:text-slate-500 outline-none"
          />
          {query ? (
            <button
              onClick={() => { setQuery(''); inputRef.current?.focus(); }}
              className="p-1 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/5 text-[10px] font-mono text-slate-400 border border-white/5 select-none">
              <span>ESC to close</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-white/5 bg-slate-950/30 overflow-x-auto custom-scrollbar text-xs font-mono">
          {[
            { id: 'all', labelKo: '전체 (All)', labelEn: 'All' },
            { id: 'disk', labelKo: '💾 파티션 / WIM / VSS', labelEn: 'Disk & Partition' },
            { id: 'repair', labelKo: '🔧 부팅 / CHKDSK', labelEn: 'Boot & Chkdsk' },
            { id: 'shell', labelKo: '📘 기술 가이드', labelEn: 'Guide' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveCategory(tab.id)}
              className={`px-2.5 py-1 rounded-xl transition-all whitespace-nowrap cursor-pointer text-[11px] font-bold ${
                activeCategory === tab.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              {isKo ? tab.labelKo : tab.labelEn}
            </button>
          ))}
        </div>

        <div ref={listRef} className="overflow-y-auto flex-1 p-2 space-y-1 custom-scrollbar">
          {filteredItems.length === 0 ? (
            <div className="p-10 text-center text-slate-400 space-y-2">
              <p className="font-bold text-sm">{isKo ? '일치하는 파티션 도구가 없습니다.' : 'No matching partition tools found.'}</p>
              <p className="text-xs text-slate-500">{isKo ? '검색어를 변경하거나 카테고리 필터를 초기화해 보세요.' : 'Try a different search query or reset category filter.'}</p>
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={() => handleLaunch(item)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`p-3 rounded-2xl transition-all cursor-pointer flex items-center justify-between gap-3 border ${
                    isSelected
                      ? 'bg-indigo-600/20 border-indigo-500/40 text-white shadow-md'
                      : 'border-transparent hover:bg-white/5 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`p-2 rounded-xl border shrink-0 ${item.color}`}>
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-100 truncate">
                          {isKo ? item.titleKo : item.titleEn}
                        </span>
                        <span className={`text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded border shrink-0 ${item.color}`}>
                          {isKo ? item.badgeKo : item.badgeEn}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {isKo ? item.descKo : item.descEn}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">
                      {item.id}
                    </span>
                    <CornerDownLeft className={`w-4 h-4 transition-all ${isSelected ? 'text-indigo-400 translate-x-0.5' : 'opacity-0'}`} />
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-950/70 border-t border-white/5 flex items-center justify-between text-[11px] font-mono text-slate-400">
          <div className="flex items-center gap-3">
            <span>↑↓ 이동 (Navigate)</span>
            <span>·</span>
            <span>↵ 실행 (Launch)</span>
            <span>·</span>
            <span>Esc 닫기 (Close)</span>
          </div>
          <span className="text-indigo-400 font-bold">
            {isKo ? `총 ${filteredItems.length}개 도구` : `${filteredItems.length} Tools`}
          </span>
        </div>
      </div>
    </div>
  );
};
