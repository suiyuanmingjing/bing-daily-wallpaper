// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
/**
 * 最简示例：获取必应今日壁纸并下载 1920x1080 图片。
 *
 * 需要 Node.js 18.3+（内置 fetch），无需安装任何依赖。
 * 运行（在 javascript 目录）：
 *   node basic.mjs
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const API_URL = "https://cn.bing.com/HPImageArchive.aspx";
const BASE_URL = "https://cn.bing.com";
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/120.0.0.0 Safari/537.36",
};

const params = new URLSearchParams({
  format: "js",
  idx: "0",
  n: "1",
  mkt: "zh-CN",
});

const apiResp = await fetch(`${API_URL}?${params}`, { headers: HEADERS });
if (!apiResp.ok) {
  throw new Error(`壁纸接口返回 HTTP ${apiResp.status}`);
}

const data = await apiResp.json();
const image = data.images[0];

// url 是相对路径，必须拼上必应域名才能访问
const imageUrl = BASE_URL + image.url;

console.log("标题：", image.title ?? "");
console.log("版权：", image.copyright ?? "");
console.log("图片地址：", imageUrl);

const imgResp = await fetch(imageUrl, { headers: HEADERS });
if (!imgResp.ok) {
  throw new Error(`图片下载返回 HTTP ${imgResp.status}`);
}
const buffer = Buffer.from(await imgResp.arrayBuffer());

const outputDir = "wallpapers";
await mkdir(outputDir, { recursive: true });
const filename = join(outputDir, `bing_${image.startdate}.jpg`);
await writeFile(filename, buffer);

console.log("已保存：", filename);
