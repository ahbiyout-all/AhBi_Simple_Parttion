import { getPowerShellCommandForAction } from './powerShellCommands';
import { WinpeDialog } from '@/lib/winpeDialog';
import { logService } from './logService';
import { useAppStore } from '@/store/useAppStore';
import { safeStorage } from '@/utils/safeStorage';
import { sanitizeForPowerShell } from '@/utils/security';

const isTauri = () => {
  return typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__ !== undefined;
};

const invoke = async <T = unknown>(cmd: string, args?: any): Promise<T> => {
  if (!isTauri()) {
    console.warn(`[Tauri Mock] invoke called for ${cmd}`, args);
    return Promise.resolve({} as T);
  }
  try {
    const { invoke: tauriInvoke } = await import('@tauri-apps/api/core');
    return await tauriInvoke<T>(cmd, args);
  } catch (e) {
    console.error('Tauri invoke error', e);
    throw e;
  }
};

let commandQueue: Promise<any> = Promise.resolve();

interface MockRestorePoint {
  SequenceNumber: number;
  Description: string;
  CreationTime: string;
  RestorePointType: number;
  EventType: number;
}

const getMockRestorePoints = (): MockRestorePoint[] => {
  if (typeof window === 'undefined') return [];
  const stored = safeStorage.getItem('mock_restore_points');
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  const defaults: MockRestorePoint[] = [
    {
      SequenceNumber: 1,
      Description: 'Windows Modules Installer (Pre-Partition Backup)',
      CreationTime: '2026-10-12 09:30:00',
      RestorePointType: 7,
      EventType: 100
    }
  ];
  safeStorage.setItem('mock_restore_points', JSON.stringify(defaults));
  return defaults;
};

const addMockRestorePoint = (description: string, restorePointType = 12): MockRestorePoint => {
  const existing = getMockRestorePoints();
  const nextSeq = existing.reduce((max, p) => Math.max(max, Number(p.SequenceNumber) || 0), 0) + 1;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const creationTime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const created: MockRestorePoint = {
    SequenceNumber: nextSeq,
    Description: description,
    CreationTime: creationTime,
    RestorePointType: restorePointType,
    EventType: 100
  };
  safeStorage.setItem('mock_restore_points', JSON.stringify([created, ...existing]));
  return created;
};

const getWebMockResponse = (action: string, script?: string): string => {
  const normAction = (action || '').toLowerCase();
  const normScript = (script || '').toLowerCase();

  if (normScript.includes('===bootstrap_data===') || normScript.includes('bootstrap_data')) {
    return [
      '===BOOTSTRAP_DATA===',
      'IS_PE=YES',
      'TARGET_DRIVE=D:',
      'EDITION=Enterprise',
      'VERSION=23H2',
      'CAPTION=Windows 11 Enterprise',
      'USER=OfflineWorker',
      'IS_ADMIN=YES',
      'BASE_DIR=D:\\AhBi_Simple_Parttion_Data',
      'WIN_DRIVES=C|Windows 10 Professional|21H2;D|Windows 11 Enterprise|23H2;E|Windows Server 2022 Datacenter|Active'
    ].join('\n');
  }

  if (normAction === 'disk-raw-scan') {
    return JSON.stringify([
      { driveIndex: 0, model: 'Samsung SSD 990 PRO 2TB (Direct IOCTL)', serial: 'S730NF0R987654', revision: '0B2QGXA7', busType: 'NVMe', sizeGb: 1907.7, temperature: 36, healthPercent: 99, reallocatedSectors: 0, pendingSectors: 0, isNvme: true, isSmartHealthy: true },
      { driveIndex: 1, model: 'SK hynix Platinum P41 1TB (Direct IOCTL)', serial: 'H8B401923456', revision: '51060A20', busType: 'NVMe', sizeGb: 953.8, temperature: 38, healthPercent: 100, reallocatedSectors: 0, pendingSectors: 0, isNvme: true, isSmartHealthy: true },
      { driveIndex: 2, model: 'Crucial MX500 1TB', serial: '2148E5912345', revision: 'M3CR043', busType: 'SATA', sizeGb: 931.5, temperature: 31, healthPercent: 97, reallocatedSectors: 0, pendingSectors: 0, isNvme: false, isSmartHealthy: true }
    ]);
  }

  if (normAction === 'vss-lite-list-volumes') {
    return JSON.stringify([
      { id: 1, devicePath: '\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy1', status: 'Active' },
      { id: 2, devicePath: '\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy2', status: 'Active' }
    ]);
  }

  if (normAction === 'get-vss-diagnostics' || normScript.includes('get-vss-diagnostics') || normScript.includes('$vssdiag = @{')) {
    return JSON.stringify({
      services: [
        { name: 'vss', displayName: 'Volume Shadow Copy', status: 'Running', startType: 'Manual' },
        { name: 'swprv', displayName: 'Microsoft Software Shadow Copy Provider', status: 'Running', startType: 'Manual' }
      ],
      storages: [
        { ForVolume: 'C:', OnVolume: 'C:', UsedSpace: '3.2 GB', AllocatedSpace: '5.0 GB', MaxSpace: 'UNBOUNDED' }
      ],
      writers: [
        { name: 'System Writer', state: 'Stable', lastError: 'No error', isFailed: false },
        { name: 'Registry Writer', state: 'Stable', lastError: 'No error', isFailed: false },
        { name: 'Shadow Copy Optimization Writer', state: 'Stable', lastError: 'No error', isFailed: false },
        { name: 'WMI Writer', state: 'Stable', lastError: 'No error', isFailed: false }
      ],
      shadowCount: 1,
      blockages: [],
      timestamp: new Date().toISOString()
    });
  }

  if (normAction === 'sys-restore-status' || normAction === 'repair-check-system-restore-status') {
    const isEnabled = safeStorage.getItem('ahbiyout_sr_enabled') !== 'false';
    return JSON.stringify({
      success: true,
      enabled: isEnabled,
      isProtectionEnabled: isEnabled,
      disableSR: isEnabled ? 0 : 1,
      policyDisableSR: 0,
      creationFrequency: 0,
      vssServiceState: 'Running',
      srServiceState: 'Running',
      swprvServiceState: 'Running',
      shadowStorageAllocated: true,
      drive: 'C:'
    });
  }

  if (normAction === 'sys-restore-enable' || normAction === 'repair-enable-system-restore' || normAction === 'sys-restore-reset' || normAction === 'repair-reset-system-restore') {
    safeStorage.setItem('ahbiyout_sr_enabled', 'true');
    return JSON.stringify({
      success: true,
      message: 'System Protection, VSS shadow storage and services enabled successfully.'
    });
  }

  if (normAction === 'sys-restore-disable') {
    safeStorage.setItem('ahbiyout_sr_enabled', 'false');
    return JSON.stringify({
      success: true,
      message: 'System Protection disabled.'
    });
  }

  if (normAction === 'sys-restore-create' || normAction === 'repair-create-custom-restore-point' || normAction === 'repair-create-restore-point') {
    safeStorage.setItem('ahbiyout_sr_enabled', 'true');
    let desc = 'AhBi_Simple_Parttion Restore Snapshot';
    try {
      if (script) {
        const p = JSON.parse(script);
        if (p.description) desc = p.description;
      }
    } catch {}
    const created = addMockRestorePoint(desc, 12);
    return JSON.stringify({
      success: true,
      sequenceNumber: created.SequenceNumber,
      description: created.Description,
      creationTime: created.CreationTime,
      restorePointType: created.RestorePointType,
      eventType: created.EventType,
      message: 'Restore point created in 0.04s via srclient.dll'
    });
  }

  if (normAction === 'sys-restore-list' || normAction === 'repair-fetch-restore-points' || normScript.includes('get-computerrestorepoint')) {
    return JSON.stringify(getMockRestorePoints());
  }

  if (normAction === 'sys-restore-delete') {
    return JSON.stringify({ success: true, message: 'Restore point removed' });
  }

  if (normScript.includes('get-safedisk') || normScript.includes('win32_diskdrive') || normScript.includes('get-disk ')) {
    return JSON.stringify({
      disks: [
        {
          Number: 0,
          FriendlyName: 'Samsung SSD 980 PRO 1TB',
          BusType: 'NVMe',
          MediaType: 'SSD',
          SerialNumber: 'S69ENF0R123456',
          Size: 1000204886016,
          PartitionStyle: 'GPT',
          HealthStatus: 'Healthy',
          OperationalStatus: 'Online',
          IsReadOnly: false,
          IsSystemDisk: true,
          temp: 34,
          smart: 'Healthy',
          partitions: [
            {
              DiskNumber: 0,
              PartitionNumber: 1,
              DriveLetter: null,
              Size: 104857600,
              Type: 'EFI',
              Offset: 1048576,
              IsBoot: true,
              IsSystem: true,
              IsReadOnly: false
            },
            {
              DiskNumber: 0,
              PartitionNumber: 2,
              DriveLetter: 'C',
              Size: 999000000000,
              Type: 'Basic',
              Offset: 105906176,
              IsBoot: false,
              IsSystem: true,
              IsReadOnly: false,
              volume: {
                DriveLetter: 'C',
                FileSystemLabel: 'OS',
                FileSystem: 'NTFS',
                Size: 999000000000,
                SizeRemaining: 450000000000,
                UsagePercent: 54.95,
                IsReadOnly: false
              }
            }
          ]
        }
      ],
      source: 'StorageAPI',
      timestamp: new Date().toISOString()
    });
  }

  if (normScript.includes('get-diskimage')) {
    return JSON.stringify([
      {
        ImagePath: 'C:\\ISO\\Windows11_Pro_23H2.iso',
        StorageType: 1,
        Attached: true,
        DriveLetter: 'G'
      }
    ]);
  }

  if (normScript.includes('temp_find') || normScript.includes('system32\\config\\software')) {
    return JSON.stringify([
      { Drive: 'C:', OS: 'Windows 11 Pro Enterprise', Path: 'C:\\Windows' }
    ]);
  }

  if (normAction === 'disk-fetch-data' || normAction === 'get-native-disk-info' || normScript.includes('get-native-disk-info')) {
    return JSON.stringify([
      { DeviceID: '\\\\.\\PhysicalDrive0', Model: 'Samsung SSD 980 PRO 1TB', Size: '1000204886016', MediaType: 'SSD', BusType: 'NVMe', HealthStatus: 'Healthy', Temperature: '38' }
    ]);
  }

  if (normAction === 'disk-fetch-wim-indices' || normScript.includes('get-wiminfo')) {
    return JSON.stringify([
      { Index: '1', Name: 'Windows 11 Pro', Description: 'Windows 11 Pro 64-bit Edition', Size: '15.4 GB' },
      { Index: '2', Name: 'Windows 11 Home', Description: 'Windows 11 Home 64-bit Edition', Size: '15.2 GB' }
    ]);
  }

  if (normAction === 'disk-check-safety' || normScript.includes('check-safety')) {
    return 'OK';
  }

  if (normAction === 'disk-imaging-op' || normAction === 'disk-run-external') {
    return '[Mock Storage Imaging] Operation completed successfully.\n[==========================100.0%==========================]\nThe operation completed successfully.';
  }

  if (normAction === 'repair-run-external') {
    return 'Action simulated successfully.';
  }

  if (normScript.includes('convertto-json') || normAction.includes('sync') || normAction.includes('fetch') || normAction.includes('get-')) {
    return '{"Mock":"Data"}';
  }

  return `[Mock Action Run] Action '${action}' completed successfully.\n(Mock response)`;
};

export const systemApi = {
  runPowerShell: async (script: string, actionName?: string): Promise<{ success: boolean; output?: string; error?: string }> => {
    return new Promise((resolve) => {
      commandQueue = commandQueue
        .then(async () => {
          try {
            const isLongRunning = actionName?.includes('WIM') || actionName?.includes('DISM') || actionName?.includes('CHKDSK') || actionName?.includes('imaging-op') || /dism(\.exe)?|chkdsk|\/capture-image|\/apply-image|\/export-image|compact\s+vdisk|repair-volume/i.test(script);
            const timeoutMs = isLongRunning ? 3600000 : 25000;

            let timer: NodeJS.Timeout | null = null;
            const timeoutPromise = new Promise<{ success: boolean; error: string }>((res) => {
              timer = setTimeout(() => {
                res({ success: false, error: `Command execution timed out after ${timeoutMs / 1000}s` });
              }, timeoutMs);
            });

            const executionPromise = systemApi._executePowerShell(script, actionName);
            const result = await Promise.race([executionPromise, timeoutPromise]);
            if (timer) clearTimeout(timer);
            return result;
          } catch (err: any) {
            return { success: false, error: err?.toString() || 'PowerShell execution error' };
          }
        })
        .catch(async (err) => {
          try {
            const isLongRunning = actionName?.includes('WIM') || actionName?.includes('DISM') || actionName?.includes('CHKDSK') || actionName?.includes('imaging-op') || /dism(\.exe)?|chkdsk|\/capture-image|\/apply-image|\/export-image|compact\s+vdisk|repair-volume/i.test(script);
            const timeoutMs = isLongRunning ? 3600000 : 25000;

            let timer: NodeJS.Timeout | null = null;
            const timeoutPromise = new Promise<{ success: boolean; error: string }>((res) => {
              timer = setTimeout(() => {
                res({ success: false, error: `Command execution timed out after ${timeoutMs / 1000}s` });
              }, timeoutMs);
            });

            const executionPromise = systemApi._executePowerShell(script, actionName);
            const result = await Promise.race([executionPromise, timeoutPromise]);
            if (timer) clearTimeout(timer);
            return result;
          } catch (innerErr: any) {
            return { success: false, error: innerErr?.toString() || err?.toString() };
          }
        })
        .then((result) => {
          resolve(result);
        });
    });
  },

  _executePowerShell: async (script: string, actionName?: string): Promise<{ success: boolean; output?: string; error?: string }> => {
    const startTime = Date.now();
    const logTitle = actionName || 'PowerShell Execution';

    if (isTauri()) {
      try {
        const result = await invoke<{ success: boolean; output?: string; error?: string }>('run_powershell', { script });
        const duration = Date.now() - startTime;
        if (result.success) {
          logService.cmd(`${logTitle} (Success, ${duration}ms)`, script, actionName);
        } else {
          logService.error(`${logTitle} Failed (${duration}ms)`, result.error || 'Unknown error');
        }
        return result;
      } catch (error: any) {
        logService.error(`${logTitle} Syntax/Invoke Error`, error.toString());
        return { success: false, error: error.toString() };
      }
    } else if (window.electron) {
      const result = await window.electron.runPowerShell(script);
      const duration = Date.now() - startTime;
      if (result.success) {
        logService.cmd(`${logTitle} (Success, ${duration}ms)`, script, actionName);
      } else {
        logService.error(`${logTitle} Failed (${duration}ms)`, result.error);
      }
      return result;
    }

    logService.info(`[Mock] ${logTitle}`, script);
    const mockOutput = getWebMockResponse(actionName || '', script);
    return { success: true, output: mockOutput };
  },

  runNativeCpp: async (action: string, payload?: any): Promise<{ success: boolean; output?: string; error?: string }> => {
    const startTime = Date.now();
    let processedPayload = payload;
    if (payload && typeof payload === 'object') {
      processedPayload = { ...payload };
      if (processedPayload.cmd && typeof processedPayload.cmd === 'object') {
        const cmdObj = processedPayload.cmd;
        processedPayload.ps = typeof cmdObj.ps === 'string' ? cmdObj.ps : (processedPayload.ps || '');
        processedPayload.cmd = typeof cmdObj.cmd === 'string' ? cmdObj.cmd : '';
      }
    }
    const payloadStr = processedPayload ? JSON.stringify(processedPayload) : '';
    const logTitle = `C++ Native Sidecar [${action}]`;

    const parseSidecarOutput = (result: any) => {
      if (result && typeof result.output === 'string') {
        const trimmed = result.output.trim();
        if (
          trimmed.startsWith('[C++ Native Bridge') ||
          trimmed.includes('IPC Delay:') ||
          trimmed.includes('Dispatch Latency:') ||
          trimmed.includes('Process Block:')
        ) {
          return {
            success: false,
            output: '',
            error: `C++ Sidecar binary is missing or simulated. Action '${action}' will failover to fallback engine.`
          };
        }
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object' && 'success' in parsed) {
              const outputVal = (parsed.output !== undefined && parsed.output !== null)
                ? (typeof parsed.output === 'string' ? parsed.output : JSON.stringify(parsed.output))
                : trimmed;
              return {
                success: parsed.success,
                output: outputVal,
                error: parsed.error || ''
              };
            }
          } catch {}
        }
      }
      return result;
    };

    if (isTauri()) {
      try {
        const result = await invoke<{ success: boolean; output?: string; error?: string }>('run_cpp_sidecar', { action, payloadJson: payloadStr });
        const duration = Date.now() - startTime;
        const processed = parseSidecarOutput(result);
        if (processed.success) {
          logService.cmd(`${logTitle} (Success, ${duration}ms)`, 'C++ native command dispatched successfully.');
        } else if (processed.error && (processed.error.includes('missing or simulated') || processed.error.includes('failover'))) {
          logService.warn(`${logTitle} Failover (${duration}ms)`, processed.error);
        } else {
          logService.error(`${logTitle} Failed (${duration}ms)`, processed.error || 'Unknown C++ Sidecar Error');
        }
        return processed;
      } catch (error: any) {
        logService.error(`${logTitle} Invoke Error`, error.toString());
        return { success: false, error: error.toString() };
      }
    } else if (window.electron && window.electron.runCppSidecar) {
      try {
        const result = await window.electron.runCppSidecar(action, processedPayload);
        const duration = Date.now() - startTime;
        const processed = parseSidecarOutput(result);
        if (processed.success) {
          logService.cmd(`${logTitle} (Success, ${duration}ms)`, 'C++ native command dispatched successfully.');
        } else if (processed.error && (processed.error.includes('missing or simulated') || processed.error.includes('failover'))) {
          logService.warn(`${logTitle} Failover (${duration}ms)`, processed.error);
        } else {
          logService.error(`${logTitle} Failed (${duration}ms)`, processed.error || 'Unknown error');
        }
        return processed;
      } catch (error: any) {
        logService.error(`${logTitle} Electron Invoke Error`, error.toString());
        return { success: false, error: error.toString() };
      }
    }

    const mockOutput = getWebMockResponse(action, payloadStr);
    logService.cmd(`${logTitle} (Success, 1ms)`, 'C++ native mockup runner dispatched.');
    return { success: true, output: mockOutput };
  },

  runAction: async (action: string, payload?: any): Promise<{ success: boolean; output?: string; error?: string }> => {
    return await systemApi.runNativeCpp(action, payload);
  },

  executeSystemAction: async (action: string, payload?: any): Promise<{ success: boolean; output?: string; error?: string }> => {
    if (!isTauri() && !window.electron) {
      if (action === 'repair-fetch-restore-points') {
        return { success: true, output: JSON.stringify(getMockRestorePoints()) };
      }
      if (action === 'repair-create-custom-restore-point' || action === 'repair-create-restore-point') {
        const desc = payload?.description || `AhBi_Simple_Parttion_Manual_${new Date().toISOString().replace(/[:.]/g, '-')}`;
        const created = addMockRestorePoint(desc, payload?.restorePointType || 12);
        return { success: true, output: JSON.stringify(created) };
      }
      if (action === 'repair-restore-to-point') {
        return { success: true, output: 'System restore simulated successfully to point #' + (payload?.sequenceNumber || '') };
      }
      if (action === 'repair-launch-rstrui') {
        return { success: true, output: 'Launched rstrui.exe' };
      }
    }

    const hasPs = useAppStore.getState().hasPowerShellEnv !== false;
    const engine = useAppStore.getState().executionEngine;
    if (engine === 'cpp' && !(payload && Array.isArray(payload.diskpartScripts) && !hasPs)) {
      try {
        const res = await systemApi.runNativeCpp(action, payload);
        if (res && res.success) {
          return res;
        }
        logService.warn(`[SystemAPI] Native C++ execution yielded non-success for [${action}]. Failing over to desktop runner...`);
      } catch (err: any) {
        logService.error(`[SystemAPI] Native C++ execution exception on [${action}]: ${err.toString()}. Failing over to desktop runner...`);
      }
    }

    if (!isTauri() && window.electron && window.electron.executeSystemAction) {
      try {
        const fallbackCmd = hasPs ? getPowerShellCommandForAction(action, payload) : '';
        const enrichedPayload = payload ? { ...payload } : {};
        if (fallbackCmd && !enrichedPayload.cmd) {
          enrichedPayload.cmd = { ps: fallbackCmd, cmd: '' };
        }
        const result = await window.electron.executeSystemAction(action, enrichedPayload);
        if (result && result.commandUsed) {
          logService.cmd(`[Electron Action] ${action}`, result.commandUsed);
        }
        return result;
      } catch (err: any) {
        return { success: false, error: err.toString() };
      }
    }

    // Tauri / fallback: execute DiskPart scripts directly when PowerShell is unavailable
    if (payload && Array.isArray(payload.diskpartScripts) && payload.diskpartScripts.length > 0 && !hasPs) {
      const outputs: string[] = [];
      for (const step of payload.diskpartScripts) {
        const dpCommands: string[] = Array.isArray(step) ? step : (Array.isArray(step?.commands) ? step.commands : []);
        if (dpCommands.length === 0) continue;
        const dpRes = await systemApi.runDiskpartScript(dpCommands);
        if (!dpRes?.success) {
          return { success: false, output: outputs.join('\n\n'), error: dpRes?.error || 'DiskPart step failed.' };
        }
        if (dpRes.output) outputs.push(dpRes.output);
      }
      return { success: true, output: outputs.join('\n\n') };
    }

    if (!hasPs) {
      const cmdOnly = payload?.cmd && typeof payload.cmd === 'object'
        ? payload.cmd.cmd
        : (typeof payload?.cmd === 'string' ? payload.cmd : '');
      if (cmdOnly) {
        return await systemApi.runCmd(cmdOnly);
      }
      return {
        success: false,
        error: `WinPE 환경에 PowerShell이 없으며 액션 '${action}'에 대한 CMD/DiskPart 대체 명령이 지정되지 않았습니다.`
      };
    }

    let cmd = getPowerShellCommandForAction(action, payload);
    if (cmd && typeof cmd !== 'string') {
      cmd = (cmd as any).ps || (cmd as any).cmd;
    }
    if (!cmd && payload && payload.cmd) {
      cmd = typeof payload.cmd === 'string' ? payload.cmd : (payload.cmd.ps || payload.cmd.cmd);
    }
    if (!cmd) {
      logService.warn(`[SystemAPI] No command generated for action: ${action}`, JSON.stringify(payload));
      return { success: false, error: `Internal Error: No command mapped for action ${action}` };
    }
    return await systemApi.runPowerShell(cmd, action);
  },

  getPath: async (name: string): Promise<string> => {
    if (isTauri()) {
      try {
        return await invoke<string>('get_path', { name });
      } catch {
        return `C:\\Program Files\\AhBi_Simple_Parttion\\${name}`;
      }
    } else if (window.electron) {
      return await window.electron.getPath(name);
    }
    return `C:\\Program Files\\AhBi_Simple_Parttion\\${name}`;
  },

  showOpenDialog: async (options: any): Promise<{ canceled: boolean; filePaths: string[] }> => {
    if (isTauri()) {
      try {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const selected = await open({
          directory: options.properties?.includes('openDirectory'),
          multiple: options.properties?.includes('multiSelections'),
          filters: options.filters?.map((f: any) => ({ name: f.name, extensions: f.extensions }))
        });
        if (selected === null) return { canceled: true, filePaths: [] };
        return { canceled: false, filePaths: Array.isArray(selected) ? selected : [selected] };
      } catch (error) {
        console.error(error);
        return { canceled: true, filePaths: [] };
      }
    } else if (window.electron && window.electron.showOpenDialog) {
      return await window.electron.showOpenDialog(options);
    }

    const res = await WinpeDialog.explorer({
      title: options.title,
      defaultPath: options.defaultPath,
      properties: options.properties,
      filters: options.filters,
      isSave: false
    });
    return { canceled: res.canceled, filePaths: res.filePaths || [] };
  },

  getRuntimeEnv: async () => {
    if (typeof window !== 'undefined' && window.electron?.getRuntimeEnv) {
      return await window.electron.getRuntimeEnv();
    }
    if (isTauri()) {
      try {
        const probeRes = await systemApi.runNativeCpp('env-probe');
        if (probeRes?.success && probeRes.output) {
          const parsed = JSON.parse(probeRes.output);
          const isWinPE = Boolean(parsed?.isWinPE);
          const isAdmin = parsed?.isAdmin !== undefined ? Boolean(parsed.isAdmin) : await systemApi.checkIsAdmin();
          const psCheck = await systemApi.runPowerShell('$PSVersionTable.PSVersion.Major');
          const hasPowerShell = Boolean(psCheck?.success);
          const tempDir = await systemApi.getPath('temp');
          return {
            isWinPE,
            isAdmin,
            hasPowerShell,
            hasCppSidecar: true,
            tempDir,
            isReadOnlyMedia: false,
            systemDrive: isWinPE ? 'X:' : 'C:',
            user: isWinPE ? 'SYSTEM' : 'User'
          };
        }
      } catch (e) {
        logService.warn('[SystemAPI] Tauri getRuntimeEnv probe fallback failed:', e);
      }
    }
    return null;
  },

  runDiskpartScript: async (commands: string[], options?: { label?: string; timeoutMs?: number }) => {
    if (typeof window !== 'undefined' && window.electron?.runDiskpartScript) {
      return await window.electron.runDiskpartScript(commands, options);
    }
    // Web/Tauri fallback
    const scriptBody = commands.join('\n');
    if (isTauri()) {
      return await systemApi.runNativeCpp('diskpart-exec', { script: scriptBody });
    }
    return { success: false, error: 'DiskPart runner is only available in Windows desktop mode.' };
  },

  getNativeDiskInfo: async (): Promise<{ success: boolean; data?: any; error?: string }> => {
    if (typeof window !== 'undefined' && window.electron && window.electron.getNativeDiskInfo) {
      return await window.electron.getNativeDiskInfo();
    }
    if (isTauri()) {
      const topology = await systemApi.nativeDiskRaw.scanTopology();
      if (topology && topology.success && topology.data) {
        return { success: true, data: topology.data };
      }
      return { success: false, error: topology?.error || 'Native IOCTL topology scan unavailable in Tauri mode.' };
    }
    return {
      success: true,
      data: {
        disks: [
          { Number: 0, FriendlyName: 'Samsung SSD 980 PRO 1TB', Size: 1000204886016, PartitionStyle: 'GPT', OperationalStatus: 'Online' }
        ],
        partitions: [
          { DiskNumber: 0, PartitionNumber: 1, Size: 104857600, Offset: 1048576, DriveLetter: null, Type: 'EFI System' },
          { DiskNumber: 0, PartitionNumber: 2, Size: 16777216, Offset: 105906176, DriveLetter: null, Type: 'Reserved' },
          { DiskNumber: 0, PartitionNumber: 3, Size: 999553531904, Offset: 122683392, DriveLetter: 'C', Type: 'Basic' },
          { DiskNumber: 0, PartitionNumber: 4, Size: 529530880, Offset: 999676215296, DriveLetter: null, Type: 'Recovery' }
        ],
        volumes: [
          { DriveLetter: 'C', FileSystem: 'NTFS', Size: 999553531904, SizeRemaining: 450000000000, HealthStatus: 'Healthy', OperationalStatus: 'OK' }
        ]
      }
    };
  },

  runCmd: async (cmd: string): Promise<{ success: boolean; output?: string; error?: string }> => {
    if (isTauri()) {
      try {
        return await invoke<{ success: boolean; output?: string; error?: string }>('run_cmd', { cmd });
      } catch (error: any) {
        return { success: false, error: error.toString() };
      }
    }
    if (window.electron && window.electron.runCmd) {
      return await window.electron.runCmd(cmd);
    }
    return { success: true, output: `Web Console CMD Execute Simulated: ${cmd}` };
  },

  showSaveDialog: async (options: any): Promise<{ canceled: boolean; filePath?: string }> => {
    if (isTauri()) {
      try {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const filePath = await save({
          filters: options.filters?.map((f: any) => ({ name: f.name, extensions: f.extensions }))
        });
        if (filePath === null) return { canceled: true };
        return { canceled: false, filePath };
      } catch (error) {
        console.error(error);
        return { canceled: true };
      }
    } else if (window.electron && window.electron.showSaveDialog) {
      return await window.electron.showSaveDialog(options);
    }

    const res = await WinpeDialog.explorer({
      title: options.title,
      defaultPath: options.defaultPath,
      properties: options.properties,
      filters: options.filters,
      isSave: true
    });
    return { canceled: res.canceled, filePath: res.filePath };
  },

  saveFile: async (data: { filename: string; content: string; folder?: string }): Promise<{ success: boolean; path?: string; error?: string }> => {
    if (isTauri()) {
      try {
        return await invoke<{ success: boolean; path?: string; error?: string }>('save_file', data);
      } catch (error: any) {
        return { success: false, error: error.toString() };
      }
    } else if (window.electron && window.electron.saveFile) {
      return await window.electron.saveFile(data);
    }
    return { success: false, error: 'Not implemented' };
  },

  quitApp: async () => {
    try {
      if (isTauri()) {
        try {
          await invoke('quit_app');
        } catch {
          const { getCurrentWindow } = await import('@tauri-apps/api/window');
          const appWindow = getCurrentWindow();
          await appWindow.close();
        }
      } else if (window.electron && typeof window.electron.quitApp === 'function') {
        window.electron.quitApp();
      } else if (typeof window !== 'undefined') {
        window.close();
      }
    } catch (err) {
      console.error('Failed to quit app:', err);
      if (typeof window !== 'undefined') window.close();
    }
  },

  cleanupAndQuit: async (baseDir: string) => {
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const appWindow = getCurrentWindow();
      await appWindow.close();
    } else if (window.electron && window.electron.cleanupAndQuit) {
      window.electron.cleanupAndQuit(baseDir);
    } else {
      console.log('[Mock] App cleanup and quit', baseDir);
    }
  },

  minimizeApp: async () => {
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().minimize();
    } else if (window.electron) {
      window.electron.minimizeApp();
    }
  },

  maximizeApp: async () => {
    if (isTauri()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().toggleMaximize();
    } else if (window.electron) {
      window.electron.maximizeApp();
    }
  },

  restartAsAdmin: async (): Promise<boolean> => {
    if (isTauri()) {
      let commandUnavailable = false;
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const res = await invoke<{ success: boolean; error?: string }>('restart_as_admin');
        if (res && res.success) return true;
        // User canceled UAC or elevation explicitly failed; do not trigger a second prompt
        return false;
      } catch (err) {
        commandUnavailable = true;
        console.warn('Tauri restart_as_admin command not available, falling back to powershell:', err);
      }
      if (commandUnavailable) {
        try {
          const exePath = await systemApi.getPath('exe');
          if (exePath && exePath !== '') {
            const psScript = `Start-Process -FilePath "${sanitizeForPowerShell(exePath)}" -Verb RunAs`;
            const psRes = await systemApi.runPowerShell(psScript, 'RESTART_AS_ADMIN');
            if (!psRes?.success) {
              return false;
            }
            const { getCurrentWindow } = await import('@tauri-apps/api/window');
            await getCurrentWindow().close();
            return true;
          }
        } catch (err) {
          console.error('Failed to restart as admin in Tauri:', err);
        }
      }
      return false;
    } else if (window.electron && window.electron.restartAsAdmin) {
      const res = await window.electron.restartAsAdmin();
      return res.success;
    }
    console.log('[Mock] Restart as admin requested');
    return true;
  },

  checkIsAdmin: async (): Promise<boolean> => {
    if (isTauri()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const adminRes = await invoke<boolean>('check_is_admin');
        if (typeof adminRes === 'boolean') return adminRes;
      } catch {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const res = await invoke<{ success: boolean; output?: string }>('run_powershell', {
            script: '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
          });
          if (res && res.output) {
            return res.output.trim().toLowerCase() === 'true';
          }
        } catch {}
      }
    } else if (window.electron && window.electron.checkIsAdmin) {
      try {
        return await window.electron.checkIsAdmin();
      } catch {
        return true;
      }
    }
    return true;
  },

  // =========================================================
  // Partition, Imaging, VSS, Boot & Restore Native Win32 APIs
  // =========================================================
  nativeDiskRaw: {
    scanDrives: async () => {
      const res = await systemApi.runNativeCpp('disk-raw-scan');
      if (res.success && res.output) {
        try {
          return JSON.parse(res.output);
        } catch {}
      }
      return [];
    },
    scanTopology: async () => {
      const res = await systemApi.runNativeCpp('disk-raw-topology');
      if (res.success && res.output) {
        try {
          const parsed = JSON.parse(res.output);
          if (parsed && Array.isArray(parsed.disks)) {
            return { success: true, data: parsed };
          }
        } catch (err: any) {
          return { success: false, error: err?.message || 'Invalid IOCTL topology JSON' };
        }
      }
      return { success: false, error: res.error || 'C++ sidecar topology scan unavailable' };
    },
    querySmart: async (driveIndex = 0) => {
      return await systemApi.runNativeCpp('disk-raw-smart', { driveIndex });
    }
  },

  nativeVssLite: {
    copyLockedFile: async (source: string, dest: string) => {
      return await systemApi.runNativeCpp('vss-lite-copy-locked', { source, dest });
    },
    dumpSystemHives: async (destDir: string) => {
      return await systemApi.runNativeCpp('vss-lite-dump-hives', { destDir });
    },
    listShadowVolumes: async () => {
      const res = await systemApi.runNativeCpp('vss-lite-list-volumes');
      if (res.success && res.output) {
        try {
          return JSON.parse(res.output);
        } catch {}
      }
      return [];
    }
  },

  nativeBcdBoot: {
    queryBootMode: async () => {
      const res = await systemApi.runNativeCpp('bcd-boot-query');
      if (res.success && res.output) {
        try {
          return JSON.parse(res.output);
        } catch {}
      }
      return {
        success: false,
        isUefi: false,
        hasEsp: false,
        mountedLetter: '',
        isBcdValid: false,
        error: res.error || 'Native BCD boot query failed.'
      };
    },
    mountEsp: async () => {
      return await systemApi.runNativeCpp('bcd-esp-mount');
    },
    unmountEsp: async (letter: string) => {
      return await systemApi.runNativeCpp('bcd-esp-unmount', { letter });
    },
    repairBcd: async (windowsDir = 'C:\\Windows') => {
      return await systemApi.runNativeCpp('bcd-boot-repair', { windowsDir });
    }
  },

  nativeFileUnlock: {
    scanLockingProcesses: async (path: string) => {
      const res = await systemApi.runNativeCpp('file-unlock-scan', { path });
      if (res.success && res.output) {
        try {
          return JSON.parse(res.output);
        } catch {}
      }
      return [];
    },
    unlockPath: async (path: string) => {
      return await systemApi.runNativeCpp('file-unlock-close', { path });
    },
    killLockingProcesses: async (path: string) => {
      return await systemApi.runNativeCpp('file-unlock-kill', { path });
    }
  },

  nativeSysRestore: {
    createRestorePoint: async (description?: string) => {
      const desc = description || `AhBi_Simple_Parttion_Manual_${Date.now()}`;
      if (!isTauri() && !window.electron) {
        const created = addMockRestorePoint(desc, 12);
        return { success: true, output: JSON.stringify(created) };
      }
      return await systemApi.runNativeCpp('sys-restore-create', { description: desc });
    },
    enableProtection: async (drive: string = 'C:\\') => {
      return await systemApi.runNativeCpp('sys-restore-enable', { drive });
    },
    resetAndEnableProtection: async (drive: string = 'C:\\') => {
      return await systemApi.runNativeCpp('sys-restore-reset', { drive });
    },
    disableProtection: async (drive: string = 'C:\\') => {
      return await systemApi.runNativeCpp('sys-restore-disable', { drive });
    },
    getStatus: async (drive: string = 'C:\\') => {
      const res = await systemApi.runNativeCpp('sys-restore-status', { drive });
      if (res.success && res.output) {
        try {
          return JSON.parse(res.output);
        } catch {}
      }
      return {
        success: false,
        isProtectionEnabled: false,
        disableSR: -1,
        creationFrequency: -1,
        vssServiceState: 'Unknown',
        srServiceState: 'Unknown',
        drive,
        error: res.error || 'Native System Restore status query failed.'
      };
    },
    listPoints: async () => {
      const res = await systemApi.runNativeCpp('sys-restore-list');
      if (res.success && res.output) {
        try {
          return JSON.parse(res.output);
        } catch {}
      }
      return [];
    },
    deletePoint: async (sequenceNumber: number) => {
      return await systemApi.runNativeCpp('sys-restore-delete', { sequenceNumber });
    }
  }
};
