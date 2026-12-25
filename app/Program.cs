// The window. It starts the small server (server.mjs) and shows its page, nothing else.
// Made with the C# compiler that comes with Windows, so only C# 5 is used here.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Orbit")]
[assembly: AssemblyProduct("Orbit")]
[assembly: AssemblyCompany("lwykq")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace Orbit
{
    static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr a, IntPtr b);
        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);

        public static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory;
        public static string Title = "Orbit";
        public static string Data;
        public static int ShowYourself;
        /// <summary>"--demo" shows made-up chats.</summary>
        public static bool IsDemo;

        [STAThread]
        static void Main(string[] args)
        {
            IsDemo = Array.IndexOf(args, "--demo") >= 0;
            string edition = Path.Combine(Folder, "edition.json");
            if (File.Exists(edition))
            {
                var known = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(edition));
                object value;
                if (known.TryGetValue("title", out value)) Title = (string)value;
                if (known.TryGetValue("data", out value)) Data = (string)value;
            }
            if (Data == null) Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "lwykq", Title);
            string other = Environment.GetEnvironmentVariable("ORBIT_DATA");
            if (!string.IsNullOrEmpty(other)) Data = other;
            if (IsDemo) Data = Path.Combine(Data, "demo");

            // One window is enough. A second start brings the first one to the front.
            string id = "Orbit." + Convert.ToBase64String(Encoding.UTF8.GetBytes(Data.ToLowerInvariant())).Replace("/", "_").TrimEnd('=');
            if (id.Length > 120) id = id.Substring(0, 60) + id.Substring(id.Length - 60);
            ShowYourself = RegisterWindowMessage(id);
            bool isFirst;
            // "--quit" asks it to close instead. The setup does that before it puts a new version in.
            bool isGoodbye = Array.IndexOf(args, "--quit") >= 0;
            using (new Mutex(true, "Local\\" + id, out isFirst))
            {
                if (!isFirst)
                {
                    AllowSetForegroundWindow(-1);
                    PostMessage((IntPtr)0xFFFF, ShowYourself, (IntPtr)(isGoodbye ? 1 : 0), IntPtr.Zero);
                }
                if (!isFirst || isGoodbye) return;
                SetCurrentProcessExplicitAppUserModelID(id);
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Directory.CreateDirectory(Data);
                Application.Run(new Window());
            }
        }
    }

    sealed class Window : Form
    {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);

        readonly WebView2 view = new WebView2();
        readonly string placeFile = Path.Combine(Program.Data, "window.txt");
        Process server;
        string home;
        int restarts;
        bool isClosing;
        FormBorderStyle border;
        FormWindowState state;

        public Window()
        {
            Text = Program.Title;
            BackColor = Color.Black;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            MinimumSize = new Size(560, 420);
            StartPosition = FormStartPosition.Manual;
            Place();
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = Color.Black;
            Controls.Add(view);
            Load += async (s, e) => await Open();
            Resize += (s, e) => FitText();
            FormClosing += (s, e) => { isClosing = true; RememberPlace(); };
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int yes = 1, black = 0, text = 0x00B4B4B4;
            DwmSetWindowAttribute(Handle, 20, ref yes, 4);
            // The title bar as black as the sky. Older Windows ignores this.
            DwmSetWindowAttribute(Handle, 35, ref black, 4);
            DwmSetWindowAttribute(Handle, 36, ref text, 4);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Program.ShowYourself && Program.ShowYourself != 0)
            {
                if (m.WParam == (IntPtr)1) { Close(); return; }
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Maximized;
                Activate();
            }
            base.WndProc(ref m);
        }

        void Place()
        {
            Rectangle all = Screen.PrimaryScreen.WorkingArea;
            Size size = new Size(Math.Min(1440, all.Width * 9 / 10), Math.Min(900, all.Height * 9 / 10));
            Bounds = new Rectangle(all.X + (all.Width - size.Width) / 2, all.Y + (all.Height - size.Height) / 2, size.Width, size.Height);
            WindowState = FormWindowState.Maximized;
            try
            {
                string[] parts = File.ReadAllText(placeFile).Split(' ');
                var last = new Rectangle(int.Parse(parts[0]), int.Parse(parts[1]), int.Parse(parts[2]), int.Parse(parts[3]));
                bool isSeen = false;
                foreach (Screen screen in Screen.AllScreens) if (Rectangle.Intersect(screen.WorkingArea, last).Width > 200) isSeen = true;
                if (!isSeen) return;
                WindowState = FormWindowState.Normal;
                Bounds = last;
                if (parts[4] == "big") WindowState = FormWindowState.Maximized;
            }
            catch (Exception) { /* The first start, or a broken file: the middle of the screen is fine. */ }
        }

        void RememberPlace()
        {
            if (FormBorderStyle == FormBorderStyle.None) return;
            Rectangle at = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            try { File.WriteAllText(placeFile, at.X + " " + at.Y + " " + at.Width + " " + at.Height + " " + (WindowState == FormWindowState.Maximized ? "big" : "small")); }
            catch (IOException) { }
        }

        async Task Open()
        {
            string trouble = null;
            try
            {
                var options = new CoreWebView2EnvironmentOptions("--force_high_performance_gpu");
                Task<CoreWebView2Environment> making = CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Data, "window"), options);
                home = await StartServer();
                await view.EnsureCoreWebView2Async(await making);
                Prepare(view.CoreWebView2);
                FitText();
                view.CoreWebView2.Navigate(home);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                trouble = "Windows is missing WebView2, which draws the window.\n\nGet it from Microsoft: https://go.microsoft.com/fwlink/p/?LinkId=2124703";
            }
            catch (Exception error)
            {
                trouble = "It did not start.\n\n" + error.Message;
            }
            if (trouble == null || isClosing) return;
            MessageBox.Show(this, trouble, Program.Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }

        /// <summary>Bigger letters on a big window, so they are readable from where you sit.</summary>
        void FitText()
        {
            if (view.CoreWebView2 == null || WindowState == FormWindowState.Minimized) return;
            double wide = ClientSize.Width * 96.0 / DeviceDpi;
            double zoom = Math.Round(Math.Max(1, Math.Min(1.4, wide / 1950)), 2);
            if (Math.Abs(view.ZoomFactor - zoom) > 0.01) view.ZoomFactor = zoom;
        }

        void Prepare(CoreWebView2 page)
        {
            page.Settings.AreDevToolsEnabled = false;
            page.Settings.IsStatusBarEnabled = false;
            page.Settings.IsZoomControlEnabled = false;
            page.Settings.IsPinchZoomEnabled = false;
            page.Settings.AreBrowserAcceleratorKeysEnabled = false;
            page.Settings.IsPasswordAutosaveEnabled = false;
            page.Settings.IsGeneralAutofillEnabled = false;
            page.NewWindowRequested += (s, e) => { e.Handled = true; OpenOutside(e.Uri); };
            page.NavigationStarting += (s, e) =>
            {
                if (new Uri(e.Uri).GetLeftPart(UriPartial.Authority) == new Uri(home).GetLeftPart(UriPartial.Authority)) return;
                e.Cancel = true;
                OpenOutside(e.Uri);
            };
            page.PermissionRequested += (s, e) => { if (e.PermissionKind != CoreWebView2PermissionKind.ClipboardRead) e.State = CoreWebView2PermissionState.Deny; };
            page.WebMessageReceived += (s, e) =>
            {
                if (home == null || !e.Source.StartsWith(new Uri(home).GetLeftPart(UriPartial.Authority) + "/")) return;
                string wish = e.TryGetWebMessageAsString();
                if (wish == "look") Blink();
                if (wish == "folder") BeginInvoke(new Action(() => page.PostWebMessageAsString(PickFolder())));
            };
            page.ProcessFailed += (s, e) => { if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) page.Reload(); };
            page.ContainsFullScreenElementChanged += (s, e) => FullScreen(page.ContainsFullScreenElement);
        }

        [StructLayout(LayoutKind.Sequential)]
        struct FlashInfo { public uint Size; public IntPtr Window; public uint Flags; public uint Count; public uint Pause; }
        [DllImport("user32.dll")]
        static extern bool FlashWindowEx(ref FlashInfo info);

        /// <summary>The icon in the taskbar blinks until you look. It never comes to the front by itself.</summary>
        void Blink()
        {
            if (Form.ActiveForm == this) return;
            var info = new FlashInfo { Window = Handle, Flags = 2 | 12, Count = 3 };
            info.Size = (uint)Marshal.SizeOf(info);
            FlashWindowEx(ref info);
        }

        /// <summary>The folder window of Windows. Gives nothing when it is closed.</summary>
        string PickFolder()
        {
            using (var window = new FolderBrowserDialog { Description = "Where should Claude work?", ShowNewFolderButton = true })
                return window.ShowDialog(this) == DialogResult.OK ? window.SelectedPath : "";
        }

        static void OpenOutside(string address)
        {
            Uri link;
            if (!Uri.TryCreate(address, UriKind.Absolute, out link) || (link.Scheme != "https" && link.Scheme != "http")) return;
            Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true });
        }

        void FullScreen(bool isFull)
        {
            if (isFull)
            {
                border = FormBorderStyle;
                state = WindowState;
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
            }
            else
            {
                FormBorderStyle = border;
                WindowState = FormWindowState.Normal;
                WindowState = state;
            }
        }

        /// <summary>Starts server.mjs and waits for the address it says. The key in it is new every time.</summary>
        async Task<string> StartServer()
        {
            var start = new ProcessStartInfo(Path.Combine(Program.Folder, "node.exe"), "\"" + Path.Combine(Program.Folder, "server.mjs") + "\" --tell" + (Program.IsDemo ? " --demo" : ""))
            {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Program.Data,
                RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
            };
            start.EnvironmentVariables["ORBIT_DATA"] = Program.Data;
            var wrong = new StringBuilder();
            server = new Process { StartInfo = start, EnableRaisingEvents = true };
            server.ErrorDataReceived += (s, e) => { if (e.Data != null && wrong.Length < 4000) wrong.AppendLine(e.Data); };
            server.Exited += (s, e) => { if (!isClosing && IsHandleCreated) BeginInvoke(new Action(ServerGone)); };
            server.Start();
            server.BeginErrorReadLine();
            Task<string> line = server.StandardOutput.ReadLineAsync();
            if (await Task.WhenAny(line, Task.Delay(20000)) != line || line.Result == null) throw new Exception(wrong.Length > 0 ? wrong.ToString() : "The part that reads your chats gave no answer.");
            return line.Result;
        }

        async void ServerGone()
        {
            if (home == null || isClosing || ++restarts > 5) return;
            try
            {
                home = await StartServer();
                view.CoreWebView2.Navigate(home);
            }
            catch (Exception error)
            {
                MessageBox.Show(this, error.Message, Program.Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }
    }
}
