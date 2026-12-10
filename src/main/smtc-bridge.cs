using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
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

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool CloseHandle(IntPtr hObject);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool SetProcessWorkingSetSize(IntPtr hProcess, IntPtr dwMinimumWorkingSetSize, IntPtr dwMaximumWorkingSetSize);

  private const uint PROCESS_SET_QUOTA = 0x0100;
  private const uint PROCESS_QUERY_INFORMATION = 0x0400;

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

  private static readonly object OutLock = new object();
  private static readonly StringBuilder _clsBuf = new StringBuilder(128);
  private static readonly Regex _cmdRe = new Regex("\"cmd\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.Compiled);
  private static readonly Regex _argStrRe = new Regex("\"arg\"\\s*:\\s*\"([^\"]*)\"", RegexOptions.Compiled);
  private static readonly Regex _argNumRe = new Regex("\"arg\"\\s*:\\s*(-?\\d+(?:\\.\\d+)?)", RegexOptions.Compiled);

  private static string _lastKey = "";
  private static bool _needThumb = false;
  private static int _thumbTries = 0;
  private static bool? _lastActive = null;
  private static bool _lastPlaying = false;
  private static double _lastDur = -1;
  private static double _lastEmitPos = 0;
  private static long _lastEmitMs = 0;

  private static void TrimSelf() {
    try {
      GC.Collect(2, GCCollectionMode.Optimized);
      GC.WaitForPendingFinalizers();
      SetProcessWorkingSetSize(Process.GetCurrentProcess().Handle, (IntPtr)(-1), (IntPtr)(-1));
    } catch { }
  }

  private static void TrimPids(string csv) {
    if (!string.IsNullOrEmpty(csv)) {
      string[] parts = csv.Split(',');
      for (int i = 0; i < parts.Length; i++) {
        uint pid;
        if (!uint.TryParse(parts[i].Trim(), out pid) || pid == 0) continue;
        IntPtr h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION, false, pid);
        if (h != IntPtr.Zero) {
          try { SetProcessWorkingSetSize(h, (IntPtr)(-1), (IntPtr)(-1)); } catch { }
          CloseHandle(h);
        }
      }
    }
    TrimSelf();
  }

  private static void AppendJsonStr(StringBuilder sb, string s) {
    sb.Append('"');
    if (!string.IsNullOrEmpty(s)) {
      for (int i = 0; i < s.Length; i++) {
        char c = s[i];
        switch (c) {
          case '"': sb.Append("\\\""); break;
          case '\\': sb.Append("\\\\"); break;
          case '\b': sb.Append("\\b"); break;
          case '\f': sb.Append("\\f"); break;
          case '\n': sb.Append("\\n"); break;
          case '\r': sb.Append("\\r"); break;
          case '\t': sb.Append("\\t"); break;
          default:
            if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
            else sb.Append(c);
            break;
        }
      }
    }
    sb.Append('"');
  }

  private static void EmitLine(string json) {
    lock (OutLock) {
      Console.Out.WriteLine(json);
      Console.Out.Flush();
    }
  }

  private static void EmitFg(bool inWindow, bool fullscreen) {
    EmitLine("{\"kind\":\"fg\",\"inWindow\":" + (inWindow ? "true" : "false") +
      ",\"fullscreen\":" + (fullscreen ? "true" : "false") + "}");
  }

  private static void EmitInactive(string extraKey, string extraVal) {
    var sb = new StringBuilder(64);
    sb.Append("{\"active\":false");
    if (!string.IsNullOrEmpty(extraKey)) {
      sb.Append(',');
      AppendJsonStr(sb, extraKey);
      sb.Append(':');
      if (extraKey == "unsupported") sb.Append(extraVal);
      else AppendJsonStr(sb, extraVal);
    }
    sb.Append('}');
    EmitLine(sb.ToString());
  }

  private static void EmitMedia(string key, string app, string title, string artist, string album,
      bool playing, double pos, double dur, string art) {
    var sb = new StringBuilder(art != null ? art.Length + 256 : 256);
    sb.Append("{\"active\":true,\"key\":");
    AppendJsonStr(sb, key);
    sb.Append(",\"app\":");
    AppendJsonStr(sb, app);
    sb.Append(",\"title\":");
    AppendJsonStr(sb, title);
    sb.Append(",\"artist\":");
    AppendJsonStr(sb, artist);
    sb.Append(",\"album\":");
    AppendJsonStr(sb, album);
    sb.Append(",\"playing\":").Append(playing ? "true" : "false");
    sb.Append(",\"pos\":").Append(Math.Round(pos, 2).ToString(CultureInfo.InvariantCulture));
    sb.Append(",\"dur\":").Append(Math.Round(dur, 2).ToString(CultureInfo.InvariantCulture));
    if (!string.IsNullOrEmpty(art)) {
      sb.Append(",\"art\":");
      AppendJsonStr(sb, art);
    }
    sb.Append('}');
    EmitLine(sb.ToString());
  }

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

    _clsBuf.Clear();
    GetClassName(h, _clsBuf, _clsBuf.Capacity);
    string cls = _clsBuf.ToString();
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

  private static void PollMedia(GlobalSystemMediaTransportControlsSessionManager mgr, bool force, long nowMs) {
    if (mgr == null) return;
    GlobalSystemMediaTransportControlsSession s = mgr.GetCurrentSession();
    if (s == null) {
      if (_lastActive != false || force) {
        _lastActive = false;
        _lastKey = "";
        EmitInactive(null, null);
      }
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

    bool keyChanged = key != _lastKey;
    if (keyChanged) {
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

    string thumb = null;
    if (_needThumb && props != null) {
      thumb = GetThumb(props);
      _thumbTries++;
      if (!string.IsNullOrEmpty(thumb) || _thumbTries >= 6) {
        _needThumb = false;
      }
    }

    double expectedPos = _lastEmitPos + (_lastPlaying ? (nowMs - _lastEmitMs) / 1000.0 : 0);
    if (_lastDur > 0 && expectedPos > _lastDur) expectedPos = _lastDur;

    bool shouldEmit = force || _lastActive != true || keyChanged || playing != _lastPlaying ||
                      Math.Abs(dur - _lastDur) > 0.5 || !string.IsNullOrEmpty(thumb) ||
                      (playing && Math.Abs(pos - expectedPos) > 2.0) ||
                      (!playing && Math.Abs(pos - _lastEmitPos) > 1.0);

    if (!shouldEmit) return;

    _lastActive = true;
    _lastPlaying = playing;
    _lastDur = dur;
    _lastEmitPos = pos;
    _lastEmitMs = nowMs;

    EmitMedia(key, app, title, artist, album, playing, pos, dur, thumb);
  }

  private static bool HandleCommand(string line, GlobalSystemMediaTransportControlsSessionManager mgr) {
    var m = _cmdRe.Match(line);
    if (!m.Success) return false;
    string cmd = m.Groups[1].Value;
    if (cmd == "trim") {
      var a = _argStrRe.Match(line);
      TrimPids(a.Success ? a.Groups[1].Value : "");
      return false;
    }
    if (cmd == "mute") {
      keybd_event(0xAD, 0, 0, UIntPtr.Zero);
      keybd_event(0xAD, 0, 2, UIntPtr.Zero);
      return true;
    }
    if (mgr == null) return false;
    var s = mgr.GetCurrentSession();
    if (s == null) return false;
    switch (cmd) {
      case "toggle": AwaitOp(s.TryTogglePlayPauseAsync()); return true;
      case "next": AwaitOp(s.TrySkipNextAsync()); return true;
      case "prev": AwaitOp(s.TrySkipPreviousAsync()); return true;
      case "seek":
        var n = _argNumRe.Match(line);
        if (n.Success) {
          double sec;
          if (double.TryParse(n.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out sec)) {
            AwaitOp(s.TryChangePlaybackPositionAsync((long)(sec * 10000000.0)));
            return true;
          }
        }
        break;
    }
    return false;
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
      EmitInactive("unsupported", "true");
    }

    var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
    Task<string> readTask = reader.ReadLineAsync();
    var sw = Stopwatch.StartNew();
    long lastPoll = -5000;
    long lastFg = -5000;
    long lastTrim = 0;
    bool didBootTrim = false;
    bool? lastInWin = null;
    bool? lastFs = null;

    while (true) {
      long nowMs = sw.ElapsedMilliseconds;
      bool force = false;
      if (readTask.IsCompleted) {
        string line = readTask.Result;
        if (line == null) break;
        readTask = reader.ReadLineAsync();
        try {
          force = HandleCommand(line, mgr);
        } catch { }
      }

      if (nowMs - lastFg >= 150) {
        lastFg = nowMs;
        try {
          bool inWin;
          bool fs;
          GetForegroundState(selfPid, out inWin, out fs);
          if (!lastInWin.HasValue || lastInWin.Value != inWin || !lastFs.HasValue || lastFs.Value != fs) {
            lastInWin = inWin;
            lastFs = fs;
            EmitFg(inWin, fs);
          }
        } catch { }
      }

      int pollInterval = _lastActive == true ? 1000 : 2000;
      if (mgr != null && (force || nowMs - lastPoll >= pollInterval)) {
        lastPoll = nowMs;
        try {
          PollMedia(mgr, force, nowMs);
        } catch (Exception ex) {
          EmitInactive("error", ex.Message);
        }
      }

      if (!didBootTrim && nowMs >= 3000) {
        didBootTrim = true;
        lastTrim = nowMs;
        TrimSelf();
      } else if (_lastActive != true && nowMs - lastTrim >= 60000) {
        lastTrim = nowMs;
        TrimSelf();
      }

      Thread.Sleep(80);
    }
    return 0;
  }
}
