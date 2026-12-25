#!/usr/bin/env python3
"""
js/recipes.json に登録されているレシピのYouTubeサムネイルを一括取得し、
黒帯をトリミングして img/recipes/<id>/main.webp に保存するスクリプト。

使い方:
  python3 fetch_thumbnails.py           # 未作成のレシピのみ取得・変換
  python3 fetch_thumbnails.py --force   # 既存ファイルもすべて上書き再取得
"""

import argparse
import io
import json
import os
import sys
import urllib.error
import urllib.request

try:
    from PIL import Image
except ImportError:
    print(
        "エラー: Pillow が見つかりません。'pip install pillow' 等でインストールしてから実行してください。",
        file=sys.stderr,
    )
    sys.exit(1)

MAX_WIDTH = 800
WEBP_QUALITY = 85
TARGET_ASPECT = 16 / 9


def download_best_thumbnail(youtube_id):
    """YouTubeから最も高画質なサムネイル(bytes)を取得する。"""
    # 高画質(16:9 黒帯なし) → 標準高画質(4:3) → 高画質(4:3) の順で試す
    candidates = [
        f"https://img.youtube.com/vi/{youtube_id}/maxresdefault.jpg",
        f"https://img.youtube.com/vi/{youtube_id}/sddefault.jpg",
        f"https://img.youtube.com/vi/{youtube_id}/hqdefault.jpg",
        f"https://img.youtube.com/vi/{youtube_id}/mqdefault.jpg",
    ]
    headers = {"User-Agent": "Mozilla/5.0"}

    for url in candidates:
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                if res.status != 200:
                    continue
                data = res.read()
            with Image.open(io.BytesIO(data)) as im:
                # 120x90 のプレースホルダー画像はスキップ
                if im.width >= 320 and not (im.width == 120 and im.height == 90):
                    return data, url
        except (urllib.error.URLError, urllib.error.HTTPError, OSError):
            continue

    return None, None


def crop_black_bars_and_resize(img):
    """4:3サムネイル等に含まれる上下の黒帯を除去し、16:9で適切な幅にリサイズする。"""
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGB")
    elif img.mode == "RGBA":
        img = img.convert("RGB")

    w, h = img.size
    current_aspect = w / h

    # 16:9 より縦長（4:3 など）の場合は上下を均等にトリミングして黒帯を除去
    if current_aspect < TARGET_ASPECT - 0.02:
        new_h = int(round(w / TARGET_ASPECT))
        top = max(0, (h - new_h) // 2)
        img = img.crop((0, top, w, top + new_h))
    # 逆に極端に横長な場合は左右を中央トリミング
    elif current_aspect > TARGET_ASPECT + 0.02:
        new_w = int(round(h * TARGET_ASPECT))
        left = max(0, (w - new_w) // 2)
        img = img.crop((left, 0, left + new_w, h))

    # 表示用途に対して大きすぎる場合は MAX_WIDTH に縮小
    w, h = img.size
    if w > MAX_WIDTH:
        new_h = int(round(h * MAX_WIDTH / w))
        img = img.resize((MAX_WIDTH, new_h), Image.Resampling.LANCZOS)

    return img


def main():
    parser = argparse.ArgumentParser(
        description="YouTubeサムネイルをローカルの main.webp へ一括変換します。"
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="既存の main.webp があっても再ダウンロード・上書きします。",
    )
    args = parser.parse_args()

    json_path = os.path.join("js", "recipes.json")
    if not os.path.exists(json_path):
        print(f"エラー: {json_path} が見つかりません。", file=sys.stderr)
        sys.exit(1)

    with open(json_path, "r", encoding="utf-8") as f:
        recipes = json.load(f)

    targets = [r for r in recipes if not r.get("isShort") and r.get("youtube")]
    created = 0
    skipped = 0
    failed = []

    for r in targets:
        rid = str(r.get("id") or "").strip()
        yt = str(r.get("youtube") or "").strip()
        if not rid or not yt:
            continue

        out_dir = os.path.join("img", "recipes", rid)
        out_path = os.path.join(out_dir, "main.webp")

        if not args.force and os.path.exists(out_path) and os.path.getsize(out_path) > 0:
            skipped += 1
            continue

        data, used_url = download_best_thumbnail(yt)
        if not data:
            failed.append((rid, yt))
            print(f"失敗: {rid} ({yt})")
            continue

        os.makedirs(out_dir, exist_ok=True)
        with Image.open(io.BytesIO(data)) as im:
            processed = crop_black_bars_and_resize(im)
            processed.save(out_path, format="WEBP", quality=WEBP_QUALITY, method=6)

        created += 1
        src_kind = used_url.rsplit("/", 1)[-1]
        print(f"生成: {out_path} ({src_kind})")

    print(f"\n完了: 生成 {created} 件 / スキップ {skipped} 件 / 失敗 {len(failed)} 件")
    if failed:
        print("失敗リスト:", failed)
        sys.exit(1)


if __name__ == "__main__":
    main()
