//! Real device probing behind the `get_hardware_profile` command.
//!
//! Only measured facts leave this module. A field the platform does not report
//! stays `None` and the UI renders 「未检测」 instead of a plausible-looking
//! machine. `acceleration` lists capabilities the OS itself advertises: it is
//! *not* runtime availability, because no inference runtime is bundled yet.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareProfile {
    pub os_name: Option<String>,
    pub os_version: Option<String>,
    pub cpu_model: Option<String>,
    pub cpu_architecture: String,
    pub cpu_cores: usize,
    pub memory_gb: f64,
    pub gpu_model: Option<String>,
    pub acceleration: Vec<String>,
    pub detected_at_ms: u64,
    pub data_source: &'static str,
}

/// Facts the OS-specific probe adds on top of what `sysinfo` exposes.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct PlatformDetails {
    pub cpu_model: Option<String>,
    pub gpu_model: Option<String>,
    pub metal_supported: bool,
}

pub fn detect() -> HardwareProfile {
    let system = sysinfo::System::new_all();
    let details = platform::probe();

    let sysinfo_brand = system
        .cpus()
        .first()
        .map(|cpu| cpu.brand().trim().to_string())
        .filter(|brand| !brand.is_empty());

    let mut acceleration = Vec::new();
    if details.metal_supported {
        acceleration.push("Metal".to_string());
    }

    let (os_name, os_version) = match sysinfo::System::long_os_version() {
        Some(value) => {
            let (name, version) = split_long_os_version(value);
            (Some(name), version)
        }
        None => (None, None),
    };

    HardwareProfile {
        os_name,
        os_version,
        cpu_model: details.cpu_model.or(sysinfo_brand),
        cpu_architecture: std::env::consts::ARCH.to_string(),
        cpu_cores: system.cpus().len().max(1),
        memory_gb: (system.total_memory() as f64 / 1024f64.powi(3) * 10.0).round() / 10.0,
        gpu_model: details.gpu_model,
        acceleration,
        detected_at_ms: now_ms(),
        data_source: "detected",
    }
}

/// `long_os_version` is the marketing name: "macOS 27.2.1". Split off a
/// trailing numeric version so the UI can show name and version separately, and
/// keep names that end in words ("Windows 11 Pro") intact.
fn split_long_os_version(value: String) -> (String, Option<String>) {
    match value.rsplit_once(' ') {
        Some((name, tail)) if tail.starts_with(|c: char| c.is_ascii_digit()) => {
            (name.to_string(), Some(tail.to_string()))
        }
        _ => (value, None),
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(target_os = "macos")]
mod platform {
    use std::process::Command;

    use serde_json::Value;

    use super::PlatformDetails;

    /// `sysinfo` reports an empty CPU brand on Apple Silicon, and GPU names are
    /// not part of its API at all, so both come from `system_profiler`.
    pub fn probe() -> PlatformDetails {
        Command::new("/usr/sbin/system_profiler")
            .args(["-json", "SPHardwareDataType", "SPDisplaysDataType"])
            .output()
            .ok()
            .filter(|output| output.status.success())
            .and_then(|output| parse_profiler_json(&output.stdout))
            .unwrap_or_default()
    }

    /// A changed macOS schema leaves fields `None` rather than guessed.
    pub(super) fn parse_profiler_json(raw: &[u8]) -> Option<PlatformDetails> {
        let json: Value = serde_json::from_slice(raw).ok()?;
        let hardware = json.get("SPHardwareDataType").and_then(|value| value.get(0));
        let display = json
            .get("SPDisplaysDataType")
            .and_then(|value| value.get(0));

        let cpu_model = hardware
            .and_then(|entry| string_at(entry, "chip_type"))
            .or_else(|| hardware.and_then(|entry| string_at(entry, "cpu_type")));
        let gpu_model = display.and_then(|entry| string_at(entry, "sppci_model"));

        let metal_family = display
            .and_then(|entry| value_for_key(entry, "spdisplays_mtlgpufamilysupport"))
            .and_then(Value::as_str)
            .map(|family| family.starts_with("spdisplays_metal"))
            .unwrap_or(false);
        let metal_flag = display
            .and_then(|entry| value_for_key(entry, "spdisplays_metal"))
            .and_then(Value::as_str)
            .map(|flag| flag == "spdisplays_supported")
            .unwrap_or(false);

        Some(PlatformDetails {
            cpu_model,
            gpu_model,
            metal_supported: metal_family || metal_flag,
        })
    }

    fn string_at(value: &Value, key: &str) -> Option<String> {
        value
            .get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_string)
    }

    /// Depth-first lookup: the Metal keys sit on the display group on some
    /// macOS versions and on the individual display entries on others.
    fn value_for_key<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
        match value {
            Value::Object(map) => map
                .get(key)
                .or_else(|| map.values().find_map(|child| value_for_key(child, key))),
            Value::Array(items) => items.iter().find_map(|child| value_for_key(child, key)),
            _ => None,
        }
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    use super::PlatformDetails;

    /// Keeps the PowerShell probe from flashing a console window.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    pub fn probe() -> PlatformDetails {
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-CimInstance -ClassName Win32_VideoController | Select-Object -ExpandProperty Name",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let gpu_model = output
            .ok()
            .filter(|output| output.status.success())
            .map(|output| String::from_utf8_lossy(&output.stdout).to_string())
            .and_then(|stdout| {
                stdout
                    .lines()
                    .map(str::trim)
                    .find(|line| !line.is_empty())
                    .map(str::to_string)
            });

        PlatformDetails {
            cpu_model: None,
            gpu_model,
            metal_supported: false,
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod platform {
    use super::PlatformDetails;

    pub fn probe() -> PlatformDetails {
        PlatformDetails::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_marketing_os_name_from_version() {
        assert_eq!(
            split_long_os_version("macOS 27.2.1".to_string()),
            ("macOS".to_string(), Some("27.2.1".to_string()))
        );
        assert_eq!(
            split_long_os_version("Windows 11 Pro".to_string()),
            ("Windows 11 Pro".to_string(), None)
        );
        assert_eq!(
            split_long_os_version("Ubuntu".to_string()),
            ("Ubuntu".to_string(), None)
        );
    }

    #[test]
    fn reports_measured_facts_for_this_machine() {
        let profile = detect();

        assert!(!profile.cpu_architecture.is_empty());
        assert!(profile.cpu_cores >= 1);
        assert!(profile.memory_gb > 0.0);
        assert!(profile.detected_at_ms > 0);
        assert_eq!(profile.data_source, "detected");
        println!("{profile:#?}");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn parses_chip_gpu_and_metal_family() {
        let sample = br#"{
          "SPDisplaysDataType": [
            {
              "_name": "Apple M2 Pro",
              "spdisplays_mtlgpufamilysupport": "spdisplays_metal4",
              "spdisplays_ndrvs": [{ "_name": "Color LCD" }],
              "sppci_model": "Apple M2 Pro"
            }
          ],
          "SPHardwareDataType": [{ "chip_type": "Apple M2 Pro", "machine_name": "MacBook Pro" }]
        }"#;

        let details = platform::parse_profiler_json(sample).expect("sample must parse");
        assert_eq!(details.cpu_model.as_deref(), Some("Apple M2 Pro"));
        assert_eq!(details.gpu_model.as_deref(), Some("Apple M2 Pro"));
        assert!(details.metal_supported);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn unknown_schema_yields_no_guesses() {
        let details =
            platform::parse_profiler_json(b"{\"SPHardwareDataType\": []}").expect("empty object parses");

        assert_eq!(details.cpu_model, None);
        assert_eq!(details.gpu_model, None);
        assert!(!details.metal_supported);
        assert!(platform::parse_profiler_json(b"not json").is_none());
    }
}
