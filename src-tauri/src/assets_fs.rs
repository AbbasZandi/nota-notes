use image::ImageReader;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::{Cursor, Write};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAssetMeta {
    pub hash: String,
    pub size: usize,
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFileData {
    pub name: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

pub fn assets_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app_data_dir: {e}"))?
        .join("assets");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cannot create assets dir: {e}"))?;
    Ok(dir)
}

pub fn save_bytes_to_dir(
    dir: &PathBuf,
    bytes: &[u8],
    mime_type: &str,
    optimize_image: bool,
) -> Result<SavedAssetMeta, String> {
    let mut final_bytes = bytes.to_vec();
    let mut final_mime = mime_type.to_string();
    let mut width = None;
    let mut height = None;

    if optimize_image
        && mime_type.starts_with("image/")
        && mime_type != "image/svg+xml"
        && mime_type != "image/gif"
    {
        if let Ok(reader) = ImageReader::new(Cursor::new(bytes)).with_guessed_format() {
            if let Ok(img) = reader.decode() {
                let (w, h) = (img.width(), img.height());
                let max_dim = 1920;
                let needs_resize = w > max_dim || h > max_dim;
                if !needs_resize && (mime_type == "image/png" || mime_type == "image/webp") {
                    width = Some(w);
                    height = Some(h);
                } else {
                    let processed = if needs_resize {
                        img.resize(max_dim, max_dim, image::imageops::FilterType::Lanczos3)
                    } else {
                        img
                    };
                    width = Some(processed.width());
                    height = Some(processed.height());

                    let mut buf = Vec::new();
                    if mime_type == "image/png" {
                        if processed
                            .write_to(&mut Cursor::new(&mut buf), image::ImageFormat::Png)
                            .is_ok()
                        {
                            final_bytes = buf;
                        }
                    } else if processed
                        .write_to(&mut Cursor::new(&mut buf), image::ImageFormat::WebP)
                        .is_ok()
                    {
                        final_bytes = buf;
                        final_mime = "image/webp".to_string();
                    }
                }
            }
        }
    }

    let mut hasher = Sha256::new();
    hasher.update(&final_bytes);
    let hash = hex::encode(hasher.finalize());

    let target = dir.join(&hash);
    let needs_write = match std::fs::metadata(&target) {
        Ok(m) => m.len() == 0,
        Err(_) => true,
    };
    if needs_write {
        let tmp_name = format!("{}.{}.tmp", hash, uuid::Uuid::new_v4().simple());
        let tmp_path = dir.join(tmp_name);
        let write_res = (|| -> std::io::Result<()> {
            {
                let mut f = std::fs::File::create(&tmp_path)?;
                f.write_all(&final_bytes)?;
                f.sync_all()?;
            }
            if target.exists() {
                let _ = std::fs::remove_file(&target);
            }
            std::fs::rename(&tmp_path, &target)?;
            Ok(())
        })();
        if let Err(e) = write_res {
            let _ = std::fs::remove_file(&tmp_path);
            return Err(format!("Failed to write asset atomically: {e}"));
        }
    }

    Ok(SavedAssetMeta {
        hash,
        size: final_bytes.len(),
        mime_type: final_mime,
        width,
        height,
    })
}

#[tauri::command]
pub fn fs_save_asset(
    app: AppHandle,
    bytes: Vec<u8>,
    mime_type: String,
    optimize_image: bool,
) -> Result<SavedAssetMeta, String> {
    let dir = assets_dir(&app)?;
    save_bytes_to_dir(&dir, &bytes, &mime_type, optimize_image)
}

#[tauri::command]
pub fn fs_read_asset(app: AppHandle, hash: String) -> Result<Option<Vec<u8>>, String> {
    if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid asset hash".to_string());
    }
    let path = assets_dir(&app)?.join(&hash);
    if !path.exists() {
        return Ok(None);
    }
    let data = std::fs::read(&path).map_err(|e| format!("Failed to read asset: {e}"))?;
    Ok(Some(data))
}

#[tauri::command]
pub fn fs_delete_asset(app: AppHandle, hash: String) -> Result<(), String> {
    if !hash.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid asset hash".to_string());
    }
    let path = assets_dir(&app)?.join(&hash);
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("Failed to delete asset: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn fs_read_external_files(paths: Vec<String>) -> Result<Vec<ExternalFileData>, String> {
    let mut out = Vec::new();
    for p in paths {
        let pb = PathBuf::from(&p);
        let name = pb
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_string();
        let ext = pb
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        let mime_type = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            "pdf" => "application/pdf",
            "json" => "application/json",
            "md" => "text/markdown",
            "txt" => "text/plain",
            _ => "application/octet-stream",
        }
        .to_string();
        let bytes = std::fs::read(&pb).map_err(|e| format!("Cannot read {p}: {e}"))?;
        out.push(ExternalFileData {
            name,
            mime_type,
            bytes,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn fs_write_external_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    std::fs::write(&path, &bytes).map_err(|e| format!("Cannot write {path}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hash_based_asset_storage() {
        let dir = std::env::temp_dir().join(format!("yadnameh_assets_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let payload = b"hello persian notes";
        let meta = save_bytes_to_dir(&dir, payload, "text/plain", false).unwrap();
        assert_eq!(meta.size, payload.len());
        assert!(dir.join(&meta.hash).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
