# office-wayland

> A lightweight, unofficial Microsoft 365 (Office) desktop client for Linux built for **native Wayland** with zero DOM injection.

![Platform](https://img.shields.io/badge/platform-Linux%20(Wayland%20%7C%20X11)-informational)
![Electron](https://img.shields.io/badge/electron-37-47848F)
![Snap](https://img.shields.io/badge/snap-core24%20%7C%20strict-82BEA0)
![License](https://img.shields.io/badge/license-MIT-blue)

[![Get it from the Snap Store](https://snapcraft.io/en/light/install.svg)](https://snapcraft.io/office-wayland)

[![office-wayland](https://snapcraft.io/office-wayland/badge.svg)](https://snapcraft.io/office-wayland)
[![office-wayland](https://snapcraft.io/office-wayland/trending.svg?name=0)](https://snapcraft.io/office-wayland)

![Microsoft 365 Wayland screenshot](assets/screenshot.png)

## Why `office-wayland`?

Many unofficial Linux Electron wrappers default to XWayland (causing blurry text on fractional scaling), stay on older bases (`core18`/`core20`/`core22`), inject brittle CSS/JS into the page, or burn CPU in the background. `office-wayland` is built differently:

- **Native Wayland (no XWayland blur):** Launches with `--ozone-platform=wayland` (falls back gracefully on X11) on `core24` + `extensions: [gnome]` for crisp rendering at 125%/150% scaling.
- **Zero DOM injection:** Uses Electron 37's `BaseWindow` + separate `WebContentsView`s — **0** calls to `executeJavaScript` or `insertCSS` — so Microsoft 365 updates won't break the app.
- **Hardened & strictly confined:** Snap `confinement: strict` on Ubuntu 24.04 (`core24`), plus renderer hardening (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`), explicit host allowlist (`ALLOWED_HOST_SUFFIXES`), and explicit permission allowlist (`ALLOWED_PERMISSIONS`). External links open safely in your default browser.
- **Low background CPU & smart RAM:** `backgroundThrottling: true` cuts idle CPU when hidden in the tray, and inactive Office tabs automatically hibernate after 10 minutes while keeping `outlook` pinned for your unread badge.
- **Lean, modern package:** Trimmed Electron 37.10.3 build (~**102 MB** `.snap`) sharing the host `gnome-46-2404` and `mesa-2404` runtimes.

## Features

- **Built-in app switcher tabs** in the title bar: **Home · Outlook · Word · Excel · PowerPoint · OneDrive**
- **Native Wayland support** (`core24` + `extensions: [gnome]` for Snap packaging)
- **Zero DOM injection** — uses Electron `BaseWindow` with separate `WebContentsView`s
- **GNOME-matching custom title bar** — right-side **Minimize / Maximize / Close** and **Always-on-top pin**, left-side **Back / Forward / Reload**
- **Unread count & tray badge** (for Outlook unread emails)
- **Keep screen awake** (`powerSaveBlocker`) toggle
- **Persistent zoom** (`Ctrl+=` / `Ctrl+-` / `Ctrl+0`)
- **Clear Cache & Sign Out** — resets `persist:office` storage and HTTP cache with confirmation
- **Launch at login + start minimized** *(source install)*

## Run from Source

```bash
git clone https://github.com/sabghat90/office-wayland-linux.git
cd office-wayland-linux
npm install
./launch.sh
```

## Build & Publish Snap

```bash
snapcraft pack
snapcraft login
snapcraft register office-wayland
snapcraft upload --release=edge office-wayland_1.0.0_amd64.snap
```

## Resource Usage (Measured)

Measured on a 4-core Linux Wayland system (real RAM from cgroup v2 `memory.stat` `anon` + `shmem`; CPU from a 2s `/proc` sample on a 400% max 4-core scale) with `backgroundThrottling: true` and 10-minute idle tab hibernation enabled (`outlook` pinned for tray badge):

| State | Processes | Real RAM | Live CPU% |
| :--- | ---: | ---: | ---: |
| **Open (active window)** | 7 | 206.2 MiB | 1.5% |
| **Closed to tray (background)** | 7 | 212.3 MiB | **0.0%** |

> Across all 6 `*-wayland` snaps running simultaneously, closing them to the tray dropped combined live CPU from **51.3% → 2.6%** (~95% reduction, <0.7% of total 4-core capacity). Inactive tabs hibernate automatically after 10 minutes hidden.

## Disclaimer

Unofficial community wrapper around Microsoft 365 on the web (`m365.cloud.microsoft`, `outlook.office.com`, `word.cloud.microsoft`, `excel.cloud.microsoft`, `powerpoint.cloud.microsoft`, `onedrive.live.com`). Not affiliated with or endorsed by Microsoft Corporation.

## License

MIT
