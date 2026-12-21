use tauri::AppHandle;

#[cfg(target_os = "windows")]
mod platform_cred {
    use keyring::Entry;
    use tauri::AppHandle;

    const SERVICE_NAME: &str = "ir.yadnameh.notes";

    pub fn get_secret(_app: &AppHandle, account: &str) -> Result<Option<String>, String> {
        let entry = Entry::new(SERVICE_NAME, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(pw) => Ok(Some(pw)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn set_secret(_app: &AppHandle, account: &str, secret: &str) -> Result<(), String> {
        let entry = Entry::new(SERVICE_NAME, account).map_err(|e| e.to_string())?;
        entry.set_password(secret).map_err(|e| e.to_string())
    }

    pub fn delete_secret(_app: &AppHandle, account: &str) -> Result<(), String> {
        let entry = Entry::new(SERVICE_NAME, account).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod platform_cred {
    use std::collections::BTreeMap;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::Mutex;
    use tauri::{AppHandle, Manager};

    static CRED_LOCK: Mutex<()> = Mutex::new(());

    fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Cannot resolve app_data_dir: {e}"))?;
        fs::create_dir_all(&dir).map_err(|e| format!("Cannot create app_data_dir: {e}"))?;
        Ok(dir.join("secure_store.json"))
    }

    fn load_map(path: &PathBuf) -> BTreeMap<String, String> {
        let Ok(raw) = fs::read_to_string(path) else {
            return BTreeMap::new();
        };
        serde_json::from_str::<BTreeMap<String, String>>(&raw).unwrap_or_default()
    }

    fn save_map(path: &PathBuf, map: &BTreeMap<String, String>) -> Result<(), String> {
        let json = serde_json::to_string(map).map_err(|e| format!("Serialize error: {e}"))?;
        fs::write(path, json).map_err(|e| format!("Write credential store error: {e}"))
    }

    pub fn get_secret(app: &AppHandle, account: &str) -> Result<Option<String>, String> {
        let _guard = CRED_LOCK.lock().map_err(|_| "Credential lock poisoned".to_string())?;
        let path = store_path(app)?;
        Ok(load_map(&path).get(account).cloned())
    }

    pub fn set_secret(app: &AppHandle, account: &str, secret: &str) -> Result<(), String> {
        let _guard = CRED_LOCK.lock().map_err(|_| "Credential lock poisoned".to_string())?;
        let path = store_path(app)?;
        let mut map = load_map(&path);
        map.insert(account.to_string(), secret.to_string());
        save_map(&path, &map)
    }

    pub fn delete_secret(app: &AppHandle, account: &str) -> Result<(), String> {
        let _guard = CRED_LOCK.lock().map_err(|_| "Credential lock poisoned".to_string())?;
        let path = store_path(app)?;
        let mut map = load_map(&path);
        map.remove(account);
        save_map(&path, &map)
    }
}

#[tauri::command]
pub fn cred_get_secret(app: AppHandle, account: String) -> Result<Option<String>, String> {
    platform_cred::get_secret(&app, &account)
}

#[tauri::command]
pub fn cred_set_secret(app: AppHandle, account: String, secret: String) -> Result<(), String> {
    platform_cred::set_secret(&app, &account, &secret)
}

#[tauri::command]
pub fn cred_delete_secret(app: AppHandle, account: String) -> Result<(), String> {
    platform_cred::delete_secret(&app, &account)
}
