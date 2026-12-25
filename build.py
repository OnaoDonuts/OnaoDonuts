import argparse
import html as htmllib
import json
import os
import re
from datetime import datetime

def select_adsense_review_step_images(recipe_id, raw_steps):
    """審査用に表示する手順画像を選ぶ。画像・写真への言及は優先して残す。"""
    all_steps = [
        str(step_text)
        for section in raw_steps
        for step_text in section.get("items", [])
    ]
    total_steps = len(all_steps)

    # 実在する画像ファイルがある手順だけを候補にする
    available = {
        step_no
        for step_no in range(1, total_steps + 1)
        if os.path.exists(
            f"img/recipes/{recipe_id}/step-{step_no}.webp"
        )
    }

    # 本文で画像・写真に言及している手順の画像は優先して残す
    selected = {
        step_no
        for step_no, step_text in enumerate(all_steps, start=1)
        if step_no in available and re.search(r"画像|写真", step_text)
    }

    # 残りは中盤から終盤を中心に選び、合計3枚を目指す
    slots = max(0, 3 - len(selected))
    candidates = sorted(available - selected)

    for i in range(slots):
        if not candidates:
            break

        target = 0.55 + 0.40 * (i + 1) / (slots + 1)
        best = min(
            candidates,
            key=lambda n: (
                abs(n / max(total_steps, 1) - target),
                -n,
            ),
        )
        selected.add(best)
        candidates.remove(best)

    return selected


TIPS_HEADING_PATTERN = re.compile(
    r'(?P<line_breaks>(?:<br\s*/?>\s*){2,})'
    r'(?:<strong>\s*[①-⑳]+\s*</strong>\s*)?'
    r'<strong>(?P<title>.*?)</strong>',
    re.IGNORECASE | re.DOTALL,
)
COLUMN_PARAGRAPH_BREAK_PATTERN = re.compile(r'(?:<br\s*/?>\s*){2,}', re.IGNORECASE)
TIP_NUMBER_MARKUP_PATTERN = re.compile(
    r'<span\b[^>]*\bclass=["\'][^"\']*\btips-column-number\b[^"\']*["\'][^>]*>'
    r'\s*[①-⑳]+\s*</span>\s*',
    re.IGNORECASE,
)


def remove_recipe_column_numbers(column_html):
    return TIP_NUMBER_MARKUP_PATTERN.sub("", column_html)


def format_recipe_column(column):
    """Convert legacy recipe columns into semantic paragraphs and tip sections."""
    column = str(column or "").strip()
    if not column:
        return ""

    def format_paragraphs(content):
        paragraphs = COLUMN_PARAGRAPH_BREAK_PATTERN.split(content.strip())
        return "".join(
            f"<p>{paragraph.strip()}</p>"
            for paragraph in paragraphs
            if paragraph.strip()
        )

    headings = list(TIPS_HEADING_PATTERN.finditer(column))
    if not headings:
        return format_paragraphs(column)

    sections = [format_paragraphs(column[:headings[0].start()])]
    summary = ""

    for index, heading in enumerate(headings):
        if index + 1 < len(headings):
            body = column[heading.end():headings[index + 1].start()]
        else:
            tail = column[heading.end():]
            final_breaks = list(COLUMN_PARAGRAPH_BREAK_PATTERN.finditer(tail))
            if final_breaks:
                final_break = final_breaks[-1]
                body = tail[:final_break.start()]
                summary = format_paragraphs(tail[final_break.end():])
            else:
                body = tail

        body = re.sub(r'^(?:<br\s*/?>\s*)+', "", body, flags=re.IGNORECASE).strip()
        paragraphs = format_paragraphs(body)

        title = heading.group("title")

        sections.append(
            '<section class="search-intro-card tips-column-card">'
            f'<h3 class="tips-column-title search-intro-card-title">'
            f'{title}</h3>{paragraphs}</section>'
        )

    sections.append(summary)
    return "".join(sections)


def update_recipe_columns(recipes):
    column_container = re.compile(
        r'(?P<open><div\s+id="recipeColumn"[^>]*>)'
        r'[\s\S]*?'
        r'(?P<close></div>)',
        re.IGNORECASE,
    )
    updates = []

    for recipe in recipes:
        if recipe.get("isShort") is True:
            continue

        column = recipe.get("columnHtml") or recipe.get("column", "")
        if not column:
            continue

        file_name = f"recipe-{recipe['id']}.html"
        if not os.path.exists(file_name):
            raise FileNotFoundError(f"レシピページが見つかりません: {file_name}")

        with open(file_name, "r", encoding="utf-8") as source:
            page = source.read()

        formatted_column = remove_recipe_column_numbers(
            recipe.get("columnHtml") or format_recipe_column(column)
        )
        updated_page, count = column_container.subn(
            lambda match: f'{match.group("open")}\n{formatted_column}\n{match.group("close")}',
            page,
        )
        if count != 1:
            raise ValueError(
                f"{file_name} の #recipeColumn を1つ特定できませんでした（{count}件）。"
            )

        updates.append((file_name, updated_page))

    for file_name, updated_page in updates:
        with open(file_name, "w", encoding="utf-8") as output:
            output.write(updated_page)

    print(f"コラムを更新しました: {len(updates)} 件")


def format_time(mins_str):
    try:
        mins = int(mins_str)
        hours = mins // 60
        minutes = mins % 60
        if hours > 0:
            return f"{hours}h {minutes:02d}m"
        return f"{minutes}m"
    except:
        return "---"

def make_stars(diff_str):
    try:
        diff = int(diff_str)
    except:
        diff = 0
    stars = ""
    for i in range(1, 6):
        if i <= diff:
            stars += '<i class="fa-solid fa-star"></i>'
        else:
            stars += '<i class="fa-regular fa-star"></i>'
    return stars

def to_plain_text(text):
    """HTMLタグ・「[動画 09:20]」を取り除いた、プレーンな文章にする（構造化データ・メタ説明用）"""
    t = str(text or "")
    t = re.sub(r"<br\s*/?>", " ", t, flags=re.IGNORECASE)
    t = re.sub(r"<[^>]+>", "", t)
    t = htmllib.unescape(t)
    t = re.sub(r"[（(]\s*\[動画[^\]]*\]\s*[）)]", "", t)
    t = re.sub(r"\[動画[^\]]*\]", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t


def iso_duration(minutes):
    """分 → ISO 8601 の長さ（例：270 → PT4H30M）。不正な値なら None。"""
    try:
        m = int(minutes)
    except (TypeError, ValueError):
        return None
    if m <= 0:
        return None
    h, mm = divmod(m, 60)
    out = "PT"
    if h:
        out += f"{h}H"
    if mm or not h:
        out += f"{mm}M"
    return out


def clean_keywords(keywords, limit=10):
    """キーワードの重複（大文字小文字違い含む）を除き、最大 limit 個にする。"""
    seen, out = set(), []
    for k in keywords or []:
        k = str(k).strip()
        if k and k.lower() not in seen:
            seen.add(k.lower())
            out.append(k)
    return out[:limit]


# ---- 著者ボックスの内容（ここを書き換えれば、全レシピページに反映されます）----
AUTHOR = {
    "name": "おなおドーナツ",
    "tagline": "主婦です / パン作りとプログラミングが趣味です",
    "bio": (
        "子供の頃からパンが大好きで、お家で自由に作り始めたのがきっかけです。"
        "YouTubeチャンネルを中心に、ホームベーカリー（HB）を使ったレシピや、"
        "成形が楽しいパン、手軽に作れるこねないパンの作り方を発信しています。"
    ),
    "image": "img/core-img/logo-profile.png",
    "youtube_url": "https://youtube.com/@OnaoDonuts",
    "profile_url": "profile.html",
    "recipes_url": "recipe-search.html",
}


def iso_date(value):
    """'2024-12-15' や '2024-12-15T00:00:00' → '2024-12-15'。読み取れなければ空文字。"""
    m = re.match(r"^\s*(\d{4})-(\d{1,2})-(\d{1,2})", str(value or ""))
    if not m:
        return ""
    return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"


def format_date_ja(iso):
    y, m, d = iso.split("-")
    return f"{int(y)}年{int(m)}月{int(d)}日"


def build_author_box(recipe):
    """記事の末尾に置く、著者ボックスと公開日・最終更新日。"""
    pub = iso_date(recipe.get("uploadDate"))
    upd = iso_date(recipe.get("updatedDate"))

    dates = ""
    if pub:
        dates += f'<span>公開日：<time datetime="{pub}">{format_date_ja(pub)}</time></span>'
    if upd and upd != pub:
        dates += f'<span>最終更新日：<time datetime="{upd}">{format_date_ja(upd)}</time></span>'
    dates_html = f'\n            <p class="onao-author-dates">{dates}</p>' if dates else ""

    a = AUTHOR
    return f'''
                    <aside class="onao-author-box" aria-label="この記事を書いた人">
                        <div class="onao-author-head">
                            <a href="{esc(a['profile_url'])}" rel="author"><img class="onao-author-avatar" src="{esc(a['image'])}" alt="{esc(a['name'])}" width="72" height="72" loading="lazy"></a>
                            <div>
                                <p class="onao-author-label">この記事を書いた人</p>
                                <p class="onao-author-name"><a href="{esc(a['profile_url'])}" rel="author">{esc(a['name'])}</a></p>
                                <p class="onao-author-tagline">{esc(a['tagline'])}</p>
                            </div>
                        </div>
                        <p class="onao-author-bio">{esc(a['bio'])}</p>
                        <ul class="onao-author-links">
                            <li><a href="{esc(a['youtube_url'])}" target="_blank" rel="noopener"><i class="fa-brands fa-youtube" aria-hidden="true"></i> YouTubeチャンネル</a></li>
                            <li><a href="{esc(a['profile_url'])}"><i class="fa-solid fa-user" aria-hidden="true"></i> 運営者について</a></li>
                            <li><a href="{esc(a['recipes_url'])}"><i class="fa-solid fa-list" aria-hidden="true"></i> レシピ一覧</a></li>
                        </ul>{dates_html}
                    </aside>'''


def read_partial(path):
    """header.html などの部品ファイルを読む。無ければ空文字を返す。"""
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            content = f.read().strip()
        # 属性値の末尾に紛れた改行・空白を出力HTMLへ持ち込まない。
        return re.sub(
            r'(\bhref\s*=\s*["\'][^"\']*?)\s+(["\'])',
            r'\1\2',
            content,
            flags=re.IGNORECASE,
        )
    return ""


def esc(text):
    """HTMLの属性値・本文に安全に入れるためのエスケープ"""
    return htmllib.escape(htmllib.unescape(str(text)), quote=True)


def clean_faq_items(recipe):
    """FAQとして表示できる、質問と回答が揃った項目だけを返す。"""
    items = []
    for item in recipe.get("faq", []) or []:
        if not isinstance(item, dict):
            continue
        question = to_plain_text(item.get("q", ""))
        answer = to_plain_text(item.get("a", ""))
        if question and answer:
            items.append({"q": question, "a": answer})
    return items


def build_faq_html(recipe):
    """FAQデータがあるレシピだけに、Tipsと共通デザインのFAQ欄を作る。"""
    items = clean_faq_items(recipe)
    if not items:
        return ""

    faq_items_html = "\n".join(
        f'''                            <div class="recipe-faq-item">
                                <h3 class="recipe-faq-question">{esc(item["q"])}</h3>
                                <p class="recipe-faq-answer">{esc(item["a"])}</p>
                            </div>'''
        for item in items
    )
    return f'''
                    <section id="recipeFaqSection" class="recipe-faq-section search-intro-box search-intro-cream search-designed-box search-story-box mb-4" aria-labelledby="recipeFaqTitle">
                        <h2 id="recipeFaqTitle" class="search-intro-title text-center">もっと楽しむための<br>Q&Aメモ</h2>
                        <div class="recipe-faq-list">
{faq_items_html}
                        </div>
                    </section>'''


def build_faq_json_ld(recipe):
    """FAQがある場合だけ、表示内容と一致するFAQPage JSON-LDを返す。"""
    items = clean_faq_items(recipe)
    if not items:
        return ""

    faq_data = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {
                "@type": "Question",
                "name": item["q"],
                "acceptedAnswer": {
                    "@type": "Answer",
                    "text": item["a"]
                }
            }
            for item in items
        ]
    }
    serialized = json.dumps(faq_data, ensure_ascii=False, indent=2).replace("</", "<\\/")
    return f'\n    <script type="application/ld+json">\n    {serialized}\n    </script>\n'


def plain_step_title(step_title):
    """手順の見出しからHTMLタグと「[動画 09:20]」を取り除く（画像のalt用）"""
    t = re.sub(r"<[^>]+>", "", step_title)
    t = re.sub(r"[（(]?\s*\[動画[^\]]*\]\s*[）)]?", "", t)
    return t.strip()


def get_image_size(path):
    """Pillow があれば画像サイズ(width, height)を返す。無ければ None。"""
    try:
        from PIL import Image
        with Image.open(path) as im:
            return im.size
    except Exception:
        return None


def main_image_rel(recipe):
    """ローカルの完成写真（main.webp）があればその相対パスを返す。無ければ None。"""
    rid = str(recipe.get("id") or "").strip()
    if not rid:
        return None
    rel = f"img/recipes/{rid}/main.webp"
    return rel if os.path.exists(rel) else None


def pick_related(recipe, recipes, count=3):
    """指定があればその関連レシピを使い、なければ従来ロジックで選ぶ。
    同じカテゴリーのレシピをID順に並べ、自分の次のものから count 件を選ぶ。
    足りなければ、ほかのレシピをID順で補う。"""
    cur_id = recipe.get("id", "")
    requested_ids = recipe.get("relatedRecipeIds")
    if isinstance(requested_ids, list) and len(requested_ids) == count:
        by_id = {
            str(r.get("id")): r
            for r in recipes
            if not r.get("isShort") and r.get("id") != cur_id
        }
        normalized_ids = [str(rid).strip() for rid in requested_ids]
        if (
            all(normalized_ids)
            and len(set(normalized_ids)) == count
            and all(rid in by_id for rid in normalized_ids)
        ):
            return [by_id[rid] for rid in normalized_ids]

    cur_cats = recipe.get("category") or []
    if not isinstance(cur_cats, list):
        cur_cats = [cur_cats]

    candidates = [r for r in recipes if not r.get("isShort") and r.get("id") != cur_id]
    candidates.sort(key=lambda r: r.get("id", ""))

    def has_common_category(r):
        cats = r.get("category") or []
        if not isinstance(cats, list):
            cats = [cats]
        return any(c in cur_cats for c in cats)

    same = [r for r in candidates if cur_cats and has_common_category(r)]
    same_ids = {r.get("id") for r in same}
    others = [r for r in candidates if r.get("id") not in same_ids]

    def rotate(lst):
        start = next((i for i, r in enumerate(lst) if r.get("id", "") > cur_id), 0)
        return lst[start:] + lst[:start]

    picked = rotate(same)[:count]
    if len(picked) < count:
        picked += rotate(others)[:count - len(picked)]
    return picked


def build_related_html(picked):
    out = ""
    for r in picked:
        rid = esc(r.get("id", ""))
        name = esc(r.get("name", ""))
        yt = esc(r.get("youtube", ""))
        local_main = main_image_rel(r)
        img_src = esc(local_main) if local_main else f"https://img.youtube.com/vi/{yt}/hqdefault.jpg"
        img_style = (
            "width: 100%; height: 100%; object-fit: cover;"
            if local_main
            else "width: 100%; height: 100%; object-fit: cover; transform: scale(1.4); transform-origin: center;"
        )
        out += f'''
                <div class="col-12 col-sm-4 mb-4">
                    <div class="onao-related-card" style="cursor:pointer;">
                        <a href="recipe-{rid}.html" style="display:block; color:inherit; text-decoration:none;">
                            <div class="onao-related-thumb" style="position: relative; overflow: hidden; background: #000;">
                                <img src="{img_src}" alt="{name}の完成写真" loading="lazy" style="{img_style}" onerror="this.onerror=null; this.src='https://img.youtube.com/vi/{yt}/mqdefault.jpg';">
                            </div>
                            <div class="onao-related-body">
                                <h3 style="font-size:1rem; margin-top:10px; color:#5d4037;">{name}</h3>
                            </div>
                        </a>
                    </div>
                </div>'''
    return out


def generate_sitemap(recipes):
    site_url = "https://onaodonuts.com"

    static_pages = [
        "",
        "recipe-search.html",
        "video-list.html",
        "profile.html",
        "policy.html",
        "contact.html",
    ]

    xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
    xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'

    for page in static_pages:
        xml += f'  <url>\n    <loc>{site_url}/{page}</loc>\n    <priority>0.8</priority>\n  </url>\n'

    for recipe in recipes:
        if not recipe.get("isShort"):
            recipe_id = recipe.get("id")
            xml += f'  <url>\n    <loc>{site_url}/recipe-{recipe_id}.html</loc>\n    <priority>1.0</priority>\n  </url>\n'

    xml += '</urlset>'

    with open("sitemap.xml", "w", encoding="utf-8") as f:
        f.write(xml)

    print("sitemap.xml も自動生成完了しました！")

# ---- 手書きページ（index.html など）へのヘッダー・フッター埋め込み ----
STATIC_PAGES = [
    "index.html",
    "recipe-search.html",
    "video-list.html",
    "profile.html",
    "policy.html",
    "contact.html",
]


def _add_prerender_attr(open_tag):
    if "data-prerendered" in open_tag:
        return open_tag
    return open_tag[:-1] + ' data-prerendered="1">'


def _wrap(marker, content):
    return f"<!-- prerender:{marker}:start -->\n{content}\n<!-- prerender:{marker}:end -->"


def inject_partials_into_static_pages(header_html, footer_html, bottom_nav_html):
    """手書きページの header / footer / bottom-nav を、JSではなく最初からHTMLに埋め込む。
    <!-- prerender:◯◯:start --> と <!-- prerender:◯◯:end --> の間を、毎回最新の部品で置き換える。
    何度実行しても同じ結果になる（冪等）。"""

    header_pat = re.compile(r'(<header\b[^>]*\bid="header-placeholder"[^>]*>)[\s\S]*?(</header>)')

    def div_pat(eid, marker):
        return re.compile(
            r'(<div\b[^>]*\bid="' + eid + r'"[^>]*>)'
            r'(?:\s*<!-- prerender:' + marker + r':start -->[\s\S]*?<!-- prerender:' + marker + r':end -->)?'
            r'\s*(</div>)'
        )

    # 外側の <footer> と、footer.html 内の <footer> が入れ子にならないよう、外側を <div> にする（空のうちに1回だけ）
    nested_footer = re.compile(
        r'<footer class="footer-area">(\s*<div id="footer-placeholder"[^>]*></div>'
        r'\s*<div id="footer-nav-placeholder"[^>]*></div>\s*)</footer>'
    )

    for page in STATIC_PAGES:
        if not os.path.exists(page):
            print(f"スキップ: {page} が見つかりません。")
            continue

        with open(page, "r", encoding="utf-8") as f:
            src = f.read()
        out = nested_footer.sub(lambda m: '<div class="footer-area">' + m.group(1) + '</div>', src)

        targets = [
            ("header", header_pat, header_html),
            ("footer", div_pat("footer-placeholder", "footer"), footer_html),
            ("bottom-nav", div_pat("footer-nav-placeholder", "bottom-nav"), bottom_nav_html),
        ]
        for marker, pat, content in targets:
            if not content:
                continue
            if not pat.search(out):
                print(f"注意: {page} の {marker} 部分が想定の形ではないため、埋め込みをスキップしました。")
                continue
            out = pat.sub(
                lambda m, mk=marker, ct=content: m.group(1)[:-1] + ('' if 'data-prerendered' in m.group(1) else ' data-prerendered="1"') + '>'
                + _wrap(mk, ct.strip("\n")) + m.group(2),
                out,
                count=1
            )

        if out != src:
            with open(page, "w", encoding="utf-8") as f:
                f.write(out)
            print(f"埋め込み完了: {page}")
        else:
            print(f"変更なし: {page}")

# ---- recipe-search.html / video-list.html：一覧を最初からHTMLに書き込む ----
# JSが動く前（クローラーなど）でも、一覧の中身が見えるようにする。JSが動くと、これまでどおり描画し直す。
VIDEO_PAGE_SIZE = 9   # video-list.js の PAGE_SIZE と同じ（最初に表示される件数）


def _to_int(value):
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return 0


def _id_num(rid):
    m = re.search(r"\d+", str(rid))
    return int(m.group()) if m else 0


def _categories(recipe):
    cat = recipe.get("category")
    return cat if isinstance(cat, list) else ([cat] if cat is not None else [])


CATEGORY_RECIPE_MAP = {
    1: "パン",
    2: "パン",
    3: "お菓子・パン",
    4: "パン",
}


def format_time_search(total):
    """search.js の formatTime と同じ表記（例：180 → 3h 00m）"""
    if not total or str(total) in ("0", ""):
        return "---"
    mins = _to_int(total)
    return f"{mins // 60}h {mins % 60:02d}m"


def ingredient_names(recipe):
    names = []
    for group in (recipe.get("ingredients") or {}).values():
        if isinstance(group, list):
            for item in group:
                if item and item.get("name"):
                    names.append(item["name"])
    return ", ".join(names)


def search_card_html(r):
    """search.js が作るカードと同じ形（お気に入りは未登録の状態）"""
    zukan_no = str(r["id"]).replace("v", "", 1)
    diff = _to_int(r.get("difficulty"))
    stars = "".join(
        '<i class="fa-solid fa-star"></i>' if i <= diff else '<i class="fa-regular fa-star" style="opacity: 0.3;"></i>'
        for i in range(1, 6)
    )
    rid, name = esc(r["id"]), esc(r.get("name", ""))
    yt = esc(r.get("youtube", ""))
    local_main = main_image_rel(r)
    thumb_src = esc(local_main) if local_main else f"https://img.youtube.com/vi/{yt}/mqdefault.jpg"
    thumb_w, thumb_h = (800, 450) if local_main else (320, 180)
    return f'''
                    <div class="col-6 col-md-6 col-lg-4 mb-4 rs-card-col">
                       <a href="recipe-{rid}.html" class="rs-link">
                       <div class="zukan-card-inner">
                                <div class="zukan-image-wrapper">
                                    <span class="zukan-no">No.{zukan_no}</span>
<img src="{thumb_src}" alt="{name}のレシピ" loading="lazy" decoding="async" width="{thumb_w}" height="{thumb_h}" onerror="this.onerror=null; this.src='https://img.youtube.com/vi/{yt}/mqdefault.jpg';">
                                </div>
                                <div class="zukan-content">
                                    <div class="zukan-meta-row">
                                        <div class="rs-meta-top-row">
                                            <span class="rs-time"><i class="fa-regular fa-clock"></i> {format_time_search(r.get("time"))}</span>
                                            <span class="zukan-heart"><i class="fa-heart fa-regular inactive"></i></span>
                                        </div>
                                        <div class="rs-meta-bottom-row">
                                            <span class="zukan-difficulty"><span class="rs-lvl-label">難易度：</span>{stars}</span>
                                        </div>
                                    </div>
                                    <h3 class="zukan-title">{name}</h3>
                                    <p class="zukan-description">{esc(ingredient_names(r))}</p>
                                </div>
                            </div>
                        </a>
                    </div>'''


def video_list_recipes(recipes):
    """video-list.js の fetchRecipes と同じ絞り込み・並び順（ID の新しい順）"""
    out = []
    for r in recipes:
        cats = _categories(r)
        if _to_int(r.get("fun")) >= 5 or 4 in cats or r.get("isShort") is True or 5 in cats:
            out.append(r)
    out.sort(key=lambda r: -_id_num(r["id"]))
    return out


def video_card_html(r):
    """video-list.js が作るカードと同じ形。レシピページがある動画は、タイトルをリンクにする"""
    yt = esc(r.get("youtube", ""))
    diff = _to_int(r.get("difficulty"))
    stars = "".join('<i class="fas fa-star"></i>' if i <= diff else '<i class="far fa-star"></i>' for i in range(1, 6))
    is_short = r.get("isShort") is True or 5 in _categories(r)
    grid = "col-4 col-md-4 col-lg-2 px-1 mb-2" if is_short else "col-12 col-md-6 col-lg-4 mb-4"
    local_main = None if is_short else main_image_rel(r)
    thumb_src = esc(local_main) if local_main else f"https://img.youtube.com/vi/{yt}/mqdefault.jpg"
    thumb_w, thumb_h = (800, 450) if local_main else (320, 180)
    name = esc(r.get("name", ""))
    h3 = f'<h3 class="yt-video-title">{name}</h3>'
    title_block = h3 if is_short else (
        f'<a href="recipe-{esc(r["id"])}.html" style="text-decoration: none; color: inherit;">\n'
        f'                                {h3}\n'
        f'                            </a>'
    )
    meta = "" if is_short else f'''
                            <div class="yt-video-meta">
                                <span class="yt-diff-label">難易度: </span>
                                <span class="yt-stars">{stars}</span>
                                <span class="yt-sep">•</span>
                                <span>おなおドーナツ</span>
                            </div>'''
    return f'''
            <div class="{grid}">
                <div class="yt-card {"is-short" if is_short else ""}" id="card-{yt}">
                    <button type="button" class="yt-thumb-container" aria-label="{name}の動画を再生" onclick="playVideoInline('{yt}', {"true" if is_short else "false"})">
                        <div id="player-{yt}" class="video-embed-wrapper">
                    <img src="{thumb_src}" alt="" class="yt-thumb-img" loading="lazy" decoding="async" width="{thumb_w}" height="{thumb_h}" onerror="this.onerror=null; this.src='https://img.youtube.com/vi/{yt}/mqdefault.jpg';">
                            <div class="yt-play-badge"><i class="fas fa-play"></i></div>
                        </div>
                    </button>

                    <div class="yt-info-flex {"is-short-info" if is_short else ""}">
                        <div class="yt-text-box">
                            {title_block}{meta}
                        </div>
                    </div>
                </div>
            </div>'''


def _inject_into_empty_div(html, element_id, marker, content):
    """<div id="element_id" ...></div> の中身を、目印付きで content に入れ替える（何度実行しても同じ結果）"""
    pat = re.compile(
        r'(<div\b[^>]*\bid="' + re.escape(element_id) + r'"[^>]*>)'
        r'(?:\s*<!-- prerender:' + marker + r':start -->[\s\S]*?<!-- prerender:' + marker + r':end -->)?'
        r'\s*(</div>)'
    )
    if not pat.search(html):
        return None
    return pat.sub(lambda m: m.group(1) + f"<!-- prerender:{marker}:start -->" + content + f"\n<!-- prerender:{marker}:end -->" + m.group(2), html, count=1)


def inject_list_pages(recipes):
    # --- recipe-search.html：全レシピのカード＋件数 ---
    page = "recipe-search.html"
    if os.path.exists(page):
        with open(page, "r", encoding="utf-8") as f:
            src = f.read()
        items = sorted([r for r in recipes if not r.get("isShort")], key=lambda r: -_id_num(r["id"]))
        out = _inject_into_empty_div(src, "results", "search-results", "".join(search_card_html(r) for r in items))
        if out is None:
            print(f"注意: {page} の <div id=\"results\"> が想定の形ではないため、一覧の書き込みをスキップしました。")
        else:
            count_pat = re.compile(r'(<div id="searchCount"[^>]*>)[\s\S]*?(</div>)')
            if count_pat.search(out):
                out = count_pat.sub(
                    lambda m: m.group(1) + "<!-- prerender:search-count:start -->\n        <span id=\"currentSearchTerm\"></span> "
                    + f"<strong>{len(items)}</strong> 件のレシピが見つかりました\n    <!-- prerender:search-count:end -->" + m.group(2),
                    out, count=1)
            if out != src:
                with open(page, "w", encoding="utf-8") as f:
                    f.write(out)
                print(f"一覧を書き込みました: {page}（{len(items)} 件）")
            else:
                print(f"変更なし: {page}")

    # --- video-list.html：最初に表示される分（VIDEO_PAGE_SIZE 件）の動画カード ---
    page = "video-list.html"
    if os.path.exists(page):
        with open(page, "r", encoding="utf-8") as f:
            src = f.read()
        vids = video_list_recipes(recipes)[:VIDEO_PAGE_SIZE]
        out = _inject_into_empty_div(src, "video-results", "video-results", "".join(video_card_html(r) for r in vids))
        if out is None:
            print(f"注意: {page} の <div id=\"video-results\"> が想定の形ではないため、一覧の書き込みをスキップしました。")
        elif out != src:
            with open(page, "w", encoding="utf-8") as f:
                f.write(out)
            print(f"一覧を書き込みました: {page}（先頭 {len(vids)} 件）")
        else:
            print(f"変更なし: {page}")


def build_recipes(limit_step_images=False):
    json_path = os.path.join("js", "recipes.json")

    if not os.path.exists(json_path):
        print("Error: js/recipes.json が見つかりません。")
        return

    with open(json_path, "r", encoding="utf-8") as f:
        recipes = json.load(f)

    if not os.path.exists("template.html"):
        print("Error: template.html が見つかりません。")
        return

    with open("template.html", "r", encoding="utf-8") as f:
        template_content = f.read()

    header_html = read_partial("header.html")
    footer_html = read_partial("footer.html")
    bottom_nav_html = read_partial("bottom-nav.html")
    for fname, content in (("header.html", header_html), ("footer.html", footer_html), ("bottom-nav.html", bottom_nav_html)):
        if not content:
            print(f"注意: {fname} が見つからないため、その部分はこれまで通りJSで読み込みます。")

    # footer.html 内の「document.write(年)」は、HTMLに埋め込む時に実行されないため、ビルド時の年に置き換える
    footer_html = re.sub(
        r"<script>\s*document\.write\(new Date\(\)\.getFullYear\(\)\);?\s*</script>",
        str(datetime.now().year),
        footer_html
    )

    generated_count = 0
    long_titles = []

    for recipe in recipes:
        if recipe.get("isShort") is True:
            continue

        recipe_id = recipe.get("id")
        file_name = f"recipe-{recipe_id}.html"

        image_dir = os.path.join("img", "recipes", recipe_id)
        os.makedirs(image_dir, exist_ok=True)

        formatted_time = format_time(recipe.get("time", 0))
        difficulty_stars = make_stars(recipe.get("difficulty", 0))

        youtube_id = recipe.get("youtube")

        # Get uploadDate from JSON. Use default value if empty or not set.
        upload_date = recipe.get("uploadDate")
        if not upload_date or not upload_date.strip():
            upload_date = "2024-01-01"

        base_flour = 200
        base_yield = recipe.get("yield")
        ingredients_html = ""
        ingredients_ld = []
        tools_html = ""
        tools_rows_html = []
        tools_ld = []

        raw_ingredients = recipe.get("ingredients", {})

        for group, items in raw_ingredients.items():
            ingredients_html += f'<div class="onao-ingredient-group"><h3>{group}</h3></div>'

            for idx, item in enumerate(items):
                name = item.get("name", "")
                amt = item.get("amount", "")
                unit = item.get("unit", "")
                ratio = item.get("ratio")

                if ratio == 100 and amt:
                    base_flour = amt

                ingredients_ld.append(f"{name} {amt}{unit}".strip())

                ingredients_html += f'''
                <div class="ingredient-item d-flex justify-content-between mb-2">
                        <span>{name}</span><span>{amt}{unit}</span>
                </div>'''

        for tool in recipe.get("tools") or []:
            name = tool.get("name", "")
            size = tool.get("size", "")
            tool_name = f"{name} {size}".strip()
            if not tool_name:
                continue

            tools_ld.append({
                "@type": "HowToTool",
                "name": tool_name
            })
            tools_rows_html.append(f'''                            <div class="ingredient-item d-flex justify-content-between mb-2">
                                    <span>{name}</span><span>{size}</span>
                            </div>''')

        if tools_rows_html:
            tools_html = f'''
                    <div id="toolsSection" class="onao-ingredients-card shadow-sm mt-3">
                        <div class="onao-section-title">
                            <h2>型</h2>
                        </div>
                        <div id="toolsList" class="px-2">
{chr(10).join(tools_rows_html)}
                        </div>
                    </div>'''

        steps_html = ""
        instructions_ld = []
        raw_steps = recipe.get("steps", [])
        selected_step_images = (
            select_adsense_review_step_images(recipe_id, raw_steps)
            if limit_step_images else None
        )

        global_step_no = 0  # 画像ファイル名(step-N.webp)用の、ページ全体の通し番号

        for s_idx, section in enumerate(raw_steps):
            group_title = section.get("group")
            anchor_id = section.get("anchor", group_title)

            if group_title:
                steps_html += f'<div class="onao-section-title" id="{anchor_id}"><h3>{group_title}</h3></div>'

            items = section.get("items", [])
            section_steps_ld = []


            for i_idx, step_text in enumerate(items):
                display_num = i_idx + 1
                global_step_no += 1
                unique_id = f"step-{s_idx}-{i_idx}"

                # 時間表記のタイマーリンク化は recipe-detail-static.js 側で一括処理する
                processed_text = step_text

                # Split STEP text into title and description at the first double line break.
                step_parts = re.split(
                    r'<br\s*/?>\s*<br\s*/?>',
                    processed_text,
                    maxsplit=1,
                    flags=re.IGNORECASE
                )

                step_title = step_parts[0].strip()
                step_description = step_parts[1].strip() if len(step_parts) > 1 else ""
                step_description_html = (
                    f'\n                            <div class="step-description">{step_description}</div>'
                    if step_description else ""
                )

                # 手順画像：ファイルがあれば最初からHTMLに書き出す（JSに頼らない）
                step_image_html = ""
                img_rel = f"img/recipes/{recipe_id}/step-{global_step_no}.webp"

                show_step_image = (
                    selected_step_images is None
                    or global_step_no in selected_step_images
                )

                if show_step_image and os.path.exists(img_rel):
                    size = get_image_size(img_rel)
                    size_attr = f' width="{size[0]}" height="{size[1]}"' if size else ""
                    alt_title = plain_step_title(step_title) or f"手順{global_step_no}"
                    alt_text = esc("：".join([p for p in [recipe.get("name", ""), alt_title] if p]))
                    step_image_html = (
                        f'<div class="step-inserted-image mt-2 mb-2">'
                        f'<img src="{img_rel}" alt="{alt_text}"{size_attr} loading="lazy" '
                        f'style="width: 100%; max-width: 420px; height: auto; border-radius: 10px; '
                        f'box-shadow: 0 4px 12px rgba(0,0,0,0.08); display: block; margin-top: 8px;">'
                        f'</div>'
                    )
                    step_image_html = f"\n                        {step_image_html}"

                # 構造化データ用の手順（HTMLタグなし。画像があれば image も付ける）
                ld_name = to_plain_text(step_title)
                ld_text = to_plain_text(step_description) or ld_name
                # name（短い見出し）と url（その手順への直リンク）は、すべての手順に付ける
                ld_step = {
                    "@type": "HowToStep",
                    "name": ld_name or ld_text,
                    "text": ld_text,
                    "url": f"https://onaodonuts.com/{file_name}#{unique_id}",
                }
                if show_step_image and os.path.exists(img_rel):
                    ld_step["image"] = f"https://onaodonuts.com/{img_rel}"
                section_steps_ld.append(ld_step)

                steps_html += f'''
                <div class="single-preparation-step">
                    <div class="step-right-column flex-grow-1">
                        <div class="step-text" style="font-size: 1rem; font-weight: 400; line-height: 1.8; color: #5d4037;">
                            <div class="step-heading">
                                <div class="step-controls">
                                    <span class="step-number">{display_num}</span>
                                    <div class="step-check-control custom-control custom-checkbox">
                                        <input type="checkbox" class="custom-control-input step-check" id="{unique_id}" aria-label="手順{display_num}を完了とする">
                                        <label class="custom-control-label" for="{unique_id}"></label>
                                    </div>
                                </div>
                                <strong class="step-title">{step_title}</strong>
                            </div>{step_description_html}
                        </div>{step_image_html}
                    </div>
                </div>'''

            if group_title and len(raw_steps) > 1:
                instructions_ld.append({
                    "@type": "HowToSection",
                    "name": to_plain_text(group_title),
                    "itemListElement": section_steps_ld
                })
            else:
                instructions_ld.extend(section_steps_ld)

        # JSON-LD structured data
        description_plain = to_plain_text(recipe.get("description", ""))
        total_time_iso = iso_duration(recipe.get("time", 0))
        local_main = main_image_rel(recipe)
        main_image_src = local_main if local_main else f"https://img.youtube.com/vi/{youtube_id}/hqdefault.jpg"
        main_image_url = f"https://onaodonuts.com/{local_main}" if local_main else f"https://img.youtube.com/vi/{youtube_id}/hqdefault.jpg"
        main_size = get_image_size(local_main) if local_main else None
        main_image_size_attr = f' width="{main_size[0]}" height="{main_size[1]}"' if main_size else ""

        json_ld_data = {
            "@context": "https://schema.org/",
            "@type": "Recipe",
            "name": recipe.get("name"),
            "image": [
                main_image_url
            ],
            "author": {
                "@type": "Person",
                "name": "おなお",
                "url": "https://onaodonuts.com/profile.html"
            },
            "description": description_plain,
            "recipeIngredient": ingredients_ld,
            "recipeInstructions": instructions_ld,
            "video": {
                "@type": "VideoObject",
                "name": f"{recipe.get('name')}の作り方動画",
                "description": description_plain,
                "thumbnailUrl": main_image_url,
                "contentUrl": f"https://www.youtube.com/watch?v={youtube_id}",
                "embedUrl": f"https://www.youtube.com/embed/{youtube_id}",
                "uploadDate": f"{upload_date}T00:00:00+09:00"
            }
        }

        if tools_ld:
            json_ld_data["tool"] = tools_ld

        explicit_cat = str(recipe.get("recipeCategory") or "").strip()
        if explicit_cat:
            json_ld_data["recipeCategory"] = explicit_cat
        else:
            cats = _categories(recipe)
            if cats and _to_int(cats[0]) in CATEGORY_RECIPE_MAP:
                json_ld_data["recipeCategory"] = CATEGORY_RECIPE_MAP[
                    _to_int(cats[0])
                ]

        cuisine = str(recipe.get("recipeCuisine") or "").strip()
        if cuisine:
            json_ld_data["recipeCuisine"] = cuisine

        if recipe.get("uploadDate") and str(recipe.get("uploadDate")).strip():
            json_ld_data["datePublished"] = str(recipe.get("uploadDate")).strip()
        if iso_date(recipe.get("updatedDate")):
            json_ld_data["dateModified"] = iso_date(recipe.get("updatedDate"))
        if total_time_iso:
            json_ld_data["totalTime"] = total_time_iso
        if base_yield:
            y = str(base_yield).strip()
            json_ld_data["recipeYield"] = [y, f"{y}個分"] if y.isdigit() else [y]
        # 構造化データのキーワードは、サイト内検索用の "keyword"（表記ゆれを含む）とは分けて、
        # 厳選した "ldKeywords" だけを使う。無ければ keywords は出さない。
        kw = clean_keywords(recipe.get("ldKeywords"), limit=8)
        if kw:
            json_ld_data["keywords"] = ", ".join(kw)

        yield_heading = ""
        if base_yield:
            yield_heading = (
                f' <span class="yield-inline">'
                f'<span id="yieldAmount">{base_yield}</span>'
                f'<span class="yield-unit">個分</span></span>'
            )
            
        html = template_content
        html = html.replace("{{ name }}", recipe.get("name", ""))
        html = html.replace("{{ description }}", recipe.get("description", ""))
        html = html.replace("{{ youtube }}", youtube_id or "")
        html = html.replace("{{ main_image_src }}", esc(main_image_src))
        html = html.replace("{{ main_image_url }}", esc(main_image_url))
        html = html.replace("{{ main_image_size_attr }}", main_image_size_attr)
        html = html.replace("{{ file_name }}", file_name)
        html = html.replace("{{ formatted_time }}", formatted_time)
        html = html.replace("{{ difficulty_stars }}", difficulty_stars)
        html = html.replace("{{ base_flour }}", str(base_flour))
        html = html.replace("{{ yield_heading }}", yield_heading)
        html = html.replace("{{ ingredients_html }}", ingredients_html)
        html = html.replace("{{ tools_html }}", tools_html)
        html = html.replace("{{ steps_html }}", steps_html)
        html = html.replace("{{ json_ld }}", json.dumps(json_ld_data, ensure_ascii=False, indent=2).replace("</", "<\\/"))
        html = html.replace("{{ faq_json_ld }}", build_faq_json_ld(recipe))
        html = html.replace("{{ description_plain }}", esc(description_plain))

        # ページの <title> / og:title 用。seoTitle があればそれを、無ければレシピ名を使う（サイト名は自動で付く）
        seo_title = str(recipe.get("seoTitle") or "").strip() or recipe.get("name", "")
        html = html.replace("{{ seo_title }}", esc(seo_title))
        if len(seo_title) + len(" | おなおドーナツ") > 35:
            long_titles.append((recipe_id, seo_title, len(seo_title) + len(" | おなおドーナツ")))

        # 関連レシピ（固定）
        related_html = build_related_html(pick_related(recipe, recipes))

        # ヘッダー・フッター・関連レシピ・手順画像を、最初からHTMLに埋め込む。
        # data-prerendered="1" が付いている部分は、JS側では読み込み直さない。
        html = html.replace("{{ header_html }}", header_html)
        html = html.replace("{{ header_attr }}", ' data-prerendered="1"' if header_html else "")
        html = html.replace("{{ footer_html }}", footer_html)
        html = html.replace("{{ footer_attr }}", ' data-prerendered="1"' if footer_html else "")
        html = html.replace("{{ bottom_nav_html }}", bottom_nav_html)
        html = html.replace("{{ bottom_nav_attr }}", ' data-prerendered="1"' if bottom_nav_html else "")
        html = html.replace("{{ related_html }}", related_html)
        html = html.replace("{{ related_attr }}", ' data-prerendered="1"' if related_html else "")
        html = html.replace("{{ steps_attr }}", ' data-images-prerendered="1"')
        html = html.replace("{{ author_box_html }}", build_author_box(recipe))
        html = html.replace("{{ faq_html }}", build_faq_html(recipe))

        column_text = remove_recipe_column_numbers(
            recipe.get("columnHtml") or format_recipe_column(
                recipe.get("column", "")
            )
        )

        if column_text:
            html = html.replace("{% if column %}", "").replace("{% endif %}", "")
            html = html.replace("{{ column }}", column_text)
        else:
            html = re.sub(r'\{% if column %\}[\s\S]*?\{% endif %\}', '', html)

        with open(file_name, "w", encoding="utf-8") as out:
            out.write(html)

        generated_count += 1

    print(f"完了！ {generated_count} 件の静的レシピHTMLを出力しました。")

    if long_titles:
        print("\n注意: 次のタイトルは長めです（サイト名を含めて約35文字を超えると、検索結果で途中までしか表示されない目安）。")
        for rid, ttl, n in long_titles:
            print(f"  {rid}: {ttl}（{n}文字）")

    generate_sitemap(recipes)

    inject_partials_into_static_pages(header_html, footer_html, bottom_nav_html)
    inject_list_pages(recipes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate static recipe pages.")
    parser.add_argument(
        "--limit-step-images",
        action="store_true",
        help="Use the existing selection logic to keep up to three step photos per recipe.",
    )
    parser.add_argument(
        "--columns-only",
        action="store_true",
        help="Update recipe-column markup without regenerating other page content.",
    )
    args = parser.parse_args()
    if args.columns_only:
        with open("js/recipes.json", "r", encoding="utf-8") as f:
            update_recipe_columns(json.load(f))
    else:
        build_recipes(limit_step_images=args.limit_step_images)
