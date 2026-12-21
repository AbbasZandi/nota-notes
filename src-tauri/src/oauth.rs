use serde::Serialize;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::State;

pub struct OAuthListenerState(pub Mutex<Option<TcpListener>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthCallbackPayload {
    pub code: String,
    pub state: Option<String>,
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        let mut parts = pair.splitn(2, '=');
        if parts.next() == Some(key) {
            if let Some(val) = parts.next() {
                return Some(percent_decode(val));
            }
        }
    }
    None
}

#[tauri::command]
pub fn oauth_prepare_listener(state: State<'_, OAuthListenerState>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Bind failed: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Local addr failed: {e}"))?
        .port();
    let mut guard = state.0.lock().map_err(|_| "OAuth lock poisoned".to_string())?;
    *guard = Some(listener);
    Ok(port)
}

#[tauri::command]
pub fn oauth_wait_callback(state: State<'_, OAuthListenerState>) -> Result<OAuthCallbackPayload, String> {
    let listener = {
        let mut guard = state.0.lock().map_err(|_| "OAuth lock poisoned".to_string())?;
        guard
            .take()
            .ok_or_else(|| "OAuth listener was not prepared".to_string())?
    };

    let _ = listener.set_nonblocking(true);
    let deadline = Instant::now() + Duration::from_secs(180);

    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 4096];
                let n = match stream.read(&mut buf) {
                    Ok(n) if n > 0 => n,
                    _ => continue,
                };
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let path = first_line.split_whitespace().nth(1).unwrap_or("");
                if path.starts_with("/favicon.ico") {
                    let _ = stream.write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n");
                    continue;
                }
                let query = path.splitn(2, '?').nth(1).unwrap_or("");
                let code = parse_query_param(query, "code");
                let st = parse_query_param(query, "state");

                let html = r#"<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>نوتا</title></head><body style="font-family:Tahoma,sans-serif;text-align:center;padding:48px;background:#f8f9fb;color:#171c26"><h2>احراز هویت با موفقیت انجام شد</h2><p>می‌توانید این پنجره را ببندید و به برنامه نوتا برگردید.</p></body></html>"#;
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();

                return match code {
                    Some(c) if !c.is_empty() => Ok(OAuthCallbackPayload { code: c, state: st }),
                    _ => Err("کد احراز هویت در پاسخ بازگشتی یافت نشد.".to_string()),
                };
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => return Err(format!("OAuth accept failed: {e}")),
        }
    }

    Err("زمان انتظار برای ورود به حساب ابری به پایان رسید.".to_string())
}
