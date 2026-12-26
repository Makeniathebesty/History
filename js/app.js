/* =====================================================================
   Silver Palace — Галерея персонажей (JS)
   - Загружает data/characters.json (список всех персонажей с иконками)
   - Загружает sp_gacha_data.json?t=... (реальные данные Streamer.bot, без кэша)
   - Панель "Выбрать Игрока" с выпадающим списком всех игроков
   - Клик на ник загружает коллекцию + history.pushState (?user=ник)
   - Параметр URL ?user=ник загружает профиль при открытии
   - Без ?user= — открывается первый игрок из списка (по алфавиту)
   - Сетка: сначала S-ранг, затем A-ранг, B-ранги не показываются
   - Карточка владельца: цветная + рамка по редкости + бейдж количества
   - Карточка не владельца: grayscale + opacity 0.45, без бейджа
   - Сводка игрока: Ник, Всего круток, Получено S (Лимит), Получено S, Получено A, Счетчик Гаранта
   - Регистр имён и ников игнорируется (case-insensitive)
   ===================================================================== */

const RANK_ORDER = { S_LIMITED: 0, S_STANDARD: 1, A: 2, B: 3 };
const RANK_LABEL = {
  S_LIMITED: "S (Limited)",
  S_STANDARD: "S (Standard)",
  A: "A",
  B: "B"
};

// Нормализация ранга из sp_gacha_data.json (учитываем особые случаи: rank="S", kind="UP")
function normalizeRank(rawRank, rawKind) {
  const r = String(rawRank || "").toUpperCase().trim();
  const k = String(rawKind || "").toUpperCase().trim();

  if (r === "S" && k === "UP") return "S_LIMITED";
  if (r === "S_LIMITED") return "S_LIMITED";
  if (r === "S_STANDARD") return "S_STANDARD";
  if (r === "S" && k !== "UP") return "S_STANDARD";
  if (r === "A") return "A";
  if (r === "B") return "B";
  return r || "B";
}

let characters = []; // мастер-список из characters.json
let players = [];    // построен из sp_gacha_data.json
let currentPlayer = null;

// DOM
const btnOpenPicker = document.getElementById("btnOpenPicker");
const pickerPanel = document.getElementById("pickerPanel");
const pickerTags = document.getElementById("pickerTags");
const pickerEmpty = document.getElementById("pickerEmpty");
const playerSummary = document.getElementById("playerSummary");
const galleryGrid = document.getElementById("galleryGrid");
const emptyMessage = document.getElementById("emptyMessage");
const galleryTitle = document.getElementById("galleryTitle");
const btnClearSearch = document.getElementById("btnClearSearch");

// Безопасный помощник: получаем элемент или null (не падаем)
function el(id) { return document.getElementById(id); }

// Сводка
const summaryName = el("summaryName");
const statPulls = el("statPulls");
const statSLimited = el("statSLimited");
const statS = el("statS");
const statA = el("statA");
const statPity = el("statPity");

// Создаём overlay для закрытия панели при клике снаружи
const overlay = document.createElement("div");
overlay.className = "picker-overlay";
document.body.appendChild(overlay);

let pickerOpen = false;

async function loadData() {
  try {
    // Мастер-список персонажей (иконки, описания, ранги)
    const charsResp = await fetch("data/characters.json");
    if (!charsResp.ok) throw new Error("Не удалось загрузить characters.json");
    characters = await charsResp.json();
    console.log("characters loaded:", characters.length);

    // Реальные данные Streamer.bot с анти-кэшем
    const rawResp = await fetch(`sp_gacha_data.json?t=${Date.now()}`);
    if (!rawResp.ok) throw new Error("Не удалось загрузить sp_gacha_data.json");
    const rawData = await rawResp.json();
    console.log("players loaded:", Object.keys(rawData).length);

    // Строим список игроков из ключей sp_gacha_data.json
    players = Object.keys(rawData).map(nick => {
      const p = rawData[nick];
      const entries = (p.entries || []).map(e => ({
        pull: e.pull,
        rank: normalizeRank(e.rank, e.kind),
        name: String(e.name || "").trim(),
        kind: String(e.kind || "").trim(),
        time: String(e.time || "") // время крутки
      }));

      // Находим время последнего крута
      const lastTime = entries.length > 0
        ? entries.reduce((max, e) => (e.time > max ? e.time : max), "")
        : "";

      return {
        id: nick.toLowerCase(),
        name: nick,
        pity100: p.pity100 || 0,
        stats: {
          totalPulls: p.stats?.totalPulls || entries.length,
          A: p.stats?.A || 0,
          B: p.stats?.B || 0,
          S_LIMITED: p.stats?.S_LIMITED || 0,
          S_STANDARD: p.stats?.S_STANDARD || 0
        },
        entries: entries,
        lastTime: lastTime, // время последнего крута для сортировки
        lastUpdated: "—"
      };
    });

    // Сортируем игроков: сначала те кто недавно крутил (по lastTime), затем по алфавиту
    players.sort((a, b) => {
      if (a.lastTime && b.lastTime) {
        if (b.lastTime !== a.lastTime) return b.lastTime.localeCompare(a.lastTime); // новые первыми
      }
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });

    // Рендерим панель ников
    renderPlayerPicker();

    // Поддержка параметра ?user=ник
    const urlParams = new URLSearchParams(window.location.search);
    const urlUser = urlParams.get("user");

    if (urlUser) {
      renderPlayerProfile(urlUser);
    } else {
      // Автооткрытие первого игрока из списка
      if (players.length > 0) {
        renderPlayerProfile(players[0].name);
        history.replaceState(null, "", `?user=${encodeURIComponent(players[0].name)}`);
      } else {
        renderGallery(null);
      }
    }
  } catch (err) {
    console.error("Ошибка загрузки данных:", err);
    if (galleryGrid) galleryGrid.innerHTML = `<p class="empty-message">Ошибка загрузки данных: ${escapeHtml(err.message)}</p>`;
  }
}

/**
 * Отрисовать панель тегов со всеми игроками.
 */
function renderPlayerPicker() {
  pickerTags.innerHTML = "";

  if (players.length === 0) {
    pickerEmpty.style.display = "block";
    return;
  }
  pickerEmpty.style.display = "none";

  players.forEach(p => {
    const sCount = (p.stats.S_LIMITED || 0) + (p.stats.S_STANDARD || 0);
    const aCount = p.stats.A || 0;
    const sHtml = sCount > 0 ? ` <span class="stat-s">S:${sCount}</span>` : "";
    const aHtml = aCount > 0 ? ` <span class="stat-a">A:${aCount}</span>` : "";
    const tag = document.createElement("button");
    tag.type = "button";
    tag.className = "player-tag";
    tag.dataset.name = p.name;
    tag.innerHTML = `${escapeHtml(p.name)}${sHtml}${aHtml}`;
    tag.title = `Круток: ${p.stats.totalPulls || 0}`;
    tag.addEventListener("click", () => {
      renderPlayerProfile(p.name);
      history.pushState(null, "", `?user=${encodeURIComponent(p.name)}`);
      updateTagSelection(p.name);
      closePicker();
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
    if (tag.dataset.name.toLowerCase() === activeName.toLowerCase()) {
      tag.classList.add("player-tag--active");
    } else {
      tag.classList.remove("player-tag--active");
    }
  });
}

/**
 * Открыть/закрыть выпадающий список игроков.
 */
function togglePicker() {
  pickerOpen = !pickerOpen;
  if (pickerOpen) {
    pickerPanel.classList.add("picker-panel--open");
    overlay.style.display = "block";
    btnOpenPicker.classList.add("picker-toggle--active");
  } else {
    closePicker();
  }
}

function closePicker() {
  pickerOpen = false;
  pickerPanel.classList.remove("picker-panel--open");
  overlay.style.display = "none";
  btnOpenPicker.classList.remove("picker-toggle--active");
}

/**
 * Найти игрока по нику (case-insensitive).
 */
function findPlayer(name) {
  return players.find(p => p.name.toLowerCase() === String(name).toLowerCase()) || null;
}

/**
 * Найти персонажа в мастере по имени (case-insensitive).
 */
function findCharacterByName(name) {
  return characters.find(c => c.name.toLowerCase() === String(name).toLowerCase()) || null;
}

/**
 * Форматировать счетчик копий персонажа: M0, M1... M6, M6+3 (после 6 дублей пишет +N)
 */
function formatCopyCount(count) {
  if (count <= 1) return "M0";
  if (count <= 7) return `M${count - 1}`;
  return `M6+${count - 7}`;
}

/**
 * Считать, сколько раз персонаж выпал у игрока (учитывая дубликаты, case-insensitive).
 */
function countCharForPlayer(player, charName) {
  if (!player || !player.entries) return 0;
  const target = String(charName).toLowerCase().trim();
  return player.entries.filter(e => e.name.toLowerCase() === target).length;
}

/**
 * Отрисовать сетку персонажей для конкретного игрока (или null = все как не собранные).
 * Сортировка: сначала выпавшие персонажи (внутри — по рангу S_LIMITED -> S_STANDARD -> A),
 * затем не выпавшие (так же по рангу).
 */
function renderGallery(player) {
  // Фильтруем только S и A ранги (B не показываем)
  const visible = characters.filter(c => c.rank === "S_LIMITED" || c.rank === "S_STANDARD" || c.rank === "A");

  // Сортировка: выпавшие первыми, затем не выпавшие; внутри группы — по рангу и имени
  visible.sort((a, b) => {
    const countA = player ? countCharForPlayer(player, a.name) : 0;
    const countB = player ? countCharForPlayer(player, b.name) : 0;
    const ownedA = countA >= 1 ? 1 : 0;
    const ownedB = countB >= 1 ? 1 : 0;
    if (ownedA !== ownedB) return ownedB - ownedA; // выпавшие первыми
    if (RANK_ORDER[a.rank] !== RANK_ORDER[b.rank]) return RANK_ORDER[a.rank] - RANK_ORDER[b.rank];
    return a.name.localeCompare(b.name);
  });

  if (!galleryGrid || !emptyMessage || !galleryTitle) return;

  galleryGrid.innerHTML = "";
  setDisplay(emptyMessage, visible.length === 0 ? "block" : "none");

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
      countBadgeHtml = `<span class="character-card__count-badge">${formatCopyCount(count)}</span>`;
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
    setText(summaryName, player.name);
    setText(statPulls, player.stats.totalPulls || 0);
    setText(statPity, player.pity100 || 0);

    const sLimitedCount = player.entries.filter(e => normalizeRank(e.rank, e.kind) === "S_LIMITED").length;
    const sStandardCount = player.entries.filter(e => normalizeRank(e.rank, e.kind) === "S_STANDARD").length;
    const sCount = sLimitedCount + sStandardCount;
    const aCount = player.entries.filter(e => normalizeRank(e.rank, e.kind) === "A").length;

    renderGallery(player);

    setText(statSLimited, sLimitedCount);
    setText(statS, sCount);
    setText(statA, aCount);

    setDisplay(playerSummary, "flex");
    updateTagSelection(player.name);
  } else {
    currentPlayer = null;
    setText(summaryName, name);
    setText(statPulls, "0");
    setText(statSLimited, "0");
    setText(statS, "0");
    setText(statA, "0");
    setText(statPity, "0");

    renderGallery(null);
    setDisplay(playerSummary, "flex");
    updateTagSelection("");
  }
}

function clearSearch() {
  setDisplay(playerSummary, "none");
  currentPlayer = null;
  renderGallery(null);
  updateTagSelection("");
  history.replaceState(null, "", window.location.pathname);
  if (players.length > 0) {
    renderPlayerProfile(players[0].name);
    history.replaceState(null, "", `?user=${encodeURIComponent(players[0].name)}`);
  }
}

// События
btnOpenPicker?.addEventListener("click", (e) => {
  e.stopPropagation();
  togglePicker();
});

overlay?.addEventListener("click", closePicker);

// Закрыть при нажатии Escape
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && pickerOpen) {
    closePicker();
  }
});

// Сброс (кнопка удалена из разметки — но если когда-нибудь вернётся, будет работать)
btnClearSearch?.addEventListener("click", clearSearch);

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

// Безопасно устанавливаем текст, только если элемент существует
function setText(element, value) {
  if (element) element.textContent = value;
}

// Безопасно устанавливаем display, только если элемент существует
function setDisplay(element, value) {
  if (element) element.style.display = value;
}
