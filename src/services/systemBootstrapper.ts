import { systemApi } from '@/services/systemApi';
import { useAppStore } from '@/store/useAppStore';

export interface WinpeDriveInfo {
  drive: string;
  name: string;
  version: string;
}

export interface SystemBootstrapData {
  hasPowerShell: boolean;
  hasCppSidecar: boolean;
  isWinPE: boolean;
  isReadOnlyMedia: boolean;
  targetDrive: string;
  editionId: string;
  displayVersion: string;
  caption: string;
  user: string;
  isAdmin: boolean;
  basePath: string;
  winDrives?: WinpeDriveInfo[];
}

let cachedBootstrap: SystemBootstrapData | null = null;
let bootstrapPromise: Promise<SystemBootstrapData> | null = null;

function syncRuntimeToStore(data: SystemBootstrapData) {
  try {
    const store = useAppStore.getState();
    store.setIsWinPE(data.isWinPE);
    store.setHasPowerShellEnv(data.hasPowerShell);
    store.setHasCppSidecar(data.hasCppSidecar);
    store.setIsReadOnlyMedia(data.isReadOnlyMedia);
    store.setIsAdmin(data.isAdmin);
    if (data.winDrives && data.winDrives.length > 0) {
      store.setDetectedDrives(data.winDrives);
    }
  } catch {}
}

export const bootstrapSystemEnv = async (forceRefresh = false): Promise<SystemBootstrapData> => {
  if (!forceRefresh && cachedBootstrap) return cachedBootstrap;
  if (!forceRefresh && bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    const data: SystemBootstrapData = {
      hasPowerShell: false,
      hasCppSidecar: false,
      isWinPE: false,
      isReadOnlyMedia: false,
      targetDrive: 'C:',
      editionId: 'Professional',
      displayVersion: 'Unknown',
      caption: 'Windows 10/11',
      user: 'User',
      isAdmin: true,
      basePath: 'C:\\AhBi_Simple_Parttion'
    };

    const isElectron = typeof window !== 'undefined' && Boolean(window.electron);
    const isTauri = typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__);
    const isDesktop = isElectron || isTauri;

    // 1. Desktop Fast-Path (Electron / Tauri): PowerShell 없이 즉시 환경 판별 (최소 WinPE 타임아웃 제로)
    if (isDesktop && systemApi?.getRuntimeEnv) {
      try {
        const env = await systemApi.getRuntimeEnv();
        if (env) {
          data.isWinPE = Boolean(env.isWinPE);
          data.isAdmin = Boolean(env.isAdmin);
          data.hasPowerShell = Boolean(env.hasPowerShell);
          data.hasCppSidecar = Boolean(env.hasCppSidecar);
          data.isReadOnlyMedia = Boolean(env.isReadOnlyMedia);
          data.user = env.user || (env.isWinPE ? 'SYSTEM' : 'User');
          data.basePath = env.tempDir || (env.isWinPE ? 'X:\\Windows\\Temp\\AhBi_Simple_Parttion' : 'C:\\AhBi_Simple_Parttion');
          if (Array.isArray((env as any).winDrives) && (env as any).winDrives.length > 0) {
            data.winDrives = (env as any).winDrives;
            data.targetDrive = `${(env as any).winDrives[0].drive}:`;
          }
          if (data.isWinPE) {
            data.caption = 'Windows PE (Rescue)';
            data.editionId = 'WinPE';
            data.displayVersion = 'PE';
          }
        }
      } catch (e) {
        console.warn('[Bootstrap] Desktop getRuntimeEnv failed:', e);
      }
    }

    // 2. PowerShell이 있을 때만 추가 OS 에디션/버전 보강 (없는 최소 WinPE에서는 즉시 건너뜀)
    if (!isDesktop || data.hasPowerShell) {
      try {
        const psScript = `
          $ErrorActionPreference = "SilentlyContinue"
          $out = @{}
          $miniNt = Test-Path "HKLM:\\System\\CurrentControlSet\\Control\\MiniNT"
          $peBmp = Test-Path "X:\\Windows\\System32\\winpe.bmp"
          $reg = Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" -ErrorAction SilentlyContinue
          $osCaption = if ($reg -and $reg.ProductName) { $reg.ProductName } else { "Windows 10/11" }
          $curBuild = if ($reg -and $reg.CurrentBuild) { [int]$reg.CurrentBuild } elseif ($reg -and $reg.CurrentBuildNumber) { [int]$reg.CurrentBuildNumber } else { 0 }
          if ($curBuild -ge 22000 -and $osCaption -match "Windows 10") {
            $osCaption = $osCaption -replace "Windows 10", "Windows 11"
          }
          $isPE = ($miniNt -or $peBmp -or ($osCaption -match "PE"))
          $out.IsPE = if ($isPE) { "YES" } else { "NO" }
          $out.EditionID = if ($reg -and $reg.EditionID) { $reg.EditionID } else { "Professional" }
          $out.DisplayVersion = if ($reg -and $reg.DisplayVersion) { $reg.DisplayVersion } elseif ($reg -and $reg.ReleaseId) { $reg.ReleaseId } else { "Unknown" }
          $out.Caption = $osCaption
          $out.User = $env:USERNAME

          $target = "C:"
          $drivesList = @()
          try {
            $allDrives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.Name -ne 'X:\\' }
            foreach ($disk in $allDrives) {
              $dl = $disk.Name.Substring(0, 2)
              if (Test-Path "$dl\\Windows\\System32\\ntoskrnl.exe") {
                $driveLetter = $dl.Substring(0, 1)
                $vInfo = (Get-Item "$dl\\Windows\\System32\\ntoskrnl.exe").VersionInfo
                $osName = "Windows"
                $kBuild = [int]$vInfo.ProductBuildPart
                if ($kBuild -ge 22000) { $osName = "Windows 11" }
                elseif ($kBuild -ge 10240) { $osName = "Windows 10" }
                elseif ($kBuild -ge 9600) { $osName = "Windows 8.1" }
                $drivesList += "$driveLetter|$osName|$($vInfo.ProductVersion)"
              }
            }
          } catch {}

          $drStr = $drivesList -join ";"
          if (!$drStr) {
            $drStr = "C|Windows 10/11|Active"
            $target = "C:"
          } else {
            $target = "$($drivesList[0].Split('|')[0]):"
          }
          $docPath = [Environment]::GetFolderPath('MyDocuments')
          if (!$docPath) { $docPath = "$env:USERPROFILE\\Documents" }
          $base = if ($isPE) { "X:\\Windows\\Temp\\AhBi_Simple_Parttion" } else { "$docPath\\AhBi_Simple_Parttion" }

          Write-Output "===BOOTSTRAP_DATA==="
          Write-Output "IS_PE=$($out.IsPE)"
          Write-Output "TARGET_DRIVE=$target"
          Write-Output "EDITION=$($out.EditionID)"
          Write-Output "VERSION=$($out.DisplayVersion)"
          Write-Output "CAPTION=$($out.Caption)"
          Write-Output "USER=$($out.User)"
          Write-Output "IS_ADMIN=$(if ($isPE) { 'YES' } else { 'CHECK' })"
          Write-Output "BASE_DIR=$base"
          Write-Output "WIN_DRIVES=$drStr"
        `.trim();

        const bootstrapTimeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 10000));
        const result = await Promise.race([systemApi.runPowerShell(psScript).catch(() => null), bootstrapTimeout]);

        if (result && (result as any).success && (result as any).output?.includes('===BOOTSTRAP_DATA===')) {
          data.hasPowerShell = true;
          const lines = (result as any).output.split(/\r?\n/);
          for (const line of lines) {
            const t = line.trim();
            if (t.startsWith('IS_PE=')) data.isWinPE = t.split('=')[1] === 'YES';
            if (t.startsWith('TARGET_DRIVE=')) data.targetDrive = t.split('=')[1] || data.targetDrive;
            if (t.startsWith('EDITION=')) data.editionId = t.split('=')[1] || data.editionId;
            if (t.startsWith('VERSION=')) data.displayVersion = t.split('=')[1] || data.displayVersion;
            if (t.startsWith('CAPTION=')) data.caption = t.split('=')[1] || data.caption;
            if (t.startsWith('USER=')) data.user = t.split('=')[1] || data.user;
            if (t.startsWith('IS_ADMIN=')) {
              const v = t.split('=')[1];
              if (v === 'YES') data.isAdmin = true;
              else if (v === 'NO') data.isAdmin = false;
            }
            if (t.startsWith('BASE_DIR=') && !data.isWinPE) {
              data.basePath = t.split('=').slice(1).join('=');
            }
            if (t.startsWith('WIN_DRIVES=')) {
              const drStr = t.split('=')[1] || '';
              if (drStr) {
                const list: WinpeDriveInfo[] = [];
                for (const part of drStr.split(';')) {
                  if (!part) continue;
                  const [drive, name, version] = part.split('|');
                  if (drive) list.push({ drive, name: name || 'Windows', version: version || 'Active' });
                }
                if (list.length > 0) data.winDrives = list;
              }
            }
          }
        }
      } catch (e) {
        console.warn('[Bootstrap] PowerShell enrichment skipped:', e);
      }
    } else if (isDesktop && !data.hasPowerShell) {
      // 3. PowerShell 없는 최소 WinPE CMD 폴백 (Electron & Tauri 공용)
      try {
        const cmdScript =
          'reg query "HKLM\\System\\CurrentControlSet\\Control\\MiniNT" >nul 2>&1 && echo IS_PE=YES || echo IS_PE=NO & ' +
          'reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v EditionID 2>nul & ' +
          'reg query "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion" /v DisplayVersion 2>nul';
        const cmdResult = await systemApi.runCmd(cmdScript).catch(() => ({ success: false, output: '' }));
        if (cmdResult.output) {
          const out = cmdResult.output;
          if (/IS_PE=YES/i.test(out)) data.isWinPE = true;
          const edMatch = out.match(/EditionID\s+REG_SZ\s+(\S+)/i);
          if (edMatch) data.editionId = edMatch[1];
          const verMatch = out.match(/DisplayVersion\s+REG_SZ\s+(\S+)/i);
          if (verMatch) data.displayVersion = verMatch[1];
        }
      } catch {}
    }

    if (!data.winDrives || data.winDrives.length === 0) {
      data.winDrives = [{ drive: 'C', name: 'Windows 10/11', version: 'Active' }];
    }

    // Direct admin double-check (Electron uses token/WinPE-safe check)
    try {
      const nativeAdmin = await systemApi.checkIsAdmin();
      if (typeof nativeAdmin === 'boolean') {
        data.isAdmin = nativeAdmin;
      }
    } catch {}

    // WinPE에서는 어떤 경우에도 램디스크(X:) 임시 경로만 사용 (대상 OS 드라이브 오염 방지)
    if (data.isWinPE && !data.basePath.toUpperCase().startsWith('X:')) {
      data.basePath = 'X:\\Windows\\Temp\\AhBi_Simple_Parttion';
    }

    syncRuntimeToStore(data);
    cachedBootstrap = data;
    return data;
  })();

  return bootstrapPromise;
};
