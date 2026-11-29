//! Downloadable local runtimes: the binaries the app needs but does not ship.
//!
//! Model weights stay the user's choice; the runtime behind them does not have
//! to be. This catalogue pins one upstream build per platform together with the
//! SHA-256 and exact size of its archive, so a one-click install can prove it
//! got the bytes the check was written for. A platform without a pinned archive
//! is reported as unsupported instead of being downloaded blind.
//!
//! Adding a build means measuring the published archive first: the digest here
//! is a measurement, not a copy of a release note.

use serde::Serialize;

/// How a published archive is packed. Windows builds are zips, everything else
/// is a gzipped tarball.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ArchiveKind {
    TarGz,
    Zip,
}

/// Where an archive is fetched from. Both sources serve the same file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadSource {
    Official,
    Mirror,
}

impl DownloadSource {
    /// Parses what the UI sends; anything else is reported instead of being
    /// silently treated as the official source.
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "" | "official" => Ok(Self::Official),
            "mirror" => Ok(Self::Mirror),
            other => Err(format!(
                "未知的下载源：{other}。可用：official（官方源）或 mirror（国内镜像）。"
            )),
        }
    }
}

#[derive(Debug)]
pub struct RuntimeAsset {
    /// `<std::env::consts::OS>-<std::env::consts::ARCH>`, e.g. `macos-aarch64`.
    pub platform: &'static str,
    pub file_name: &'static str,
    /// Upstream release URL.
    pub url: &'static str,
    /// Same archive through a China mirror proxy. Only the transport changes:
    /// the digest above is what decides whether the bytes are the right ones.
    pub mirror_url: &'static str,
    pub sha256: &'static str,
    pub size_bytes: u64,
    pub archive: ArchiveKind,
    /// Executables that must exist after extraction, relative to the install
    /// root. An archive missing one of them is refused, not recorded.
    pub binaries: &'static [&'static str],
}

#[derive(Debug)]
pub struct RuntimeComponent {
    pub id: &'static str,
    pub name: &'static str,
    pub version: &'static str,
    pub license: &'static str,
    pub summary: &'static str,
    pub source_url: &'static str,
    pub assets: &'static [RuntimeAsset],
}

/// Releases are build tags, not semantic versions: llama.cpp publishes
/// `b<number>` builds and never moves an existing tag.
const LLAMA_CPP_VERSION: &str = "b12843";

pub const COMPONENTS: &[RuntimeComponent] = &[RuntimeComponent {
    id: "llama-cpp",
    name: "llama.cpp",
    version: LLAMA_CPP_VERSION,
    license: "MIT",
    summary: "本地 GGUF 推理运行时（llama-server / llama-cli），翻译模型由它加载。",
    source_url: "https://github.com/ggml-org/llama.cpp/releases/tag/b12843",
    assets: &[
        RuntimeAsset {
            platform: "macos-aarch64",
            file_name: "llama-b12843-bin-macos-arm64.tar.gz",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-arm64.tar.gz",
            mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-arm64.tar.gz",
            sha256: "4804463fe30a0800df83cca3d96f0d5227ef1be6319a7544b70220bfc15c48e4",
            size_bytes: 16_960_908,
            archive: ArchiveKind::TarGz,
            binaries: &["llama-server", "llama-cli"],
        },
        RuntimeAsset {
            platform: "macos-x86_64",
            file_name: "llama-b12843-bin-macos-x64.tar.gz",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-x64.tar.gz",
            mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-x64.tar.gz",
            sha256: "673affdd509fadf07b73533cf56de24f6ddbc0617b09623ca48616090612a64b",
            size_bytes: 12_693_012,
            archive: ArchiveKind::TarGz,
            binaries: &["llama-server", "llama-cli"],
        },
        RuntimeAsset {
            platform: "linux-x86_64",
            file_name: "llama-b12843-bin-ubuntu-x64.tar.gz",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-ubuntu-x64.tar.gz",
            mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-ubuntu-x64.tar.gz",
            sha256: "742c6c06c363a6f58812d3bef9862a98d3c204ee167cc22edfaa9b1b9e9d386f",
            size_bytes: 23_590_717,
            archive: ArchiveKind::TarGz,
            binaries: &["llama-server", "llama-cli"],
        },
        RuntimeAsset {
            platform: "windows-x86_64",
            file_name: "llama-b12843-bin-win-cpu-x64.zip",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-cpu-x64.zip",
            mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-cpu-x64.zip",
            sha256: "53cc9a5e7a796398a86b0665ff07a360735ad070ee13e4fdd69f68950ff1b44c",
            size_bytes: 25_413_702,
            archive: ArchiveKind::Zip,
            binaries: &["llama-server.exe", "llama-cli.exe"],
        },
    ],
}];

pub fn component(id: &str) -> Option<&'static RuntimeComponent> {
    COMPONENTS.iter().find(|entry| entry.id == id)
}

/// The archive for this exact OS and architecture, or a reason the platform is
/// not covered yet.
pub fn asset_for(
    component: &'static RuntimeComponent,
    os: &str,
    arch: &str,
) -> Result<&'static RuntimeAsset, String> {
    let platform = format!("{os}-{arch}");
    component
        .assets
        .iter()
        .find(|asset| asset.platform == platform)
        .ok_or_else(|| {
            format!(
                "{} 还没有为 {platform} 提供预编译运行时；该平台需要自己的构建与校验和后才能一键安装。",
                component.name
            )
        })
}

/// The archive URL for a source. Both point at the same file; a mirror only
/// changes the transport, so the digest above still decides.
pub fn url_for(asset: &RuntimeAsset, source: DownloadSource) -> &'static str {
    match source {
        DownloadSource::Official => asset.url,
        DownloadSource::Mirror => asset.mirror_url,
    }
}

/// The archive for the machine the app is running on.
pub fn host_asset(id: &str) -> Result<(&'static RuntimeComponent, &'static RuntimeAsset), String> {
    let entry = component(id).ok_or_else(|| format!("未知的运行时组件：{id}"))?;
    let asset = asset_for(entry, std::env::consts::OS, std::env::consts::ARCH)?;
    Ok((entry, asset))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all_assets() -> Vec<(&'static str, &'static RuntimeAsset)> {
        COMPONENTS
            .iter()
            .flat_map(|component| {
                component
                    .assets
                    .iter()
                    .map(move |asset| (component.id, asset))
            })
            .collect()
    }

    #[test]
    fn every_asset_is_pinned_to_a_full_digest_and_a_size() {
        for (id, asset) in all_assets() {
            assert_eq!(asset.sha256.len(), 64, "{} {}: digest length", id, asset.platform);
            assert!(
                asset.sha256.chars().all(|c| c.is_ascii_hexdigit()),
                "{} {}: digest must be hex",
                id,
                asset.platform
            );
            assert!(asset.size_bytes > 0, "{} {}: size", id, asset.platform);
            assert!(
                asset.url.contains(&format!("/{}", asset.file_name)),
                "{} {}: the url must point at the named archive",
                id,
                asset.platform
            );
            assert!(!asset.binaries.is_empty(), "{} {}", id, asset.platform);
        }
    }

    #[test]
    fn both_sources_point_at_the_same_archive() {
        for (id, asset) in all_assets() {
            assert_ne!(asset.url, asset.mirror_url, "{id} {}: mirror", asset.platform);
            assert!(
                asset.mirror_url.ends_with(&format!("/{}", asset.file_name)),
                "{id} {}: the mirror must fetch the same file",
                asset.platform
            );
            assert_eq!(url_for(asset, DownloadSource::Official), asset.url);
            assert_eq!(url_for(asset, DownloadSource::Mirror), asset.mirror_url);
        }
    }

    #[test]
    fn a_source_name_is_parsed_or_reported() {
        assert_eq!(DownloadSource::parse("official"), Ok(DownloadSource::Official));
        assert_eq!(DownloadSource::parse(" MIRROR "), Ok(DownloadSource::Mirror));
        assert_eq!(DownloadSource::parse(""), Ok(DownloadSource::Official));
        let error = DownloadSource::parse("ftp").expect_err("unknown source");
        assert!(error.contains("unknown") || error.contains("ftp"), "{error}");
    }

    #[test]
    fn a_platform_without_a_build_says_so_instead_of_guessing() {
        let llama = component("llama-cpp").expect("llama.cpp is catalogued");
        let error = asset_for(llama, "macos", "aarch64")
            .err()
            .map(|message| message);
        assert!(error.is_none(), "macos-aarch64 is pinned");

        let error = asset_for(llama, "freebsd", "x86_64")
            .expect_err("an uncovered platform must not resolve to some other build");
        assert!(error.contains("freebsd-x86_64"), "{error}");
        assert!(error.contains("一键安装"), "{error}");
    }

    #[test]
    fn windows_builds_expect_executables_and_unix_builds_do_not() {
        let llama = component("llama-cpp").expect("catalogued");
        let windows = asset_for(llama, "windows", "x86_64").expect("windows asset");
        assert!(windows.binaries.iter().all(|name| name.ends_with(".exe")));
        assert_eq!(windows.archive, ArchiveKind::Zip);

        let macos = asset_for(llama, "macos", "aarch64").expect("macos asset");
        assert!(macos.binaries.iter().all(|name| !name.ends_with(".exe")));
        assert_eq!(macos.archive, ArchiveKind::TarGz);
    }

    #[test]
    fn the_host_resolves_to_its_own_build() {
        let (component, asset) = host_asset("llama-cpp").expect("this machine is covered");
        assert_eq!(component.id, "llama-cpp");
        assert_eq!(
            asset.platform,
            format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
        );
        assert!(host_asset("does-not-exist").is_err());
    }
}
