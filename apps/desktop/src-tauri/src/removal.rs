//! Where a deleted note or folder goes. By default it moves to the OS Trash
//! (Recycle Bin on Windows), so a delete can be undone from the file manager.
//! `Removal::Permanent` is the fallback the user confirms after the trash
//! failed (a network share, a Linux volume with no trash directory): the
//! frontend never gets a silent hard delete, it gets `AppError::TrashUnavailable`
//! and asks first.
//!
//! Both paths keep the delete commands' idempotency: a path that is already
//! gone is a success, never a "couldn't move to Trash" prompt.
//!
//! Under `cfg(test)` the real trash call does not exist. `move_to_trash` is a
//! fake that removes the path and records it (see `fake_trash`), so no test can
//! reach the user's real Trash, even one that forgets to opt in.

use std::path::Path;

use crate::error::Result;
use crate::notebook;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Removal {
    Trash,
    Permanent,
}

impl Removal {
    /// The IPC flag: `permanent: true` only after the user confirmed it.
    pub fn from_flag(permanent: Option<bool>) -> Self {
        if permanent == Some(true) {
            Removal::Permanent
        } else {
            Removal::Trash
        }
    }
}

/// Remove one note file. A missing file is an idempotent success.
pub fn remove_note(abs: &Path, how: Removal) -> Result<()> {
    match how {
        Removal::Permanent => Ok(notebook::remove_note(abs)?),
        Removal::Trash => {
            match std::fs::symlink_metadata(abs) {
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
                Err(e) => return Err(e.into()),
            }
            move_to_trash(abs)?;
            sync_parent(abs);
            Ok(())
        }
    }
}

/// Remove a folder and everything under it. A missing folder is an idempotent
/// success. The permanent path is `remove_dir_all`, which does not traverse
/// symlink targets; the trash moves the directory entry as one item.
pub fn remove_dir(abs: &Path, how: Removal) -> Result<()> {
    if !abs.is_dir() {
        return Ok(());
    }
    match how {
        Removal::Permanent => std::fs::remove_dir_all(abs)?,
        Removal::Trash => move_to_trash(abs)?,
    }
    sync_parent(abs);
    Ok(())
}

/// Best effort: the entry is already gone, so a failed directory fsync must
/// not turn a landed delete into an error the UI would report as a failure.
fn sync_parent(abs: &Path) {
    if let Some(parent) = abs.parent() {
        let _ = notebook::sync_directory(parent);
    }
}

/// Move `abs` to the OS trash. On macOS this uses `NSFileManager.trashItemAtURL`
/// rather than the crate's default Finder/AppleScript method: that one shells
/// out to `osascript`, plays the Finder sound and asks the user to let Noteside
/// control Finder. The trade-off is that macOS may not offer "Put Back" for the
/// item (the file can still be dragged out of the Trash).
#[cfg(not(test))]
fn move_to_trash(abs: &Path) -> Result<()> {
    #[allow(unused_mut)]
    let mut ctx = trash::TrashContext::default();
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        ctx.set_delete_method(DeleteMethod::NsFileManager);
    }
    ctx.delete(abs).map_err(|e| trash_error(abs, &e))
}

/// Turn a failed trash move into the error the app shows. Only a failure that
/// may mean "this location has no usable trash" becomes `TrashUnavailable`,
/// which offers a permanent delete. A missing item, a permission problem or a
/// file another program holds open is an ordinary error: the permanent delete
/// would fail the same way, or the user would agree to it for the wrong reason.
#[cfg(not(test))]
fn trash_error(abs: &Path, e: &trash::Error) -> crate::error::AppError {
    use crate::error::AppError;
    if abs.symlink_metadata().is_err() {
        return AppError::Msg("delete failed: it no longer exists on disk".into());
    }
    match classify_trash_error(abs, e) {
        TrashFailure::Unavailable => AppError::TrashUnavailable(e.to_string()),
        TrashFailure::Ordinary => AppError::Msg(format!("delete failed: {e}")),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum TrashFailure {
    /// The trash itself may be missing or refuse the location.
    Unavailable,
    /// The item can't be touched at all; a permanent delete would not help.
    Ordinary,
}

/// Windows error codes for a missing item, a denied access and a file another
/// program holds open (ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND,
/// ERROR_ACCESS_DENIED, ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION). The
/// shell reports them as HRESULTs (0x8007xxxx) or as raw codes.
#[cfg_attr(not(windows), allow(dead_code))]
const WIN_ORDINARY: [u32; 5] = [2, 3, 5, 32, 33];

/// NSCocoaErrorDomain codes in an NSFileManager failure: no such file (4),
/// no read permission (257), no write permission (513). The crate passes the
/// NSError only as text, so the code is read from its "Code=N" part.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const MAC_ORDINARY: [&str; 3] = ["Code=4 ", "Code=257 ", "Code=513 "];

// Only the freedesktop arm compares paths.
#[cfg_attr(any(target_os = "macos", windows), allow(unused_variables))]
fn classify_trash_error(abs: &Path, e: &trash::Error) -> TrashFailure {
    use trash::Error as E;
    match e {
        E::CouldNotAccess { .. }
        | E::CanonicalizePath { .. }
        | E::ConvertOsString { .. }
        | E::TargetedRoot => TrashFailure::Ordinary,
        E::Os { code, .. } if cfg!(windows) => {
            let c = *code as u32;
            let win32 = if c & 0xFFFF_0000 == 0x8007_0000 {
                c & 0xFFFF
            } else {
                c
            };
            if WIN_ORDINARY.contains(&win32) {
                TrashFailure::Ordinary
            } else {
                TrashFailure::Unavailable
            }
        }
        E::Unknown { description } if cfg!(target_os = "macos") => {
            if MAC_ORDINARY.iter().any(|m| description.contains(m)) {
                TrashFailure::Ordinary
            } else {
                TrashFailure::Unavailable
            }
        }
        // freedesktop: an IO error on the item itself (or its folder) is about
        // the item; one on another path is the trash directory failing.
        #[cfg(all(
            unix,
            not(target_os = "macos"),
            not(target_os = "ios"),
            not(target_os = "android")
        ))]
        E::FileSystem { path, source } => {
            use std::io::ErrorKind;
            let about_item = path == abs || Some(path.as_path()) == abs.parent();
            let ordinary_kind = matches!(
                source.kind(),
                ErrorKind::NotFound | ErrorKind::PermissionDenied
            );
            if about_item && ordinary_kind {
                TrashFailure::Ordinary
            } else {
                TrashFailure::Unavailable
            }
        }
        _ => TrashFailure::Unavailable,
    }
}

#[cfg(test)]
fn move_to_trash(abs: &Path) -> Result<()> {
    fake_trash::take(abs)
}

/// The test double for the OS trash. Failures and records are keyed by path
/// (each test harness owns a unique temp root), so parallel tests never see
/// each other's state.
#[cfg(test)]
pub mod fake_trash {
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    use crate::error::{AppError, Result};

    static TRASHED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
    static FAILING: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

    /// Make every trash call under `root` fail, like a volume with no trash.
    pub fn fail_under(root: &Path) {
        FAILING.lock().unwrap().push(root.to_path_buf());
    }

    /// The paths under `root` that went to the fake trash, in order.
    pub fn trashed_under(root: &Path) -> Vec<PathBuf> {
        TRASHED
            .lock()
            .unwrap()
            .iter()
            .filter(|p| p.starts_with(root))
            .cloned()
            .collect()
    }

    pub(super) fn take(abs: &Path) -> Result<()> {
        if FAILING.lock().unwrap().iter().any(|r| abs.starts_with(r)) {
            return Err(AppError::TrashUnavailable(
                "this volume has no trash (test)".into(),
            ));
        }
        if abs.is_dir() {
            std::fs::remove_dir_all(abs)?;
        } else {
            std::fs::remove_file(abs)?;
        }
        TRASHED.lock().unwrap().push(abs.to_path_buf());
        Ok(())
    }
}

#[cfg(test)]
mod classify_tests {
    use std::path::Path;

    use super::{classify_trash_error, TrashFailure};

    #[test]
    fn an_unreachable_item_is_an_ordinary_failure() {
        let p = Path::new("/nb/a.md");
        let e = trash::Error::CouldNotAccess {
            target: "a.md".into(),
        };
        assert_eq!(classify_trash_error(p, &e), TrashFailure::Ordinary);
        assert_eq!(
            classify_trash_error(p, &trash::Error::TargetedRoot),
            TrashFailure::Ordinary
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn mac_permission_errors_are_ordinary_and_unsupported_is_unavailable() {
        let p = Path::new("/nb/a.md");
        let denied = trash::Error::Unknown {
            description: "`trashItemAtURL` failed: Error Domain=NSCocoaErrorDomain Code=513 \"no permission\"".into(),
        };
        let unsupported = trash::Error::Unknown {
            description:
                "`trashItemAtURL` failed: Error Domain=NSCocoaErrorDomain Code=3328 \"unsupported\""
                    .into(),
        };
        assert_eq!(classify_trash_error(p, &denied), TrashFailure::Ordinary);
        assert_eq!(
            classify_trash_error(p, &unsupported),
            TrashFailure::Unavailable
        );
    }

    #[cfg(windows)]
    #[test]
    fn windows_locked_and_denied_files_are_ordinary() {
        let p = Path::new("C:\\nb\\a.md");
        let os = |code: u32| trash::Error::Os {
            code: code as i32,
            description: String::new(),
        };
        assert_eq!(
            classify_trash_error(p, &os(0x8007_0020)),
            TrashFailure::Ordinary
        );
        assert_eq!(classify_trash_error(p, &os(5)), TrashFailure::Ordinary);
        assert_eq!(
            classify_trash_error(p, &os(0x8007_00CE)),
            TrashFailure::Unavailable
        );
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn freedesktop_errors_split_by_which_path_failed() {
        use std::io::{Error, ErrorKind};
        let p = Path::new("/nb/a.md");
        let on = |path: &str, kind: ErrorKind| trash::Error::FileSystem {
            path: path.into(),
            source: Error::from(kind),
        };
        assert_eq!(
            classify_trash_error(p, &on("/nb/a.md", ErrorKind::PermissionDenied)),
            TrashFailure::Ordinary
        );
        assert_eq!(
            classify_trash_error(p, &on("/nb", ErrorKind::PermissionDenied)),
            TrashFailure::Ordinary
        );
        assert_eq!(
            classify_trash_error(p, &on("/mnt/.Trash-1000", ErrorKind::PermissionDenied)),
            TrashFailure::Unavailable
        );
    }
}
