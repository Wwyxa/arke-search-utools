# Arke Search for uTools

在 uTools 中搜索 Arke 已建立索引的文件和文件夹。

[English](./README.en.md)

A [uTools](https://www.u-tools.cn) plugin for [Arke](https://github.com/Koimsurai/Arke): type a file name or a filter such as `ext:pdf dm:7d`, then open, reveal or copy the selected item from the results. A separate entry switches a Windows Open/Save As dialog to folders you have opened in Arke.

## 功能

- **搜索**（入口 `Arke 搜索` / `as`）：输入即搜，按 Arke 默认顺序展示文件和文件夹；支持打开、在默认文件管理器中定位、复制完整路径和复制文件
- **高级筛选**：类型、扩展名、大小、修改时间等条件，手写语法与筛选控件共用同一条查询文本
- **文件预览**（默认关闭）：文本与代码、Markdown 渲染/源码切换、PDF 分页、静态图片、音视频播放和压缩包目录
- **切换目录**（入口 `Arke 切换目录` / `切换 Arke 目录`）：读取 Arke 各窗口、标签页和分栏打开的文件夹，把原 Windows 文件打开/另存为对话框切到目标目录

## 安装

1. 下载发布包并解压，得到 `dist` 文件夹
2. 打开 uTools 开发者工具，加载该文件夹中的 `plugin.json`；或通过"本地插件"导入发布包
3. 输入 `as` 或 `Arke 搜索` 进入插件，首次进入会自动查找本机 Arke

使用前提：Windows 10 / 11，本机安装并运行 **Arke 0.12.0 或更高版本**，已完成首次索引。插件不自动启动 Arke，也不修改 Arke 的设置。

## 使用

| 操作       | 按键         | 行为                             |
| ---------- | ------------ | -------------------------------- |
| 选择结果   | ↑ / ↓        | 保持当前选中项可见               |
| 打开       | Enter        | 使用系统默认方式打开文件或文件夹 |
| 文件管理器 | Ctrl+Enter   | 文件打开所在目录，文件夹打开自身 |
| 复制路径   | Ctrl+Shift+C | 复制当前项的完整路径             |
| 复制文件   | Ctrl+C       | 将文件或文件夹交给系统剪贴板     |

查询语法遵循 Arke 的搜索说明，例如 `报告*`、`ext:pdf;docx`、`size:>10mb`、`dm:7d`；`content:` 内容查询在当前接口下不可用，插件会明确提示。

## 从源码构建

```bash
npm ci
npm run check   # 类型检查、静态检查、格式检查、测试与构建
npm run build   # 生成 dist/
```

然后在 uTools 开发者工具中加载 `dist/plugin.json`。构建产物只包含运行所需文件，preload 为明文 CommonJS，不夹带测试、源码映射或原生二进制。

## 与 Arke 的关系

插件只通过 Arke 公开的集成 API 与 Arke 通信：`arke.exe --api -` 命令行通道，JSON v1 的 `search` 与 `state` 命令。本仓库不包含 Arke 源码，不启动也不修改 Arke 的常驻进程和索引，接口契约以上游的 [Integration API](https://github.com/Koimsurai/Arke/blob/main/docs/integration.md) 为准。

隐私：搜索关键词、路径、命中结果和预览内容不写入日志，不上传或同步到任何服务。程序路径、主题和预览开关仅保存在本机。

## 许可

插件源码以 [MIT](LICENSE) 许可提供。插件图标为原创。界面依赖（Vue、marked、dompurify、pdfjs-dist 等）均为 MIT 兼容许可证，文档与代码按其各自许可使用。
