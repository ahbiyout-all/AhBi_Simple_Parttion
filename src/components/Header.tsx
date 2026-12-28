import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { SYSTEM_ICONS, THEMES, ThemeId, APP_VERSION } from '@/constants';
import { Language, ThemeConfig, LogEntry } from '@/types';
import { systemApi } from '@/services/systemApi';
import { WinpeDialog } from '@/lib/winpeDialog';
import { useModalStore } from '@/store/useModalStore';
import { useAppStore } from '@/store/useAppStore';
import {
  Search,
  X,
  Sliders,
  Settings as SettingsIcon,
  HardDrive,
  ShieldCheck,
  Paintbrush,
  CornerDownLeft,
  Wrench,
  FileText,
  Layers,
  Monitor,
  Disc,
  RotateCcw,
  Activity,
  ChevronDown,
  HelpCircle
} from 'lucide-react';

interface HeaderProps {
  theme: ThemeConfig;
  themeId: ThemeId;
  setThemeId: (id: ThemeId) => void;
  lang: Language;
  setLang: (lang: Language) => void;
  editionId: string;
  t: any;
  syncIdentity: () => void;
  isTooltipEnabled: boolean;
  setIsTooltipEnabled: (enabled: boolean) => void;
  isHelpMode: boolean;
  setIsHelpMode: (mode: boolean) => void;
  targetDrive: string;
  setTargetDrive: (drive: string) => void;
  autoRestore: boolean;
  setAutoRestore: (auto: boolean) => void;
  createRestorePoint: () => Promise<boolean>;
  runSystemAction?: any;
  addLog?: (msg: string, type?: LogEntry['type']) => void;
  onAppReset?: () => void;
  onQuit?: () => void;
}

const Header: React.FC<HeaderProps> = ({
  theme,
  themeId,
  setThemeId,
  lang,
  setLang,
  isTooltipEnabled,
  setIsTooltipEnabled,
  targetDrive,
  setTargetDrive,
  createRestorePoint,
  runSystemAction,
  addLog,
  onQuit
}) => {
  const isKo = lang === 'KO';
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'all' | 'theme' | 'modules' | 'system'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedSearchIndex, setSelectedSearchIndex] = useState(0);
  const [settingsSearchQuery, setSettingsSearchQuery] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const { openModal, minimizedModals, restoreModal } = useModalStore();
  const {
    detectedDrives,
    activeTab,
    setActiveTab,
    isStandalone,
    isAdmin,
    uiScale,
    setUiScale,
    tooltipScale,
    setTooltipScale,
    envFilter,
    setEnvFilter
  } = useAppStore();

  const openSettingsWithTab = (tab: 'all' | 'theme' | 'modules' | 'system', filterText = '') => {
    setSettingsTab(tab);
    setSettingsSearchQuery(filterText);
    setIsSettingsOpen(true);
    setIsSearchOpen(false);
    setOpenMenu(null);
    setSearchQuery('');
  };

  const focusDiskWorkspace = (action?: () => void) => {
    setActiveTab('disk');
    if (action) action();
  };

  const handleMenuAction = async (actionId: string) => {
    setOpenMenu(null);
    switch (actionId) {
      case 'sync_admin':
        if (!isAdmin) {
          const elevate = await WinpeDialog.confirm(
            isKo
              ? '현재 일반 권한으로 실행 중입니다. 관리자 권한으로 재실행하시겠습니까?'
              : 'Running with standard user privileges. Restart as Administrator?',
            isKo ? '관리자 권한 요청' : 'Admin Privileges Required'
          );
          if (elevate) await systemApi.restartAsAdmin();
        } else if (addLog) {
          addLog(isKo ? '[권한 확인] Administrator 최고 관리자 권한 확인됨' : '[Admin] Verified Administrator privileges', 'success');
        }
        break;
      case 'open_logs':
        focusDiskWorkspace();
        try {
          if (runSystemAction) {
            const { PathManager } = await import('@/utils/pathManager');
            const logPath = PathManager.getConfig().logs;
            await runSystemAction('open-log-folder', { safeLogPath: logPath }, isKo ? '로그 폴더 열기' : 'Open Logs Folder');
          }
        } catch (e) {
          console.error(e);
        }
        break;
      case 'reboot_sys': {
        const confirmed = await WinpeDialog.confirm(
          isKo
            ? '정말 시스템을 지금 재부팅하시겠습니까? 저장되지 않은 작업이 손실될 수 있습니다.'
            : 'Reboot the system now? Any unsaved work may be lost.',
          isKo ? '시스템 재부팅' : 'Reboot System'
        );
        if (confirmed && runSystemAction) {
          runSystemAction('system-reboot', null, 'SYSTEM_REBOOT');
        }
        break;
      }
      case 'part_create':
      case 'part_resize':
      case 'part_letter':
      case 'part_batch':
      case 'part_format':
      case 'part_delete':
      case 'wim_capture':
      case 'wim_apply':
      case 'wim_export':
      case 'vhd_create':
      case 'iso_manager':
      case 'vss_manager':
      case 'vss_status_monitor':
        focusDiskWorkspace(() => {
          window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: actionId } }));
        });
        break;
      case 'smart_monitor':
        setActiveTab('smart');
        break;
      case 'smart_scan':
        focusDiskWorkspace(() =>
          openModal('DISK_SMART_DIAGNOSTIC', { diskNumber: 0, driveIndex: 0, friendlyName: 'PhysicalDrive 0' })
        );
        break;
      case 'chkdsk_wizard':
        focusDiskWorkspace(() => openModal('CHKDSK'));
        break;
      case 'create_restore':
        focusDiskWorkspace(async () => {
          await createRestorePoint();
        });
        break;
      case 'boot_repair':
        focusDiskWorkspace(() => openModal('BOOT_REPAIR'));
        break;
      default:
        break;
    }
  };

  // Search catalogue
  const searchableItems = useMemo(() => {
    const runModal = (modalId: Parameters<typeof openModal>[0], data?: any) => {
      setActiveTab('disk');
      setIsSearchOpen(false);
      setSearchQuery('');
      openModal(modalId, data);
    };
    const runDiskAction = (action: string) => {
      setActiveTab('disk');
      setIsSearchOpen(false);
      setSearchQuery('');
      window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action } }));
    };

    return [
      {
        id: 'tool_disk_create',
        env: 'universal' as const,
        title: isKo ? '새 파티션 / 볼륨 생성' : 'Create Partition',
        subtitle: isKo ? '미할당 영역에 새 볼륨 생성 및 포맷' : 'Create volume on unallocated space',
        badge: isKo ? '파티션' : 'PART',
        badgeColor: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
        keywords: 'create partition volume ntfs fat32 efi msr 파티션 생성 볼륨 미할당',
        icon: <HardDrive className="w-4 h-4 text-indigo-400 shrink-0" />,
        action: () => runDiskAction('part_create')
      },
      {
        id: 'tool_disk_resize',
        env: 'universal' as const,
        title: isKo ? '파티션 크기 확장 / 축소' : 'Resize Partition',
        subtitle: isKo ? '데이터 손실 없이 볼륨 용량 조절' : 'Extend or shrink volume safely',
        badge: isKo ? '파티션' : 'PART',
        badgeColor: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
        keywords: 'resize extend shrink partition 크기 확장 축소 리사이즈',
        icon: <Sliders className="w-4 h-4 text-amber-400 shrink-0" />,
        action: () => runDiskAction('part_resize')
      },
      {
        id: 'tool_disk_letter',
        env: 'universal' as const,
        title: isKo ? '드라이브 문자 변경' : 'Change Drive Letter',
        subtitle: isKo ? '볼륨 문자(C~Z) 할당·변경·제거' : 'Assign, change, or remove drive letter',
        badge: isKo ? '파티션' : 'PART',
        badgeColor: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
        keywords: 'drive letter mount assign 드라이브 문자 변경 할당',
        icon: <HardDrive className="w-4 h-4 text-purple-400 shrink-0" />,
        action: () => runDiskAction('part_letter')
      },
      {
        id: 'tool_disk_batch',
        env: 'universal' as const,
        title: isKo ? '파티션 일괄 분할 (UEFI/BIOS)' : 'Batch Partition Layout',
        subtitle: isKo ? 'EFI·MSR·OS·데이터 레이아웃 일괄 구성' : '1-click standard GPT/MBR layout',
        badge: isKo ? '일괄' : 'BATCH',
        badgeColor: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
        keywords: 'batch layout gpt mbr efi msr 일괄 분할 초기화',
        icon: <Layers className="w-4 h-4 text-indigo-400 shrink-0" />,
        action: () => runDiskAction('part_batch')
      },
      {
        id: 'tool_disk_format',
        env: 'universal' as const,
        title: isKo ? '파티션 빠른 포맷' : 'Format Partition',
        subtitle: isKo ? 'NTFS / FAT32 / exFAT 포맷 및 라벨 지정' : 'Format filesystem and volume label',
        badge: isKo ? '포맷' : 'FORMAT',
        badgeColor: 'bg-rose-500/20 text-rose-400 border-rose-500/30',
        keywords: 'format ntfs fat32 exfat 포맷 초기화 파일시스템',
        icon: <HardDrive className="w-4 h-4 text-rose-400 shrink-0" />,
        action: () => runDiskAction('part_format')
      },
      {
        id: 'tool_disk_delete',
        env: 'universal' as const,
        title: isKo ? '파티션 삭제' : 'Delete Partition',
        subtitle: isKo ? '선택 볼륨 또는 복구 파티션 삭제' : 'Delete volume to reclaim space',
        badge: isKo ? '삭제' : 'DROP',
        badgeColor: 'bg-rose-500/20 text-rose-400 border-rose-500/30',
        keywords: 'delete partition override oem recovery 삭제 복구영역',
        icon: <HardDrive className="w-4 h-4 text-rose-500 shrink-0" />,
        action: () => runDiskAction('part_delete')
      },
      {
        id: 'tab_nvme_smart',
        env: 'universal' as const,
        title: isKo ? 'NVMe S.M.A.R.T. 헬스 모니터 탭' : 'NVMe S.M.A.R.T. Health Monitor Tab',
        subtitle: isKo ? '웨어 레벨링(%) 및 온도 추이 실시간 차트' : 'Wear-leveling % and temperature trend charts',
        badge: 'NVMe',
        badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
        keywords: 'nvme smart health wear temperature trend chart 웨어레벨링 온도 추이 차트 모니터',
        icon: <Activity className="w-4 h-4 text-emerald-400 shrink-0" />,
        action: () => {
          setActiveTab('smart');
          setIsSearchOpen(false);
          setSearchQuery('');
        }
      },
      {
        id: 'tool_disk_smart',
        env: 'universal' as const,
        title: isKo ? 'SMART 하드웨어 진단' : 'SMART Health Diagnostic',
        subtitle: isKo ? 'SSD/NVMe 수명·온도·배드 섹터 점검' : 'Check wear level, temp, bad sectors',
        badge: 'SMART',
        badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
        keywords: 'smart nvme ssd hdd health 온도 수명 배드섹터 진단',
        icon: <Activity className="w-4 h-4 text-emerald-400 shrink-0" />,
        action: () => runModal('DISK_SMART_DIAGNOSTIC', { diskNumber: 0, driveIndex: 0, friendlyName: 'PhysicalDrive 0' })
      },
      {
        id: 'tool_wim_capture',
        env: 'universal' as const,
        title: isKo ? 'WIM 이미지 캡처' : 'WIM Image Capture',
        subtitle: isKo ? 'OS 파티션을 WIM 백업 파일로 캡처' : 'Capture partition to WIM image',
        badge: 'WIM',
        badgeColor: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
        keywords: 'wim esd capture backup dism 캡처 백업',
        icon: <Layers className="w-4 h-4 text-indigo-400 shrink-0" />,
        action: () => runDiskAction('wim_capture')
      },
      {
        id: 'tool_wim_apply',
        env: 'universal' as const,
        title: isKo ? 'WIM 이미지 적용 / 복원' : 'Apply WIM Image',
        subtitle: isKo ? 'WIM/ESD 이미지 전개 및 부트 파일 구성' : 'Deploy WIM/ESD image onto partition',
        badge: 'WIM',
        badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
        keywords: 'wim esd apply deploy 적용 배포 복원',
        icon: <Layers className="w-4 h-4 text-emerald-400 shrink-0" />,
        action: () => runDiskAction('wim_apply')
      },
      {
        id: 'tool_wim_export',
        env: 'universal' as const,
        title: isKo ? 'WIM / ESD 변환 내보내기' : 'Export WIM / ESD',
        subtitle: isKo ? '에디션 인덱스 추출 및 압축 변환' : 'Convert and export edition indices',
        badge: 'WIM',
        badgeColor: 'bg-teal-500/20 text-teal-400 border-teal-500/30',
        keywords: 'wim esd export convert 변환 내보내기',
        icon: <Layers className="w-4 h-4 text-teal-400 shrink-0" />,
        action: () => runDiskAction('wim_export')
      },
      {
        id: 'tool_vhd_create',
        env: 'universal' as const,
        title: isKo ? 'VHD / VHDX 가상 디스크 생성' : 'Create VHD / VHDX',
        subtitle: isKo ? '동적·고정 크기 가상 디스크 생성 및 마운트' : 'Create and attach virtual disk',
        badge: 'VHDX',
        badgeColor: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
        keywords: 'vhd vhdx virtual disk 가상디스크',
        icon: <HardDrive className="w-4 h-4 text-blue-400 shrink-0" />,
        action: () => runDiskAction('vhd_create')
      },
      {
        id: 'tool_iso_manager',
        env: 'universal' as const,
        title: isKo ? 'ISO 이미지 마운트 관리' : 'ISO Mount Manager',
        subtitle: isKo ? 'ISO 가상 드라이브 탑재 및 해제' : 'Mount and dismount ISO images',
        badge: 'ISO',
        badgeColor: 'bg-teal-500/20 text-teal-400 border-teal-500/30',
        keywords: 'iso mount dismount 마운트 해제',
        icon: <Disc className="w-4 h-4 text-teal-400 shrink-0" />,
        action: () => runDiskAction('iso_manager')
      },
      {
        id: 'tool_vss_manager',
        env: 'activeOs' as const,
        title: isKo ? 'VSS 섀도 복사본 관리' : 'VSS Shadow Manager',
        subtitle: isKo ? '볼륨 스냅샷 조회·생성·복구' : 'Manage VSS shadow snapshots',
        badge: 'VSS',
        badgeColor: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30',
        keywords: 'vss shadow snapshot 섀도 스냅샷',
        icon: <RotateCcw className="w-4 h-4 text-cyan-400 shrink-0" />,
        action: () => runDiskAction('vss_manager')
      },
      {
        id: 'tool_chkdsk',
        env: 'universal' as const,
        title: isKo ? 'CHKDSK 파일 시스템 검사' : 'CHKDSK Repair Wizard',
        subtitle: isKo ? 'NTFS/FAT32 오류 및 배드 섹터 검사' : 'Scan and repair filesystem errors',
        badge: 'CHKDSK',
        badgeColor: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
        keywords: 'chkdsk bad sector repair 검사 오류 배드섹터',
        icon: <Wrench className="w-4 h-4 text-amber-400 shrink-0" />,
        action: () => runModal('CHKDSK')
      },
      {
        id: 'tool_boot_bcd',
        env: 'universal' as const,
        title: isKo ? 'BCD 부팅 파티션 복구' : 'BCD Boot Repair',
        subtitle: isKo ? 'EFI 부팅 레코드 및 BCD 재구성' : 'Rebuild EFI / BCD boot records',
        badge: 'BCD',
        badgeColor: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
        keywords: 'bcd bcdboot efi boot 부팅 복구',
        icon: <Wrench className="w-4 h-4 text-orange-400 shrink-0" />,
        action: () => runModal('BOOT_REPAIR')
      },
      {
        id: 'tool_mbr2gpt',
        env: 'universal' as const,
        title: isKo ? '무손실 MBR → GPT 변환 (MBR2GPT)' : 'MBR → GPT Conversion (MBR2GPT)',
        subtitle: isKo ? '데이터 유지 UEFI 전환 및 사전 검증' : 'Validate and convert MBR OS disk to GPT',
        badge: 'GPT',
        badgeColor: 'bg-sky-500/20 text-sky-400 border-sky-500/30',
        keywords: 'mbr gpt mbr2gpt uefi convert 변환 무손실',
        icon: <HardDrive className="w-4 h-4 text-sky-400 shrink-0" />,
        action: () => runDiskAction('disk_mbr2gpt')
      },
      {
        id: 'tool_alignment',
        env: 'universal' as const,
        title: isKo ? '파티션 4K / 1MB 정렬 점검' : '4K / 1MB Partition Alignment',
        subtitle: isKo ? 'SSD/NVMe 성능 저하 방지 오프셋 진단' : 'Audit SSD/NVMe partition start offsets',
        badge: '4K',
        badgeColor: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
        keywords: '4k align alignment offset ssd nvme 정렬 최적화',
        icon: <Activity className="w-4 h-4 text-emerald-400 shrink-0" />,
        action: () => runDiskAction('disk_alignment')
      },
      {
        id: 'tool_clone',
        env: 'universal' as const,
        title: isKo ? 'OS 디스크 복제 및 마이그레이션' : 'OS Disk Clone & Migration',
        subtitle: isKo ? 'UEFI/MBR 레이아웃+Robocopy+BCDBoot' : 'Clone OS volume and rebuild boot records',
        badge: 'CLONE',
        badgeColor: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
        keywords: 'clone migration os ssd copy 복제 마이그레이션',
        icon: <Layers className="w-4 h-4 text-indigo-400 shrink-0" />,
        action: () => runDiskAction('disk_clone')
      },
      {
        id: 'tool_baremetal',
        env: 'universal' as const,
        title: isKo ? '원클릭 백업 및 베어메탈 복원' : 'One-Click Bare-Metal Backup',
        subtitle: isKo ? 'DISM WIM 캡처/적용 + BCD 자동 구성' : 'Capture/apply WIM with BCD export/rebuild',
        badge: 'BMR',
        badgeColor: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
        keywords: 'backup restore bare metal wim bcd 백업 복원 베어메탈',
        icon: <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />,
        action: () => runDiskAction('baremetal_backup')
      },
      {
        id: 'tool_secure_wipe',
        env: 'universal' as const,
        title: isKo ? '디스크 완전 삭제 (Zero-Fill)' : 'Secure Disk Wipe (Zero-Fill)',
        subtitle: isKo ? '시스템 디스크 잠금 + 1/3-Pass 완전 삭제' : 'Locked OS disk + clean all / 3-pass wipe',
        badge: 'WIPE',
        badgeColor: 'bg-rose-500/20 text-rose-400 border-rose-500/30',
        keywords: 'wipe zero fill erase clean all 완전삭제 제로필',
        icon: <HardDrive className="w-4 h-4 text-rose-400 shrink-0" />,
        action: () => runDiskAction('disk_secure_wipe')
      },
      {
        id: 'set_theme',
        env: 'universal' as const,
        title: isKo ? '환경설정: 테마 & 화면 배율' : 'Settings: Theme & Scale',
        subtitle: isKo ? '13종 테마, UI 배율, 툴팁 설정' : 'Themes, display scale, and tooltips',
        badge: isKo ? '설정' : 'SET',
        badgeColor: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
        keywords: 'settings theme zoom scale dark light 테마 다크 라이트 배율 설정',
        icon: <Paintbrush className="w-4 h-4 text-purple-400 shrink-0" />,
        action: () => openSettingsWithTab('theme', '테마')
      },
      {
        id: 'set_lang',
        env: 'universal' as const,
        title: isKo ? '환경설정: 언어 (KO / EN)' : 'Settings: Language (KO / EN)',
        subtitle: isKo ? '한국어 / 영어 즉시 전환' : 'Switch Korean / English UI',
        badge: isKo ? '설정' : 'SET',
        badgeColor: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
        keywords: 'settings language korean english 언어 한국어 영어',
        icon: <SettingsIcon className="w-4 h-4 text-purple-400 shrink-0" />,
        action: () => openSettingsWithTab('modules', '언어')
      },
      {
        id: 'set_file_info',
        env: 'universal' as const,
        title: isKo ? '환경설정: 버전 및 정보' : 'Settings: Version & Info',
        subtitle: `AhBi_Simple_Parttion v${APP_VERSION} · CISNET`,
        badge: isKo ? '정보' : 'INFO',
        badgeColor: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
        keywords: 'version info about details 버전 정보 속성 저작권',
        icon: <FileText className="w-4 h-4 text-purple-400 shrink-0" />,
        action: () => openSettingsWithTab('system', '속성')
      }
    ];
  }, [isKo, setActiveTab, openModal]);

  const filteredSearchResults = useMemo(() => {
    const envFiltered = searchableItems.filter((item) => {
      if (item.env === 'universal') return envFilter.universal;
      if (item.env === 'activeOs') return envFilter.activeOs;
      return true;
    });
    const q = searchQuery.trim().toLowerCase();
    if (!q) return envFiltered.slice(0, 8);
    const words = q.split(/\s+/).filter(Boolean);
    return envFiltered.filter((item) => {
      const text = `${item.title} ${item.subtitle} ${item.keywords} ${item.badge}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [searchQuery, searchableItems, envFilter]);

  useEffect(() => {
    setSelectedSearchIndex(0);
  }, [searchQuery]);

  // Global keyboard shortcuts (Ctrl+K, /, Alt+F/P/I/B/H, Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
        setOpenMenu(null);
        return;
      }
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
        setOpenMenu(null);
        return;
      }
      if (e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'f') { e.preventDefault(); setOpenMenu((p) => (p === 'file' ? null : 'file')); }
        if (key === 'p') { e.preventDefault(); setOpenMenu((p) => (p === 'partition' ? null : 'partition')); }
        if (key === 'i') { e.preventDefault(); setOpenMenu((p) => (p === 'imaging' ? null : 'imaging')); }
        if (key === 'b') { e.preventDefault(); setOpenMenu((p) => (p === 'boot' ? null : 'boot')); }
        if (key === 'h') { e.preventDefault(); setOpenMenu((p) => (p === 'help' ? null : 'help')); }
      }
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setIsSearchOpen(false);
        setIsSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Outside click dismissal
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSearchOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsSearchOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedSearchIndex((prev) => (prev + 1) % Math.max(1, filteredSearchResults.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedSearchIndex((prev) => (prev - 1 + filteredSearchResults.length) % Math.max(1, filteredSearchResults.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredSearchResults[selectedSearchIndex]) {
        filteredSearchResults[selectedSearchIndex].action();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsSearchOpen(false);
      searchInputRef.current?.blur();
    }
  };

  const matchesSettingsFilter = (keywords: string[]) => {
    if (!settingsSearchQuery.trim()) return true;
    const q = settingsSearchQuery.toLowerCase().trim();
    return keywords.some((k) => k.toLowerCase().includes(q));
  };

  const menuBtnCls = (active: boolean) =>
    `px-2 py-1 rounded-lg text-[11px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap cursor-pointer ${
      active
        ? theme.isLight
          ? 'bg-indigo-50 text-indigo-700'
          : 'bg-white/10 text-white'
        : theme.isLight
        ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        : 'text-slate-300 hover:bg-white/5 hover:text-white'
    }`;

  const dropdownCls = `absolute left-0 top-full mt-1.5 rounded-xl border shadow-2xl py-1 z-[1000] backdrop-blur-xl animate-in fade-in zoom-in-95 duration-100 ${
    theme.isLight
      ? 'bg-white/98 border-slate-200 text-slate-800 shadow-slate-900/15'
      : 'bg-slate-900/98 border-white/15 text-slate-200 shadow-black/70'
  }`;

  const menuItemCls = `w-full px-3 py-1.5 text-left text-[11px] font-semibold flex items-center justify-between gap-3 transition-colors cursor-pointer ${
    theme.isLight ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/10 text-slate-200'
  }`;

  const dividerCls = `my-1 border-t ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`;

  return (
    <header
      className={`h-12 border-b px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 backdrop-blur-2xl drag relative z-50 transition-colors ${
        theme.isLight
          ? 'bg-white/90 border-slate-200 text-slate-800'
          : 'bg-slate-950/90 border-white/10 text-slate-100'
      }`}
    >
      {/* Left: Logo + Brand + Slim Inline Menus */}
      <div className="flex items-center gap-2 no-drag min-w-0">
        <div
          className={`w-7 h-7 p-1 rounded-lg border flex items-center justify-center shrink-0 ${
            theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-900 border-white/10'
          }`}
          title={`AhBi_Simple_Parttion v${APP_VERSION}`}
        >
          <img
            src="/logo.png"
            alt="AhBi_Simple_Parttion"
            className="w-full h-full object-contain"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
              const fallback = e.currentTarget.nextElementSibling as HTMLElement;
              if (fallback) fallback.style.display = 'block';
            }}
          />
          <SYSTEM_ICONS.Shield className="w-4 h-4 text-indigo-500 hidden" />
        </div>

        <span
          className={`text-xs font-black tracking-tight whitespace-nowrap shrink-0 hidden sm:inline ${
            theme.isLight ? 'text-slate-900' : 'text-white'
          }`}
        >
          AhBi_Simple_Parttion
        </span>

        {/* Divider */}
        <div className={`h-4 w-px mx-1 hidden sm:block ${theme.isLight ? 'bg-slate-200' : 'bg-white/10'}`} />

        {/* Primary Workspace Tab Switcher */}
        <div
          className={`flex items-center gap-0.5 p-0.5 rounded-lg border shrink-0 ${
            theme.isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'
          }`}
          role="tablist"
          aria-label={isKo ? '작업 공간 전환' : 'Workspace Tabs'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'disk'}
            onClick={() => setActiveTab('disk')}
            className={`px-2 py-1 rounded-md text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'disk'
                ? theme.isLight
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'bg-indigo-600/30 text-white border border-indigo-500/40'
                : theme.isLight
                  ? 'text-slate-600 hover:text-slate-900'
                  : 'text-slate-400 hover:text-white'
            }`}
          >
            <HardDrive className="w-3 h-3 text-indigo-400" />
            <span>{isKo ? '파티션' : 'Disks'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'smart'}
            onClick={() => setActiveTab('smart')}
            className={`px-2 py-1 rounded-md text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'smart'
                ? theme.isLight
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                : theme.isLight
                  ? 'text-slate-600 hover:text-slate-900'
                  : 'text-slate-400 hover:text-white'
            }`}
          >
            <Activity className="w-3 h-3 text-emerald-400" />
            <span>{isKo ? 'NVMe SMART' : 'NVMe SMART'}</span>
          </button>
        </div>

        {/* Single-row Dropdown Menus */}
        <nav ref={menuRef} className="hidden md:flex items-center gap-0.5 select-none">
          {/* File */}
          <div className="relative">
            <button type="button" onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')} className={menuBtnCls(openMenu === 'file')}>
              <span>{isKo ? '파일' : 'File'}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {openMenu === 'file' && (
              <div className={`${dropdownCls} w-56`}>
                <button type="button" onClick={() => handleMenuAction('sync_admin')} className={menuItemCls}>
                  <span>{isKo ? '관리자 권한 확인' : 'Verify Admin Role'}</span>
                  <span className="text-[9px] opacity-45 font-mono">UAC</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('open_logs')} className={menuItemCls}>
                  <span>{isKo ? '로그 폴더 열기' : 'Open Logs Folder'}</span>
                  <span className="text-[9px] opacity-45 font-mono">LOG</span>
                </button>
                <div className={dividerCls} />
                <button
                  type="button"
                  onClick={() => handleMenuAction('reboot_sys')}
                  className={`w-full px-3 py-1.5 text-left text-[11px] font-semibold flex items-center justify-between cursor-pointer ${
                    theme.isLight ? 'text-rose-600 hover:bg-rose-50' : 'text-rose-400 hover:bg-rose-500/10'
                  }`}
                >
                  <span>{isKo ? '시스템 재부팅' : 'Reboot PC'}</span>
                  <span className="text-[9px] opacity-60 font-mono">PWR</span>
                </button>
                {onQuit && (
                  <button type="button" onClick={onQuit} className={menuItemCls}>
                    <span>{isKo ? '종료' : 'Exit'}</span>
                    <span className="text-[9px] opacity-45 font-mono">Alt+F4</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Partition */}
          <div className="relative">
            <button type="button" onClick={() => setOpenMenu(openMenu === 'partition' ? null : 'partition')} className={menuBtnCls(openMenu === 'partition')}>
              <HardDrive className="w-3 h-3 text-emerald-500" />
              <span>{isKo ? '파티션' : 'Partition'}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {openMenu === 'partition' && (
              <div className={`${dropdownCls} w-64`}>
                <button type="button" onClick={() => handleMenuAction('part_create')} className={menuItemCls}>
                  <span>{isKo ? '새 파티션 생성' : 'Create Partition'}</span>
                  <span className="text-[9px] opacity-45 font-mono">NEW</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('part_resize')} className={menuItemCls}>
                  <span>{isKo ? '크기 확장 / 축소' : 'Resize Partition'}</span>
                  <span className="text-[9px] opacity-45 font-mono">SIZE</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('part_letter')} className={menuItemCls}>
                  <span>{isKo ? '드라이브 문자 변경' : 'Change Drive Letter'}</span>
                  <span className="text-[9px] opacity-45 font-mono">LTR</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('part_batch')} className={menuItemCls}>
                  <span>{isKo ? 'UEFI / BIOS 일괄 분할' : 'Batch Layout'}</span>
                  <span className="text-[9px] opacity-45 font-mono">BATCH</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('part_format')} className={menuItemCls}>
                  <span>{isKo ? '빠른 포맷' : 'Quick Format'}</span>
                  <span className="text-[9px] text-amber-500 font-mono">FMT</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleMenuAction('part_delete')}
                  className={`w-full px-3 py-1.5 text-left text-[11px] font-semibold flex items-center justify-between cursor-pointer ${
                    theme.isLight ? 'text-rose-600 hover:bg-rose-50' : 'text-rose-400 hover:bg-rose-500/10'
                  }`}
                >
                  <span>{isKo ? '파티션 삭제' : 'Delete Partition'}</span>
                  <span className="text-[9px] font-mono opacity-75">DEL</span>
                </button>
                <div className={dividerCls} />
                <button type="button" onClick={() => handleMenuAction('smart_monitor')} className={menuItemCls}>
                  <span>{isKo ? 'NVMe SMART 헬스 모니터' : 'NVMe SMART Monitor'}</span>
                  <span className="text-[9px] text-emerald-400 font-mono">TAB</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('smart_scan')} className={menuItemCls}>
                  <span>{isKo ? 'SMART 하드웨어 진단' : 'SMART Diagnostics'}</span>
                  <span className="text-[9px] opacity-45 font-mono">SMART</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('chkdsk_wizard')} className={menuItemCls}>
                  <span>{isKo ? 'Chkdsk 검사 및 복구' : 'Chkdsk Wizard'}</span>
                  <span className="text-[9px] opacity-45 font-mono">CHK</span>
                </button>
              </div>
            )}
          </div>

          {/* Imaging / VSS */}
          <div className="relative">
            <button type="button" onClick={() => setOpenMenu(openMenu === 'imaging' ? null : 'imaging')} className={menuBtnCls(openMenu === 'imaging')}>
              <Disc className="w-3 h-3 text-teal-500" />
              <span>{isKo ? '이미징' : 'Imaging'}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {openMenu === 'imaging' && (
              <div className={`${dropdownCls} w-64`}>
                <button type="button" onClick={() => handleMenuAction('wim_capture')} className={menuItemCls}>
                  <span>{isKo ? 'WIM 이미지 캡처' : 'Capture WIM'}</span>
                  <span className="text-[9px] opacity-45 font-mono">WIM</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('wim_apply')} className={menuItemCls}>
                  <span>{isKo ? 'WIM 이미지 적용' : 'Apply WIM'}</span>
                  <span className="text-[9px] opacity-45 font-mono">APPLY</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('wim_export')} className={menuItemCls}>
                  <span>{isKo ? 'WIM / ESD 변환' : 'Export WIM/ESD'}</span>
                  <span className="text-[9px] opacity-45 font-mono">EXP</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('vhd_create')} className={menuItemCls}>
                  <span>{isKo ? 'VHD / VHDX 생성' : 'Create VHD/VHDX'}</span>
                  <span className="text-[9px] opacity-45 font-mono">VHD</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('iso_manager')} className={menuItemCls}>
                  <span>{isKo ? 'ISO 마운트 관리' : 'ISO Mount Manager'}</span>
                  <span className="text-[9px] opacity-45 font-mono">ISO</span>
                </button>
                <div className={dividerCls} />
                <button type="button" onClick={() => handleMenuAction('vss_manager')} className={menuItemCls}>
                  <span>{isKo ? 'VSS 섀도 관리자' : 'VSS Shadow Manager'}</span>
                  <span className="text-[9px] opacity-45 font-mono">VSS</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('vss_status_monitor')} className={menuItemCls}>
                  <span>{isKo ? 'VSS 상태 모니터' : 'VSS Status Monitor'}</span>
                  <span className="text-[9px] opacity-45 font-mono">MON</span>
                </button>
                <button type="button" onClick={() => handleMenuAction('create_restore')} className={menuItemCls}>
                  <span>{isKo ? '복원 지점 생성' : 'Create Restore Point'}</span>
                  <span className="text-[9px] opacity-45 font-mono">SNAP</span>
                </button>
              </div>
            )}
          </div>

          {/* Boot */}
          <div className="relative">
            <button type="button" onClick={() => setOpenMenu(openMenu === 'boot' ? null : 'boot')} className={menuBtnCls(openMenu === 'boot')}>
              <span>{isKo ? '부팅복구' : 'Boot'}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {openMenu === 'boot' && (
              <div className={`${dropdownCls} w-60`}>
                <button type="button" onClick={() => handleMenuAction('boot_repair')} className={menuItemCls}>
                  <span>{isKo ? 'BCD 부팅 복구 마법사' : 'BCD Boot Repair'}</span>
                  <span className="text-[9px] text-amber-500 font-mono">BCD</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openModal('HELP_DETAIL', { helpKey: 'applyWim' });
                    setOpenMenu(null);
                  }}
                  className={menuItemCls}
                >
                  <span>{isKo ? 'WIM · 부팅 재구성 가이드' : 'Boot Rebuild Guide'}</span>
                  <span className="text-[9px] opacity-45 font-mono">DOC</span>
                </button>
              </div>
            )}
          </div>

          {/* Help */}
          <div className="relative">
            <button type="button" onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')} className={menuBtnCls(openMenu === 'help')}>
              <HelpCircle className="w-3 h-3 text-sky-500" />
              <span className="hidden lg:inline">{isKo ? '도움말' : 'Help'}</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {openMenu === 'help' && (
              <div className={`${dropdownCls} w-64`}>
                <button type="button" onClick={() => { openModal('HELP_DETAIL', { helpKey: 'captureWim' }); setOpenMenu(null); }} className={menuItemCls}>
                  <span>{isKo ? 'WIM 이미지 캡처 가이드' : 'WIM Capture Guide'}</span>
                  <span className="text-[9px] opacity-45 font-mono">01</span>
                </button>
                <button type="button" onClick={() => { openModal('HELP_DETAIL', { helpKey: 'applyWim' }); setOpenMenu(null); }} className={menuItemCls}>
                  <span>{isKo ? 'WIM 복구 & BCDBoot' : 'WIM Apply & BCDBoot'}</span>
                  <span className="text-[9px] opacity-45 font-mono">02</span>
                </button>
                <button type="button" onClick={() => { openModal('HELP_DETAIL', { helpKey: 'formatPartition' }); setOpenMenu(null); }} className={menuItemCls}>
                  <span>{isKo ? '파티션 빠른 포맷 가이드' : 'Quick Format Guide'}</span>
                  <span className="text-[9px] opacity-45 font-mono">03</span>
                </button>
                <button type="button" onClick={() => { openModal('HELP_DETAIL', { helpKey: 'createRestorePoint' }); setOpenMenu(null); }} className={menuItemCls}>
                  <span>{isKo ? '복원 지점 & VSS 스냅샷' : 'Restore Point & VSS'}</span>
                  <span className="text-[9px] opacity-45 font-mono">04</span>
                </button>
                <div className={dividerCls} />
                <div className="px-3 py-1 text-[10px] font-mono text-slate-500 flex items-center justify-between">
                  <span>AhBi_Simple_Parttion</span>
                  <span className="text-indigo-500 font-bold">v{APP_VERSION}</span>
                </div>
              </div>
            )}
          </div>
        </nav>

        {/* Optional Target OS Drive Selector */}
        {detectedDrives && detectedDrives.length > 1 && (
          <div
            className={`hidden xl:flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] ${
              theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'
            }`}
          >
            <HardDrive className="w-3 h-3 text-blue-500" />
            <select
              value={targetDrive}
              onChange={(e) => setTargetDrive(e.target.value)}
              className="bg-transparent text-blue-500 font-bold outline-none cursor-pointer"
            >
              {detectedDrives.map((d) => (
                <option key={d.drive} value={d.drive} className="bg-slate-900 text-blue-300">
                  {d.drive}:\ {d.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Right: Compact Search + Tasks + Settings + Window Controls */}
      <div className="flex items-center gap-1.5 no-drag shrink-0">
        {/* Global Search */}
        <div ref={searchContainerRef} className="relative w-32 sm:w-44 lg:w-56">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition-all ${
              isSearchOpen
                ? theme.isLight
                  ? 'bg-white border-indigo-500 ring-2 ring-indigo-500/20 text-slate-900'
                  : 'bg-slate-900 border-indigo-500 ring-2 ring-indigo-500/30 text-white'
                : theme.isLight
                ? 'bg-slate-100 hover:bg-slate-200/70 border-slate-200 text-slate-700'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <input
              ref={searchInputRef}
              id="header-global-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!isSearchOpen) setIsSearchOpen(true);
              }}
              onFocus={() => {
                setIsSearchOpen(true);
                setOpenMenu(null);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={isKo ? '도구 검색... (Ctrl+K)' : 'Search... (Ctrl+K)'}
              className="w-full bg-transparent outline-none placeholder:text-slate-400 text-[11px] font-medium truncate"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="text-slate-400 hover:text-slate-200 shrink-0 cursor-pointer"
                title={isKo ? '지우기' : 'Clear'}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {isSearchOpen && (
            <div
              id="header-search-results-dropdown"
              className={`absolute top-full right-0 w-[340px] sm:w-[380px] mt-1.5 rounded-2xl border shadow-2xl backdrop-blur-2xl overflow-hidden z-[99999] flex flex-col max-h-[420px] animate-in fade-in zoom-in-95 duration-100 ${
                theme.isLight
                  ? 'bg-white/98 border-slate-200 text-slate-800 shadow-slate-900/15'
                  : 'bg-slate-900/98 border-white/15 text-slate-100 shadow-black/80'
              }`}
            >
              <div className="overflow-y-auto flex-1 p-1.5 space-y-0.5 custom-scrollbar">
                {filteredSearchResults.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    {isKo ? '일치하는 항목이 없습니다.' : 'No matching items.'}
                  </div>
                ) : (
                  filteredSearchResults.map((item, idx) => {
                    const isSelected = idx === selectedSearchIndex;
                    return (
                      <div
                        key={item.id}
                        onClick={() => item.action()}
                        onMouseEnter={() => setSelectedSearchIndex(idx)}
                        className={`p-2 rounded-xl transition-colors cursor-pointer flex items-center gap-2.5 text-left border ${
                          isSelected
                            ? theme.isLight
                              ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
                              : 'bg-indigo-600/20 border-indigo-500/40 text-white'
                            : 'border-transparent hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <div
                          className={`p-1.5 rounded-lg shrink-0 ${
                            theme.isLight ? 'bg-slate-100' : 'bg-white/5'
                          }`}
                        >
                          {item.icon}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold truncate">{item.title}</span>
                            <span className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded border shrink-0 ${item.badgeColor}`}>
                              {item.badge}
                            </span>
                          </div>
                          <p className="text-[10.5px] text-slate-400 truncate">{item.subtitle}</p>
                        </div>
                        <CornerDownLeft className={`w-3 h-3 shrink-0 ${isSelected ? 'text-indigo-400' : 'opacity-0'}`} />
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Minimized Background Task Indicator */}
        {minimizedModals && minimizedModals.length > 0 && (
          <button
            type="button"
            onClick={() => restoreModal(minimizedModals[0])}
            className="px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1.5 bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25 cursor-pointer"
            title={isKo ? '백그라운드 작업 복원' : 'Restore background task'}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            <span>{minimizedModals.length}</span>
          </button>
        )}

        {/* Settings Button */}
        <button
          type="button"
          onClick={() => {
            setIsSettingsOpen(true);
            setOpenMenu(null);
            setIsSearchOpen(false);
          }}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
            theme.isLight
              ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
              : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
          }`}
          title={isKo ? '환경설정' : 'Settings'}
        >
          <SYSTEM_ICONS.Settings className="w-3.5 h-3.5 text-indigo-500" />
          <span className="hidden lg:inline">{isKo ? '설정' : 'Settings'}</span>
        </button>

        {/* Window Controls */}
        <div
          className={`flex items-center gap-0.5 ml-1 pl-1.5 border-l ${
            theme.isLight ? 'border-slate-200' : 'border-white/10'
          }`}
        >
          <button
            type="button"
            onClick={() => systemApi.minimizeApp()}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              theme.isLight ? 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900' : 'text-slate-400 hover:bg-white/10 hover:text-white'
            }`}
            title={isKo ? '최소화' : 'Minimize'}
          >
            <SYSTEM_ICONS.Minimize className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => systemApi.maximizeApp()}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              theme.isLight ? 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900' : 'text-slate-400 hover:bg-white/10 hover:text-white'
            }`}
            title={isKo ? '최대화' : 'Maximize'}
          >
            <SYSTEM_ICONS.Maximize className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => (onQuit ? onQuit() : systemApi.quitApp())}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-500 transition-colors cursor-pointer"
            title={isKo ? '닫기' : 'Close'}
          >
            <SYSTEM_ICONS.Close className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Settings Modal Portal */}
      {isSettingsOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-theme={themeId}
          onClick={() => setIsSettingsOpen(false)}
          className="fixed inset-0 z-[99999] overflow-y-auto bg-black/60 backdrop-blur-md p-2 sm:p-4 md:p-6 flex justify-center items-start sm:items-center cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              zoom: (uiScale || 100) / 100,
              maxHeight: `${Math.min(88, Math.max(50, Math.floor(84 / ((uiScale || 100) / 100))))}vh`
            }}
            className={`relative max-w-2xl w-full flex flex-col rounded-3xl border shadow-2xl overflow-hidden my-auto cursor-default ${
              theme.isLight
                ? 'bg-white/98 border-slate-200 text-slate-800 shadow-slate-900/15'
                : 'bg-slate-900/98 border-white/10 text-slate-100 shadow-black/70'
            }`}
          >
            {/* Modal Header */}
            <div className={`flex items-center justify-between border-b px-6 py-4 shrink-0 ${theme.isLight ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-slate-950/40'}`}>
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-500/10 text-indigo-500 rounded-xl border border-indigo-500/20">
                  <SYSTEM_ICONS.Settings className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black tracking-tight">{isKo ? '환경설정' : 'Settings'}</h2>
                  <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                    AhBi_Simple_Parttion v{APP_VERSION}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className={`p-2 rounded-xl transition-colors cursor-pointer ${
                  theme.isLight ? 'hover:bg-slate-200 text-slate-500' : 'hover:bg-white/10 text-slate-400 hover:text-white'
                }`}
              >
                <SYSTEM_ICONS.Close className="w-4 h-4" />
              </button>
            </div>

            {/* Category Tabs */}
            <div className={`flex items-center gap-1.5 px-4 sm:px-6 py-2.5 border-b shrink-0 overflow-x-auto ${theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-slate-950/30'}`}>
              {[
                { id: 'all', label: isKo ? '전체' : 'All', icon: SYSTEM_ICONS.Bolt },
                { id: 'theme', label: isKo ? '테마 & 배율' : 'Theme & Scale', icon: SYSTEM_ICONS.Eye },
                { id: 'modules', label: isKo ? '언어 & 모듈' : 'Language', icon: SYSTEM_ICONS.Settings },
                { id: 'system', label: isKo ? '시스템 & 정보' : 'System & Info', icon: SYSTEM_ICONS.Shield }
              ].map((tab) => {
                const isActive = settingsTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSettingsTab(tab.id as any)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : theme.isLight
                        ? 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                        : 'bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Search Filter */}
            <div className={`px-4 sm:px-6 py-2.5 border-b shrink-0 ${theme.isLight ? 'border-slate-200 bg-white' : 'border-white/5 bg-slate-950/20'}`}>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={settingsSearchQuery}
                  onChange={(e) => setSettingsSearchQuery(e.target.value)}
                  placeholder={isKo ? '설정 검색 (테마, 배율, 언어, 툴팁)...' : 'Filter settings...'}
                  className={`w-full pl-9 pr-8 py-1.5 rounded-xl border text-xs outline-none ${
                    theme.isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-indigo-500'
                      : 'bg-black/30 border-white/10 text-white placeholder:text-slate-500 focus:border-indigo-500'
                  }`}
                />
                {settingsSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setSettingsSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Body */}
            <div className="space-y-5 px-5 sm:px-6 py-5 overflow-y-auto flex-1 min-h-0 custom-scrollbar">
              {/* Theme Picker */}
              {(settingsTab === 'all' || settingsTab === 'theme') && matchesSettingsFilter(['테마', '색상', '다크', '라이트', 'theme', 'color']) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      {isKo ? '색상 테마 (13종)' : 'Color Theme (13)'}
                    </label>
                    <span className="text-[10px] font-mono text-indigo-500 font-bold">
                      {THEMES[themeId]?.name || themeId}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(Object.keys(THEMES) as ThemeId[]).map((id) => {
                      const swatch = THEMES[id];
                      const isSelected = themeId === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setThemeId(id)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-all text-xs text-left cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-500/10 border-indigo-500 text-indigo-500 font-extrabold ring-1 ring-indigo-500/30'
                              : theme.isLight
                              ? 'bg-slate-100 hover:bg-slate-200 border-transparent text-slate-700'
                              : 'bg-white/5 hover:bg-white/10 border-white/5 text-slate-300'
                          }`}
                        >
                          <div className={`w-3.5 h-3.5 rounded-full border border-black/10 shrink-0 ${swatch.primary}`} />
                          <span className="truncate text-[11px] font-bold">{swatch.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Language */}
              {(settingsTab === 'all' || settingsTab === 'modules') && matchesSettingsFilter(['언어', '한국어', '영어', 'language', 'lang']) && (
                <div className="space-y-2">
                  <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                    {isKo ? '언어 설정' : 'Language'}
                  </label>
                  <div className="flex gap-2">
                    {[
                      { code: 'KO', label: '한국어 (KR)' },
                      { code: 'EN', label: 'English (EN)' }
                    ].map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setLang(l.code as Language)}
                        className={`flex-1 px-4 py-2 rounded-xl border text-center text-xs font-bold cursor-pointer ${
                          lang === l.code
                            ? 'bg-indigo-500/10 border-indigo-500 text-indigo-500 font-black'
                            : theme.isLight
                            ? 'bg-slate-100 hover:bg-slate-200 border-transparent text-slate-600'
                            : 'bg-white/5 hover:bg-white/10 border-white/5 text-slate-400'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* UI Scale & Tooltips */}
              {(settingsTab === 'all' || settingsTab === 'theme') && matchesSettingsFilter(['배율', '줌', '툴팁', 'zoom', 'scale', 'tooltip']) && (
                <div className="space-y-4">
                  <div className={`p-4 rounded-2xl border space-y-3 ${theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/5'}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{isKo ? '화면 배율 조정 (75% ~ 125%)' : 'Display Scale (75% ~ 125%)'}</span>
                      <span className="px-2 py-0.5 rounded-full font-mono text-xs font-black bg-indigo-500/15 text-indigo-500">
                        {uiScale}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={75}
                      max={125}
                      step={5}
                      value={uiScale}
                      onChange={(e) => setUiScale(Number(e.target.value))}
                      className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-500/30 rounded-lg"
                    />
                    <div className="grid grid-cols-5 gap-1.5">
                      {[75, 85, 100, 115, 125].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setUiScale(val)}
                          className={`py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                            uiScale === val
                              ? 'bg-indigo-500/15 border-indigo-500 text-indigo-500'
                              : theme.isLight
                              ? 'bg-white border-slate-200 text-slate-600'
                              : 'bg-white/5 border-white/5 text-slate-400'
                          }`}
                        >
                          {val}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={`p-4 rounded-2xl border space-y-3 ${theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/5'}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{isKo ? '마우스 오버 툴팁' : 'Hover Tooltips'}</span>
                      <button
                        type="button"
                        onClick={() => setIsTooltipEnabled(!isTooltipEnabled)}
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors relative cursor-pointer ${
                          isTooltipEnabled ? 'bg-indigo-500' : 'bg-slate-600'
                        }`}
                      >
                        <div className={`w-4 h-4 rounded-full bg-white transition-all absolute top-0.5 ${isTooltipEnabled ? 'left-5' : 'left-0.5'}`} />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{isKo ? '툴팁 크기' : 'Tooltip Scale'}</span>
                      <span className="font-mono font-bold text-amber-500">{tooltipScale}%</span>
                    </div>
                    <input
                      type="range"
                      min={70}
                      max={150}
                      step={5}
                      value={tooltipScale}
                      onChange={(e) => setTooltipScale(Number(e.target.value))}
                      className="w-full accent-amber-500 cursor-pointer h-2 bg-slate-500/30 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {/* Env Filter (moved inside Settings for clean header!) */}
              {(settingsTab === 'all' || settingsTab === 'system') && matchesSettingsFilter(['환경', '필터', 'pe', 'winpe', 'active', 'universal']) && (
                <div className={`p-4 rounded-2xl border space-y-2.5 ${theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/5'}`}>
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{isKo ? '검색 환경 필터' : 'Environment Filter'}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setEnvFilter((prev) => ({ ...prev, activeOs: !prev.activeOs }))}
                      className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        envFilter.activeOs
                          ? 'bg-blue-500/15 border-blue-500 text-blue-500'
                          : theme.isLight ? 'bg-white border-slate-200 text-slate-500' : 'bg-white/5 border-white/5 text-slate-400'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Active OS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnvFilter((prev) => ({ ...prev, winPe: !prev.winPe }))}
                      className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        envFilter.winPe
                          ? 'bg-amber-500/15 border-amber-500 text-amber-500'
                          : theme.isLight ? 'bg-white border-slate-200 text-slate-500' : 'bg-white/5 border-white/5 text-slate-400'
                      }`}
                    >
                      <Disc className="w-3.5 h-3.5" />
                      <span>WinPE</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEnvFilter((prev) => ({ ...prev, universal: !prev.universal }))}
                      className={`p-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        envFilter.universal
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-500'
                          : theme.isLight ? 'bg-white border-slate-200 text-slate-500' : 'bg-white/5 border-white/5 text-slate-400'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>{isKo ? '공통' : 'All'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* System Info & Privilege */}
              {(settingsTab === 'all' || settingsTab === 'system') && matchesSettingsFilter(['권한', '관리자', '속성', '버전', '저작권', '업데이트', 'admin', 'version', 'info', 'update']) && (
                <div className={`p-4 rounded-2xl border space-y-2.5 text-[11px] font-mono ${theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-white/5'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-sans font-bold text-slate-500">{isKo ? '실행 권한' : 'Privilege'}</span>
                    <span className={`font-bold flex items-center gap-1 ${isAdmin ? 'text-emerald-500' : 'text-rose-500'}`}>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {isAdmin ? 'ADMIN' : 'STANDARD USER'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-500/15">
                    <span className="font-sans text-slate-500">{isKo ? '제품 이름' : 'Product'}</span>
                    <span className="font-bold">AhBi_Simple_Parttion {isStandalone ? '(Standalone)' : ''}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-slate-500">{isKo ? '버전' : 'Version'}</span>
                    <span className="text-indigo-500 font-bold">v{APP_VERSION}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-slate-500">{isKo ? '개발자' : 'Developer'}</span>
                    <span>AhBiYout (AhBiYout-all)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-slate-500">{isKo ? '소속회사' : 'Company'}</span>
                    <span className="font-sans">(주)청운정보시스템</span>
                  </div>
                  <div className="pt-2 border-t border-slate-500/15 flex flex-wrap gap-2 font-sans">
                    <button
                      type="button"
                      onClick={() => {
                        setIsSettingsOpen(false);
                        window.dispatchEvent(new CustomEvent('ahbi:check-update'));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {isKo ? '업데이트 확인' : 'Check Updates'}
                    </button>
                    {([
                      { url: 'https://github.com/AhBiYout-all/AhBi_Simple_Parttion', label: 'GitHub' },
                      { url: 'https://ahbiyoutvibe.blogspot.com/', label: isKo ? '공식 블로그' : 'Blog' },
                      { url: 'https://www.cisnet.co.kr', label: 'CISNET' }
                    ] as const).map((link) => (
                      <button
                        key={link.url}
                        type="button"
                        onClick={() => {
                          if (window.electron?.openExternalUrl) {
                            void window.electron.openExternalUrl(link.url);
                          } else {
                            const a = document.createElement('a');
                            a.href = link.url;
                            a.target = '_blank';
                            a.rel = 'noopener noreferrer';
                            a.click();
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${theme.isLight ? 'bg-white border-slate-200 hover:bg-slate-100 text-slate-700' : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-200'}`}
                      >
                        {link.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className={`flex items-center justify-between px-6 py-3 border-t shrink-0 text-[10px] font-mono ${theme.isLight ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-slate-950/60 border-white/10 text-slate-400'}`}>
              <span>AhBi_Simple_Parttion v{APP_VERSION}</span>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                {isKo ? '닫기' : 'Close'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </header>
  );
};

export default Header;
