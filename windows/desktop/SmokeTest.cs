using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

namespace MultiverseDesktop
{
    internal static class SmokeTest
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindowDpiAwarenessContext(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool AreDpiAwarenessContextsEqual(IntPtr first, IntPtr second);

        [DllImport("user32.dll")]
        private static extern int GetDpiForWindow(IntPtr window);

        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length != 3) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            return RunWindow(args[0], args[1], args[2], false) ||
                RunWindow(args[0], args[1], args[2], true) ? 1 : 0;
        }

        private static bool RunWindow(string profile, string server, string card, bool reopening)
        {
            bool failed = false;
            using (var window = new MultiverseWindow(profile))
            {
                window.Shown += async delegate
                {
                    try
                    {
                        var browser = View(window);
                        var button = (Button)window.Controls.Find("connect", true).Single();
                        var address = (TextBox)window.Controls.Find("server-address", true).Single();
                        var status = window.Controls.Find("connection-status", true).Single();
                        await WaitFor(() => Task.FromResult(button.Enabled), "WebView2 runtime initialization");
                        if (!reopening)
                        {
                            Require(DesktopTheme.ApplyCaption(window.Handle), "Windows did not accept the dark caption color.");
                            Require(AreDpiAwarenessContextsEqual(GetWindowDpiAwarenessContext(window.Handle), new IntPtr(-4)),
                                "The app window is not Per-Monitor V2 DPI aware.");
                            Require(window.MainMenuStrip.BackColor == DesktopTheme.Window, "The menu bar is not dark.");
                            Require(string.IsNullOrEmpty(address.Text),
                                "Expected a fresh desktop profile. The address control contains " + Json.Serialize(address.Text) + ".");
                            var connectionScreen = Path.Combine(profile, "connect.png");
                            using (var screenshot = new System.Drawing.Bitmap(window.Width, window.Height))
                            {
                                window.DrawToBitmap(screenshot, new System.Drawing.Rectangle(0, 0, window.Width, window.Height));
                                screenshot.Save(connectionScreen);
                            }
                            address.Text = "file:///C:/";
                            button.PerformClick();
                            Require(status.Text.Contains("Enter a server address"), "The server field should reject file URLs.");
                            address.Text = server + "error";
                            button.PerformClick();
                            await WaitFor(() => Task.FromResult(status.Text.Contains("HTTP 503")), "connection error screen");
                            address.Text = server;
                            button.PerformClick();
                        }
                        await WaitFor(async () => await browser.ExecuteScriptAsync(
                            "Boolean(document.getElementById('json-import')?.type === 'file' && typeof startStory === 'function')"
                        ) == "true" && !button.Visible, "Multiverse RP v63z and desktop connection");

                        if (!reopening)
                        {
                            Require(await browser.ExecuteScriptAsync("matchMedia('(prefers-color-scheme: dark)').matches") == "true",
                                "WebView2 did not get the dark color scheme.");
                            double screenScale = GetDpiForWindow(window.Handle) / 96.0;
                            var ratio = Convert.ToDouble(Json.DeserializeObject(await browser.ExecuteScriptAsync("devicePixelRatio")));
                            Require(ratio >= screenScale - 0.01, "WebView2 rasterization is below display DPI.");
                            var viewMenu = (ToolStripMenuItem)window.MainMenuStrip.Items[1];
                            viewMenu.DropDownItems[0].PerformClick();
                            await WaitFor(async () => Convert.ToDouble(Json.DeserializeObject(
                                await browser.ExecuteScriptAsync("devicePixelRatio"))) > ratio, "zoom in");
                            viewMenu.DropDownItems[2].PerformClick();
                            Require(Math.Abs(browser.ZoomFactor - 1.0) < 0.001, "Zoom reset failed.");
                            Console.WriteLine("Passed native dark caption and menu, WebView2 dark preference, per-monitor DPI and zoom.");
                            Require(File.ReadAllText(Path.Combine(profile, "server.txt")) == server, "The address was not remembered.");
                            var core = browser.CoreWebView2;
                            var root = Json.DeserializeObject(await core.CallDevToolsProtocolMethodAsync("DOM.getDocument", "{}"));
                            int rootId = NodeProperty(root, "root", "nodeId");
                            int input = Property(await core.CallDevToolsProtocolMethodAsync("DOM.querySelector",
                                Json.Serialize(new { nodeId = rootId, selector = "#json-import" })), "nodeId");
                            await core.CallDevToolsProtocolMethodAsync("DOM.setFileInputFiles",
                                Json.Serialize(new { nodeId = input, files = new[] { card } }));
                            await WaitFor(async () => await browser.ExecuteScriptAsync(
                                "document.getElementById('character-import-review').open && document.getElementById('character-import-name').textContent.includes('Desktop Fixture')"
                            ) == "true", "character card import review");

                            string download = Path.Combine(profile, "card-download.json");
                            core.DownloadStarting += delegate(object sender, Microsoft.Web.WebView2.Core.CoreWebView2DownloadStartingEventArgs eventArgs)
                            {
                                eventArgs.ResultFilePath = download;
                                eventArgs.Handled = true;
                            };
                            await browser.ExecuteScriptAsync("document.getElementById('character-import-download').click()");
                            await WaitFor(() => Task.FromResult(File.Exists(download) && new FileInfo(download).Length > 20), "card download");
                            Require(File.ReadAllText(download).Contains("Desktop Fixture"), "The download did not contain the card.");
                            Console.WriteLine("Passed first launch, invalid URL, server failure and retry, v63z frontend rendering, card import preview and download.");

                            core.Navigate(server + "refresh-check");
                            await WaitFor(async () => await browser.ExecuteScriptAsync("window.refreshVersion") == "1",
                                "first cached asset load");
                            await browser.ExecuteScriptAsync("localStorage.setItem('refresh-recovery-check', 'kept')");
                            var serverMenu = (ToolStripMenuItem)window.MainMenuStrip.Items[0];
                            var refresh = (ToolStripMenuItem)serverMenu.DropDownItems["hard-refresh"];
                            Require(refresh.ShortcutKeys == (Keys.Control | Keys.Shift | Keys.R), "Hard refresh shortcut is missing.");
                            refresh.PerformClick();
                            await WaitFor(async () => await browser.ExecuteScriptAsync("window.refreshVersion") == "2",
                                "hard refresh fetching the cacheable asset again");
                            Require(await browser.ExecuteScriptAsync("localStorage.getItem('refresh-recovery-check')") == "\"kept\"",
                                "Hard refresh changed browser storage.");
                            Console.WriteLine("Passed hard refresh of a cacheable asset with local storage retained.");
                        }
                        else Console.WriteLine("Passed relaunch with the remembered server.");
                    }
                    catch (Exception error)
                    {
                        Console.Error.WriteLine(error);
                        failed = true;
                    }
                    finally
                    {
                        window.Close();
                    }
                };
                Application.Run(window);
            }
            return failed;
        }

        private static WebView2 View(Control control)
        {
            return control as WebView2 ?? control.Controls.Cast<Control>().Select(View).FirstOrDefault(item => item != null);
        }

        private static async Task WaitFor(Func<Task<bool>> condition, string action)
        {
            var timer = Stopwatch.StartNew();
            while (timer.Elapsed < TimeSpan.FromSeconds(12))
            {
                if (await condition()) return;
                await Task.Delay(75);
            }
            throw new TimeoutException(action);
        }

        private static void Require(bool passed, string message)
        {
            if (!passed) throw new InvalidOperationException(message);
        }

        private static int Property(string json, string name)
        {
            return (int)((System.Collections.Generic.Dictionary<string, object>)Json.DeserializeObject(json))[name];
        }

        private static int NodeProperty(object value, string key, string name)
        {
            var node = (System.Collections.Generic.Dictionary<string, object>)value;
            return (int)((System.Collections.Generic.Dictionary<string, object>)node[key])[name];
        }
    }
}
