using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Newtonsoft.Json;

public class CPHInline
{
    private static readonly string DataPath = @"D:\TwitchGacha\SilverPalace\History\sp_gacha_data.json";

    // Защита от одновременной записи (несколько зрителей в очереди)
    private static readonly object FileLock = new object();

    // Максимум записей в entries (A + S + S_LIMITED). B в entries не пишем.
    private const int MaxEntries = 2000;

    private sealed class UserData
    {
        public int pity100 { get; set; }
        public List<string> history { get; set; }
        public Stats stats { get; set; }
        public List<Entry> entries { get; set; }

        public UserData()
        {
            pity100 = 0;
            history = new List<string>();
            stats = new Stats();
            entries = new List<Entry>();
        }
    }

    private sealed class Stats
    {
        public int S_LIMITED { get; set; }
        public int S_STANDARD { get; set; }
        public int A { get; set; }
        public int B { get; set; }
        public int totalPulls { get; set; }
    }

    private sealed class Entry
    {
        public int pull { get; set; }
        public string rank { get; set; }
        public string name { get; set; }
        public string kind { get; set; } // "UP" / "S" / "A" / "B"
    }

    public bool Execute()
    {
        try
        {
            string user = GetString("user").ToLowerInvariant();
            if (string.IsNullOrEmpty(user))
            {
                CPH.LogError("SaveSPGachaStats: пустой 'user'");
                return false;
            }

            // pity100: приоритет нового аргумента, иначе считаем из left100
            int pity100;
            if (TryGetInt("pity100", out pity100))
            {
                pity100 = Math.Max(0, pity100);
            }
            else
            {
                int left100 = TryGetInt("left100", out int l) ? l : 100;
                pity100 = Math.Max(0, 100 - left100);
            }

            List<Entry> entries = ParseEntries(GetString("entriesJson"));

            // Старый аргумент "pull" — номер крутки (если не передан)
            int newPull = TryGetInt("pull", out int p) ? p : 0;

            lock (FileLock)
            {
                Dictionary<string, UserData> all = LoadAll();

                if (!all.TryGetValue(user, out UserData data))
                {
                    data = new UserData();
                    all[user] = data;
                }

                data.pity100 = pity100;

                // Считаем общее число круток: обновляем totalPulls, а не = entries.Count
                // (иначе при фильтрации B из entries общее число круток средалось бы)
                int newTotalPulls;
                if (entries.Count == 0 && newPull > 0)
                {
                    // Данные о новой крутке пришли отдельным аргументом — считаем pull из него
                    newTotalPulls = Math.Max(data.stats.totalPulls, newPull);
                }
                else
                {
                    newTotalPulls = Math.Max(data.stats.totalPulls, GetMaxPull(entries));
                }

                data.stats.totalPulls = newTotalPulls;

                if (entries.Count == 0)
                {
                    // Совместимость: если entriesJson не пришёл — разбираем history
                    List<Entry> legacy = ParseLegacyHistory(GetString("history"));
                    if (legacy.Count > 0) entries = legacy;
                }

                // --- ДОБАВЛЯЕМ только A, S_STANDARD, S_LIMITED в entries (B не добавляем) ---
                // Обрезки нет: entries дополняются навсегда (лимит MaxEntries = 2000).
                // Значит ранние B-крутки, уже попавшие в entries, тоже остаются (если были).
                foreach (Entry e in entries)
                {
                    if (e == null) continue;
                    if (!string.IsNullOrEmpty(e.name) && !ContainsEntry(data, e.name, e.pull))
                    {
                        if (data.entries.Count < MaxEntries)
                        {
                            data.entries.Add(new Entry
                            {
                                pull = e.pull,
                                rank = e.rank,
                                name = e.name,
                                kind = e.kind
                            });
                        }
                    }
                }

                data.history = BuildHistory(data.entries);

                RecalculateStats(data, newTotalPulls);

                all[user] = data;

                string json = JsonConvert.SerializeObject(all, Formatting.Indented);
                string tmp = DataPath + ".tmp";
                File.WriteAllText(tmp, json, new UTF8Encoding(false));
                File.Copy(tmp, DataPath, true);
                File.Delete(tmp);

                // Twitch-переменные (используются Code2.py)
                CPH.SetTwitchUserVar(user, "sp_hasRolled", true, true);
                CPH.SetTwitchUserVar(user, "sp_left100", Math.Max(0, 100 - pity100), true);
                CPH.SetTwitchUserVar(user, "sp_history", data.history.Count > 0 ? string.Join(", ", data.history) : "пока нет", true);
            }

            return true;
        }
        catch (Exception ex)
        {
            CPH.LogError("SaveSPGachaStats: " + ex.Message);
            return false;
        }
    }

    // --- безопасный доступ к аргументам (не бросает исключение, если аргумент нет) ---
    private string GetString(string key, string fallback = "")
    {
        try
        {
            object v = args[key];
            return v == null ? fallback : v.ToString();
        }
        catch { return fallback; }
    }

    private bool TryGetInt(string key, out int value)
    {
        value = 0;
        try
        {
            object v = args[key];
            if (v == null) return false;
            value = Convert.ToInt32(v);
            return true;
        }
        catch { return false; }
    }

    /// <summary>Максимальный pull среди entries (для расчёта общего числа круток).</summary>
    private int GetMaxPull(List<Entry> entries)
    {
        int max = 0;
        if (entries == null) return max;
        foreach (Entry e in entries)
        {
            if (e != null && e.pull > max) max = e.pull;
        }
        return max;
    }

    /// <summary>Проверяет, есть ли уже такая запись (по имени и pull), чтобы не дублировать.</summary>
    private bool ContainsEntry(UserData data, string name, int pull)
    {
        if (data.entries == null) return false;
        foreach (Entry e in data.entries)
        {
            if (e != null && e.name == name && e.pull == pull) return true;
        }
        return false;
    }

    private List<Entry> ParseEntries(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return new List<Entry>();
        try
        {
            List<Entry> parsed = JsonConvert.DeserializeObject<List<Entry>>(raw);
            if (parsed != null) return parsed;
        }
        catch (Exception ex)
        {
            CPH.LogError("ParseEntries: " + ex.Message);
        }
        return new List<Entry>();
    }

    private List<Entry> ParseLegacyHistory(string raw)
    {
        List<Entry> result = new List<Entry>();
        if (string.IsNullOrWhiteSpace(raw)) return result;

        string[] parts = raw.Split(new string[] { ", " }, StringSplitOptions.RemoveEmptyEntries);
        int pull = 0;

        foreach (string part in parts)
        {
            string clean = part.Trim();
            if (clean.Length == 0) continue;
            if (clean.Equals("пока нет", StringComparison.OrdinalIgnoreCase)) continue;

            string rank = "B";
            string kind = "S";
            string name = clean;

            int bracket = clean.IndexOf('[');
            int closeBracket = clean.IndexOf(']');
            if (bracket >= 0 && closeBracket > bracket)
            {
                int.TryParse(clean.Substring(bracket + 1, closeBracket - bracket - 1).Split('/')[0], out pull);
                name = clean.Substring(closeBracket + 1).Trim();
            }

            int paren = name.LastIndexOf('(');
            int parenClose = name.LastIndexOf(')');
            if (paren >= 0 && parenClose > paren)
            {
                string tag = name.Substring(paren + 1, parenClose - paren - 1).Trim().ToUpperInvariant();
                if (tag == "UP") { rank = "S"; kind = "UP"; }
                else if (tag == "A") { rank = "A"; kind = "A"; }
                else if (tag == "B") { rank = "B"; kind = "B"; }
                else if (tag == "S") { rank = "S"; kind = "S"; }
                name = name.Substring(0, paren).Trim();
            }

            result.Add(new Entry { pull = pull, rank = rank, name = name, kind = kind });
        }

        return result;
    }

    private List<string> BuildHistory(List<Entry> entries)
    {
        var result = new List<string>();
        if (entries == null) return result;
        foreach (Entry e in entries)
        {
            if (e == null || string.IsNullOrEmpty(e.name)) continue;
            string tag = e.rank == "S" ? (e.kind == "UP" ? "UP" : "S") : e.rank;
            result.Add($"[{e.pull}/100] {e.name} ({tag})");
        }
        return result;
    }

    /// <summary>
    /// Пересчёт stats. totalPulls передаётся отдельно (общее число круток),
    /// потому что entries теперь содержит только A и S (B исключён).
    /// </summary>
    private void RecalculateStats(UserData data, int totalPulls)
    {
        int sLimited = 0, sStandard = 0, a = 0, b = 0;

        if (data.entries != null)
        {
            foreach (Entry e in data.entries)
            {
                if (e == null || string.IsNullOrEmpty(e.rank)) continue;
                switch (e.rank.ToUpperInvariant())
                {
                    case "S":
                        if (e.kind != null && e.kind.Equals("UP", StringComparison.OrdinalIgnoreCase)) sLimited++;
                        else sStandard++;
                        break;
                    case "A": a++; break;
                    case "B": b++; break;
                }
            }
        }

        data.stats.S_LIMITED = sLimited;
        data.stats.S_STANDARD = sStandard;
        data.stats.A = a;
        data.stats.B = b;
        data.stats.totalPulls = totalPulls;
    }

    private Dictionary<string, UserData> LoadAll()
    {
        var all = new Dictionary<string, UserData>();

        if (!File.Exists(DataPath)) return all;

        string json = File.ReadAllText(DataPath, Encoding.UTF8);
        if (string.IsNullOrWhiteSpace(json)) return all;

        try
        {
            Dictionary<string, UserData> parsed = JsonConvert.DeserializeObject<Dictionary<string, UserData>>(json);
            if (parsed != null) all = parsed;
        }
        catch (Exception ex)
        {
            CPH.LogError("LoadAll: " + ex.Message);
            string backup = DataPath + "." + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".bak";
            try { File.Copy(DataPath, backup, true); } catch { }
            all = new Dictionary<string, UserData>();
        }

        foreach (KeyValuePair<string, UserData> kv in all)
        {
            if (kv.Value == null)
            {
                all[kv.Key] = new UserData();
                continue;
            }
            if (kv.Value.history == null) kv.Value.history = new List<string>();
            if (kv.Value.entries == null) kv.Value.entries = new List<Entry>();
            if (kv.Value.stats == null) kv.Value.stats = new Stats();
        }
        return all;
    }
}
