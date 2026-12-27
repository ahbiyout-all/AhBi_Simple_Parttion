
type LogEntry = {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'cmd';
  message: string;
  details?: string;
  action?: string;
};

let logs: LogEntry[] = [];
const MAX_LOGS = 500;

let isSavingLogs = false;
let saveTimeout: any = null;

const formatLogEntry = (entry: LogEntry): string => {
  const localTime = new Date(entry.timestamp).toLocaleString();
  let text = `[${localTime}] [${entry.level.toUpperCase()}] ${entry.message}\n`;
  if (entry.details) {
    text += `Details: ${entry.details}\n`;
  }
  if (entry.action) {
    text += `Action: ${entry.action}\n`;
  }
  text += `-`.repeat(80) + `\n`;
  return text;
};

const triggerSaveLogs = () => {
  if (isSavingLogs) return;
  
  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }

  saveTimeout = setTimeout(async () => {
    const isDesktop =
      typeof window !== 'undefined' &&
      (Boolean((window as any).electron?.saveFile) || (window as any).__TAURI_INTERNALS__ !== undefined);
    if (!isDesktop) return;

    isSavingLogs = true;
    try {
      const [{ systemApi }, { PathManager }] = await Promise.all([
        import('./systemApi'),
        import('../utils/pathManager')
      ]);

      const cfgLogs = PathManager.getConfig()?.logs || '';
      const targetFolder = /^[a-zA-Z]:\\/.test(cfgLogs) ? cfgLogs : 'documents';

      const allText = logs.map(formatLogEntry).join('\n');
      await systemApi.saveFile({ filename: 'ahbi_parttion_all.log', content: allText, folder: targetFolder });

      const errorEntries = logs.filter(l => l.level === 'error');
      if (errorEntries.length > 0) {
        const errorText = errorEntries.map(formatLogEntry).join('\n');
        await systemApi.saveFile({ filename: 'ahbi_parttion_error.log', content: errorText, folder: targetFolder });
      }
    } catch (e) {
      console.error('Failed to save logs to files', e);
    } finally {
      isSavingLogs = false;
    }
  }, 2500);
};

export const logService = {
  getLogs: () => [...logs],
  
  clearLogs: () => {
    logs = [];
    notifyListeners();
    triggerSaveLogs();
  },

  addLog: (level: LogEntry['level'], message: string, details?: string, action?: string) => {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      details,
      action
    };
    
    logs.unshift(entry);
    if (logs.length > MAX_LOGS) {
      logs.pop();
    }
    
    console.log(`[${entry.level.toUpperCase()}] ${message}`, details || '');
    notifyListeners();
    triggerSaveLogs();
  },

  info: (msg: string, details?: string) => logService.addLog('info', msg, details),
  warn: (msg: string, details?: string) => logService.addLog('warn', msg, details),
  error: (msg: string, details?: string) => logService.addLog('error', msg, details),
  cmd: (msg: string, script: string, action?: string) => logService.addLog('cmd', msg, script, action),

  subscribe: (callback: (logs: LogEntry[]) => void) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  }
};

const listeners = new Set<(logs: LogEntry[]) => void>();
function notifyListeners() {
  const currentLogs = [...logs];
  listeners.forEach(cb => cb(currentLogs));
}
