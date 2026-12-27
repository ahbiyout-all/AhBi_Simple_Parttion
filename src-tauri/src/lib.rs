use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use tauri::command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(serde::Serialize)]
struct CommandResult {
    success: bool,
    output: Option<String>,
    error: Option<String>,
}

#[derive(serde::Serialize)]
struct SaveFileResult {
    success: bool,
    path: Option<String>,
    output: Option<String>,
    error: Option<String>,
}

#[cfg(windows)]
extern "system" {
    fn GetOEMCP() -> u32;
    fn GetACP() -> u32;
    fn MultiByteToWideChar(
        code_page: u32,
        dw_flags: u32,
        lp_multi_byte_str: *const u8,
        cb_multi_byte: i32,
        lp_wide_char_str: *mut u16,
        cch_wide_char: i32,
    ) -> i32;
}

#[cfg(windows)]
fn decode_with_codepage(bytes: &[u8], code_page: u32) -> Option<String> {
    if bytes.is_empty() || bytes.len() > (i32::MAX as usize) {
        return None;
    }
    unsafe {
        let needed = MultiByteToWideChar(
            code_page,
            0,
            bytes.as_ptr(),
            bytes.len() as i32,
            std::ptr::null_mut(),
            0,
        );
        if needed <= 0 {
            return None;
        }
        let mut wide = vec![0u16; needed as usize];
        let written = MultiByteToWideChar(
            code_page,
            0,
            bytes.as_ptr(),
            bytes.len() as i32,
            wide.as_mut_ptr(),
            needed,
        );
        if written <= 0 {
            return None;
        }
        wide.truncate(written as usize);
        Some(String::from_utf16_lossy(&wide))
    }
}

fn decode_process_bytes(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let utf16: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|chunk| u16::from_le_bytes([chunk[0], chunk[1]]))
            .collect();
        return String::from_utf16_lossy(&utf16);
    }
    let slice = if bytes.len() >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF {
        &bytes[3..]
    } else {
        bytes
    };
    if let Ok(utf8) = std::str::from_utf8(slice) {
        return utf8.to_string();
    }
    #[cfg(windows)]
    unsafe {
        let oem_cp = GetOEMCP();
        if oem_cp != 65001 {
            if let Some(decoded) = decode_with_codepage(slice, oem_cp) {
                return decoded;
            }
        }
        let acp = GetACP();
        if acp != 65001 && acp != oem_cp {
            if let Some(decoded) = decode_with_codepage(slice, acp) {
                return decoded;
            }
        }
    }
    String::from_utf8_lossy(slice).into_owned()
}

fn is_winpe_env() -> bool {
    #[cfg(windows)]
    {
        if std::path::Path::new("X:\\Windows\\System32\\winpe.bmp").exists() {
            return true;
        }
        if let Ok(sys_drive) = std::env::var("SystemDrive") {
            if sys_drive.eq_ignore_ascii_case("X:") {
                return true;
            }
        }
        let hklm = winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE);
        if hklm.open_subkey("System\\CurrentControlSet\\Control\\MiniNT").is_ok() {
            return true;
        }
    }
    false
}

fn sanitize_filename(name: &str) -> Option<String> {
    let leaf = name
        .rsplit(|c| c == '/' || c == '\\')
        .next()
        .unwrap_or("")
        .trim();
    let cleaned: String = leaf
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\0'))
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        None
    } else {
        Some(cleaned)
    }
}

fn run_process_with_timeout(
    program: &std::ffi::OsStr,
    args: &[&str],
    timeout_secs: u64,
) -> Result<(bool, String, String), std::io::Error> {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut out) = stdout_pipe {
            let _ = out.read_to_end(&mut buf);
        }
        buf
    });

    let stderr_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut err) = stderr_pipe {
            let _ = err.read_to_end(&mut buf);
        }
        buf
    });

    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    let mut timed_out = false;
    let status = loop {
        match child.try_wait()? {
            Some(status) => break Some(status),
            None => {
                if Instant::now() >= deadline {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break None;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    };

    let stdout_bytes = stdout_handle.join().unwrap_or_default();
    let stderr_bytes = stderr_handle.join().unwrap_or_default();
    let stdout = decode_process_bytes(&stdout_bytes);
    let stderr = decode_process_bytes(&stderr_bytes);

    if timed_out {
        return Err(std::io::Error::new(
            std::io::ErrorKind::TimedOut,
            format!("Process execution timed out ({}s).", timeout_secs),
        ));
    }

    let ok = status.map(|s| s.success()).unwrap_or(false);
    Ok((ok, stdout, stderr))
}

#[command]
async fn run_powershell(script: String) -> CommandResult {
    let task = tauri::async_runtime::spawn_blocking(move || {
        let full_script = format!(
            "$OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n\
             [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n\
             chcp 65001 >$null;\n\
             {}",
            script
        );

        use base64::{Engine as _, engine::general_purpose};
        let utf16: Vec<u16> = full_script.encode_utf16().collect();
        let mut utf16_bytes = Vec::with_capacity(utf16.len() * 2);
        for &u in &utf16 {
            utf16_bytes.extend_from_slice(&u.to_le_bytes());
        }
        let encoded_command = general_purpose::STANDARD.encode(&utf16_bytes);

        let ps_paths = [
            "powershell.exe",
            "X:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
            "X:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe",
            "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
            "C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe",
        ];

        let lower_script = script.to_lowercase();
        let timeout_secs: u64 = if lower_script.contains("dism")
            || lower_script.contains("chkdsk")
            || lower_script.contains("/capture-image")
            || lower_script.contains("/apply-image")
            || lower_script.contains("/export-image")
            || lower_script.contains("compact vdisk")
            || lower_script.contains("repair-volume")
        {
            3600
        } else {
            180
        };

        for path in ps_paths.iter() {
            match run_process_with_timeout(
                std::ffi::OsStr::new(path),
                &["-NoProfile", "-ExecutionPolicy", "Bypass", "-NonInteractive", "-EncodedCommand", &encoded_command],
                timeout_secs,
            ) {
                Ok((ok, stdout, stderr)) => {
                    let clean_stderr = if let Some(idx) = stderr.find("#< CLIXML") {
                        stderr[..idx].trim().to_string()
                    } else {
                        stderr.trim().to_string()
                    };
                    return CommandResult {
                        success: ok && !stdout.contains("::ERROR::"),
                        output: if stdout.is_empty() { None } else { Some(stdout) },
                        error: if clean_stderr.is_empty() { None } else { Some(clean_stderr) },
                    };
                }
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {
                    return CommandResult {
                        success: false,
                        output: None,
                        error: Some(e.to_string()),
                    };
                }
                Err(_) => continue,
            }
        }

        CommandResult {
            success: false,
            output: None,
            error: Some("WinPE 환경에 PowerShell이 설치되어 있지 않거나 경로를 찾을 수 없습니다. WinPE 빌드 시 PowerShell(WinPE-PowerShell) 구성 요소를 추가해주세요.".to_string()),
        }
    });

    task.await.unwrap_or_else(|e| CommandResult {
        success: false,
        output: None,
        error: Some(format!("PowerShell task join error: {}", e)),
    })
}

#[command]
async fn run_cmd(cmd: String) -> CommandResult {
    let task = tauri::async_runtime::spawn_blocking(move || {
        let lower_cmd = cmd.to_lowercase();
        let timeout_secs: u64 = if lower_cmd.contains("dism")
            || lower_cmd.contains("chkdsk")
            || lower_cmd.contains("/capture-image")
            || lower_cmd.contains("/apply-image")
            || lower_cmd.contains("/export-image")
            || lower_cmd.contains("compact vdisk")
        {
            3600
        } else {
            180
        };

        let mut command = Command::new("cmd.exe");
        #[cfg(windows)]
        command.creation_flags(CREATE_NO_WINDOW);
        #[cfg(windows)]
        command.raw_arg(format!("/d /s /c \"{}\"", cmd));
        #[cfg(not(windows))]
        command.args(&["/d", "/s", "/c", &cmd]);

        command.stdout(Stdio::piped()).stderr(Stdio::piped());

        let mut child = match command.spawn() {
            Ok(c) => c,
            Err(e) => {
                return CommandResult {
                    success: false,
                    output: None,
                    error: Some(format!("CMD spawn failed: {}", e)),
                };
            }
        };

        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();
        let stdout_handle = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut out) = stdout_pipe {
                let _ = out.read_to_end(&mut buf);
            }
            buf
        });
        let stderr_handle = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut err) = stderr_pipe {
                let _ = err.read_to_end(&mut buf);
            }
            buf
        });

        let deadline = Instant::now() + Duration::from_secs(timeout_secs);
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break Some(s),
                Ok(None) => {
                    if Instant::now() >= deadline {
                        timed_out = true;
                        let _ = child.kill();
                        let _ = child.wait();
                        break None;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                Err(_) => break None,
            }
        };

        let stdout = decode_process_bytes(&stdout_handle.join().unwrap_or_default());
        let stderr = decode_process_bytes(&stderr_handle.join().unwrap_or_default());

        if timed_out {
            return CommandResult {
                success: false,
                output: None,
                error: Some(format!("CMD execution timed out ({}s).", timeout_secs)),
            };
        }

        let ok = status.map(|s| s.success()).unwrap_or(false);
        CommandResult {
            success: ok,
            output: if stdout.is_empty() { None } else { Some(stdout) },
            error: if stderr.is_empty() { None } else { Some(stderr) },
        }
    });

    task.await.unwrap_or_else(|e| CommandResult {
        success: false,
        output: None,
        error: Some(format!("CMD task join error: {}", e)),
    })
}

#[command]
async fn run_cpp_sidecar(action: String, payload_json: String) -> CommandResult {
    let task = tauri::async_runtime::spawn_blocking(move || {
        let mut exe_paths: Vec<std::path::PathBuf> = vec![
            std::path::PathBuf::from("ahbiyout_core.exe"),
            std::path::PathBuf::from("./ahbiyout_core.exe"),
            std::path::PathBuf::from("bin/ahbiyout_core.exe"),
            std::path::PathBuf::from("resources/ahbiyout_core.exe"),
        ];
        if let Ok(curr_exe) = std::env::current_exe() {
            if let Some(dir) = curr_exe.parent() {
                exe_paths.insert(0, dir.join("bin").join("ahbiyout_core.exe"));
                exe_paths.insert(0, dir.join("ahbiyout_core.exe"));
            }
        }

        let found_path = exe_paths.into_iter().find(|path| path.exists());

        if let Some(binary) = found_path {
            // Detect placeholder stub binaries written when C++ compilation was skipped
            let mut is_valid_pe = false;
            if let Ok(mut f) = std::fs::File::open(&binary) {
                let mut magic = [0u8; 2];
                if std::io::Read::read_exact(&mut f, &mut magic).is_ok() && magic == *b"MZ" {
                    is_valid_pe = true;
                }
            }
            if !is_valid_pe {
                return CommandResult {
                    success: false,
                    output: None,
                    error: Some("C++ Sidecar binary is a stub or invalid executable (missing MZ header). Failing over to fallback engine.".to_string()),
                };
            }

            let timeout_secs: u64 = if action.contains("imaging-op")
                || action.contains("disk-run-external")
                || action.contains("repair-run-external")
                || action.contains("chkdsk")
            {
                3600
            } else {
                120
            };

            match run_process_with_timeout(
                binary.as_os_str(),
                &[action.as_str(), payload_json.as_str()],
                timeout_secs,
            ) {
                Ok((ok, stdout, stderr)) => CommandResult {
                    success: ok,
                    output: if stdout.is_empty() { None } else { Some(stdout) },
                    error: if stderr.is_empty() { None } else { Some(stderr) },
                },
                Err(e) => CommandResult {
                    success: false,
                    output: None,
                    error: Some(e.to_string()),
                },
            }
        } else {
            CommandResult {
                success: false,
                output: None,
                error: Some("C++ 네이티브 사이드카(ahbiyout_core.exe)를 찾을 수 없거나 실행할 수 없습니다.".to_string()),
            }
        }
    });

    task.await.unwrap_or_else(|e| CommandResult {
        success: false,
        output: None,
        error: Some(format!("Sidecar task join error: {}", e)),
    })
}

#[command]
async fn get_path(name: String) -> Result<String, String> {
    match name.as_str() {
        "documents" => {
            if let Some(user_dirs) = directories::UserDirs::new() {
                if let Some(doc_dir) = user_dirs.document_dir() {
                    return Ok(doc_dir.to_string_lossy().into_owned());
                }
            }
            Ok("C:\\AhBi_Simple_Parttion_Data".to_string())
        },
        "temp" => Ok(std::env::temp_dir().to_string_lossy().into_owned()),
        "exe" => Ok(std::env::current_exe().unwrap_or_default().to_string_lossy().into_owned()),
        "portable-file" => Ok("".to_string()),
        _ => Ok("".to_string()),
    }
}

#[command]
async fn save_file(filename: String, content: String, folder: Option<String>) -> SaveFileResult {
    use std::fs;
    use std::path::PathBuf;

    let safe_name = match sanitize_filename(&filename) {
        Some(n) => n,
        None => {
            return SaveFileResult {
                success: false,
                path: None,
                output: None,
                error: Some("Invalid filename.".to_string()),
            };
        }
    };

    let default_dir = || {
        if is_winpe_env() {
            PathBuf::from("X:\\Windows\\Temp\\AhBi_Simple_Parttion\\Logs")
        } else {
            PathBuf::from("C:\\AhBi_Simple_Parttion_Data")
        }
    };

    let mut path = PathBuf::new();

    if let Some(f) = folder.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if f == "documents" {
            if let Some(user_dirs) = directories::UserDirs::new() {
                if let Some(doc_dir) = user_dirs.document_dir() {
                    path.push(doc_dir);
                    path.push("AhBi_Simple_Parttion_Logs");
                } else {
                    path = default_dir();
                }
            } else {
                path = default_dir();
            }
        } else {
            path.push(f);
        }
    } else {
        path = default_dir();
    }

    if !path.exists() {
        if let Err(e) = fs::create_dir_all(&path) {
            return SaveFileResult {
                success: false,
                path: None,
                output: None,
                error: Some(e.to_string()),
            };
        }
    }

    path.push(safe_name);

    match fs::write(&path, content) {
        Ok(_) => {
            let saved = path.to_string_lossy().into_owned();
            SaveFileResult {
                success: true,
                path: Some(saved.clone()),
                output: Some(saved),
                error: None,
            }
        }
        Err(e) => SaveFileResult {
            success: false,
            path: None,
            output: None,
            error: Some(e.to_string()),
        },
    }
}

#[command]
async fn check_is_admin() -> bool {
    #[cfg(windows)]
    {
        if is_winpe_env() {
            return true;
        }

        if let Ok(output) = Command::new("cmd.exe")
            .creation_flags(CREATE_NO_WINDOW)
            .args(&["/c", "net session >nul 2>&1"])
            .output()
        {
            if output.status.success() {
                return true;
            }
        }

        if let Ok(output) = Command::new("fltmc.exe")
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            return output.status.success();
        }
        return false;
    }
    #[cfg(not(windows))]
    {
        true
    }
}

#[command]
async fn restart_as_admin() -> CommandResult {
    #[cfg(windows)]
    {
        if let Ok(exe_path) = std::env::current_exe() {
            let exe_str = exe_path.to_string_lossy().to_string();
            let ps_script = format!("Start-Process -FilePath '{}' -Verb RunAs", exe_str.replace("'", "''"));
            let ps_paths = [
                "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
                "C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe",
                "X:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
                "powershell.exe",
            ];

            for ps in ps_paths.iter() {
                if let Ok(out) = Command::new(ps)
                    .creation_flags(CREATE_NO_WINDOW)
                    .args(&["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-Command", &ps_script])
                    .output()
                {
                    if out.status.success() {
                        std::process::exit(0);
                    }
                    let err_msg = decode_process_bytes(&out.stderr).trim().to_string();
                    return CommandResult {
                        success: false,
                        output: None,
                        error: Some(if err_msg.is_empty() {
                            "UAC administrator elevation was canceled or denied.".to_string()
                        } else {
                            err_msg
                        }),
                    };
                }
            }

            return CommandResult {
                success: false,
                output: None,
                error: Some("PowerShell executable not found to request UAC elevation. Please run the application as Administrator manually.".to_string()),
            };
        }
    }
    CommandResult {
        success: false,
        output: None,
        error: Some("Unable to determine current executable path for elevation.".to_string()),
    }
}

#[command]
async fn quit_app() {
    std::process::exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![run_powershell, run_cmd, run_cpp_sidecar, get_path, save_file, check_is_admin, restart_as_admin, quit_app])
        .setup(|app| {
            let title = "AhBi_Simple_Parttion - Disk & Partition Manager";
            let init_script = "window.__TAURI_STANDALONE_MODE__ = 'standalone'; window.__TAURI_STANDALONE_TAB__ = 'disk';";
            
            let mut win_builder = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into())
            )
            .title(title)
            .inner_size(1280.0, 900.0);
            
            if !init_script.is_empty() {
                win_builder = win_builder.initialization_script(&init_script);
            }
            
            let _window = win_builder.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
