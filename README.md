# Page Image Zipper

在 Chrome 浏览器中安装后，可以预览、筛选并一键打包下载当前页面的图片文件。

## 功能

- 采集 `<img>`、`srcset`、`<picture>` 和 CSS 背景图片
- 展示图片类型、尺寸和文件大小
- 全选、全不选、反选、按图片类型批量选择
- 文件命名支持序号、原文件名、日期_序号
- 可选按文件类型拆成多个 ZIP
- 可选在 ZIP 中导出图片 URL 清单
- 可转换为 WebP 后导出
- 右键菜单直接下载单张图片
- 导出设置通过 `chrome.storage.sync` 持久化

## 安装

1. 打开 `chrome://extensions`
2. 开启“开发者模式”
3. 点击“加载已解压的扩展程序”
4. 选择本目录

## 说明

- 图片大小的读取依赖服务器响应头，部分站点可能显示“大小未知”
- 动态 GIF 转 WebP 后会变成静态图
- SVG、ICO 等格式转换失败时会自动保留原格式

<img width="392" height="751" alt="imgdownload" src="https://github.com/user-attachments/assets/d66ffce6-7419-4c07-8a3e-a317954ca8b8" />
