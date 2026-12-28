export type Language = 'KO' | 'EN';

export interface EnvironmentFilter {
  activeOs: boolean;   // 일반 윈도우 (Active OS)
  winPe: boolean;      // 윈도우 PE (WinPE Rescue)
  universal: boolean;  // 양쪽 공통 지원 (Universal)
}

export type ThemeId =
  | 'black'
  | 'grey'
  | 'beige'
  | 'emerald'
  | 'nebula'
  | 'cyberpunk'
  | 'ocean'
  | 'amber'
  | 'frost'
  | 'sakura'
  | 'steel'
  | 'bamboo'
  | 'velvet';

export interface ThemeConfig {
  name: string;
  primary: string;
  accent: string;
  bgFrom: string;
  bgTo: string;
  text: string;
  card: string;
  border: string;
  terminal: string;
  isLight?: boolean;
}

export type TabId = 'disk' | 'smart';

export interface LogEntry {
  msg: string;
  type: 'info' | 'success' | 'error';
  time: string;
}

export type SystemCommand = string | { ps: string; cmd: string };

export type RunOnSystem = (
  cmds: SystemCommand[],
  silence?: boolean,
  needsReboot?: boolean,
  description?: string,
  isHighRisk?: boolean
) => Promise<boolean>;

export type RunSystemAction = (
  action: string,
  payload?: any,
  description?: string,
  silence?: boolean,
  isHighRisk?: boolean
) => Promise<{ success: boolean; output?: string; error?: string }>;

export interface SystemState {
  isPending: boolean;
  lastError?: string;
  edition?: string;
}

export interface RestorePointItem {
  sequenceNumber: number;
  description: string;
  creationTime: string;
  restorePointType: number | string;
  eventType?: number;
  isAuto?: boolean;
}

export interface RuntimeEnvInfo {
  isWinPE: boolean;
  isAdmin: boolean;
  hasPowerShell: boolean;
  hasCppSidecar: boolean;
  tempDir: string | null;
  isReadOnlyMedia: boolean;
  systemDrive: string;
  user: string;
  winDrives?: { drive: string; name: string; version: string }[];
}

export interface DiskpartScriptResult {
  success: boolean;
  output?: string;
  error?: string;
  exitCode?: number;
}

export interface GithubUpdateInfo {
  success: boolean;
  hasUpdate: boolean;
  offline?: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl: string;
  publishedAt?: string;
  assetName?: string | null;
  assetUrl?: string | null;
  assetSize?: number;
  assetSha256?: string | null;
  error?: string;
}

export interface UpdateProgressPayload {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

declare global {
  interface Window {
    electron?: {
      runPowerShell: (command: string) => Promise<{ success: boolean; output?: string; error?: string }>;
      saveFile: (data: { filename: string; content: string; folder?: string }) => Promise<{ success: boolean; path?: string; error?: string }>;
      getPath: (name: string) => Promise<string>;
      showOpenDialog: (options: any) => Promise<{ canceled: boolean; filePaths: string[] }>;
      showSaveDialog: (options: any) => Promise<{ canceled: boolean; filePath?: string }>;
      quitApp: () => void;
      cleanupAndQuit: (baseDir: string) => Promise<void>;
      executeSystemAction: (action: string, payload?: any) => Promise<{ success: boolean; output?: string; error?: string; commandUsed?: string }>;
      runCppSidecar: (action: string, payload?: any) => Promise<{ success: boolean; output?: string; error?: string; failover?: boolean }>;
      getRuntimeEnv?: () => Promise<RuntimeEnvInfo>;
      runDiskpartScript?: (commands: string[], options?: { label?: string; timeoutMs?: number }) => Promise<DiskpartScriptResult>;
      checkIsAdmin?: () => Promise<boolean>;
      restartAsAdmin: () => Promise<{ success: boolean; error?: string }>;
      minimizeApp: () => void;
      maximizeApp: () => void;
      getNativeDiskInfo: () => Promise<{ success: boolean; data?: any; error?: string }>;
      runCmd: (cmd: string) => Promise<{ success: boolean; output?: string; error?: string }>;
      checkGithubUpdate?: (currentVersion: string) => Promise<GithubUpdateInfo>;
      downloadAndRunUpdate?: (payload: { assetUrl: string; assetName?: string | null; expectedSha256?: string | null }) => Promise<{ success: boolean; installerPath?: string; error?: string }>;
      openExternalUrl?: (url: string) => Promise<{ success: boolean; error?: string }>;
      onUpdateProgress?: (cb: (progress: UpdateProgressPayload) => void) => () => void;
      platform: string;
    };
  }
}
