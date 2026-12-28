# 🛠 AhBi_Simple_Parttion v2.2.2 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v2.2.2 (심층 감사 오류 수정, 데스크톱 보안·업데이트 경로 강화, SSoT 버전 동기화 및 문서 정비)
- **배포일**: 2026년 12월 28일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. Electron / Tauri 데스크톱 보안 및 업데이트 정합성 강화
- **`main.js` (`setWindowOpenHandler`)**: 임의의 팝업 창 생성을 차단해 신뢰되지 않은 페이지에 `preload.js`가 노출되지 않도록 보호하고, 허용된 HTTPS 도메인만 외부 브라우저로 안전하게 열도록 변경했습니다.
- **`main.js` (`save-file`)**: 저장 파일명에 `path.basename` 및 금지 문자 제거를 적용하고, `path.resolve` + `path.sep` 경계 검증을 추가해 지정 디렉터리 외부 쓰기를 차단했습니다.
- **`main.js` (`check-github-update`)**: 대용량 Full(Electron)과 초경량 Lite(Tauri) 동시 배포 환경에서 Electron 자동 업데이터가 `Lite` 바이너리를 잘못 선택하지 않도록 폴백 필터에서 `Lite`를 제외했습니다.
- **`src-tauri/src/lib.rs`**: v2.2.0에서 제거된 미사용 전역 주입 스크립트(`__TAURI_STANDALONE_MODE__`, `__TAURI_STANDALONE_TAB__`)를 정리했습니다.

### 2. S.M.A.R.T. 수집·UI 버그 수정
- **`src/services/nvmeSmartService.ts`**: IOCTL 드라이브 인덱스 매칭 시 `null`이 `0`으로 강제 변환되어 Disk 0에 오매칭되는 버그를 수정하고, `diskNum`이 비유한 값(`NaN`/`Infinity`)일 때 PowerShell 스크립트 오류를 방지했습니다. 헤더의 오래된 버전 주석도 제거했습니다.
- **`src/tabs/NvmeSmartTab.tsx`**: `hasPowerShellEnv`를 `ref`로 참조하도록 변경해 비동기 환경 감지 완료 시 디스크 목록이 재로딩·깜빡이는 현상을 제거했습니다. 또한 실제 스냅샷이 수신될 때만 헤더의 마지막 갱신 시각을 갱신해 실패한 폴링이 성공처럼 보이지 않게 개선했습니다.
- **`src/lib/winpeDialog.ts`**: 파일 탐색기 입력창의 잘못된 `focus` 속성을 표준 `autofocus`로 수정했습니다.

### 3. SSoT 버전 관리 및 문서 정비
- **`scripts/sync_version.js`**: CLI 버전 형식(SemVer) 검증을 추가하고 `package-lock.json` 루트 버전을 자동 동기화하도록 확장했습니다. `github_sync.bat`·`github_release.bat`의 오래된 `v2.1.0` 잔재를 `v2.2.2`로 일괄 정렬했습니다.
- **`src/services/diskOperationsEngine.ts`**: 드리프트를 유발하던 하드코딩 버전 주석(`v2.0.0`)을 제거했습니다.
- **`README.md`, `docs/ARCHITECTURE.md`, `docs/WORK_LOG.md`, `docs/PATCH_NOTES.md`**: NVMe S.M.A.R.T. 10초 백그라운드 모니터링, 대용량 Full + 초경량 Lite 이중 릴리즈 파이프라인, 보안 경계 및 버전 동기화 범위를 최신 상태로 반영했습니다.

---

# 🛠 AhBi_Simple_Parttion v2.2.1 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v2.2.1 (NVMe S.M.A.R.T. 10초 백그라운드 자동 갱신 최적화)
- **배포일**: 2026년 12월 28일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. NVMe S.M.A.R.T. 10초 자동 백그라운드 폴링 최적화
- **`src/services/nvmeSmartService.ts`**: `prefetchRawDrivesList()`를 추가하여 주기당 `nativeDiskRaw.scanDrives()` IOCTL 호출을 드라이브 수만큼 반복하지 않고 1회로 단일화했습니다. 백그라운드 폴링(`fastBackground: true`) 시 IOCTL에서 온도와 웨어 레벨링 수치가 이미 확보되면 불필요한 Tier 2 PowerShell 프로세스 실행을 건너뜁니다.
- **`src/tabs/NvmeSmartTab.tsx`**: 기본 자동 갱신 주기를 `10초`(`10000ms`)로 설정하고 `safeStorage`에 사용자 선택값을 유지합니다. 중복 실행을 방지하는 자기 재예약 `setTimeout` 체인, 비활성 탭 일시 중지 및 복귀 시 즉시 동기화(`visibilitychange`), 헤더 실시간 갱신 표시 점을 추가했습니다.

---

# 🛠 AhBi_Simple_Parttion v2.2.0 (마이너) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v2.2.0 (실무 한계 정직화·안전 경고 강화, 중복 UI/SMART 엔진 통합, 미사용 레거시 상태 제거)
- **배포일**: 2026년 12월 28일
- **구분**: 마이너(MINOR)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 실무 한계 정직화 및 라이브 OS 안전 경고 강화
- **SecureWipeModal**: `3-Pass 보안 삭제`를 `3-Pass (HDD 전용 / 최선 노력)`으로 정정하고, SSD/NVMe 감지 시 웨어레벨링·오버프로비저닝으로 인해 `clean all` / `cipher /w` 완전 삭제가 보증되지 않으며 TBW 수명만 소모한다는 경고 배너 및 WinPE `cipher.exe` 누락 가능성 안내를 추가했습니다.
- **DiskCloneModal**: WinPE 외부(`!isWinPE`)에서 실행 중인 OS 드라이브(`C:` 또는 `IsSystemDisk`)를 `robocopy`로 직접 복제하려 할 때 VSS 미사용으로 인한 잠긴 파일 누락·불일치 경고 배너를 표시합니다.
- **BareMetalBackupModal**: WinPE 외부(`!isWinPE`)에서 활성 `C:` 드라이브를 `dism /Capture-Image`로 캡처하려 할 때 경고 배너를 표시하고 WIM 캡처 마법사와 동일한 DISM 엔진임을 명시했습니다.
- **DiskAlignmentModal**: 제목 및 설명을 **파티션 4K / 1MB 정렬 점검 (읽기 전용 진단)**으로 정정하고, 파티션을 제자리에서 이동하지 않으며 Windows Vista 이상은 기본 1MB 정렬됨을 안내했습니다.
- **MbrToGptModal**: `mbr2gpt.exe` 실제 사전 요구사항(Windows 10 1703+, BitLocker 해제/일시중지, 주 파티션 최대 3개, 100MB 이상 여유 공간, WinRE 구조 제약, 변환 후 BIOS → UEFI 전환) 안내 박스를 추가했습니다.

### 2. 중복 UI 및 S.M.A.R.T. 엔진 통합
- **최소화 독 단일화**: `App.tsx`의 중복 최소화 독 렌더링 블록 및 `getModalTitle()` 헬퍼를 제거하고 `ModalMinimizedDock.tsx` 하나로 통합했습니다. `PENDING_DIFF_PREVIEW`, `DISK_MBR2GPT`, `DISK_ALIGNMENT`, `DISK_CLONE`, `DISK_SECURE_WIPE`, `BAREMETAL_BACKUP`, `HELP_DETAIL` 메타데이터를 추가했습니다.
- **S.M.A.R.T. 단일 엔진화**: `DiskSmartModal.tsx`의 중복 IOCTL/PowerShell 조회 코드를 제거하고 `nvmeSmartService.ts`의 `probeDriveSmart()` 공용 엔진으로 통합했습니다. 상단 메뉴 `smart_scan` 및 중복 검색 항목을 전용 `NVMe SMART 헬스 모니터` 탭(`'smart'`)으로 단일화했습니다.

### 3. 미사용 레거시 상태 및 잔재 제거
- `useAppStore.ts`, `types.ts`, `Header.tsx`, `ActionCard.tsx`, `App.tsx`에서 더 이상 실효성이 없는 `envFilter` (`EnvironmentFilter`), `isStandalone` / `standaloneTab`, `isRamAccelerated`, `navigationStyle` 상태를 전면 제거했습니다.

---

# 🛠 AhBi_Simple_Parttion v2.1.0 (마이너) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v2.1.0 (전용 NVMe S.M.A.R.T. 헬스 모니터링 탭 추가: 웨어 레벨링 소모율 및 온도 추이 차트, 로컬 이력 저장, 자동 폴링 및 CSV 내보내기)
- **배포일**: 2026년 12월 27일
- **구분**: 마이너(MINOR)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. NVMe S.M.A.R.T. 텔레메트리 서비스 (`src/services/nvmeSmartService.ts`)
- **2계층 실시간 수집**: WinPE/Windows 환경에서 Tier 1 네이티브 C++ IOCTL(`disk-raw-scan`, `disk-raw-smart`) 및 Tier 2 PowerShell(`Get-PhysicalDisk`, `Get-StorageReliabilityCounter`, `MSStorageDriver_FailurePredictStatus`) 순서로 실제 센서 값을 조회합니다. 데스크톱에서 실패 시 가짜 정상 데이터를 생성하지 않고 실제 오류를 반환합니다.
- **로컬 추이 이력 저장**: `safeStorage`(`localStorage`)에 드라이브별 최대 60개 샘플(`ahbi_nvme_smart_history_v1`)을 기록하고, CSV 내보내기 및 드라이브별 기록 초기화를 지원합니다.
- **웹 미리보기 분리**: Electron/Tauri 브리지가 없는 브라우저 미리보기 환경에서만 시뮬레이션 추이 곡선과 `PREVIEW / SIMULATED` 배지를 명시적으로 표시합니다.

### 2. 반응형 SVG 추이 차트 (`src/components/smart/SmartTrendCharts.tsx`)
- 외부 차트 라이브러리 추가 없이 WinPE 오프라인 번들 크기를 유지하는 경량 SVG 차트 2종(`TemperatureTrendChart`, `WearLevelTrendChart`)을 구현했습니다.
- **온도 추이 차트**: 최소/평균/최대 요약, `55°C` 주의 및 `65°C` 위험 점선 임계선, 마우스 호버 크로스헤어 툴팁(시각·온도·읽기/쓰기 지연) 지원.
- **웨어 레벨링 소모율 차트**: 소모율(0~100%) 및 잔여 수명(%), 기간 변화량(Δ), `80%` 경고 점선 임계선, 호버 툴팁 지원.

### 3. 전용 NVMe S.M.A.R.T. 헬스 탭 및 내비게이션 연동 (`src/tabs/NvmeSmartTab.tsx`)
- `NVMe만` / `전체 드라이브` 필터, 자동 갱신 주기(`수동`/`5초`/`15초`/`30초`/`60초`), 드라이브 선택 카드, 4종 KPI 요약, 섹터 무결성 오류 매트릭스 및 임계 초과 경고 배너를 제공합니다.
- `src/types.ts`(`TabId`), `src/store/useAppStore.ts`, `src/App.tsx`, `src/components/Header.tsx`(상단 탭 스위처, 파티션 메뉴, `Ctrl+K` 전역 검색)에 연동했습니다.

---

# 🛠 AhBi_Simple_Parttion v2.0.1 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v2.0.1 (자아성찰·심층 감사 오류 수정: PowerShell/CMD/DiskPart 스크립트 이스케이프, 4K 비정렬 집계, 드라이브 문자 충돌 방지, 라이트 모드 대비 및 진행 모달 취소 안정화)
- **배포일**: 2026년 12월 27일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 코어 스크립트 엔진 결함 수정 (`src/services/diskOperationsEngine.ts`)
- **위험도 확인 대상 디스크 정확화**: `analyzePendingRisk()`가 항상 가장 작은 디스크 번호를 선택하던 문제를 수정하여 파괴적 작업(시스템 디스크 우선)의 실제 대상 디스크 번호로 확인 문구(`APPLY DISK N`)를 생성하도록 교정.
- **자동 백업 안정화**: `buildAutoBackupScript()`에서 PowerShell의 `cmd /c` 이중 따옴표 취약 호출을 직접 `& bcdedit.exe`로 교체, 빈 대상 디스크 목록 폴백(`list disk/volume`) 추가, CMD `%DATE%` 로캘 의존 슬래시 오류를 제거한 안전한 타임스탬프 적용.
- **4K 정렬 집계 버그 수정**: `auditDiskAlignment()`에서 `offset === 0`일 때 `misalignedCount`가 증가하지 않던 결함 수정 및 dead branch 제거.
- **MBR2GPT 판별 정합성**: `validateMbr2Gpt()`의 `canConvert` 조건에 `hasOsLike`를 포함해 체크리스트와 변환 버튼 잠금 상태를 일치시킴.
- **PowerShell `$RECYCLE.BIN` 변수 확장 및 CMD 흐름 버그 수정**: `buildDiskCloneScript()`에서 ``"`$RECYCLE.BIN"``으로 이스케이프, CMD 모드에서 Robocopy 실패(`errorlevel 8`) 시 `bcdboot` 실행을 차단하도록 교정, `chkdsk /scan` 경고 처리 추가.
- **동적 미사용 드라이브 문자 할당**: `extractUsedDriveLetters()` / `pickFreeDriveLetter()`를 추가해 OS 복제 EFI, 베어메탈 복원, DoD 3-Pass 임시 문자(`Z:` 고정 제거)의 드라이브 충돌을 원천 차단.
- **DoD 3-Pass · 베어메탈 백업/복원 보강**: 3-Pass 단계별 `$LASTEXITCODE` 실패 중단 및 CMD 3단계 동기화, `cipher.exe` 존재 확인, 백업 경로 끝 역슬래시 정규화(`normalizeWinDir`), 비-재파티션 복원 시 `bcdboot /f` 자동 ESP 탐색 적용.

### 2. UI/UX · 진행 모달 정밀 보정 (`src/components/disk/`, `ImagingProgressModal.tsx`)
- `PendingChangesDiffModal.tsx`: DiskPart `/s` 주석을 `#` → 유효 문법 `rem`으로 교정, 라이트 모드 AFTER 막대 가독성 수정, 막대 폭을 `flex` 비율로 개선해 오버플로 방지, dead `|| true` 제거.
- `TechnicianSuiteBar.tsx`: 하드코딩 `(v2.0)`을 동적 `APP_VERSION`으로 교체 및 라이트 모드 버튼 대비 수정.
- `MbrToGptModal.tsx`, `SecureWipeModal.tsx`: 복사 버튼이 화면에 표시된 `script.ps`와 일치하도록 수정, `MbrToGptModal`에 CMD 한 줄 미리보기 표시, `SecureWipeModal` SSD 기준 소요 시간 표기 보완.
- `DiskCloneModal.tsx`: 원본 디스크 변경 시 `sourceLetter` 자동 추론, 동일 문자 충돌 차단, `/MIR` 모드 경고 문구 분기.
- `BareMetalBackupModal.tsx`: 절대 드라이브 경로 정규식 검사, 빈 드라이브 문자 실행 차단, 정제된 `.wim` 파일명 미리보기 연동.
- `DiskAlignmentModal.tsx`: 디스크 갱신 후 사라진 파티션의 stale 선택 키 자동 해제.
- `ImagingProgressModal.tsx`: `sawRealPercent` 상태화로 리렌더 보장, `taskkill /T /F /IM` 단어 경계(`\b`) 정규식 매칭으로 오탐 종료 방지, 재오픈 가드(`hasStartedRef`) 초기화 및 8초 취소 폴백 타임아웃 추가.

---

# 🛠 AhBi_Simple_Parttion v2.0.0 (메이저) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v2.0.0 (WinPE·배포 엔지니어 중심 안전성 강화, 드라이런 비교 미리보기, 실시간 스트리밍 진행기 및 5종 신규 디스크 워크플로 도입)
- **배포일**: 2026년 12월 27일
- **구분**: 메이저(MAJOR)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 신규 코어 엔진 및 안전성 게이트 (`src/services/diskOperationsEngine.ts`)
- **위험도 분석 및 자동 백업**: `analyzePendingRisk()`로 `low`/`medium`/`high`/`critical` 등급 판별, 시스템 디스크 보호, 고위험 작업 텍스트 확인 문구(`APPLY`, `APPLY DISK N`) 강제 및 `buildAutoBackupScript()`(BCD + 파티션 테이블 JSON/DiskPart 스냅샷 자동 백업, WinPE `X:\Windows\Temp` 격리 지원).
- **5종 신규 엔지니어 스크립트 엔진**: `auditDiskAlignment()`(4K/1MB 오프셋 감사), `validateMbr2Gpt()`/`buildMbr2GptScript()`, `buildDiskCloneScript()`, `buildSecureWipeScript()`, `buildBareMetalBackupScript()`/`buildBareMetalRestoreScript()`.

### 2. 드라이런 비교·스크립트 미리보기 및 모듈화 UI (`src/components/disk/`)
- `PendingChangesDiffModal.tsx`: 적용 전/후(BEFORE vs AFTER) 디스크 파티션 막대 병렬 비교, 탭별 실시간 스크립트 미리보기(`요약` / `PowerShell` / `DiskPart /s` / `CMD`, 복사 및 파일 저장), 자동 백업 토글, 텍스트 확인 잠금 해제.
- `TechnicianSuiteBar.tsx`: 디스크 맵 하단에 5종 신규 도구 및 대기 변경 비교 버튼을 통합 배치.
- `DiskAlignmentModal.tsx`: 파티션별 4K/1MB 정렬 상태 진단 표 및 `align=1024` 최적화 스크립트 안내.
- `MbrToGptModal.tsx`: 무손실 MBR → GPT 변환(`mbr2gpt`) 사전 체크리스트, `/validate` 드라이런, Live OS(`/allowFullOS`)/WinPE 선택 및 확인 게이트.
- `DiskCloneModal.tsx`: OS 디스크 복제 및 마이그레이션 마법사(UEFI GPT / Legacy MBR / `/MIR` 미러링, 용량 적합성 계산, 시스템 디스크 대상 잠금).
- `SecureWipeModal.tsx`: 완전 삭제 및 Zero-Fill 유틸리티(`clean`, `clean all`, 3-Pass, 시스템 디스크 영구 잠금, 예상 소요 시간, `WIPE DISK N` 확인 필수).
- `BareMetalBackupModal.tsx`: 원클릭 Windows WIM 백업(BCD 포함) 및 베어메탈 복원 마법사(동일 드라이브 백업 충돌 방지).

### 3. 실시간 스트리밍 진행기 및 통합 연동
- `ImagingProgressModal.tsx`: 실시간 콘솔 로그 스트리밍 뷰어(자동 스크롤 토글, 복사, `.log` 저장), 출력 내 백분율(`(\d+(?:\.\d+)?)%`) 실시간 파싱, `taskkill /T /F /IM` 프로세스 트리 종료 지원.
- `DiskTab.tsx`, `ModalRenderer.tsx`, `useModalStore.ts`, `App.tsx`, `Header.tsx`: `handleApplyPendingOps()`를 `PENDING_DIFF_PREVIEW` 안전 게이트로 전환, `dragResize` 미리보기 배지 힌트 보강, `Ctrl+K` 전역 검색에 5종 신규 도구 등록.

---

# 🛠 AhBi_Simple_Parttion v1.0.5 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v1.0.5 (네이티브 UTF-8/CP949 디코딩, DiskPart 오류 판별, Tauri `save_file` 정합성, 명령 큐 안전성 및 VSS/파티션 생성 모달 결함 일괄 수정)
- **배포일**: 2026년 12월 27일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 네이티브 C++ 사이드카 · Tauri 런타임 정합성 강화
- `src/services/ahbiyout-core.cpp`:
  - `EnsureUtf8FromProcessBytes()`를 추가해 child stdout의 UTF-16LE BOM/UTF-8 BOM/OEM/ACP(CP949) 바이트를 UTF-8로 정규화한 뒤 JSON에 기록하도록 수정했습니다.
  - `HasDiskpartError()`를 추가(컴파일러 코드페이지 독립 ASCII `\uXXXX` 한글 패턴)해 `diskpart-exec`가 `exitCode == 0`이어도 내부 오류 문구 발생 시 `success: false`로 정확히 반환하도록 교정했습니다.
- `src-tauri/src/lib.rs`:
  - 외부 크레이트 추가 없이 Windows `kernel32` `MultiByteToWideChar`(`GetOEMCP`/`GetACP`) 기반 `decode_process_bytes()`를 구현해 `run_powershell`, `run_cmd`, `run_cpp_sidecar`, `restart_as_admin` 출력의 한글 깨짐을 해결했습니다.
  - `save_file`이 TS 계약(`path`)과 호환되는 `SaveFileResult`를 반환하고, WinPE 환경에서 `X:\Windows\Temp\AhBi_Simple_Parttion\Logs`를 기본 저장 경로로 사용하며, 파일명 경로 순회(`..\`) 및 불법 문자를 제거하도록 보강했습니다.

### 2. 명령 실행 큐 · VSS · 모달 오류 수정
- `src/services/systemApi.ts`:
  - `runPowerShell`의 비멱등(파괴적) 디스크 명령에 대한 `.catch` 무조건 자동 재시도를 제거했습니다.
  - 일반 명령 JS 안전 타임아웃을 `25s` → `190s`로 정렬해 네이티브 타임아웃(`120~180s`)이 먼저 자식 프로세스를 종료한 뒤 큐가 해제되도록 개선했습니다.
- `src/components/modals/disk/WimCaptureModal.tsx`:
  - `VSS`/`SWPRV` 서비스 비활성 판별을 `.Status !== 'Disabled'`에서 `.StartType`(및 `Win32_Service.StartMode` 폴백) + 누락 여부 검사로 수정했습니다.
  - `handleAutoFixDestination()`이 `D:\` 고정 하드코딩 대신 실제 쓰기 가능한 보조 드라이브를 탐색하도록 개선하고, 대체 드라이브가 없을 때 사용자 경고를 표시합니다.
- `src/components/modals/disk/CreatePartitionModal.tsx`, `src/components/modals/ModalRenderer.tsx`:
  - 폴백 `{ size: 'MAX', type: 'Primary' }`를 `{ size: '', type: 'primary' }`로 정렬하고 초기값 정규화 및 `parseInt` 가드를 추가해 `NaN GB`, 슬라이더 오류, MBR 활성 체크박스 숨김 결함을 수정했습니다.
- `src/tabs/DiskTab.tsx`:
  - `restoreFiles`에서 원본 미존재 및 `robocopy >= 8` 실패 시 `exit 1`로 실제 실패를 반환하도록 수정하고, 고정 로그 경로를 WinPE RAM 임시/`%TEMP%` 기반으로 변경했습니다.
  - `fetchVssDiagnostics`에서 `Win32_Service.StartMode`의 `'Auto'` 값을 UI 타입 `'Automatic'`으로 정규화했습니다.
- `src/components/modals/disk/VSSStatusMonitor.tsx`:
  - 개별 `resize-storage` 복구가 `(target, target)` 대신 `report.storages`의 실제 `OnVolume`을 전달하도록 수정했습니다.
- `src/components/modals/disk/VssManagerModal.tsx`:
  - 단독 폴백 PowerShell 핸들러에 `$LASTEXITCODE` 검증을 추가하고, `defaultFetchShadowCopies`/`defaultFetchShadowStorage`에 안전한 JSON 구간 추출을 적용했습니다.
- `src/hooks/useSystem.ts`: `createRestorePoint`의 `useCallback` 의존성 배열에 `hasPowerShell`을 추가했습니다.
- `src/components/modals/disk/WimExportModal.tsx`: 확장자 동기화 `useEffect`를 함수형 `setOptions`로 전환해 stale closure를 제거했습니다.
- `src/components/modals/disk/ResizePartitionModal.tsx`: 슬라이더 `parseInt`에 기수 `10`과 `|| 0` 폴백을 추가했습니다.

---

# 🛠 AhBi_Simple_Parttion v1.0.4 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v1.0.4 (자아성찰·심층 감사 오류 일괄 수정: PowerShell/CMD 이스케이프, GPT 보호 삭제·복구, Tauri WinPE 부트스트랩, 모달 예외 처리, C++ 버퍼 안전성 강화)
- **배포일**: 2026년 12월 27일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. PowerShell · DiskPart · CMD 스크립트 정합성 수정
- `src/services/partitionPendingEngine.ts`:
  - `case 'create'`(Recovery 파티션) 및 `case 'format'`(볼륨 레이블 지정)의 PowerShell `| diskpart` 문자열 내부에 이스케이프되지 않은 큰따옴표(`label="Recovery"`, `label="${safeLabel}"`, `set id="..."`)가 들어가 PowerShell 파싱 오류가 발생하던 결함을 `dpCmds` 단일 소스 + ``"`"` `` 이스케이프로 수정하고 GPT Recovery `set id`를 비인용 GUID로 정렬했습니다.
  - `case 'delete'`에서 보호된 GPT 파티션(`recovery`/`efi`/`reserved`)의 `set id=ebd0a0a2-...` 강제 폴백을 `Remove-Partition` 이전 무조건 실행에서 `catch` 블록 내부(`diskpart` 실패 시에만)로 이동해, `Remove-Partition` 성공 시 이전 `$LASTEXITCODE` 잔류값으로 오작동할 위험을 제거했습니다.
  - `case 'letter'` 폴더 마운트 경로의 PowerShell 따옴표 이스케이프(``assign mount=\`"${safeMount}\`""``)를 교정했습니다.
  - 참고: `DiskTab.tsx`는 이미 WinPE 직접 실행 경로에서 드라이브 문자가 있는 `rename` 작업을 `label` 명령으로 선행 처리하고 있으며, 드라이브 문자가 없는 파티션의 경우 조용히 건너뛰지 않고 경고 로그를 출력하도록 보완했습니다.
- `src/services/powerShellCommands.ts`:
  - 한국어 Windows `vssadmin list shadowstorage` 빈 결과(`쿼리에 해당하는 항목이 없습니다|항목이 없습니다`) 판별을 추가했습니다.
  - `Set-ItemProperty -PropertyType DWORD` 오용을 `New-ItemProperty -PropertyType DWord -Force`로 수정했습니다.
  - `Enable-ComputerRestore -Drive "$env:SystemDrive"`에 누락된 끝 역슬래시(`\\`)를 추가해 루트 디렉터리 경로 규격을 준수했습니다.
- `src/tabs/DiskTab.tsx`:
  - `bcdboot` CMD 폴백의 괄호 안 파이프라인 `(echo ... ^& echo ...) | diskpart`에서 잘못 이스케이프된 `^&`를 `&`로 수정해 DiskPart가 각 명령을 별도 줄로 인식하도록 교정했습니다.
  - CMD/WinPE 직접 모드에서 드라이브 문자가 없는 `rename` 작업 건너뜀 시 경고 로그를 남기도록 보완했습니다.

### 2. 런타임 부트스트랩 · 모달 안정성 수정
- `src/services/systemBootstrapper.ts`: `systemApi.getRuntimeEnv()` 패스트패스 및 PowerShell 없는 CMD 폴백을 Electron 전용에서 Electron + Tauri(`isDesktop`) 공용으로 확장했습니다.
- `src/components/modals/repair/BootRepairWizardModal.tsx`: `osLetter`/`bootLetter`를 단일 `[A-Z]` 문자로 엄격 정규화하고, 폴더 선택 다이얼로그 결과에 `/^[A-Za-z]:/` 검증을 추가했으며(UNC 경로 오인 방지), `bootrec /rebuildbcd`에 `'A'` / `echo A|` 파이프를 적용해 비대화형 실행 행(Hang)을 방지했습니다.
- `src/components/modals/repair/ChkdskWizardModal.tsx`: `-Verb RunAs` 상승 실행 폴백, `start "" cmd /k` 구문 교정, `runCommand` 반환값 확인 및 `errorMsg` 배너 표시, 모달 재오픈 시 이전 오류 초기화를 적용했습니다.
- `src/components/modals/disk/IsoManagerModal.tsx`: 다중 파티션 VHD/VHDX `Get-Volume` 배열 처리 및 `ConvertTo-Json -InputObject @($results)` 정규화, `defaultDismount`/`defaultMountNew` 실패 예외 전파 및 `actionError` 배너 표시를 추가했습니다.
- `src/components/modals/disk/ChangeLetterModal.tsx`: 불필요한 삼항식 제거, `safeParams.part` 참조 일원화, `path` 모드 빈 경로 전송 방지 가드를 추가했습니다.
- `src/components/modals/disk/FormatPartitionModal.tsx`: `initialParams.part`를 `safeParams.part`로 통일했습니다.

### 3. 네이티브 C++ 버퍼 안전성 강화
- `src/native/AhBiBcdBoot.cpp`: `AhBiBcd_RepairBcdStore()`가 전달받은 `maxLogLen`을 무시하고 `wsprintfW`를 호출하던 결함을 `_snwprintf_s(..., _TRUNCATE, ...)`로 수정하고 `mountPoint` 포맷을 `swprintf_s`로 교체했습니다.
- `src/native/AhBiVssLite.cpp`: `MAX_PATH` 이상 경로에서 `wcscpy_s`/`swprintf_s`가 잘못된 매개변수 중단(abort)을 유발하지 않도록 `wcsncpy_s`/`_snwprintf_s(..., _TRUNCATE, ...)` 및 길이 검증으로 교체했습니다.
- `src/services/ahbiyout-core.cpp`: 임시 `.ps1`/`.txt` 스크립트 경로 및 BCD 백업 후보 경로의 `wsprintfW`를 `_snwprintf_s(..., MAX_PATH, _TRUNCATE, ...)` / `swprintf_s`로 교체했습니다.

---

# 🛠 AhBi_Simple_Parttion v1.0.3 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v1.0.3 (장시간 작업 타임아웃 해제, NVMe SMART 프로토콜 오류·C++ 셸 라우팅·Tauri WinPE·한글 VSS 파싱 및 외부 실행 검증 수정)
- **배포일**: 2026년 12월 27일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 장시간 작업 타임아웃 및 셸 라우팅 수정
- `main.js`, `src-tauri/src/lib.rs`, `src/services/ahbiyout-core.cpp`, `src/services/systemApi.ts`: WIM 캡처·적용·내보내기, DISM, CHKDSK 등 장시간 작업이 2~3분 만에 강제 종료되던 고정 타임아웃을 **60분(3600초)**으로 동적 확장하고 일반 명령 타임아웃(120~180초)은 유지했습니다.
- `src/services/ahbiyout-core.cpp`: `ExtractShellCommand()`가 `cmd`보다 `ps`를 우선 선택하도록 수정(PowerShell 존재 여부 `HasPowerShellExecutable()` 확인)해 C++ 엔진 사용 시 VSS 기반 WIM 캡처가 간이 CMD 폴백으로 우회되던 결함을 해결했습니다.
- `src-tauri/src/lib.rs`, `src/services/systemApi.ts`: Tauri 네이티브 `run_cmd` 커맨드를 추가해 PowerShell 없는 WinPE Tauri 빌드에서도 CMD를 직접 실행하도록 수정하고, 비-C++ Tauri 경로의 `diskpartScripts`/CMD 폴백 누락 및 `restart_as_admin` 취소 시 중복 UAC 프롬프트를 제거했습니다.
- `src-tauri/src/lib.rs`, `src-tauri/build.rs`: C++ 사이드카 스텁 바이너리를 PE `MZ` 헤더 검증으로 감지해 즉시 폴백 처리하고 빌드 시 `cargo:warning`을 출력합니다.

### 2. 네이티브 C++ 엔진 버그 수정
- `src/native/AhBiDiskRaw.cpp`: `#ifndef ProtocolTypeNvme`가 `winioctl.h`의 enum(`3`)을 가려 `2`(`ProtocolTypeAta`)로 요청하던 치명적 버그를 `AHBI_PROTOCOL_TYPE_NVME = 3` 상수로 수정하고, 파티션-볼륨 매칭에 `extentLength` 검증을 추가했습니다.
- `src/native/AhBiSysRestore.cpp`: `RunProcessSilent()`의 1024자 고정 버퍼 잘림을 동적 `std::vector<wchar_t>`로 교체하고 타임아웃 시 `TerminateProcess`를 호출하며, `DisableProtection`의 `'C'` 하드코딩을 `SystemDrive` 환경 변수 기준으로 개선하고 `<cwctype>`를 추가했습니다.
- `src/native/AhBiBcdBoot.cpp`: 길이 검증 없는 `wsprintfW`를 `swprintf_s`로 교체했습니다.

### 3. 디스크 워크플로 · 모달 · 한국어 VSS 호환성 수정
- `src/components/modals/disk/ImagingProgressModal.tsx`: 부모 리렌더링 시 타이머와 진행바가 영구 정지되던 `useEffect` 의존성/클린업 버그를 수정했습니다.
- `src/components/modals/disk/VssManagerModal.tsx`: 기본 폴백 핸들러의 드라이브/ID/경로 인자를 검증·이스케이프하고, 이미 중지된 `vss` 서비스 재시작 시 실패 오판을 방지했습니다.
- `src/services/diskService.ts`: Tier 3 PowerShell 존재 확인이 Tauri WinPE 환경에서도 `systemApi.getRuntimeEnv()`를 참조하도록 수정했습니다.
- `src/tabs/DiskTab.tsx`:
  - `runExternal` 기반 작업(대기열 적용, Win11 구조 생성, 부팅 복구, BCD 백업/복원, VHD 생성/연결/분리/압축)이 창만 열린 시점에 완료·성공 처리되던 문제를 외부 실행 시작 안내 로그로 정정했습니다.
  - `handleBootRepair` 드라이브 문자 검증 및 UEFI 모드 `bootsect /mbr` 생략, `handleDeepBootRepair`/`handleRebuildBcd` 사용자 선택 드라이브 우선 존중, `handleRebuildBcd` CMD 폴백의 순수 CMD 루프 전환을 적용했습니다.
  - `handleExportImage`, `handleBcdBackup`, `handleBcdRestore`, VHD 작업의 경로/인자 이스케이프를 보강하고, `handleBcdRestore`의 `Read-Host` 비대화형 행(Hang) 가능성을 제거했습니다.
  - VSS 조회(`fetchShadowCopies`)에서 `C`–`Z` 전체 드라이브 스캔, 한국어 Windows `그림자 복사본 ID:`/`대체 이름:` 정규식 지원, `$mounts` 조회 키 끝 `\` 정규화를 적용했습니다.

---

# 🛠 AhBi_Simple_Parttion v1.0.2 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v1.0.2 (WIM/VSS/ISO/파티션 엔진 결함 수정 및 Electron·Tauri·C++ 핸들러 하드닝)
- **배포일**: 2026년 12월 27일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 디스크·WIM·VSS·ISO 및 파티션 대기열 엔진 수정
- `src/tabs/DiskTab.tsx`:
  - WIM 캡처(`handleCaptureWim`)의 `CaptureDir` 끝 역슬래시 정규화(드라이브 루트 `C:\` 유지, 하위 폴더 끝 `\` 제거)로 DISM Error 87을 방지하고, PowerShell 없는 WinPE 환경 CMD 폴백 시 안내 로그를 출력하도록 보완했습니다.
  - WIM 적용(`finalizeExecuteApplyWim`)에 인덱스 인자 전달을 반영하고, 수동 EFI `bcdboot` 경로 정규화·인용 처리를 강화했습니다.
  - ISO/VHD 관리자(`handleOpenIsoManager`)의 단일 객체 JSON 파싱(`ConvertTo-Json -InputObject @(...)`), 비동기 `runExternal` → 동기 `systemApi.runPowerShell`/`diskpart` 전환을 적용했습니다.
  - VSS 관리자/상태 모니터(`runVssSyncCommand`, `handleOpenVssManager`, `handleOpenVssStatusMonitor`)를 동기 IPC 결과 검증 구조로 통일하고 Tauri 환경에서 `diskpart` 순차 실행이 차단되지 않도록 허용했습니다.
- `src/services/partitionPendingEngine.ts`: `case 'create'`에서 `recovery` 파티션 유형 생성(GPT Recovery GUID `de94bba4-...` + `0x8000000000000001` 속성 / MBR ID `27`, 드라이브 문자 미할당)을 정식 지원했습니다.
- `src/components/modals/disk/VssManagerModal.tsx`: `defaultFetchShadowStorage`의 하드코딩 더미 응답을 영문/한글 `vssadmin list shadowstorage` 실데이터 파서로 교체했습니다.
- `src/components/modals/ModalRenderer.tsx`: `DISK_BATCH_CREATE` 폴백 초기 파라미터를 `BatchCreateModal` 옵션(`win11_standard`, 빈 `winSize`)과 일치시켰습니다.

### 2. Electron · Tauri · 네이티브 C++ 및 인스톨러 하드닝
- `src/services/systemApi.ts`: Tauri 모드에서 `getRuntimeEnv()`가 `env-probe` 사이드카를 통해 실제 WinPE/관리자/PowerShell 상태를 조회하고, `getNativeDiskInfo()`가 `nativeDiskRaw.scanTopology()` 직접 IOCTL 스캔을 반환하도록 연결했습니다.
- `main.js`: `executeDiskpartScript()` 임시 스크립트를 UTF-16LE + BOM으로 기록해 한글 볼륨 라벨 깨짐을 방지하고, `run-cpp-sidecar`에 120초 타임아웃 및 중복 완료 가드를 추가했습니다.
- `src-tauri/src/lib.rs`: `run_powershell` 및 `run_cpp_sidecar`를 `tauri::async_runtime::spawn_blocking` + 파이프 드레인 + 타임아웃 종료(`kill`) 구조로 전환하고, `check_is_admin` WinPE/`fltmc` 판별 및 `restart_as_admin` UAC 취소/실패 오류 반환을 추가했습니다.
- `src/native/AhBiFileUnlock.cpp`: `SafeGetHandlePath`의 위험한 `TerminateThread` 호출을 `std::shared_ptr` + `CancelSynchronousIo`로 대체하고, `AhBiFile_ForceKillLockingProcesses`가 대상 프로세스 종료 실패 시 `false`를 반환하도록 수정했습니다.
- `package.json`: `nsis.createDesktopShortcut`을 `false`로 조정해 `installer.nsh`의 대화형 바탕화면 바로가기 선택 프롬프트가 정상 동작하도록 정렬했습니다.

---

# 🛠 AhBi_Simple_Parttion v1.0.1 (패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v1.0.1 (자아성찰·심층 점검 기반 C++ 네이티브 안전성·WinPE 격리·다중 디스크 호환성 개선 및 문서 정비)
- **배포일**: 2026년 12월 27일
- **구분**: 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 네이티브 C++ 엔진 교착·버퍼·오프라인 오동작 방지
- `src/native/AhBiSysRestore.cpp`: `RunProcessCaptureUtf8`의 블로킹 `ReadFile` 루프를 `PeekNamedPipe` + 타임아웃 + `TerminateProcess` 기반으로 교체하고, 고정 `1024`자 `swprintf_s` 버퍼를 `std::wstring` 동적 조립으로 안전화했으며 `SystemDrive` 환경 변수를 반영했습니다.
- `src/native/AhBiVssLite.cpp`: `ListShadowVolumesJson`에 `PeekNamedPipe` + 10초 타임아웃 + `TerminateProcess`를 적용하고, `RegSaveKeyExW` 폴백이 오프라인 Windows 드라이브(`D:` 등) 요청 시 실행 중인 호스트/WinPE 라이브 하이브를 저장하지 않도록 실행 드라이브 일치 검증을 추가했습니다.
- `src/native/AhBiBcdBoot.cpp`: `bcdboot` 타임아웃 시 좀비 프로세스를 종료(`TerminateProcess`)하고, 명령행 버퍼를 `std::wstring`으로 동적 조립하며 `<string>` 헤더를 명시했습니다.
- `src/services/ahbiyout-core.cpp`: `ExecuteDiskpartTempFile`이 `diskpart /s`에서 한글 등 비ASCII 라벨이 깨지지 않도록 **UTF-16LE + BOM** 형식으로 임시 스크립트를 저장하게 수정하고, 미지원 액션 종료 코드를 `1`로 정렬했습니다.

### 2. 드라이브 하드코딩 제거 및 다중 디스크 안전성 강화
- `src/services/powerShellCommands.ts`: `repair-enable-system-restore`, `repair-reset-system-restore`, `repair-create-custom-restore-point`의 `'C:'` 하드코딩을 `payload.drive` 정규화 값으로 통일했습니다.
- `src/tabs/DiskTab.tsx`: `handleSetupWin11Structure`에서 미사용 드라이브 문자를 자동 선택하도록 개선하고, `bcdboot` 레거시 CMD 폴백이 무조건 `disk 0` / `S:`를 가정하던 문제를 현재 `disks` 스냅샷 기반 디스크 번호·빈 문자 선택으로 수정했습니다.

### 3. 문서 체계(`docs/`) 및 버전 관리 보강
- `docs/ARCHITECTURE.md`를 신규 작성해 3계층 런타임(Electron/Tauri/WinPE), C++ 네이티브 모듈, 단일 진실 공급원(SSoT) 버전 동기화 및 릴리스 파이프라인을 문서화했습니다.
- `scripts/sync_version.js`로 전체 프로젝트를 `v1.0.1`로 동기화했습니다.

---

# 🛠 AhBi_Simple_Parttion v1.0.0 (메이저) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: v1.0.0 (버전 초기화 및 안정화 기준선 구축)
- **배포일**: 2026년 12월 27일
- **구분**: 메이저(MAJOR)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. 버전 체계 초기화 (`v1.0.0`)
- 모든 버전 동기화 대상 파일(`package.json`, `public/config.json`, `public/module-manifest.json`, `src-tauri/tauri.conf.json`, `src/constants.tsx`, `src/components/Header.tsx`, `installer.nsh`, `AhBi_Simple_Parttion.iss`, `README.md`, `*.bat`, `scripts/sync_version.js`)을 `v1.0.0` 기준으로 초기화하고 단일 진실 공급원(SSoT)으로 정렬했습니다.

### 2. 디스크 진단·부팅 복구·VSS 안정성 수정
- `src/components/modals/disk/DiskSmartModal.tsx`: 네이티브 C++ `querySmart()`의 JSON 문자열(`rawDetail.output`)을 정상 파싱하도록 수정하고, 실패 응답이 정상 상태로 오인되지 않도록 보완했습니다.
- `src/components/modals/repair/BootRepairWizardModal.tsx`: 기본 `ALL` 모드에서도 UEFI 시스템의 미마운트 ESP 자동 마운트 및 OS 드라이브 보호 가드를 적용하고, `bootrec /rebuildbcd` 실패 결과를 정확히 표시하도록 수정했습니다.
- `src/components/modals/disk/VSSStatusMonitor.tsx`, `src/components/modals/ModalRenderer.tsx`: 모든 복구 액션 반환값(`success`/`error`)을 검증·로그화하고, 하드코딩된 `'C:'`를 `targetDrive`로 대체했으며, 데스크톱 환경에서 핸들러 누락 시 가짜 정상 데이터를 반환하지 않도록 차단했습니다.

### 3. 권한 상승·종료 정리·파티션 배치·CI/인스톨러 개선
- `src/services/systemApi.ts`: Tauri `restartAsAdmin` 폴백에 `sanitizeForPowerShell()` 이스케이프를 적용하고, 권한 상승 실패 시 창을 닫거나 성공(`true`)을 반환하지 않도록 수정했습니다.
- `src/App.tsx`: RAM 가속 모드 종료 시 CMD 메타문자/경로 순회 필터링을 보강하고, `quitApp()` 전에 정리 명령 스폰을 대기하도록 개선했습니다.
- `src/services/partitionPendingEngine.ts`: 배치 레이아웃 생성 시 기존 볼륨과 충돌하지 않는 빈 드라이브 문자(`S`/`W` 우선)를 동적으로 선택하도록 수정했습니다.
- `.github/workflows/release.yml`: `electron-builder`에 `--publish never`를 추가해 중복 발행을 방지하고, 인스톨러 산출물 존재 검증 및 태그 일치 검사를 추가했습니다.
- `installer.nsh`: 기존 설치 감지 시 NSIS/Inno Setup을 구분해 해당 무인 제거 플래그를 전달하고, 대화형 설치 시 바탕화면 바로가기 생성 여부를 사용자에게 확인하도록 개선했습니다.
