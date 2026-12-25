# SPDX-License-Identifier: LicenseRef-MITNC-1.1
# Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
"""bing_wallpaper.py 的单元测试（全部离线，不发真实网络请求）。"""

from __future__ import annotations

import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import requests

import bing_wallpaper as bw

SAMPLE_IMAGE = {
    "startdate": "20261224",
    "enddate": "20261225",
    "url": (
        "/th?id=OHR.LittleReindeer_ZH-CN2132257653_1920x1080.jpg"
        "&rf=LaDigue_1920x1080.jpg&pid=hp"
    ),
    "urlbase": "/th?id=OHR.LittleReindeer_ZH-CN2132257653",
    "copyright": "冬日里的驯鹿，拉普兰大区，芬兰 (© Oliver Borchert/Shutterstock)",
    "copyrightlink": "https://www.bing.com/search?q=christmas",
    "title": "节日快乐！",
}


class FakeResponse:
    """模拟 requests.Response 的最小实现。"""

    def __init__(
        self,
        status_code: int = 200,
        *,
        json_data: object = None,
        content: bytes = b"",
        content_type: str | None = "image/jpeg",
    ) -> None:
        self.status_code = status_code
        self._json_data = json_data
        self.content = content
        self.headers = {"Content-Type": content_type} if content_type is not None else {}

    def json(self) -> object:
        if self._json_data is None:
            raise ValueError("response is not JSON")
        return self._json_data


class FetchImagesTests(unittest.TestCase):
    def test_builds_expected_request_and_returns_images(self) -> None:
        calls: list[tuple[str, dict[str, object]]] = []

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append((url, kwargs))
            return FakeResponse(
                json_data={"images": [SAMPLE_IMAGE, {**SAMPLE_IMAGE, "startdate": "20261223"}]},
                content_type="application/json",
            )

        images = bw.fetch_images(idx=1, count=2, mkt="en-US", timeout=5, http_get=fake_get)

        self.assertEqual(len(images), 2)
        self.assertEqual(images[0]["title"], "节日快乐！")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][0], bw.API_URL)
        self.assertEqual(
            calls[0][1]["params"],
            {"format": "js", "idx": 1, "n": 2, "mkt": "en-US"},
        )
        self.assertEqual(calls[0][1]["headers"], bw.DEFAULT_HEADERS)
        self.assertEqual(calls[0][1]["timeout"], 5)

    def test_slices_result_to_requested_count(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            return FakeResponse(
                json_data={"images": [SAMPLE_IMAGE] * 4},
                content_type="application/json",
            )

        images = bw.fetch_images(count=2, http_get=fake_get)
        self.assertEqual(len(images), 2)

    def test_rejects_invalid_options_without_network_call(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            self.fail("参数非法时不应该发起请求")

        cases = [
            (-1, 1),
            (8, 1),
            (0, 0),
            (0, 9),
            (1.5, 1),
        ]
        for idx, count in cases:
            with self.subTest(idx=idx, count=count):
                with self.assertRaises(bw.BingWallpaperError):
                    bw.fetch_images(idx=idx, count=count, http_get=fake_get)

        for timeout in (0, -1, float("nan"), float("inf")):
            with self.subTest(timeout=timeout):
                with self.assertRaisesRegex(bw.BingWallpaperError, "timeout"):
                    bw.fetch_images(timeout=timeout, http_get=fake_get)
                with self.assertRaisesRegex(bw.BingWallpaperError, "timeout"):
                    bw.download_image(SAMPLE_IMAGE, timeout=timeout, http_get=fake_get)

    def test_allows_max_idx_with_multiple_images(self) -> None:
        # 实测 idx=7、n=8 可以取到第 7 天及更早的 8 张图片，两者互不冲突
        calls: list[tuple[str, dict[str, object]]] = []
        eight_images = [{**SAMPLE_IMAGE, "startdate": f"202612{24 - i}"} for i in range(8)]

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append((url, kwargs))
            return FakeResponse(json_data={"images": eight_images}, content_type="application/json")

        images = bw.fetch_images(idx=7, count=8, http_get=fake_get)

        self.assertEqual(len(images), 8)
        self.assertEqual(calls[0][1]["params"]["idx"], 7)
        self.assertEqual(calls[0][1]["params"]["n"], 8)

    def test_raises_on_http_error(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            return FakeResponse(status_code=503, content_type="text/html")

        with self.assertRaisesRegex(bw.BingWallpaperError, "HTTP 503"):
            bw.fetch_images(http_get=fake_get)

    def test_raises_on_network_error(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            raise requests.ConnectionError("connection reset")

        with self.assertRaisesRegex(bw.BingWallpaperError, "请求壁纸接口失败"):
            bw.fetch_images(http_get=fake_get)

    def test_raises_on_invalid_json(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            return FakeResponse(content=b"<html>error</html>", content_type="text/html")

        with self.assertRaisesRegex(bw.BingWallpaperError, "不是合法 JSON"):
            bw.fetch_images(http_get=fake_get)

    def test_raises_when_images_missing_or_empty(self) -> None:
        for payload in ({}, {"images": []}, {"images": "oops"}):
            with self.subTest(payload=payload):
                def fake_get(url: str, _payload: object = payload, **kwargs: object) -> FakeResponse:
                    return FakeResponse(json_data=_payload, content_type="application/json")

                with self.assertRaisesRegex(bw.BingWallpaperError, "没有 images"):
                    bw.fetch_images(http_get=fake_get)

    def test_raises_when_image_has_no_url(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            return FakeResponse(
                json_data={"images": [{"title": "no url"}]},
                content_type="application/json",
            )

        with self.assertRaisesRegex(bw.BingWallpaperError, "缺少 url"):
            bw.fetch_images(http_get=fake_get)


class UrlTests(unittest.TestCase):
    def test_builds_fallback_and_uhd_urls(self) -> None:
        self.assertEqual(bw.build_fallback_url(SAMPLE_IMAGE), f"{bw.BASE_URL}{SAMPLE_IMAGE['url']}")
        self.assertEqual(
            bw.build_uhd_url(SAMPLE_IMAGE),
            "https://cn.bing.com/th?id=OHR.LittleReindeer_ZH-CN2132257653_UHD.jpg",
        )

    def test_uhd_url_is_none_without_urlbase(self) -> None:
        self.assertIsNone(bw.build_uhd_url({**SAMPLE_IMAGE, "urlbase": ""}))
        self.assertIsNone(bw.build_uhd_url({"url": SAMPLE_IMAGE["url"]}))

    def test_to_absolute_url_keeps_absolute_urls(self) -> None:
        self.assertEqual(
            bw.to_absolute_url("https://example.com/a.jpg"),
            "https://example.com/a.jpg",
        )
        self.assertEqual(
            bw.to_absolute_url("th?id=abc"),
            "https://cn.bing.com/th?id=abc",
        )

    def test_output_filename(self) -> None:
        self.assertEqual(bw.output_filename(SAMPLE_IMAGE), "bing_20261224.jpg")
        self.assertEqual(bw.output_filename({"startdate": ""}, position=3), "bing_unknown_3.jpg")
        self.assertEqual(bw.output_filename({"startdate": "../2026-12-24"}), "bing_20261224.jpg")


class DownloadImageTests(unittest.TestCase):
    def test_uhd_success_does_not_request_fallback(self) -> None:
        calls: list[str] = []

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append(url)
            return FakeResponse(content=b"\xff\xd8uhd-bytes", content_type="image/jpeg")

        result = bw.download_image(SAMPLE_IMAGE, prefer_uhd=True, http_get=fake_get)

        self.assertEqual(result.content, b"\xff\xd8uhd-bytes")
        self.assertEqual(result.url, bw.build_uhd_url(SAMPLE_IMAGE))
        self.assertFalse(result.used_fallback)
        self.assertEqual(calls, [bw.build_uhd_url(SAMPLE_IMAGE)])

    def test_falls_back_when_uhd_returns_404(self) -> None:
        calls: list[str] = []

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append(url)
            if url.endswith("_UHD.jpg"):
                return FakeResponse(status_code=404, content=b"not found", content_type="text/html")
            return FakeResponse(content=b"fallback-bytes", content_type="image/jpeg")

        result = bw.download_image(SAMPLE_IMAGE, prefer_uhd=True, http_get=fake_get)

        self.assertEqual(result.content, b"fallback-bytes")
        self.assertEqual(result.url, bw.build_fallback_url(SAMPLE_IMAGE))
        self.assertTrue(result.used_fallback)
        self.assertEqual(calls, [bw.build_uhd_url(SAMPLE_IMAGE), bw.build_fallback_url(SAMPLE_IMAGE)])

    def test_falls_back_when_uhd_returns_non_image(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            if url.endswith("_UHD.jpg"):
                return FakeResponse(content=b"<html>blocked</html>", content_type="text/html")
            return FakeResponse(content=b"fallback-bytes", content_type="image/jpeg")

        result = bw.download_image(SAMPLE_IMAGE, prefer_uhd=True, http_get=fake_get)

        self.assertTrue(result.used_fallback)
        self.assertEqual(result.url, bw.build_fallback_url(SAMPLE_IMAGE))

    def test_without_uhd_flag_only_requests_fallback(self) -> None:
        calls: list[str] = []

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append(url)
            return FakeResponse(content=b"fallback-bytes", content_type="image/jpeg")

        result = bw.download_image(SAMPLE_IMAGE, prefer_uhd=False, http_get=fake_get)

        self.assertFalse(result.used_fallback)
        self.assertEqual(calls, [bw.build_fallback_url(SAMPLE_IMAGE)])

    def test_missing_urlbase_goes_straight_to_fallback(self) -> None:
        calls: list[str] = []

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append(url)
            return FakeResponse(content=b"fallback-bytes", content_type="image/jpeg")

        image = {**SAMPLE_IMAGE, "urlbase": ""}
        result = bw.download_image(image, prefer_uhd=True, http_get=fake_get)

        self.assertFalse(result.used_fallback)
        self.assertEqual(calls, [bw.build_fallback_url(image)])

    def test_falls_back_when_uhd_request_raises(self) -> None:
        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            if url.endswith("_UHD.jpg"):
                raise requests.Timeout("timed out")
            return FakeResponse(content=b"fallback-bytes", content_type="image/jpeg")

        result = bw.download_image(SAMPLE_IMAGE, prefer_uhd=True, http_get=fake_get)

        self.assertTrue(result.used_fallback)
        self.assertEqual(result.content, b"fallback-bytes")

    def test_raises_when_all_candidates_fail(self) -> None:
        calls: list[str] = []

        def fake_get(url: str, **kwargs: object) -> FakeResponse:
            calls.append(url)
            if url.endswith("_UHD.jpg"):
                return FakeResponse(status_code=404, content_type="text/html")
            return FakeResponse(status_code=500, content_type="text/html")

        with self.assertRaises(bw.BingWallpaperError) as ctx:
            bw.download_image(SAMPLE_IMAGE, prefer_uhd=True, http_get=fake_get)

        self.assertEqual(len(calls), 2)
        self.assertIn("HTTP 404", str(ctx.exception))
        self.assertIn("HTTP 500", str(ctx.exception))


class DescribeAndCliTests(unittest.TestCase):
    def test_describe_image(self) -> None:
        info = bw.describe_image(SAMPLE_IMAGE)
        self.assertEqual(info["title"], "节日快乐！")
        self.assertEqual(info["url"], bw.build_fallback_url(SAMPLE_IMAGE))
        self.assertEqual(info["uhd_url"], bw.build_uhd_url(SAMPLE_IMAGE))

    def test_info_json_output(self) -> None:
        out = io.StringIO()
        with patch.object(bw, "fetch_images", return_value=[SAMPLE_IMAGE]):
            with redirect_stdout(out):
                code = bw.main(["--info", "--json"])

        self.assertEqual(code, 0)
        payload = json.loads(out.getvalue())
        self.assertEqual(len(payload), 1)
        self.assertEqual(payload[0]["startdate"], "20261224")
        self.assertTrue(payload[0]["uhd_url"].endswith("_UHD.jpg"))

    def test_download_writes_file_and_prints_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out = io.StringIO()
            with patch.object(bw, "fetch_images", return_value=[SAMPLE_IMAGE]):
                with patch.object(
                    bw,
                    "download_image",
                    return_value=bw.DownloadResult(b"image-bytes", bw.build_fallback_url(SAMPLE_IMAGE), False),
                ):
                    with redirect_stdout(out):
                        code = bw.main(["--output", tmp, "--json"])

            self.assertEqual(code, 0)
            saved = Path(tmp) / "bing_20261224.jpg"
            self.assertEqual(saved.read_bytes(), b"image-bytes")

            payload = json.loads(out.getvalue())
            self.assertEqual(payload[0]["saved_to"], str(saved))
            self.assertEqual(payload[0]["bytes"], len(b"image-bytes"))
            self.assertFalse(payload[0]["skipped"])
            self.assertFalse(payload[0]["used_fallback"])

    def test_skips_existing_file_unless_force(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            saved = Path(tmp) / "bing_20261224.jpg"
            saved.write_bytes(b"old-bytes")
            out = io.StringIO()

            with patch.object(bw, "fetch_images", return_value=[SAMPLE_IMAGE]):
                with patch.object(bw, "download_image") as mocked_download:
                    with redirect_stdout(out):
                        code = bw.main(["--output", tmp])

            self.assertEqual(code, 0)
            mocked_download.assert_not_called()
            self.assertEqual(saved.read_bytes(), b"old-bytes")
            self.assertIn("已存在，跳过", out.getvalue())

            out = io.StringIO()
            with patch.object(bw, "fetch_images", return_value=[SAMPLE_IMAGE]):
                with patch.object(
                    bw,
                    "download_image",
                    return_value=bw.DownloadResult(b"new-bytes", bw.build_fallback_url(SAMPLE_IMAGE), False),
                ):
                    with redirect_stdout(out):
                        code = bw.main(["--output", tmp, "--force"])

            self.assertEqual(code, 0)
            self.assertEqual(saved.read_bytes(), b"new-bytes")

    def test_download_failure_returns_nonzero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            err = io.StringIO()
            with patch.object(bw, "fetch_images", return_value=[SAMPLE_IMAGE]):
                with patch.object(
                    bw,
                    "download_image",
                    side_effect=bw.BingWallpaperError("图片下载失败：模拟错误"),
                ):
                    with redirect_stderr(err):
                        code = bw.main(["--output", tmp])

            self.assertEqual(code, 1)
            self.assertFalse((Path(tmp) / "bing_20261224.jpg").exists())
            self.assertIn("下载失败", err.getvalue())

    def test_network_error_during_metadata_returns_nonzero(self) -> None:
        err = io.StringIO()
        with patch.object(bw, "fetch_images", side_effect=bw.BingWallpaperError("模拟网络错误")):
            with redirect_stderr(err):
                code = bw.main([])

        self.assertEqual(code, 1)
        self.assertIn("模拟网络错误", err.getvalue())


if __name__ == "__main__":
    unittest.main()
