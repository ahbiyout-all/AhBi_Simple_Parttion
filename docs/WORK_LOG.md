# 🛠 AhBi_Simple_Parttion 작업 로그 (Work Log)

- **최신 버전**: `v2.2.2`
- **최종 업데이트**: 2026-12-28
- **개발자**: AhBiYout ((주)청운정보시스템)

---

## 2026-12-28 — v2.2.2 심층 감사(Self-Reflection & Deep Audit)·오류 수정·보안 강화·문서/버전 동기화 로그

- `main.js`: `setWindowOpenHandler` 팝업 차단 및 허용 HTTPS 외부 오픈, `save-file` 파일명 정제 및 `path.resolve` 경계 검증, `check-github-update` 자동 업데이트 필터 `Lite` 제외.
- `src-tauri/src/lib.rs`: 미사용 레거시 초기화 스크립트(`__TAURI_STANDALONE_MODE__`, `__TAURI_STANDALONE_TAB__`) 제거.
- `src/services/nvmeSmartService.ts`: `Number(null) === 0` 오매칭 방어, `Number.isFinite(diskNum)` 가드, 오래된 버전 주석 제거.
- `src/tabs/NvmeSmartTab.tsx`: `hasPowerShellEnvRef` 적용으로 재로딩 깜빡임 제거, 실패한 백그라운드 폴링 시 표시 시각(`lastUpdated`) 오갱신 방지.
- `src/lib/winpeDialog.ts`, `src/services/diskOperationsEngine.ts`: `autofocus` 속성 수정 및 오래된 버전 주석 제거.
- `scripts/sync_version.js`: SemVer 형식 검증 및 `package-lock.json` 루트 버전 자동 동기화 추가.
- `npm audit --omit=dev` 확인(취약점 0건), `node scripts/sync_version.js 2.2.2` 실행(17개 파일 + `github_sync.bat`/`github_release.bat` `v2.1.0` 잔재 해소), `README.md` 및 `docs/` 문서 전체 현행화.

---

## 2026-12-28 — v2.2.1 NVMe S.M.A.R.T. 10초 백그라운드 자동 갱신 최적화 로그

- `src/services/nvmeSmartService.ts`: `SmartProbeOptions` 및 `prefetchRawDrivesList()` 추가, 주기당 IOCTL 스캔 1회 공유 및 백그라운드 갱신 시 Tier 2 PowerShell 생략 경로 구현.
- `src/tabs/NvmeSmartTab.tsx`: 기본 폴링 주기 `10초` 추가 및 `safeStorage` 영구 저장, 비중첩 `setTimeout` 스케줄러, `visibilitychange` 일시 중지/즉시 복귀 갱신, 헤더 실시간 펄스 표시 추가.
- `scripts/sync_version.js 2.2.1` 실행 및 `package-lock.json`, `docs/` 문서 동기화 완료.

---

## 2026-12-28 — v2.2.0 실무 정직화·안전 경고 강화·중복 UI/엔진 통합·레거시 상태 제거 로그

- `SecureWipeModal.tsx`, `DiskCloneModal.tsx`, `BareMetalBackupModal.tsx`, `DiskAlignmentModal.tsx`, `MbrToGptModal.tsx`: SSD/NVMe 완전 삭제 비보장 경고 및 HDD 전용 표기, 라이브 Windows(`!isWinPE`) OS 복제/캡처 경고 배너, 읽기 전용 정렬 점검 명시, `mbr2gpt.exe` 사전 조건 안내 추가.
- `App.tsx`, `ModalMinimizedDock.tsx`: `App.tsx` 중복 최소화 독 및 `getModalTitle` 제거, `ModalMinimizedDock.tsx`에 v2.x 모달 메타데이터 통합 등록.
- `DiskSmartModal.tsx`, `Header.tsx`: `DiskSmartModal`을 `nvmeSmartService.ts`(`probeDriveSmart`) 공용 엔진으로 리팩터링, 상단 메뉴 `smart_scan` 및 중복 검색 항목을 `'smart'` 탭으로 단일화.
- `useAppStore.ts`, `types.ts`, `Header.tsx`, `ActionCard.tsx`, `App.tsx`: `envFilter`/`EnvironmentFilter`, `isStandalone`/`standaloneTab`, `isRamAccelerated`, `navigationStyle` 제거.
- `scripts/sync_version.js 2.2.0` 실행 및 `package-lock.json` 루트 버전, `docs/` 문서 동기화 완료.

---

## 2026-12-27 — v2.1.0 전용 NVMe S.M.A.R.T. 헬스 모니터링 탭 추가 로그

- `src/services/nvmeSmartService.ts`: C++ IOCTL(Tier 1) + PowerShell/WMI(Tier 2) 텔레메트리 수집기, `safeStorage` 기반 60개 샘플 링 버퍼, 웹 미리보기 시뮬레이션 시드(데스크톱 실패 시 가짜 데이터 반환 금지), CSV 내보내기 구현.
- `src/components/smart/SmartTrendCharts.tsx`: 무의존 반응형 SVG `TemperatureTrendChart`(55°C/65°C 임계선) 및 `WearLevelTrendChart`(80% 경고선) 추가.
- `src/tabs/NvmeSmartTab.tsx`: 드라이브 필터(`NVMe만`/`전체`), 자동 폴링, KPI 요약, 추이 차트, 섹터 오류 매트릭스, 경고 배너 통합.
- `src/types.ts`, `src/store/useAppStore.ts`, `src/App.tsx`, `src/components/Header.tsx`: `'smart'` 탭 라우팅, 상단 탭 스위처, 드롭다운 및 `Ctrl+K` 전역 검색 등록.
- `scripts/sync_version.js 2.1.0` 실행 및 `docs/` 문서 동기화 완료.

---

## 2026-12-27 — v2.0.1 자아성찰·심층 감사 오류 수정 및 버전/문서 동기화 로그

- `src/services/diskOperationsEngine.ts`: `primaryDisk` 파괴적/시스템 디스크 우선 선정, `buildAutoBackupScript` 직접 `bcdedit.exe` 호출 및 로캘 안전 CMD 타임스탬프, `auditDiskAlignment` `offset === 0` 집계 누락 수정, `validateMbr2Gpt` `hasOsLike` 반영, ``"`$RECYCLE.BIN"`` 이스케이프·CMD `errorlevel 8` 차단, `extractUsedDriveLetters`/`pickFreeDriveLetter`/`normalizeWinDir`/`sanitizeBackupName` 도입, DoD 3-Pass 단계별 종료 코드 검증 및 비-재파티션 `bcdboot` 교정.
- `src/components/disk/*.tsx`: `PendingChangesDiffModal`(`rem` 주석·라이트 모드 대비·`flex` 막대), `TechnicianSuiteBar`(동적 `APP_VERSION`·대비), `MbrToGptModal`/`SecureWipeModal`(복사 대상 일치), `DiskCloneModal`(`sourceLetter` 자동 추론·동일 문자 차단), `BareMetalBackupModal`(절대 경로 검증), `DiskAlignmentModal`(stale 선택 해제).
- `src/components/modals/disk/ImagingProgressModal.tsx`: `sawRealPercent` 상태화, `taskkill` 단어 경계 정규식, `hasStartedRef` 초기화, 8초 취소 폴백 추가.
- `scripts/sync_version.js 2.0.1` 실행 및 `docs/` 문서 최신화 완료.

---

## 2026-12-27 — v2.0.0 메이저 리팩터링(드라이런 비교·실시간 스트리밍·WinPE 5종 도구) 로그

- `src/services/diskOperationsEngine.ts`: 위험도 분석기(`analyzePendingRisk`), BCD/파티션 자동 백업(`buildAutoBackupScript`), 4K/1MB 정렬 감사기, MBR2GPT 사전 검증/스크립트, OS 복제, Zero-Fill 완전 삭제, 베어메탈 백업/복원 엔진 신규 구축.
- `src/components/disk/`: `PendingChangesDiffModal.tsx`, `TechnicianSuiteBar.tsx`, `DiskAlignmentModal.tsx`, `MbrToGptModal.tsx`, `DiskCloneModal.tsx`, `SecureWipeModal.tsx`, `BareMetalBackupModal.tsx` 7개 모듈 분리 추가.
- `src/components/modals/disk/ImagingProgressModal.tsx`: 실시간 콘솔 로그 스트리밍, 백분율 정규식 파서, 로그 복사/저장, `taskkill /T /F /IM` 프로세스 트리 중단 업그레이드.
- `DiskTab.tsx`, `ModalRenderer.tsx`, `useModalStore.ts`, `App.tsx`, `Header.tsx`: `handleApplyPendingOps()` → `PENDING_DIFF_PREVIEW` 게이트 연결, `dragResize` 힌트 보강, 전역 검색(`Ctrl+K`) 및 독 타이틀 연동.
- `scripts/sync_version.js 2.0.0` 실행 및 `docs/` 문서 동기화 완료.

---

## 2026-12-27 — v1.0.5 네이티브 디코딩·DiskPart 오류 판별·명령 큐·VSS/모달 결함 수정 로그

- `src/services/ahbiyout-core.cpp`: `EnsureUtf8FromProcessBytes()`(UTF-16LE/UTF-8 BOM/OEM/ACP → UTF-8) 및 `HasDiskpartError()`(ASCII `\uXXXX` 한글 패턴 포함) 추가, `diskpart-exec` 내부 실패 오판 교정, `<cstring>` 명시 추가.
- `src-tauri/src/lib.rs`: `kernel32` `MultiByteToWideChar` 기반 `decode_process_bytes()` 도입(외부 크레이트 무추가), `SaveFileResult`(`path` 필드 반환), WinPE `X:\Windows\Temp` 기본 경로 및 `sanitize_filename()` 경로 순회 차단 적용.
- `src/services/systemApi.ts`: `runPowerShell` `.catch` 자동 재시도 제거 및 JS 안전 타임아웃(`190s`/`3660s`)을 네이티브 프로세스 종료 타임아웃 상위로 정렬.
- `WimCaptureModal.tsx`, `CreatePartitionModal.tsx`, `ModalRenderer.tsx`, `WimExportModal.tsx`, `ResizePartitionModal.tsx`, `VSSStatusMonitor.tsx`, `VssManagerModal.tsx`, `DiskTab.tsx`, `useSystem.ts`: VSS `StartType` 검사 및 보조 드라이브 탐색, `CreatePartitionModal` `NaN`/`Primary` 수정, `restoreFiles` `exit 1`·동적 로그 경로, `StartMode` `'Auto'` → `'Automatic'` 정규화, 우회 저장소 `OnVolume` 전달, VSS 폴백 `$LASTEXITCODE`·JSON 추출, `hasPowerShell` deps 및 stale closure 수정.
- `scripts/sync_version.js 1.0.5` 실행 및 `docs/` 문서 최신화 완료.

---

## 2026-12-27 — v1.0.4 자아성찰·심층 감사 오류 일괄 수정 및 문서/버전 동기화 로그

- `src/services/partitionPendingEngine.ts`: `case 'create'`(Recovery)/`case 'format'`(볼륨 레이블) PowerShell `| diskpart` 내부 미이스케이프 따옴표 파싱 오류를 `dpCmds` 단일 소스 + ``"`"` `` 이스케이프로 수정, `case 'delete'` 보호된 GPT `set id` 폴백을 `catch` 내부로 이동해 `$LASTEXITCODE` 잔류 오작동 제거, `case 'letter'` 폴더 마운트 따옴표 이스케이프 교정.
- `src/services/powerShellCommands.ts`: 한글 `vssadmin list shadowstorage` 빈 결과 감지, `New-ItemProperty -PropertyType DWord -Force` 교정, `Enable-ComputerRestore -Drive "$env:SystemDrive\\"` 끝 역슬래시 추가.
- `src/services/systemBootstrapper.ts`: Desktop 패스트패스 및 CMD 폴백을 Electron + Tauri 공용으로 확장.
- `src/tabs/DiskTab.tsx`: `bcdboot` CMD 폴백 `^&` → `&` 교정 및 WinPE 직접 모드 드라이브 문자 없는 `rename` 경고 로그 추가.
- `BootRepairWizardModal.tsx`, `ChkdskWizardModal.tsx`, `IsoManagerModal.tsx`, `ChangeLetterModal.tsx`, `FormatPartitionModal.tsx`: 드라이브 문자 엄격 정규화·UNC 가드, `bootrec /rebuildbcd` 비대화형 `'A'` 파이프, CHKDSK `-Verb RunAs` 폴백·오류 배너·재오픈 초기화, ISO 다중 볼륨 JSON 처리·오류 배너, `safeParams.part` 통일 및 빈 마운트 경로 가드 적용.
- `src/native/AhBiBcdBoot.cpp`, `AhBiVssLite.cpp`, `src/services/ahbiyout-core.cpp`: `wsprintfW` 및 `MAX_PATH` 미검증 `wcscpy_s`/`swprintf_s`를 `_snwprintf_s(..., _TRUNCATE, ...)` / `wcsncpy_s` / `swprintf_s`로 교체(`maxLogLen` 준수).
- `scripts/sync_version.js 1.0.4` 실행 및 `docs/`(`PATCH_NOTES.md`, `WORK_LOG.md`, `ARCHITECTURE.md`) 동기화 완료.

---

## 2026-12-27 — v1.0.3 심층 감사 결함 13건 수정 및 런타임·네이티브 하드닝 로그

- `main.js`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src/services/ahbiyout-core.cpp`, `src/services/systemApi.ts`: 장시간 작업 60분 동적 타임아웃 적용, `ExtractShellCommand` PowerShell 우선 선택, Tauri 네이티브 `run_cmd` 추가 및 `diskpartScripts`/CMD 폴백 연동, 스텁 PE `MZ` 헤더 검증, UAC 취소 시 중복 프롬프트 차단.
- `src/native/AhBiDiskRaw.cpp`, `AhBiSysRestore.cpp`, `AhBiBcdBoot.cpp`: NVMe SMART 프로토콜 상수 `3` 교정 및 `extentLength` 매칭 추가, `RunProcessSilent` 동적 버퍼·타임아웃 프로세스 종료·`SystemDrive` 판별 적용, `wsprintfW` → `swprintf_s` 교체.
- `src/tabs/DiskTab.tsx`, `ImagingProgressModal.tsx`, `VssManagerModal.tsx`, `diskService.ts`: 이미징 진행 모달 리렌더 타이머 정지 수정, VSS 기본 폴백 검증·한글 `vssadmin`/`fsutil` 파싱·`C`–`Z` 스캔·끝 `\` 키 정규화, `runExternal` 완료 오판 정정, `handleBootRepair`/`handleRebuildBcd`/`handleBcdRestore`/VHD/Export 경로 이스케이프 및 비대화형 행 방지, Tauri `diskService` 환경 감지 연동.
- `scripts/sync_version.js 1.0.3` 실행 및 `docs/` 문서 동기화 완료.

---

## 2026-12-27 — v1.0.2 전체 감사 결함 10건 수정 및 백엔드 하드닝 로그

- `src/tabs/DiskTab.tsx`: WIM 캡처 `CaptureDir` 정규화·CMD 안내 보완, WIM 적용 인덱스 인자 연동, 수동 EFI `bcdboot` 경로 정규화, ISO/VHD 단일 JSON 파싱 및 동기 실행 전환, VSS 동기 브리지(`runVssSyncCommand`) 및 Tauri `diskpart` 순차 실행 허용 적용.
- `src/services/partitionPendingEngine.ts`, `VssManagerModal.tsx`, `ModalRenderer.tsx`: `recovery` 파티션 생성(`set id` / GPT 속성) 지원, `defaultFetchShadowStorage` 실데이터 EN/KO 파서 교체, `DISK_BATCH_CREATE` 폴백 `win11_standard` 정렬.
- `src/services/systemApi.ts`, `main.js`, `src-tauri/src/lib.rs`, `src/native/AhBiFileUnlock.cpp`, `package.json`: Tauri `getRuntimeEnv`/`getNativeDiskInfo` 연결, `main.js` `diskpart` UTF-16LE BOM·사이드카 120s 타임아웃 추가, Tauri `spawn_blocking` + 타임아웃 + WinPE 관리자 판별 + UAC 실패 가드 적용, `AhBiFileUnlock.cpp` `TerminateThread` 제거 및 종료 실패 반환 수정, NSIS 바탕화면 바로가기 프롬프트 충돌 해결.
- `scripts/sync_version.js 1.0.2` 실행 및 `docs/` 문서 최신화 완료.

---

## 2026-12-27 — v1.0.1 자아성찰(Self-Reflection & Deep Audit) 및 문서 정비 로그

- `src/native/AhBiSysRestore.cpp`, `AhBiVssLite.cpp`, `AhBiBcdBoot.cpp`, `src/services/ahbiyout-core.cpp`: 블로킹 `ReadFile` 데드락 제거(`PeekNamedPipe` + 타임아웃 + `TerminateProcess`), `swprintf_s` 버퍼 오버플로 제거, 오프라인 `RegSaveKeyExW` 오작동 차단, `diskpart /s` UTF-16LE BOM 저장, 미지원 액션 종료 코드 `1` 정렬.
- `src/services/powerShellCommands.ts`, `src/tabs/DiskTab.tsx`: 시스템 복원 `C:` 하드코딩 제거 및 Win11 초기화/BCDBoot CMD 폴백의 동적 디스크·빈 드라이브 문자 선택 적용.
- `docs/ARCHITECTURE.md` 신규 작성, `docs/PATCH_NOTES.md`·`docs/WORK_LOG.md` 갱신, `scripts/sync_version.js 1.0.1`로 전수 동기화.

---

## 2026-12-27 — v1.0.0 버전 초기화 및 감사 결함 일괄 수정 로그

- 모든 버전 동기화 대상 파일 및 `src-tauri/Cargo.toml`, `install.bat`, `scripts/export_github_core.js`, `README.md`, `docs/PATCH_NOTES.md`를 `v1.0.0` 기준으로 초기화하고 `scripts/sync_version.js`에 동기화 대상을 보강.
- `DiskSmartModal.tsx`: C++ `querySmart()` 반환 JSON(`rawDetail.output`) 미파싱 결함 및 실패 응답 오판 수정.
- `BootRepairWizardModal.tsx`: 기본 `ALL` 모드 UEFI ESP 자동 마운트·보호 가드 추가 및 `bootrec /rebuildbcd` 실패 결과 표시 수정.
- `VSSStatusMonitor.tsx`, `ModalRenderer.tsx`: 복구 액션 결과 검증/로그 출력, `'C:'` 하드코딩 제거(`targetDrive` 연동), 데스크톱 핸들러 누락 시 모의 정상 응답 차단.
- `systemApi.ts`, `App.tsx`, `partitionPendingEngine.ts`, `.github/workflows/release.yml`, `installer.nsh`: Tauri 권한 상승 이스케이프/종료 가드, RAM 종료 정리 메타문자/대기 처리, 배치 레이아웃 빈 드라이브 문자 자동 선택, CI `--publish never`/산출물 검증/태그 검증, NSIS 제거 플래그 분기 및 바로가기 선택 확인 적용.
