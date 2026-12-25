// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import assert from "node:assert/strict";
import test from "node:test";

import {
  API_URL,
  BASE_URL,
  BingWallpaperError,
  DEFAULT_HEADERS,
  buildCandidates,
  describeImage,
  downloadImage,
  fetchImages,
  formatInfo,
  getFallbackUrl,
  getUhdUrl,
  outputFilename,
  toAbsoluteUrl,
} from "./bing.mjs";

const SAMPLE_IMAGE = {
  startdate: "20261224",
  enddate: "20261225",
  url:
    "/th?id=OHR.LittleReindeer_ZH-CN2132257653_1920x1080.jpg" +
    "&rf=LaDigue_1920x1080.jpg&pid=hp",
  urlbase: "/th?id=OHR.LittleReindeer_ZH-CN2132257653",
  copyright: "冬日里的驯鹿，拉普兰大区，芬兰 (© Oliver Borchert/Shutterstock)",
  copyrightlink: "https://www.bing.com/search?q=christmas",
  title: "节日快乐！",
};

const UHD_URL = "https://cn.bing.com/th?id=OHR.LittleReindeer_ZH-CN2132257653_UHD.jpg";
const FALLBACK_URL = `${BASE_URL}${SAMPLE_IMAGE.url}`;

/** 模拟 Response 的最小实现。 */
function fakeResponse({
  status = 200,
  jsonData,
  body = Buffer.alloc(0),
  contentType = "image/jpeg",
} = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name) {
        return name.toLowerCase() === "content-type" ? contentType : null;
      },
    },
    async json() {
      if (jsonData === undefined) {
        throw new SyntaxError("Unexpected token < in JSON");
      }
      return jsonData;
    },
    async arrayBuffer() {
      return Uint8Array.from(body).buffer;
    },
  };
}

test("fetchImages 构造正确请求并截取指定数量", async () => {
  const calls = [];
  const fetchImpl = async (input, init) => {
    calls.push({ input, init });
    return fakeResponse({
      jsonData: {
        images: [
          SAMPLE_IMAGE,
          { ...SAMPLE_IMAGE, startdate: "20261223" },
          { ...SAMPLE_IMAGE, startdate: "20261222" },
        ],
      },
      contentType: "application/json",
    });
  };

  const images = await fetchImages({
    idx: 1,
    count: 2,
    mkt: "en-US",
    timeout: 5,
    fetchImpl,
  });

  assert.equal(images.length, 2);
  assert.equal(images[0].title, "节日快乐！");
  assert.equal(calls.length, 1);

  const requested = new URL(String(calls[0].input));
  assert.equal(`${requested.origin}${requested.pathname}`, API_URL);
  assert.equal(requested.searchParams.get("format"), "js");
  assert.equal(requested.searchParams.get("idx"), "1");
  assert.equal(requested.searchParams.get("n"), "2");
  assert.equal(requested.searchParams.get("mkt"), "en-US");

  assert.deepEqual(calls[0].init.headers, DEFAULT_HEADERS);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test("fetchImages 在参数非法时直接报错且不发起请求", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return fakeResponse();
  };

  const cases = [
    [-1, 1],
    [8, 1],
    [0, 0],
    [0, 9],
    [1.5, 1],
  ];
  for (const [idx, count] of cases) {
    await assert.rejects(
      () => fetchImages({ idx, count, fetchImpl }),
      BingWallpaperError,
      `idx=${idx}, count=${count} 应当被拒绝`,
    );
  }
  assert.equal(called, false);
});

test("fetchImages 允许 idx=7 且 count=8 的边界组合", async () => {
  // 实测 idx=7、n=8 可以取到第 7 天及更早的 8 张图片，两者互不冲突
  const calls = [];
  const images = Array.from({ length: 8 }, (_, i) => ({
    ...SAMPLE_IMAGE,
    startdate: `202612${24 - i}`,
  }));
  const fetchImpl = async (input) => {
    calls.push(new URL(String(input)));
    return fakeResponse({ jsonData: { images }, contentType: "application/json" });
  };

  const result = await fetchImages({ idx: 7, count: 8, fetchImpl });

  assert.equal(result.length, 8);
  assert.equal(calls[0].searchParams.get("idx"), "7");
  assert.equal(calls[0].searchParams.get("n"), "8");
});

test("fetchImages 与 downloadImage 拒绝非法超时", async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return fakeResponse();
  };

  for (const timeout of [0, -1, NaN, Infinity]) {
    await assert.rejects(() => fetchImages({ timeout, fetchImpl }), /timeout/);
    await assert.rejects(
      () => downloadImage(SAMPLE_IMAGE, { timeout, fetchImpl }),
      /timeout/,
    );
  }
  assert.equal(called, false);
});

test("fetchImages 在接口返回非 2xx 时抛出错误", async () => {
  const fetchImpl = async () =>
    fakeResponse({ status: 503, contentType: "text/html", body: Buffer.from("unavailable") });

  await assert.rejects(() => fetchImages({ fetchImpl }), /壁纸接口返回 HTTP 503/);
});

test("fetchImages 在网络异常时抛出错误", async () => {
  const fetchImpl = async () => {
    throw new TypeError("fetch failed");
  };

  await assert.rejects(() => fetchImages({ fetchImpl }), /请求壁纸接口失败：fetch failed/);
});

test("fetchImages 在返回内容不是合法 JSON 时抛出错误", async () => {
  const fetchImpl = async () => fakeResponse({ contentType: "text/html" });

  await assert.rejects(() => fetchImages({ fetchImpl }), /不是合法 JSON/);
});

test("fetchImages 在缺少 images 时抛出错误", async () => {
  for (const jsonData of [{}, { images: [] }, { images: "oops" }, null]) {
    const fetchImpl = async () => fakeResponse({ jsonData, contentType: "application/json" });
    await assert.rejects(
      () => fetchImages({ fetchImpl }),
      /没有 images/,
      `payload=${JSON.stringify(jsonData)} 应当被拒绝`,
    );
  }
});

test("fetchImages 在图片缺少 url 时抛出错误", async () => {
  for (const badImage of [{ title: "no url" }, { url: "   " }, null]) {
    const fetchImpl = async () =>
      fakeResponse({ jsonData: { images: [badImage] }, contentType: "application/json" });
    await assert.rejects(() => fetchImages({ fetchImpl }), /缺少 url/);
  }
});

test("URL 构造：默认地址、UHD 地址与绝对地址", () => {
  assert.equal(getFallbackUrl(SAMPLE_IMAGE), FALLBACK_URL);
  assert.equal(getUhdUrl(SAMPLE_IMAGE), UHD_URL);
  assert.equal(getUhdUrl({ ...SAMPLE_IMAGE, urlbase: "" }), null);
  assert.equal(getUhdUrl({ url: SAMPLE_IMAGE.url }), null);
  assert.equal(toAbsoluteUrl("https://example.com/a.jpg"), "https://example.com/a.jpg");
  assert.equal(toAbsoluteUrl("th?id=abc"), "https://cn.bing.com/th?id=abc");
});

test("buildCandidates 按 UHD 优先、默认兜底的顺序生成候选", () => {
  assert.deepEqual(buildCandidates(SAMPLE_IMAGE, { preferUhd: true }), [
    { url: UHD_URL, kind: "uhd" },
    { url: FALLBACK_URL, kind: "fallback" },
  ]);
  assert.deepEqual(buildCandidates(SAMPLE_IMAGE), [{ url: FALLBACK_URL, kind: "fallback" }]);
  assert.deepEqual(
    buildCandidates({ ...SAMPLE_IMAGE, urlbase: "" }, { preferUhd: true }),
    [{ url: FALLBACK_URL, kind: "fallback" }],
  );
});

test("outputFilename 只保留日期数字并带默认名称", () => {
  assert.equal(outputFilename(SAMPLE_IMAGE), "bing_20261224.jpg");
  assert.equal(outputFilename({ startdate: "" }, 3), "bing_unknown_3.jpg");
  assert.equal(outputFilename({ startdate: "../2026-12-24" }), "bing_20261224.jpg");
});

test("describeImage 与 formatInfo 输出完整信息", () => {
  const info = describeImage(SAMPLE_IMAGE);
  assert.equal(info.title, "节日快乐！");
  assert.equal(info.url, FALLBACK_URL);
  assert.equal(info.uhd_url, UHD_URL);

  const text = formatInfo(SAMPLE_IMAGE);
  assert.match(text, /标题：节日快乐！/);
  assert.match(text, /1920x1080：https:\/\/cn\.bing\.com\/th\?id=/);
  assert.match(text, /UHD（可选）：https:\/\/cn\.bing\.com\/th\?id=OHR\.LittleReindeer_ZH-CN2132257653_UHD\.jpg/);
  assert.match(text, /版权链接：https:\/\/www\.bing\.com\/search\?q=christmas/);
});

test("downloadImage 优先 UHD 成功时不再请求默认地址", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return fakeResponse({ body: Buffer.from("uhd-bytes") });
  };

  const result = await downloadImage(SAMPLE_IMAGE, { preferUhd: true, fetchImpl });

  assert.deepEqual(result.buffer, Buffer.from("uhd-bytes"));
  assert.equal(result.url, UHD_URL);
  assert.equal(result.usedFallback, false);
  assert.deepEqual(calls.map((call) => call.url), [UHD_URL]);
  assert.deepEqual(calls[0].init.headers, DEFAULT_HEADERS);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test("downloadImage 在 UHD 返回 404 时回退到默认地址", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("_UHD.jpg")) {
      return fakeResponse({ status: 404, contentType: "text/html", body: Buffer.from("not found") });
    }
    return fakeResponse({ body: Buffer.from("fallback-bytes") });
  };

  const result = await downloadImage(SAMPLE_IMAGE, { preferUhd: true, fetchImpl });

  assert.deepEqual(result.buffer, Buffer.from("fallback-bytes"));
  assert.equal(result.url, FALLBACK_URL);
  assert.equal(result.usedFallback, true);
  assert.deepEqual(calls, [UHD_URL, FALLBACK_URL]);
});

test("downloadImage 在 UHD 返回 200 但不是图片时回退", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("_UHD.jpg")) {
      return fakeResponse({
        status: 200,
        contentType: "text/html",
        body: Buffer.from("<html>blocked</html>"),
      });
    }
    return fakeResponse({ body: Buffer.from("fallback-bytes") });
  };

  const result = await downloadImage(SAMPLE_IMAGE, { preferUhd: true, fetchImpl });

  assert.equal(result.usedFallback, true);
  assert.equal(result.url, FALLBACK_URL);
  assert.deepEqual(calls, [UHD_URL, FALLBACK_URL]);
});

test("downloadImage 在 UHD 返回空内容时回退", async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith("_UHD.jpg")) {
      return fakeResponse({ body: Buffer.alloc(0) });
    }
    return fakeResponse({ body: Buffer.from("fallback-bytes") });
  };

  const result = await downloadImage(SAMPLE_IMAGE, { preferUhd: true, fetchImpl });

  assert.equal(result.usedFallback, true);
  assert.deepEqual(result.buffer, Buffer.from("fallback-bytes"));
});

test("downloadImage 在 UHD 请求抛异常时回退", async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith("_UHD.jpg")) {
      throw new TypeError("network down");
    }
    return fakeResponse({ body: Buffer.from("fallback-bytes") });
  };

  const result = await downloadImage(SAMPLE_IMAGE, { preferUhd: true, fetchImpl });

  assert.equal(result.usedFallback, true);
  assert.deepEqual(result.buffer, Buffer.from("fallback-bytes"));
});

test("downloadImage 缺少 urlbase 时直接使用默认地址", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return fakeResponse({ body: Buffer.from("fallback-bytes") });
  };
  const image = { ...SAMPLE_IMAGE, urlbase: "" };

  const result = await downloadImage(image, { preferUhd: true, fetchImpl });

  assert.equal(result.usedFallback, false);
  assert.equal(result.url, FALLBACK_URL);
  assert.deepEqual(calls, [FALLBACK_URL]);
});

test("downloadImage 未开启 --uhd 时只请求默认地址", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return fakeResponse({ body: Buffer.from("fallback-bytes") });
  };

  const result = await downloadImage(SAMPLE_IMAGE, { fetchImpl });

  assert.equal(result.usedFallback, false);
  assert.equal(result.url, FALLBACK_URL);
  assert.deepEqual(calls, [FALLBACK_URL]);
});

test("downloadImage 在所有候选地址都失败时抛出详细错误", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("_UHD.jpg")) {
      return fakeResponse({ status: 404, contentType: "text/html" });
    }
    return fakeResponse({ status: 500, contentType: "text/html" });
  };

  await assert.rejects(
    () => downloadImage(SAMPLE_IMAGE, { preferUhd: true, fetchImpl }),
    (error) => {
      assert.ok(error instanceof BingWallpaperError);
      assert.match(error.message, /HTTP 404/);
      assert.match(error.message, /HTTP 500/);
      return true;
    },
  );
  assert.deepEqual(calls, [UHD_URL, FALLBACK_URL]);
});
