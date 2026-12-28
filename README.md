# AhBi_Simple_Parttion v2.1.0

**AhBi_Simple_Parttion**은 Windows 및 PowerShell 없는 최소 WinPE 환경을 위해 설계된 시각적 디스크·파티션 관리, 이미징 및 부팅 복구 전용 PC 애플리케이션입니다.

## 제작자 및 공식 채널

- **개발자**: AhBiYout
- **GitHub**: https://github.com/AhBiYout-all/AhBi_Simple_Parttion
- **공식 블로그**: https://ahbiyoutvibe.blogspot.com/
- **소속회사**: (주)청운정보시스템 (https://www.cisnet.co.kr)
- **저작권**: Copyright © 1998-2026 AhBiYout. All rights reserved.

> 본 프로젝트는 Windows / WinPE PC 전용 도구이며 모바일(APK / iOS) 플랫폼은 지원하지 않습니다.

## 주요 기능

- **시각적 디스크 & 파티션 맵**: 슬림 상단 바, 대기 작업 큐(Undo/Redo), 우클릭 컨텍스트 메뉴, 드래그 용량 조정 미리보기.
- **WinPE 무설치 & 최소 환경 대응**: `MiniNT`/WinPE 감지, 램디스크(`X:`) 임시 저장, 읽기 전용 매체 보호, 한/영 `diskpart /s` 스크립트 실행.
- **네이티브 Win32 C++ 코어 (`ahbiyout_core.exe`)**: `AhBiDiskRaw`(IOCTL 토폴로지/SMART), `AhBiVssLite`, `AhBiBcdBoot`, `AhBiFileUnlock`, `AhBiSysRestore` 정적 UTF-8 빌드.
- **이미징 & 부팅 복구**: WIM 캡처/적용/변환, VHD/VHDX 생성, ISO 마운트, CHKDSK 및 EFI/BCD 부트 복구.
- **실시간 자동 업데이트**: GitHub Releases 최신 버전을 확인하고 사용자 확인 후 안전하게 셀프 업데이트 수행.

## 설치 및 무인 설치 (Unpacked Multi-File)

배포 설치 파일은 불필요한 문서·포터블 EXE를 제외한 **Unpacked Multi-File** 방식으로 설치되며, 프로그램 추가/제거에 정식 등록됩니다.

- **Inno Setup (`AhBi_Simple_Parttion.iss`)**:
  - 기존 실행 프로세스 강제 종료 → 기존 설치 자동 삭제 → 한/영 라이선스 동의 → 설치 → 바탕화면 바로가기 선택 → 방화벽 규칙 자동 등록 → 앱 실행
  - 무인 설치: `AhBi_Simple_Parttion-Setup-v2.1.0.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`
- **NSIS (`installer.nsh`)**:
  - 기존 설치 감지 시 삭제/덮어쓰기 선택 안내, 무인 설치(`/S`) 지원
- **Windows 방화벽 자동 등록**:
  - `AhBi_Simple_Parttion.exe` 및 `bin\ahbiyout_core.exe`에 대해 기본 이름과 버전 포함 이름(`v2.1.0`) 모두 자동 등록 및 제거 시 삭제

## 개발 및 빌드

```bash
npm install
npm run dev
npm run build
```

- **네이티브 C++ 사이드카 빌드 (Windows)**: `build_cpp.bat`
- **Windows 인스톨러 빌드 (NSIS + Inno Setup)**: `build_installer.bat`
- **버전 동기화 (SemVer 2.0.0)**: `node scripts/sync_version.js X.Y.Z`

## 문서

- [패치노트](./docs/PATCH_NOTES.md)
- [작업 로그](./docs/WORK_LOG.md)
- [라이선스 (한/영)](./docs/LICENSE_KO_EN.txt)
