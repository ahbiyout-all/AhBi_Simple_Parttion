const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');

// WinPE 호환성을 위한 필수 플래그 설정 (Sandbox 비활성화, GPU 가속/오디오/WebGL 비활성화)
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('disable-gpu-rasterization');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('disable-audio');
app.commandLine.appendSwitch('disable-audio-output');
app.commandLine.appendSwitch('disable-d3d11');
app.commandLine.appendSwitch('disable-webgl');
app.commandLine.appendSwitch('disable-accelerated-2d-canvas');
app.commandLine.appendSwitch('disable-accelerated-video-decode');
app.commandLine.appendSwitch('no-zygote');

app.disableHardwareAcceleration();

const isDev = !app.isPackaged;
let appPath = process.cwd();
try {
  appPath = process.env.PORTABLE_EXECUTABLE_DIR || (isDev ? process.cwd() : path.dirname(app.getPath('exe')));
} catch (e) {
  console.error('Failed to get appPath:', e);
}

// ---------- Runtime & WinPE Safety Probes ----------
function isDirWritable(dir) {
  if (!dir) return false;
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const probe = path.join(dir, `.ahbi_probe_${process.pid}_${Date.now()}.tmp`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

let cachedIsWinPE = null;
function detectIsWinPE() {
  if (cachedIsWinPE !== null) return cachedIsWinPE;
  if (process.platform !== 'win32') {
    cachedIsWinPE = false;
    return false;
  }
  try {
    if (fs.existsSync('X:\\Windows\\System32\\winpe.bmp')) {
      cachedIsWinPE = true;
      return true;
    }
    const sysDrive = (process.env.SystemDrive || '').toUpperCase();
    if (sysDrive === 'X:' && fs.existsSync('X:\\Windows\\System32')) {
      cachedIsWinPE = true;
      return true;
    }
    try {
      execSync('reg query "HKLM\\System\\CurrentControlSet\\Control\\MiniNT"', {
        stdio: 'ignore',
        windowsHide: true
      });
      cachedIsWinPE = true;
      return true;
    } catch {}
  } catch {}
  cachedIsWinPE = false;
  return false;
}

function getTempPath() {
  const isPE = detectIsWinPE();
  const candidates = [];

  if (isPE) {
    // WinPE에서는 대상 OS 드라이브나 읽기 전용 USB/ISO를 건드리지 않고 램디스크(X:)를 최우선 사용
    candidates.push(
      'X:\\Windows\\Temp\\AhBi_Simple_Parttion',
      'X:\\Temp\\AhBi_Simple_Parttion',
      'B:\\Temp\\AhBi_Simple_Parttion'
    );
  }

  try {
    const sysTemp = app.getPath('temp');
    if (sysTemp) candidates.push(path.join(sysTemp, 'AhBi_Simple_Parttion'));
  } catch {}

  try {
    const osTmp = os.tmpdir();
    if (osTmp) candidates.push(path.join(osTmp, 'AhBi_Simple_Parttion'));
  } catch {}

  if (!isPE) {
    candidates.push('C:\\Windows\\Temp\\AhBi_Simple_Parttion');
  }

  for (const dir of candidates) {
    if (isDirWritable(dir)) return dir;
  }
  return null;
}

const writableTempDir = getTempPath();
const isReadOnlyMedia = !isDirWritable(appPath);

// 오류 로그는 쓰기 가능한 램디스크/임시 경로에만 기록 (읽기 전용 매체에서 절대 크래시하지 않음)
const inMemoryErrorLog = [];
function writeErrorLog(line) {
  const entry = `${new Date().toISOString()} - ${line}`;
  inMemoryErrorLog.push(entry);
  if (inMemoryErrorLog.length > 200) inMemoryErrorLog.shift();
  const targetDir = writableTempDir || (!isReadOnlyMedia ? appPath : null);
  if (!targetDir) return;
  try {
    const logPath = path.join(targetDir, 'ahbi_simple_parttion_error.log');
    fs.appendFileSync(logPath, `${entry}\n`, 'utf8');
  } catch {}
}

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  writeErrorLog(`Uncaught Exception: ${error.stack || error.message}`);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
  writeErrorLog(`Unhandled Rejection: ${reason}`);
});

writeErrorLog(`AhBi_Simple_Parttion Starting... (WinPE=${detectIsWinPE()}, ReadOnlyMedia=${isReadOnlyMedia}, TempDir=${writableTempDir || 'MEMORY_ONLY'})`);

function findPowerShellPath() {
  if (process.platform !== 'win32') return null;
  const paths = [
    'X:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'X:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe'
  ];
  const winDir = process.env.WINDIR || process.env.SystemRoot;
  if (winDir) {
    paths.unshift(path.join(winDir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  }
  for (const p of paths) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  try {
    execSync('where powershell.exe', { stdio: 'ignore', windowsHide: true });
    return 'powershell.exe';
  } catch {
    return null;
  }
}

let cachedPsPath = undefined;
function getPowerShellPath() {
  if (cachedPsPath === undefined) {
    cachedPsPath = findPowerShellPath();
  }
  return cachedPsPath;
}

function findCppSidecarPath() {
  const exePaths = [
    path.join(appPath, 'ahbiyout_core.exe'),
    path.join(appPath, 'bin', 'ahbiyout_core.exe'),
    path.join(process.resourcesPath || '', 'bin', 'ahbiyout_core.exe'),
    path.join(process.resourcesPath || '', 'ahbiyout_core.exe'),
    path.join(__dirname, 'ahbiyout_core.exe'),
    path.join(__dirname, 'bin', 'ahbiyout_core.exe')
  ];
  for (const p of exePaths) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

function checkIsAdminSync() {
  if (process.platform !== 'win32') return true;
  // WinPE는 항상 SYSTEM/관리자 권한으로 동작하며 net session 서비스가 꺼져 있을 수 있음
  if (detectIsWinPE()) return true;
  try {
    execSync('net session', { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    // Server 서비스 비활성 시 fltmc로 2차 판별
    try {
      execSync('fltmc', { stdio: 'ignore', windowsHide: true });
      return true;
    } catch {
      return false;
    }
  }
}

function scanOfflineWindowsDrivesSync() {
  if (process.platform !== 'win32') return [];
  const found = [];
  const letters = 'CDEFGHIJKLMNOPQRSTUVWYZ'.split('');
  for (const letter of letters) {
    try {
      const kernelPath = `${letter}:\\Windows\\System32\\ntoskrnl.exe`;
      if (fs.existsSync(kernelPath)) {
        found.push({
          drive: letter,
          name: 'Windows OS',
          version: 'Detected'
        });
      }
    } catch {}
  }
  return found;
}

function decodeProcessBuffer(buf) {
  if (!buf || buf.length === 0) return '';
  // UTF-16LE BOM or embedded null bytes
  if ((buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) || buf.includes(0x00)) {
    return buf.toString('utf16le').replace(/^\uFEFF/, '');
  }
  // Try UTF-8 first; if replacement characters appear excessively, fallback to Windows CP949/EUC-KR via TextDecoder if available
  const utf8Text = buf.toString('utf8').replace(/^\uFEFF/, '');
  if (utf8Text.includes('\uFFFD')) {
    try {
      const decoder = new TextDecoder('euc-kr');
      return decoder.decode(buf).replace(/^\uFEFF/, '');
    } catch {}
  }
  return utf8Text;
}

function getStartupQueryParams() {
  const query = { app: 'disk', tab: 'disk', mode: 'standalone' };
  for (const arg of process.argv) {
    if (arg.startsWith('--app=') || arg.startsWith('--module=')) {
      query.app = arg.split('=')[1] || 'disk';
    } else if (arg.startsWith('--tab=')) {
      query.tab = arg.split('=')[1] || 'disk';
    }
  }
  return query;
}

function getModuleWindowSettings() {
  return {
    title: 'AhBi_Simple_Parttion - Disk & Partition Manager',
    width: 1280,
    height: 860
  };
}

let win;

function createWindow() {
  const { screen } = require('electron');
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

  const startupQuery = getStartupQueryParams();
  const modSettings = getModuleWindowSettings(startupQuery);

  const appWidth = Math.min(modSettings.width, screenWidth);
  const appHeight = Math.min(modSettings.height, screenHeight);
  const minW = Math.min(800, screenWidth);
  const minH = Math.min(600, screenHeight);

  win = new BrowserWindow({
    width: appWidth,
    height: appHeight,
    minWidth: minW,
    minHeight: minH,
    title: modSettings.title,
    titleBarStyle: 'hidden',
    backgroundColor: '#0f172a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedHttpsUrl(url, ALLOWED_EXTERNAL_HOSTS)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  if (screenWidth <= 1024 || screenHeight <= 768) {
    win.maximize();
  }

  const loadLocalDist = () => {
    const indexPath = path.join(__dirname, 'dist/index.html');
    const loadOptions = Object.keys(startupQuery).length > 0 ? { query: startupQuery } : undefined;
    if (fs.existsSync(indexPath)) {
      win.loadFile(indexPath, loadOptions);
    } else {
      const rootIndex = path.join(__dirname, 'index.html');
      if (fs.existsSync(rootIndex)) {
        win.loadFile(rootIndex, loadOptions);
      }
    }
  };

  if (isDev) {
    const net = require('net');
    const devPort = parseInt(process.env.VITE_PORT || process.env.PORT || '3000', 10);

    win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
      if (validatedURL.startsWith(`http://localhost:${devPort}`)) {
        loadLocalDist();
      }
    });

    const checkPort = (port) =>
      new Promise((resolve) => {
        const socket = new net.Socket();
        socket.setTimeout(250);
        socket.once('connect', () => {
          socket.destroy();
          resolve(true);
        });
        socket.once('error', () => {
          socket.destroy();
          resolve(false);
        });
        socket.once('timeout', () => {
          socket.destroy();
          resolve(false);
        });
        socket.connect(port, '127.0.0.1');
      });

    checkPort(devPort).then((isAlive) => {
      if (isAlive) {
        const urlObj = new URL(`http://localhost:${devPort}`);
        for (const [k, v] of Object.entries(startupQuery)) {
          urlObj.searchParams.set(k, v);
        }
        win.loadURL(urlObj.toString());
        win.webContents.openDevTools();
      } else {
        loadLocalDist();
      }
    });
  } else {
    loadLocalDist();
  }
}

// Windows 일반 환경에서만 UAC 자동 상승 (WinPE·PowerShell 없는 환경에서는 절대 재실행 루프 금지)
function ensureAdministratorPrivileges() {
  if (process.platform !== 'win32') return true;
  if (detectIsWinPE()) return true;
  if (process.argv.includes('--no-elevate') || process.argv.includes('--elevated')) return true;

  if (checkIsAdminSync()) return true;

  const psPath = getPowerShellPath();
  if (!psPath) {
    writeErrorLog('Standard user detected but PowerShell unavailable for UAC relaunch. Continuing.');
    return true;
  }

  try {
    const exePath = process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe');
    const escapedExe = exePath.replace(/'/g, "''");
    const forwardArgs = process.argv.slice(1).filter((a) => a !== '--elevated');
    forwardArgs.push('--elevated');
    const argList = forwardArgs.map((a) => `'${a.replace(/'/g, "''")}'`).join(', ');
    const psCommand = `Start-Process -FilePath '${escapedExe}' -ArgumentList @(${argList}) -Verb RunAs`;

    const child = spawn(psPath, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psCommand], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();

    setTimeout(() => {
      app.quit();
      process.exit(0);
    }, 400);
    return false;
  } catch (err) {
    writeErrorLog(`Auto-elevation skipped: ${err.message}`);
    return true;
  }
}

app.whenReady().then(() => {
  if (!ensureAdministratorPrivileges()) return;
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  if (process.env.API_KEY) delete process.env.API_KEY;
});

app.on('render-process-gone', (event, webContents, details) => {
  writeErrorLog(`Render process gone: ${details.reason} (exit code: ${details.exitCode})`);
});

app.on('child-process-gone', (event, details) => {
  writeErrorLog(`Child process gone: ${details.reason} (name: ${details.name})`);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- DiskPart Safe Temporary Script Runner ----------
function getDiskpartPath() {
  const winDir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  const candidates = [
    'X:\\Windows\\System32\\diskpart.exe',
    path.join(winDir, 'System32', 'diskpart.exe'),
    'diskpart.exe'
  ];
  for (const p of candidates) {
    if (p === 'diskpart.exe') return p;
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return 'diskpart.exe';
}

function hasDiskpartError(output) {
  if (!output) return false;
  const errorPatterns = [
    /diskpart has encountered an error/i,
    /virtual disk service error/i,
    /the arguments specified for this command are not valid/i,
    /the disk you specified is not valid/i,
    /the partition you specified is not valid/i,
    /there is no (disk|partition|volume) selected/i,
    /access is denied/i,
    /diskpart에서 오류가 발생/i,
    /가상 디스크 서비스 오류/i,
    /지정한 (디스크|파티션|볼륨)이 올바르지 않습니다/i,
    /선택한 (디스크|파티션|볼륨)이 없습니다/i,
    /이 명령에 지정한 인수가 올바르지 않습니다/i,
    /액세스가 거부되었습니다/i,
    /사용할 수 있는 공간이 충분하지 않습니다/i
  ];
  return errorPatterns.some((rx) => rx.test(output));
}

function sanitizeDiskpartCommands(commands) {
  if (!Array.isArray(commands)) return [];
  return commands
    .map((line) => String(line ?? '').replace(/[\r\n\0]+/g, ' ').trim())
    .filter((line) => line.length > 0 && line.length <= 512);
}

function executeDiskpartScript(commands, options = {}) {
  return new Promise((resolve) => {
    const cleanLines = sanitizeDiskpartCommands(commands);
    if (cleanLines.length === 0) {
      resolve({ success: false, error: 'Empty DiskPart command script.' });
      return;
    }

    const tempDir = getTempPath();
    if (!tempDir) {
      resolve({
        success: false,
        error: '쓰기 가능한 임시 디렉터리(RAM 디스크 또는 TEMP)를 찾을 수 없어 DiskPart 스크립트를 실행할 수 없습니다.'
      });
      return;
    }

    const tmpFile = path.join(tempDir, `ahbi_dp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.txt`);
    const scriptText = `${cleanLines.join('\r\n')}\r\nexit\r\n`;

    try {
      // UTF-16LE + BOM 기록 (diskpart /s 는 UTF-16LE BOM 환경에서 한글 볼륨 라벨을 정확히 처리)
      const utf16Bom = Buffer.from([0xFF, 0xFE]);
      const utf16Body = Buffer.from(scriptText, 'utf16le');
      fs.writeFileSync(tmpFile, Buffer.concat([utf16Bom, utf16Body]));
    } catch (err) {
      resolve({ success: false, error: `DiskPart 임시 스크립트 생성 실패: ${err.message}` });
      return;
    }

    const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : 120000;
    let settled = false;
    let proc;

    const cleanup = () => {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {}
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        proc?.kill();
      } catch {}
      finish({ success: false, error: `DiskPart execution timed out (${timeoutMs / 1000}s).` });
    }, timeoutMs);

    try {
      proc = spawn(getDiskpartPath(), ['/s', tmpFile], {
        cwd: tempDir,
        windowsHide: true
      });
    } catch (err) {
      finish({ success: false, error: `Failed to spawn diskpart: ${err.message}` });
      return;
    }

    const stdoutChunks = [];
    const stderrChunks = [];
    proc.stdout.on('data', (d) => stdoutChunks.push(d));
    proc.stderr.on('data', (d) => stderrChunks.push(d));

    proc.on('close', (code) => {
      const stdout = decodeProcessBuffer(Buffer.concat(stdoutChunks)).trim();
      const stderr = decodeProcessBuffer(Buffer.concat(stderrChunks)).trim();
      const logicalError = hasDiskpartError(stdout) || hasDiskpartError(stderr);
      const ok = code === 0 && !logicalError;
      finish({
        success: ok,
        output: stdout,
        error: ok ? '' : stderr || stdout || `DiskPart exited with code ${code}`,
        exitCode: code
      });
    });

    proc.on('error', (err) => {
      finish({ success: false, error: `DiskPart error: ${err.message}` });
    });
  });
}

function parseSizeToBytes(numStr, unitStr) {
  const num = parseFloat(String(numStr || '0').replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  const unit = String(unitStr || 'B').toUpperCase();
  if (unit === 'TB') return Math.round(num * 1024 ** 4);
  if (unit === 'GB') return Math.round(num * 1024 ** 3);
  if (unit === 'MB') return Math.round(num * 1024 ** 2);
  if (unit === 'KB') return Math.round(num * 1024);
  return Math.round(num);
}

// WMIC-free, locale-tolerant (EN/KO) DiskPart topology parser
async function collectDiskInfoViaDiskpart() {
  const listRes = await executeDiskpartScript(['list disk', 'list volume'], { timeoutMs: 30000 });
  if (!listRes.success && !listRes.output) {
    return { success: false, error: listRes.error || 'DiskPart list failed' };
  }

  const lines = String(listRes.output || '').split(/\r?\n/);
  const disks = [];
  const volumes = [];
  let section = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^-+$/.test(line.replace(/\s+/g, ''))) continue;

    if (/^(Disk|디스크)\s+###/i.test(line)) {
      section = 'disk';
      continue;
    }
    if (/^(Volume|볼륨)\s+###/i.test(line)) {
      section = 'volume';
      continue;
    }

    if (section === 'disk') {
      // e.g. "Disk 0    Online          931 GB  1024 KB        *"
      // e.g. "디스크 0  온라인          931 GB      0 B        *"
      const m = line.match(/^(?:Disk|디스크)\s+(\d+)\s+(\S+(?:\s+\S+)?)\s+([\d.,]+)\s*(TB|GB|MB|KB|B)\s+([\d.,]+)\s*(TB|GB|MB|KB|B)(.*)$/i);
      if (m) {
        const diskNum = parseInt(m[1], 10);
        const statusRaw = m[2].trim();
        const isOffline = /offline|오프라인/i.test(statusRaw);
        const tail = m[7] || '';
        const isGpt = tail.includes('*');
        disks.push({
          Number: diskNum,
          FriendlyName: `Physical Disk ${diskNum}`,
          BusType: 'Unknown',
          MediaType: 'Unknown',
          SerialNumber: 'N/A',
          OperationalStatus: isOffline ? 'Offline' : 'Online',
          Size: parseSizeToBytes(m[3], m[4]),
          PartitionStyle: isGpt ? 'GPT' : 'MBR',
          HealthStatus: 'Healthy',
          IsReadOnly: false,
          IsSystemDisk: false
        });
      }
    } else if (section === 'volume') {
      // e.g. "Volume 1     C   OS           NTFS   Partition    930 GB  Healthy"
      // e.g. "Volume 2     D                RAW    Partition    500 GB  Healthy"
      // e.g. "볼륨 1       C   Windows      NTFS   파티션       930 GB  정상"
      const m = line.match(/^(?:Volume|볼륨)\s+(\d+)\s+(?:([A-Z])\s+)?(.*?)(?:\s+(NTFS|FAT32|FAT16|FAT|exFAT|ReFS|CDFS|UDF|RAW))?\s+(Partition|Removable|DVD-ROM|CD-ROM|Simple|Mirror|RAID-5|Striped|Spanned|파티션|이동식|단순|미러|스트라이프|스팬)\s+([\d.,]+)\s*(TB|GB|MB|KB|B)\s*(.*)$/i);
      if (m) {
        const volNum = parseInt(m[1], 10);
        const dl = m[2] ? m[2].toUpperCase() : null;
        const sizeBytes = parseSizeToBytes(m[6], m[7]);
        const label = (m[3] || '').trim();
        const fsRaw = (m[4] || '').trim().toUpperCase();
        const statusTail = (m[8] || '').trim();
        volumes.push({
          VolumeNumber: volNum,
          DiskNumber: null,
          DriveLetter: dl,
          FileSystemLabel: label,
          FileSystem: fsRaw || 'RAW',
          Size: sizeBytes,
          SizeRemaining: 0,
          UsagePercent: 0,
          HealthStatus: /healthy|정상/i.test(statusTail) ? 'Healthy' : 'Warning',
          OperationalStatus: statusTail || 'OK',
          IsReadOnly: false
        });
      }
    }
  }

  // Map each volume to its host disk number(s) using `detail volume`
  if (volumes.length > 0) {
    const volCmds = [];
    for (const v of volumes) {
      volCmds.push(`select volume ${v.VolumeNumber}`, 'detail volume');
    }
    const volDetailRes = await executeDiskpartScript(volCmds, { timeoutMs: 20000 });
    if (volDetailRes.output) {
      let curVol = null;
      for (const raw of volDetailRes.output.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const vSel = line.match(/(?:Volume|볼륨)\s+(\d+)\s+(?:is the selected volume|이\(가\) 선택한 볼륨입니다)/i);
        if (vSel) {
          const vn = parseInt(vSel[1], 10);
          curVol = volumes.find((v) => v.VolumeNumber === vn) || null;
          continue;
        }
        if (curVol && curVol.DiskNumber === null) {
          const dRow = line.match(/^\*\s*(?:Disk|디스크)\s+(\d+)\b/i);
          if (dRow) {
            curVol.DiskNumber = parseInt(dRow[1], 10);
          }
        }
      }
    }
  }

  const partitions = [];
  const usedVolumeNums = new Set();
  if (disks.length > 0) {
    const detailCmds = [];
    for (const d of disks) {
      detailCmds.push(`select disk ${d.Number}`, 'detail disk', 'list partition');
    }
    const detailRes = await executeDiskpartScript(detailCmds, { timeoutMs: 30000 });
    if (detailRes.output) {
      let curDisk = null;
      let expectModel = false;
      const dLines = detailRes.output.split(/\r?\n/);

      for (const raw of dLines) {
        const line = raw.trim();
        if (!line) continue;

        const selMatch = line.match(/(?:Disk|디스크)\s+(\d+)\s+(?:is now the selected disk|이\(가\) 선택한 디스크입니다)/i);
        if (selMatch) {
          curDisk = disks.find((dk) => dk.Number === parseInt(selMatch[1], 10)) || null;
          expectModel = true;
          continue;
        }

        if (curDisk && expectModel && !/^(Disk ID|디스크 ID|Type|유형|Status|상태|Partition|파티션|---)/i.test(line)) {
          curDisk.FriendlyName = line;
          expectModel = false;
          continue;
        }

        if (curDisk) {
          const typeMatch = line.match(/^(?:Type|유형)\s*:\s*(.+)$/i);
          if (typeMatch) curDisk.BusType = typeMatch[1].trim();
          const roMatch = line.match(/^(?:Read-only|읽기 전용)\s*:\s*(Yes|예)/i);
          if (roMatch) curDisk.IsReadOnly = true;
          const bootMatch = line.match(/^(?:Boot Disk|부팅 디스크)\s*:\s*(Yes|예)/i);
          if (bootMatch) curDisk.IsSystemDisk = true;
        }

        // Partition lines:
        // "Partition 1    System            100 MB  1024 KB"
        // "파티션 1       시스템            100 MB  1024 KB"
        const pMatch = line.match(/^(?:Partition|파티션)\s+(\d+)\s+(.+?)\s+([\d.,]+)\s*(TB|GB|MB|KB|B)\s+([\d.,]+)\s*(TB|GB|MB|KB|B)$/i);
        if (curDisk && pMatch) {
          const rawType = pMatch[2].trim();
          const normType = /system|시스템/i.test(rawType)
            ? 'EFI System'
            : /reserved|예약/i.test(rawType)
            ? 'Reserved'
            : /recovery|복구/i.test(rawType)
            ? 'Recovery'
            : /logical|논리/i.test(rawType)
            ? 'Logical'
            : /extended|확장/i.test(rawType)
            ? 'Extended'
            : 'Basic';

          const sizeBytes = parseSizeToBytes(pMatch[3], pMatch[4]);
          const offsetBytes = parseSizeToBytes(pMatch[5], pMatch[6]);
          const sizeTol = Math.max(8 * 1024 * 1024, sizeBytes * 0.01);

          // Prefer unused volume explicitly bound to this disk with closest size match
          let matchedVol = null;
          let bestDiff = Infinity;
          for (const v of volumes) {
            if (usedVolumeNums.has(v.VolumeNumber)) continue;
            if (v.DiskNumber !== null && v.DiskNumber !== curDisk.Number) continue;
            const diff = Math.abs(v.Size - sizeBytes);
            if (diff <= sizeTol && diff < bestDiff) {
              bestDiff = diff;
              matchedVol = v;
            }
          }
          if (matchedVol) {
            usedVolumeNums.add(matchedVol.VolumeNumber);
          }

          partitions.push({
            DiskNumber: curDisk.Number,
            PartitionNumber: parseInt(pMatch[1], 10),
            DriveLetter: matchedVol && matchedVol.DriveLetter ? matchedVol.DriveLetter : null,
            Size: sizeBytes,
            Type: normType,
            Offset: offsetBytes,
            IsBoot: normType === 'EFI System',
            IsSystem: normType === 'EFI System' || normType === 'Reserved',
            IsActive: false,
            IsReadOnly: curDisk.IsReadOnly
          });
        }
      }
    }
  }

  return {
    success: disks.length > 0,
    data: { disks, partitions, volumes, source: 'DiskPart' },
    error: disks.length === 0 ? 'No physical disks returned by DiskPart.' : ''
  };
}

// ---------- IPC Handlers ----------
ipcMain.handle('show-open-dialog', async (event, options) => {
  return await dialog.showOpenDialog(win, options);
});

ipcMain.handle('show-save-dialog', async (event, options) => {
  return await dialog.showSaveDialog(win, options);
});

ipcMain.on('app-quit', () => {
  try {
    BrowserWindow.getAllWindows().forEach((w) => {
      try { w.destroy(); } catch {}
    });
    app.quit();
    setTimeout(() => process.exit(0), 150);
  } catch {
    process.exit(0);
  }
});

ipcMain.handle('get-runtime-env', async () => {
  const isWinPE = detectIsWinPE();
  const isAdmin = checkIsAdminSync();
  const hasPowerShell = Boolean(getPowerShellPath());
  const hasCppSidecar = Boolean(findCppSidecarPath());
  const tempDir = getTempPath();
  const winDrives = scanOfflineWindowsDrivesSync();
  return {
    isWinPE,
    isAdmin,
    hasPowerShell,
    hasCppSidecar,
    tempDir,
    isReadOnlyMedia,
    systemDrive: process.env.SystemDrive || (isWinPE ? 'X:' : 'C:'),
    user: process.env.USERNAME || (isWinPE ? 'SYSTEM' : 'User'),
    winDrives
  };
});

ipcMain.handle('run-diskpart-script', async (event, { commands, options } = {}) => {
  return await executeDiskpartScript(commands, options);
});

ipcMain.handle('check-is-admin', async () => {
  return checkIsAdminSync();
});

ipcMain.handle('restart-as-admin', async () => {
  if (detectIsWinPE()) return { success: true };
  const psPath = getPowerShellPath();
  if (!psPath) {
    return { success: false, error: 'PowerShell is not available for UAC elevation.' };
  }
  const exePath = process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe');
  const escapedExe = exePath.replace(/'/g, "''");
  const psCommand = !app.isPackaged
    ? `Start-Process -FilePath '${escapedExe}' -ArgumentList @('${__dirname.replace(/'/g, "''")}') -Verb RunAs`
    : `Start-Process -FilePath '${escapedExe}' -Verb RunAs`;

  try {
    const child = spawn(psPath, ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psCommand], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    setTimeout(() => app.quit(), 1000);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.on('cleanup-and-quit', (event, baseDir) => {
  try {
    if (baseDir && fs.existsSync(baseDir) && !isReadOnlyMedia) {
      fs.rmSync(baseDir, { recursive: true, force: true });
    }
  } catch {}
  app.quit();
});

ipcMain.on('app-minimize', () => win?.minimize());
ipcMain.on('app-toggle-maximize', () => {
  if (win) {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }
});

ipcMain.handle('get-path', async (event, name) => {
  if (name === 'portable-file') return process.env.PORTABLE_EXECUTABLE_FILE || null;
  if (name === 'temp') return getTempPath() || os.tmpdir();
  return app.getPath(name);
});

// WMIC-free native disk info: uses DiskPart /s parser directly
ipcMain.handle('get-native-disk-info', async () => {
  try {
    return await collectDiskInfoViaDiskpart();
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('save-file', async (event, { filename, content, folder }) => {
  try {
    let baseDir;
    if (detectIsWinPE()) {
      const tmp = getTempPath();
      if (!tmp) return { success: false, error: 'Read-only environment: logs kept in memory only.' };
      baseDir = path.join(tmp, 'Logs');
    } else if (folder === 'documents') {
      baseDir = path.join(app.getPath('documents'), 'AhBi_Simple_Parttion_Logs');
    } else if (folder && path.isAbsolute(folder)) {
      baseDir = folder;
    } else {
      baseDir = app.getPath('desktop');
    }
    const rawLeaf = path.basename(String(filename || ''));
    const safeFileName = rawLeaf
      .replace(/[<>:"/\\|?*\0]/g, '_')
      .replace(/\.+$/, '')
      .trim();
    if (!safeFileName || safeFileName === '.' || safeFileName === '..') {
      return { success: false, error: '유효하지 않은 파일 이름입니다.' };
    }
    if (!fs.existsSync(baseDir)) fs.mkdirSync(baseDir, { recursive: true });
    const resolvedBase = path.resolve(baseDir);
    const fullPath = path.resolve(resolvedBase, safeFileName);
    if (!fullPath.startsWith(resolvedBase + path.sep)) {
      return { success: false, error: '허용된 저장 디렉터리를 벗어난 경로입니다.' };
    }
    fs.writeFileSync(fullPath, '\ufeff' + content, 'utf8');
    return { success: true, path: fullPath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('run-powershell', async (event, command) => {
  return executePowerShell(command);
});

ipcMain.handle('run-cpp-sidecar', async (event, { action, payload }) => {
  return new Promise((resolve) => {
    const binaryPath = findCppSidecarPath();
    if (!binaryPath) {
      resolve({
        success: false,
        failover: true,
        output: '',
        error: `C++ sidecar binary (ahbiyout_core.exe) not found for action '${action}'.`
      });
      return;
    }

    let settled = false;
    let proc;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };

    const isLongAction = /imaging-op|disk-run-external|repair-run-external|chkdsk/i.test(String(action || ''));
    const sidecarTimeoutMs = isLongAction ? 3600000 : 120000;
    const timer = setTimeout(() => {
      try {
        proc?.kill();
      } catch {}
      finish({
        success: false,
        output: '',
        error: `C++ sidecar execution timed out (${Math.round(sidecarTimeoutMs / 1000)}s) for action '${action}'.`
      });
    }, sidecarTimeoutMs);

    const payloadStr = payload ? JSON.stringify(payload) : '{}';
    try {
      proc = spawn(binaryPath, [action, payloadStr], {
        cwd: writableTempDir || appPath,
        windowsHide: true
      });
    } catch (err) {
      finish({ success: false, error: `C++ Sidecar failed to start: ${err.message}` });
      return;
    }

    const stdoutChunks = [];
    const stderrChunks = [];
    proc.stdout.on('data', (d) => stdoutChunks.push(d));
    proc.stderr.on('data', (d) => stderrChunks.push(d));

    proc.on('close', (code) => {
      const stdout = decodeProcessBuffer(Buffer.concat(stdoutChunks)).trim();
      const stderr = decodeProcessBuffer(Buffer.concat(stderrChunks)).trim();
      finish({
        success: code === 0,
        output: stdout,
        error: stderr
      });
    });

    proc.on('error', (err) => {
      finish({ success: false, error: err.message });
    });
  });
});

ipcMain.handle('run-cmd', async (event, command) => {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(res);
    };
    try {
      const cwd = writableTempDir || (isDirWritable(appPath) ? appPath : process.cwd());
      const rawCmd = String(command || '');
      const proc = spawn('cmd.exe', ['/d', '/s', '/c', `"${rawCmd}"`], {
        cwd,
        windowsHide: true,
        windowsVerbatimArguments: true
      });
      const isLongCmd = /dism(\.exe)?|chkdsk|\/capture-image|\/apply-image|\/export-image|convert\s|compact\s+vdisk|format\s/i.test(rawCmd);
      const cmdTimeoutMs = isLongCmd ? 3600000 : 120000;
      timer = setTimeout(() => {
        try { proc.kill(); } catch {}
        finish({ success: false, error: `CMD execution timed out (${Math.round(cmdTimeoutMs / 1000)}s).`, output: '' });
      }, cmdTimeoutMs);
      const stdoutChunks = [];
      const stderrChunks = [];
      proc.stdout.on('data', (d) => stdoutChunks.push(d));
      proc.stderr.on('data', (d) => stderrChunks.push(d));
      proc.on('close', (code) => {
        const stdout = decodeProcessBuffer(Buffer.concat(stdoutChunks));
        const stderr = decodeProcessBuffer(Buffer.concat(stderrChunks));
        if (code !== 0) {
          finish({ success: false, error: stderr || stdout || `CMD exited with code ${code}`, output: stdout || stderr });
        } else {
          finish({ success: true, output: stdout });
        }
      });
      proc.on('error', (err) => {
        finish({ success: false, error: err.message, output: '' });
      });
    } catch (e) {
      finish({ success: false, error: e.message, output: '' });
    }
  });
});

ipcMain.handle('execute-system-action', async (event, { action, payload }) => {
  const hasPs = Boolean(getPowerShellPath());

  // 1. PowerShell-less WinPE: execute validated DiskPart script sequence directly when provided
  if (!hasPs && payload && Array.isArray(payload.diskpartScripts) && payload.diskpartScripts.length > 0) {
    const outputs = [];
    for (let i = 0; i < payload.diskpartScripts.length; i++) {
      const step = payload.diskpartScripts[i];
      const res = await executeDiskpartScript(step.commands, { label: step.label });
      outputs.push(`[${i + 1}/${payload.diskpartScripts.length}] ${step.label}\n${res.output || ''}`);
      if (!res.success) {
        return {
          success: false,
          output: outputs.join('\n\n'),
          error: `[${i + 1}/${payload.diskpartScripts.length}] ${step.label}: ${res.error || 'DiskPart step failed'}`,
          commandUsed: 'diskpart /s'
        };
      }
    }
    return {
      success: true,
      output: outputs.join('\n\n'),
      error: '',
      commandUsed: 'diskpart /s'
    };
  }

  let psCommand = '';
  let cmdCommand = '';

  if (payload && payload.cmd) {
    if (typeof payload.cmd === 'string') {
      psCommand = payload.cmd;
      cmdCommand = payload.cmd;
    } else {
      if (typeof payload.cmd.ps === 'string') psCommand = payload.cmd.ps;
      if (typeof payload.cmd.cmd === 'string') cmdCommand = payload.cmd.cmd;
    }
  } else if (payload && typeof payload.ps === 'string') {
    psCommand = payload.ps;
  }

  // 2. If PowerShell exists, run PowerShell command; otherwise fallback to CMD directly
  if (hasPs && psCommand) {
    return executePowerShell(psCommand);
  }
  if (cmdCommand) {
    return await new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const finish = (res) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(res);
      };
      const cwd = writableTempDir || process.cwd();
      const proc = spawn('cmd.exe', ['/d', '/s', '/c', `"${cmdCommand}"`], {
        cwd,
        windowsHide: true,
        windowsVerbatimArguments: true
      });
      const isLongFallback = /imaging-op|chkdsk|wim|dism/i.test(String(action || '')) ||
        /dism(\.exe)?|chkdsk|\/capture-image|\/apply-image|\/export-image/i.test(cmdCommand);
      const fallbackTimeoutMs = isLongFallback ? 3600000 : 120000;
      timer = setTimeout(() => {
        try { proc.kill(); } catch {}
        finish({ success: false, error: `CMD execution timed out (${Math.round(fallbackTimeoutMs / 1000)}s).`, output: '', commandUsed: 'cmd.exe' });
      }, fallbackTimeoutMs);
      const out = [];
      const err = [];
      proc.stdout.on('data', (d) => out.push(d));
      proc.stderr.on('data', (d) => err.push(d));
      proc.on('close', (code) => {
        const stdout = decodeProcessBuffer(Buffer.concat(out)).trim();
        const stderr = decodeProcessBuffer(Buffer.concat(err)).trim();
        finish({
          success: code === 0,
          output: stdout,
          error: code === 0 ? '' : stderr || stdout || `CMD exited with code ${code}`,
          commandUsed: 'cmd.exe'
        });
      });
      proc.on('error', (e) => finish({ success: false, error: e.message }));
    });
  }

  if (!hasPs) {
    return {
      success: false,
      error: `WinPE 환경에 PowerShell이 없으며 액션 '${action}'에 대한 CMD/DiskPart 대체 명령이 지정되지 않았습니다.`
    };
  }

  return { success: false, error: `Unknown action or empty command: ${action}` };
});

function executePowerShell(command) {
  return new Promise((resolve) => {
    const psPath = getPowerShellPath();
    if (!psPath) {
      resolve({
        success: false,
        error: 'WinPE 환경에 PowerShell이 설치되어 있지 않습니다. C++ 네이티브 엔진 또는 DiskPart 모드로 동작합니다.'
      });
      return;
    }

    const tempDir = getTempPath();
    if (!tempDir) {
      resolve({
        success: false,
        error: '쓰기 가능한 임시 디렉터리(RAM 디스크 또는 TEMP)를 찾을 수 없습니다.'
      });
      return;
    }

    const fullScript = `
[Console]::InputEncoding = [System.Text.Encoding]::UTF8;
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;
$OutputEncoding = [System.Text.Encoding]::UTF8;
$PSDefaultParameterValues['*:Encoding'] = 'utf8';
${command}
`.trim();

    const tmpFile = path.join(tempDir, `ahbi_ps_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.ps1`);
    try {
      fs.writeFileSync(tmpFile, '\uFEFF' + fullScript, 'utf8');
    } catch (writeErr) {
      resolve({ success: false, error: `스크립트 임시 파일 생성 실패: ${writeErr.message}` });
      return;
    }

    let ps;
    try {
      ps = spawn(psPath, ['-NoProfile', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-File', tmpFile], {
        cwd: tempDir,
        windowsHide: true
      });
    } catch (spawnErr) {
      try { fs.unlinkSync(tmpFile); } catch {}
      resolve({ success: false, error: `Spawn failed: ${spawnErr.message}` });
      return;
    }

    const stdoutChunks = [];
    const stderrChunks = [];
    ps.stdout.on('data', (data) => stdoutChunks.push(data));
    ps.stderr.on('data', (data) => stderrChunks.push(data));

    let settled = false;
    let timer = null;
    const cleanup = () => {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {}
    };
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      cleanup();
      resolve(res);
    };

    const isLongPs = /dism(\.exe)?|chkdsk|\/capture-image|\/apply-image|\/export-image|compact\s+vdisk|repair-volume/i.test(String(command || ''));
    const psTimeoutMs = isLongPs ? 3600000 : 120000;
    timer = setTimeout(() => {
      try { ps.kill(); } catch {}
      finish({
        success: false,
        output: '',
        error: `PowerShell execution timed out (${Math.round(psTimeoutMs / 1000)}s).`
      });
    }, psTimeoutMs);

    ps.on('close', (code) => {
      const stdout = decodeProcessBuffer(Buffer.concat(stdoutChunks)).trim();
      const stderr = decodeProcessBuffer(Buffer.concat(stderrChunks)).trim();
      const cleanStderr = stderr.replace(/#< CLIXML[\s\S]*$/, '').trim();
      finish({
        success: code === 0 && !stdout.includes('::ERROR::'),
        output: stdout,
        error: cleanStderr
      });
    });

    ps.on('error', (err) => {
      finish({
        success: false,
        error: err.code === 'ENOENT'
          ? 'WinPE 환경에 PowerShell이 설치되어 있지 않습니다.'
          : err.message
      });
    });
  });
}

// ---------- GitHub Releases Auto-Update & Safe External URL Handlers ----------
const GITHUB_REPO = 'AhBiYout-all/AhBi_Simple_Parttion';
const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
const ALLOWED_EXTERNAL_HOSTS = new Set([
  'github.com',
  'ahbiyoutvibe.blogspot.com',
  'www.cisnet.co.kr',
  'cisnet.co.kr'
]);
const ALLOWED_UPDATE_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
]);

function isAllowedHttpsUrl(rawUrl, hostSet) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'https:' && hostSet.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function httpsGetJson(url, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    if (!isAllowedHttpsUrl(url, ALLOWED_UPDATE_HOSTS)) {
      reject(new Error('Disallowed update URL host.'));
      return;
    }
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'AhBi_Simple_Parttion-Updater',
          'Accept': 'application/vnd.github+json'
        },
        timeout: 8000
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          resolve(httpsGetJson(res.headers.location, redirectsLeft - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`GitHub API HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(new Error('Request timeout')); });
    req.on('error', reject);
  });
}

function downloadFileWithRedirects(url, destPath, onProgress, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    if (!isAllowedHttpsUrl(url, ALLOWED_UPDATE_HOSTS)) {
      reject(new Error('Disallowed installer download URL.'));
      return;
    }
    const req = https.get(
      url,
      {
        headers: { 'User-Agent': 'AhBi_Simple_Parttion-Updater' },
        timeout: 30000
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          resolve(downloadFileWithRedirects(res.headers.location, destPath, onProgress, redirectsLeft - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`Download failed with HTTP ${res.statusCode}`));
          return;
        }
        const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let downloadedBytes = 0;
        const fileStream = fs.createWriteStream(destPath);
        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          if (typeof onProgress === 'function') {
            const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
            onProgress({ percent, downloadedBytes, totalBytes });
          }
        });
        res.on('error', (err) => {
          try { fileStream.destroy(); } catch {}
          try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
          reject(err);
        });
        res.pipe(fileStream);
        fileStream.on('finish', () => {
          fileStream.close(() => resolve({ destPath, downloadedBytes }));
        });
        fileStream.on('error', (err) => {
          try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
          reject(err);
        });
      }
    );
    req.on('timeout', () => { req.destroy(new Error('Download timed out')); });
    req.on('error', (err) => {
      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch {}
      reject(err);
    });
  });
}

ipcMain.handle('open-external-url', async (event, rawUrl) => {
  if (!isAllowedHttpsUrl(rawUrl, ALLOWED_EXTERNAL_HOSTS)) {
    return { success: false, error: '허용되지 않은 외부 URL입니다.' };
  }
  try {
    await shell.openExternal(rawUrl);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

ipcMain.handle('check-github-update', async (event, currentVersionInput) => {
  const currentVersion = String(currentVersionInput || app.getVersion() || '0.0.0').replace(/^v/i, '');
  try {
    const release = await httpsGetJson(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`);
    const latestTag = String(release.tag_name || '').trim();
    const latestVersion = latestTag.replace(/^v/i, '');
    if (!latestVersion) {
      return { success: false, hasUpdate: false, currentVersion, releaseUrl: GITHUB_RELEASES_URL };
    }
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const installerAsset =
      assets.find((a) => /AhBi_Simple_Parttion-Setup.*\.exe$/i.test(a.name || '') && !/NSIS|Portable|Lite/i.test(a.name || '')) ||
      assets.find((a) => /Setup.*\.exe$/i.test(a.name || '') && !/Portable|Lite/i.test(a.name || '')) ||
      assets.find((a) => /\.exe$/i.test(a.name || '') && !/Portable|Lite|core/i.test(a.name || ''));

    const safeAssetUrl = installerAsset && isAllowedHttpsUrl(installerAsset.browser_download_url, ALLOWED_UPDATE_HOSTS)
      ? installerAsset.browser_download_url
      : null;
    const safeReleaseUrl = isAllowedHttpsUrl(release.html_url, ALLOWED_EXTERNAL_HOSTS)
      ? release.html_url
      : GITHUB_RELEASES_URL;

    return {
      success: true,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0,
      currentVersion,
      latestVersion,
      releaseName: String(release.name || `AhBi_Simple_Parttion v${latestVersion}`),
      releaseNotes: String(release.body || ''),
      releaseUrl: safeReleaseUrl,
      publishedAt: String(release.published_at || ''),
      assetName: installerAsset ? String(installerAsset.name || '') : null,
      assetUrl: safeAssetUrl,
      assetSize: installerAsset ? Number(installerAsset.size || 0) : 0,
      assetSha256: installerAsset && typeof installerAsset.digest === 'string' && installerAsset.digest.startsWith('sha256:')
        ? installerAsset.digest.slice(7).toLowerCase()
        : null
    };
  } catch (err) {
    return {
      success: false,
      hasUpdate: false,
      offline: true,
      currentVersion,
      releaseUrl: GITHUB_RELEASES_URL,
      error: err.message
    };
  }
});

ipcMain.handle('download-and-run-update', async (event, { assetUrl, assetName, expectedSha256 } = {}) => {
  if (!assetUrl || !isAllowedHttpsUrl(assetUrl, ALLOWED_UPDATE_HOSTS)) {
    return { success: false, error: '유효하지 않은 업데이트 파일 URL입니다.' };
  }
  const baseDir = getTempPath();
  if (!baseDir) {
    return { success: false, error: '쓰기 가능한 임시 디렉터리를 찾을 수 없습니다.' };
  }

  const rawBase = path.basename(String(assetName || 'AhBi_Simple_Parttion-Setup.exe'));
  const safeFileName = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalFileName = safeFileName.toLowerCase().endsWith('.exe') ? safeFileName : `${safeFileName}.exe`;
  const resolvedBase = path.resolve(baseDir);
  const destPath = path.resolve(resolvedBase, finalFileName);

  if (!destPath.startsWith(resolvedBase + path.sep)) {
    return { success: false, error: '안전하지 않은 다운로드 경로입니다.' };
  }

  try {
    const result = await downloadFileWithRedirects(assetUrl, destPath, (progress) => {
      try {
        event.sender.send('update-download-progress', progress);
      } catch {}
    });

    if (!fs.existsSync(destPath) || result.downloadedBytes <= 0) {
      return { success: false, error: '다운로드된 설치 파일이 비어 있습니다.' };
    }

    // Verify PE (MZ) executable header before launching
    const fd = fs.openSync(destPath, 'r');
    const headerBuf = Buffer.alloc(2);
    try {
      fs.readSync(fd, headerBuf, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (headerBuf[0] !== 0x4d || headerBuf[1] !== 0x5a) {
      try { fs.unlinkSync(destPath); } catch {}
      return { success: false, error: '다운로드된 파일이 유효한 Windows 실행 파일(PE)이 아닙니다.' };
    }

    // Verify SHA-256 checksum against GitHub release digest if provided
    let normalizedExpected = typeof expectedSha256 === 'string'
      ? expectedSha256.trim().toLowerCase().replace(/^sha256:/, '')
      : '';
    if (!normalizedExpected) {
      try {
        const latestRelease = await httpsGetJson(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`);
        const assets = Array.isArray(latestRelease.assets) ? latestRelease.assets : [];
        const matched = assets.find((a) => a && a.browser_download_url === assetUrl);
        if (matched && typeof matched.digest === 'string' && matched.digest.startsWith('sha256:')) {
          normalizedExpected = matched.digest.slice(7).trim().toLowerCase();
        }
      } catch {}
    }

    if (normalizedExpected) {
      const actualHash = await new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const rs = fs.createReadStream(destPath);
        rs.on('data', (chunk) => hash.update(chunk));
        rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
        rs.on('error', reject);
      });
      if (actualHash !== normalizedExpected) {
        try { fs.unlinkSync(destPath); } catch {}
        return { success: false, error: '설치 파일 SHA-256 무결성 검증에 실패했습니다. 실행이 차단되었습니다.' };
      }
    }

    const isNsis = /nsis/i.test(finalFileName);
    const args = isNsis ? ['/S'] : ['/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];
    const installer = spawn(destPath, args, {
      detached: true,
      stdio: 'ignore',
      shell: false
    });
    installer.unref();

    setTimeout(() => {
      app.quit();
      setTimeout(() => process.exit(0), 200);
    }, 800);

    return { success: true, installerPath: destPath, sha256Verified: Boolean(normalizedExpected) };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
