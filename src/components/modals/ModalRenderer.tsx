import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useModalStore, ModalType } from '@/store/useModalStore';
import { useAppStore } from '@/store/useAppStore';
import { RunSystemAction, LogEntry } from '@/types';
import ModalWrapper from './ModalWrapper';
import LazyFallback from '@/components/LazyFallback';
import { ModalMinimizedDock } from './ModalMinimizedDock';
import { QuickModalLauncher } from './QuickModalLauncher';
import { ModalErrorBoundary } from './ModalErrorBoundary';

// Shell Help Modal
const HelpDetailModal = React.lazy(() => import('./shell/HelpDetailModal'));

// Disk & Partition Repair Modals
const ChkdskWizardModal = React.lazy(() => import('./repair/ChkdskWizardModal'));
const BootRepairWizardModal = React.lazy(() => import('./repair/BootRepairWizardModal'));

// Disk Management Modals
const BatchCreateModal = React.lazy(() => import('./disk/BatchCreateModal'));
const WimIndexModal = React.lazy(() => import('./disk/WimIndexModal'));
const WimOptionsModal = React.lazy(() => import('./disk/WimOptionsModal'));
const WimCaptureModal = React.lazy(() => import('./disk/WimCaptureModal'));
const WimExportModal = React.lazy(() => import('./disk/WimExportModal'));
const VhdCreateModal = React.lazy(() => import('./disk/VhdCreateModal'));
const IsoManagerModal = React.lazy(() => import('./disk/IsoManagerModal'));
const VssManagerModal = React.lazy(() => import('./disk/VssManagerModal'));
const VSSStatusMonitor = React.lazy(() => import('./disk/VSSStatusMonitor'));
const ResizePartitionModal = React.lazy(() => import('./disk/ResizePartitionModal'));
const ImagingProgressModal = React.lazy(() => import('./disk/ImagingProgressModal'));
const CreatePartitionModal = React.lazy(() => import('./disk/CreatePartitionModal'));
const DiskSmartModal = React.lazy(() => import('./disk/DiskSmartModal'));
const ChangeLetterModal = React.lazy(() => import('./disk/ChangeLetterModal'));
const FormatPartitionModal = React.lazy(() => import('./disk/FormatPartitionModal'));
const DeletePartitionModal = React.lazy(() => import('./disk/DeletePartitionModal'));

// v2.0.0 Technician Suite & Safety Modals
const PendingChangesDiffModal = React.lazy(() => import('@/components/disk/PendingChangesDiffModal'));
const DiskAlignmentModal = React.lazy(() => import('@/components/disk/DiskAlignmentModal'));
const MbrToGptModal = React.lazy(() => import('@/components/disk/MbrToGptModal'));
const DiskCloneModal = React.lazy(() => import('@/components/disk/DiskCloneModal'));
const SecureWipeModal = React.lazy(() => import('@/components/disk/SecureWipeModal'));
const BareMetalBackupModal = React.lazy(() => import('@/components/disk/BareMetalBackupModal'));

interface ModalRendererProps {
  runSystemAction: RunSystemAction;
  runOnSystem: any;
  addLog: (msg: string, type?: LogEntry['type']) => void;
}

const ModalRenderer: React.FC<ModalRendererProps> = ({
  runSystemAction,
  runOnSystem,
  addLog
}) => {
  const {
    activeModal,
    openModal,
    modalData,
    minimizedModals,
    modalDataMap,
    minimizeModal,
    closeSpecificModal
  } = useModalStore();
  const { lang, targetDrive } = useAppStore();
  const [isQuickLauncherOpen, setIsQuickLauncherOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setIsQuickLauncherOpen(prev => !prev);
      }
    };

    const handleCustomTrigger = () => {
      setIsQuickLauncherOpen(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('open-quick-modal-launcher', handleCustomTrigger);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('open-quick-modal-launcher', handleCustomTrigger);
    };
  }, []);

  useEffect(() => {
    if (activeModal) {
      addLog(`[MODAL] OPENED: ${activeModal}`, 'info');
    }
  }, [activeModal, addLog]);

  const prevModalRef = useRef<ModalType | null>(null);
  useEffect(() => {
    if (prevModalRef.current && !activeModal && !minimizedModals.includes(prevModalRef.current)) {
      addLog(`[MODAL] CLOSED: ${prevModalRef.current}`, 'info');
    }
    prevModalRef.current = activeModal;
  }, [activeModal, minimizedModals, addLog]);

  const getWrappedRunSystemAction = (type: ModalType) => {
    return async (action: string, payload?: any, description?: string, silence?: boolean, isHighRisk?: boolean) => {
      const modalPrefix = `[MODAL:${type}] `;
      const desc = description ? `${modalPrefix}${description}` : undefined;
      return runSystemAction(action, payload, desc, silence, isHighRisk);
    };
  };

  const getWrappedRunOnSystem = (type: ModalType) => {
    return async (cmds: any[], silence?: boolean, needsReboot?: boolean, description?: string, isHighRisk?: boolean) => {
      const modalPrefix = `[MODAL:${type}] `;
      const desc = description ? `${modalPrefix}${description}` : undefined;
      return runOnSystem(cmds, silence, needsReboot, desc, isHighRisk);
    };
  };

  const minimizableModalTypes: ModalType[] = [
    'CHKDSK',
    'BOOT_REPAIR',
    'IMAGING_PROGRESS',
    'DISK_BATCH_CREATE',
    'ISO_MANAGER',
    'VSS_MANAGER',
    'VSS_STATUS_MONITOR',
    'DISK_RESIZE',
    'DISK_CREATE',
    'DISK_CHANGE_LETTER',
    'DISK_FORMAT',
    'DISK_DELETE',
    'DISK_SMART_DIAGNOSTIC',
    'DISK_ALIGNMENT',
    'DISK_MBR2GPT',
    'DISK_CLONE',
    'BAREMETAL_BACKUP'
  ];

  const modalsToRender: { type: ModalType; isMinimized: boolean }[] = [];
  if (activeModal) {
    modalsToRender.push({ type: activeModal, isMinimized: false });
  }
  minimizedModals.forEach((m) => {
    if (activeModal !== m) {
      modalsToRender.push({ type: m, isMinimized: true });
    }
  });

  return (
    <>
      <ModalMinimizedDock lang={lang} />

      <QuickModalLauncher
        isOpen={isQuickLauncherOpen}
        onClose={() => setIsQuickLauncherOpen(false)}
        lang={lang}
      />

      {modalsToRender.length > 0 && (
        <Suspense fallback={<div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-md animate-in fade-in"><LazyFallback isModal={true} message={lang === 'KO' ? '파티션 위저드 모듈 로딩 중...' : 'Loading Partition Wizard...'} /></div>}>
          {modalsToRender.map(({ type, isMinimized }) => {
            const data = modalDataMap[type] || (type === activeModal ? modalData : null);
            const handleClose = () => closeSpecificModal(type);
            const handleMinimize = minimizableModalTypes.includes(type) ? () => minimizeModal(type) : undefined;

            const wrappedRunSystemAction = getWrappedRunSystemAction(type);
            const wrappedRunOnSystem = getWrappedRunOnSystem(type);

            const specificCommonProps = {
              isOpen: true,
              onClose: handleClose,
              lang,
              targetDrive,
              runSystemAction: wrappedRunSystemAction,
              runOnSystem: wrappedRunOnSystem,
              addLog,
            };

            const runCommand = async (cmd: any, desc: string) => {
              const res = await wrappedRunSystemAction('repair-run-external', { cmd }, desc, true, false);
              return res.success;
            };

            return (
              <ModalErrorBoundary key={type} modalName={type} onClose={handleClose} lang={lang}>
                {type === 'HELP_DETAIL' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center">
                    <HelpDetailModal
                      isOpen={true}
                      onClose={handleClose}
                      helpKey={data?.helpKey || ''}
                      lang={lang}
                      overrideTitle={data?.overrideTitle}
                      overrideDesc={data?.overrideDesc}
                    />
                  </ModalWrapper>
                )}
                {type === 'CHKDSK' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-3xl" preventCloseOnOutsideClick={true}>
                    <ChkdskWizardModal
                      {...specificCommonProps}
                      runCommand={runCommand}
                      initialDrive={data?.initialDrive || data?.driveLetter}
                    />
                  </ModalWrapper>
                )}
                {type === 'BOOT_REPAIR' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-2xl" preventCloseOnOutsideClick={true}>
                    <BootRepairWizardModal
                      isOpen={true}
                      onClose={handleClose}
                      lang={lang}
                      targetDrive={targetDrive}
                      runSystemAction={wrappedRunSystemAction}
                    />
                  </ModalWrapper>
                )}
                {type === 'IMAGING_PROGRESS' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-2xl" preventCloseOnOutsideClick={true}>
                    <ImagingProgressModal
                      isOpen={true}
                      onClose={handleClose}
                      lang={lang}
                      title={data?.title || (lang === 'KO' ? '이미징 디스크 작업' : 'Disk Imaging Operation')}
                      source={data?.source || 'Source'}
                      destination={data?.destination || 'Destination'}
                      command={data?.command || { ps: 'Get-Date', cmd: 'echo "Ready"' }}
                      onComplete={data?.onComplete || (() => {})}
                      isHighRisk={data?.isHighRisk || false}
                      runSystemAction={wrappedRunSystemAction}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_BATCH_CREATE' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <BatchCreateModal
                      lang={lang}
                      onClose={handleClose}
                      onExecute={data?.onExecute || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'part_batch' } }));
                      })}
                      disks={data?.disks || []}
                      isExecuting={data?.isExecuting || false}
                      initialParams={data?.initialParams || { disk: 0, efiSize: '300', winSize: '', layoutType: 'win11_standard' }}
                    />
                  </ModalWrapper>
                )}
                {type === 'WIM_INDEX_SELECT' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-lg">
                    <WimIndexModal
                      lang={lang}
                      onClose={handleClose}
                      onSelect={data?.onSelect || (() => handleClose())}
                      indices={data?.indices || []}
                      isExecuting={data?.isExecuting || false}
                      selectedIndex={data?.selectedIndex || '1'}
                    />
                  </ModalWrapper>
                )}
                {type === 'WIM_APPLY_OPTIONS' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <WimOptionsModal
                      lang={lang}
                      onClose={handleClose}
                      onApply={data?.onApply || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'wim_apply' } }));
                      })}
                      isExecuting={data?.isExecuting || false}
                      initialOptions={data?.initialOptions || { doFormat: false, createBootFiles: true, efiLetter: 'AUTO' }}
                      applyDir={data?.applyDir || 'C:\\'}
                      imageFile={data?.imageFile || 'D:\\install.wim'}
                      fetchWimIndices={data?.fetchWimIndices}
                    />
                  </ModalWrapper>
                )}
                {type === 'WIM_CAPTURE_OPTIONS' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <WimCaptureModal
                      lang={lang}
                      onClose={handleClose}
                      onCapture={data?.onCapture || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'wim_capture' } }));
                      })}
                      isExecuting={data?.isExecuting || false}
                      initialOptions={data?.initialOptions || { name: 'Windows Backup', compress: 'fast', checkIntegrity: true, verify: true, useVss: true }}
                      captureDir={data?.captureDir || 'C:\\'}
                      imageFile={data?.imageFile || 'D:\\backup.wim'}
                    />
                  </ModalWrapper>
                )}
                {type === 'WIM_EXPORT_OPTIONS' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <WimExportModal
                      lang={lang}
                      onClose={handleClose}
                      onExport={data?.onExport || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'wim_export' } }));
                      })}
                      isExecuting={data?.isExecuting || false}
                      initialOptions={data?.initialOptions || { compress: 'recovery', checkIntegrity: true }}
                      sourceImage={data?.sourceImage || 'D:\\install.wim'}
                      destImage={data?.destImage || 'D:\\install.esd'}
                      fetchWimIndices={data?.fetchWimIndices}
                    />
                  </ModalWrapper>
                )}
                {type === 'VHD_CREATE_OPTIONS' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <VhdCreateModal
                      lang={lang}
                      onClose={handleClose}
                      onCreate={data?.onCreate || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'vhd_create' } }));
                      })}
                      isExecuting={data?.isExecuting || false}
                    />
                  </ModalWrapper>
                )}
                {type === 'ISO_MANAGER' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-xl">
                    <IsoManagerModal
                      lang={lang}
                      onClose={handleClose}
                      onDismount={data?.onDismount}
                      onMountNew={data?.onMountNew}
                      fetchMountedImages={data?.fetchMountedImages}
                    />
                  </ModalWrapper>
                )}
                {type === 'VSS_MANAGER' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-4xl">
                    <VssManagerModal
                      lang={lang}
                      onClose={handleClose}
                      onOpenStatusMonitor={data?.onOpenStatusMonitor || (() => window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'vss_status_monitor' } })))}
                      fetchShadowCopies={data?.fetchShadowCopies}
                      createShadowCopy={data?.createShadowCopy}
                      deleteShadowCopy={data?.deleteShadowCopy}
                      deleteAllShadowCopies={data?.deleteAllShadowCopies}
                      mountShadowCopy={data?.mountShadowCopy}
                      unmountShadowCopy={data?.unmountShadowCopy}
                      openExplorerPath={data?.openExplorerPath}
                      restartVSS={data?.restartVSS}
                      fetchShadowStorage={data?.fetchShadowStorage}
                      addShadowStorage={data?.addShadowStorage}
                      resizeShadowStorage={data?.resizeShadowStorage}
                      deleteShadowStorage={data?.deleteShadowStorage}
                      restoreFiles={data?.restoreFiles}
                    />
                  </ModalWrapper>
                )}
                {type === 'VSS_STATUS_MONITOR' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-4xl">
                    <VSSStatusMonitor
                      lang={lang}
                      targetDrive={targetDrive}
                      onClose={handleClose}
                      onOpenVssManager={data?.onOpenVssManager || (() => window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'vss_manager' } })))}
                      fetchVssDiagnostics={data?.fetchVssDiagnostics}
                      repairServiceBlockages={data?.repairServiceBlockages}
                      resizeStorageToUnbounded={data?.resizeStorageToUnbounded}
                      resetVssWriters={data?.resetVssWriters}
                      purgeOrphanShadows={data?.purgeOrphanShadows}
                      addDefaultStorageAssociation={data?.addDefaultStorageAssociation}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_RESIZE' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <ResizePartitionModal
                      lang={lang}
                      onClose={handleClose}
                      onExecute={data?.onExecute || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'part_resize' } }));
                      })}
                      isExecuting={data?.isExecuting || false}
                      initialParams={data?.initialParams || { disk: 0, part: 1, action: 'extend', sizeMB: 1024, maxShrinkMB: 1024, maxExtendMB: 1024, currentSizeMB: 10240 }}
                      disks={data?.disks || []}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_CREATE' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <CreatePartitionModal
                      lang={lang}
                      onClose={handleClose}
                      onExecute={data?.onExecute || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'part_create' } }));
                      })}
                      disks={data?.disks || []}
                      isExecuting={data?.isExecuting || false}
                      initialParams={data?.initialParams || { disk: 0, size: '', type: 'primary' }}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_SMART_DIAGNOSTIC' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-3xl">
                    <DiskSmartModal
                      lang={lang}
                      onClose={handleClose}
                      diskNumber={data?.diskNumber ?? data?.driveIndex ?? 0}
                      friendlyName={data?.friendlyName || (data?.driveIndex !== undefined ? `PhysicalDrive ${data.driveIndex}` : 'PhysicalDrive 0')}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_CHANGE_LETTER' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <ChangeLetterModal
                      lang={lang}
                      onClose={handleClose}
                      onExecute={data?.onExecute || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'part_letter' } }));
                      })}
                      disks={data?.disks || []}
                      isExecuting={data?.isExecuting || false}
                      initialParams={data?.initialParams || { disk: 0, part: 1, currentLetter: 'C' }}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_FORMAT' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <FormatPartitionModal
                      lang={lang}
                      onClose={handleClose}
                      onExecute={data?.onExecute || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'part_format' } }));
                      })}
                      disks={data?.disks || []}
                      isExecuting={data?.isExecuting || false}
                      initialParams={data?.initialParams || { disk: 0, part: 1, currentLabel: 'LocalDisk' }}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_DELETE' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-md">
                    <DeletePartitionModal
                      lang={lang}
                      onClose={handleClose}
                      onExecute={data?.onExecute || (() => {
                        handleClose();
                        window.dispatchEvent(new CustomEvent('ahbi:disk-action', { detail: { action: 'part_delete' } }));
                      })}
                      disks={data?.disks || []}
                      isExecuting={data?.isExecuting || false}
                      initialParams={data?.initialParams || { disk: 0, part: 1 }}
                    />
                  </ModalWrapper>
                )}
                {type === 'PENDING_DIFF_PREVIEW' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} isMinimized={isMinimized} type="center" maxWidth="max-w-4xl" preventCloseOnOutsideClick={true}>
                    <PendingChangesDiffModal
                      isOpen={true}
                      lang={lang}
                      isLight={data?.isLight}
                      isMock={data?.isMock}
                      disks={data?.disks || []}
                      pendingOps={data?.pendingOps || []}
                      onClose={handleClose}
                      onConfirmApply={(opts) => {
                        handleClose();
                        if (data?.onConfirmApply) data.onConfirmApply(opts);
                      }}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_ALIGNMENT' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-4xl">
                    <DiskAlignmentModal
                      isOpen={true}
                      lang={lang}
                      isLight={data?.isLight}
                      disks={data?.disks || []}
                      onClose={handleClose}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_MBR2GPT' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-3xl" preventCloseOnOutsideClick={true}>
                    <MbrToGptModal
                      isOpen={true}
                      lang={lang}
                      isLight={data?.isLight}
                      disks={data?.disks || []}
                      onClose={handleClose}
                      onRunOperation={(opts) => {
                        handleClose();
                        openModal('IMAGING_PROGRESS', {
                          ...opts,
                          onComplete: (ok: boolean) => {
                            if (ok && data?.onRefresh) data.onRefresh();
                          }
                        });
                      }}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_CLONE' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-3xl" preventCloseOnOutsideClick={true}>
                    <DiskCloneModal
                      isOpen={true}
                      lang={lang}
                      isLight={data?.isLight}
                      disks={data?.disks || []}
                      onClose={handleClose}
                      onRunOperation={(opts) => {
                        handleClose();
                        openModal('IMAGING_PROGRESS', {
                          ...opts,
                          onComplete: (ok: boolean) => {
                            if (ok && data?.onRefresh) data.onRefresh();
                          }
                        });
                      }}
                    />
                  </ModalWrapper>
                )}
                {type === 'DISK_SECURE_WIPE' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} isMinimized={isMinimized} type="center" maxWidth="max-w-3xl" preventCloseOnOutsideClick={true}>
                    <SecureWipeModal
                      isOpen={true}
                      lang={lang}
                      isLight={data?.isLight}
                      disks={data?.disks || []}
                      onClose={handleClose}
                      onRunOperation={(opts) => {
                        handleClose();
                        openModal('IMAGING_PROGRESS', {
                          ...opts,
                          onComplete: (ok: boolean) => {
                            if (ok && data?.onRefresh) data.onRefresh();
                          }
                        });
                      }}
                    />
                  </ModalWrapper>
                )}
                {type === 'BAREMETAL_BACKUP' && (
                  <ModalWrapper isOpen={true} onClose={handleClose} onMinimize={handleMinimize} isMinimized={isMinimized} type="center" maxWidth="max-w-3xl" preventCloseOnOutsideClick={true}>
                    <BareMetalBackupModal
                      isOpen={true}
                      lang={lang}
                      isLight={data?.isLight}
                      disks={data?.disks || []}
                      onClose={handleClose}
                      onRunOperation={(opts) => {
                        handleClose();
                        openModal('IMAGING_PROGRESS', {
                          ...opts,
                          onComplete: (ok: boolean) => {
                            if (ok && data?.onRefresh) data.onRefresh();
                          }
                        });
                      }}
                    />
                  </ModalWrapper>
                )}
              </ModalErrorBoundary>
            );
          })}
        </Suspense>
      )}
    </>
  );
};

export default ModalRenderer;
