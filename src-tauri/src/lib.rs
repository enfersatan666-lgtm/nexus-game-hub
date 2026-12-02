use tauri::webview::NewWindowResponse;
use tauri::{Url, WebviewWindowBuilder};
use tauri_plugin_updater::UpdaterExt;

/// Pages the main window may display: the bundled app only. On Windows the app is served from
/// `http(s)://tauri.localhost`; macOS / Linux use the `tauri:` scheme; `about:blank` is harmless.
/// Debug builds also accept the Vite dev server.
fn is_app_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "about" => url.as_str() == "about:blank",
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            Some("localhost") | Some("127.0.0.1") => cfg!(debug_assertions),
            _ => false,
        },
        _ => false,
    }
}

/// Only web links and mail links are ever handed to the system; everything else (file:, javascript:, data:,
/// custom app protocols such as ms-msdt:) is dropped silently.
fn is_openable_externally(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

/// Opens a link in the user's default browser. No shell is involved: the URL is a single argument.
fn open_externally(url: &Url) {
    if !is_openable_externally(url) {
        return;
    }
    let target = url.as_str().to_string();
    std::thread::spawn(move || {
        #[cfg(target_os = "windows")]
        let result = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", target.as_str()])
            .spawn();
        #[cfg(target_os = "macos")]
        let result = std::process::Command::new("open").arg(target.as_str()).spawn();
        #[cfg(all(unix, not(target_os = "macos")))]
        let result = std::process::Command::new("xdg-open").arg(target.as_str()).spawn();
        if let Err(e) = result {
            eprintln!("Ouverture du lien impossible : {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn app_pages_are_internal() {
        assert!(is_app_url(&url("tauri://localhost/index.html")));
        assert!(is_app_url(&url("http://tauri.localhost/channels")));
        assert!(is_app_url(&url("https://tauri.localhost/")));
        assert!(is_app_url(&url("about:blank")));
    }

    #[test]
    fn remote_pages_are_not_internal() {
        assert!(!is_app_url(&url("https://evil.example/")));
        assert!(!is_app_url(&url("https://tauri.localhost.evil.example/")));
        assert!(!is_app_url(&url("https://x.supabase.co/storage/v1/object/public/attachments/a.pdf")));
        assert!(!is_app_url(&url("javascript:alert(1)")));
        assert!(!is_app_url(&url("file:///C:/Windows/win.ini")));
        assert!(!is_app_url(&url("data:text/html,hi")));
    }

    #[test]
    fn only_web_and_mail_links_leave_the_app() {
        assert!(is_openable_externally(&url("https://example.com/a?b=c")));
        assert!(is_openable_externally(&url("http://example.com")));
        assert!(is_openable_externally(&url("mailto:a@b.co")));
        assert!(!is_openable_externally(&url("file:///etc/passwd")));
        assert!(!is_openable_externally(&url("ms-msdt:/id PCWDiagnostic")));
        assert!(!is_openable_externally(&url("javascript:alert(1)")));
    }
}

/// Au démarrage : cherche une nouvelle version sur GitHub, la télécharge,
/// l'installe puis relance l'application.
async fn check_for_update(app: tauri::AppHandle) -> tauri_plugin_updater::Result<()> {
    if let Some(update) = app.updater()?.check().await? {
        update.download_and_install(|_, _| {}, || {}).await?;
        app.restart();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Start the update check FIRST: if the window below ever fails to build, a fixed release can still
            // be downloaded and installed automatically instead of leaving the user stuck on a broken version.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = check_for_update(handle).await {
                    eprintln!("Mise à jour impossible : {e}");
                }
            });

            // The main window is created here (config has "create": false) so that navigation is under our control:
            // a link in a message must never load a remote page INSIDE the app window, and window.open / target=_blank
            // must open the system browser instead of a second WebView.
            let window_config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .expect("a window must be declared in tauri.conf.json");
            WebviewWindowBuilder::from_config(app.handle(), &window_config)?
                .on_navigation(|url| {
                    if is_app_url(url) {
                        return true;
                    }
                    open_externally(url);
                    false
                })
                .on_new_window(|url, _features| {
                    open_externally(&url);
                    NewWindowResponse::Deny
                })
                .build()?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Nexus");
}
