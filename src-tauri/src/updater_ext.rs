use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn download_and_install_windows_update(
    app: AppHandle,
    url: String,
    file_name: String,
) -> Result<(), String> {
    let trimmed_url = url.trim().to_string();
    if !trimmed_url.starts_with("https://") && !trimmed_url.starts_with("http://") {
        return Err("آدرس فایل به‌روزرسانی معتبر نیست.".to_string());
    }

    let safe_name: String = file_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let final_name = if safe_name.to_lowercase().ends_with(".exe")
        || safe_name.to_lowercase().ends_with(".msi")
    {
        safe_name
    } else {
        "nota-update-setup.exe".to_string()
    };

    let dest_dir = std::env::temp_dir().join("nota-updates");
    std::fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("خطا در ساخت پوشه موقت به‌روزرسانی: {e}"))?;
    let dest_path = dest_dir.join(&final_name);
    let dest_str = dest_path.to_string_lossy().to_string();

    let url_clone = trimmed_url.clone();
    let dest_clone = dest_str.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        // Download release binary directly using PowerShell TLS 1.2 without opening a console window
        let ps_script = format!(
            "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; \
             $ProgressPreference = 'SilentlyContinue'; \
             Invoke-WebRequest -Uri '{}' -OutFile '{}' -UseBasicParsing",
            url_clone.replace('\'', "''"),
            dest_clone.replace('\'', "''")
        );

        let status = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("خطا در اجرای دانلودر ویندوز: {e}"))?;

        if !status.success() {
            return Err("دانلود فایل به‌روزرسانی از گیت‌هاب ناموفق بود.".to_string());
        }

        let meta = std::fs::metadata(&dest_clone)
            .map_err(|_| "فایل دانلودشده یافت نشد.".to_string())?;
        if meta.len() < 100_000 {
            let _ = std::fs::remove_file(&dest_clone);
            return Err("فایل به‌روزرسانی ناقص دانلود شد.".to_string());
        }
        if dest_clone.to_lowercase().ends_with(".exe") {
            let mut header = [0u8; 2];
            use std::io::Read;
            let mut f = std::fs::File::open(&dest_clone)
                .map_err(|_| "امکان خواندن فایل دانلودشده وجود ندارد.".to_string())?;
            if f.read_exact(&mut header).is_err() || header != *b"MZ" {
                let _ = std::fs::remove_file(&dest_clone);
                return Err("فایل دانلودشده یک نصاب معتبر ویندوز نیست.".to_string());
            }
        }

        // Launch installer cleanly after current process releases nota.exe file lock (supports in-place upgrade without uninstall!)
        let escaped_dest = dest_clone.replace('\'', "''");
        let current_pid = std::process::id();
        let launch_cmd = if dest_clone.to_lowercase().ends_with(".msi") {
            format!(
                "Wait-Process -Id {current_pid} -Timeout 15 -ErrorAction SilentlyContinue; \
                 Start-Sleep -Milliseconds 500; \
                 Start-Process msiexec -ArgumentList '/i','\"{escaped_dest}\"','/passive'"
            )
        } else {
            format!(
                "Wait-Process -Id {current_pid} -Timeout 15 -ErrorAction SilentlyContinue; \
                 Start-Sleep -Milliseconds 500; \
                 Start-Process -FilePath '{escaped_dest}' -ArgumentList '/P','/R'"
            )
        };

        std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &launch_cmd,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("خطا در اجرای نصاب به‌روزرسانی: {e}"))?;

        Ok(())
    })
    .await
    .map_err(|e| format!("خطای داخلی به‌روزرسانی: {e}"))??;

    // Exit current instance cleanly after a short delay so Wait-Process triggers the installer immediately
    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(350));
        if let Some(win) = app_clone.get_webview_window("main") {
            let _ = win.destroy();
        }
        app_clone.exit(0);
    });

    Ok(())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn download_and_install_windows_update(
    _app: AppHandle,
    _url: String,
    _file_name: String,
) -> Result<(), String> {
    let _ = _app.path();
    Err("این دستور مخصوص ویندوز است.".to_string())
}
