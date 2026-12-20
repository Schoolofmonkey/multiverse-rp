using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MultiverseDesktop
{
    internal sealed class MultiverseWindow : Form
    {
        private const string RuntimeUrl = "https://developer.microsoft.com/microsoft-edge/webview2/";
        private readonly string profile;
        private readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = DesktopTheme.Window };
        private readonly Panel setup = new Panel { Dock = DockStyle.Fill, BackColor = DesktopTheme.Window };
        private readonly TextBox address = new TextBox { Name = "server-address", Dock = DockStyle.Top };
        private readonly Button connect = new Button { Name = "connect", Text = "Connect", AutoSize = true };
        private readonly Label status = new Label
        {
            Name = "connection-status", AutoSize = true,
            MaximumSize = new Size(430, 0), ForeColor = Color.FromArgb(255, 185, 169)
        };
        private readonly LinkLabel installRuntime = new LinkLabel
        {
            Text = "Get Microsoft Edge WebView2", AutoSize = true, Visible = false,
            LinkColor = Color.FromArgb(169, 191, 255)
        };
        private readonly ToolStripMenuItem reload = new ToolStripMenuItem("&Reload") { ShortcutKeys = Keys.F5 };
        private readonly ToolStripMenuItem hardRefresh = new ToolStripMenuItem("&Hard refresh")
        {
            Name = "hard-refresh", ShortcutKeys = Keys.Control | Keys.Shift | Keys.R
        };
        private readonly ToolStripMenuItem openInBrowser = new ToolStripMenuItem("Open in &browser");
        private Uri server;
        private ulong pendingNavigation;
        private bool openingServer;

        internal MultiverseWindow(string profileDirectory)
        {
            profile = profileDirectory;
            Text = "Multiverse RP";
            Font = new Font("Segoe UI", 10F);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96, 96);
            ClientSize = new Size(1280, 820);
            MinimumSize = new Size(480, 390);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = DesktopTheme.Window;
            Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);

            var menu = new MenuStrip();
            DesktopTheme.StyleMenu(menu);
            var serverMenu = new ToolStripMenuItem("&Server");
            var changeServer = new ToolStripMenuItem("Change &address…") { ShortcutKeys = Keys.Control | Keys.L };
            changeServer.Click += delegate { ShowSetup(""); };
            reload.Click += delegate { browser.Reload(); };
            hardRefresh.Click += async delegate { await HardRefresh(); };
            openInBrowser.Click += delegate { OpenExternal(server); };
            serverMenu.DropDownItems.AddRange(new ToolStripItem[]
            {
                changeServer, reload, hardRefresh, openInBrowser, new ToolStripSeparator(),
                new ToolStripMenuItem("E&xit", null, delegate { Close(); })
            });
            var viewMenu = new ToolStripMenuItem("&View");
            viewMenu.DropDownItems.AddRange(new ToolStripItem[]
            {
                new ToolStripMenuItem("Zoom &in", null, delegate { SetZoom(browser.ZoomFactor + 0.1); }),
                new ToolStripMenuItem("Zoom &out", null, delegate { SetZoom(browser.ZoomFactor - 0.1); }),
                new ToolStripMenuItem("&Reset zoom", null, delegate { SetZoom(1.0); })
            });
            menu.Items.AddRange(new ToolStripItem[] { serverMenu, viewMenu });
            MainMenuStrip = menu;

            var content = new Panel { Dock = DockStyle.Fill };
            content.Controls.Add(browser);
            content.Controls.Add(setup);
            Controls.Add(content);
            Controls.Add(menu);
            BuildSetup();
            Shown += InitializeBrowser;
        }

        protected override void OnHandleCreated(EventArgs args)
        {
            base.OnHandleCreated(args);
            DesktopTheme.ApplyCaption(Handle);
        }

        private void SetZoom(double factor)
        {
            if (browser.CoreWebView2 != null)
                browser.ZoomFactor = Math.Min(2.0, Math.Max(0.7, Math.Round(factor, 2)));
        }

        private async System.Threading.Tasks.Task HardRefresh()
        {
            var core = browser.CoreWebView2;
            if (core == null) return;
            try
            {
                await core.CallDevToolsProtocolMethodAsync("Page.reload", "{\"ignoreCache\":true}");
            }
            catch (Exception error)
            {
                if (!IsDisposed) ShowNotice("Hard refresh failed. " + error.Message);
            }
        }

        private void BuildSetup()
        {
            var center = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 1 };
            var card = new TableLayoutPanel
            {
                Anchor = AnchorStyles.None, Width = 448, AutoSize = true,
                AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(8),
                ColumnCount = 1, ForeColor = DesktopTheme.Text
            };
            card.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 432));
            var logo = new PictureBox
            {
                Size = new Size(52, 52), Image = Icon.ToBitmap(),
                SizeMode = PictureBoxSizeMode.Zoom, Margin = new Padding(0, 0, 0, 16)
            };
            var title = new Label
            {
                Text = "Connect to your server", Font = new Font(Font.FontFamily, 21, FontStyle.Bold),
                AutoSize = true, Margin = new Padding(0, 0, 0, 16)
            };
            var label = new Label { Text = "Server address", AutoSize = true, Margin = new Padding(0, 0, 0, 6) };
            var example = new Label
            {
                Text = "Enter the address you use in your browser.",
                AutoSize = true, ForeColor = DesktopTheme.MutedText, Margin = new Padding(0, 0, 0, 16)
            };
            address.AccessibleName = label.Text;
            address.BorderStyle = BorderStyle.None;
            address.BackColor = DesktopTheme.Surface;
            address.ForeColor = DesktopTheme.Text;
            var addressFrame = new Panel
            {
                Dock = DockStyle.Top, Height = address.PreferredHeight + 12,
                Padding = new Padding(6), Margin = new Padding(0, 0, 0, 8),
                BackColor = DesktopTheme.Surface
            };
            addressFrame.Controls.Add(address);
            addressFrame.Paint += delegate(object sender, PaintEventArgs args)
            {
                using (var border = new Pen(address.Focused ? DesktopTheme.MutedText : DesktopTheme.Border))
                    args.Graphics.DrawRectangle(border, 0, 0, addressFrame.Width - 1, addressFrame.Height - 1);
            };
            address.GotFocus += delegate { addressFrame.Invalidate(); };
            address.LostFocus += delegate { addressFrame.Invalidate(); };
            DesktopTheme.StyleButton(connect);
            connect.Padding = new Padding(16, 5, 16, 5);
            connect.Margin = new Padding(0, 0, 0, 12);
            connect.Enabled = false;
            connect.Click += delegate { Connect(); };
            installRuntime.LinkClicked += delegate { OpenExternal(new Uri(RuntimeUrl)); };

            foreach (Control control in new Control[] { logo, title, label, addressFrame, example, connect, status, installRuntime })
                card.Controls.Add(control);
            center.Controls.Add(card);
            setup.Controls.Add(center);
            ShowSetup("");
        }

        private async void InitializeBrowser(object sender, EventArgs args)
        {
            try
            {
                Directory.CreateDirectory(profile);
                string path = Path.Combine(profile, "server.txt");
                if (File.Exists(path)) address.Text = File.ReadAllText(path).Trim();
                var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(profile, "WebView"));
                if (IsDisposed) return;
                await browser.EnsureCoreWebView2Async(environment);
                if (IsDisposed) return;
                var core = browser.CoreWebView2;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = false;
                core.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Dark;
                core.NavigationStarting += NavigationStarting;
                core.NavigationCompleted += NavigationCompleted;
                core.NewWindowRequested += NewWindowRequested;
                connect.Enabled = true;
                if (address.Text.Length > 0) Connect();
                else address.Focus();
            }
            catch (WebView2RuntimeNotFoundException)
            {
                if (IsDisposed) return;
                ShowSetup("Install Microsoft Edge WebView2 Runtime, then reopen Multiverse RP.");
                installRuntime.Visible = true;
            }
            catch (Exception error)
            {
                if (!IsDisposed) ShowSetup("Multiverse RP couldn’t open its browser window. " + error.Message);
            }
        }

        internal static bool TryServerAddress(string input, out Uri result)
        {
            input = input.Trim();
            if (input.Length > 0 && !input.Contains("://")) input = "http://" + input;
            return TryWebAddress(input, out result) && result.UserInfo.Length == 0 &&
                result.Query.Length == 0 && result.Fragment.Length == 0;
        }

        private static bool TryWebAddress(string text, out Uri uri)
        {
            return Uri.TryCreate(text, UriKind.Absolute, out uri) &&
                (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
                uri.Host.Length > 0;
        }

        private bool SameOrigin(Uri target)
        {
            return server != null && target.Scheme == server.Scheme &&
                string.Equals(target.IdnHost, server.IdnHost, StringComparison.OrdinalIgnoreCase) &&
                target.Port == server.Port;
        }

        private void ShowSetup(string message)
        {
            browser.Visible = false;
            setup.BringToFront();
            setup.Visible = true;
            status.Text = message;
            reload.Enabled = false;
            hardRefresh.Enabled = false;
            openInBrowser.Enabled = server != null;
            AcceptButton = connect;
            address.Focus();
        }

        private void Connect()
        {
            if (browser.CoreWebView2 == null) return;
            Uri selected;
            if (!TryServerAddress(address.Text, out selected))
            {
                ShowSetup("Enter a server address such as http://multiverse.local:8080.");
                return;
            }
            server = selected;
            address.Text = selected.AbsoluteUri;
            status.Text = "Connecting…";
            openingServer = true;
            pendingNavigation = 0;
            browser.CoreWebView2.Navigate(selected.AbsoluteUri);
        }

        private void NavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs args)
        {
            Uri target;
            bool web = TryWebAddress(args.Uri, out target);
            if (web && SameOrigin(target))
            {
                if (openingServer && pendingNavigation == 0) pendingNavigation = args.NavigationId;
                return;
            }
            args.Cancel = true;
            if (openingServer && args.IsRedirected && args.NavigationId == pendingNavigation)
            {
                openingServer = false;
                ShowSetup(web
                    ? "The server redirected to " + target.GetLeftPart(UriPartial.Authority) + ". Enter the final server address to connect."
                    : "The server redirected to an unsupported address.");
            }
            else if (web && args.IsUserInitiated) OpenExternal(target);
        }

        private void NavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            if (openingServer && args.NavigationId != pendingNavigation) return;
            if (!openingServer && setup.Visible) return;
            bool persist = openingServer;
            openingServer = false;
            // Keep HTTP auth pages available to the user. Network failures and server
            // errors go back to the connection screen, where the address can be retried.
            if ((!args.IsSuccess && args.HttpStatusCode != 401) || args.HttpStatusCode >= 400 && args.HttpStatusCode != 401)
            {
                if (args.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                ShowSetup(args.HttpStatusCode >= 400
                    ? "The server returned HTTP " + args.HttpStatusCode + ". Check the address and try again."
                    : "Couldn’t reach the server. Check the address and try again.");
                return;
            }
            if (persist && server != null)
            {
                try
                {
                    string file = Path.Combine(profile, "server.txt");
                    string temporary = file + ".new";
                    File.WriteAllText(temporary, server.AbsoluteUri);
                    if (File.Exists(file)) File.Replace(temporary, file, null);
                    else File.Move(temporary, file);
                }
                catch (Exception error)
                {
                    if (!(error is IOException) && !(error is UnauthorizedAccessException)) throw;
                    ShowNotice("Connected, but the server address couldn’t be saved.");
                }
            }
            setup.Visible = false;
            browser.Visible = true;
            AcceptButton = null;
            reload.Enabled = true;
            hardRefresh.Enabled = true;
            openInBrowser.Enabled = true;
            browser.Focus();
        }

        private void NewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            Uri target;
            if (!args.IsUserInitiated || !TryWebAddress(args.Uri, out target)) return;
            if (SameOrigin(target)) browser.CoreWebView2.Navigate(target.AbsoluteUri);
            else OpenExternal(target);
        }

        private void OpenExternal(Uri uri)
        {
            if (uri == null) return;
            try
            {
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
            }
            catch (Win32Exception)
            {
                ShowNotice("Windows couldn’t open your browser.");
            }
        }

        private void ShowNotice(string message)
        {
            using (var dialog = new Form
            {
                Text = Text, Font = Font, AutoScaleMode = AutoScaleMode.Dpi,
                ClientSize = new Size(420, 120), BackColor = DesktopTheme.Window,
                ForeColor = DesktopTheme.Text, Padding = new Padding(16),
                StartPosition = FormStartPosition.CenterParent, FormBorderStyle = FormBorderStyle.FixedDialog,
                ShowInTaskbar = false, MinimizeBox = false, MaximizeBox = false
            })
            {
                dialog.HandleCreated += delegate { DesktopTheme.ApplyCaption(dialog.Handle); };
                var label = new Label { Text = message, Dock = DockStyle.Fill };
                var close = new Button { Text = "OK", Dock = DockStyle.Bottom, DialogResult = DialogResult.OK };
                DesktopTheme.StyleButton(close);
                dialog.Controls.Add(label);
                dialog.Controls.Add(close);
                dialog.AcceptButton = dialog.CancelButton = close;
                dialog.ShowDialog(this);
            }
        }
    }
}
