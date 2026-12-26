# Arke Search for uTools

[简体中文](./README.md)

Use Arke in uTools to find, open, reveal, copy and preview files and folders. You can also switch a Windows file dialog to a folder open in Arke.

## Features

- **Search** (`Arke 搜索` / `as`) lists results in Arke's default order. The footer shows how many results have loaded and the total when known. Scroll to the bottom to load more.
- **Folder search** covers the chosen folder and its subfolders. Start from the active Explorer or Arke window, a selected folder, a folder result, or a typed path.
- **Advanced filters** cover files and folders, type, extension, size and modification date. Save a query from the filter panel and use its sidebar bookmark to restore the terms, filters and folder. Right-click to manage bookmarks or customize built-in categories.
- **Preview** (off by default): text and code, Markdown render/source toggle, paginated PDF, static images, media playback and archive listings
- **Directory switch** (entry `Arke 切换目录` / `切换 Arke 目录`): lists folders open in Arke's windows, tabs and panes, and jumps the original Windows Open/Save As dialog to the chosen folder

## Install

**Recommended**: install **Arke-search** from the [uTools plugin marketplace](https://www.u-tools.cn).

Use Windows 10 or 11 with Arke running and its first index complete. Basic search requires Arke 0.12.0 or later. **Folder search, in-folder content search and the file/folder selector require Arke 0.15.0 or later.** The plugin does not start Arke or change its settings.

## Usage

| Action        | Keys         | Behavior                                            |
| ------------- | ------------ | --------------------------------------------------- |
| Select result | ↑ / ↓        | Keep the current selection visible                  |
| Open          | Enter        | Open the file or folder with the system default app |
| File manager  | Ctrl+Enter   | Open the containing folder or the selected folder   |
| Copy path     | Ctrl+Shift+C | Copy selected paths, one per line                   |
| Copy file     | Ctrl+C       | Put the file or folder on the system clipboard      |
| Back          | Alt+←        | Return to the previous search scope                 |
| Refresh       | F5           | Recheck the typed path and refresh the search       |

These shortcuts work when the results list has focus. Arke queries support `报告*`, `ext:pdf;docx`, `size:>10mb` and `dm:7d`. Use `content:` only within a folder.

Try `D:\Work report`, `"D:\My Projects" ext:ts` or `D: report` to search a folder or drive. Clear the keywords to list results in the current folder. Remove the path prefix or click the folder icon in the sidebar to leave that scope.

## Build

```bash
npm ci
npm run check   # typecheck, lint, check formatting, test and build into dist/
```

Load `dist/plugin.json` in the uTools developer tools. The build includes a readable CommonJS preload and excludes tests, source maps and native binaries.

## Relationship with Arke

The plugin runs `arke.exe --api -` to send JSON v1 `search` and `state` commands through Arke's public [Integration API](https://github.com/Koimsurai/Arke/blob/main/docs/integration.md). This repository does not include Arke source code. The plugin leaves Arke's index unchanged.

The Arke path, theme, preview toggle, sidebar width, category settings and saved filters (including terms, folder and file kind) stay in the plugin’s local uTools data directory. The plugin keeps no search history and never logs, uploads or syncs queries, paths, results or previews.

On upgrade, the plugin migrates readable preferences. It cannot recover data already cleared from the old storage. Failed saves display an error.

## License

Plugin source code is available under the [MIT License](LICENSE). The plugin icon is original artwork. Front-end dependencies (Vue, marked, dompurify, pdfjs-dist, ...) are MIT-compatible and used under their own licenses.
