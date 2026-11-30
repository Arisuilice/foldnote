use std::path::Path;

pub fn format_startup_command(exe_path: &Path) -> String {
    format!("\"{}\"", exe_path.display())
}

pub fn matches_startup_value(value: &str, exe_path: &Path) -> bool {
    let value = value.trim();
    let path = if let Some(quoted) = value.strip_prefix('"').and_then(|s| s.strip_suffix('"')) {
        quoted
    } else if !value.contains(char::is_whitespace) {
        value
    } else {
        return false;
    };
    path.eq_ignore_ascii_case(&exe_path.to_string_lossy())
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::{env, io, ptr};
    use windows_sys::{
        w,
        Win32::{
            Foundation::{ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA, ERROR_SUCCESS},
            System::Registry::{
                RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ,
                RRF_RT_REG_SZ,
            },
        },
    };
    const RUN: *const u16 = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const NAME: *const u16 = w!("FoldNote");

    fn check(code: u32) -> Result<(), String> {
        if code == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(io::Error::from_raw_os_error(code as i32).to_string())
        }
    }
    pub fn is_enabled() -> Result<bool, String> {
        let mut value = vec![0u16; 260];
        loop {
            let mut bytes = (value.len() * 2) as u32;
            let code = unsafe {
                RegGetValueW(
                    HKEY_CURRENT_USER,
                    RUN,
                    NAME,
                    RRF_RT_REG_SZ,
                    ptr::null_mut(),
                    value.as_mut_ptr().cast(),
                    &mut bytes,
                )
            };
            match code {
                ERROR_FILE_NOT_FOUND => return Ok(false),
                ERROR_MORE_DATA => value.resize(bytes as usize / 2 + 1, 0),
                _ => {
                    check(code)?;
                    let value = String::from_utf16(&value[..bytes as usize / 2])
                        .map_err(|e| e.to_string())?;
                    return Ok(matches_startup_value(
                        value.trim_end_matches('\0'),
                        &env::current_exe().map_err(|e| e.to_string())?,
                    ));
                }
            }
        }
    }
    pub fn set_enabled(enabled: bool) -> Result<bool, String> {
        let code = if enabled {
            let exe = env::current_exe().map_err(|e| e.to_string())?;
            let value: Vec<u16> = format_startup_command(&exe)
                .encode_utf16()
                .chain(Some(0))
                .collect();
            unsafe {
                RegSetKeyValueW(
                    HKEY_CURRENT_USER,
                    RUN,
                    NAME,
                    REG_SZ,
                    value.as_ptr().cast(),
                    (value.len() * 2) as u32,
                )
            }
        } else {
            unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, NAME) }
        };
        if enabled || code != ERROR_FILE_NOT_FOUND {
            check(code)?;
        }
        Ok(enabled)
    }
}
#[cfg(windows)]
pub use native::{is_enabled, set_enabled};
#[cfg(not(windows))]
pub fn is_enabled() -> Result<bool, String> {
    Ok(false)
}
#[cfg(not(windows))]
pub fn set_enabled(enabled: bool) -> Result<bool, String> {
    Ok(enabled)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quoted_unicode_path_matches_only_the_complete_command() {
        let exe = Path::new(r"C:\Program Files\笔记\FoldNote.exe");
        assert_eq!(
            format_startup_command(exe),
            r#""C:\Program Files\笔记\FoldNote.exe""#
        );
        assert!(matches_startup_value(
            &format_startup_command(exe).to_ascii_lowercase(),
            exe
        ));
        assert!(!matches_startup_value(
            &format!("{} --other", format_startup_command(exe)),
            exe
        ));
        assert!(!matches_startup_value(r#""C:\Other\FoldNote.exe""#, exe));
        assert!(matches_startup_value(
            r"C:\FoldNote.exe",
            Path::new(r"C:\FoldNote.exe")
        ));
    }
}
