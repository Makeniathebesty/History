/* =====================================================================
   Silver Palace — Галерея персонажей (JS)
   - Загружает data/characters.json и data/players.json
   - Поиск по нику Twitch + кнопка "Найти"
   - Панель ников игроков с живым поиском
   - Клик на ник загружает коллекцию + history.pushState (?user=ник)
   - Параметр URL ?user=ник загружает профиль при открытии
   - Без ?user= — открывается первый игрок из списка (по алфавиту)
   - Сетка: сначала S-ранг, затем A-ранг, B-ранги не показываются
   - Карточка владельца: цветная + рамка по редкости + бейдж количества
   - Карточка не владельца: grayscale + opacity 0.45, без бейджа
   - Сводка игрока: Ник, Всего круток, Собрано X из Y
   ===================================================================== */

const RANK_ORDER = { S_LIMITED: 0, S_STANDARD: 1, A: 2, B: 3 };
const RANK_LABEL = {
  S_LIMITED: "S (Limited)",
  S_STANDARD: "S (Standard)",
  A: "A",
  B: "B"
};

let characters = [];
let players = [];
let currentPlayer = null;

// DOM
const userSearch = document.getElementById("userSearch");
const btnSearch = document.getElementById("btnSearch");
const btnClearSearch = document.getElementById("btnClearSearch");
const playerSummary = document.getElementById("playerSummary");
const galleryGrid = document.getElementById("galleryGrid");
const emptyMessage = document.getElementById("emptyMessage");
const galleryTitle = document.getElementById("galleryTitle");
const pickerTags = document.getElementById("pickerTags");
const pickerCount = document.getElementById("pickerCount");
const pickerEmpty = document.getElementById("pickerEmpty");

// Сводка
const summaryName = document.getElementById("summaryName");
const statPulls = document.getElementById("statPulls");
const statOwned = document.getElementById("statOwned");
const statTotal = document.getElementById("statTotal");
const statPity = document.getElementById("statPity");

async function loadData() {
  try {
    const [charsResp, playersResp] = await Promise.all([
      fetch("data/characters.json"),
      fetch("data/players.json")
    ]);
    if (!charsResp.ok) throw new Error("Не удалось загрузить characters.json");
    if (!playersResp.ok) throw new Error("Не удалось загрузить players.json");

    characters = await charsResp.json();
    players = await playersResp.json();

    // Сортируем игроков по алфавиту
    players.sort((a, b) => a.name.localeCompare(b.name));

    // Рендерим панель ников
    renderPlayerPicker();

    // Поддержка параметра ?user=ник
    const urlParams = new URLSearchParams(window.location.search);
    const urlUser = urlParams.get("user");

    if (urlUser) {
      userSearch.value = decodeURIComponent(urlUser);
      renderPlayerProfile(urlUser);
    } else {
      // Автооткрытие первого игрока из списка
      if (players.length > 0) {
        const firstPlayer = players[0].name;
        userSearch.value = firstPlayer;
        history.replaceState(null, "", `?user=${encodeURIComponent(firstPlayer)}`);
        renderPlayerProfile(firstPlayer);
      } else {
        renderGallery(null);
      }
    }
  } catch (err) {
    console.error("Ошибка загрузки данных:", err);
    galleryGrid.innerHTML = `<p class="empty-message">Ошибка загрузки данных: ${escapeHtml(err.message)}</p>`;
  }
}

/**
 * Отрисовать панель тегов с никами игроков.
 */
function renderPlayerPicker() {
  pickerTags.innerHTML = "";
  pickerCount.textContent = `(${players.length})`;

  if (players.length === 0) {
    pickerEmpty.style.display = "block";
    return;
  }
  pickerEmpty.style.display = "none";

  players.forEach(p => {
    const tag = document.createElement("button");
    tag.type = "button";
    tag.className = "player-tag";
    tag.textContent = `${p.name} (${p.stats.totalPulls || 0})`;
    tag.title = `Круток: ${p.stats.totalPulls || 0}`;
    tag.addEventListener("click", () => {
      userSearch.value = p.name;
      renderPlayerProfile(p.name);
      history.pushState(null, "", `?user=${encodeURIComponent(p.name)}`);
      updateTagSelection(p.name);
    });
    pickerTags.appendChild(tag);
  });
}

/**
 * Обновить выделение активного тега игрока.
 */
function updateTagSelection(activeName) {
  const tags = pickerTags.querySelectorAll(".player-tag");
  tags.forEach(tag => {
    if (tag.textContent.startsWith(activeName)) {
      tag.classList.add("player-tag--active");
    } else {
      tag.classList.remove("player-tag--active");
    }
  });
}

/**
 * Фильтрация панель ников по тексту поиска (живой поиск).
 */
function filterPlayerPicker(query) {
  const q = query.toLowerCase().trim();
  const tags = pickerTags.querySelectorAll(".player-tag");
  let visibleCount = 0;

  tags.forEach(tag => {
    const name = tag.textContent.toLowerCase();
    if (q === "" || name.includes(q)) {
      tag.style.display = "block";
      visibleCount++;
    } else {
      tag.style.display = "none";
    }
  });

  pickerEmpty.style.display = visibleCount === 0 && q !== "" ? "block" : "none";
}

/**
 * Возвращает объект игрока по нику (из players.json) или null.
 */
function findPlayer(name) {
  return players.find(p => p.name.toLowerCase() === name.toLowerCase()) || null;
}

/**
 * Считает, сколько раз персонаж выпал у игрока (по entries).
 */
function countCharForPlayer(player, charName) {
  if (!player || !player.entries) return 0;
  return player.entries.filter(e => e.name.toLowerCase() === charName.toLowerCase()).length;
}

/**
 * Отрисовать сетку персонажей для конкретного игрока (или null = все как не собранные).
 */
function renderGallery(player) {
  // Фильтруем только S и A ранги (B не показываем)
  const visible = characters.filter(c => c.rank === "S_LIMITED" || c.rank === "S_STANDARD" || c.rank === "A");

  // Сортировка: S_LIMITED -> S_STANDARD -> A
  visible.sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank] || a.name.localeCompare(b.name));

  galleryGrid.innerHTML = "";
  emptyMessage.style.display = visible.length === 0 ? "block" : "none";

  if (visible.length === 0) return;

  let ownedCount = 0;

  visible.forEach(c => {
    const count = player ? countCharForPlayer(player, c.name) : 0;
    const isOwned = count >= 1;
    if (isOwned) ownedCount++;

    const card = document.createElement("article");
    card.className = `character-card character-card--${c.rank}${isOwned ? "" : " character-card--missing"}`;

    const rankBadge = RANK_LABEL[c.rank] || c.rank;

    let countBadgeHtml = "";
    if (isOwned) {
      countBadgeHtml = `<span class="character-card__count-badge">x${count}</span>`;
    }

    card.innerHTML = `
      <div class="character-card__image">
        ${countBadgeHtml}
        <img src="${escapeAttr(c.icon)}" alt="${escapeHtml(c.name)}"
             onerror="this.style.display='none'; this.parentElement.querySelector('.placeholder-icon')?.remove(); this.parentElement.innerHTML += '<div class=\\'placeholder-icon\\' style=\\'font-size:2.6rem; display:flex; align-items:center; justify-content:center; height:100%; width:100%;\\'>?</div>'" />
      </div>
      <div class="character-card__content">
        <div class="character-card__name">${escapeHtml(c.name)}</div>
        <div class="character-card__rank rank-${c.rank}">${rankBadge}</div>
        <div class="character-card__desc">${escapeHtml(c.description)}</div>
        <div class="character-card__meta">${isOwned ? "В коллекции" : "Не собран"}</div>
      </div>
    `;
    galleryGrid.appendChild(card);
  });

  // Обновим заголовок галереи
  if (player) {
    galleryTitle.textContent = `Коллекция — ${escapeHtml(player.name)}`;
  } else {
    galleryTitle.textContent = "Коллекция персонажей";
  }

  return ownedCount;
}

/**
 * Отрисовать полный профиль игрока (сводка + сетка).
 */
function renderPlayerProfile(name) {
  const player = findPlayer(name);

  if (player) {
    currentPlayer = player;
    summaryName.textContent = player.name;
    statPulls.textContent = player.stats.totalPulls || 0;
    statPity.textContent = player.pity100 || 0;

    const owned = renderGallery(player);
    const total = document.querySelectorAll("#galleryGrid .character-card").length;

    statOwned.textContent = owned;
    statTotal.textContent = total;

    playerSummary.style.display = "flex";
    updateTagSelection(player.name);
  } else {
    currentPlayer = null;
    summaryName.textContent = name;
    statPulls.textContent = "0";
    statOwned.textContent = "0";
    statTotal.textContent = document.querySelectorAll("#galleryGrid .character-card").length || characters.filter(c => c.rank !== "B").length;
    statPity.textContent = "0";

    renderGallery(null);
    playerSummary.style.display = "flex";
    updateTagSelection("");
  }
}

function clearSearch() {
  userSearch.value = "";
  playerSummary.style.display = "none";
  currentPlayer = null;
  renderGallery(null);
  updateTagSelection("");
  filterPlayerPicker("");
  history.replaceState(null, "", window.location.pathname);
}

// Поиск по кнопке
btnSearch.addEventListener("click", () => {
  const name = userSearch.value.trim();
  if (!name) return;
  renderPlayerProfile(name);
  history.pushState(null, "", `?user=${encodeURIComponent(name)}`);
});

// Поиск по Enter
userSearch.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    const name = userSearch.value.trim();
    if (!name) return;
    renderPlayerProfile(name);
    history.pushState(null, "", `?user=${encodeURIComponent(name)}`);
  }
});

// Живой поиск по панели ников при вводе в строку поиска
userSearch.addEventListener("input", () => {
  filterPlayerPicker(userSearch.value);
});

// Сброс
btnClearSearch.addEventListener("click", clearSearch);

// Запуск
loadData();

/* Вспомогательные функции */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function escapeAttr(text) {
  return escapeHtml(text).replace(/"/g, "&quot;");
}
