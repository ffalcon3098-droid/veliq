use tauri::{AppHandle, Manager};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    FileOpenDialog, IFileOpenDialog, IShellItem, FOS_ALLOWMULTISELECT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM,
    FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
};

struct StaComGuard(bool);

impl StaComGuard {
    fn init() -> Self {
        let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        Self(hr.is_ok())
    }
}

impl Drop for StaComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

fn shell_path(item: IShellItem) -> Option<String> {
    let name = unsafe { item.GetDisplayName(SIGDN_FILESYSPATH).ok()? };
    let path = unsafe { name.to_string() }.unwrap_or_default();
    unsafe { CoTaskMemFree(Some(name.0.cast())) };
    if path.is_empty() { None } else { Some(path) }
}

pub async fn pick_paths(app: &AppHandle, kind: &str) -> Result<Vec<String>, String> {
    let kind = kind.to_string();
    let owner = app
        .get_webview_window("layout-orbit")
        .and_then(|window| window.hwnd().ok())
        .map(|hwnd| hwnd.0 as isize)
        .unwrap_or(0);
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::Builder::new()
        .name("veliq-file-picker".to_string())
        .spawn(move || {
            let _ = tx.send(show_dialog(owner, &kind));
        })
        .map_err(|err| err.to_string())?;
    rx.await.map_err(|err| err.to_string())?
}

fn show_dialog(owner_raw: isize, kind: &str) -> Result<Vec<String>, String> {
    let owner = HWND(owner_raw as *mut _);
    let _com = StaComGuard::init();
    unsafe {
        let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
            .map_err(|err| err.to_string())?;
        let mut bits = FOS_FORCEFILESYSTEM.0 | FOS_PATHMUSTEXIST.0;
        if kind == "folder" {
            bits |= FOS_PICKFOLDERS.0;
        } else {
            bits |= FOS_FILEMUSTEXIST.0 | FOS_ALLOWMULTISELECT.0;
        }
        dialog
            .SetOptions(windows::Win32::UI::Shell::FILEOPENDIALOGOPTIONS(bits))
            .map_err(|err| err.to_string())?;
        if kind == "exe" {
            let spec = [COMDLG_FILTERSPEC {
                pszName: windows::core::w!("Program"),
                pszSpec: windows::core::w!("*.exe"),
            }];
            dialog.SetFileTypes(&spec).map_err(|err| err.to_string())?;
        }
        if let Err(err) = dialog.Show(owner) {
            if err.code().0 == 0x8007_04C7u32 as i32 {
                return Ok(Vec::new());
            }
            return Err(err.to_string());
        }
        if kind == "folder" {
            return Ok(shell_path(dialog.GetResult().map_err(|err| err.to_string())?).into_iter().collect());
        }
        let items = dialog.GetResults().map_err(|err| err.to_string())?;
        let count = items.GetCount().map_err(|err| err.to_string())?;
        let mut paths = Vec::new();
        for index in 0..count {
            if let Some(path) = shell_path(items.GetItemAt(index).map_err(|err| err.to_string())?) {
                paths.push(path);
            }
        }
        Ok(paths)
    }
}
