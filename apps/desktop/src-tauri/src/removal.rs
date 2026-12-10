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
    ctx.delete(abs)
        .map_err(|e| crate::error::AppError::TrashUnavailable(e.to_string()))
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
