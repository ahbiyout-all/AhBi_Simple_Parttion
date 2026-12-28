import { create } from 'zustand';
import { Language, TabId, ThemeId } from '@/types';

import { safeStorage } from '@/utils/safeStorage';

export interface WinpeDriveInfo {
  drive: string;
  name: string;
  version: string;
}

interface AppState {
  lang: Language;
  setLang: (lang: Language) => void;
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  themeId: ThemeId;
  setThemeId: (theme: ThemeId) => void;
  isTooltipEnabled: boolean;
  setIsTooltipEnabled: (enabled: boolean) => void;
  isHelpMode: boolean;
  setIsHelpMode: (mode: boolean | ((prev: boolean) => boolean)) => void;
  targetDrive: string;
  setTargetDrive: (drive: string) => void;
  detectedDrives: WinpeDriveInfo[];
  setDetectedDrives: (drives: WinpeDriveInfo[]) => void;
  uiScale: number;
  setUiScale: (scale: number) => void;
  tooltipScale: number;
  setTooltipScale: (scale: number) => void;
  // Execution engine mode (powershell vs C++ sidecar)
  executionEngine: 'powershell' | 'cpp';
  setExecutionEngine: (engine: 'powershell' | 'cpp') => void;
  isAdmin: boolean | null;
  setIsAdmin: (isAdmin: boolean | null) => void;
  // Runtime environment metadata (Windows vs WinPE, active disk engine)
  isWinPE: boolean;
  setIsWinPE: (isWinPE: boolean) => void;
  hasPowerShellEnv: boolean | null;
  setHasPowerShellEnv: (hasPS: boolean | null) => void;
  hasCppSidecar: boolean;
  setHasCppSidecar: (hasCpp: boolean) => void;
  isReadOnlyMedia: boolean;
  setIsReadOnlyMedia: (isReadOnly: boolean) => void;
  activeDiskSource: 'StorageAPI' | 'WMI' | 'Native' | 'DiskPart' | 'Mock' | 'Error';
  setActiveDiskSource: (source: 'StorageAPI' | 'WMI' | 'Native' | 'DiskPart' | 'Mock' | 'Error') => void;
}

const getInitialTab = (): TabId => {
  if (typeof window === 'undefined') return 'disk';
  const params = new URLSearchParams(window.location.search);
  const paramTab = params.get('tab') as TabId;
  const validTabs: TabId[] = ['disk', 'smart'];
  return validTabs.includes(paramTab) ? paramTab : 'disk';
};

const initialTab = getInitialTab();

const getInitialUiScale = (): number => {
  const saved = safeStorage.getItem('ahbiyout_ui_scale');
  if (saved) {
    const val = parseInt(saved, 10);
    if (!isNaN(val) && val >= 70 && val <= 130) {
      return val;
    }
  }
  return 100;
};

const getInitialTooltipScale = (): number => {
  const saved = safeStorage.getItem('ahbiyout_tooltip_scale');
  if (saved) {
    const val = parseInt(saved, 10);
    if (!isNaN(val) && val >= 70 && val <= 160) {
      return val;
    }
  }
  return 100;
};

export const useAppStore = create<AppState>((set) => ({
  lang: 'KO',
  setLang: (lang) => set({ lang }),
  activeTab: initialTab,
  setActiveTab: (activeTab) => set({ activeTab }),
  themeId: 'black',
  setThemeId: (themeId) => set({ themeId }),
  isTooltipEnabled: true,
  setIsTooltipEnabled: (isTooltipEnabled) => set({ isTooltipEnabled }),
  isHelpMode: false,
  setIsHelpMode: (mode) => set((state) => ({ 
    isHelpMode: typeof mode === 'function' ? mode(state.isHelpMode) : mode 
  })),
  targetDrive: 'C',
  setTargetDrive: (targetDrive) => set({ targetDrive }),
  detectedDrives: [],
  setDetectedDrives: (detectedDrives) => set({ detectedDrives }),
  uiScale: getInitialUiScale(),
  setUiScale: (uiScale) => {
    safeStorage.setItem('ahbiyout_ui_scale', String(uiScale));
    set({ uiScale });
  },
  tooltipScale: getInitialTooltipScale(),
  setTooltipScale: (tooltipScale) => {
    safeStorage.setItem('ahbiyout_tooltip_scale', String(tooltipScale));
    set({ tooltipScale });
  },
  executionEngine: 'cpp',
  setExecutionEngine: (executionEngine) => {
    safeStorage.setItem('ahbiyout_execution_engine', executionEngine);
    set({ executionEngine });
  },
  isAdmin: null,
  setIsAdmin: (isAdmin) => set({ isAdmin }),
  isWinPE: false,
  setIsWinPE: (isWinPE) => set({ isWinPE }),
  hasPowerShellEnv: null,
  setHasPowerShellEnv: (hasPowerShellEnv) => set({ hasPowerShellEnv }),
  hasCppSidecar: false,
  setHasCppSidecar: (hasCppSidecar) => set({ hasCppSidecar }),
  isReadOnlyMedia: false,
  setIsReadOnlyMedia: (isReadOnlyMedia) => set({ isReadOnlyMedia }),
  activeDiskSource: 'Mock',
  setActiveDiskSource: (activeDiskSource) => set({ activeDiskSource })
}));
