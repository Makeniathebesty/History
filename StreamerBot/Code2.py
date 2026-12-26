using System;

public class CPHInline
{
    public bool Execute()
    {
        string displayUser = args["userName"].ToString();
        string user = displayUser.ToLower();
        bool hasRolled = CPH.GetTwitchUserVar<bool>(user, "sp_hasRolled", true);

        if (!hasRolled)
        {
            CPH.SendMessage($"@{displayUser}, ты ещё ни разу не крутил Silver Palace! До 100% лимитированного S-ранга: 100 круток.");
            return true;
        }

        int left100 = CPH.GetTwitchUserVar<int>(user, "sp_left100", true);
        CPH.SendMessage($"@{displayUser} [Silver Palace] | До гарантированного лимитированного S-ранга осталось: {left100} круток");

        return true;
    }
}
