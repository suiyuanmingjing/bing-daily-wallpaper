#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-MITNC-1.1
# Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
"""必应每日壁纸下载器（Python 版）。

直接对接必应首页使用的图片归档接口，支持查看信息、批量下载、
优先尝试 UHD 并在失败时自动回退到默认 1920x1080 图片。

示例：
    python python/bing_wallpaper.py
    python python/bing_wallpaper.py --idx 1 --uhd
    python python/bing_wallpaper.py --count 4 --output wallpapers
    python python/bing_wallpaper.py --info --json
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Sequence

import requests

API_URL = "https://cn.bing.com/HPImageArchive.aspx"
BASE_URL = "https://cn.bing.com"
MAX_IMAGES = 8
DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    )
}


class BingWallpaperError(RuntimeError):
    """必应壁纸接口或图片下载失败。"""


@dataclass(frozen=True)
class DownloadResult:
    """一次图片下载的结果。"""

    content: bytes
    url: str
    used_fallback: bool


def _error_detail(exc: Exception) -> str:
    return str(exc) or exc.__class__.__name__


def validate_options(idx: int, count: int) -> None:
    """校验偏移量与数量。

    实测接口会把大于 7 的 idx 回退到 7，所以这里直接限制在 0-7，
    避免拿到重复数据；count 的上限为 8。两者可以独立取值。
    """
    if isinstance(idx, bool) or not isinstance(idx, int) or not 0 <= idx < MAX_IMAGES:
        raise BingWallpaperError(f"idx 必须是 0 到 {MAX_IMAGES - 1} 之间的整数")
    if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= MAX_IMAGES:
        raise BingWallpaperError(f"count 必须是 1 到 {MAX_IMAGES} 之间的整数")


def validate_timeout(timeout: float) -> None:
    """校验超时时间，拒绝 0、负数、NaN 和无穷大。"""
    if not math.isfinite(timeout) or timeout <= 0:
        raise BingWallpaperError("timeout 必须是大于 0 的数字（单位：秒）")


def fetch_images(
    idx: int = 0,
    count: int = 1,
    mkt: str = "zh-CN",
    timeout: float = 20.0,
    http_get: Callable[..., Any] = requests.get,
) -> list[dict[str, Any]]:
    """调用壁纸归档接口，返回 images 列表（最多 count 条）。"""
    validate_options(idx, count)
    validate_timeout(timeout)
    params = {"format": "js", "idx": idx, "n": count, "mkt": mkt}

    try:
        resp = http_get(API_URL, params=params, headers=DEFAULT_HEADERS, timeout=timeout)
    except requests.RequestException as exc:
        raise BingWallpaperError(f"请求壁纸接口失败：{_error_detail(exc)}") from exc

    if resp.status_code != 200:
        raise BingWallpaperError(f"壁纸接口返回 HTTP {resp.status_code}")

    try:
        data = resp.json()
    except ValueError as exc:
        raise BingWallpaperError("壁纸接口返回的内容不是合法 JSON") from exc

    images = data.get("images") if isinstance(data, dict) else None
    if not isinstance(images, list) or not images:
        raise BingWallpaperError("壁纸接口返回的数据中没有 images")

    result: list[dict[str, Any]] = []
    for image in images[:count]:
        if not isinstance(image, dict) or not image.get("url"):
            raise BingWallpaperError("壁纸接口返回的图片数据缺少 url 字段")
        result.append(image)
    return result


def to_absolute_url(path: str, base_url: str = BASE_URL) -> str:
    """把接口返回的相对路径拼成完整地址。"""
    path = path.strip()
    if path.startswith(("http://", "https://")):
        return path
    return f"{base_url}/{path.lstrip('/')}"


def build_fallback_url(image: dict[str, Any]) -> str:
    """使用 url 字段构造默认图片地址（通常为 1920x1080）。"""
    raw_url = str(image.get("url") or "").strip()
    if not raw_url:
        raise BingWallpaperError("图片数据缺少 url 字段")
    return to_absolute_url(raw_url)


def build_uhd_url(image: dict[str, Any]) -> str | None:
    """使用 urlbase 字段构造 UHD 图片地址；缺少 urlbase 时返回 None。"""
    urlbase = str(image.get("urlbase") or "").strip()
    if not urlbase:
        return None
    return to_absolute_url(f"{urlbase}_UHD.jpg")


def download_image(
    image: dict[str, Any],
    *,
    prefer_uhd: bool = False,
    timeout: float = 20.0,
    http_get: Callable[..., Any] = requests.get,
) -> DownloadResult:
    """下载图片。开启 prefer_uhd 时先尝试 UHD，失败则回退到 url 字段。"""
    validate_timeout(timeout)
    candidates: list[tuple[str, bool]] = []
    if prefer_uhd:
        uhd_url = build_uhd_url(image)
        if uhd_url:
            candidates.append((uhd_url, True))
    candidates.append((build_fallback_url(image), False))

    tried_uhd = prefer_uhd and bool(candidates) and candidates[0][1]
    errors: list[str] = []

    for url, is_uhd in candidates:
        try:
            resp = http_get(url, headers=DEFAULT_HEADERS, timeout=timeout)
        except requests.RequestException as exc:
            errors.append(f"{url}（{_error_detail(exc)}）")
            continue

        content_type = str(resp.headers.get("Content-Type") or "").lower()
        content = resp.content or b""
        if resp.status_code == 200 and content_type.startswith("image/") and content:
            return DownloadResult(
                content=content,
                url=url,
                used_fallback=tried_uhd and not is_uhd,
            )
        errors.append(
            f"{url}（HTTP {resp.status_code}，Content-Type: {content_type or '无'}）"
        )

    raise BingWallpaperError("图片下载失败：" + "；".join(errors))


def describe_image(image: dict[str, Any]) -> dict[str, Any]:
    """把接口字段整理成结构化的图片信息。"""
    return {
        "title": image.get("title", ""),
        "copyright": image.get("copyright", ""),
        "copyrightlink": image.get("copyrightlink", ""),
        "startdate": image.get("startdate", ""),
        "enddate": image.get("enddate", ""),
        "url": build_fallback_url(image),
        "uhd_url": build_uhd_url(image),
    }


def format_info(image: dict[str, Any]) -> str:
    """生成便于终端阅读的图片信息。"""
    info = describe_image(image)
    lines = [
        f"标题：{info['title'] or '（无标题）'}",
        f"日期：{info['startdate'] or '未知'}",
        f"版权：{info['copyright'] or '（无版权信息）'}",
        f"1920x1080：{info['url']}",
    ]
    if info["uhd_url"]:
        lines.append(f"UHD（可选）：{info['uhd_url']}")
    if info["copyrightlink"]:
        lines.append(f"版权链接：{info['copyrightlink']}")
    return "\n".join(lines)


def output_filename(image: dict[str, Any], position: int = 1) -> str:
    """根据 startdate 生成文件名，如 bing_20261224.jpg。"""
    digits = "".join(ch for ch in str(image.get("startdate") or "") if ch.isdigit())
    return f"bing_{digits or f'unknown_{position}'}.jpg"


def _format_size(num_bytes: int) -> str:
    if num_bytes >= 1024 * 1024:
        return f"{num_bytes / 1024 / 1024:.2f} MB"
    return f"{num_bytes / 1024:.1f} KB"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="下载必应每日壁纸（支持 UHD 优先与自动回退）。",
        epilog=(
            "示例：\n"
            "  python python/bing_wallpaper.py\n"
            "  python python/bing_wallpaper.py --idx 1 --uhd\n"
            "  python python/bing_wallpaper.py --count 4 --output wallpapers\n"
            "  python python/bing_wallpaper.py --info --json"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--idx", type=int, default=0, help="偏移量：0=今天，1=昨天，最大 7（默认 0）")
    parser.add_argument("-n", "--count", type=int, default=1, help="获取数量，1-8（默认 1）")
    parser.add_argument("--mkt", default="zh-CN", help="地区代码，如 zh-CN、en-US（默认 zh-CN）")
    parser.add_argument(
        "-o", "--output", type=Path, default=Path("wallpapers"), metavar="DIR",
        help="保存目录（默认 wallpapers）",
    )
    parser.add_argument("--uhd", action="store_true", help="优先下载 UHD，失败时自动回退到默认图片")
    parser.add_argument("--info", action="store_true", help="只显示图片信息，不下载")
    parser.add_argument("--json", action="store_true", help="以 JSON 格式输出（适合脚本调用）")
    parser.add_argument("--timeout", type=float, default=20.0, metavar="SECONDS", help="单次请求超时秒数（默认 20）")
    parser.add_argument("--force", action="store_true", help="同名文件已存在时强制覆盖")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if not math.isfinite(args.timeout) or args.timeout <= 0:
        parser.error("--timeout 必须大于 0")

    try:
        images = fetch_images(idx=args.idx, count=args.count, mkt=args.mkt, timeout=args.timeout)
    except BingWallpaperError as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1

    if args.info:
        if args.json:
            print(json.dumps([describe_image(image) for image in images], ensure_ascii=False, indent=2))
        else:
            for position, image in enumerate(images, start=1):
                if position > 1:
                    print()
                print(format_info(image))
        return 0

    records: list[dict[str, Any]] = []
    exit_code = 0
    total = len(images)

    for position, image in enumerate(images, start=1):
        output_path = Path(args.output) / output_filename(image, position)
        base_record = {
            "title": image.get("title", ""),
            "startdate": image.get("startdate", ""),
            "copyright": image.get("copyright", ""),
        }

        if output_path.is_file() and not args.force:
            records.append(
                {
                    **base_record,
                    "url": build_fallback_url(image),
                    "saved_to": str(output_path),
                    "bytes": output_path.stat().st_size,
                    "skipped": True,
                    "uhd_requested": args.uhd,
                    "used_fallback": False,
                }
            )
            if not args.json:
                print(f"[{position}/{total}] 已存在，跳过：{output_path}（使用 --force 可覆盖）")
            continue

        try:
            result = download_image(image, prefer_uhd=args.uhd, timeout=args.timeout)
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(result.content)
        except (BingWallpaperError, OSError) as exc:
            exit_code = 1
            message = str(exc) if isinstance(exc, BingWallpaperError) else f"写入文件失败：{exc}"
            records.append(
                {
                    **base_record,
                    "url": build_fallback_url(image),
                    "saved_to": None,
                    "error": message,
                }
            )
            if not args.json:
                print(f"[{position}/{total}] 下载失败：{message}", file=sys.stderr)
            continue

        records.append(
            {
                **base_record,
                "url": result.url,
                "saved_to": str(output_path),
                "bytes": len(result.content),
                "skipped": False,
                "uhd_requested": args.uhd,
                "used_fallback": result.used_fallback,
            }
        )
        if not args.json:
            print(f"[{position}/{total}] {image.get('title') or '（无标题）'}")
            if result.used_fallback:
                print("  UHD 不可用，已回退到默认 1920x1080 图片。")
            print(f"  已保存：{output_path}（{_format_size(len(result.content))}）")

    if args.json:
        print(json.dumps(records, ensure_ascii=False, indent=2))
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
