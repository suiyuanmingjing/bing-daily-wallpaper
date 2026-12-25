#!/usr/bin/env python3
# SPDX-License-Identifier: LicenseRef-MITNC-1.1
# Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
"""最简示例：获取必应今日壁纸并下载 1920x1080 图片。

安装依赖：
    pip install -r requirements.txt

运行（在仓库根目录）：
    python python/basic.py
"""

from pathlib import Path

import requests

API_URL = "https://cn.bing.com/HPImageArchive.aspx"
BASE_URL = "https://cn.bing.com"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    )
}


def main() -> None:
    params = {
        "format": "js",
        "idx": 0,
        "n": 1,
        "mkt": "zh-CN",
    }

    resp = requests.get(API_URL, params=params, headers=HEADERS, timeout=10)
    resp.raise_for_status()

    data = resp.json()
    image = data["images"][0]

    title = image.get("title", "")
    copyright_text = image.get("copyright", "")
    # url 是相对路径，必须拼上必应域名才能访问
    image_url = BASE_URL + image["url"]

    print("标题：", title)
    print("版权：", copyright_text)
    print("图片地址：", image_url)

    img_resp = requests.get(image_url, headers=HEADERS, timeout=20)
    img_resp.raise_for_status()

    output_dir = Path("wallpapers")
    output_dir.mkdir(parents=True, exist_ok=True)
    filename = output_dir / f"bing_{image['startdate']}.jpg"
    filename.write_bytes(img_resp.content)

    print("已保存：", filename)


if __name__ == "__main__":
    main()
