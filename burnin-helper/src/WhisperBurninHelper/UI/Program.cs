using System;
using System.Threading;
using System.Windows.Forms;

namespace WhisperBurninHelper.UI
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += OnThreadException;
            Application.Run(new MainForm());
        }

        // 介面執行緒上沒預料到的例外：告知後繼續執行，不讓程式直接消失
        private static void OnThreadException(object sender, ThreadExceptionEventArgs e)
        {
            MessageBox.Show(
                "程式發生未預期的錯誤。請關掉程式重開再試；若一再發生，請回報下列訊息：\n\n"
                + e.Exception.GetType().Name + "：" + e.Exception.Message,
                "字幕燒入小程式", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
