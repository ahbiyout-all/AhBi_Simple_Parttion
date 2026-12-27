# 🛠 AhBi_Simple_Parttion 작업 로그 (Work Log)

- **최신 버전**: `v1.0.4`
- **최종 업데이트**: 2026-12-27
- **개발자**: AhBiYout ((주)청운정보시스템)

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
