export interface HelpItem {
  title: string;
  description: string;
  technicalDetail: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  category: string;
  winpeReady?: boolean;
  safeModeReady?: boolean;
}

export const HELP_DATA: Record<string, HelpItem> = {
  createRestorePoint: {
    title: '시스템 복원 지점 생성',
    description: '현재 시스템의 주요 설정과 레지스트리 상태를 스냅샷으로 저장합니다.',
    technicalDetail:
      'PowerShell의 Checkpoint-Computer cmdlet을 사용합니다. 시스템 복원 서비스(vss)가 비활성화된 경우 자동으로 활성화하며, C: 드라이브를 대상으로 복원 지점을 생성합니다. 작업 실패 시 시스템을 이전 상태로 되돌릴 수 있는 가장 확실한 방법입니다.',
    riskLevel: 'LOW',
    category: 'DISK',
  },
  sysRequirements: {
    title: '디스크 & 하드웨어 진단 요약',
    description: '현재 시스템의 드라이브 SMART 상태, 물리 디스크 토폴로지, WinPE/Host 구동 모드 사양 요약 가이드입니다.',
    technicalDetail:
      'Win32 GetSystemInfo, GlobalMemoryStatusEx 및 direct IOCTL_STORAGE_QUERY_PROPERTY를 활용하여 디스크 SMART 수명/온도, 논리 볼륨 구성 및 실행 환경을 실시간 진단합니다.',
    riskLevel: 'LOW',
    category: 'DISK',
    winpeReady: true,
    safeModeReady: true,
  },
  captureWim: {
    title: 'WIM 이미지 생성 (Capture)',
    description: '현재 드라이브의 모든 데이터를 WIM 이미지 파일로 캡처하여 백업합니다.',
    technicalDetail:
      'DISM /Capture-Image 명령을 사용합니다. 최적화된 Wimscript.ini를 자동으로 적용하여 가상 메모리 파일, 휴지통, 시스템 복원 지점 등을 제외하고, 이미 압축된 파일(ZIP, MP4 등)의 중복 압축을 방지함으로써 이미지 용량 축소와 작업 시간 단축을 실현합니다.',
    riskLevel: 'LOW',
    category: 'DISK',
    winpeReady: true,
  },
  applyWim: {
    title: 'WIM 이미지 복구 (Apply)',
    description: '백업된 WIM 이미지 파일을 대상 드라이브에 풀어내어 시스템을 복원합니다.',
    technicalDetail:
      'DISM /Apply-Image 명령을 사용합니다. 대상 드라이브의 기존 데이터는 유지될 수 있으나, 일반적으로 포맷 후 복원하는 것이 권장됩니다. 부팅 가능한 이미지를 복원한 후에는 BCDBoot 명령으로 부팅 파일을 재구성해야 할 수 있습니다.',
    riskLevel: 'HIGH',
    category: 'DISK',
    winpeReady: true,
  },
  formatPartition: {
    title: '파티션 포맷 (Quick Format)',
    description: '선택한 파티션의 파일 시스템을 초기화하여 모든 데이터를 삭제합니다.',
    technicalDetail:
      'format 명령을 /q (빠른 포맷) 옵션과 함께 사용하여 NTFS/FAT32/exFAT 파일 시스템으로 초기화합니다. WIM 이미지 복구 전에 실행하면 기존 파일과의 충돌을 방지하고 깨끗한 상태에서 복원할 수 있습니다. 시스템 드라이브 포맷 시 주의가 필요합니다.',
    riskLevel: 'HIGH',
    category: 'DISK',
    winpeReady: true,
  },
  restartVSS: {
    title: '볼륨 섀도 복사본(VSS) 서비스 재시작',
    description: '시스템 복원 지점 생성 또는 볼륨 섀도 스냅샷 작업에서 오류가 발생할 때 VSS 서비스를 재시작합니다.',
    technicalDetail:
      'Volume Shadow Copy (vss) 서비스를 강제로 중지하고 다시 시작하여 스냅샷 생성 및 섀도 스토리지 할당 프로세스의 일시적인 교착 상태를 해결합니다.',
    riskLevel: 'LOW',
    category: 'DISK',
  },
  chkdsk: {
    title: 'CHKDSK 파일 시스템 및 배드 섹터 검사',
    description: 'NTFS/FAT32 파티션의 파일 시스템 오류 및 물리적 배드 섹터를 검사하고 복구합니다.',
    technicalDetail:
      'chkdsk <Drive>: /f /r /x 명령을 통해 손상된 MFT/파일 레코드를 수정하고 읽기 불가능한 섹터를 식별하여 안전 영역으로 격리합니다.',
    riskLevel: 'MEDIUM',
    category: 'DISK',
    winpeReady: true,
    safeModeReady: true,
  },
  bootRepair: {
    title: 'EFI 부팅 파티션 및 BCD 부트로더 복구',
    description: '손상된 EFI 시스템 파티션(ESP)과 BCD 부트 구성 데이터를 재작성하여 Windows 부팅을 복구합니다.',
    technicalDetail:
      'ESP 볼륨을 임시 드라이브 문자로 마운트한 뒤 bcdboot <WindowsDrive>:\\Windows /s <EspDrive>: /f ALL 및 bootrec 명령으로 부트 레코드와 EFI 부트 파일을 재구성합니다.',
    riskLevel: 'HIGH',
    category: 'DISK',
    winpeReady: true,
  },
};

export const HELP_DATA_EN: Record<string, HelpItem> = {
  createRestorePoint: {
    title: 'Create System Restore Point',
    description: 'Saves a snapshot of current system settings and registry state.',
    technicalDetail:
      'Uses PowerShell Checkpoint-Computer cmdlet. Automatically enables System Restore service (vss) if disabled. This is the most reliable way to revert changes if a partition task fails.',
    riskLevel: 'LOW',
    category: 'DISK',
  },
  sysRequirements: {
    title: 'Disk & Hardware Diagnostics Summary',
    description: 'Summary of drive SMART health status, physical disk topology, and WinPE/Host execution mode.',
    technicalDetail:
      'Queries drive SMART wear/temperature metrics, logical volume layout, and memory capacity using Win32 API and direct IOCTL_STORAGE_QUERY_PROPERTY calls.',
    riskLevel: 'LOW',
    category: 'DISK',
    winpeReady: true,
    safeModeReady: true,
  },
  captureWim: {
    title: 'Create WIM Image (Capture)',
    description: 'Captures all data from the current drive into a WIM image file for backup.',
    technicalDetail:
      'Uses the DISM /Capture-Image command. Automatically applies an optimized Wimscript.ini to exclude virtual memory files, recycle bins, and system restore points while avoiding redundant compression.',
    riskLevel: 'LOW',
    category: 'DISK',
    winpeReady: true,
  },
  applyWim: {
    title: 'Restore WIM Image (Apply)',
    description: 'Extracts a backed-up WIM image file to a target drive to restore the system.',
    technicalDetail:
      'Uses the DISM /Apply-Image command. While existing data on the target drive may remain, formatting before restoration is generally recommended. Reconfigure boot files via BCDBoot after applying a bootable OS image.',
    riskLevel: 'HIGH',
    category: 'DISK',
    winpeReady: true,
  },
  formatPartition: {
    title: 'Format Partition (Quick Format)',
    description: 'Initializes the file system of the selected partition, deleting all data.',
    technicalDetail:
      'Uses the format command with /q (quick format) to initialize NTFS/FAT32/exFAT filesystems. Running this before WIM restoration prevents conflicts with leftover files. Use caution with system partitions.',
    riskLevel: 'HIGH',
    category: 'DISK',
    winpeReady: true,
  },
  restartVSS: {
    title: 'Restart Volume Shadow Copy (VSS)',
    description: 'Restarts the VSS service when restore point or volume snapshot creation encounters errors.',
    technicalDetail:
      'Forcefully stops and restarts the Volume Shadow Copy (vss) service to resolve temporary deadlocks in snapshot creation and shadow storage allocation.',
    riskLevel: 'LOW',
    category: 'DISK',
  },
  chkdsk: {
    title: 'CHKDSK Filesystem & Bad Sector Repair',
    description: 'Scans and repairs NTFS/FAT32 filesystem corruption and unreadable physical sectors.',
    technicalDetail:
      'Executes chkdsk <Drive>: /f /r /x to repair corrupted MFT entries and relocate data from failing disk sectors.',
    riskLevel: 'MEDIUM',
    category: 'DISK',
    winpeReady: true,
    safeModeReady: true,
  },
  bootRepair: {
    title: 'EFI Boot Partition & BCD Repair',
    description: 'Rebuilds damaged EFI System Partition (ESP) and BCD boot records to restore Windows bootability.',
    technicalDetail:
      'Mounts the ESP volume to a temporary drive letter and runs bcdboot <WindowsDrive>:\\Windows /s <EspDrive>: /f ALL alongside bootrec repairs.',
    riskLevel: 'HIGH',
    category: 'DISK',
    winpeReady: true,
  },
};
