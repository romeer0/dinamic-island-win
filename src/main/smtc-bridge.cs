using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Windows.Media.Control;
using Windows.Storage.Streams;

internal static class Program {
  [DllImport("user32.dll")]
  private static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  [DllImport("user32.dll")]
  private static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetClassName(IntPtr h, StringBuilder sb, int max);

  [DllImport("user32.dll")]
  private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

  [DllImport("user32.dll")]
  private static extern bool IsIconic(IntPtr h);

  [DllImport("user32.dll")]
  private static extern bool IsWindowVisible(IntPtr h);

  [DllImport("shell32.dll")]
  private static extern int SHQueryUserNotificationState(out int pquns);

  [DllImport("user32.dll")]
  private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

  [DllImport("user32.dll")]
  private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

  [DllImport("user32.dll")]
  private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

  [StructLayout(LayoutKind.Sequential)]
  private struct RECT {
    public int Left, Top, Right, Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct MONITORINFO {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public int dwFlags;
  }

  private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
  private static readonly object OutLock = new object();

  private static string _lastKey = "";
  private static bool _needThumb = false;
  private static int _thumbTries = 0;

  private static void GetForegroundState(uint selfPid, out bool inWindow, out bool fullscreen) {
    inWindow = false;
    fullscreen = false;

    int quns = 0;
    int qHr = -1;
    try { qHr = SHQueryUserNotificationState(out quns); } catch { }
    if (qHr == 0 && (quns == 3 || quns == 4)) {
      inWindow = true;
      fullscreen = true;
      return;
    }

    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || !IsWindowVisible(h) || IsIconic(h)) return;
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    if (pid == 0 || (selfPid != 0 && pid == selfPid)) return;

    var sb = new StringBuilder(128);
    GetClassName(h, sb, sb.Capacity);
    string cls = sb.ToString();
    if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" ||
        cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow" ||
        cls == "TopLevelWindowForOverflowXamlIsland") {
      return;
    }

    inWindow = true;
    if (qHr == 0 && quns == 2) {
      fullscreen = true;
      return;
    }

    RECT wr;
    if (!GetWindowRect(h, out wr)) return;
    IntPtr mon = MonitorFromWindow(h, 2);
    if (mon == IntPtr.Zero) return;
    var mi = new MONITORINFO { cbSize = Marshal.SizeOf(typeof(MONITORINFO)) };
    if (!GetMonitorInfo(mon, ref mi)) return;

    bool coversMon = wr.Left <= mi.rcMonitor.Left + 2 &&
                     wr.Top <= mi.rcMonitor.Top + 2 &&
                     wr.Right >= mi.rcMonitor.Right - 2 &&
                     wr.Bottom >= mi.rcMonitor.Bottom - 2;
    if (!coversMon) return;

    bool hasTaskbarSpace = (mi.rcWork.Bottom < mi.rcMonitor.Bottom - 4) ||
                           (mi.rcWork.Top > mi.rcMonitor.Top + 4) ||
                           (mi.rcWork.Left > mi.rcMonitor.Left + 4) ||
                           (mi.rcWork.Right < mi.rcMonitor.Right - 4);
    if (hasTaskbarSpace) {
      fullscreen = true;
      return;
    }

    int style = GetWindowLong(h, -16);
    bool normalMaximized = (style & 0x01000000) != 0 &&
                           (style & 0x00C00000) == 0x00C00000 &&
                           (style & 0x00040000) != 0;
    if (!normalMaximized) fullscreen = true;
  }

  private static void Emit(object obj) {
    string line = Json.Serialize(obj);
    lock (OutLock) {
      Console.Out.WriteLine(line);
      Console.Out.Flush();
    }
  }

  private static T AwaitOp<T>(Windows.Foundation.IAsyncOperation<T> op) {
    if (op == null) return default(T);
    var t = op.AsTask();
    if (!t.Wait(5000)) return default(T);
    return t.IsCompleted ? t.Result : default(T);
  }

  private static string GetThumb(GlobalSystemMediaTransportControlsSessionMediaProperties props) {
    try {
      IRandomAccessStreamReference refStream = props.Thumbnail;
      if (refStream == null) return null;
      using (IRandomAccessStreamWithContentType stream = AwaitOp(refStream.OpenReadAsync())) {
        if (stream == null) return null;
        using (Stream net = stream.AsStreamForRead())
        using (var ms = new MemoryStream()) {
          net.CopyTo(ms);
          byte[] bytes = ms.ToArray();
          if (bytes.Length < 48) return null;
          string mime = string.IsNullOrEmpty(stream.ContentType) ? "image/png" : stream.ContentType;
          return "data:" + mime + ";base64," + Convert.ToBase64String(bytes);
        }
      }
    } catch {
      return null;
    }
  }

  private static void PollMedia(GlobalSystemMediaTransportControlsSessionManager mgr) {
    if (mgr == null) return;
    GlobalSystemMediaTransportControlsSession s = mgr.GetCurrentSession();
    if (s == null) {
      _lastKey = "";
      Emit(new Dictionary<string, object> { { "active", false } });
      return;
    }

    var props = AwaitOp(s.TryGetMediaPropertiesAsync());
    var info = s.GetPlaybackInfo();
    var tl = s.GetTimelineProperties();

    string title = props != null ? (props.Title ?? "") : "";
    string artist = props != null ? (props.Artist ?? "") : "";
    string album = props != null ? (props.AlbumTitle ?? "") : "";
    string app = s.SourceAppUserModelId ?? "";
    string key = app + "|" + title + "|" + artist;

    if (key != _lastKey) {
      _lastKey = key;
      _needThumb = true;
      _thumbTries = 0;
    }

    bool playing = info != null && (int)info.PlaybackStatus == 4;
    double dur = 0;
    double pos = 0;
    if (tl != null) {
      double start = tl.StartTime.TotalSeconds;
      double end = tl.EndTime.TotalSeconds;
      dur = Math.Max(0, end - start);
      pos = tl.Position.TotalSeconds - start;
      if (playing && dur > 0) {
        pos += (DateTimeOffset.UtcNow - tl.LastUpdatedTime).TotalSeconds;
      }
      if (pos < 0) pos = 0;
      if (dur > 0 && pos > dur) pos = dur;
    }

    var payload = new Dictionary<string, object> {
      { "active", true },
      { "key", key },
      { "app", app },
      { "title", title },
      { "artist", artist },
      { "album", album },
      { "playing", playing },
      { "pos", Math.Round(pos, 2) },
      { "dur", Math.Round(dur, 2) },
    };

    if (_needThumb && props != null) {
      string thumb = GetThumb(props);
      _thumbTries++;
      if (!string.IsNullOrEmpty(thumb)) {
        payload["art"] = thumb;
        _needThumb = false;
      } else if (_thumbTries >= 6) {
        _needThumb = false;
      }
    }

    Emit(payload);
  }

  private static void HandleCommand(string line, GlobalSystemMediaTransportControlsSessionManager mgr) {
    var cmdObj = Json.Deserialize<Dictionary<string, object>>(line);
    if (cmdObj == null || !cmdObj.ContainsKey("cmd")) return;
    string cmd = Convert.ToString(cmdObj["cmd"]);
    if (cmd == "mute") {
      keybd_event(0xAD, 0, 0, UIntPtr.Zero);
      keybd_event(0xAD, 0, 2, UIntPtr.Zero);
      return;
    }
    if (mgr == null) return;
    var s = mgr.GetCurrentSession();
    if (s == null) return;
    switch (cmd) {
      case "toggle": AwaitOp(s.TryTogglePlayPauseAsync()); break;
      case "next": AwaitOp(s.TrySkipNextAsync()); break;
      case "prev": AwaitOp(s.TrySkipPreviousAsync()); break;
      case "seek":
        if (cmdObj.ContainsKey("arg") && cmdObj["arg"] != null) {
          double sec = Convert.ToDouble(cmdObj["arg"], System.Globalization.CultureInfo.InvariantCulture);
          AwaitOp(s.TryChangePlaybackPositionAsync((long)(sec * 10000000.0)));
        }
        break;
    }
  }

  private static int Main() {
    Console.OutputEncoding = new UTF8Encoding(false);

    uint selfPid = 0;
    string pidEnv = Environment.GetEnvironmentVariable("ISLAND_SELF_PID");
    if (!string.IsNullOrEmpty(pidEnv)) uint.TryParse(pidEnv, out selfPid);

    GlobalSystemMediaTransportControlsSessionManager mgr = null;
    try {
      mgr = AwaitOp(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
    } catch { }

    if (mgr == null) {
      Emit(new Dictionary<string, object> { { "active", false }, { "unsupported", true } });
    }

    var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
    Task<string> readTask = reader.ReadLineAsync();
    var sw = Stopwatch.StartNew();
    long lastPoll = -5000;
    long lastFg = -5000;
    bool? lastInWin = null;
    bool? lastFs = null;

    while (true) {
      bool force = false;
      if (readTask.IsCompleted) {
        string line = readTask.Result;
        if (line == null) break;
        readTask = reader.ReadLineAsync();
        try {
          HandleCommand(line, mgr);
          force = true;
        } catch { }
      }

      if (sw.ElapsedMilliseconds - lastFg >= 150) {
        lastFg = sw.ElapsedMilliseconds;
        try {
          bool inWin;
          bool fs;
          GetForegroundState(selfPid, out inWin, out fs);
          if (!lastInWin.HasValue || lastInWin.Value != inWin || !lastFs.HasValue || lastFs.Value != fs) {
            lastInWin = inWin;
            lastFs = fs;
            Emit(new Dictionary<string, object> {
              { "kind", "fg" },
              { "inWindow", inWin },
              { "fullscreen", fs },
            });
          }
        } catch { }
      }

      if (mgr != null && (force || sw.ElapsedMilliseconds - lastPoll >= 1000)) {
        lastPoll = sw.ElapsedMilliseconds;
        try {
          PollMedia(mgr);
        } catch (Exception ex) {
          Emit(new Dictionary<string, object> { { "active", false }, { "error", ex.Message } });
        }
      }

      Thread.Sleep(60);
    }
    return 0;
  }
}
