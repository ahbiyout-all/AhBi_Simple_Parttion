# AhBi_Simple_Parttion — Project & Semantic Versioning Rules (SemVer 2.0.0)

## 📌 유의적 버전(Semantic Versioning: X.Y.Z) 관리 원칙

모든 변경 사항은 **SemVer(X.Y.Z)** 표준에 따라 버전을 관리하고 동기화합니다.

- **MAJOR (`v(X+1).0.0`)**: 핵심 아키텍처 대개편 및 호환 불가 변경
- **MINOR (`vX.(Y+1).0`)**: 하위 호환 신규 파티션 기능 및 워크플로 추가
- **PATCH (`vX.Y.(Z+1)`)**: 버그 수정, UI/텍스트 개선, 빌드 스크립트 정합성 정렬

---

## 📝 패치노트 작성 (`docs/PATCH_NOTES.md`)

변경 사항이 발생할 때 `docs/PATCH_NOTES.md` 최상단에 아래 형식으로 버전을 기록합니다:

```markdown
# 🛠 AhBi_Simple_Parttion vX.Y.Z (메이저|마이너|패치) 노트 (Patch Notes)

## 📅 패치 개요
- **버전**: vX.Y.Z (<요약>)
- **배포일**: YYYY년 M월 D일
- **구분**: 메이저(MAJOR) / 마이너(MINOR) / 패치(PATCH)

## 🔍 핵심 변경 사항 (Key Changes)
### 1. ...
```

---

## 🔄 버전 동기화 대상 (Single Source of Truth)

1. `docs/PATCH_NOTES.md`
2. `package.json` (`"version"`)
3. `public/config.json` (`"version"`)
4. `public/module-manifest.json` (`"coreVersion"`, `"version"`)
5. `src-tauri/tauri.conf.json` (`"version"`)
6. `src/constants.tsx` (`APP_VERSION`)
7. `installer.nsh`
8. `build.bat`, `build_release.bat`, `build_tauri_modules.bat`
