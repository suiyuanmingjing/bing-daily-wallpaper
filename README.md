# Bing Daily Wallpaper · 必应每日壁纸

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18.3%2B-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)

直接对接微软必应首页的每日壁纸归档接口，不经过第三方封装。仓库同时提供 **Python** 和 **Node.js** 两套代码：

- 一眼能看懂的**最小示例**，对应接口调用、URL 拼接和图片保存的完整流程；
- 可以直接使用的**命令行下载工具**，支持批量、UHD 优先与自动回退、JSON 输出、参数校验和单元测试。

> 说明：`HPImageArchive.aspx` 是必应首页自身使用的接口，不是微软对外承诺长期稳定的开放 API。本项目与 Microsoft / Bing 无关联。

## 特性

- 直接请求 `https://cn.bing.com/HPImageArchive.aspx`，不依赖第三方封装接口
- Python 3.10+（`requests`）与 Node.js 18.3+（内置 `fetch`，零依赖）双实现
- 支持 `idx`、`count`、`mkt`、`--uhd`、`--info`、`--json`、`--force` 等常用选项
- 开启 `--uhd` 后先尝试 4K，遇到 404、非图片响应、空内容或网络异常时自动回退到 `url` 字段
- 同名文件默认跳过，加 `--force` 才覆盖
- 两套工具输出字段基本一致的 JSON，方便接入脚本或自动化任务
- 47 个离线单元测试（Python 26 + JavaScript 21），并附带 GitHub Actions CI

## 目录结构

```text
.
├─ python/
│  ├─ basic.py              # 最简示例：下载今日 1920x1080 壁纸
│  ├─ bing_wallpaper.py     # 命令行工具 + 可复用的接口函数
│  ├─ requirements.txt
│  └─ test_bing_wallpaper.py
├─ javascript/
│  ├─ basic.mjs             # 最简示例（Node.js 内置 fetch）
│  ├─ bing.mjs              # 接口封装（零第三方依赖）
│  ├─ download.mjs          # 命令行工具
│  ├─ bing.test.mjs
│  └─ package.json
├─ .github/workflows/ci.yml
├─ .gitignore
├─ .gitattributes
├─ .editorconfig
└─ LICENSE
```

## 快速开始

以下命令默认在**仓库根目录**执行；Linux / macOS 如果没有 `python` 命令，请换成 `python3`。

### Python（3.10+）

```bash
pip install -r python/requirements.txt

# 查看今日壁纸信息，不下载
python python/bing_wallpaper.py --info

# 下载今日 1920x1080 壁纸到 wallpapers/
python python/bing_wallpaper.py

# 获取昨天的壁纸，优先 4K，失败自动回退
python python/bing_wallpaper.py --idx 1 --uhd

# 一次下载最近 4 天
python python/bing_wallpaper.py --count 4

# 机器可读输出
python python/bing_wallpaper.py --info --json
python python/bing_wallpaper.py --json
```

想先看最短的代码，可以运行 `python/basic.py`（在仓库根目录执行 `python python/basic.py`），它只保留最核心的请求与保存逻辑。

### Node.js（18.3+，无需 `npm install`）

```bash
cd javascript

# 查看今日壁纸信息，不下载
node download.mjs --info

# 下载今日 1920x1080 壁纸到 wallpapers/
node download.mjs

# 获取昨天的壁纸，优先 4K，失败自动回退
node download.mjs --idx 1 --uhd

# 一次下载最近 4 天
node download.mjs --count 4

# 机器可读输出
node download.mjs --info --json
node download.mjs --json
```

也可以用 npm 脚本：

```bash
cd javascript
npm start -- --uhd        # 等价于 node download.mjs --uhd
npm run basic             # 运行最简示例 basic.mjs
npm test                  # 运行单元测试
```

## 参数说明

Python 与 Node.js 两个命令行工具支持相同的选项：

| 参数 | 说明 | 默认值 |
| --- | --- | --- |
| `--idx N` | 偏移量：`0`=今天，`1`=昨天，最大 `7` | `0` |
| `-n, --count N` | 获取数量，`1`–`8` | `1` |
| `--mkt CODE` | 地区代码，如 `zh-CN`、`en-US`、`ja-JP` | `zh-CN` |
| `-o, --output DIR` | 保存目录 | `wallpapers` |
| `--uhd` | 优先尝试 `_UHD.jpg`，失败自动回退到 `url` 字段 | 关闭 |
| `--info` | 只显示图片信息，不下载 | 关闭 |
| `--json` | 以 JSON 输出（适合脚本调用） | 关闭 |
| `--timeout SEC` | 单次请求超时秒数 | `20` |
| `--force` | 同名文件已存在时强制覆盖 | 关闭 |
| `-h, --help` | 显示帮助 | — |

补充说明：

- 文件名为 `bing_<startdate>.jpg`，例如 `bing_20261224.jpg`。
- `--idx` 与 `--count` 相互独立：`--idx 7 --count 8` 是合法的，会从第 7 天前开始返回 8 张。
- 文件已存在时默认跳过（仍在 JSON 中标记 `"skipped": true`）；想用 UHD 覆盖已有 1080P 文件时加 `--force`。
- `--output` 传相对路径时，相对于**当前工作目录**，不是脚本所在目录。

## 输出示例

以下是一次实际运行的结果；壁纸内容每天更新，路径分隔符也会因系统而异。

```text
$ python python/bing_wallpaper.py --uhd
[1/1] 节日快乐！
  已保存：wallpapers/bing_20261224.jpg（3.59 MB）
```

开启 `--json` 后只向 stdout 输出 JSON，进度信息不会混入，方便被其他程序解析：

```json
[
  {
    "title": "节日快乐！",
    "startdate": "20261224",
    "copyright": "冬日里的驯鹿，拉普兰大区，芬兰 (© Oliver Borchert/Shutterstock)",
    "url": "https://cn.bing.com/th?id=OHR.LittleReindeer_ZH-CN2132257653_1920x1080.jpg&rf=LaDigue_1920x1080.jpg&pid=hp",
    "saved_to": "wallpapers/bing_20261224.jpg",
    "bytes": 336897,
    "skipped": false,
    "uhd_requested": false,
    "used_fallback": false
  }
]
```

下载模式下的 JSON 字段：

| 字段 | 含义 |
| --- | --- |
| `title` / `startdate` / `copyright` | 接口返回的标题、日期、版权说明 |
| `url` | 实际使用的图片地址；命中 UHD 时为 UHD 地址，否则为 `url` 字段拼接后的地址 |
| `saved_to` | 保存路径；下载失败时为 `null` |
| `bytes` | 文件字节数 |
| `skipped` | 是否因为文件已存在而跳过 |
| `uhd_requested` | 是否传入了 `--uhd` |
| `used_fallback` | 请求了 UHD 但最终回退到默认图片时为 `true` |
| `error` | 仅在失败记录中出现，描述失败原因 |

`--info --json` 则返回元数据数组，每项包含 `title`、`copyright`、`copyrightlink`、`startdate`、`enddate`、`url`、`uhd_url`。

## 作为库调用

### Python

在 `python/` 目录下运行，或把 `python/` 加入 `PYTHONPATH`：

```python
from bing_wallpaper import download_image, fetch_images

image = fetch_images(idx=0, count=1)[0]
result = download_image(image, prefer_uhd=True)

print(result.url)            # 实际下载地址
print(len(result.content))   # 图片字节数
print(result.used_fallback)  # 是否从 UHD 回退
```

### Node.js

在 `javascript/` 目录下保存为 `demo.mjs` 后执行 `node demo.mjs`：

```js
import { downloadImage, fetchImages } from "./bing.mjs";

const [image] = await fetchImages({ count: 1 });
const result = await downloadImage(image, { preferUhd: true });

console.log(result.url, result.buffer.length, result.usedFallback);
```

Python 与 Node.js 两个版本的 `fetchImages` / `downloadImage` 都支持注入自定义的 HTTP 函数（`http_get` / `fetchImpl`），单元测试正是通过这种方式完全离线运行的。

## 接口说明

### 请求地址

```text
https://cn.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=zh-CN
```

| 参数 | 说明 |
| --- | --- |
| `format` | 返回格式，使用 `js` 返回 JSON |
| `idx` | 偏移量：`0` 表示今天，`1` 表示昨天，以此类推 |
| `n` | 返回数量，最多 8 张 |
| `mkt` | 可选，地区代码，如 `zh-CN`、`en-US` |

关于边界的实测结果（写代码时的行为，接口以后可能变化）：

- `n=9` 或 `n=16` 时，接口仍然只返回 8 张；因此脚本把 `count` 限制在 1–8。
- `idx=8`、`idx=9`、`idx=15` 时，接口返回的结果与 `idx=7` 相同（被回退到第 7 天）；因此脚本把 `idx` 限制在 0–7，避免悄悄拿到重复数据。
- `idx=7&n=8` 可以正常拿到 8 张（最远到第 14 天前），所以 `idx` 与 `n` 各自独立校验，不要求 `idx + n <= 8`。

### 关键返回字段

| 字段 | 说明 |
| --- | --- |
| `url` | 图片相对路径，默认通常为 1920x1080 |
| `urlbase` | 图片基础路径，可用于拼接其他分辨率 |
| `title` | 图片标题 |
| `copyright` | 版权说明 |
| `copyrightlink` | 版权信息搜索链接 |
| `startdate` / `enddate` | 壁纸开始、结束日期，如 `20261224` |

### 图片地址拼接

`url` 和 `urlbase` 都是**相对路径**，必须拼上域名 `https://cn.bing.com`：

```text
默认：https://cn.bing.com + url
UHD ：https://cn.bing.com + urlbase + _UHD.jpg
```

常见后缀还有 `_1920x1080.jpg`、`_1366x768.jpg`、`_UHD.jpg`。`_UHD.jpg` 并不是每天都有，所以两个工具都把它当作“优先尝试”，失败后回退到 `url` 字段。

## 注意事项（踩坑记录）

1. **不要忘记拼接域名**：`url`、`urlbase` 都是相对路径，直接交给浏览器或下载器无法访问。
2. **下载图片时带上浏览器 User-Agent**：部分情况下不带 UA 可能被拒绝；本项目已统一设置常见浏览器 UA。
3. **UHD 不一定存在**：两个工具不仅处理 HTTP 404，还会把 5xx、`Content-Type` 不是 `image/*`、空内容以及请求异常视为失败并回退；全部候选都失败时返回非零退出码并输出原因。
4. **接口不是正式公开 API**：字段、参数上限和可用性都可能变化。生产环境建议加缓存、超时、重试和异常处理，并保留回退逻辑。
5. **注意版权说明**：返回数据里有 `copyright` 和 `copyrightlink`，展示时建议一并保留。必应壁纸通常仅适合作为桌面壁纸使用，商用前请自行确认授权。
6. **浏览器前端直接请求会被 CORS 拦截**：实测 `HPImageArchive.aspx` 的响应没有 `Access-Control-Allow-Origin`，在网页里用 `fetch` 跨域调用会被浏览器拦截（图片 CDN 本身允许跨域）。前端项目请通过自己的后端或 Node.js 服务转发，而不是在浏览器里直连接口。
7. **日期示例会过期**：README 中的标题、链接和图片内容来自 2026-12-24 的实际返回，仅用于展示格式。

## 测试

两套测试都完全离线，通过注入假的请求函数模拟接口与图片响应，不会访问真实网络，也不会下载文件到仓库。

```bash
# Python（在仓库根目录）
pip install -r python/requirements.txt
python -m unittest discover -s python -p "test_*.py" -v

# JavaScript
cd javascript
npm test
```

测试覆盖：参数校验、请求构造、URL 拼接、UHD 成功 / 404 / 非图片内容 / 空内容 / 请求异常回退、全部失败报错、文件跳过与 `--force` 覆盖、JSON 输出等。

CI 配置位于 `.github/workflows/ci.yml`，在 push 到 `main` 和 Pull Request 时运行：Python 3.10、3.13 与 Node.js 18、20、22。

## 免责声明

- 本项目主要面向学习与个人桌面壁纸下载场景，与 Microsoft、Bing 没有任何关联。
- 接口来自必应首页自身使用的图片归档服务，并非官方开放 API，本项目不对其长期稳定性作任何保证。
- 壁纸图片的版权归原作者及相应权利人所有，本项目不主张任何图片版权；代码许可证（MITNC-1.1）不改变壁纸图片本身的版权归属。

## License

本项目采用 [MIT + No Capture License (MITNC-1.1)](LICENSE)（`LicenseRef-MITNC-1.1`），版权人：bing-daily-wallpaper contributors。

- 完整条款以仓库根目录的 [LICENSE](LICENSE) 为准；许可证原文来自 [the-shop/mitnc v1.1](https://github.com/the-shop/mitnc/blob/v1.1/LICENSE)，仅替换了版权人一行。
- 这是 **source-available** 许可证，不是 OSI 认可的开源许可证，GitHub 会显示为 `Other`。
- 名称中的 `NC` 指 **No Capture**，不是 NonCommercial：对非 Excluded Party，商业使用、修改、分发和转售仍然允许；条款主要限制符合 LICENSE 第 2(a) 节定义的 Excluded Party（例如对公众限制研究能力、却对内部或特权群体开放前沿模型的 AI 实验室）。
- 源代码文件已按官方建议添加 `SPDX-License-Identifier: LicenseRef-MITNC-1.1` 与 TDM 权利保留声明；`javascript/package.json` 使用 `"license": "SEE LICENSE IN LICENSE"`。
