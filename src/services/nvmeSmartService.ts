/**
 * AhBi_Simple_Parttion — NVMe & Storage S.M.A.R.T. Health Telemetry Service
 * - Tier 1: Direct Native C++ IOCTL SMART scan (PowerShell-free for WinPE)
 * - Tier 2: PowerShell Storage API & WMI reliability counters (optional fallback)
 * - Web Preview: Clearly labeled simulated trend data when no desktop bridge exists
 * - Local persistence: safeStorage-backed ring buffer (max 60 samples per drive)
 */

import { systemApi } from './systemApi';
import type { DiskInfo } from './diskService';
import { safeStorage } from '@/utils/safeStorage';

export type SmartDataSource = 'ioctl' | 'powershell' | 'preview';

export const SMART_HISTORY_STORAGE_KEY = 'ahbi_nvme_smart_history_v1';
export const MAX_SMART_HISTORY_POINTS = 60;

export const TEMP_WARN_C = 55;
export const TEMP_CRIT_C = 65;
export const WEAR_WARN_PCT = 80;
export const WEAR_CRIT_PCT = 90;

export interface SmartSnapshot {
  diskNumber: number;
  friendlyName: string;
  busType: string;
  mediaType: string;
  serialNumber: string;
  sizeBytes: number;
  healthStatus: 'Healthy' | 'Warning' | 'Unhealthy' | 'Unknown';
  operationalStatus: string;
  usage: string;
  predictFailure: boolean;
  reasonCode: number;
  temperature: number | null;
  wearPercent: number | null;
  remainingLifePercent: number | null;
  readErrorsTotal: number;
  readErrorsCorrected: number;
  readErrorsUncorrected: number;
  writeErrorsTotal: number;
  writeErrorsCorrected: number;
  writeErrorsUncorrected: number;
  flushErrorsTotal: number;
  readLatencyMax: number;
  writeLatencyMax: number;
  flushLatencyMax: number;
  powerOnHours: number | null;
  dataUnitsWrittenTB: number | null;
  source: SmartDataSource;
  timestamp: number;
}

export interface SmartHistoryPoint {
  ts: number;
  tempC: number | null;
  wearPct: number | null;
  readLatencyMs: number;
  writeLatencyMs: number;
}

export interface SmartProbeResult {
  snapshot: SmartSnapshot | null;
  error?: string;
}

export interface SmartProbeOptions {
  /** Pre-fetched result of systemApi.nativeDiskRaw.scanDrives() shared across drives in one polling tick. */
  prefetchedRawDrives?: any[] | null;
  /** When true, return immediately after Tier 1 IOCTL if temperature and wear-leveling are already available. */
  fastBackground?: boolean;
}

type SmartHistoryStore = Record<string, SmartHistoryPoint[]>;

export function isDesktopBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electron || (window as any).__TAURI_INTERNALS__);
}

export function isNvmeDrive(disk: Pick<DiskInfo, 'BusType' | 'FriendlyName' | 'MediaType'>): boolean {
  const haystack = `${disk.BusType || ''} ${disk.FriendlyName || ''} ${disk.MediaType || ''}`.toLowerCase();
  return haystack.includes('nvme') || haystack.includes('pcie') || haystack.includes('m.2') || haystack.includes('980 pro') || haystack.includes('990 pro');
}

function getDriveKey(diskNumber: number, serialNumber?: string | null): string {
  const cleanSerial = (serialNumber || '').trim().replace(/[^A-Za-z0-9_-]/g, '');
  return cleanSerial && cleanSerial !== 'N/A' && cleanSerial !== 'NA'
    ? `d${diskNumber}_${cleanSerial}`
    : `d${diskNumber}`;
}

export function resolveHistoryKey(disk: Pick<DiskInfo, 'Number' | 'SerialNumber'>): string {
  return getDriveKey(disk.Number, disk.SerialNumber);
}

function readStore(): SmartHistoryStore {
  try {
    const raw = safeStorage.getItem(SMART_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SmartHistoryStore) : {};
  } catch {
    return {};
  }
}

function writeStore(store: SmartHistoryStore): void {
  try {
    safeStorage.setItem(SMART_HISTORY_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // safeStorage handles quota/access errors gracefully
  }
}

export function loadSmartHistory(key: string): SmartHistoryPoint[] {
  const store = readStore();
  const list = store[key];
  if (!Array.isArray(list)) return [];
  return list
    .filter((pt) => pt && typeof pt.ts === 'number')
    .slice(-MAX_SMART_HISTORY_POINTS);
}

export function appendSmartSample(key: string, snapshot: SmartSnapshot): SmartHistoryPoint[] {
  const store = readStore();
  const existing = Array.isArray(store[key]) ? store[key] : [];
  const nextPoint: SmartHistoryPoint = {
    ts: snapshot.timestamp,
    tempC: snapshot.temperature,
    wearPct: snapshot.wearPercent,
    readLatencyMs: snapshot.readLatencyMax,
    writeLatencyMs: snapshot.writeLatencyMax
  };
  const updated = [...existing, nextPoint].slice(-MAX_SMART_HISTORY_POINTS);
  store[key] = updated;
  writeStore(store);
  return updated;
}

export function clearSmartHistory(key?: string): void {
  if (!key) {
    safeStorage.removeItem(SMART_HISTORY_STORAGE_KEY);
    return;
  }
  const store = readStore();
  delete store[key];
  writeStore(store);
}

/**
 * Seeds initial realistic history points ONLY for Web Preview mode when no history exists yet,
 * so wear-leveling and temperature trend charts render an immediately useful trend curve.
 */
export function ensurePreviewHistory(disk: DiskInfo): SmartHistoryPoint[] {
  const key = resolveHistoryKey(disk);
  const existing = loadSmartHistory(key);
  if (existing.length >= 6) return existing;

  const isNvme = isNvmeDrive(disk);
  const baseTemp = isNvme ? 42 : 34;
  const baseWear = isNvme ? 14 : 6;
  const count = 20;
  const now = Date.now();
  const stepMs = 5 * 60 * 1000; // 5-minute spacing for historical context

  const seeded: SmartHistoryPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const progress = (count - 1 - i) / Math.max(1, count - 1);
    const wave = Math.sin(progress * Math.PI * 2.6) * (isNvme ? 5.5 : 3);
    const spike = i === 6 || i === 5 ? (isNvme ? 7 : 2.5) : 0;
    const jitter = ((i * 7 + disk.Number * 3) % 5) - 2;
    const tempC = Math.round(Math.max(28, Math.min(72, baseTemp + wave + spike + jitter * 0.6)));
    // Show gradual wear-level progression over time
    const wearOffset = Math.max(0, Math.round((1 - progress) * (isNvme ? 2 : 1)));
    const wearPct = Math.max(0, Math.min(100, baseWear - wearOffset));
    seeded.push({
      ts: now - i * stepMs,
      tempC,
      wearPct,
      readLatencyMs: isNvme ? 1 + (i % 3) : 3 + (i % 4),
      writeLatencyMs: isNvme ? 2 + (i % 4) : 4 + (i % 5)
    });
  }

  const store = readStore();
  store[key] = seeded;
  writeStore(store);
  return seeded;
}

function buildPreviewSnapshot(disk: DiskInfo, prev?: SmartHistoryPoint): SmartSnapshot {
  const isNvme = isNvmeDrive(disk);
  const lastTemp = prev?.tempC ?? (isNvme ? 43 : 35);
  const delta = Math.round((Math.random() - 0.45) * 4);
  const temperature = Math.max(30, Math.min(isNvme ? 68 : 50, lastTemp + delta));
  const baseWear = prev?.wearPct ?? (isNvme ? 14 : 6);
  const wearPercent = Math.max(0, Math.min(100, baseWear));
  const healthStatus: SmartSnapshot['healthStatus'] =
    temperature >= TEMP_CRIT_C || wearPercent >= WEAR_WARN_PCT ? 'Warning' : 'Healthy';

  return {
    diskNumber: disk.Number,
    friendlyName: disk.FriendlyName || `Disk ${disk.Number}`,
    busType: disk.BusType || (isNvme ? 'NVMe' : 'SATA'),
    mediaType: disk.MediaType || 'SSD',
    serialNumber: disk.SerialNumber || 'PREVIEW-SERIAL',
    sizeBytes: disk.Size || 0,
    healthStatus,
    operationalStatus: 'Online',
    usage: isNvme ? 'NVMe PCIe' : 'SATA SSD',
    predictFailure: false,
    reasonCode: 0,
    temperature,
    wearPercent,
    remainingLifePercent: Math.max(0, 100 - wearPercent),
    readErrorsTotal: isNvme ? 2 : 0,
    readErrorsCorrected: isNvme ? 2 : 0,
    readErrorsUncorrected: 0,
    writeErrorsTotal: 0,
    writeErrorsCorrected: 0,
    writeErrorsUncorrected: 0,
    flushErrorsTotal: 0,
    readLatencyMax: isNvme ? 1 + Math.floor(Math.random() * 3) : 2 + Math.floor(Math.random() * 5),
    writeLatencyMax: isNvme ? 2 + Math.floor(Math.random() * 4) : 3 + Math.floor(Math.random() * 6),
    flushLatencyMax: isNvme ? 1 + Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3),
    powerOnHours: isNvme ? 2480 : 5120,
    dataUnitsWrittenTB: isNvme ? 42.6 : 18.2,
    source: 'preview',
    timestamp: Date.now()
  };
}

function normalizeHealth(raw: string | undefined | null, predictFailure: boolean): SmartSnapshot['healthStatus'] {
  if (predictFailure) return 'Unhealthy';
  const s = String(raw || '').toLowerCase();
  if (s.includes('unhealthy') || s.includes('fail') || s.includes('bad') || s.includes('critical')) return 'Unhealthy';
  if (s.includes('warn') || s.includes('degrad')) return 'Warning';
  if (s.includes('health') || s.includes('good') || s.includes('ok')) return 'Healthy';
  return 'Unknown';
}

/**
 * Fetches native IOCTL drive list once per polling cycle so multi-drive scans do not duplicate IOCTL work.
 */
export async function prefetchRawDrivesList(): Promise<any[] | null> {
  if (!isDesktopBridgeAvailable()) return null;
  try {
    const rawList = await systemApi.nativeDiskRaw.scanDrives();
    return Array.isArray(rawList) ? rawList : null;
  } catch {
    return null;
  }
}

/**
 * Probes live S.M.A.R.T. metrics for a single physical drive.
 * Never fabricates fake data on real Electron/Tauri desktops when probing fails.
 */
export async function probeDriveSmart(
  disk: DiskInfo,
  hasPowerShellEnv: boolean | null,
  options?: SmartProbeOptions
): Promise<SmartProbeResult> {
  const diskNum = Number(disk.Number);
  if (!isDesktopBridgeAvailable()) {
    const key = resolveHistoryKey(disk);
    const history = ensurePreviewHistory(disk);
    const last = history[history.length - 1];
    const snapshot = buildPreviewSnapshot(disk, last);
    appendSmartSample(key, snapshot);
    return { snapshot };
  }

  const ioctlErrors: string[] = [];
  let ioctlSnapshot: SmartSnapshot | null = null;
  const hasPrefetched = options && Object.prototype.hasOwnProperty.call(options, 'prefetchedRawDrives');

  // Tier 1: Direct Native C++ IOCTL SMART scan (works without PowerShell in WinPE)
  try {
    const [rawList, rawDetail] = await Promise.all([
      hasPrefetched
        ? Promise.resolve(options?.prefetchedRawDrives ?? null)
        : systemApi.nativeDiskRaw.scanDrives().catch((e: any) => {
            ioctlErrors.push(String(e?.message || e));
            return null;
          }),
      systemApi.nativeDiskRaw.querySmart(diskNum).catch((e: any) => {
        ioctlErrors.push(String(e?.message || e));
        return null;
      })
    ]);

    const matchedDrive = Array.isArray(rawList)
      ? rawList.find((d: any) => {
          const rawIdx = d?.driveIndex ?? d?.index ?? d?.diskNumber;
          return rawIdx !== null && rawIdx !== undefined && Number(rawIdx) === diskNum;
        })
      : null;

    let detailObj: any = null;
    if (rawDetail && rawDetail.success !== false) {
      if (typeof rawDetail.output === 'string' && rawDetail.output.trim().startsWith('{')) {
        try {
          const parsedDetail = JSON.parse(rawDetail.output);
          if (parsedDetail && typeof parsedDetail === 'object' && parsedDetail.success !== false) {
            detailObj = parsedDetail;
          } else if (parsedDetail?.error) {
            ioctlErrors.push(String(parsedDetail.error));
          }
        } catch (parseErr: any) {
          ioctlErrors.push(String(parseErr?.message || parseErr));
        }
      } else if (typeof rawDetail.health === 'number' || typeof rawDetail.temp === 'number' || rawDetail.busType) {
        detailObj = rawDetail;
      }
    } else if (rawDetail?.error) {
      ioctlErrors.push(String(rawDetail.error));
    }

    if (matchedDrive || detailObj) {
      const healthPct = typeof matchedDrive?.healthPercent === 'number'
        ? matchedDrive.healthPercent
        : (typeof detailObj?.health === 'number' ? detailObj.health : null);
      const tempVal = typeof matchedDrive?.temperature === 'number' && matchedDrive.temperature > 0
        ? matchedDrive.temperature
        : (typeof detailObj?.temp === 'number' && detailObj.temp > 0 ? detailObj.temp : null);
      const reallocated = Number(matchedDrive?.reallocatedSectors ?? 0);
      const pending = Number(matchedDrive?.pendingSectors ?? 0);
      const smartHealthy = typeof matchedDrive?.isSmartHealthy === 'boolean'
        ? matchedDrive.isSmartHealthy
        : (healthPct !== null ? healthPct >= 20 : true);
      const wearPct = healthPct !== null ? Math.max(0, Math.min(100, 100 - healthPct)) : null;

      let status: SmartSnapshot['healthStatus'] = 'Healthy';
      if (!smartHealthy || pending > 0) status = 'Unhealthy';
      else if (reallocated > 0 || (healthPct !== null && healthPct < 60)) status = 'Warning';

      const powerOnHours = typeof matchedDrive?.powerOnHours === 'number'
        ? matchedDrive.powerOnHours
        : (typeof detailObj?.powerOnHours === 'number' ? detailObj.powerOnHours : null);
      const dataUnitsWrittenTB = typeof detailObj?.dataUnitsWrittenTB === 'number'
        ? detailObj.dataUnitsWrittenTB
        : null;

      ioctlSnapshot = {
        diskNumber: diskNum,
        friendlyName: disk.FriendlyName || String(matchedDrive?.model || `Disk ${diskNum}`),
        busType: String(matchedDrive?.busType || detailObj?.busType || disk.BusType || 'Unknown'),
        mediaType: disk.MediaType || 'Unknown',
        serialNumber: disk.SerialNumber || String(matchedDrive?.serial || 'N/A'),
        sizeBytes: disk.Size || 0,
        healthStatus: status,
        operationalStatus: detailObj?.isReadOnly ? 'Read-Only' : 'Online',
        usage: String(matchedDrive?.busType || detailObj?.busType || 'Direct IOCTL'),
        predictFailure: !smartHealthy,
        reasonCode: !smartHealthy ? 1 : 0,
        temperature: tempVal,
        wearPercent: wearPct,
        remainingLifePercent: wearPct !== null ? Math.max(0, 100 - wearPct) : null,
        readErrorsTotal: reallocated + pending,
        readErrorsCorrected: reallocated,
        readErrorsUncorrected: pending,
        writeErrorsTotal: 0,
        writeErrorsCorrected: 0,
        writeErrorsUncorrected: 0,
        flushErrorsTotal: 0,
        readLatencyMax: 0,
        writeLatencyMax: 0,
        flushLatencyMax: 0,
        powerOnHours,
        dataUnitsWrittenTB,
        source: 'ioctl',
        timestamp: Date.now()
      };
    }
  } catch (e: any) {
    ioctlErrors.push(String(e?.message || e));
  }

  // Fast path for background polling: skip spawning PowerShell when direct IOCTL already returned temp & wear
  if (
    options?.fastBackground &&
    ioctlSnapshot &&
    ioctlSnapshot.temperature !== null &&
    ioctlSnapshot.wearPercent !== null
  ) {
    appendSmartSample(resolveHistoryKey(disk), ioctlSnapshot);
    return { snapshot: ioctlSnapshot };
  }

  // Tier 2: PowerShell Storage API & WMI reliability counters (when available)
  if (hasPowerShellEnv !== false) {
    const safeDiskNum = Number.isFinite(diskNum) ? Math.max(0, Math.floor(diskNum)) : 0;
    const script = `
$ErrorActionPreference = "SilentlyContinue"
$OutputEncoding = [System.Text.Encoding]::UTF8
$diskNum = ${safeDiskNum}
try {
  $pd = Get-PhysicalDisk -DeviceNumber $diskNum -ErrorAction SilentlyContinue
  $rel = if ($pd) { Get-StorageReliabilityCounter -PhysicalDisk $pd -ErrorAction SilentlyContinue } else { $null }
  $failPredictValue = $false
  $reasonCode = 0
  try {
    $fp = Get-CimInstance -Namespace root\\wmi -ClassName MSStorageDriver_FailurePredictStatus -ErrorAction SilentlyContinue | Where-Object { $_.InstanceName -like "*PHYSICALDRIVE$diskNum*" -or $_.InstanceName -like "*Disk$diskNum*" } | Select-Object -First 1
    if ($fp) {
      $failPredictValue = [bool]$fp.PredictFailure
      $reasonCode = [int]$fp.Reason
    }
  } catch {}
  if (-not $pd -and -not $rel -and -not $failPredictValue) {
    Write-Output "FAIL: PhysicalDisk $diskNum not found via Storage/WMI."
    exit 0
  }
  $obj = @{
    DiskNumber = $diskNum
    HealthStatus = if ($pd) { $pd.HealthStatus.ToString() } else { "Unknown" }
    OperationalStatus = if ($pd) { ($pd.OperationalStatus -join ", ") } else { "Unknown" }
    Usage = if ($pd) { $pd.Usage.ToString() } else { "Auto-Select" }
    BusType = if ($pd) { $pd.BusType.ToString() } else { "" }
    PredictFailure = $failPredictValue
    ReasonCode = $reasonCode
    Temperature = if ($rel -and $rel.Temperature -gt 0) { [int]$rel.Temperature } else { $null }
    Wear = if ($rel -and $rel.Wear -ne $null -and $rel.Wear -ge 0) { [int]$rel.Wear } else { $null }
    PowerOnHours = if ($rel -and $rel.PowerOnHours -gt 0) { [int]$rel.PowerOnHours } else { $null }
    ReadErrorsTotal = if ($rel) { [int]$rel.ReadErrorsTotal } else { 0 }
    ReadErrorsCorrected = if ($rel) { [int]$rel.ReadErrorsCorrected } else { 0 }
    ReadErrorsUncorrected = if ($rel) { [int]$rel.ReadErrorsUncorrected } else { 0 }
    WriteErrorsTotal = if ($rel) { [int]$rel.WriteErrorsTotal } else { 0 }
    WriteErrorsCorrected = if ($rel) { [int]$rel.WriteErrorsCorrected } else { 0 }
    WriteErrorsUncorrected = if ($rel) { [int]$rel.WriteErrorsUncorrected } else { 0 }
    FlushErrorsTotal = if ($rel) { [int]$rel.FlushErrorsTotal } else { 0 }
    FlushLatencyMax = if ($rel) { [int]$rel.FlushLatencyMax } else { 0 }
    ReadLatencyMax = if ($rel) { [int]$rel.ReadLatencyMax } else { 0 }
    WriteLatencyMax = if ($rel) { [int]$rel.WriteLatencyMax } else { 0 }
  }
  $obj | ConvertTo-Json -Compress
} catch {
  Write-Output "FAIL: $($_.Exception.Message)"
}
    `.trim();

    try {
      const response = await systemApi.runPowerShell(script);
      if (response.success && response.output && !response.output.includes('FAIL:')) {
        const jsonMatch = response.output.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const p = JSON.parse(jsonMatch[0]);
          const predictFailure = Boolean(p.PredictFailure);
          const rawWear = typeof p.Wear === 'number' && p.Wear >= 0 ? Math.min(100, p.Wear) : null;
          const mergedWear = rawWear !== null ? rawWear : (ioctlSnapshot?.wearPercent ?? null);
          const mergedTemp = typeof p.Temperature === 'number' && p.Temperature > 0
            ? p.Temperature
            : (ioctlSnapshot?.temperature ?? null);
          const healthStatus = normalizeHealth(
            p.HealthStatus && p.HealthStatus !== 'Unknown' ? p.HealthStatus : ioctlSnapshot?.healthStatus,
            predictFailure
          );

          const snapshot: SmartSnapshot = {
            diskNumber: diskNum,
            friendlyName: disk.FriendlyName || `Disk ${diskNum}`,
            busType: String(p.BusType || ioctlSnapshot?.busType || disk.BusType || 'Unknown'),
            mediaType: disk.MediaType || 'Unknown',
            serialNumber: disk.SerialNumber || 'N/A',
            sizeBytes: disk.Size || 0,
            healthStatus,
            operationalStatus: String(p.OperationalStatus || 'Online'),
            usage: String(p.Usage || 'Auto-Select'),
            predictFailure,
            reasonCode: Number(p.ReasonCode || 0),
            temperature: mergedTemp,
            wearPercent: mergedWear,
            remainingLifePercent: mergedWear !== null ? Math.max(0, 100 - mergedWear) : null,
            readErrorsTotal: Number(p.ReadErrorsTotal || 0),
            readErrorsCorrected: Number(p.ReadErrorsCorrected || 0),
            readErrorsUncorrected: Number(p.ReadErrorsUncorrected || 0),
            writeErrorsTotal: Number(p.WriteErrorsTotal || 0),
            writeErrorsCorrected: Number(p.WriteErrorsCorrected || 0),
            writeErrorsUncorrected: Number(p.WriteErrorsUncorrected || 0),
            flushErrorsTotal: Number(p.FlushErrorsTotal || 0),
            readLatencyMax: Number(p.ReadLatencyMax || 0),
            writeLatencyMax: Number(p.WriteLatencyMax || 0),
            flushLatencyMax: Number(p.FlushLatencyMax || 0),
            powerOnHours: typeof p.PowerOnHours === 'number' ? p.PowerOnHours : (ioctlSnapshot?.powerOnHours ?? null),
            dataUnitsWrittenTB: ioctlSnapshot?.dataUnitsWrittenTB ?? null,
            source: 'powershell',
            timestamp: Date.now()
          };
          appendSmartSample(resolveHistoryKey(disk), snapshot);
          return { snapshot };
        }
      }
    } catch (e: any) {
      ioctlErrors.push(String(e?.message || e));
    }
  }

  if (ioctlSnapshot) {
    appendSmartSample(resolveHistoryKey(disk), ioctlSnapshot);
    return { snapshot: ioctlSnapshot };
  }

  return {
    snapshot: null,
    error: ioctlErrors[0] || `No live S.M.A.R.T. response for PhysicalDrive ${diskNum}`
  };
}

export function exportSmartHistoryCsv(
  diskNumber: number,
  friendlyName: string,
  history: SmartHistoryPoint[]
): void {
  if (typeof document === 'undefined') return;
  const header = 'Timestamp,ISO_Time,Temperature_C,Wear_Level_Pct,Remaining_Life_Pct,Read_Latency_ms,Write_Latency_ms';
  const rows = history.map((pt) => {
    const remaining = pt.wearPct !== null ? Math.max(0, 100 - pt.wearPct) : '';
    return [
      pt.ts,
      new Date(pt.ts).toISOString(),
      pt.tempC ?? '',
      pt.wearPct ?? '',
      remaining,
      pt.readLatencyMs,
      pt.writeLatencyMs
    ].join(',');
  });
  const csv = [header, ...rows].join('\n');
  const safeName = friendlyName.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40) || `disk_${diskNumber}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SMART_Disk${diskNumber}_${safeName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
