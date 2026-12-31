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

## Disclaimer

Unofficial community wrapper around Microsoft 365 on the web (`m365.cloud.microsoft`, `outlook.office.com`, `word.cloud.microsoft`, `excel.cloud.microsoft`, `powerpoint.cloud.microsoft`, `onedrive.live.com`). Not affiliated with or endorsed by Microsoft Corporation.

## License

MIT
