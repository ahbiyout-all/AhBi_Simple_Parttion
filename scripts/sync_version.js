/**
 * AhBi_Simple_Parttion - Single Source of Truth (SSoT) Version Synchronizer
 * Rules: SemVer 2.0.0 (MAJOR.MINOR.PATCH)
 * Synchronizes version across all project files:
 * 1. docs/PATCH_NOTES.md
 * 2. package.json
 * 3. public/config.json
 * 4. public/module-manifest.json
 * 5. src/constants.tsx
 * 6. src-tauri/tauri.conf.json
 * 7. installer.nsh
 * 8. build.bat, build_release.bat, build_tauri_modules.bat, github_sync.bat, github_release.bat
 */

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

function getTargetVersion() {
  const cliVer = process.argv[2];
  if (cliVer) {
    return cliVer.replace(/^v/i, '');
  }

  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    return pkg.version;
  } catch (e) {
    return '1.0.1';
  }
}

const version = getTargetVersion();
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`[ERROR] Invalid SemVer version format: "${version}". Expected X.Y.Z`);
  process.exit(1);
}
const vTag = `v${version}`;
const fourPartVersion = `${version}.0`;

console.log(`=======================================================`);
console.log(`[*] AhBi_Simple_Parttion Version Synchronizer -> Target: ${vTag}`);
console.log(`=======================================================`);

let updatedCount = 0;

function updateFile(relPath, replacerFn) {
  const fullPath = path.join(rootDir, relPath);
  if (!fs.existsSync(fullPath)) {
    console.warn(`[SKIP] File not found: ${relPath}`);
    return;
  }
  const original = fs.readFileSync(fullPath, 'utf8');
  const updated = replacerFn(original);
  if (original !== updated) {
    fs.writeFileSync(fullPath, updated, 'utf8');
    console.log(`[UPDATED] ${relPath} -> ${version}`);
    updatedCount++;
  } else {
    console.log(`[ALREADY SYNCED] ${relPath}`);
  }
}

updateFile('package.json', (content) => {
  return content.replace(/"version":\s*"[^"]+"/, `"version": "${version}"`);
});

updateFile('package-lock.json', (content) => {
  try {
    const lock = JSON.parse(content);
    let modified = false;
    if (lock.version !== version) {
      lock.version = version;
      modified = true;
    }
    if (lock.packages && lock.packages[''] && lock.packages[''].version !== version) {
      lock.packages[''].version = version;
      modified = true;
    }
    if (!modified) return content;
    return content
      .replace(/^(\s*"version":\s*)"[^"]+"/m, `$1"${version}"`)
      .replace(/("packages":\s*\{\s*"":\s*\{[\s\S]*?"version":\s*)"[^"]+"/, `$1"${version}"`);
  } catch {
    return content;
  }
});

updateFile('public/config.json', (content) => {
  return content.replace(/"version":\s*"[^"]+"/, `"version": "${version}"`);
});

updateFile('src/constants.tsx', (content) => {
  return content.replace(/export const APP_VERSION = '[^']+';/, `export const APP_VERSION = '${version}';`);
});

updateFile('src/components/Header.tsx', (content) => {
  let res = content.replace(/AhBi_Simple_Parttion\.exe v\d+\.\d+\.\d+/g, `AhBi_Simple_Parttion.exe ${vTag}`);
  res = res.replace(/<span className="text-emerald-400 font-bold">\d+\.\d+\.\d+\.\d+<\/span>/g, `<span className="text-emerald-400 font-bold">${fourPartVersion}</span>`);
  res = res.replace(/<span className="text-indigo-400 font-bold">\d+\.\d+\.\d+<\/span>/g, `<span className="text-indigo-400 font-bold">${version}</span>`);
  return res;
});

updateFile('installer.nsh', (content) => {
  return content.replace(/v\d+\.\d+\.\d+/g, vTag);
});

updateFile('AhBi_Simple_Parttion.iss', (content) => {
  let res = content.replace(/#define MyAppVersion "[^"]+"/, `#define MyAppVersion "${version}"`);
  res = res.replace(/AhBi_Simple_Parttion-Setup-v\d+\.\d+\.\d+\.exe/g, `AhBi_Simple_Parttion-Setup-${vTag}.exe`);
  return res;
});

updateFile('README.md', (content) => {
  return content.replace(/v\d+\.\d+\.\d+/g, vTag);
});

updateFile('src-tauri/tauri.conf.json', (content) => {
  return content.replace(/"version":\s*"[^"]+"/, `"version": "${version}"`);
});

updateFile('src-tauri/Cargo.toml', (content) => {
  return content.replace(/^version = "[^"]+"/m, `version = "${version}"`);
});

updateFile('install.bat', (content) => {
  return content.replace(/set "APP_VERSION=[^"]+"/, `set "APP_VERSION=${version}"`);
});

updateFile('scripts/export_github_core.js', (content) => {
  return content.replace(/let version = '[^']+';/, `let version = '${version}';`);
});

updateFile('public/module-manifest.json', (content) => {
  let res = content.replace(/"coreVersion":\s*"[^"]+"/, `"coreVersion": "${version}"`);
  res = res.replace(/"version":\s*"[^"]+"/g, `"version": "${version}"`);
  return res;
});

const batFiles = [
  'build.bat',
  'build_installer.bat',
  'build_release.bat',
  'build_tauri_modules.bat',
  'github_sync.bat',
  'github_release.bat'
];
batFiles.forEach(file => {
  updateFile(file, (content) => {
    return content.replace(/v\d+\.\d+\.\d+/g, vTag);
  });
});

console.log(`=======================================================`);
console.log(`[SUCCESS] Synchronized ${updatedCount} files to version ${vTag}`);
console.log(`=======================================================`);
