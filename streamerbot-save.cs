/* ============================================================
   Streamer.bot — C# фрагмент сохранения статистики гачи
   Вставлять в конец экшена крутки (Execute C# Code)
   ============================================================ */

using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

// --- Настройки ---
string savePath = @"D:\TwitchGacha\SilverPalace\History\sp_gacha_data.json";
string twitchUser = args["user"].ToString().ToLower(); // ник зрителя из аргументов Streamer.bot

// --- Данные текущей крутки (пример: получить из переменных Streamer.bot) ---
// Предполагается, что переменные уже заданы в экшене:
string rank = args["rank"].ToString();   // "S_LIMITED", "S_STANDARD", "A" или "B"
string charName = args["charName"].ToString(); // имя персонажа, например "Гуча"
int pity = int.Parse(args["pity"].ToString()); // текущий pity (0-100)

// --- Загрузка существующих данных ---
Dictionary<string, dynamic> data;
if (File.Exists(savePath)) {
    string json = File.ReadAllText(savePath);
    data = JsonConvert.DeserializeObject<Dictionary<string, dynamic>>(json);
} else {
    data = new Dictionary<string, dynamic>();
}

// --- Инициализация игрока, если его ещё нет ---
if (!data.ContainsKey(twitchUser)) {
    data[twitchUser] = new {
        pity100 = pity,
        history = new List<string>(),
        stats = new {
            S_LIMITED = 0,
            S_STANDARD = 0,
            A = 0,
            B = 0,
            totalPulls = 0
        },
        entries = new List<object>()
    };
}

var player = data[twitchUser];

// --- Увеличиваем счетчик круток ---
player.stats.totalPulls++;

// --- Увеличиваем счетчик по рангу ---
switch (rank.ToUpper()) {
    case "S_LIMITED": player.stats.S_LIMITED++; break;
    case "S_STANDARD": player.stats.S_STANDARD++; break;
    case "A": player.stats.A++; break;
    case "B": player.stats.B++; break;
}

// --- Обновляем pity ---
player.pity100 = pity;

// --- Добавляем в entries ТОЛЬКО A, S_STANDARD, S_LIMITED (B не добавляем) ---
if (rank.ToUpper() != "B") {
    player.entries.Add(new {
        pull = player.stats.totalPulls,
        rank = rank,
        name = charName,
        kind = rank
    });
}

// --- Добавляем в историю (все крутки) ---
player.history.Add($"[{player.stats.totalPulls}/100] {charName} ({rank})");

// --- Сохраняем (без обрезки entries) ---
string output = JsonConvert.SerializeObject(data, Formatting.Indented);
File.WriteAllText(savePath, output);

// --- Лог ---
Console.WriteLine($"[Gacha] {twitchUser}: {charName} ({rank}) — totalPulls={player.stats.totalPulls}");
