import React, { useState, useRef, useEffect } from 'react';
import { safeStorage } from '@/utils/safeStorage';
import { WinpeDialog } from '@/lib/winpeDialog';
import { THEMES, I18N, SYSTEM_ICONS, APP_VERSION } from '@/constants';
import { Language } from '@/types';
import TooltipManager from '@/components/TooltipManager';
import { useSystem } from '@/hooks/useSystem';
import { useAppStore } from '@/store/useAppStore';
import { Maximize2, X, Terminal } from 'lucide-react';

import Header from '@/components/Header';
import Footer from '@/components/Footer';
import RebootToast from '@/components/RebootToast';
import AutoUpdateModal from '@/components/AutoUpdateModal';
import ModalRenderer from '@/components/modals/ModalRenderer';
import { useModalStore } from '@/store/useModalStore';
import { PathManager } from '@/utils/pathManager';
import { systemApi } from '@/services/systemApi';
import LazyFallback from '@/components/LazyFallback';
import { MicroAppErrorBoundary } from '@/components/MicroAppErrorBoundary';

// Lazy Loaded Workspaces
const DiskTab = React.lazy(() => import('@/tabs/DiskTab'));
const NvmeSmartTab = React.lazy(() => import('@/tabs/NvmeSmartTab'));

const App: React.FC = () => {
  const {
    lang, setLang,
    activeTab,
    themeId, setThemeId,
    isTooltipEnabled, setIsTooltipEnabled,
    isHelpMode, setIsHelpMode,
    targetDrive, setTargetDrive,
    setDetectedDrives,
    uiScale, setUiScale,
    isStandalone,
    isAdmin, setIsAdmin,
    setIsRamAccelerated
  } = useAppStore();

  const {
    openModal,
    closeModal,
    minimizedModals,
    restoreModal,
    closeSpecificModal
  } = useModalStore();

  const {
    editionId,
    showRebootToast,
    setShowRebootToast,
    runOnSystem,
    runSystemAction,
    addLog,
    createRestorePoint,
    autoRestore,
    setAutoRestore,
    syncIdentity,
    isExecuting,
    hasPowerShell,
    loadTodayLogs
  } = useSystem(lang);

  const theme = THEMES[themeId] || THEMES.black;
  const t = I18N[lang] || I18N.KO;
  const [isAdminDismissed, setIsAdminDismissed] = useState(false);

  // Ctrl + Mouse Wheel Zoom implementation
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -5 : 5;
        const newScale = Math.min(120, Math.max(80, uiScale + delta));
        setUiScale(newScale);
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    return () => window.removeEventListener('wheel', handleWheel);
  }, [uiScale, setUiScale]);

  useEffect(() => {
    const mainScroll = document.getElementById('main-scroll-container');
    if (mainScroll) {
      mainScroll.scrollTop = 0;
    }
  }, [activeTab]);

  const hasInitPaths = useRef(false);
  useEffect(() => {
    const initPaths = async () => {
      if (hasInitPaths.current) return;
      hasInitPaths.current = true;
      try {
        const { bootstrapSystemEnv } = await import('@/services/systemBootstrapper');
        const envData = await bootstrapSystemEnv();

        await PathManager.initialize();

        addLog(
          lang === 'KO'
            ? `[파티션 모듈] AhBi_Simple_Parttion v${APP_VERSION} 디스크 & 파티션 워크스페이스 준비 완료`
            : `[PARTITION SUITE] AhBi_Simple_Parttion v${APP_VERSION} Disk & Partition workspace ready`,
          'info'
        );

        if (envData.winDrives) {
          setDetectedDrives(envData.winDrives);

          envData.winDrives.forEach((d) => {
            let displayName = d.name;
            const match = d.version?.match(/10\.0\.(\d+)/) || d.version?.match(/(\d{5})/);
            if (match && parseInt(match[1], 10) >= 22000) {
              if (displayName.includes('Windows 10')) {
                displayName = displayName.replace(/Windows 10/g, 'Windows 11');
              } else if (displayName === 'Windows' || displayName === 'Windows 10/11') {
                displayName = 'Windows 11';
              }
            }
            addLog(
              lang === 'KO'
                ? `[자동감지] OS 드라이브 발견: ${d.drive}: (${displayName} ${d.version})`
                : `[AUTO-DETECT] OS Drive Found: ${d.drive}: (${displayName} ${d.version})`,
              'info'
            );
          });
        }

        if (envData.targetDrive) {
          let driveLetter = envData.targetDrive;
          if (driveLetter.endsWith(':')) {
            driveLetter = driveLetter.substring(0, driveLetter.length - 1);
          }
          setTargetDrive(driveLetter);
          addLog(
            lang === 'KO'
              ? `[자동감지] 주 오프라인 커널 대상이 설정되었습니다: ${driveLetter}:\\`
              : `[AUTO-DETECT] Main offline kernel target set to: ${driveLetter}:\\`,
            'success'
          );
        }

        await loadTodayLogs();

        let isRunningFromRam = false;
        try {
          const portablePath = await systemApi.getPath('portable-file');
          const defaultExePath = await systemApi.getPath('exe');
          const exePath = (portablePath && portablePath.length > 3) ? portablePath : defaultExePath;
          if (exePath && (exePath.includes('AhBi_Simple_Parttion_RAM') || exePath.includes('Temp'))) {
            isRunningFromRam = true;
          }
        } catch (e) {
          console.error('Failed to check RAM path:', e);
        }
        setIsRamAccelerated(isRunningFromRam);
        if (isRunningFromRam) {
          addLog(
            lang === 'KO'
              ? '[RAM 가속] 메모리 가속 환경(AhBi_Simple_Parttion_RAM)에서 앱이 로드되었습니다. 성능이 극대화됩니다.'
              : '[RAM ACCELERATED] App loaded from high-speed RAM environment. Performance is fully maximized.',
            'success'
          );
        }

        setIsAdmin(envData.isAdmin);

        if (!envData.isAdmin) {
          addLog(
            lang === 'KO'
              ? '[관리자 권한 필수] 디스크 및 파티션 제어 작업을 수행하기 위해 관리자 권한 실행이 요구됩니다.'
              : '[REQUIRED ADMIN] Administrator privileges are strictly required for disk and partition management.',
            'error'
          );
        }

        addLog(PathManager.getLocalizedPathDesc(lang), 'info');
      } catch (err) {
        console.error('Failed to initialize paths:', err);
        addLog(
          lang === 'KO'
            ? `경로 초기화 실패: ${err instanceof Error ? err.message : String(err)}`
            : `Path initialization failed: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    };
    initPaths();
  }, [lang, addLog, loadTodayLogs, setDetectedDrives, setIsAdmin, setIsRamAccelerated, setTargetDrive]);

  const scaleFactor = (uiScale || 100) / 100;
  const uiStyle: React.CSSProperties = {
    zoom: scaleFactor,
    ['--ui-scale' as any]: scaleFactor,
    width: scaleFactor > 0 ? `${100 / scaleFactor}vw` : '100vw',
    height: scaleFactor > 0 ? `${100 / scaleFactor}vh` : '100vh',
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '?' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) {
        e.preventDefault();
        setIsHelpMode(prev => !prev);
      }

      if (e.key === '0' && e.ctrlKey) {
        e.preventDefault();
        setUiScale(100);
      }

      if (e.key === 'Escape') {
        setIsHelpMode(false);
        closeModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeModal, setIsHelpMode, setUiScale]);

  const handleShowHelp = (key: string | null, overrideTitle?: string, overrideDesc?: string) => {
    if (key) {
      openModal('HELP_DETAIL', { helpKey: key, overrideTitle, overrideDesc });
    } else {
      closeModal();
    }
  };

  const handleQuitApp = async () => {
    try {
      let isRunningFromRam = false;
      let exePath = '';
      try {
        const portablePath = await systemApi.getPath('portable-file');
        const defaultExePath = await systemApi.getPath('exe');
        exePath = (portablePath && portablePath.length > 3) ? portablePath : defaultExePath;
        if (exePath && exePath.includes('AhBi_Simple_Parttion_RAM')) {
          isRunningFromRam = true;
        }
      } catch (e) {
        console.error('Failed to check RAM path during quit:', e);
      }

      if (isRunningFromRam && exePath) {
        const lastSep = Math.max(exePath.lastIndexOf('\\'), exePath.lastIndexOf('/'));
        const folder = lastSep > 2 ? exePath.slice(0, lastSep) : '';
        if (folder && folder.includes('AhBi_Simple_Parttion_RAM') && !folder.includes('..')) {
          const safeFolder = folder.replace(/["&|<>^%!]/g, '');
          if (safeFolder && safeFolder.includes('AhBi_Simple_Parttion_RAM')) {
            await Promise.race([
              systemApi
                .runCmd(`start "" /b cmd /c "ping 127.0.0.1 -n 3 > nul & rmdir /s /q "${safeFolder}""`)
                .catch(err => {
                  console.error('Failed to execute RAM cleanup command:', err);
                }),
              new Promise((resolve) => setTimeout(resolve, 1500))
            ]);
          }
        }
      }
    } catch (err) {
      console.error('Error during quit cleanup check:', err);
    }

    const mode = safeStorage.getItem('ahbiyout_installed_mode');
    if (mode === 'portable') {
      const baseDir = PathManager.getConfig().base;
      safeStorage.removeItem('ahbiyout_installed_mode');
      await systemApi.cleanupAndQuit(baseDir);
    } else {
      await systemApi.quitApp();
    }
  };

  const handleAppReset = async () => {
    const isOk = await WinpeDialog.confirm(
      lang === 'KO'
        ? '모든 화면 및 환경 설정을 초기 상태로 되돌리시겠습니까?\n이 작업은 즉시 앱을 새로고침합니다.'
        : 'Reset all interface preferences to defaults?\nThis will reload the application immediately.'
    );
    if (!isOk) return;

    safeStorage.removeItem('ahbiyout_installed_mode');
    safeStorage.removeItem('ahbiyout_theme');
    safeStorage.removeItem('ahbiyout_lang');
    safeStorage.removeItem('ahbiyout_tooltip_enabled');
    window.location.reload();
  };

  return (
    <div
      data-theme={themeId}
      className={`flex flex-col ${theme.bgTo} ${theme.text} overflow-hidden text-[13px] font-sans selection:bg-blue-500/30 transition-colors duration-500 relative`}
      style={uiStyle}
    >
      {isAdmin === false && !isAdminDismissed && (
        <div className="fixed inset-0 z-[9999] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center select-none">
          <div className="max-w-md w-full bg-slate-900/80 border border-rose-500/30 p-8 rounded-[32px] shadow-2xl shadow-rose-950/20 space-y-6 animate-in zoom-in-95 duration-500">
            <div className="w-16 h-16 mx-auto bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-full flex items-center justify-center animate-bounce-subtle">
              <SYSTEM_ICONS.Shield className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h2 className="text-[20px] font-black tracking-tight text-white uppercase">
                {lang === 'KO' ? '관리자 권한 실행 요구됨' : 'ADMINISTRATOR PRIVILEGES REQUIRED'}
              </h2>
              <p className="text-[13px] text-slate-400 font-medium leading-relaxed">
                {lang === 'KO'
                  ? '디스크 파티션 분할, 포맷, WIM/VHD 이미징 및 BCD 부팅 복구 작업을 위해 관리자 권한이 반드시 필요합니다.'
                  : 'Administrator privileges are strictly required to manage disk partitions, format volumes, run WIM/VHD imaging, and repair BCD boot records.'}
              </p>
            </div>

            <div className="space-y-3">
              <button
                onClick={async () => {
                  const success = await systemApi.restartAsAdmin();
                  if (!success) {
                    await WinpeDialog.alert(
                      lang === 'KO'
                        ? '관리자 권한 요청에 실패했습니다. 마우스 우클릭 -> [관리자 권한으로 실행]을 선택해 주세요.'
                        : 'Failed to request elevation. Please right-click the app and choose [Run as Administrator].'
                    );
                  }
                }}
                className="w-full py-3.5 bg-rose-600 hover:bg-rose-500 active:scale-95 border border-rose-500/30 text-white rounded-2xl font-black text-[12px] uppercase tracking-widest shadow-lg shadow-rose-950/40 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <SYSTEM_ICONS.Refresh className="w-4 h-4 animate-spin-slow" />
                {lang === 'KO' ? '관리자 권한으로 다시 실행' : 'RESTART WITH ADMIN PRIVILEGES'}
              </button>

              <button
                onClick={() => setIsAdminDismissed(true)}
                className="w-full py-2.5 text-slate-500 hover:text-slate-400 text-[10.5px] uppercase tracking-wider transition-colors cursor-pointer"
              >
                {lang === 'KO' ? '체험(제한) 모드로 무시하고 계속하기' : 'IGNORE AND CONTINUE IN TRIAL MODE'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showRebootToast && (
        <RebootToast t={t} runSystemAction={runSystemAction} setShowRebootToast={setShowRebootToast} />
      )}

      <Header
        theme={theme}
        themeId={themeId}
        setThemeId={setThemeId}
        lang={lang}
        setLang={setLang}
        editionId={editionId || ''}
        t={t}
        syncIdentity={syncIdentity}
        isTooltipEnabled={isTooltipEnabled}
        setIsTooltipEnabled={setIsTooltipEnabled}
        isHelpMode={isHelpMode}
        setIsHelpMode={setIsHelpMode}
        targetDrive={targetDrive}
        setTargetDrive={setTargetDrive}
        autoRestore={autoRestore}
        setAutoRestore={setAutoRestore}
        createRestorePoint={createRestorePoint}
        runSystemAction={runSystemAction}
        addLog={addLog}
        onAppReset={handleAppReset}
        onQuit={handleQuitApp}
      />

      {isHelpMode && (
        <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-6 py-2 flex items-center justify-between animate-in slide-in-from-top duration-300">
          <div className="flex items-center gap-3">
            <SYSTEM_ICONS.Question className="w-4 h-4 text-emerald-400 animate-pulse" />
            <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest">
              {lang === 'KO' ? '기술 가이드 모드 활성화됨' : 'TECHNICAL GUIDE MODE ACTIVE'}
            </span>
          </div>
          <button
            onClick={() => setIsHelpMode(false)}
            className="text-[9px] font-black text-emerald-400/60 hover:text-emerald-400 uppercase tracking-tighter"
          >
            {lang === 'KO' ? '[닫기]' : '[CLOSE]'}
          </button>
        </div>
      )}

      <main className={`flex-1 flex flex-col overflow-hidden relative ${isStandalone ? 'standalone-main' : ''}`}>
        <div id="main-scroll-container" key={activeTab} className={`flex-1 overflow-y-auto ${isStandalone ? 'p-2 lg:p-3' : 'p-3 lg:p-5'} custom-scrollbar bg-gradient-to-b ${theme.bgFrom} to-transparent relative overflow-x-hidden`}>
          <div className="absolute inset-0 opacity-[0.02] pointer-events-none bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:40px_40px]" />

          <div className={`${isStandalone ? 'max-w-full' : 'max-w-7xl'} mx-auto pb-6 relative z-10`}>
            <div className="min-h-[400px] relative">
              {isExecuting && (
                <div className="fixed top-20 right-8 z-[200] flex items-center gap-4 px-6 py-3 bg-blue-600/90 backdrop-blur-xl text-white rounded-[24px] shadow-[0_20px_50px_rgba(37,99,235,0.4)] border border-white/20 animate-in fade-in slide-in-from-right-8 duration-500">
                  <div className="relative">
                    <div className="w-6 h-6 border-2 border-white/20 rounded-full"></div>
                    <div className="absolute inset-0 w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-1 h-1 bg-white rounded-full animate-pulse" />
                    </div>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11px] font-black uppercase tracking-[0.2em] leading-none mb-1">{lang === 'KO' ? '디스크 명령 실행 중' : 'EXECUTING DISK OPERATION'}</span>
                    <span className="text-[9px] font-bold text-white/60 uppercase tracking-widest animate-pulse">{lang === 'KO' ? '데이터 동기화 대기...' : 'WAITING FOR SYNC...'}</span>
                  </div>
                </div>
              )}
              <React.Suspense
                fallback={
                  <LazyFallback
                    message={
                      activeTab === 'smart'
                        ? (lang === 'KO' ? 'NVMe S.M.A.R.T. 모니터 로딩 중...' : 'Loading NVMe S.M.A.R.T. Monitor...')
                        : (lang === 'KO' ? '파티션 워크스페이스 로딩 중...' : 'Loading Partition Workspace...')
                    }
                  />
                }
              >
                {activeTab === 'smart' ? (
                  <MicroAppErrorBoundary moduleId="smart" moduleName="NvmeSmartModule">
                    <NvmeSmartTab lang={lang} addLog={addLog} />
                  </MicroAppErrorBoundary>
                ) : (
                  <MicroAppErrorBoundary moduleId="disk" moduleName="DiskPartitionModule">
                    <DiskTab
                      lang={lang}
                      runSystemAction={runSystemAction}
                      addLog={addLog}
                      isExecuting={isExecuting}
                      isHelpMode={isHelpMode}
                      onShowHelp={handleShowHelp}
                      hasPowerShell={hasPowerShell}
                      targetDrive={targetDrive}
                    />
                  </MicroAppErrorBoundary>
                )}
              </React.Suspense>
            </div>
          </div>
        </div>
      </main>

      {!isStandalone && <Footer theme={theme} />}

      <style>{`
        .drag { -webkit-app-region: drag; }
        .no-drag { -webkit-app-region: no-drag; }
        input:focus { outline: none; }
        .custom-scrollbar::-webkit-scrollbar { width: 8px !important; height: 16px !important; }
        .custom-scrollbar::-webkit-scrollbar-track { background: rgba(0,0,0,0.1) !important; border-radius: 10px !important; }
        .custom-scrollbar::-webkit-scrollbar-thumb { 
          background: var(--scrollbar-thumb, rgba(255,255,255,0.4)) !important; 
          border-radius: 10px !important; 
          border: 3px solid transparent !important; 
          background-clip: content-box !important; 
          transition: all 0.3s !important; 
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { 
          background: var(--scrollbar-thumb-hover, rgba(255,255,255,0.7)) !important; 
          background-clip: content-box !important; 
        }
        
        [data-theme='beige'] .custom-scrollbar {
          --scrollbar-thumb: rgba(0,0,0,0.3);
          --scrollbar-thumb-hover: rgba(0,0,0,0.5);
        }
        
        .custom-scrollbar { scrollbar-width: auto; }
        
        .tab-transition-enter { opacity: 0; transform: translateY(10px); }
        .tab-transition-enter-active { opacity: 1; transform: translateY(0); transition: all 300ms ease-out; }
      `}</style>

      <TooltipManager isEnabled={isTooltipEnabled} />

      <AutoUpdateModal />

      <ModalRenderer
        runSystemAction={runSystemAction}
        runOnSystem={runOnSystem}
        addLog={addLog}
      />

      {minimizedModals.length > 0 && (
        <div className="fixed bottom-6 right-6 lg:bottom-10 lg:right-10 z-[150] flex flex-col gap-2.5 max-w-sm sm:max-w-md pointer-events-auto">
          {minimizedModals.map((mType) => {
            const title = getModalTitle(mType, lang);
            return (
              <div
                key={mType}
                className="flex items-center justify-between gap-4 bg-slate-950/95 border border-white/10 hover:border-blue-500/30 rounded-2xl p-4 shadow-2xl backdrop-blur-xl animate-in slide-in-from-bottom-4 duration-300"
              >
                <div className="flex items-center gap-3">
                  <div className="relative shrink-0 flex items-center justify-center w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
                    <Terminal className="w-4 h-4 animate-pulse" />
                    <span className="absolute -top-1 -right-1 flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[11px] font-black uppercase tracking-tight text-white leading-tight">
                      {title}
                    </span>
                    <span className="text-[9px] font-mono text-slate-500 uppercase tracking-widest leading-none mt-1">
                      {lang === 'KO' ? '백그라운드에서 동작 중' : 'RUNNING IN BACKGROUND'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => restoreModal(mType)}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 hover:border-blue-500/50 rounded-xl text-blue-400 hover:text-white text-[9px] font-black uppercase tracking-wider transition-all duration-200 active:scale-95 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    {lang === 'KO' ? '복원' : 'Restore'}
                  </button>
                  <button
                    onClick={() => closeSpecificModal(mType)}
                    className="p-1.5 hover:bg-rose-500/20 hover:text-rose-400 border border-transparent hover:border-rose-500/30 text-slate-500 rounded-xl transition-all duration-200 active:scale-95 cursor-pointer"
                    title={lang === 'KO' ? '강제 종료' : 'Terminate'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const getModalTitle = (type: string, lang: Language): string => {
  if (lang === 'KO') {
    switch (type) {
      case 'HELP_DETAIL': return '기술 가이드';
      case 'CHKDSK': return '디스크 검사 및 복구 (Chkdsk)';
      case 'BOOT_REPAIR': return '부팅 파티션 복구 마법사 (BCD)';
      case 'IMAGING_PROGRESS': return 'WIM/VHD 이미징 진행기';
      case 'DISK_BATCH_CREATE': return 'UEFI/BIOS 파티션 일괄 생성';
      case 'WIM_INDEX_SELECT': return 'WIM 이미지 인덱스 선택';
      case 'WIM_APPLY_OPTIONS': return 'WIM 이미지 적용 옵션';
      case 'WIM_CAPTURE_OPTIONS': return 'WIM 이미지 캡처 옵션';
      case 'WIM_EXPORT_OPTIONS': return 'WIM/ESD 이미지 변환 옵션';
      case 'VHD_CREATE_OPTIONS': return 'VHD/VHDX 가상 디스크 생성';
      case 'ISO_MANAGER': return 'ISO 가상 디스크 탑재 관리';
      case 'VSS_MANAGER': return 'VSS 볼륨 섀도 복사본 관리';
      case 'VSS_STATUS_MONITOR': return 'VSS 섀도 상태 진단 모니터';
      case 'DISK_RESIZE': return '파티션 용량 확장/축소';
      case 'DISK_CREATE': return '새 파티션 생성';
      case 'DISK_CHANGE_LETTER': return '드라이브 문자 및 경로 변경';
      case 'DISK_FORMAT': return '파티션 포맷';
      case 'DISK_DELETE': return '파티션 삭제';
      case 'DISK_SMART_DIAGNOSTIC': return '물리 디스크 SMART 정밀 진단';
      case 'PENDING_DIFF_PREVIEW': return '변경 사항 비교 및 드라이런 미리보기';
      case 'DISK_MBR2GPT': return '무손실 MBR → GPT 변환 (MBR2GPT)';
      case 'DISK_ALIGNMENT': return '파티션 4K 정렬 점검 및 최적화';
      case 'DISK_CLONE': return 'OS 디스크 복제 및 마이그레이션';
      case 'DISK_SECURE_WIPE': return '디스크 완전 삭제 (Zero-Fill)';
      case 'BAREMETAL_BACKUP': return '원클릭 백업 및 베어메탈 복원';
      default: return type;
    }
  } else {
    switch (type) {
      case 'HELP_DETAIL': return 'Technical Guide';
      case 'CHKDSK': return 'Disk Check (Chkdsk)';
      case 'BOOT_REPAIR': return 'Boot Partition Repair (BCD)';
      case 'IMAGING_PROGRESS': return 'Imaging Progress Monitor';
      case 'DISK_BATCH_CREATE': return 'Batch Partition Creation';
      case 'WIM_INDEX_SELECT': return 'WIM Image Index Selector';
      case 'WIM_APPLY_OPTIONS': return 'WIM Apply Options';
      case 'WIM_CAPTURE_OPTIONS': return 'WIM Capture Options';
      case 'WIM_EXPORT_OPTIONS': return 'WIM/ESD Export Options';
      case 'VHD_CREATE_OPTIONS': return 'VHD/VHDX Virtual Disk Creator';
      case 'ISO_MANAGER': return 'ISO Mount Manager';
      case 'VSS_MANAGER': return 'VSS Shadow Copy Manager';
      case 'VSS_STATUS_MONITOR': return 'VSS Status Monitor';
      case 'DISK_RESIZE': return 'Resize Partition';
      case 'DISK_CREATE': return 'Create Partition';
      case 'DISK_CHANGE_LETTER': return 'Change Drive Letter';
      case 'DISK_FORMAT': return 'Format Partition';
      case 'DISK_DELETE': return 'Delete Partition';
      case 'DISK_SMART_DIAGNOSTIC': return 'Disk SMART Diagnostics';
      case 'PENDING_DIFF_PREVIEW': return 'Pending Changes Diff & Dry-Run';
      case 'DISK_MBR2GPT': return 'MBR → GPT Conversion (MBR2GPT)';
      case 'DISK_ALIGNMENT': return '4K Partition Alignment Audit';
      case 'DISK_CLONE': return 'OS Disk Clone & Migration';
      case 'DISK_SECURE_WIPE': return 'Secure Disk Wipe (Zero-Fill)';
      case 'BAREMETAL_BACKUP': return 'One-Click Bare-Metal Backup/Restore';
      default: return type;
    }
  }
};

export default App;
