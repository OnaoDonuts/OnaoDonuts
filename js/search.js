/**
 * search.js - 最終修正版（お気に入りボタン復旧・シンプルハートデザイン）
 */

let currentCategory = "0";
let recipeDataPromise = null;
let recipeDataCache = null;
let showingFavoritesOnly = false;

function loadRecipeData() {
    if (!recipeDataPromise) {
        recipeDataPromise = fetch('js/recipes.json')
            .then(response => {
                if (!response.ok) throw new Error(`レシピデータの読み込みに失敗しました: ${response.status}`);
                return response.json();
            })
            .then(data => {
                recipeDataCache = data;
                return data;
            })
            .catch(error => {
                recipeDataPromise = null;
                throw error;
            });
    }

    return recipeDataPromise;
}

function syncFavoriteHearts() {
    const favorites = new Set(JSON.parse(localStorage.getItem('onao_favorites')) || []);

    document.querySelectorAll('#results .rs-link').forEach(link => {
        const recipeId = link.getAttribute('href')?.match(/^recipe-(v\d+)\.html$/)?.[1];
        const heart = link.querySelector('.zukan-heart');
        const icon = heart?.querySelector('.fa-heart');
        if (!recipeId || !heart || !icon) return;

        const isFavorite = favorites.has(recipeId);
        icon.classList.toggle('fa-solid', isFavorite);
        icon.classList.toggle('active', isFavorite);
        icon.classList.toggle('fa-regular', !isFavorite);
        icon.classList.toggle('inactive', !isFavorite);
        heart.onclick = event => toggleFavorite(event, recipeId);
    });
}

function refreshRecipeSearchAfterRestore() {
    if (showingFavoritesOnly) {
        fetchAndDisplayRecipes(
            document.getElementById('searchInput')?.value || '',
            currentCategory
        );
        return;
    }

    syncFavoriteHearts();
}

function formatTime(totalMinutes) {
    if (!totalMinutes || totalMinutes === "0" || totalMinutes === "") return '---';
    const mins = parseInt(totalMinutes);
    const hours = Math.floor(mins / 60);
    const minutes = mins % 60;
    const displayMins = String(minutes).padStart(2, '0');
    return `${hours}h ${displayMins}m`;
}

function syncRecipeFilterChips(selectId = null) {
    const selectIds = selectId ? [selectId] : ['categoryFilter', 'timeFilter', 'difficultyFilter', 'sortOrder'];
    selectIds.forEach(id => {
        const select = document.getElementById(id);
        if (!select) return;

        document.querySelectorAll(`.recipe-filter-chip[data-filter-select="${id}"]`).forEach(chip => {
            const isSelected = chip.dataset.filterValue === select.value;
            chip.classList.toggle('is-active', isSelected);
            chip.setAttribute('aria-pressed', String(isSelected));
        });
    });

    const filterDefaults = {
        categoryFilter: '0',
        timeFilter: 'all',
        difficultyFilter: 'all',
        sortOrder: 'newest'
    };
    const activeCount = Object.entries(filterDefaults).reduce((count, [id, defaultValue]) => {
        const select = document.getElementById(id);
        return count + (select && select.value !== defaultValue ? 1 : 0);
    }, 0);
    const filterPanel = document.getElementById('recipeFilters');
    const countLabel = document.getElementById('activeFilterCount');
    filterPanel?.classList.toggle('has-active-filters', activeCount > 0);
    if (countLabel) {
        countLabel.textContent = activeCount > 0 ? `(${activeCount})` : '';
        countLabel.hidden = activeCount === 0;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const searchInput = document.getElementById('searchInput');
    const clearBtn = document.getElementById('clearSearch');
    const categoryFilter = document.getElementById('categoryFilter');
    const filterControls = ['timeFilter', 'difficultyFilter', 'sortOrder']
        .map(id => document.getElementById(id))
        .filter(Boolean);
    const searchForm = document.getElementById('searchForm');
    
    const urlParams = new URLSearchParams(window.location.search);
    const catParam = urlParams.get('cat');    
    const searchParam = urlParams.get('search'); 
    const showAllRecipes = urlParams.get('all') === '1';
    let initialQuery = "";

    if (showAllRecipes) {
        currentCategory = "0";
        if (searchInput) searchInput.value = "";
    } else if (catParam || searchParam) {
        currentCategory = catParam || "0";
        initialQuery = searchParam || "";
        if (searchInput) {
            searchInput.value = initialQuery;
            sessionStorage.setItem('lastSearchQuery', initialQuery);
        }
        sessionStorage.setItem('lastCategory', currentCategory);
    } 
    else {
        initialQuery = sessionStorage.getItem('lastSearchQuery') || "";
        currentCategory = sessionStorage.getItem('lastCategory') || "0";
        if (searchInput) searchInput.value = initialQuery;
    }

    if (categoryFilter) categoryFilter.value = currentCategory;
    syncRecipeFilterChips();
    if (initialQuery || currentCategory !== "0") {
        fetchAndDisplayRecipes(initialQuery, currentCategory);
    } else {
        syncFavoriteHearts();
    }

    document.querySelectorAll('.recipe-filter-chip[data-filter-select]').forEach(chip => {
        chip.addEventListener('click', () => {
            const select = document.getElementById(chip.dataset.filterSelect);
            if (!select || select.value === chip.dataset.filterValue) return;

            select.value = chip.dataset.filterValue;
            syncRecipeFilterChips(select.id);
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
    });

    if (searchInput) {
        let timeoutId;
        searchInput.addEventListener('input', () => {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(() => {
                sessionStorage.setItem('lastSearchQuery', searchInput.value);
                fetchAndDisplayRecipes(searchInput.value, currentCategory);
            }, 300); 
        });
    }

    if (searchForm && searchInput) {
        searchForm.addEventListener('submit', event => {
            event.preventDefault();
            sessionStorage.setItem('lastSearchQuery', searchInput.value);
            fetchAndDisplayRecipes(searchInput.value, currentCategory);
        });
    }

    if (categoryFilter) {
        categoryFilter.addEventListener('change', () => {
            currentCategory = categoryFilter.value;
            sessionStorage.setItem('lastCategory', currentCategory);
            fetchAndDisplayRecipes(searchInput?.value || '', currentCategory);
        });
    }

    filterControls.forEach(control => {
        control.addEventListener('change', () => {
            fetchAndDisplayRecipes(searchInput?.value || '', currentCategory);
        });
    });
    
    if (clearBtn && searchInput) {
        clearBtn.addEventListener('click', () => {
            searchInput.value = "";
            currentCategory = "0";
            if (categoryFilter) categoryFilter.value = "0";
            [['timeFilter', 'all'], ['difficultyFilter', 'all'], ['sortOrder', 'newest']]
                .forEach(([id, value]) => {
                    const control = document.getElementById(id);
                    if (control) control.value = value;
                });
            syncRecipeFilterChips();
            sessionStorage.setItem('lastSearchQuery', "");
            sessionStorage.setItem('lastCategory', "0");
            fetchAndDisplayRecipes("", "0");
        });
    }
});

/**
 * メインの検索・表示関数
 */
async function fetchAndDisplayRecipes(query = "", category = "0") {
    try {
        const data = await loadRecipeData();
        
        const resultsDiv = document.getElementById('results');
        const countSpan = document.getElementById('searchCount');
        const noResultsMsg = document.getElementById('noResults');
        if (!resultsDiv) return;

        const recipes = [...data];

        const toKatakana = (str) => str.replace(/[ぁ-ん]/g, s => String.fromCharCode(s.charCodeAt(0) + 0x60));

        const currentFavorites = JSON.parse(localStorage.getItem('onao_favorites')) || [];
        const favoritesOnly = document.getElementById('savedRecipesTab')?.classList.contains('is-active') || false;
        showingFavoritesOnly = favoritesOnly;
        const timeFilter = document.getElementById('timeFilter')?.value || 'all';
        const difficultyFilter = document.getElementById('difficultyFilter')?.value || 'all';
        const sortOrder = document.getElementById('sortOrder')?.value || 'newest';

        const filtered = recipes.filter(recipe => {
            if (recipe.isShort === true) return false;
            let matchesCategory = category === "0" || (Array.isArray(recipe.category) ? recipe.category : [recipe.category]).some(c => String(c) === String(category));
            if (!matchesCategory || (favoritesOnly && !currentFavorites.includes(recipe.id))) return false;

            const totalMinutes = parseInt(recipe.time, 10);
            if (timeFilter === 'under-120' && (!Number.isFinite(totalMinutes) || totalMinutes > 120)) return false;
            if (timeFilter === '120-180' && (!Number.isFinite(totalMinutes) || totalMinutes <= 120 || totalMinutes > 180)) return false;
            if (timeFilter === 'over-180' && (!Number.isFinite(totalMinutes) || totalMinutes <= 180)) return false;

            const difficulty = parseInt(recipe.difficulty, 10) || 0;
            if (difficultyFilter === 'easy' && (difficulty < 1 || difficulty > 2)) return false;
            if (difficultyFilter === 'medium' && difficulty !== 3) return false;
            if (difficultyFilter === 'hard' && (difficulty < 4 || difficulty > 5)) return false;

            let allIngs = [];
            if (recipe.ingredients) {
                Object.keys(recipe.ingredients).forEach(key => {
                    const group = recipe.ingredients[key];
                    if (Array.isArray(group)) group.forEach(item => { if (item && item.name) allIngs.push(item.name); });
                });
            }
            recipe._ingNames = allIngs.join(', ');

            const q = query.toLowerCase().trim();
            if (!q) return true;

            const keywordStr = Array.isArray(recipe.keyword) ? recipe.keyword.join(' ') : (recipe.keyword || "");
            const searchTarget = toKatakana([recipe.name, recipe.title, recipe.comment, recipe._ingNames, keywordStr].join(' ').toLowerCase());
            const keywords = toKatakana(q).split(/[\s　]+/).filter(k => k.length > 0);
            return keywords.every(word => searchTarget.includes(word));
        });

        filtered.sort((a, b) => {
            if (sortOrder === 'fastest') {
                return (parseInt(a.time, 10) || Number.MAX_SAFE_INTEGER) - (parseInt(b.time, 10) || Number.MAX_SAFE_INTEGER);
            }
            if (sortOrder === 'easiest') {
                return (parseInt(a.difficulty, 10) || Number.MAX_SAFE_INTEGER) - (parseInt(b.difficulty, 10) || Number.MAX_SAFE_INTEGER);
            }
            const idA = parseInt(String(a.id).toLowerCase().replace('v', '')) || 0;
            const idB = parseInt(String(b.id).toLowerCase().replace('v', '')) || 0;
            return idB - idA;
        });

        resultsDiv.innerHTML = "";
        if (filtered.length === 0) {
            if (noResultsMsg) noResultsMsg.style.display = 'block';
            if (countSpan) countSpan.innerHTML = `${favoritesOnly ? 'お気に入り：' : ''}<strong>0</strong> 件のレシピが見つかりました`;
            document.getElementById('list-json-ld')?.remove();
        } else {
            if (noResultsMsg) noResultsMsg.style.display = 'none';
            if (countSpan) countSpan.innerHTML = `${favoritesOnly ? 'お気に入り：' : ''}<strong>${filtered.length}</strong> 件のレシピが見つかりました`;

            filtered.forEach(recipe => {
                const zukanNo = recipe.id.replace('v', '');
                const diff = parseInt(recipe.difficulty) || 0;
                let starHtml = "";
                for (let i = 1; i <= 5; i++) starHtml += (i <= diff) ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star" style="opacity: 0.3;"></i>';

// --- お気に入り判定とHTML作成 ---
const isFav = currentFavorites.includes(recipe.id);
const heartHtml = `
    <span class="zukan-heart" onclick="toggleFavorite(event, '${recipe.id}')">
        <i class="fa-heart ${isFav ? 'fa-solid active' : 'fa-regular inactive'}"></i>
    </span>
`;

                const card = `
                    <div class="col-6 col-md-6 col-lg-4 mb-4 rs-card-col">
                       <a href="recipe-${recipe.id}.html" class="rs-link">
                       <div class="zukan-card-inner">
                                <div class="zukan-image-wrapper">
                                    <span class="zukan-no">No.${zukanNo}</span>
<img src="img/recipes/${recipe.id}/main.webp" alt="${recipe.name}のレシピ" loading="lazy" decoding="async" width="800" height="450" onerror="this.onerror=null; this.src='https://img.youtube.com/vi/${recipe.youtube}/mqdefault.jpg';">
                                </div>
                                <div class="zukan-content">
                                    <div class="zukan-meta-row">
                                        <div class="rs-meta-top-row">
                                            <span class="rs-time"><i class="fa-regular fa-clock"></i> ${formatTime(recipe.time)}</span>
                                            ${heartHtml}
                                        </div>
                                        <div class="rs-meta-bottom-row">
                                            <span class="zukan-difficulty"><span class="rs-lvl-label">難易度：</span>${starHtml}</span>
                                        </div>
                                    </div>
                                    <h3 class="zukan-title">${recipe.name}</h3>
                                    <p class="zukan-description">${recipe._ingNames}</p>
                                </div>
                            </div>
                        </a>
                    </div>
                `;
                resultsDiv.insertAdjacentHTML('beforeend', card);
            });
            // ★ここに追加！表示されたレシピのリストをGoogleに教える
        updateListSchema(filtered);
        }
    } catch (e) { console.error("Error:", e); }
}

// チップスクリック処理
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('keyword-tag')) {
        e.preventDefault();
        const tagText = e.target.textContent.replace('#', '').trim();
        const searchInput = document.getElementById('searchInput');
        if (searchInput) {
            searchInput.value = tagText; 
            sessionStorage.setItem('lastSearchQuery', tagText); 
            fetchAndDisplayRecipes(tagText, currentCategory);
        }
    }
});

/** レシピ一覧のタブを切り替える */
function filterFavorites(view = 'favorites') {
    const allTab = document.getElementById('allRecipesTab');
    const savedTab = document.getElementById('savedRecipesTab');
    const searchInput = document.getElementById('searchInput');

    const favoritesOnly = view === 'favorites';
    const activeTab = favoritesOnly ? savedTab : allTab;
    if (activeTab?.classList.contains('is-active')) return;

    if (favoritesOnly) {
        const favorites = JSON.parse(localStorage.getItem('onao_favorites')) || [];
        if (favorites.length === 0) {
            alert("保存されたレシピがありません。");
            return;
        }
    }

    allTab?.classList.toggle('is-active', !favoritesOnly);
    allTab?.setAttribute('aria-pressed', String(!favoritesOnly));
    savedTab?.classList.toggle('is-active', favoritesOnly);
    savedTab?.setAttribute('aria-pressed', String(favoritesOnly));

    fetchAndDisplayRecipes(searchInput?.value || '', currentCategory);
}

/**
 * その場でお気に入りを切り替える
 * @param {Event} event - クリックイベント
 * @param {string} recipeId - レシピID
 */
function toggleFavorite(event, recipeId) {
    event.preventDefault();
    event.stopPropagation();

    let favorites = JSON.parse(localStorage.getItem('onao_favorites')) || [];
    const index = favorites.indexOf(recipeId);
    const isRemovingFavorite = index > -1;

    if (isRemovingFavorite) {
        favorites.splice(index, 1);
    } else {
        favorites.push(recipeId);
    }

    localStorage.setItem('onao_favorites', JSON.stringify(favorites));

    const heart = event.currentTarget;
    const icon = heart.querySelector('.fa-heart');
    const isFavorite = !isRemovingFavorite;
    icon?.classList.toggle('fa-solid', isFavorite);
    icon?.classList.toggle('active', isFavorite);
    icon?.classList.toggle('fa-regular', !isFavorite);
    icon?.classList.toggle('inactive', !isFavorite);

    if (isRemovingFavorite && showingFavoritesOnly) {
        heart.closest('.rs-card-col')?.remove();

        const resultsDiv = document.getElementById('results');
        const countSpan = document.getElementById('searchCount');
        const noResultsMsg = document.getElementById('noResults');
        const remainingCards = resultsDiv?.querySelectorAll('.rs-card-col').length || 0;

        if (countSpan) {
            countSpan.innerHTML = `お気に入り： <strong>${remainingCards}</strong> 件のレシピが見つかりました`;
        }
        if (noResultsMsg) noResultsMsg.style.display = remainingCards === 0 ? 'block' : 'none';

        if (remainingCards === 0) {
            document.getElementById('list-json-ld')?.remove();
        } else if (recipeDataCache && resultsDiv) {
            const recipesById = new Map(recipeDataCache.map(recipe => [recipe.id, recipe]));
            const visibleRecipes = [...resultsDiv.querySelectorAll('.rs-link')].map(link => {
                const visibleRecipeId = link.getAttribute('href')?.match(/^recipe-(v\d+)\.html$/)?.[1];
                return visibleRecipeId ? recipesById.get(visibleRecipeId) : undefined;
            }).filter(Boolean);
            updateListSchema(visibleRecipes);
        }
    }
}

/**
 * Googleに「レシピのリスト」であることを伝える構造化データを生成
 */
function updateListSchema(recipes) {
    // 古いデータがあれば消す
    const oldScript = document.getElementById('list-json-ld');
    if (oldScript) oldScript.remove();

    const script = document.createElement('script');
    script.id = 'list-json-ld';
    script.type = 'application/ld+json';
    
    // 検索結果の最初の10件分をリストとして登録
    const itemListElement = recipes.slice(0, 10).map((recipe, index) => ({
        "@type": "ListItem",
        "position": index + 1,
        "url": `${window.location.origin}/recipe-${recipe.id}.html`,


        "name": recipe.name
    }));

    script.text = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "ItemList",
        "itemListElement": itemListElement
    });
    document.head.appendChild(script);
}
