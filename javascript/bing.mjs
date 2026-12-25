// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
/**
 * 必应每日壁纸接口封装（Node.js 18.3+，零第三方依赖）。
 *
 * 直接对接必应首页使用的图片归档接口，提供：
 * - fetchImages：获取壁纸元数据
 * - downloadImage：下载图片，支持 UHD 优先与自动回退
 */

export const API_URL = "https://cn.bing.com/HPImageArchive.aspx";
export const BASE_URL = "https://cn.bing.com";
export const MAX_IMAGES = 8;
export const DEFAULT_HEADERS = Object.freeze({
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/120.0.0.0 Safari/537.36",
});

export class BingWallpaperError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "BingWallpaperError";
  }
}

function errorDetail(error) {
  return error instanceof Error ? error.message || error.name : String(error);
}

function validateTimeout(timeout) {
  if (typeof timeout !== "number" || !Number.isFinite(timeout) || timeout <= 0) {
    throw new BingWallpaperError("timeout 必须是大于 0 的数字（单位：秒）");
  }
}

/**
 * 校验偏移量与数量。
 * 实测接口会把大于 7 的 idx 回退到 7，所以这里直接限制在 0-7，
 * 避免拿到重复数据；count 的上限为 8。两者可以独立取值。
 */
export function validateOptions(idx = 0, count = 1) {
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_IMAGES) {
    throw new BingWallpaperError(`idx 必须是 0 到 ${MAX_IMAGES - 1} 之间的整数`);
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_IMAGES) {
    throw new BingWallpaperError(`count 必须是 1 到 ${MAX_IMAGES} 之间的整数`);
  }
}

/** 把接口返回的相对路径拼成完整地址。 */
export function toAbsoluteUrl(path, baseUrl = BASE_URL) {
  const value = String(path ?? "").trim();
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  return `${baseUrl}/${value.replace(/^\/+/, "")}`;
}

/** 使用 url 字段构造默认图片地址（通常为 1920x1080）。 */
export function getFallbackUrl(image) {
  const rawUrl = typeof image?.url === "string" ? image.url.trim() : "";
  if (!rawUrl) {
    throw new BingWallpaperError("图片数据缺少 url 字段");
  }
  return toAbsoluteUrl(rawUrl);
}

/** 使用 urlbase 字段构造 UHD 图片地址；缺少 urlbase 时返回 null。 */
export function getUhdUrl(image) {
  const urlbase = typeof image?.urlbase === "string" ? image.urlbase.trim() : "";
  if (!urlbase) {
    return null;
  }
  return toAbsoluteUrl(`${urlbase}_UHD.jpg`);
}

/** 按优先级生成候选地址：UHD（可选）在前，默认图片在后。 */
export function buildCandidates(image, { preferUhd = false } = {}) {
  const candidates = [];
  if (preferUhd) {
    const uhdUrl = getUhdUrl(image);
    if (uhdUrl) {
      candidates.push({ url: uhdUrl, kind: "uhd" });
    }
  }
  candidates.push({ url: getFallbackUrl(image), kind: "fallback" });
  return candidates;
}

/**
 * 调用壁纸归档接口，返回 images 列表（最多 count 条）。
 * @param {object} [options]
 * @param {number} [options.idx=0] 偏移量：0=今天，1=昨天
 * @param {number} [options.count=1] 获取数量，1-8
 * @param {string} [options.mkt="zh-CN"] 地区代码
 * @param {number} [options.timeout=20] 超时秒数
 * @param {typeof fetch} [options.fetchImpl] 可注入的 fetch（便于测试）
 */
export async function fetchImages({
  idx = 0,
  count = 1,
  mkt = "zh-CN",
  timeout = 20,
  fetchImpl = fetch,
} = {}) {
  validateOptions(idx, count);
  validateTimeout(timeout);

  const url = new URL(API_URL);
  url.search = new URLSearchParams({
    format: "js",
    idx: String(idx),
    n: String(count),
    mkt,
  }).toString();

  let response;
  try {
    response = await fetchImpl(url, {
      headers: DEFAULT_HEADERS,
      signal: AbortSignal.timeout(timeout * 1000),
    });
  } catch (error) {
    throw new BingWallpaperError(`请求壁纸接口失败：${errorDetail(error)}`, { cause: error });
  }

  if (!response.ok) {
    throw new BingWallpaperError(`壁纸接口返回 HTTP ${response.status}`);
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new BingWallpaperError("壁纸接口返回的内容不是合法 JSON", { cause: error });
  }

  const images = data && typeof data === "object" ? data.images : undefined;
  if (!Array.isArray(images) || images.length === 0) {
    throw new BingWallpaperError("壁纸接口返回的数据中没有 images");
  }

  const result = images.slice(0, count);
  for (const image of result) {
    if (!image || typeof image !== "object" || typeof image.url !== "string" || !image.url.trim()) {
      throw new BingWallpaperError("壁纸接口返回的图片数据缺少 url 字段");
    }
  }
  return result;
}

/**
 * 下载图片。开启 preferUhd 时先尝试 UHD，失败则回退到 url 字段。
 * @param {object} image 接口返回的单张图片对象
 * @param {object} [options]
 * @param {boolean} [options.preferUhd=false] 是否优先尝试 UHD
 * @param {number} [options.timeout=20] 超时秒数
 * @param {typeof fetch} [options.fetchImpl] 可注入的 fetch（便于测试）
 * @returns {Promise<{buffer: Buffer, url: string, usedFallback: boolean}>}
 */
export async function downloadImage(
  image,
  { preferUhd = false, timeout = 20, fetchImpl = fetch } = {},
) {
  validateTimeout(timeout);
  const candidates = buildCandidates(image, { preferUhd });
  const triedUhd = candidates[0]?.kind === "uhd";
  const errors = [];

  for (const candidate of candidates) {
    let response;
    try {
      response = await fetchImpl(candidate.url, {
        headers: DEFAULT_HEADERS,
        signal: AbortSignal.timeout(timeout * 1000),
      });
    } catch (error) {
      errors.push(`${candidate.url}（${errorDetail(error)}）`);
      continue;
    }

    const contentType = (response.headers?.get("content-type") ?? "").toLowerCase();
    if (response.ok && contentType.startsWith("image/")) {
      let buffer;
      try {
        buffer = Buffer.from(await response.arrayBuffer());
      } catch (error) {
        errors.push(`${candidate.url}（读取图片内容失败：${errorDetail(error)}）`);
        continue;
      }
      if (buffer.length > 0) {
        return {
          buffer,
          url: candidate.url,
          usedFallback: triedUhd && candidate.kind !== "uhd",
        };
      }
      errors.push(`${candidate.url}（返回了空内容）`);
      continue;
    }

    errors.push(
      `${candidate.url}（HTTP ${response.status}，Content-Type: ${contentType || "无"}）`,
    );
  }

  throw new BingWallpaperError(`图片下载失败：${errors.join("；")}`);
}

/** 把接口字段整理成结构化的图片信息。 */
export function describeImage(image) {
  return {
    title: image.title ?? "",
    copyright: image.copyright ?? "",
    copyrightlink: image.copyrightlink ?? "",
    startdate: image.startdate ?? "",
    enddate: image.enddate ?? "",
    url: getFallbackUrl(image),
    uhd_url: getUhdUrl(image),
  };
}

/** 生成便于终端阅读的图片信息。 */
export function formatInfo(image) {
  const info = describeImage(image);
  const lines = [
    `标题：${info.title || "（无标题）"}`,
    `日期：${info.startdate || "未知"}`,
    `版权：${info.copyright || "（无版权信息）"}`,
    `1920x1080：${info.url}`,
  ];
  if (info.uhd_url) {
    lines.push(`UHD（可选）：${info.uhd_url}`);
  }
  if (info.copyrightlink) {
    lines.push(`版权链接：${info.copyrightlink}`);
  }
  return lines.join("\n");
}

/** 根据 startdate 生成文件名，如 bing_20261224.jpg。 */
export function outputFilename(image, position = 1) {
  const digits = String(image?.startdate ?? "").replace(/\D/g, "");
  return `bing_${digits || `unknown_${position}`}.jpg`;
}

/** 把字节数格式化为易读文本。 */
export function formatSize(numBytes) {
  if (numBytes >= 1024 * 1024) {
    return `${(numBytes / 1024 / 1024).toFixed(2)} MB`;
  }
  return `${(numBytes / 1024).toFixed(1)} KB`;
}
