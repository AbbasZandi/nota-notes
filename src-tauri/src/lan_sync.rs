use serde::Serialize;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncHostStatus {
    pub running: bool,
    pub port: u16,
    pub token: String,
    pub local_url: String,
    pub sync_code: String,
    pub all_urls: Vec<String>,
}

pub struct RunningHost {
    stop_flag: Arc<AtomicBool>,
    port: u16,
    token: String,
    local_ip: String,
    all_ips: Vec<String>,
}

pub struct SyncHostState(pub Mutex<Option<RunningHost>>);

fn ip_priority(ip: &str) -> u8 {
    if ip.starts_with("192.168.") {
        0
    } else if ip.starts_with("10.") {
        1
    } else if let Some(rest) = ip.strip_prefix("172.") {
        let second = rest
            .split('.')
            .next()
            .and_then(|s| s.parse::<u8>().ok())
            .unwrap_or(0);
        if (16..=31).contains(&second) {
            2
        } else {
            4
        }
    } else {
        3
    }
}

fn is_usable_lan_ip(ip: &str) -> bool {
    let parts: Vec<u8> = ip.split('.').filter_map(|p| p.parse::<u8>().ok()).collect();
    if parts.len() != 4 {
        return false;
    }
    if parts[0] == 127 || parts[0] == 0 {
        return false;
    }
    // Skip link-local 169.254.x.x and common fake-IP VPN ranges (198.18/15)
    if parts[0] == 169 && parts[1] == 254 {
        return false;
    }
    if parts[0] == 198 && (parts[1] == 18 || parts[1] == 19) {
        return false;
    }
    true
}

fn detect_local_ipv4s() -> Vec<String> {
    let mut ips: Vec<String> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(out) = std::process::Command::new("ipconfig")
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                if !line.contains("IPv4") {
                    continue;
                }
                if let Some((_, rhs)) = line.split_once(':') {
                    let candidate = rhs
                        .trim()
                        .trim_end_matches("(Preferred)")
                        .trim()
                        .to_string();
                    if is_usable_lan_ip(&candidate) && !ips.contains(&candidate) {
                        ips.push(candidate);
                    }
                }
            }
        }
    }

    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                if is_usable_lan_ip(&ip) && !ips.contains(&ip) {
                    ips.push(ip);
                }
            }
        }
    }

    ips.sort_by_key(|ip| ip_priority(ip));
    if ips.is_empty() {
        ips.push("127.0.0.1".to_string());
    }
    ips
}

const DEFAULT_SYNC_PORT: u16 = 8443;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncFileMeta {
    path: String,
    size: u64,
    mtime: u64,
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &input[i + 1..i + 3];
            if let Ok(val) = u8::from_str_radix(hex, 16) {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn decode_chunked_body(raw: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut idx = 0;
    loop {
        let rel_end = raw[idx..].windows(2).position(|w| w == b"\r\n")?;
        let line = std::str::from_utf8(&raw[idx..idx + rel_end]).ok()?;
        let size_hex = line.split(';').next()?.trim();
        let chunk_size = usize::from_str_radix(size_hex, 16).ok()?;
        idx += rel_end + 2;
        if chunk_size == 0 {
            return Some(out);
        }
        if idx + chunk_size + 2 > raw.len() {
            return None;
        }
        out.extend_from_slice(&raw[idx..idx + chunk_size]);
        idx += chunk_size + 2;
    }
}

fn collect_files_meta(root: &Path, current: &Path, out: &mut Vec<SyncFileMeta>) {
    let Ok(entries) = fs::read_dir(current) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files_meta(root, &path, out);
        } else if path.is_file() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.ends_with(".tmp") || name.starts_with('.') {
                continue;
            }
            if let Ok(rel) = path.strip_prefix(root) {
                let norm = rel.to_string_lossy().replace('\\', "/");
                let meta = entry.metadata().ok();
                let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                let mtime = meta
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                out.push(SyncFileMeta {
                    path: norm,
                    size,
                    mtime,
                });
            }
        }
    }
}

fn sanitize_rel_path(raw: &str) -> Option<PathBuf> {
    let decoded = percent_decode(raw);
    let trimmed = decoded.trim_start_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let mut out = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(seg) => {
                let s = seg.to_string_lossy();
                if s.starts_with('.') {
                    return None;
                }
                out.push(seg);
            }
            _ => return None,
        }
    }
    Some(out)
}

fn collect_files(root: &Path, current: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(current) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(root, &path, out);
        } else if path.is_file() {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.ends_with(".tmp") {
                continue;
            }
            if let Ok(rel) = path.strip_prefix(root) {
                let norm = rel.to_string_lossy().replace('\\', "/");
                out.push(norm);
            }
        }
    }
}

fn write_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, PUT, DELETE, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type, X-Yadnameh-Token\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn atomic_write_file(full_path: &Path, body: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = full_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let fname = full_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("syncfile");
    let unique_tmp_name = format!("{}.{}.tmp", fname, uuid::Uuid::new_v4().simple());
    let tmp_path = full_path.with_file_name(unique_tmp_name);
    let res = (|| -> std::io::Result<()> {
        {
            let mut file = fs::File::create(&tmp_path)?;
            file.write_all(body)?;
            file.sync_all()?;
        }
        // On Windows, fs::rename may fail if target is temporarily read-locked; retry briefly
        let mut last_err = None;
        for _ in 0..5 {
            match fs::rename(&tmp_path, full_path) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    last_err = Some(e);
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
            }
        }
        // Fallback: replace via remove + rename
        if full_path.exists() {
            let _ = fs::remove_file(full_path);
        }
        match fs::rename(&tmp_path, full_path) {
            Ok(()) => Ok(()),
            Err(e) => Err(last_err.unwrap_or(e)),
        }
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    res
}

fn handle_client(
    mut stream: TcpStream,
    sync_root: &Path,
    expected_token: &str,
    io_lock: &Arc<Mutex<()>>,
) {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(60)));
    let mut buf = Vec::with_capacity(8192);
    let mut tmp = [0u8; 16384];
    let header_end;

    loop {
        match stream.read(&mut tmp) {
            Ok(0) => return,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = pos + 4;
                    break;
                }
                if buf.len() > 65_536 {
                    write_response(&mut stream, "431 Request Header Fields Too Large", "text/plain", b"Header too large");
                    return;
                }
            }
            Err(_) => return,
        }
    }

    let header_str = String::from_utf8_lossy(&buf[..header_end]).into_owned();
    let mut lines = header_str.lines();
    let Some(req_line) = lines.next() else {
        return;
    };
    let parts: Vec<&str> = req_line.split_whitespace().collect();
    if parts.len() < 2 {
        return;
    }
    let method = parts[0].to_string();
    let target = parts[1].to_string();

    if method == "OPTIONS" {
        write_response(&mut stream, "204 No Content", "text/plain", b"");
        return;
    }

    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;
    let mut provided_token = String::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let kl = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if kl == "content-length" {
                content_length = val.parse().ok();
            } else if kl == "transfer-encoding" && val.to_ascii_lowercase().contains("chunked") {
                is_chunked = true;
            } else if kl == "x-yadnameh-token" {
                provided_token = val.to_string();
            }
        }
    }

    if provided_token != expected_token {
        write_response(&mut stream, "401 Unauthorized", "application/json", br#"{"error":"unauthorized"}"#);
        return;
    }

    // Read remaining request body (supports both Content-Length and Transfer-Encoding: chunked, max 64 MB)
    const MAX_BODY_BYTES: usize = 64 * 1024 * 1024;
    let body_vec: Vec<u8> = if is_chunked {
        loop {
            if buf.len() > header_end + MAX_BODY_BYTES {
                write_response(&mut stream, "413 Payload Too Large", "text/plain", b"Too large");
                return;
            }
            if let Some(decoded) = decode_chunked_body(&buf[header_end..]) {
                break decoded;
            }
            match stream.read(&mut tmp) {
                Ok(0) => {
                    write_response(&mut stream, "400 Bad Request", "text/plain", b"Truncated chunked body");
                    return;
                }
                Ok(n) => buf.extend_from_slice(&tmp[..n]),
                Err(_) => return,
            }
        }
    } else if let Some(cl) = content_length {
        if cl > MAX_BODY_BYTES {
            write_response(&mut stream, "413 Payload Too Large", "text/plain", b"Too large");
            return;
        }
        while buf.len() < header_end + cl {
            match stream.read(&mut tmp) {
                Ok(0) => {
                    write_response(&mut stream, "400 Bad Request", "text/plain", b"Truncated request body");
                    return;
                }
                Ok(n) => buf.extend_from_slice(&tmp[..n]),
                Err(_) => return,
            }
        }
        buf[header_end..header_end + cl].to_vec()
    } else {
        Vec::new()
    };
    let body = body_vec.as_slice();

    let path_only = target.split('?').next().unwrap_or(&target);

    if path_only == "/health" && method == "GET" {
        write_response(&mut stream, "200 OK", "application/json", br#"{"ok":true,"app":"nota"}"#);
        return;
    }

    if path_only == "/sync/list" && method == "GET" {
        let query = target.split_once('?').map(|(_, q)| q).unwrap_or("");
        let mut prefix = String::new();
        let mut want_meta = false;
        for kv in query.split('&') {
            if let Some((k, v)) = kv.split_once('=') {
                if k == "prefix" {
                    prefix = percent_decode(v).trim_matches('/').to_string();
                } else if k == "meta" && (v == "1" || v == "true") {
                    want_meta = true;
                }
            }
        }
        let base = if prefix.is_empty() {
            sync_root.to_path_buf()
        } else if let Some(rel) = sanitize_rel_path(&prefix) {
            sync_root.join(rel)
        } else {
            write_response(&mut stream, "400 Bad Request", "text/plain", b"Invalid prefix");
            return;
        };
        if want_meta {
            let mut items = Vec::new();
            {
                let _guard = io_lock.lock().unwrap_or_else(|e| e.into_inner());
                if base.exists() {
                    collect_files_meta(sync_root, &base, &mut items);
                }
            }
            items.sort_by(|a, b| a.path.cmp(&b.path));
            let json = serde_json::to_vec(&items).unwrap_or_else(|_| b"[]".to_vec());
            write_response(&mut stream, "200 OK", "application/json; charset=utf-8", &json);
        } else {
            let mut files = Vec::new();
            {
                let _guard = io_lock.lock().unwrap_or_else(|e| e.into_inner());
                if base.exists() {
                    collect_files(sync_root, &base, &mut files);
                }
            }
            files.sort();
            let json = serde_json::to_vec(&files).unwrap_or_else(|_| b"[]".to_vec());
            write_response(&mut stream, "200 OK", "application/json; charset=utf-8", &json);
        }
        return;
    }

    if let Some(raw_rel) = path_only.strip_prefix("/sync/file/") {
        let Some(rel) = sanitize_rel_path(raw_rel) else {
            write_response(&mut stream, "400 Bad Request", "text/plain", b"Invalid path");
            return;
        };
        let full_path = sync_root.join(rel);
        match method.as_str() {
            "GET" => {
                let read_res = {
                    let _guard = io_lock.lock().unwrap_or_else(|e| e.into_inner());
                    fs::read(&full_path)
                };
                match read_res {
                    Ok(bytes) => {
                        let ctype = if full_path
                            .extension()
                            .and_then(|e| e.to_str())
                            .map(|e| e.eq_ignore_ascii_case("json"))
                            .unwrap_or(false)
                        {
                            "application/json; charset=utf-8"
                        } else {
                            "application/octet-stream"
                        };
                        write_response(&mut stream, "200 OK", ctype, &bytes)
                    }
                    Err(_) => write_response(&mut stream, "404 Not Found", "text/plain", b"Not found"),
                }
            }
            "PUT" => {
                let write_res = {
                    let _guard = io_lock.lock().unwrap_or_else(|e| e.into_inner());
                    atomic_write_file(&full_path, body)
                };
                match write_res {
                    Ok(_) => write_response(&mut stream, "200 OK", "application/json; charset=utf-8", br#"{"ok":true}"#),
                    Err(_) => write_response(&mut stream, "500 Internal Server Error", "text/plain", b"Write error"),
                }
            }
            "DELETE" => {
                {
                    let _guard = io_lock.lock().unwrap_or_else(|e| e.into_inner());
                    let _ = fs::remove_file(&full_path);
                }
                write_response(&mut stream, "200 OK", "application/json; charset=utf-8", br#"{"ok":true}"#);
            }
            _ => write_response(&mut stream, "405 Method Not Allowed", "text/plain", b"Method not allowed"),
        }
        return;
    }

    write_response(&mut stream, "404 Not Found", "text/plain", b"Not found");
}

fn build_status(running: &Option<RunningHost>) -> SyncHostStatus {
    if let Some(h) = running {
        let local_url = format!("http://{}:{}", h.local_ip, h.port);
        let sync_code = format!("{}|{}", local_url, h.token);
        let all_urls = h
            .all_ips
            .iter()
            .map(|ip| format!("http://{}:{}", ip, h.port))
            .collect();
        SyncHostStatus {
            running: true,
            port: h.port,
            token: h.token.clone(),
            local_url,
            sync_code,
            all_urls,
        }
    } else {
        SyncHostStatus {
            running: false,
            port: DEFAULT_SYNC_PORT,
            token: String::new(),
            local_url: String::new(),
            sync_code: String::new(),
            all_urls: Vec::new(),
        }
    }
}

#[tauri::command]
pub fn sync_host_status(state: State<'_, SyncHostState>) -> Result<SyncHostStatus, String> {
    let guard = state.0.lock().map_err(|_| "Sync host lock poisoned".to_string())?;
    Ok(build_status(&guard))
}

#[tauri::command]
pub fn sync_host_start(
    app: AppHandle,
    state: State<'_, SyncHostState>,
    port: Option<u16>,
    custom_token: Option<String>,
) -> Result<SyncHostStatus, String> {
    let mut guard = state.0.lock().map_err(|_| "Sync host lock poisoned".to_string())?;
    if guard.is_some() {
        return Ok(build_status(&guard));
    }

    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app_data_dir: {e}"))?;
    let sync_root = app_dir.join("host_sync_vault");
    fs::create_dir_all(&sync_root).map_err(|e| format!("Cannot create sync vault dir: {e}"))?;

    let bind_port = port.unwrap_or(DEFAULT_SYNC_PORT);
    let listener = TcpListener::bind(("0.0.0.0", bind_port))
        .or_else(|_| TcpListener::bind(("0.0.0.0", 17845)))
        .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
        .map_err(|e| format!("Cannot start sync host server: {e}"))?;
    let actual_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Cannot set nonblocking: {e}"))?;

    // Persist host token so Android QR pairing stays valid across Windows app restarts!
    let token_file = sync_root.join(".host_token");
    let persisted_token = fs::read_to_string(&token_file)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 6);
    let token = custom_token
        .map(|t| t.trim().to_string())
        .filter(|t| t.len() >= 6)
        .or(persisted_token)
        .unwrap_or_else(|| uuid::Uuid::new_v4().simple().to_string()[..12].to_string());
    let _ = fs::write(&token_file, &token);
    let all_ips = detect_local_ipv4s();
    let local_ip = all_ips
        .first()
        .cloned()
        .unwrap_or_else(|| "127.0.0.1".to_string());
    let stop_flag = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop_flag);
    let thread_token = token.clone();
    let io_lock = Arc::new(Mutex::new(()));

    std::thread::spawn(move || {
        while !thread_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    let root = sync_root.clone();
                    let tok = thread_token.clone();
                    let lock = Arc::clone(&io_lock);
                    std::thread::spawn(move || {
                        handle_client(stream, &root, &tok, &lock);
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(std::time::Duration::from_millis(60));
                }
                Err(_) => break,
            }
        }
    });

    *guard = Some(RunningHost {
        stop_flag,
        port: actual_port,
        token,
        local_ip,
        all_ips,
    });
    Ok(build_status(&guard))
}

#[tauri::command]
pub fn sync_host_stop(state: State<'_, SyncHostState>) -> Result<SyncHostStatus, String> {
    let mut guard = state.0.lock().map_err(|_| "Sync host lock poisoned".to_string())?;
    if let Some(h) = guard.take() {
        h.stop_flag.store(true, Ordering::Relaxed);
    }
    Ok(build_status(&guard))
}

#[cfg(target_os = "windows")]
#[tauri::command]
pub fn sync_ensure_firewall(port: Option<u16>) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let target_port = port.unwrap_or(DEFAULT_SYNC_PORT);
    let exe_path = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    // Check if rule already exists
    let check = std::process::Command::new("netsh")
        .args(["advfirewall", "firewall", "show", "rule", "name=Nota LAN Sync"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    if let Ok(out) = check {
        if out.status.success() {
            return Ok(format!("قانون فایروال ویندوز برای پورت {target_port} از قبل فعال است."));
        }
    }

    // Request elevation cleanly via UAC so Windows Defender Firewall allows LAN traffic on private/public Wi-Fi
    let netsh_args = if !exe_path.is_empty() {
        format!(
            "advfirewall firewall add rule name=\"Nota LAN Sync\" dir=in action=allow program=\"{}\" protocol=TCP localport={target_port} profile=private,domain,public",
            exe_path.replace('"', "")
        )
    } else {
        format!(
            "advfirewall firewall add rule name=\"Nota LAN Sync\" dir=in action=allow protocol=TCP localport={target_port} profile=private,domain,public"
        )
    };
    let ps = format!(
        "Start-Process -FilePath 'netsh' -ArgumentList '{}' -Verb RunAs -Wait",
        netsh_args.replace('\'', "''")
    );
    let status = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("خطا در تنظیم فایروال ویندوز: {e}"))?;

    if status.success() {
        Ok(format!("پورت {target_port} با موفقیت در فایروال ویندوز باز شد."))
    } else {
        Err("کاربر مجوز تنظیم فایروال را لغو کرد یا دسترسی مدیر سیستم تایید نشد.".to_string())
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub fn sync_ensure_firewall(_port: Option<u16>) -> Result<String, String> {
    Ok("فایروال در این پلتفرم نیاز به تنظیم دستی ندارد.".to_string())
}
