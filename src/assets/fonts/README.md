# PDF 导出内置字体

导出 PDF 时 pdfmake 需要注册字体，不能依赖系统字体（换电脑 / 离线要一致）。本目录是随包的开源字体子集：

| 文件 | 来源 | 许可 | 子集范围 |
|---|---|---|---|
| `NotoSansSC-Regular.ttf` | Google Fonts · Noto Sans SC（wght 400） | SIL Open Font License 1.1 | ASCII + 常用标点/符号 + GB2312 6763 汉字 |
| `NotoSansSC-Bold.ttf` | Google Fonts · Noto Sans SC（wght 700） | SIL Open Font License 1.1 | 同上 |
| `JetBrainsMono-Regular.ttf` | Google Fonts · JetBrains Mono（wght 400） | SIL Open Font License 1.1 | 全量（约 110KB），只用于代码块 ASCII 部分 |

子集由 `scripts/subset-fonts.sh` 用 `pyftsubset`（fonttools）生成；这三个文件只在点「导出 PDF」时通过 `fetch` 动态加载，不进首屏。
