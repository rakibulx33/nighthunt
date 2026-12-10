package app.nighthunt;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Full-screen WebView running the game from the APK's assets. When the player hosts, GameServer opens
 * the in-page game server to the local network.
 */
public class MainActivity extends Activity {
  // Assets are served from this made-up origin. It is http, so the page may open ws:// sockets on the LAN.
  static final String ORIGIN = "http://nighthunt.local/";
  private WebView web;
  private GameServer server;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    web.setBackgroundColor(0xFF07090E);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        String u = r.getUrl().toString();
        if (!u.startsWith(ORIGIN)) return null;
        String path = r.getUrl().getPath();
        Asset a = asset(path);
        if (a == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new java.io.ByteArrayInputStream(new byte[0]));
        return new WebResourceResponse(a.mime, "utf-8", new java.io.ByteArrayInputStream(a.body));
      }
      // The native bridge must never be reachable from another site.
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !r.getUrl().toString().startsWith(ORIGIN); }
    });
    web.addJavascriptInterface(new Bridge(), "NightHost");
    setContentView(web);
    hideBars();
    web.loadUrl(ORIGIN + "index.html");
  }

  static final class Asset { final String mime; final byte[] body; Asset(String m, byte[] b) { mime = m; body = b; } }

  /** Only these files exist, so a request path can never reach anything else. */
  Asset asset(String path) {
    String name, mime;
    if (path == null || path.equals("/") || path.equals("/index.html")) { name = "index.html"; mime = "text/html"; }
    else if (path.equals("/app.js")) { name = "app.js"; mime = "text/javascript"; }
    else if (path.equals("/style.css")) { name = "style.css"; mime = "text/css"; }
    else return null;
    try (java.io.InputStream in = getAssets().open(name)) {
      java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
      byte[] buf = new byte[16384];
      for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
      return new Asset(mime, out.toByteArray());
    } catch (IOException e) { return null; }
  }

  void js(final String code) {
    runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(code, null); } });
  }

  /** Methods the page can call as window.NightHost. They run on a WebView background thread. */
  final class Bridge {
    @JavascriptInterface public String start(int port) {
      JSONObject r = new JSONObject();
      try {
        synchronized (MainActivity.this) {
          if (server != null) server.stop();
          server = new GameServer(MainActivity.this, port);
          server.start();
        }
        r.put("ok", true); r.put("port", port); r.put("ips", new JSONArray(addresses()));
      } catch (Exception e) {
        try { r.put("ok", false); r.put("err", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
      }
      return r.toString();
    }
    @JavascriptInterface public void stop() { synchronized (MainActivity.this) { if (server != null) { server.stop(); server = null; } } }
    @JavascriptInterface public void send(int id, String text) { GameServer s = server; if (s != null) s.send(id, text); }

    /** Join a host with a native socket. Events come back through window.__nhSock(id, type, text). */
    @JavascriptInterface public int connect(String host, int port) {
      if (host == null || host.length() > 253 || port < 1 || port > 65535) return -1;
      final int id;
      synchronized (socks) { if (socks.size() >= 4) return -1; id = ++nextSock; }
      WsClient c = new WsClient(host, port, new WsClient.Listener() {
        @Override public void onOpen() { sock(id, "o", ""); }
        @Override public void onMessage(String t) { sock(id, "m", t); }
        @Override public void onClose(String why) { synchronized (socks) { socks.remove(id); } sock(id, "c", why); }
      });
      synchronized (socks) { socks.put(id, c); }
      c.start();
      return id;
    }
    @JavascriptInterface public void sockSend(int id, String text) { WsClient c; synchronized (socks) { c = socks.get(id); } if (c != null) c.send(text); }
    @JavascriptInterface public void sockClose(int id) { WsClient c; synchronized (socks) { c = socks.remove(id); } if (c != null) c.close(null); }
  }

  private final HashMap<Integer, WsClient> socks = new HashMap<>();
  private int nextSock;

  void sock(int id, String type, String text) {
    // The text goes into the script as a quoted JSON string. U+2028 and U+2029 need escaping in older engines.
    js("window.__nhSock&&window.__nhSock(" + id + ",\"" + type + "\"," + JSONObject.quote(text).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")");
  }

  /** This phone's local IPv4 addresses, Wi-Fi and hotspot first. Mobile data is left out: friends cannot reach it. */
  static List<String> addresses() throws Exception {
    List<String> first = new ArrayList<>(), rest = new ArrayList<>();
    for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
      String name = n.getName();
      if (!n.isUp() || n.isLoopback() || name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("tun") || name.startsWith("dummy")) continue;
      for (InetAddress a : Collections.list(n.getInetAddresses())) {
        if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
        (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan") ? first : rest).add(a.getHostAddress());
      }
    }
    first.addAll(rest);
    return first;
  }

  private void hideBars() {
    web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
  }
  @Override public void onWindowFocusChanged(boolean focus) { super.onWindowFocusChanged(focus); if (focus) hideBars(); }
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.__nhBack&&window.__nhBack()", new android.webkit.ValueCallback<String>() {
      @Override public void onReceiveValue(String v) { if (!"true".equals(v)) finish(); }
    });
  }
  // A host's page must keep running, so only a non-hosting phone is paused in the background.
  @Override protected void onPause() { super.onPause(); if (server == null) web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); hideBars(); }
  @Override protected void onDestroy() {
    synchronized (this) { if (server != null) { server.stop(); server = null; } }
    synchronized (socks) { for (WsClient c : socks.values()) c.close(null); socks.clear(); }
    if (web != null) { web.destroy(); web = null; }
    super.onDestroy();
  }
}
