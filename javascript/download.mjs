#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
/**
 * 必应每日壁纸下载器（Node.js 18.3+，零第三方依赖）。
 *
 * 用法示例（在 javascript 目录）：
 *   node download.mjs
 *   node download.mjs --idx 1 --uhd
 *   node download.mjs --count 4 --output wallpapers
 *   node download.mjs --info --json
 */

import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  BingWallpaperError,
  describeImage,
  downloadImage,
  fetchImages,
  formatInfo,
  formatSize,
  getFallbackUrl,
  outputFilename,
} from "./bing.mjs";

const HELP = `必应每日壁纸下载器（Node.js 版）

用法：
  node download.mjs [选项]

选项：
  --idx <N>          偏移量：0=今天，1=昨天，最大 7（默认 0）
  -n, --count <N>    获取数量，1-8（默认 1）
  --mkt <CODE>       地区代码，如 zh-CN、en-US（默认 zh-CN）
  -o, --output <DIR> 保存目录（默认 wallpapers）
  --uhd              优先下载 UHD，失败时自动回退到默认图片
  --info             只显示图片信息，不下载
  --json             以 JSON 格式输出（适合脚本调用）
  --timeout <SEC>    单次请求超时秒数（默认 20）
  --force            同名文件已存在时强制覆盖
  -h, --help         显示本帮助

示例：
  node download.mjs
  node download.mjs --idx 1 --uhd
  node download.mjs --count 4 --output wallpapers
  node download.mjs --info --json`;

function parseNumber(value, name, { integer = false } = {}) {
  const parsed = Number(value);
  if (value === "" || !Number.isFinite(parsed) || (integer && !Number.isInteger(parsed))) {
    throw new BingWallpaperError(`${name} 必须是${integer ? "整数" : "数字"}`);
  }
  return parsed;
}

async function fileSizeIfExists(path) {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : null;
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        idx: { type: "string", default: "0" },
        count: { type: "string", short: "n", default: "1" },
        mkt: { type: "string", default: "zh-CN" },
        output: { type: "string", short: "o", default: "wallpapers" },
        uhd: { type: "boolean", default: false },
        info: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        timeout: { type: "string", default: "20" },
        force: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    console.error(`参数错误：${errorMessage(error)}`);
    console.error("使用 --help 查看用法。");
    return 1;
  }

  if (values.help) {
    console.log(HELP);
    return 0;
  }

  let idx;
  let count;
  let timeout;
  try {
    idx = parseNumber(values.idx, "--idx", { integer: true });
    count = parseNumber(values.count, "--count", { integer: true });
    timeout = parseNumber(values.timeout, "--timeout");
  } catch (error) {
    console.error(`参数错误：${errorMessage(error)}`);
    return 1;
  }

  const { uhd, info, json, force } = values;
  const outputDir = values.output;
  if (!outputDir) {
    console.error("参数错误：--output 不能为空");
    return 1;
  }

  let images;
  try {
    images = await fetchImages({ idx, count, mkt: values.mkt, timeout });
  } catch (error) {
    console.error(`错误：${errorMessage(error)}`);
    return 1;
  }

  if (info) {
    if (json) {
      console.log(JSON.stringify(images.map(describeImage), null, 2));
    } else {
      console.log(images.map(formatInfo).join("\n\n"));
    }
    return 0;
  }

  const records = [];
  let exitCode = 0;
  const total = images.length;

  for (const [index, image] of images.entries()) {
    const position = index + 1;
    const outputPath = join(outputDir, outputFilename(image, position));
    const baseRecord = {
      title: image.title ?? "",
      startdate: image.startdate ?? "",
      copyright: image.copyright ?? "",
    };

    let existingSize = null;
    try {
      existingSize = await fileSizeIfExists(outputPath);
    } catch (error) {
      // 读取文件状态失败时继续尝试下载，写入阶段会给出更明确的错误
      existingSize = null;
    }

    if (existingSize !== null && !force) {
      records.push({
        ...baseRecord,
        url: getFallbackUrl(image),
        saved_to: outputPath,
        bytes: existingSize,
        skipped: true,
        uhd_requested: uhd,
        used_fallback: false,
      });
      if (!json) {
        console.log(`[${position}/${total}] 已存在，跳过：${outputPath}（使用 --force 可覆盖）`);
      }
      continue;
    }

    try {
      const result = await downloadImage(image, { preferUhd: uhd, timeout });
      await mkdir(outputDir, { recursive: true });
      await writeFile(outputPath, result.buffer);

      records.push({
        ...baseRecord,
        url: result.url,
        saved_to: outputPath,
        bytes: result.buffer.length,
        skipped: false,
        uhd_requested: uhd,
        used_fallback: result.usedFallback,
      });

      if (!json) {
        console.log(`[${position}/${total}] ${image.title || "（无标题）"}`);
        if (result.usedFallback) {
          console.log("  UHD 不可用，已回退到默认 1920x1080 图片。");
        }
        console.log(`  已保存：${outputPath}（${formatSize(result.buffer.length)}）`);
      }
    } catch (error) {
      exitCode = 1;
      const message = errorMessage(error);
      records.push({
        ...baseRecord,
        url: getFallbackUrl(image),
        saved_to: null,
        error: message,
      });
      if (!json) {
        console.error(`[${position}/${total}] 下载失败：${message}`);
      }
    }
  }

  if (json) {
    console.log(JSON.stringify(records, null, 2));
  }
  return exitCode;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`未预期的错误：${errorMessage(error)}`);
    process.exitCode = 1;
  });
