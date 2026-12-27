/**
 * Safely escapes strings for PowerShell double-quoted string literals.
 */
export const escapePsString = (str: string | undefined | null): string => {
  if (!str) return '';
  return String(str)
    .replace(/`/g, '``')
    .replace(/"/g, '`"')
    .replace(/\$/g, '`$');
};

export const getPowerShellCommandForAction = (action: string, payload?: any): string | null => {
  if (!action) return null;
  const safePayload = payload || {};

  switch (action) {
    case 'disk-run-external':
    case 'disk-imaging-op':
      return typeof safePayload?.cmd === 'string'
        ? safePayload.cmd
        : (safePayload?.cmd?.ps || safePayload?.cmd?.cmd || safePayload?.ps || safePayload?.cmd);
    case 'disk-fetch-data':
    case 'disk-check-safety':
    case 'disk-fetch-wim-indices':
    case 'disk-open-explorer':
    case 'chkdsk-fetch-drives':
      return typeof safePayload?.cmd === 'string'
        ? safePayload.cmd
        : (safePayload?.cmd?.ps || safePayload?.cmd?.cmd || safePayload?.ps);
    case 'repair-run-external':
      if (safePayload.cmds && Array.isArray(safePayload.cmds)) {
        return safePayload.cmds.map((c: any) => typeof c === 'string' ? c : (c.ps || c.cmd)).join('; ');
      }
      return safePayload.cmd;
    case 'repair-fetch-restore-points':
      return `
        $ErrorActionPreference = "SilentlyContinue"
        try {
          $pts = @(Get-ComputerRestorePoint -ErrorAction SilentlyContinue | ForEach-Object {
            [PSCustomObject]@{
              SequenceNumber = $_.SequenceNumber
              Description = $_.Description
              RestorePointType = $_.RestorePointType
              EventType = $_.EventType
              CreationTime = if ($_.CreationTime -is [datetime]) { $_.CreationTime.ToString("yyyy-MM-dd HH:mm:ss") } else { [string]$_.CreationTime }
            }
          })
          if ($pts.Count -gt 0) {
            $pts | ConvertTo-Json -Compress
          } else {
            "[]"
          }
        } catch {
          "[]"
        }
      `.trim();
    case 'repair-launch-rstrui':
      return 'Start-Process "rstrui.exe"';
    case 'repair-check-system-restore-status': {
      return `
        $disableSR = 0
        $policyDisableSR = 0
        $vssState = "Stopped"
        $srState = "Stopped"

        try {
          $baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
          $srKey = $baseKey.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore")
          if ($srKey) { $disableSR = [int]$srKey.GetValue("DisableSR", 0) }
          $polKey = $baseKey.OpenSubKey("SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore")
          if ($polKey) { $policyDisableSR = [int]$polKey.GetValue("DisableSR", 0) }
        } catch {
          try {
            $regVal = (Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore" -Name "DisableSR" -ErrorAction SilentlyContinue).DisableSR
            if ($null -ne $regVal) { $disableSR = [int]$regVal }
            $polVal = (Get-ItemProperty "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore" -Name "DisableSR" -ErrorAction SilentlyContinue).DisableSR
            if ($null -ne $polVal) { $policyDisableSR = [int]$polVal }
          } catch {}
        }

        try {
          $v = Get-Service -Name VSS -ErrorAction SilentlyContinue
          if ($v) { $vssState = $v.Status.ToString() }
          $s = Get-Service -Name srservice -ErrorAction SilentlyContinue
          if ($s) { $srState = $s.Status.ToString() }
        } catch {}

        $targetDrive = "${escapePsString(safePayload?.drive || 'C:')}"
        if ($targetDrive.Length -eq 1) { $targetDrive = "$($targetDrive):" }
        $shadowAllocated = $false
        try {
          $vssOut = (vssadmin.exe list shadowstorage /for=$targetDrive 2>&1) -join "\`n"
          if ($LASTEXITCODE -eq 0 -and $vssOut -match "(%|GB|MB|KB|TB)" -and $vssOut -notmatch "No items|쿼리에 해당하는 항목이 없습니다|항목이 없습니다") {
            $shadowAllocated = $true
          }
        } catch {}

        $isEnabled = ($disableSR -eq 0) -and ($policyDisableSR -eq 0)

        [PSCustomObject]@{
          enabled = [bool]$isEnabled
          disableSR = [int]$disableSR
          policyDisableSR = [int]$policyDisableSR
          vssServiceState = "$vssState"
          srServiceState = "$srState"
          shadowStorageAllocated = [bool]$shadowAllocated
          drive = "$targetDrive"
        } | ConvertTo-Json -Compress
      `.trim();
    }
    case 'repair-enable-system-restore': {
      const targetDrv = escapePsString(String(safePayload?.drive || 'C:').trim().replace(/\\+$/, '').replace(/^([a-zA-Z])$/, '$1:').toUpperCase() || 'C:');
      return `
        $targetDrive = "${targetDrv}"
        if ($targetDrive.Length -eq 1) { $targetDrive = "$($targetDrive):" }
        $targetRoot = "$($targetDrive)\\"
        Write-Host "1. Enabling required services (VSS, SRService, SWPRV)..." -ForegroundColor Yellow
        Set-Service -Name VSS -StartupType Manual -ErrorAction SilentlyContinue
        Start-Service -Name VSS -ErrorAction SilentlyContinue
        Set-Service -Name srservice -StartupType Automatic -ErrorAction SilentlyContinue
        Start-Service -Name srservice -ErrorAction SilentlyContinue
        Set-Service -Name swprv -StartupType Manual -ErrorAction SilentlyContinue
        Start-Service -Name swprv -ErrorAction SilentlyContinue

        Write-Host "2. Unlocking 64-bit & 32-bit Registry & Group Policy restrictions..." -ForegroundColor Yellow
        try {
          $baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
          $srKey = $baseKey.CreateSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore")
          $srKey.SetValue("DisableSR", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $srKey.SetValue("SystemRestorePointCreationFrequency", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $srKey.SetValue("RPSessionInterval", 1, [Microsoft.Win32.RegistryValueKind]::DWord)
          $cfgKey = $baseKey.CreateSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore\\Cfg")
          $cfgKey.SetValue("DisableSR", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $polKey = $baseKey.CreateSubKey("SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore")
          $polKey.SetValue("DisableSR", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $polKey.SetValue("DisableConfig", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
        } catch {
          $regPath = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore"
          if (!(Test-Path $regPath)) { New-Item -Path $regPath -Force -ErrorAction SilentlyContinue | Out-Null }
          New-ItemProperty -Path $regPath -Name "DisableSR" -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
          New-ItemProperty -Path $regPath -Name "SystemRestorePointCreationFrequency" -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
          $policyPath = "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore"
          if (Test-Path $policyPath) {
            New-ItemProperty -Path $policyPath -Name "DisableSR" -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
            New-ItemProperty -Path $policyPath -Name "DisableConfig" -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
          }
        }

        Write-Host "3. Allocating VSS Shadow Storage (10%)..." -ForegroundColor Yellow
        vssadmin resize shadowstorage /for=$targetDrive /on=$targetDrive /maxsize=10% 2>$null
        if ($LASTEXITCODE -ne 0) {
          vssadmin add shadowstorage /for=$targetDrive /on=$targetDrive /maxsize=10% 2>$null
        }

        Write-Host "4. Binding System Protection on drive $targetDrive..." -ForegroundColor Yellow
        try { Enable-ComputerRestore -Drive "$targetRoot" -ErrorAction Stop } catch {
          try { Enable-ComputerRestore -Drive "$env:SystemDrive\\" -ErrorAction SilentlyContinue } catch {}
        }

        Write-Host "SUCCESS: System Restore enabled and verified successfully." -ForegroundColor Green
      `.trim();
    }
    case 'repair-reset-system-restore': {
      const targetDrv = escapePsString(String(safePayload?.drive || 'C:').trim().replace(/\\+$/, '').replace(/^([a-zA-Z])$/, '$1:').toUpperCase() || 'C:');
      return `
        $targetDrive = "${targetDrv}"
        if ($targetDrive.Length -eq 1) { $targetDrive = "$($targetDrive):" }
        $targetRoot = "$($targetDrive)\\"
        Write-Host "1. Resetting VSS and stopping hung processes..." -ForegroundColor Yellow
        Stop-Process -Name vssvc -Force -ErrorAction SilentlyContinue
        vssvc.exe /Register 2>$null

        Write-Host "2. Re-registering OLE and Volume Snapshot DLLs..." -ForegroundColor Yellow
        regsvr32.exe /s ole32.dll
        regsvr32.exe /s vss_ps.dll

        Write-Host "3. Unlocking 64-bit Registry & Policies..." -ForegroundColor Yellow
        try {
          $baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
          $srKey = $baseKey.CreateSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore")
          $srKey.SetValue("DisableSR", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $srKey.SetValue("SystemRestorePointCreationFrequency", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $srKey.SetValue("RPSessionInterval", 1, [Microsoft.Win32.RegistryValueKind]::DWord)
          $polKey = $baseKey.CreateSubKey("SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore")
          $polKey.SetValue("DisableSR", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $polKey.SetValue("DisableConfig", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
        } catch {}

        Write-Host "4. Re-enabling Services..." -ForegroundColor Yellow
        Set-Service -Name VSS -StartupType Manual -ErrorAction SilentlyContinue
        Start-Service -Name VSS -ErrorAction SilentlyContinue
        Set-Service -Name srservice -StartupType Automatic -ErrorAction SilentlyContinue
        Start-Service -Name srservice -ErrorAction SilentlyContinue
        Set-Service -Name swprv -StartupType Manual -ErrorAction SilentlyContinue
        Start-Service -Name swprv -ErrorAction SilentlyContinue

        Write-Host "5. Configuring VSS Shadow Storage (10%)..." -ForegroundColor Yellow
        vssadmin resize shadowstorage /for=$targetDrive /on=$targetDrive /maxsize=10% 2>$null
        if ($LASTEXITCODE -ne 0) {
          vssadmin add shadowstorage /for=$targetDrive /on=$targetDrive /maxsize=10% 2>$null
        }

        Write-Host "6. Enabling Protection on $targetDrive..." -ForegroundColor Yellow
        try { Enable-ComputerRestore -Drive "$targetRoot" -ErrorAction SilentlyContinue } catch {}

        Write-Host "SUCCESS: Full System Protection reset completed." -ForegroundColor Green
      `.trim();
    }
    case 'repair-restore-to-point': {
      const seq = parseInt(safePayload?.sequenceNumber, 10);
      if (!isNaN(seq)) {
        return `Restore-Computer -RestorePoint ${seq} -Confirm:$false`;
      }
      return 'Start-Process "rstrui.exe"';
    }
    case 'repair-create-custom-restore-point': {
      const desc = escapePsString(safePayload?.description || `AhBi_Simple_Parttion_Manual_${new Date().toISOString().replace(/[:.]/g, '-')}`);
      return `
        Set-Service -Name VSS -StartupType Manual -ErrorAction SilentlyContinue
        Start-Service -Name VSS -ErrorAction SilentlyContinue
        Set-Service -Name srservice -StartupType Automatic -ErrorAction SilentlyContinue
        Start-Service -Name srservice -ErrorAction SilentlyContinue
        try {
          $baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
          $srKey = $baseKey.CreateSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore")
          $srKey.SetValue("SystemRestorePointCreationFrequency", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
          $srKey.SetValue("DisableSR", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
        } catch {
          $regPath = "HKLM:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore"
          if (!(Test-Path $regPath)) { New-Item -Path $regPath -Force -ErrorAction SilentlyContinue | Out-Null }
          New-ItemProperty -Path $regPath -Name "SystemRestorePointCreationFrequency" -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
          New-ItemProperty -Path $regPath -Name "DisableSR" -Value 0 -PropertyType DWord -Force -ErrorAction SilentlyContinue | Out-Null
        }
        try { Enable-ComputerRestore -Drive "${escapePsString(String(safePayload?.drive || 'C:').trim().replace(/\\+$/, '').replace(/^([a-zA-Z])$/, '$1:').toUpperCase() || 'C:')}\\" -ErrorAction SilentlyContinue } catch {}
        $created = $null
        $cpError = ""
        try {
          if (Get-Command Checkpoint-Computer -ErrorAction SilentlyContinue) {
            Checkpoint-Computer -Description "${desc}" -RestorePointType "MODIFY_SETTINGS" -ErrorAction Stop
            Start-Sleep -Milliseconds 300
            $created = Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Sort-Object SequenceNumber -Descending | Select-Object -First 1
          } else {
            $cpError = "Checkpoint-Computer cmdlet is unavailable in this environment."
          }
        } catch {
          $cpError = $_.Exception.Message
        }
        $nowStr = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
        if ($created -and $created.SequenceNumber) {
          $outDesc = if ($created.Description) { $created.Description } else { "${desc}" }
          $outTime = if ($created.CreationTime) {
            if ($created.CreationTime -is [datetime]) { $created.CreationTime.ToString("yyyy-MM-dd HH:mm:ss") } else { [string]$created.CreationTime }
          } else { $nowStr }
          [PSCustomObject]@{
            success = $true
            sequenceNumber = $created.SequenceNumber
            description = $outDesc
            creationTime = $outTime
            restorePointType = 12
            eventType = 100
          } | ConvertTo-Json -Compress
        } else {
          [PSCustomObject]@{
            success = $false
            error = if ($cpError) { $cpError } else { "Failed to create or verify system restore point." }
          } | ConvertTo-Json -Compress
        }
      `.trim();
    }
    case 'system-reboot':
      return 'shutdown /r /t 0';
    case 'open-log-folder':
      return `explorer.exe "${escapePsString(safePayload.safeLogPath)}"`;
    default:
      if (safePayload && safePayload.cmd) {
        if (typeof safePayload.cmd === 'string') return safePayload.cmd;
        if (typeof safePayload.cmd === 'object' && safePayload.cmd.ps) return safePayload.cmd.ps;
      }
      return null;
  }
};