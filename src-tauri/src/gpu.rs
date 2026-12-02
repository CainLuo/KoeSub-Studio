//! Which GPU backend this machine can run, and therefore which llama.cpp build
//! the installer downloads.
//!
//! macOS is decided by the platform: every Mac GPU is an Apple GPU and the
//! pinned build already carries Metal, so nothing is probed. Windows and Linux
//! are decided by what the OS reports about the card. One pinned Vulkan build
//! covers AMD, Intel and NVIDIA alike, so the vendor does not change the answer:
//! a card found means Vulkan, and a machine whose display adapter is a
//! placeholder gets the CPU build instead of a download it cannot run.

use std::sync::OnceLock;

use crate::runtimes::Backend;

/// The backend for a machine that did or did not report a usable GPU.
fn backend_for(has_gpu: bool, os: &str) -> Backend {
    if os == "macos" {
        Backend::Metal
    } else if has_gpu {
        Backend::Vulkan
    } else {
        Backend::Cpu
    }
}

/// The backend to install and run on this machine. The probe runs once per app
/// launch: it shells out to the OS and the answer cannot change while the app is
/// open.
pub fn backend() -> Backend {
    static HAS_GPU: OnceLock<bool> = OnceLock::new();
    backend_for(*HAS_GPU.get_or_init(has_usable_gpu), std::env::consts::OS)
}

/// Whether an adapter name is a card llama.cpp can run on. Windows lists a
/// placeholder adapter (`Microsoft Basic Display Adapter`) when no driver is
/// installed, and that must not trigger a GPU download.
fn looks_like_a_gpu(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [
        "nvidia",
        "geforce",
        "quadro",
        "amd",
        "radeon",
        "advanced micro devices",
        "intel",
        "arc",
        "iris",
        "graphics",
        "apple",
    ]
    .iter()
    .any(|marker| lower.contains(marker))
}

fn has_usable_gpu() -> bool {
    adapters().iter().any(|name| looks_like_a_gpu(name))
}

#[cfg(target_os = "windows")]
fn adapters() -> Vec<String> {
    use std::os::windows::process::CommandExt;
    // Without this flag a console window flashes on every app launch.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let Ok(output) = output else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

/// Linux exposes one `cardN` node per GPU; the vendor id is what decides, and it
/// is reported here as the vendor name so one matcher covers every platform.
#[cfg(target_os = "linux")]
fn adapters() -> Vec<String> {
    let Ok(entries) = std::fs::read_dir("/sys/class/drm") else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let card = entry.file_name().to_string_lossy().into_owned();
            // Connector entries are named `card0-HDMI-A-1`; only `cardN` is a GPU.
            if !card.starts_with("card") || card.contains('-') {
                return None;
            }
            let vendor = std::fs::read_to_string(entry.path().join("device/vendor")).ok()?;
            let name = match vendor.trim() {
                "0x10de" => "NVIDIA",
                "0x1002" => "AMD",
                "0x8086" => "Intel",
                other => other,
            };
            Some(name.to_string())
        })
        .collect()
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn adapters() -> Vec<String> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reported_card_is_recognised_and_a_placeholder_is_not() {
        for name in [
            "NVIDIA GeForce RTX 4070 Laptop GPU",
            "AMD Radeon RX 7800 XT",
            "Intel(R) Arc(TM) A770 Graphics",
            "Intel(R) UHD Graphics 630",
            "Apple M2 Pro",
        ] {
            assert!(looks_like_a_gpu(name), "{name}");
        }
        for name in ["Microsoft Basic Display Adapter", "", "   "] {
            assert!(!looks_like_a_gpu(name), "{name}");
        }
    }

    #[test]
    fn a_card_selects_vulkan_and_no_card_selects_the_cpu_build() {
        assert_eq!(backend_for(true, "windows"), Backend::Vulkan);
        assert_eq!(backend_for(true, "linux"), Backend::Vulkan);
        assert_eq!(backend_for(false, "windows"), Backend::Cpu);
        assert_eq!(backend_for(false, "linux"), Backend::Cpu);
    }

    #[test]
    fn every_mac_resolves_to_metal() {
        assert_eq!(backend_for(true, "macos"), Backend::Metal);
        assert_eq!(backend_for(false, "macos"), Backend::Metal);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn this_machine_resolves_to_metal() {
        assert_eq!(backend(), Backend::Metal);
    }
}
