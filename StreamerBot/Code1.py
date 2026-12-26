using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Newtonsoft.Json;

public class CPHInline
{
    private static readonly string DataPath = @"D:\TwitchGacha\SilverPalace\History\sp_gacha_data.json";
    private static readonly object FileLock = new object();

    private sealed class UserData
    {
        public int pity100 { get; set; }
        public List<string> history { get; set; }
        public Stats stats { get; set; }
        public Dictionary<string, int> collection { get; set; }
        public List<Entry> entries { get; set; }

        public UserData()
        {
            pity100 = 0;
            history = new List<string>();
            stats = new Stats();
            collection = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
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
        public string kind { get; set; }
        public string time { get; set; } // ISO-время крутки, например "2026-12-26 17:15:30"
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

            List<Entry> incomingEntries = ParseEntries(GetString("entriesJson"));
            string rollTime = GetString("rollTime", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));

            lock (FileLock)
            {
                Dictionary<string, UserData> all = LoadAll();

                if (!all.TryGetValue(user, out UserData data))
                {
                    data = new UserData();
                    all[user] = data;
                }

                data.pity100 = pity100;

                if (incomingEntries.Count == 0)
                {
                    List<Entry> legacy = ParseLegacyHistory(GetString("history"));
                    if (legacy.Count > 0) incomingEntries = legacy;
                }

                // Добавляем время к каждой новой записи
                foreach (Entry e in incomingEntries)
                {
                    if (e != null && string.IsNullOrEmpty(e.time))
                        e.time = rollTime;
                }

                // Увеличиваем общий счётчик круток на количество круток в этом батче
                // (все ранги, включая B)
                data.stats.totalPulls += incomingEntries.Count;

                MergeEntries(data.entries, incomingEntries);
                RebuildCollection(data);
                RecalculateStats(data);

                data.history = BuildHistory(incomingEntries.Count > 0 ? incomingEntries : data.entries);
                all[user] = data;

                string json = JsonConvert.SerializeObject(all, Formatting.Indented);
                string tmp = DataPath + ".tmp";
                File.WriteAllText(tmp, json, new UTF8Encoding(false));
                File.Copy(tmp, DataPath, true);
                File.Delete(tmp);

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

    private void MergeEntries(List<Entry> existing, List<Entry> incoming)
    {
        if (incoming == null || incoming.Count == 0) return;

        var seen = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        foreach (Entry e in existing)
        {
            if (e == null) continue;
            seen[$"{e.pull}|{e.name}"] = true;
        }

        foreach (Entry e in incoming)
        {
            if (e == null) continue;
            string key = $"{e.pull}|{e.name}";
            if (!seen.ContainsKey(key))
            {
                existing.Add(e);
                seen[key] = true;
            }
        }
    }

    private void RebuildCollection(UserData data)
    {
        if (data.entries == null) return;
        data.collection.Clear();
        foreach (Entry e in data.entries)
        {
            if (e == null || string.IsNullOrEmpty(e.name)) continue;
            string normName = e.name.Trim();
            if (!data.collection.ContainsKey(normName))
                data.collection[normName] = 0;
            data.collection[normName]++;
        }
    }

    private void RecalculateStats(UserData data)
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
        // totalPulls не перезаписываем из entries.Count, т.к. B-крутки не пишутся в entries
        // totalPulls уже увеличен на 1 в Execute() за каждую крутку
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

            result.Add(new Entry { pull = pull, rank = rank, name = name, kind = kind, time = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") });
        }

        return result;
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
            if (kv.Value.collection == null) kv.Value.collection = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        }
        return all;
    }
}
