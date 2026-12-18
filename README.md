# Cyclone Atlas

A Windows desktop atlas for exploring historical tropical cyclone tracks from the NOAA IBTrACS archive. The project includes the complete Go/WebView2 source, offline map assets, the bundled archive snapshot, and a ready-to-run Windows x64 executable.

## Download and run

Download [`CycloneAtlas-1.3-Windows-x64.exe`](CycloneAtlas-1.3-Windows-x64.exe) from this repository and double-click it on Windows 10/11 x64.

Requirements: Microsoft Edge WebView2 Evergreen Runtime and a graphics driver supporting WebGL 2. Windows 11 normally includes WebView2. The executable is unsigned, so Windows may show a security prompt.

## Features

- Rotating 3D globe and offline flat map, with storm track playback
- Search, filter, inspect, compare, and browse storm records
- Wind and pressure charts, storm provenance, season fingerprints, and record book
- Nearby recorded-center search, named collections, notes, and saved workspace
- CSV and PNG exports
- Low, balanced, and high graphics presets

## Archive snapshot

The bundled data is NOAA's International Best Track Archive for Climate Stewardship (IBTrACS), version v4r01, worldwide ALL file, revised December 13, 2026. It contains 13,640 track IDs and 730,801 positions, from October 25, 1842 through December 13, 2026 UTC. Earlier records are less complete. Multiple NOAA IDs can refer to related or alternate tracks and do not necessarily represent distinct physical storms.

The application can check for and download newer archive data from NOAA. Data details and source: [NOAA NCEI IBTrACS](https://www.ncei.noaa.gov/products/international-best-track-archive).

## Build from source

Install Go 1.23 or later and build on Windows x64 in the repository root using PowerShell:

```powershell
$env:GOOS = "windows"
$env:GOARCH = "amd64"
$env:CGO_ENABLED = "0"
go build -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o CycloneAtlas.exe .
```

Go downloads the pinned modules on the first build. The UI, map, and NOAA snapshot are embedded in the executable. More details are in [`BUILD.txt`](BUILD.txt).

## Project status

Version 1.3. The app was built and exercised in Chromium on Linux, and the Windows x64 executable was cross-compiled. Native Windows launch and file-save dialogs still need a Windows run-through.

## Licensing

No license is granted for Cyclone Atlas's original source code by this repository. Unless a separate license is added, all rights are reserved by the copyright holder. Third-party notices are in [`Notices/`](Notices/). NOAA data is provided by NOAA; see the source terms and acknowledgement guidance on the NOAA IBTrACS site.
