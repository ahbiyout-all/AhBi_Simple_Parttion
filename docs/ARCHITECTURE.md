# 🏗 AhBi_Simple_Parttion 아키텍처 및 운영 가이드

- **기준 버전**: `v2.2.2`
- **최종 업데이트**: 2026-12-28
- **개발자**: AhBiYout ((주)청운정보시스템)

---

## 1. 런타임 계층 구조

AhBi_Simple_Parttion은 Windows 및 PowerShell 없는 최소 WinPE 환경을 모두 지원하는 PC 전용 데스크톱 애플리케이션입니다.

1. **프런트엔드 (React + TypeScript + Vite + Tailwind)**
   - `src/tabs/DiskTab.tsx`: 디스크·파티션 시각 맵(드래그 리사이즈), 대기 작업 큐(Undo/Redo), `PENDING_DIFF_PREVIEW` 안전 적용 게이트, WIM/VHD/ISO/VSS 워크플로.
   - `src/tabs/NvmeSmartTab.tsx`: 전용 NVMe S.M.A.R.T. 헬스 모니터링 탭(드라이브 필터, 기본 10초 백그라운드 비중첩 `setTimeout` 폴링, `visibilitychange` 일시 중지/즉시 복귀 갱신, `hasPowerShellEnvRef` 기반 무깜빡임 초기화, KPI 요약, 섹터 오류 매트릭스, CSV 내보내기).
   - `src/components/smart/SmartTrendCharts.tsx`: 무의존 반응형 SVG 온도(`55°C`/`65°C` 임계선) 및 웨어 레벨링(`80%` 경고선) 추이 차트.
   - `src/components/disk/`: v2.0.0 모듈화 UI(`TechnicianSuiteBar`, `PendingChangesDiffModal`, `DiskAlignmentModal`, `MbrToGptModal`, `DiskCloneModal`, `SecureWipeModal`, `BareMetalBackupModal`).
   - `src/components/modals/`: 작업별 모달(`disk/` — 스트리밍 `ImagingProgressModal`, `probeDriveSmart` 공용 `DiskSmartModal` 포함, `repair/`, `shell/`), 단일 최소화 독 `ModalMinimizedDock.tsx`, `ModalRenderer.tsx` 브리지(`ahbi:disk-action`).
   - `src/services/systemApi.ts`: Electron / Tauri / 웹 미리보기 통합 IPC 계층, 비재시도 직렬 명령 큐(JS 안전 타임아웃 190초/61분, 네이티브 타임아웃 상위 정렬).
   - `src/services/nvmeSmartService.ts`: IOCTL/PowerShell 2계층 단일 S.M.A.R.T. 수집기(`NvmeSmartTab` 및 `DiskSmartModal` 공용), 주기당 1회 `prefetchRawDrivesList()`, 백그라운드 고속 경로(`fastBackground`), `safeStorage` 기반 60개 샘플 추이 저장 및 CSV 내보내기.
   - `src/services/partitionPendingEngine.ts`: 비파괴 미리보기 적용 및 충돌 없는 `diskpart`/PowerShell 스크립트 생성.
   - `src/services/diskOperationsEngine.ts`: 위험도 분석·BCD/파티션 자동 백업·4K 정렬 감사·MBR2GPT·OS 복제·보안 삭제·베어메탈 백업/복원 엔진.
   - `src/lib/winpeDialog.ts`: `window.alert`/`confirm`/`prompt`를 대체하는 인라인 UI 다이얼로그 및 파일 탐색기(`escapeHtml` 이스케이프 적용).
2. **데스크톱 셸 (Electron `main.js` / Tauri `src-tauri/src/lib.rs`)**
   - `main.js`: PowerShell·CMD(`windowsVerbatimArguments: true`)·`diskpart` UTF-16LE BOM 실행 및 볼륨 파싱·C++ 사이드카(장시간 작업 60분/일반 120초 타임아웃)·팝업 차단(`setWindowOpenHandler`)·`save-file` 경로 순회 방어·자동 업데이트(PE 헤더 및 SHA-256 검증, `Lite` 바이너리 제외).
   - `src-tauri/src/lib.rs`: `spawn_blocking` + 동적 타임아웃(60분/180초) 기반 PowerShell·네이티브 `run_cmd`·PE 헤더 검증 사이드카 실행, `MultiByteToWideChar` 기반 CP949/OEM/UTF-16LE 디코딩, `save_file` 경로 순회 차단 및 WinPE 램디스크 기본 경로, WinPE/`fltmc` 관리자 판별, UAC 취소 중복 방지.
3. **네이티브 Win32 C++ 코어 (`bin/ahbiyout_core.exe`)**
   - `src/services/ahbiyout-core.cpp`: UTF-8 CLI 진입점, PowerShell 우선 라우팅(`HasPowerShellExecutable`), `PeekNamedPipe` + 동적 타임아웃 파이프 실행, OEM/ACP/UTF-16LE → UTF-8 정규화, UTF-16LE BOM `diskpart /s` 임시 스크립트 실행 및 영문/한글 오류 문구 판별(`HasDiskpartError`).
   - `src/native/AhBiDiskRaw.cpp`: IOCTL 물리 디스크 토폴로지(`extentLength` 매칭) 및 NVMe(`ProtocolTypeNvme = 3`) SMART 조회.
   - `src/native/AhBiVssLite.cpp`: 잠긴 파일 복사(`_TRUNCATE` 경로 안전 복사), 실행 OS 드라이브 한정 `RegSaveKeyExW` 하이브 백업, 타임아웃 적용 `vssadmin` 스냅샷 조회.
   - `src/native/AhBiBcdBoot.cpp`: UEFI/BIOS 감지(`_snwprintf_s` `maxLogLen` 버퍼 보호), ESP 마운트/해제, `bcdboot` 실행 및 타임아웃 종료.
   - `src/native/AhBiSysRestore.cpp`: `srclient.dll` 기반 복원 지점 생성/삭제, 동적 버퍼/타임아웃 종료 기반 `RunProcessSilent`, `SystemDrive` 연동 상태 조회 및 레지스트리/서비스 복구.

---

## 2. WinPE & 최소 환경 안전 원칙

- **PowerShell 무의존 실행**: `systemBootstrapper.ts`에서 Electron/Tauri 공용 런타임 패스트패스로 환경을 판별하며, PowerShell 부재 시 C++ IOCTL 및 `cmd.exe` / `diskpart /s` 경로로 분기합니다.
- **램디스크 격리**: WinPE 감지 시 임시 스크립트 및 로그는 `X:\Windows\Temp` 경로만 사용하며 대상 OS 드라이브를 오염시키지 않습니다.
- **오프라인 하이브 보호**: `AhBiVss_CopyLockedFile()`은 요청 경로 드라이브가 실행 중인 OS 드라이브와 일치할 때만 라이브 `RegSaveKeyExW` 폴백을 수행합니다.
- **가짜 정상 응답 금지**: 데스크톱(Electron/Tauri) 모드에서 네이티브/진단 핸들러 실패 시 모의 정상 데이터를 반환하지 않고 실제 오류를 표시합니다.

---

## 3. 버전 관리 (SemVer 2.0.0 & SSoT) 및 이중 배포

`node scripts/sync_version.js X.Y.Z` 실행 시 SemVer 형식 검증 후 다음 파일들이 일괄 동기화됩니다:

- `package.json`, `package-lock.json` (루트 및 `packages[""]`), `public/config.json`, `public/module-manifest.json`
- `src/constants.tsx` (`APP_VERSION`), `src/components/Header.tsx` (`v{APP_VERSION}`)
- `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`
- `installer.nsh`, `AhBi_Simple_Parttion.iss`, `README.md`
- `build.bat`, `build_installer.bat`, `build_release.bat`, `build_tauri_modules.bat`, `install.bat`, `github_sync.bat`, `github_release.bat`
- `scripts/export_github_core.js`

GitHub Actions(`.github/workflows/release.yml`)는 릴리즈당 **대용량 Full**(Electron Inno Setup / NSIS)과 **초경량 Lite**(Tauri/Rust WebView2 단일 EXE / NSIS) 및 `ahbiyout_core-vX.Y.Z.exe`를 함께 스테이징·배포합니다.

문서 기록 대상: `docs/PATCH_NOTES.md`, `docs/WORK_LOG.md`, `docs/ARCHITECTURE.md`.
