# Arke Search for uTools

[简体中文](./README.md)

Search files and folders indexed by Arke from uTools, with opening, revealing, copying and preview, plus directory switching for Windows file dialogs.

## Features

- **Search** (entry `Arke 搜索` / `as`): type to search, results follow Arke's default order; open, reveal in the default file manager, copy the full path, or copy the file
- **Advanced filters**: type, extension, size and modified-date conditions; hand-written syntax and filter controls share one query text
- **Preview** (off by default): text and code, Markdown render/source toggle, paginated PDF, static images, media playback and archive listings
- **Directory switch** (entry `Arke 切换目录` / `切换 Arke 目录`): lists folders open in Arke's windows, tabs and panes, and jumps the original Windows Open/Save As dialog to the chosen folder

## Install

**Recommended**: install **Arke-search** from the [uTools plugin marketplace](https://www.u-tools.cn).

Requirements: Windows 10 / 11, **Arke 0.12.0 or newer** running with a completed first index. The plugin never starts Arke itself and never changes its settings.

## Usage

| Action        | Keys         | Behavior                                            |
| ------------- | ------------ | --------------------------------------------------- |
| Select result | ↑ / ↓        | Keep the current selection visible                  |
| Open          | Enter        | Open the file or folder with the system default app |
| File manager  | Ctrl+Enter   | Reveal a file in its folder; open a folder itself   |
| Copy path     | Ctrl+Shift+C | Copy the full path of the current item              |
| Copy file     | Ctrl+C       | Put the file or folder on the system clipboard      |

The query syntax follows Arke's search guide, e.g. `报告*`, `ext:pdf;docx`, `size:>10mb`, `dm:7d`; `content:` is not available on this API and is reported clearly instead of being silently dropped.

## Build

```bash
npm ci
npm run check   # typecheck, lint, format check, tests and build
npm run build   # produce dist/
```

Then load `dist/plugin.json` in the uTools developer tools. The build output contains only runtime files; the preload is plain CommonJS with no tests, source maps or native binaries.

## Relationship with Arke

The plugin talks to Arke only through its public integration API: the `arke.exe --api -` command line channel with JSON v1 `search` and `state` commands. This repository does not include Arke source code and never starts or modifies Arke's resident process or index; the interface contract follows the upstream [Integration API](https://github.com/Koimsurai/Arke/blob/main/docs/integration.md).

Privacy: queries, paths, hits and preview content are never logged, uploaded or synced. The Arke path, theme and preview toggle are stored on the local machine only.

## License

Plugin source code is available under the [MIT License](LICENSE). The plugin icon is original artwork. Front-end dependencies (Vue, marked, dompurify, pdfjs-dist, ...) are MIT-compatible and used under their own licenses.
