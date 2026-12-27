import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Download, ExternalLink, RefreshCw, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { APP_VERSION, THEMES } from '@/constants';
import { GithubUpdateInfo, UpdateProgressPayload } from '@/types';
import { useAppStore } from '@/store/useAppStore';

const GITHUB_RELEASES_FALLBACK = 'https://github.com/AhBiYout-all/AhBi_Simple_Parttion/releases';
const GITHUB_API_LATEST = 'https://api.github.com/repos/AhBiYout-all/AhBi_Simple_Parttion/releases/latest';

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

const AutoUpdateModal: React.FC = () => {
  const { lang, themeId, isWinPE } = useAppStore();
  const isKo = lang === 'KO';
  const theme = THEMES[themeId] || THEMES.black;

  const [isOpen, setIsOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<GithubUpdateInfo | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressPayload | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isCheckingRef = useRef(false);
  const isDownloadingRef = useRef(false);
  const hasAutoCheckedRef = useRef(false);

  useEffect(() => {
    isDownloadingRef.current = isDownloading;
  }, [isDownloading]);

  const checkForUpdates = useCallback(async (manual = false) => {
    if (isCheckingRef.current || isDownloadingRef.current) return;
    isCheckingRef.current = true;
    setIsChecking(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      let info: GithubUpdateInfo;

      if (window.electron?.checkGithubUpdate) {
        info = await window.electron.checkGithubUpdate(APP_VERSION);
      } else {
        const res = await fetch(GITHUB_API_LATEST, {
          headers: { Accept: 'application/vnd.github+json' }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const release = await res.json();
        const latestVersion = String(release.tag_name || '').replace(/^v/i, '');
        const assets = Array.isArray(release.assets) ? release.assets : [];
        const installerAsset =
          assets.find((a: any) => /AhBi_Simple_Parttion-Setup.*\.exe$/i.test(a.name || '') && !/NSIS|Portable/i.test(a.name || '')) ||
          assets.find((a: any) => /Setup.*\.exe$/i.test(a.name || '') && !/Portable/i.test(a.name || ''));
        info = {
          success: true,
          hasUpdate: Boolean(latestVersion) && compareVersions(latestVersion, APP_VERSION) > 0,
          currentVersion: APP_VERSION,
          latestVersion,
          releaseName: String(release.name || `AhBi_Simple_Parttion v${latestVersion}`),
          releaseNotes: String(release.body || ''),
          releaseUrl: typeof release.html_url === 'string' && release.html_url.startsWith('https://github.com/')
            ? release.html_url
            : GITHUB_RELEASES_FALLBACK,
          publishedAt: String(release.published_at || ''),
          assetName: installerAsset?.name || null,
          assetUrl: installerAsset?.browser_download_url || null,
          assetSize: Number(installerAsset?.size || 0),
          assetSha256: typeof installerAsset?.digest === 'string' && installerAsset.digest.startsWith('sha256:')
            ? installerAsset.digest.slice(7).toLowerCase()
            : null
        };
      }

      setUpdateInfo(info);

      if (info.hasUpdate) {
        setIsOpen(true);
        setIsConfirming(false);
      } else if (manual) {
        setIsOpen(true);
        if (info.success) {
          setStatusMessage(
            isKo
              ? `현재 최신 버전(v${APP_VERSION})을 사용 중입니다.`
              : `You are running the latest version (v${APP_VERSION}).`
          );
        } else {
          setErrorMessage(
            isKo
              ? 'GitHub Releases 서버에 연결할 수 없습니다. 네트워크 상태를 확인해 주세요.'
              : 'Unable to reach GitHub Releases. Please check your network connection.'
          );
        }
      }
    } catch {
      if (manual) {
        setUpdateInfo({
          success: false,
          hasUpdate: false,
          currentVersion: APP_VERSION,
          releaseUrl: GITHUB_RELEASES_FALLBACK
        });
        setIsOpen(true);
        setErrorMessage(
          isKo
            ? '업데이트 확인 중 오류가 발생했습니다. GitHub 페이지를 직접 확인해 주세요.'
            : 'Failed to check for updates. Please visit the GitHub Releases page.'
        );
      }
    } finally {
      isCheckingRef.current = false;
      setIsChecking(false);
    }
  }, [isKo]);

  // Automatic silent check once on startup (skip in WinPE unless manually triggered)
  useEffect(() => {
    if (isWinPE || hasAutoCheckedRef.current) return;
    hasAutoCheckedRef.current = true;
    const timer = window.setTimeout(() => {
      void checkForUpdates(false);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [isWinPE, checkForUpdates]);

  // Listen for manual update check trigger from Settings / Help
  useEffect(() => {
    const handler = () => { void checkForUpdates(true); };
    window.addEventListener('ahbi:check-update', handler);
    return () => window.removeEventListener('ahbi:check-update', handler);
  }, [checkForUpdates]);

  // Subscribe to installer download progress
  useEffect(() => {
    if (!window.electron?.onUpdateProgress) return;
    return window.electron.onUpdateProgress((payload) => {
      setProgress(payload);
    });
  }, []);

  const handleOpenUrl = async (url: string) => {
    if (window.electron?.openExternalUrl) {
      await window.electron.openExternalUrl(url);
    } else if (url.startsWith('https://')) {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const handleStartUpdate = async () => {
    if (!updateInfo) return;
    setErrorMessage(null);

    if (!window.electron?.downloadAndRunUpdate || !updateInfo.assetUrl) {
      await handleOpenUrl(updateInfo.releaseUrl || GITHUB_RELEASES_FALLBACK);
      return;
    }

    setIsDownloading(true);
    setIsConfirming(false);
    setProgress({ percent: 0, downloadedBytes: 0, totalBytes: updateInfo.assetSize || 0 });

    const res = await window.electron.downloadAndRunUpdate({
      assetUrl: updateInfo.assetUrl,
      assetName: updateInfo.assetName,
      expectedSha256: updateInfo.assetSha256 || undefined
    });

    if (!res.success) {
      setIsDownloading(false);
      setErrorMessage(
        res.error || (isKo ? '설치 파일 다운로드 또는 실행에 실패했습니다.' : 'Failed to download or launch installer.')
      );
    } else {
      setStatusMessage(
        isKo
          ? '설치 프로그램이 실행되었습니다. 잠시 후 앱이 자동으로 종료됩니다.'
          : 'Installer launched. The application will close shortly.'
      );
    }
  };

  if (!isOpen || !updateInfo) return null;

  const isLight = Boolean(theme.isLight);
  const releaseUrl = updateInfo.releaseUrl || GITHUB_RELEASES_FALLBACK;

  return (
    <div
      className="fixed inset-0 z-[100000] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => { if (!isDownloading) setIsOpen(false); }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${
          isLight
            ? 'bg-white border-slate-200 text-slate-800'
            : 'bg-slate-900 border-white/15 text-slate-100'
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-white/10'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-xl border ${
              updateInfo.hasUpdate
                ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-500'
                : errorMessage
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-500'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
            }`}>
              {updateInfo.hasUpdate ? (
                <Download className="w-4 h-4" />
              ) : errorMessage ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-black tracking-tight">
                {updateInfo.hasUpdate
                  ? isKo ? '새 버전 업데이트 알림' : 'New Update Available'
                  : isKo ? '업데이트 확인' : 'Update Check'}
              </h3>
              <p className="text-[10.5px] font-mono opacity-65">
                GitHub Releases · AhBi_Simple_Parttion
              </p>
            </div>
          </div>
          {!isDownloading && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className={`p-1.5 rounded-lg cursor-pointer ${
                isLight ? 'hover:bg-slate-200 text-slate-500' : 'hover:bg-white/10 text-slate-400'
              }`}
              aria-label={isKo ? '닫기' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Version Comparison */}
          <div className={`grid grid-cols-2 gap-3 p-3 rounded-xl border font-mono text-xs ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/50 border-white/10'
          }`}>
            <div>
              <div className="text-[10px] font-sans opacity-60 mb-0.5">
                {isKo ? '현재 버전' : 'Current Version'}
              </div>
              <div className="font-bold">v{APP_VERSION}</div>
            </div>
            <div>
              <div className="text-[10px] font-sans opacity-60 mb-0.5">
                {isKo ? '최신 버전' : 'Latest Version'}
              </div>
              <div className={`font-black ${updateInfo.hasUpdate ? 'text-indigo-500' : 'text-emerald-500'}`}>
                {updateInfo.latestVersion ? `v${updateInfo.latestVersion}` : '-'}
              </div>
            </div>
          </div>

          {/* GitHub Release Path */}
          <div className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[11px] ${
            isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'
          }`}>
            <span className="font-mono truncate opacity-80">{releaseUrl}</span>
            <button
              type="button"
              onClick={() => void handleOpenUrl(releaseUrl)}
              className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg text-indigo-500 hover:bg-indigo-500/10 font-bold cursor-pointer"
            >
              <ExternalLink className="w-3 h-3" />
              <span>{isKo ? 'GitHub 열기' : 'Open GitHub'}</span>
            </button>
          </div>

          {/* Release Notes */}
          {updateInfo.hasUpdate && updateInfo.releaseNotes && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold opacity-70">
                {isKo ? '변경 사항' : 'Release Notes'}
              </div>
              <div className={`max-h-40 overflow-y-auto p-3 rounded-xl border text-[11.5px] whitespace-pre-wrap leading-relaxed custom-scrollbar ${
                isLight ? 'bg-slate-50 border-slate-200 text-slate-700' : 'bg-black/30 border-white/10 text-slate-300'
              }`}>
                {updateInfo.releaseNotes}
              </div>
            </div>
          )}

          {/* Status / Error */}
          {statusMessage && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-semibold">
              {statusMessage}
            </div>
          )}
          {errorMessage && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-semibold">
              {errorMessage}
            </div>
          )}

          {/* Download Progress */}
          {isDownloading && progress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span>{isKo ? '설치 파일 다운로드 중...' : 'Downloading installer...'}</span>
                <span className="font-bold text-indigo-500">
                  {progress.percent}% {progress.totalBytes > 0 ? `(${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)})` : ''}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-500/20 overflow-hidden">
                <div
                  className="h-full bg-indigo-500 transition-all duration-200"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {/* Confirmation Step */}
          {updateInfo.hasUpdate && isConfirming && !isDownloading && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
              <p className="font-bold text-amber-500">
                {isKo ? '자동 셀프 업데이트를 진행할까요?' : 'Proceed with self-update?'}
              </p>
              <p className="opacity-80 text-[11px]">
                {isKo
                  ? `최신 설치 파일(${updateInfo.assetName || 'Setup.exe'})을 다운로드한 뒤 기존 앱을 종료하고 설치를 진행합니다.`
                  : `Downloads ${updateInfo.assetName || 'Setup.exe'}, closes this app, and runs the installer.`}
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className={`px-5 py-3.5 border-t flex items-center justify-end gap-2 ${
          isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-white/10'
        }`}>
          {!isDownloading && (
            <button
              type="button"
              onClick={() => {
                setIsConfirming(false);
                setIsOpen(false);
              }}
              className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                isLight
                  ? 'bg-white border-slate-200 hover:bg-slate-100 text-slate-700'
                  : 'bg-white/5 border-white/10 hover:bg-white/10 text-slate-300'
              }`}
            >
              {updateInfo.hasUpdate ? (isKo ? '나중에' : 'Later') : (isKo ? '닫기' : 'Close')}
            </button>
          )}

          {updateInfo.hasUpdate && !isDownloading && !isConfirming && (
            <button
              type="button"
              onClick={() => {
                if (window.electron?.downloadAndRunUpdate && updateInfo.assetUrl) {
                  setIsConfirming(true);
                } else {
                  void handleOpenUrl(releaseUrl);
                }
              }}
              className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isKo ? '업데이트' : 'Update'}</span>
            </button>
          )}

          {updateInfo.hasUpdate && isConfirming && !isDownloading && (
            <button
              type="button"
              onClick={() => void handleStartUpdate()}
              className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isKo ? '확인 및 업데이트 실행' : 'Confirm & Install'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AutoUpdateModal;
