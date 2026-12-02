/**
 * 静的レシピページ専用スクリプト（完全修正版：動画タイムスタンプ＆タイマー連動対応）
 */

let countdown;
let timerSeconds = 0;
let initialTimerSeconds = 0;
let isTimerPaused = false;
let currentRecipeData = null;
let currentRecipeId = null;
let ytPlayer = null;
let lastVideoOriginEl = null;
let wakeLockSentinel = null;
let wakeLockEnabled = false;

document.addEventListener('DOMContentLoaded', async () => {
    // 0. HTML上にタイマーバーが無い場合、JSで自動挿入する
    injectTimerModal();

    // 1. URLから現在のレシピIDを取得
    const path = window.location.pathname;
    const match = path.match(/recipe-(v\d+)\.html/);
    currentRecipeId = match ? match[1] : null;

    if (currentRecipeId) {
        setupFavorite(currentRecipeId);
        await loadRecipeDataAndSetupFlour(currentRecipeId);
        await loadRelatedRecipes(currentRecipeId);
        loadStepImages(currentRecipeId);
    }

    // 2. 手順およびコラム内の「時間・分」をタイマー化 ＆ 「[動画 MM:SS]」をタイムスタンプ化
    enableStepLinks();
    wrapTipsColumnCards();
    moveStepVideoTimestampsToChips();

    // 3. タイマーの起動・停止ロジックをセットアップ
    setupTimer();

    // 4. チェックボックスのイベントと状態復元・リセットUI
    setupCheckEvent();
    restoreChecksState();

    // 5. 調理中の画面スリープ防止トグル（対応ブラウザのみ表示）
    setupWakeLockToggle();

    // 6. YouTube動画プレイヤーの初期化＆タイムスタンプクリック設定
    setupMutedYouTubePlayer();
    setupVideoTimestampLinks();
});

/**
 * ★ 手順およびコラム内の「〜分」「[動画 MM:SS]」を同時にリンク化する関数
 */
function enableStepLinks() {
    // 1. 手順テキスト内の処理
    const stepTexts = document.querySelectorAll('.step-text');
    stepTexts.forEach(el => {
        let text = el.innerHTML;
        
// 「4分」「1時間半」などをタイマー化（1回の置換で済ませ、二重ラップを防ぐ）
        // 「25分割」「10分量」など、単語の一部になっているものは除外
        if (!el.querySelector('.timer-link')) {
            text = text.replace(
                /(?<![\d])(\d+〜?\d*(?:時間|分)(?:半)?)(?![割量類])/g,
                '<span class="timer-link" style="color:var(--onao-green, #52ad1a); font-weight:bold; cursor:pointer; text-decoration:underline;">$1</span>'
            );
        }

        const videoMatch = text.match(/\[動画\s*(\d+:\d{2}(?::\d{2})?)\]/g);
        if (videoMatch) {
            text = text.replace(
                /\[動画\s*(\d+:\d{2}(?::\d{2})?)\]/g, 
                `<span class="video-timestamp" style="color:var(--onao-green, #52ad1a); font-weight:bold; cursor:pointer; text-decoration:underline;">[動画 $1]</span>`
            );
        }

        el.innerHTML = text;
    });

    // 2. コラム（#recipeColumn）内のタイムスタンプ処理
    const columnEl = document.getElementById('recipeColumn');
    if (columnEl) {
        let colText = columnEl.innerHTML;
        const colVideoMatch = colText.match(/\[動画\s*(\d+:\d{2}(?::\d{2})?)\]/g);
        if (colVideoMatch) {
            colText = colText.replace(
                /\[動画\s*(\d+:\d{2}(?::\d{2})?)\]/g, 
                `<span class="video-timestamp" style="color:var(--onao-green, #52ad1a); font-weight:bold; cursor:pointer; text-decoration:underline;">[動画 $1]</span>`
            );
            columnEl.innerHTML = colText;
        }
    }
}

/** 太字でマークされたTips見出しごとに、見出しと本文をカードにまとめる */
function wrapTipsColumnCards() {
    const column = document.getElementById('recipeColumn');
    if (!column || column.querySelector('.tips-column-card')) return;

    const html = column.innerHTML;
    const headingPattern = /(?:<strong\s+class="tips-column-number"[^>]*>[\s\S]*?<\/strong>\s*)?<strong\s+class="tips-column-title[^\"]*"[^>]*>[\s\S]*?<\/strong>/gi;
    const headings = [...html.matchAll(headingPattern)];
    if (!headings.length) return;

    const breakPattern = /(?:<br\s*\/?>\s*){2,}/gi;
    const trimTrailingBreaks = value => value.replace(/(?:<br\s*\/?>\s*)+$/gi, '');
    const trimLeadingBreaks = value => value.replace(/^(?:\s*<br\s*\/?>)+/i, '');

    let intro = trimTrailingBreaks(html.slice(0, headings[0].index));
    let cards = '';

    headings.forEach((heading, index) => {
        const start = heading.index;
        let end = index + 1 < headings.length ? headings[index + 1].index : html.length;

        // 最後のコツとまとめの間にある段落区切りでカードを閉じ、まとめを外に残す。
        if (index === headings.length - 1) {
            let lastBreak = -1;
            for (const match of html.slice(start).matchAll(breakPattern)) {
                lastBreak = start + match.index;
            }
            if (lastBreak > start + heading[0].length) end = lastBreak;
        }

        const cardContent = trimTrailingBreaks(html.slice(start, end));
        if (cardContent) {
            cards += `<div class="search-intro-card tips-column-card">${cardContent}</div>`;
        }
    });

    const lastHeading = headings[headings.length - 1];
    let summaryStart = html.length;
    for (const match of html.slice(lastHeading.index).matchAll(breakPattern)) {
        const candidate = lastHeading.index + match.index;
        if (candidate > lastHeading.index + lastHeading[0].length) summaryStart = candidate;
    }
    const summary = summaryStart < html.length
        ? trimLeadingBreaks(html.slice(summaryStart))
        : '';

    column.innerHTML = [intro, cards, summary].filter(Boolean).join('');
}

/** タイトル内の動画時刻を、タイトル直下のクリック可能なチップに移す */
function moveStepVideoTimestampsToChips() {
    document.querySelectorAll('#stepsSection .step-heading').forEach(heading => {
        const title = heading.querySelector('.step-title');
        if (!title || heading.querySelector('.step-video-chip')) return;

        const match = title.textContent.match(/[（(]?\s*\[動画\s*(\d+:\d{2}(?::\d{2})?)\]\s*[)）]?/);
        if (!match) return;

        title.textContent = title.textContent.replace(match[0], '').trim();

        const chip = document.createElement('span');
        chip.className = 'video-timestamp step-video-chip';
        chip.textContent = `動画 ${match[1]}`;
        chip.setAttribute('role', 'link');
        chip.setAttribute('tabindex', '0');
        chip.setAttribute('aria-label', `動画 ${match[1]} から再生`);
        chip.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                chip.click();
            }
        });
        heading.appendChild(chip);
    });
}

/**
 * ★ タイムスタンプをクリックしたときにYouTubeを指定時間にジャンプさせる処理
 */
function setupVideoTimestampLinks() {
    const videoContainer = document.getElementById('videoContainer');
    let returnBar = document.getElementById('videoReturnBar');

    if (videoContainer && !returnBar) {
        returnBar = document.createElement('div');
        returnBar.id = 'videoReturnBar';
        returnBar.className = 'onao-video-return-bar';
        returnBar.hidden = true;
        returnBar.innerHTML = `
            <button type="button" id="backToStepBtn" class="onao-back-to-step-btn">
                <i class="fa-solid fa-arrow-up" aria-hidden="true"></i>
                <span>さっきの手順に戻る</span>
            </button>
        `;
        videoContainer.insertAdjacentElement('afterend', returnBar);

        const backBtn = returnBar.querySelector('#backToStepBtn');
        backBtn.addEventListener('click', () => {
            if (lastVideoOriginEl && document.body.contains(lastVideoOriginEl)) {
                lastVideoOriginEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            returnBar.hidden = true;
        });
    }

    document.addEventListener('click', (e) => {
        const target = e.target.closest('.video-timestamp');
        if (!target) return;

        e.preventDefault();
        const text = target.innerText;
        const match = text.match(/(\d+:\d{2}(?:\:\d{2})?)/);
        if (!match) return;

        // 元の位置へ戻れるよう、クリックされた手順またはセクションを記憶
        lastVideoOriginEl = target.closest('.single-preparation-step, #recipeColumn') || target;

        const timeStr = match[1];
        const seconds = convertVideoTimeToSeconds(timeStr);

        // iframeのsrcを書き換えて指定秒数へジャンプ＆自動再生させる
        const iframe = document.querySelector('#videoContainer iframe');
        if (iframe) {
            let src = iframe.src.split('&start=')[0].split('?start=')[0];
            const separator = src.includes('?') ? '&' : '?';
            iframe.src = `${src}${separator}start=${seconds}&autoplay=1`;

            if (videoContainer) {
                videoContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            if (returnBar) {
                returnBar.hidden = false;
            }
        }
    });
}

/**
 * 動画の時間文字列を秒数に変換するヘルパー
 */
function convertVideoTimeToSeconds(timeStr) {
    const parts = timeStr.trim().split(':').map(Number);
    if (parts.length === 3) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
        return parts[0] * 60 + parts[1];
    } else if (parts.length === 1 && !isNaN(parts[0])) {
        return parts[0];
    }
    return 0;
}

/**
 * 手順画像の自動挿入処理
 */
function loadStepImages(recipeId) {
    // build.py が画像をHTMLに書き出し済みなら、JSでの挿入は不要
    const stepsListEl = document.getElementById('stepsList');
    if (stepsListEl && stepsListEl.dataset.imagesPrerendered === '1') return;

    const stepItems = document.querySelectorAll('.single-preparation-step');

    stepItems.forEach((stepEl, index) => {
        const stepNum = index + 1;
        const imgPath = `img/recipes/${recipeId}/step-${stepNum}.webp`;

        const img = new Image();
        img.src = imgPath;

        img.onload = () => {
            const textContainer = stepEl.querySelector('.step-right-column') || stepEl.querySelector('.step-text')?.parentElement;

            if (textContainer && !textContainer.querySelector('.step-inserted-image')) {
                // 手順の見出し（<strong>）から alt を作る。「[動画 09:20]」は除く
                const titleEl = stepEl.querySelector('.step-text strong');
                const title = (titleEl ? titleEl.textContent : '')
                    .replace(/[（(]?\[動画[^\]]*\][）)]?/g, '')
                    .trim();
                const recipeName = (document.getElementById('recipeTitle')?.textContent || '').trim();
                const altText = [recipeName, title || `手順${stepNum}`].filter(Boolean).join('：');

                const imgDiv = document.createElement('div');
                imgDiv.className = 'step-inserted-image mt-2 mb-2';

                const imgEl = document.createElement('img');
                imgEl.src = imgPath;
                imgEl.alt = altText;
                imgEl.loading = 'lazy';
                imgEl.style.cssText = 'width: 100%; max-width: 420px; height: auto; border-radius: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); display: block; margin-top: 8px;';

                imgDiv.appendChild(imgEl);
                textContainer.appendChild(imgDiv);
            }
        };

        img.onerror = () => {};
    });
}

/**
 * 埋め込みYouTube動画をAPI化して確実に初期消音（Mute）に設定する関数
 */
function setupMutedYouTubePlayer() {
    const iframe = document.querySelector('#videoContainer iframe');
    if (!iframe) return;

    iframe.id = 'recipeYoutubeIframe';

    let src = iframe.src;
    if (!src.includes('enablejsapi=1')) {
        src += (src.includes('?') ? '&' : '?') + 'enablejsapi=1&mute=1';
        iframe.src = src;
    }
}

/**
 * フローティングタイマー用HTMLを動的にページへ注入する関数
 */
function injectTimerModal() {
    if (document.getElementById('recipeTimer')) return;

    const modalHtml = `
    <div id="recipeTimer" class="onao-floating-timer" role="region" aria-label="調理タイマー">
        <div class="onao-timer-row">
            <div class="onao-timer-info">
                <span id="timerLabel" class="onao-timer-label">タイマー</span>
                <div id="timerDisplay">00:00</div>
                <div id="timerFinishedMessage" style="display:none;">時間になりました！</div>
            </div>
            <div class="onao-timer-actions">
                <button type="button" id="timerPause" class="onao-timer-btn onao-timer-btn-primary">一時停止</button>
                <button type="button" id="timerStop" class="onao-timer-btn">リセット</button>
                <button type="button" id="timerClose" class="onao-timer-btn" aria-label="タイマーを閉じる">×</button>
            </div>
        </div>
    </div>`;

    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

/**
 * recipes.json を読み込んで粉量に応じた材料数値を動的計算・更新する処理
 */
async function loadRecipeDataAndSetupFlour(recipeId) {
    const flourInput = document.getElementById('flourAmount');
    if (!flourInput) return;

    try {
        const response = await fetch('js/recipes.json');
        if (!response.ok) return;

        const recipes = await response.json();
        currentRecipeData = recipes.find(r => r.id === recipeId);

        if (!currentRecipeData) return;

        // 【修正版】セクション名と粉名の部分一致キーワードリスト
        const targetSections = ["生地", "湯種"];
        const targetFlours = ["強力粉", "薄力粉", "小麦粉", "米粉", "全粒粉", "リスドォル", "中力粉", "準強力粉", "ライ麦粉"];

        let totalFlourBase = 0;

        if (currentRecipeData.ingredients) {
            for (const sectionName in currentRecipeData.ingredients) {
                // セクション名の部分一致判定
                const isTargetSection = targetSections.some(sec => sectionName && sectionName.includes(sec));
                if (!isTargetSection) continue;

                const ingredients = currentRecipeData.ingredients[sectionName];
                if (ingredients && Array.isArray(ingredients)) {
                    ingredients.forEach(ing => {
                        // 粉名の部分一致判定
                        const isTargetFlour = targetFlours.some(f => ing.name && ing.name.includes(f));

                        if (isTargetFlour && typeof ing.amount === 'number') {
                            totalFlourBase += ing.amount;
                        }
                    });
                }
            }
        }

        // 粉が一つも見つからなかった場合は 200g を基準とする
        if (totalFlourBase === 0) totalFlourBase = 200;

        flourInput.value = totalFlourBase;
        updateIngredientsDisplay(totalFlourBase, totalFlourBase);

        // 粉量が変わったときのイベント
        flourInput.oninput = (e) => {
            const val = parseFloat(e.target.value) || 0;
            updateIngredientsDisplay(val, totalFlourBase);
        };
        // ＋／−ボタン（スマホ・タブレット対応）
        document.querySelectorAll('.flour-step-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const step = Number(btn.dataset.step) || 0;
                const current = parseFloat(flourInput.value) || 0;
                const next = Math.max(10, Math.round((current + step) * 10) / 10);
                flourInput.value = next;
                updateIngredientsDisplay(next, totalFlourBase);
            });
        });
    } catch (error) {
        console.error("Flour Calc Setup Error:", error);
    }
}

/**
 * 入力された粉の量に応じて画面上の材料数値を更新する関数
 */
function updateIngredientsDisplay(currentFlourVal, baseAmount) {
    if (!currentRecipeData || !currentRecipeData.ingredients) return;

    const listDiv = document.getElementById('ingredientsList');
    if (!listDiv) return;

    const multiplier = baseAmount > 0 ? (currentFlourVal / baseAmount) : 1;

const yieldAmount = document.getElementById('yieldAmount');
const baseYield = Number(currentRecipeData.yield);

if (yieldAmount && baseYield > 0) {
    const y = Math.round(baseYield * multiplier * 10) / 10;   // 小数第一位で四捨五入
    yieldAmount.textContent = y;

    yieldAmount.classList.remove('yield-pop');
    void yieldAmount.offsetWidth;
    yieldAmount.classList.add('yield-pop');
}

    let html = "";
    for (const group in currentRecipeData.ingredients) {
        html += `<div class="onao-ingredient-group"><h3>${group}</h3></div>`;
        
        currentRecipeData.ingredients[group].forEach((item, index) => {
            let amt;
            if (item.ratio !== undefined && item.ratio !== "" && typeof item.amount === 'number') {
                amt = Math.round((item.amount * multiplier) * 10) / 10;
            } else {
                amt = item.amount || "";
            }

            const unit = item.unit || "";
            const id = `check-${group.replace(/\s+/g, '')}-${index}`;
            
            html += `
                <div class="custom-control custom-checkbox d-flex align-items-center mb-2">
                    <input type="checkbox" class="custom-control-input ingredient-check" id="${id}">
                    <label class="custom-control-label d-flex justify-content-between w-100" for="${id}" style="cursor:pointer; padding-left:30px;">
                        <span>${item.name}</span><span>${amt}${unit}</span>
                    </label>
                </div>`;
        });
    }
    listDiv.innerHTML = html;

    // 粉量計算での再描画後もチェック状態を維持する
    restoreIngredientChecksOnly();
    updateCheckResetButtons();
}

/**
 * フローティングタイマー機能（裏で動かしたまま手順を確認可能）
 */
function formatTimerClock(totalSec) {
    const safeSec = Math.max(0, totalSec);
    const hrs = Math.floor(safeSec / 3600);
    const mins = Math.floor((safeSec % 3600) / 60);
    const secs = safeSec % 60;
    if (hrs > 0) {
        return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function setupTimer() {
    const handleTimerClick = (e) => {
        const target = e.target.closest('.timer-link');
        if (!target) return;

        if (e.type === 'touchend') {
            e.preventDefault();
        }

        const fullText = target.innerText.trim();
        let totalSeconds = 0;

        const numMatch = fullText.match(/\d+/);
        if (!numMatch) return;
        const num = parseInt(numMatch[0], 10);

        if (fullText.includes('時間')) {
            totalSeconds = num * 3600;
            if (fullText.includes('半')) totalSeconds += 1800;
        } else if (fullText.includes('分')) {
            totalSeconds = num * 60;
            if (fullText.includes('半')) totalSeconds += 30;
        }

        if (totalSeconds > 0) {
            startTimer(totalSeconds, fullText);
        }
    };

    let isTouched = false;
    document.addEventListener('touchend', (e) => {
        if (!e.target.closest('.timer-link')) return;
        isTouched = true;
        handleTimerClick(e);
        setTimeout(() => { isTouched = false; }, 500);
    }, { passive: false });

    document.addEventListener('click', (e) => {
        if (!isTouched) {
            handleTimerClick(e);
        }
    });

    const pauseBtn = document.getElementById('timerPause');
    const stopBtn = document.getElementById('timerStop');
    const closeBtn = document.getElementById('timerClose');

    if (pauseBtn) {
        pauseBtn.onclick = () => {
            if (timerSeconds <= 0 && initialTimerSeconds > 0) {
                const labelEl = document.getElementById('timerLabel');
                startTimer(initialTimerSeconds, labelEl ? labelEl.textContent : 'タイマー');
                return;
            }
            isTimerPaused = !isTimerPaused;
            pauseBtn.textContent = isTimerPaused ? '再開' : '一時停止';
        };
    }

    if (stopBtn) {
        stopBtn.onclick = () => {
            clearInterval(countdown);
            isTimerPaused = true;
            timerSeconds = initialTimerSeconds;
            const timerOverlay = document.getElementById('recipeTimer');
            const display = document.getElementById('timerDisplay');
            const msgEl = document.getElementById('timerFinishedMessage');
            if (timerOverlay) timerOverlay.classList.remove('is-finished');
            if (display) {
                display.style.display = 'block';
                display.textContent = formatTimerClock(timerSeconds);
            }
            if (msgEl) msgEl.style.display = 'none';
            if (pauseBtn) pauseBtn.textContent = 'スタート';
        };
    }

    if (closeBtn) {
        closeBtn.onclick = () => {
            clearInterval(countdown);
            isTimerPaused = false;
            const timerOverlay = document.getElementById('recipeTimer');
            if (timerOverlay) {
                timerOverlay.style.display = 'none';
                timerOverlay.classList.remove('is-finished');
            }
            const display = document.getElementById('timerDisplay');
            const msgEl = document.getElementById('timerFinishedMessage');
            if (display) display.style.display = 'block';
            if (msgEl) msgEl.style.display = 'none';
        };
    }
}

function startTimer(seconds, labelText = 'タイマー') {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
            const tempCtx = new AudioCtx();
            tempCtx.resume();
        }
    } catch (e) {}

    const timerOverlay = document.getElementById('recipeTimer');
    const labelEl = document.getElementById('timerLabel');
    const display = document.getElementById('timerDisplay');
    const msgEl = document.getElementById('timerFinishedMessage');
    const pauseBtn = document.getElementById('timerPause');

    initialTimerSeconds = seconds;
    timerSeconds = seconds;
    isTimerPaused = false;

    if (timerOverlay) {
        timerOverlay.classList.remove('is-finished');
        timerOverlay.style.display = 'flex';
    }
    if (labelEl) labelEl.textContent = labelText;
    if (display) {
        display.style.display = 'block';
        display.textContent = formatTimerClock(timerSeconds);
    }
    if (msgEl) msgEl.style.display = 'none';
    if (pauseBtn) pauseBtn.textContent = '一時停止';

    clearInterval(countdown);

    countdown = setInterval(() => {
        if (isTimerPaused) return;

        timerSeconds--;
        if (display) {
            display.textContent = formatTimerClock(timerSeconds);
        }

        if (timerSeconds <= 0) {
            clearInterval(countdown);
            playTimerSound();
            if (navigator.vibrate) {
                try { navigator.vibrate([200, 100, 200]); } catch (e) {}
            }

            if (timerOverlay) timerOverlay.classList.add('is-finished');
            if (display) display.style.display = 'none';
            if (msgEl) msgEl.style.display = 'block';
            if (pauseBtn) pauseBtn.textContent = 'もう一度';
        }
    }, 1000);
}

function playTimerSound() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const context = new AudioCtx();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        
        oscillator.connect(gain);
        gain.connect(context.destination);
        
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(880, context.currentTime);
        gain.gain.setValueAtTime(0.3, context.currentTime);
        
        oscillator.start();
        oscillator.stop(context.currentTime + 0.5);
    } catch (e) {}
}

/**
 * 関連レシピの読み込み
 */
async function loadRelatedRecipes(currentId) {
    const relatedDiv = document.getElementById('relatedRecipes');
    if (!relatedDiv) return;
    // build.py が関連レシピをHTMLに書き出し済みなら、JSでは差し替えない
    if (relatedDiv.dataset.prerendered === '1') return;

    try {
        const response = await fetch('js/recipes.json');
        if (!response.ok) return;
        
        const allRecipes = await response.json();
        const currentRecipe = allRecipes.find(r => r.id === currentId);

        if (!currentRecipe) return;

        let related = allRecipes.filter(r => {
            return r.id !== currentId && 
                   !r.isShort && 
                   r.category && currentRecipe.category &&
                   r.category.some(cat => currentRecipe.category.includes(cat));
        });

        if (related.length < 3) {
            const others = allRecipes.filter(r => r.id !== currentId && !r.isShort);
            related = [...new Set([...related, ...others])];
        }

        related.sort(() => Math.random() - 0.5);
        const pickup = related.slice(0, 3);

        if (pickup.length === 0) {
            relatedDiv.innerHTML = '<p class="ml-3 text-muted">関連レシピはまだありません</p>';
            return;
        }

        let html = "";
        pickup.forEach(r => {
            html += `
                <div class="col-12 col-sm-4 mb-4">
                    <div class="onao-related-card" style="cursor:pointer;" onclick="location.href='recipe-${r.id}.html'">
                        <div class="onao-related-thumb" style="position: relative; overflow: hidden; background: #000;">
                            <img src="https://img.youtube.com/vi/${r.youtube}/hqdefault.jpg" 
                                 alt="${r.name}の完成写真" 
                                 loading="lazy"
                                 style="width: 100%; height: 100%; object-fit: cover; transform: scale(1.4); transform-origin: center;"
                                 onerror="this.src='https://img.youtube.com/vi/${r.youtube}/mqdefault.jpg';">
                        </div>
                        <div class="onao-related-body">
                            <h3 style="font-size:1rem; margin-top:10px; color:#4b3e2a;">${r.name}</h3>
                        </div>
                    </div>
                </div>`;
        });
        relatedDiv.innerHTML = html;

    } catch (error) {}
}

/**
 * お気に入り機能
 */
function setupFavorite(recipeId) {
    const faveBtn = document.getElementById('faveBtn');
    const faveIcon = document.getElementById('faveIcon');
    if (!faveBtn || !faveIcon) return;

    let favorites = JSON.parse(localStorage.getItem('onao_favorites') || '[]');
    
    const updateFaveUI = (isFav) => {
        if (isFav) {
            faveBtn.classList.add('active');
            faveIcon.classList.replace('fa-regular', 'fa-solid');
            faveIcon.style.color = '#ff6b6b';
        } else {
            faveBtn.classList.remove('active');
            faveIcon.classList.replace('fa-solid', 'fa-regular');
            faveIcon.style.color = '#ccc';
        }
    };

    updateFaveUI(favorites.includes(recipeId));

    faveBtn.onclick = function() {
        favorites = JSON.parse(localStorage.getItem('onao_favorites') || '[]');
        const index = favorites.indexOf(recipeId);
        if (index > -1) {
            favorites.splice(index, 1);
            updateFaveUI(false);
        } else {
            favorites.push(recipeId);
            updateFaveUI(true);
        }
        localStorage.setItem('onao_favorites', JSON.stringify(favorites));
    };
}

/**
 * チェックボックスの打ち消し線・状態保存・リセットボタン管理
 */
let checkEventBound = false;

function getChecksStorageKey() {
    return currentRecipeId ? `onao_recipe_checks_${currentRecipeId}` : null;
}

function readChecksState() {
    const key = getChecksStorageKey();
    if (!key) return { ingredients: [], steps: [] };
    try {
        const raw = JSON.parse(localStorage.getItem(key) || '{}');
        return {
            ingredients: Array.isArray(raw.ingredients) ? raw.ingredients : [],
            steps: Array.isArray(raw.steps) ? raw.steps : []
        };
    } catch (e) {
        return { ingredients: [], steps: [] };
    }
}

function saveChecksState() {
    const key = getChecksStorageKey();
    if (!key) return;
    const ingredients = [...document.querySelectorAll('.ingredient-check:checked')]
        .map(el => el.id)
        .filter(Boolean);
    const steps = [...document.querySelectorAll('.step-check:checked')]
        .map(el => el.id)
        .filter(Boolean);
    try {
        if (ingredients.length === 0 && steps.length === 0) {
            localStorage.removeItem(key);
        } else {
            localStorage.setItem(key, JSON.stringify({ ingredients, steps }));
        }
    } catch (e) {}
}

function applyCheckVisual(inputEl) {
    if (inputEl.classList.contains('step-check')) {
        const stepText = inputEl.closest('.single-preparation-step')?.querySelector('.step-text');
        if (stepText) {
            stepText.classList.toggle('checked-item', inputEl.checked);
        }
    } else if (inputEl.classList.contains('ingredient-check')) {
        const label = inputEl.parentElement?.querySelector('label');
        if (label) {
            label.classList.toggle('checked-item', inputEl.checked);
        }
    }
}

function restoreIngredientChecksOnly() {
    const saved = new Set(readChecksState().ingredients);
    document.querySelectorAll('.ingredient-check').forEach(check => {
        check.checked = saved.has(check.id);
        applyCheckVisual(check);
    });
}

function restoreChecksState() {
    const state = readChecksState();
    const savedIng = new Set(state.ingredients);
    const savedSteps = new Set(state.steps);

    document.querySelectorAll('.ingredient-check').forEach(check => {
        check.checked = savedIng.has(check.id);
        applyCheckVisual(check);
    });

    document.querySelectorAll('.step-check').forEach(check => {
        check.checked = savedSteps.has(check.id);
        applyCheckVisual(check);
    });

    updateCheckResetButtons();
}

function ensureResetButton(containerId, selector, btnId, labelText) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    let wrap = container.querySelector(`#${btnId}-wrap`);
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = `${btnId}-wrap`;
        wrap.className = 'onao-check-reset-wrap';
        wrap.hidden = true;
        wrap.innerHTML = `<button type="button" id="${btnId}" class="onao-check-reset-btn"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> ${labelText}</button>`;
        container.appendChild(wrap);

        wrap.querySelector('button').addEventListener('click', () => {
            document.querySelectorAll(selector).forEach(check => {
                check.checked = false;
                applyCheckVisual(check);
            });
            saveChecksState();
            updateCheckResetButtons();
        });
    }
    return wrap;
}

function updateCheckResetButtons() {
    const ingWrap = ensureResetButton('ingredientsList', '.ingredient-check', 'resetIngredientsBtn', '材料のチェックを外す');
    if (ingWrap) {
        ingWrap.hidden = document.querySelectorAll('.ingredient-check:checked').length === 0;
    }

    const stepsWrap = ensureResetButton('stepsList', '.step-check', 'resetStepsBtn', '手順のチェックを外す');
    if (stepsWrap) {
        stepsWrap.hidden = document.querySelectorAll('.step-check:checked').length === 0;
    }
}

function setupCheckEvent() {
    if (checkEventBound) return;
    checkEventBound = true;

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        if (!target.classList.contains('step-check') && !target.classList.contains('ingredient-check')) return;

        applyCheckVisual(target);
        saveChecksState();
        updateCheckResetButtons();
    });
}

/**
 * 調理中の画面スリープ防止（Wake Lock API）トグル
 */
function setupWakeLockToggle() {
    if (!('wakeLock' in navigator)) return;
    const mainRow = document.querySelector('.onao-recipe-main-row');
    if (!mainRow || document.getElementById('wakeLockToggleBtn')) return;

    const bar = document.createElement('div');
    bar.className = 'onao-cook-utility-bar';
    bar.innerHTML = `
        <button type="button" id="wakeLockToggleBtn" class="onao-wakelock-btn" role="switch" aria-checked="false">
            <span class="onao-wakelock-title">
                <i class="fa-regular fa-sun" aria-hidden="true"></i>
                <span>画面を暗くしない</span>
            </span>
            <span class="onao-wakelock-switch" aria-hidden="true">
                <span class="onao-wakelock-track">
                    <span class="onao-wakelock-thumb"></span>
                </span>
                <span class="onao-wakelock-state">OFF</span>
            </span>
        </button>
    `;
    mainRow.insertAdjacentElement('beforebegin', bar);

    const btn = bar.querySelector('#wakeLockToggleBtn');
    const stateLabel = btn.querySelector('.onao-wakelock-state');
    const icon = btn.querySelector('i');
    const updateUI = (active) => {
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
        if (stateLabel) {
            stateLabel.textContent = active ? 'ON' : 'OFF';
        }
        if (icon) {
            icon.classList.toggle('fa-solid', active);
            icon.classList.toggle('fa-regular', !active);
        }
    };

    const acquireWakeLock = async () => {
        try {
            wakeLockSentinel = await navigator.wakeLock.request('screen');
            wakeLockSentinel.addEventListener('release', () => {
                wakeLockSentinel = null;
                if (!wakeLockEnabled) updateUI(false);
            });
            updateUI(true);
        } catch (err) {
            wakeLockEnabled = false;
            updateUI(false);
        }
    };

    btn.addEventListener('click', async () => {
        wakeLockEnabled = !wakeLockEnabled;
        if (wakeLockEnabled) {
            await acquireWakeLock();
        } else {
            if (wakeLockSentinel) {
                try { await wakeLockSentinel.release(); } catch (e) {}
                wakeLockSentinel = null;
            }
            updateUI(false);
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && wakeLockEnabled && !wakeLockSentinel) {
            acquireWakeLock();
        }
    });
}

/**
 * コラムの「続きを読む」開閉処理
 */
document.addEventListener("DOMContentLoaded", function() {
    const recipeDescription = document.getElementById("recipeDescription");
    const readMoreBtn = document.getElementById("readMoreBtn");

    if (recipeDescription && readMoreBtn) {
        if (recipeDescription.scrollHeight > 95) {
            readMoreBtn.style.display = "block";
        } else {
            readMoreBtn.style.display = "none";
        }

        readMoreBtn.addEventListener("click", function() {
            recipeDescription.classList.toggle("open");
            
            if (recipeDescription.classList.contains("open")) {
                readMoreBtn.textContent = "閉じる";
            } else {
                readMoreBtn.textContent = "続きを読む";
            }
        });
    }
});
