using System;
using System.Collections.Generic;
using System.Drawing.Text;
using System.Linq;

namespace WhisperBurninHelper.Core
{
    // 字型判定的四種狀態。列舉失敗（Unknown）和確認沒有（NotInstalled）要分開：
    // 前者不能對使用者宣稱「未安裝」；兩者的燒入結果相同（都用微軟正黑體），差別只在提示文字。
    public enum FontState
    {
        Pending,        // 還沒列舉完（啟動自檢進行中）。此時不得做任何燒入判定
        Installed,      // 確認有 Noto Sans TC
        NotInstalled,   // 列舉成功，清單裡沒有 Noto Sans TC
        Unknown         // 列舉失敗或結果不可信（空清單）
    }

    // §9.2 字型缺失處理：Noto Sans TC 存在就不覆寫；不存在或無法確認改用微軟正黑體（繁中 Windows 內建）
    public static class FontResolver
    {
        public const string Preferred = "Noto Sans TC";
        public const string Fallback = "Microsoft JhengHei";

        // families＝列舉結果；null＝列舉失敗。成功但清單是空的不可能出現在正常的 Windows，也視為無法確認。
        public static FontState Classify(IEnumerable<string> families)
        {
            if (families == null) return FontState.Unknown;
            bool any = false;
            foreach (string f in families)
            {
                any = true;
                if (string.Equals(f, Preferred, StringComparison.OrdinalIgnoreCase)) return FontState.Installed;
            }
            return any ? FontState.NotInstalled : FontState.Unknown;
        }

        // SRT 轉 ASS 時寫進 Style 的字型名
        public static string Resolve(FontState state)
        {
            RequireFinished(state);
            return state == FontState.Installed ? Preferred : Fallback;
        }

        // ASS 路徑 force_style 要覆寫的字型名；null＝不覆寫
        public static string OverrideFor(FontState state)
        {
            RequireFinished(state);
            return state == FontState.Installed ? null : Fallback;
        }

        // 介面在自檢完成前不開放燒入；這裡是第二道防線，寧可明確失敗，也不要用「還沒列舉」當成「沒有字型」
        private static void RequireFinished(FontState state)
        {
            if (state == FontState.Pending) throw new InvalidOperationException("Font enumeration has not finished.");
        }
    }

    public static class InstalledFonts
    {
        // 列舉失敗回傳 null（不是空清單），讓呼叫端分得出「失敗」和「真的沒有」
        public static List<string> ListOrNull()
        {
            return ListOrNull(SystemFamilies);
        }

        // 測試用：換掉列舉來源
        internal static List<string> ListOrNull(Func<IEnumerable<string>> source)
        {
            try
            {
                return source().ToList();
            }
            catch (Exception ex)
            {
                if (ex is OutOfMemoryException) throw;
                return null;
            }
        }

        private static IEnumerable<string> SystemFamilies()
        {
            using (var fonts = new InstalledFontCollection())
            {
                return fonts.Families.Select(f => f.Name).ToList();
            }
        }
    }
}
