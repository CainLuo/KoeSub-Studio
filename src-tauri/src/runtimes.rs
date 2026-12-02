//! Downloadable local runtimes: the binaries the app needs but does not ship.
//!
//! Model weights stay the user's choice; the runtime behind them does not have
//! to be. This catalogue pins one upstream build per platform together with the
//! SHA-256 and exact size of every file it publishes, so a one-click install can
//! prove it got the bytes the check was written for. A platform without a pinned
//! build is reported as unsupported instead of being downloaded blind.
//!
//! Adding a build means measuring the published file first: the digest here is a
//! measurement, not a copy of a release note.

use serde::Serialize;

/// How a published file is packed. FFmpeg ships raw executables; llama.cpp uses
/// a tarball on macOS/Linux and a zip on Windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ArchiveKind {
    /// The asset is the executable itself, not an archive (FFmpeg builds).
    Raw,
    TarGz,
    Zip,
}

/// Where a file is fetched from. Both sources serve the same bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadSource {
    Official,
    Mirror,
}

impl DownloadSource {
    /// Parses what the UI sends; anything else is reported instead of being
    /// silently treated as one of the two sources.
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "official" => Ok(Self::Official),
            "mirror" => Ok(Self::Mirror),
            other => Err(format!(
                "未知的下载源：{other}。可用：official（官方源）或 mirror（国内镜像）。"
            )),
        }
    }
}

/// The GPU backend an archive is built for. `Any` means the file does not
/// depend on one (FFmpeg), so the installer ignores the machine's backend.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Backend {
    Any,
    Metal,
    Vulkan,
    Cpu,
}

impl Backend {
    /// What the settings panel shows next to the component.
    pub fn label(self) -> &'static str {
        match self {
            Self::Any => "通用",
            Self::Metal => "Metal",
            Self::Vulkan => "Vulkan",
            Self::Cpu => "CPU",
        }
    }
}

/// One download of a component. FFmpeg needs two of them (`ffmpeg` and
/// `ffprobe`).
#[derive(Debug)]
pub struct RuntimeFile {
    /// File name upstream publishes: the URL suffix and the local temp name.
    pub asset_name: &'static str,
    /// Name inside the install directory. Only `Raw` uses it: a packed archive
    /// decides its own layout.
    pub name: &'static str,
    /// Upstream release URL.
    pub url: &'static str,
    /// The same bytes through a China mirror proxy. Only the transport changes:
    /// the digest below is what decides whether they are the right ones.
    pub mirror_url: &'static str,
    pub sha256: &'static str,
    pub size_bytes: u64,
    pub archive: ArchiveKind,
}

#[derive(Debug)]
pub struct RuntimeAsset {
    /// `<std::env::consts::OS>-<std::env::consts::ARCH>`, e.g. `macos-aarch64`.
    pub platform: &'static str,
    /// The GPU build this archive carries; the installer picks the one the
    /// detected GPU can run, so it never downloads a second engine.
    pub backend: Backend,
    pub files: &'static [RuntimeFile],
    /// Executables that must exist after installing, relative to the install
    /// root. A component missing one of them is refused, not recorded.
    pub binaries: &'static [&'static str],
}

impl RuntimeAsset {
    /// Total bytes to transfer, used for the progress bar and the UI's size.
    pub fn download_bytes(&self) -> u64 {
        self.files.iter().map(|file| file.size_bytes).sum()
    }

    /// Every digest this install is verified against, in order.
    pub fn digests(&self) -> String {
        self.files
            .iter()
            .map(|file| file.sha256)
            .collect::<Vec<_>>()
            .join(",")
    }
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

/// FFmpeg builds are tagged by the FFmpeg release they were built from.
const FFMPEG_VERSION: &str = "n8.1.2-2";

/// llama.cpp releases are build tags, not semantic versions: `b<number>` builds
/// are never moved once published.
const LLAMA_CPP_VERSION: &str = "b12843";

pub const COMPONENTS: &[RuntimeComponent] = &[
    RuntimeComponent {
        id: "llama-cpp",
        name: "llama.cpp",
        version: LLAMA_CPP_VERSION,
        license: "MIT",
        summary: "本地 GGUF 推理运行时（llama-server），日中翻译模型由它加载；不连接远程 API。",
        source_url: "https://github.com/ggml-org/llama.cpp/releases/tag/b12843",
        assets: &[
            RuntimeAsset {
                platform: "macos-aarch64",
                backend: Backend::Metal,
                files: &[RuntimeFile {
                    asset_name: "llama-b12843-bin-macos-arm64.tar.gz",
                    name: "llama-b12843-bin-macos-arm64.tar.gz",
                    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-arm64.tar.gz",
                    mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-arm64.tar.gz",
                    sha256: "4804463fe30a0800df83cca3d96f0d5227ef1be6319a7544b70220bfc15c48e4",
                    size_bytes: 16_960_908,
                    archive: ArchiveKind::TarGz,
                }],
                binaries: &["llama-server", "llama-cli"],
            },
            RuntimeAsset {
                platform: "macos-x86_64",
                backend: Backend::Metal,
                files: &[RuntimeFile {
                    asset_name: "llama-b12843-bin-macos-x64.tar.gz",
                    name: "llama-b12843-bin-macos-x64.tar.gz",
                    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-x64.tar.gz",
                    mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-macos-x64.tar.gz",
                    sha256: "673affdd509fadf07b73533cf56de24f6ddbc0617b09623ca48616090612a64b",
                    size_bytes: 12_693_012,
                    archive: ArchiveKind::TarGz,
                }],
                binaries: &["llama-server", "llama-cli"],
            },
            RuntimeAsset {
                platform: "linux-x86_64",
                backend: Backend::Cpu,
                files: &[RuntimeFile {
                    asset_name: "llama-b12843-bin-ubuntu-x64.tar.gz",
                    name: "llama-b12843-bin-ubuntu-x64.tar.gz",
                    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-ubuntu-x64.tar.gz",
                    mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-ubuntu-x64.tar.gz",
                    sha256: "742c6c06c363a6f58812d3bef9862a98d3c204ee167cc22edfaa9b1b9e9d386f",
                    size_bytes: 23_590_717,
                    archive: ArchiveKind::TarGz,
                }],
                binaries: &["llama-server", "llama-cli"],
            },
            RuntimeAsset {
                platform: "windows-x86_64",
                backend: Backend::Cpu,
                files: &[RuntimeFile {
                    asset_name: "llama-b12843-bin-win-cpu-x64.zip",
                    name: "llama-b12843-bin-win-cpu-x64.zip",
                    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-cpu-x64.zip",
                    mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-cpu-x64.zip",
                    sha256: "53cc9a5e7a796398a86b0665ff07a360735ad070ee13e4fdd69f68950ff1b44c",
                    size_bytes: 25_413_702,
                    archive: ArchiveKind::Zip,
                }],
                binaries: &["llama-server.exe", "llama-cli.exe"],
            },
            // One Vulkan build covers AMD, Intel and NVIDIA cards; it is the only
            // GPU build pinned for Windows, because a CUDA package has not been
            // measured here and a pin without a measured digest cannot be added.
            RuntimeAsset {
                platform: "windows-x86_64",
                backend: Backend::Vulkan,
                files: &[RuntimeFile {
                    asset_name: "llama-b12843-bin-win-vulkan-x64.zip",
                    name: "llama-b12843-bin-win-vulkan-x64.zip",
                    url: "https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-vulkan-x64.zip",
                    mirror_url: "https://ghproxy.net/https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-vulkan-x64.zip",
                    sha256: "36c21a6f74695b573a9099cc78073d2b880e01c71faf43414c2bc3c1dea90826",
                    size_bytes: 39_399_534,
                    archive: ArchiveKind::Zip,
                }],
                binaries: &["llama-server.exe", "llama-cli.exe"],
            },
        ],
    },
    RuntimeComponent {
        id: "ffmpeg",
        name: "FFmpeg",
        version: FFMPEG_VERSION,
        // The pinned builds are configured with `--enable-gpl --enable-version3`
        // (measured from `ffmpeg -version`), so the binary is GPL-3.0-or-later.
        // ADR-026 records why that is acceptable here: the app never links it,
        // never bundles it, and only runs it as a separate program.
        license: "GPL-3.0-or-later",
        summary: "音频解码与重采样（ffmpeg）以及时长、声道探查（ffprobe）；Phase 5 音频管线依赖它。",
        source_url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/tag/n8.1.2-2",
        assets: &[
            RuntimeAsset {
                platform: "macos-aarch64",
                backend: Backend::Any,
                files: &[
                    RuntimeFile {
                        asset_name: "ffmpeg-osx-arm64",
                        name: "ffmpeg",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-osx-arm64",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-osx-arm64",
                        sha256: "bae78d9849a6e99eadcc83872f4de68adbd149d0847290bbada612d25c12f15e",
                        size_bytes: 34_833_592,
                        archive: ArchiveKind::Raw,
                    },
                    RuntimeFile {
                        asset_name: "ffprobe-osx-arm64",
                        name: "ffprobe",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-osx-arm64",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-osx-arm64",
                        sha256: "e510a6099182ab55ab062f7e29d3662e587a954a39d0bbae0c6aa3ad110b5478",
                        size_bytes: 34_641_944,
                        archive: ArchiveKind::Raw,
                    },
                ],
                binaries: &["ffmpeg", "ffprobe"],
            },
            RuntimeAsset {
                platform: "macos-x86_64",
                backend: Backend::Any,
                files: &[
                    RuntimeFile {
                        asset_name: "ffmpeg-osx-x64",
                        name: "ffmpeg",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-osx-x64",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-osx-x64",
                        sha256: "241c8d5718ceb8b6741887cc13b70cf2b07bf5393356407c83fafe798d0b0930",
                        size_bytes: 42_745_472,
                        archive: ArchiveKind::Raw,
                    },
                    RuntimeFile {
                        asset_name: "ffprobe-osx-x64",
                        name: "ffprobe",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-osx-x64",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-osx-x64",
                        sha256: "c5a93f563e7b3e27b73af99aaa1b06db4140c6ed2ae0e1baa2819f648b0dc87e",
                        size_bytes: 42_555_344,
                        archive: ArchiveKind::Raw,
                    },
                ],
                binaries: &["ffmpeg", "ffprobe"],
            },
            RuntimeAsset {
                platform: "linux-x86_64",
                backend: Backend::Any,
                files: &[
                    RuntimeFile {
                        asset_name: "ffmpeg-linux-x64",
                        name: "ffmpeg",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-linux-x64",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-linux-x64",
                        sha256: "9eac5b2b5076db5ff853a6fa0dcd6b8de7d0cac8481eadda6c47cd935825f1ee",
                        size_bytes: 48_299_480,
                        archive: ArchiveKind::Raw,
                    },
                    RuntimeFile {
                        asset_name: "ffprobe-linux-x64",
                        name: "ffprobe",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-linux-x64",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-linux-x64",
                        sha256: "065d3c56926052a76e884c4e4b51b7d95248da9391ab7effdcca6b94ceab98cf",
                        size_bytes: 48_090_488,
                        archive: ArchiveKind::Raw,
                    },
                ],
                binaries: &["ffmpeg", "ffprobe"],
            },
            RuntimeAsset {
                platform: "windows-x86_64",
                backend: Backend::Any,
                files: &[
                    RuntimeFile {
                        asset_name: "ffmpeg-win-x64.exe",
                        name: "ffmpeg.exe",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-win-x64.exe",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffmpeg-win-x64.exe",
                        sha256: "e86f2793c73ae6ab4256428a7b5a75a3d323fcd743a7272a948e77f916a87da0",
                        size_bytes: 53_738_496,
                        archive: ArchiveKind::Raw,
                    },
                    RuntimeFile {
                        asset_name: "ffprobe-win-x64.exe",
                        name: "ffprobe.exe",
                        url: "https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-win-x64.exe",
                        mirror_url: "https://ghproxy.net/https://github.com/shaka-project/static-ffmpeg-binaries/releases/download/n8.1.2-2/ffprobe-win-x64.exe",
                        sha256: "ec5099f30ff7b151ef6db4b2d4e7fcc97660c8b82a184567daa4c8eb6ed2eb5a",
                        size_bytes: 53_534_208,
                        archive: ArchiveKind::Raw,
                    },
                ],
                binaries: &["ffmpeg.exe", "ffprobe.exe"],
            },
        ],
    },
];

/// whisper.cpp is not installed by the app: it is the user's own system binary.
/// It still belongs in the "base environment" panel, which must list the whole
/// non-model chain instead of implying FFmpeg is all it takes.
pub const WHISPER_ID: &str = "whisper-cpp";

/// Where to get whisper-cli. There is no pinned archive for the app to verify,
/// so the app reports it as missing and points at the system install instead of
/// downloading a build it cannot hash.
pub const WHISPER_INSTALL_HINT: &str = "应用不自动安装 whisper-cli：macOS 运行 brew install whisper.cpp；Windows / Linux 安装后确保 whisper-cli 在 PATH 中，然后重新检测。";

pub fn component(id: &str) -> Option<&'static RuntimeComponent> {
    COMPONENTS.iter().find(|entry| entry.id == id)
}

/// The build for this exact OS and architecture, or a reason the platform is
/// not covered yet.
pub fn asset_for(
    component: &'static RuntimeComponent,
    os: &str,
    arch: &str,
    backend: Backend,
) -> Result<&'static RuntimeAsset, String> {
    let platform = format!("{os}-{arch}");
    let pinned = |wanted: Backend| {
        component.assets.iter().find(|asset| {
            asset.platform == platform && (asset.backend == wanted || asset.backend == Backend::Any)
        })
    };
    // A GPU build is an optimisation, not a requirement: a platform that pins no
    // build for the wanted backend still installs its CPU build instead of being
    // reported as unsupported.
    pinned(backend).or_else(|| pinned(Backend::Cpu)).ok_or_else(|| {
        format!(
            "{} 还没有为 {platform} 提供预编译运行时；该平台需要自己的构建与校验和后才能一键安装。",
            component.name
        )
    })
}

/// The URL for a source. Both point at the same file; a mirror only changes the
/// transport, so the digest still decides.
pub fn url_for(file: &RuntimeFile, source: DownloadSource) -> &'static str {
    match source {
        DownloadSource::Official => file.url,
        DownloadSource::Mirror => file.mirror_url,
    }
}

/// The build for the machine the app is running on.
pub fn host_asset(
    id: &str,
    backend: Backend,
) -> Result<(&'static RuntimeComponent, &'static RuntimeAsset), String> {
    let entry = component(id).ok_or_else(|| format!("未知的运行时组件：{id}"))?;
    let asset = asset_for(entry, std::env::consts::OS, std::env::consts::ARCH, backend)?;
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

    fn all_files() -> Vec<(&'static str, &'static RuntimeAsset, &'static RuntimeFile)> {
        all_assets()
            .into_iter()
            .flat_map(|(id, asset)| asset.files.iter().map(move |file| (id, asset, file)))
            .collect()
    }

    #[test]
    fn every_file_is_pinned_to_a_full_digest_and_a_size() {
        for (id, asset, file) in all_files() {
            assert_eq!(
                file.sha256.len(),
                64,
                "{id} {} {}: digest length",
                asset.platform,
                file.asset_name
            );
            assert!(
                file.sha256.chars().all(|c| c.is_ascii_hexdigit()),
                "{id} {} {}: digest must be hex",
                asset.platform,
                file.asset_name
            );
            assert!(
                file.size_bytes > 0,
                "{id} {} {}: size",
                asset.platform,
                file.asset_name
            );
            assert!(
                file.url.ends_with(&format!("/{}", file.asset_name)),
                "{id} {}: the url must point at the named file",
                asset.platform
            );
        }
        for (id, asset) in all_assets() {
            assert!(!asset.files.is_empty(), "{id} {}: files", asset.platform);
            assert!(!asset.binaries.is_empty(), "{id} {}: binaries", asset.platform);
            assert!(
                asset.download_bytes() > 0,
                "{id} {}: download bytes",
                asset.platform
            );
        }
    }

    #[test]
    fn both_sources_point_at_the_same_file() {
        for (id, asset, file) in all_files() {
            assert_ne!(file.url, file.mirror_url, "{id} {}: mirror", asset.platform);
            assert!(
                file.mirror_url.ends_with(&format!("/{}", file.asset_name)),
                "{id} {}: the mirror must fetch the same file",
                asset.platform
            );
            assert_eq!(url_for(file, DownloadSource::Official), file.url);
            assert_eq!(url_for(file, DownloadSource::Mirror), file.mirror_url);
        }
    }

    #[test]
    fn a_source_name_is_parsed_or_reported() {
        assert_eq!(
            DownloadSource::parse("official"),
            Ok(DownloadSource::Official)
        );
        assert_eq!(DownloadSource::parse(" MIRROR "), Ok(DownloadSource::Mirror));
        for unknown in ["", "ftp"] {
            let error = DownloadSource::parse(unknown).expect_err("unknown source");
            assert!(
                error.contains("official") && error.contains("mirror"),
                "{error}"
            );
        }
    }

    #[test]
    fn a_mac_installs_the_metal_build_and_ffmpeg_ignores_the_backend() {
        let llama = component("llama-cpp").expect("catalogued");
        let metal = asset_for(llama, "macos", "aarch64", Backend::Metal).expect("metal build");
        assert_eq!(metal.backend, Backend::Metal);

        // FFmpeg does not depend on a GPU: every detected backend resolves to
        // the same verified files.
        let ffmpeg = component("ffmpeg").expect("catalogued");
        for backend in [Backend::Metal, Backend::Vulkan, Backend::Cpu] {
            assert_eq!(
                asset_for(ffmpeg, "windows", "x86_64", backend)
                    .expect("ffmpeg is pinned")
                    .backend,
                Backend::Any,
                "{backend:?} must not change which FFmpeg build is installed"
            );
        }
    }

    #[test]
    fn the_windows_catalogue_carries_a_gpu_build_next_to_the_cpu_one() {
        let llama = component("llama-cpp").expect("catalogued");
        let vulkan = asset_for(llama, "windows", "x86_64", Backend::Vulkan).expect("vulkan build");
        assert_eq!(vulkan.backend, Backend::Vulkan);
        assert_eq!(vulkan.download_bytes(), 39_399_534);
        assert!(vulkan
            .files
            .iter()
            .all(|file| file.archive == ArchiveKind::Zip));
        assert!(vulkan.binaries.iter().all(|name| name.ends_with(".exe")));

        let cpu = asset_for(llama, "windows", "x86_64", Backend::Cpu).expect("cpu build");
        assert_eq!(cpu.backend, Backend::Cpu);
    }

    #[test]
    fn a_platform_that_pins_only_a_cpu_build_still_installs_it() {
        // Linux pins no Vulkan build, so the machine gets the CPU one instead of
        // a "platform unsupported" error.
        let llama = component("llama-cpp").expect("catalogued");
        let found = asset_for(llama, "linux", "x86_64", Backend::Vulkan).expect("cpu fallback");
        assert_eq!(found.backend, Backend::Cpu);
    }

    #[test]
    fn a_platform_without_a_build_says_so_instead_of_guessing() {
        let ffmpeg = component("ffmpeg").expect("ffmpeg is catalogued");
        assert!(
            asset_for(ffmpeg, "macos", "aarch64", Backend::Metal).is_ok(),
            "macos-aarch64 is pinned"
        );

        let error = asset_for(ffmpeg, "freebsd", "x86_64", Backend::Cpu)
            .expect_err("an uncovered platform must not resolve to some other build");
        assert!(error.contains("freebsd-x86_64"), "{error}");
        assert!(error.contains("一键安装"), "{error}");
    }

    #[test]
    fn windows_builds_expect_executables_and_unix_builds_do_not() {
        let ffmpeg = component("ffmpeg").expect("catalogued");
        let windows = asset_for(ffmpeg, "windows", "x86_64", Backend::Cpu).expect("windows asset");
        assert!(windows.binaries.iter().all(|name| name.ends_with(".exe")));
        assert_eq!(windows.files[0].archive, ArchiveKind::Raw);

        let macos = asset_for(ffmpeg, "macos", "aarch64", Backend::Metal).expect("macos asset");
        assert!(macos.binaries.iter().all(|name| !name.ends_with(".exe")));
        assert_eq!(macos.files[0].archive, ArchiveKind::Raw);
    }

    #[test]
    fn ffmpeg_ships_two_raw_executables_per_platform() {
        let ffmpeg = component("ffmpeg").expect("ffmpeg is catalogued");
        let macos = asset_for(ffmpeg, "macos", "aarch64", Backend::Metal).expect("macos build");
        assert_eq!(macos.files.len(), 2, "ffmpeg and ffprobe arrive separately");
        assert!(macos
            .files
            .iter()
            .all(|file| file.archive == ArchiveKind::Raw));
        for file in macos.files {
            assert_eq!(
                file.name,
                if file.asset_name.contains("ffprobe") {
                    "ffprobe"
                } else {
                    "ffmpeg"
                },
                "the raw asset is renamed to the executable the app runs"
            );
        }
        assert_eq!(macos.digests().split(',').count(), 2);
        assert_eq!(
            macos.download_bytes(),
            34_833_592 + 34_641_944,
            "the UI size is the sum of both downloads"
        );
    }

    #[test]
    fn the_host_resolves_to_its_own_build() {
        let (component, asset) = host_asset("ffmpeg", Backend::Cpu).expect("this machine is covered");
        assert_eq!(component.id, "ffmpeg");
        assert_eq!(
            asset.platform,
            format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
        );
        assert!(host_asset("does-not-exist", Backend::Cpu).is_err());
    }
}
