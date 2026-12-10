package app.nighthunt;

import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;

/**
 * A small HTTP and WebSocket server. HTTP serves the game page, so friends can play in a browser.
 * WebSocket messages pass to and from the game server running in the host's page.
 */
final class GameServer {
  private static final int MAX_CLIENTS = 16, MAX_MESSAGE = 4096;
  private final MainActivity app;
  private final ServerSocket listener;
  private final Map<Integer, Client> clients = new ConcurrentHashMap<>();
  private final AtomicInteger nextId = new AtomicInteger(1), sockets = new AtomicInteger();
  private final LinkedBlockingQueue<JSONArray> inbox = new LinkedBlockingQueue<>(5000);
  private volatile boolean running = true;

  GameServer(MainActivity app, int port) throws IOException {
    this.app = app;
    listener = new ServerSocket();
    listener.setReuseAddress(true);
    listener.bind(new InetSocketAddress(port));
  }

  void start() {
    thread("accept", new Runnable() { @Override public void run() {
      while (running) {
        try {
          final Socket s = listener.accept();
          if (sockets.get() >= MAX_CLIENTS * 2) { s.close(); continue; }
          sockets.incrementAndGet();
          thread("conn", new Runnable() { @Override public void run() { try { handle(s); } catch (Exception ignored) { } finally { sockets.decrementAndGet(); quiet(s); } } });
        } catch (IOException e) { if (!running) return; }
      }
    } });
    // Deliver messages to the page in batches: one script call carries everything that has arrived.
    thread("deliver", new Runnable() { @Override public void run() {
      try {
        while (running) {
          JSONArray batch = new JSONArray();
          batch.put(inbox.take());
          for (JSONArray m; batch.length() < 200 && (m = inbox.poll()) != null; ) batch.put(m);
          // U+2028 and U+2029 are legal in JSON but not in older JavaScript strings.
          app.js("window.__nhNet&&window.__nhNet(" + batch.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")");
          Thread.sleep(12);
        }
      } catch (InterruptedException ignored) { }
    } });
  }

  void stop() {
    running = false;
    try { listener.close(); } catch (IOException ignored) { }
    for (Client c : clients.values()) c.close();
    clients.clear();
    inbox.offer(new JSONArray());
  }

  void send(int id, String text) { Client c = clients.get(id); if (c != null) c.queue(text); }

  private static void thread(String name, Runnable r) { Thread t = new Thread(r, "nh-" + name); t.setDaemon(true); t.start(); }
  private static void quiet(Socket s) { try { s.close(); } catch (IOException ignored) { } }
  private void post(String type, int id, String data) { JSONArray a = new JSONArray(); a.put(type); a.put(id); if (data != null) a.put(data); inbox.offer(a); }

  private static String line(InputStream in) throws IOException {
    StringBuilder b = new StringBuilder();
    for (int c; (c = in.read()) != '\n'; ) { if (c < 0) throw new IOException("closed"); if (c != '\r') b.append((char) c); if (b.length() > 4096) throw new IOException("line too long"); }
    return b.toString();
  }

  private void handle(Socket s) throws Exception {
    s.setSoTimeout(10000);
    s.setTcpNoDelay(true);
    InputStream in = new BufferedInputStream(s.getInputStream());
    OutputStream out = s.getOutputStream();
    String[] req = line(in).split(" ");
    String key = null;
    int headers = 0;
    for (String h; !(h = line(in)).isEmpty(); ) {
      if (++headers > 60) return;
      int i = h.indexOf(':');
      if (i > 0 && h.substring(0, i).trim().equalsIgnoreCase("Sec-WebSocket-Key")) key = h.substring(i + 1).trim();
    }
    if (req.length < 2 || !req[0].equals("GET")) return;
    if (key == null) { http(out, req[1]); return; }
    if (clients.size() >= MAX_CLIENTS) return;
    String accept = Base64.encodeToString(MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)), Base64.NO_WRAP);
    out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
    out.flush();
    s.setSoTimeout(20000); // pings every 5s keep a live connection under this
    Client c = new Client(nextId.getAndIncrement(), s, out);
    clients.put(c.id, c);
    post("o", c.id, null);
    thread("write", c);
    try { c.read(new DataInputStream(in)); }
    finally { clients.remove(c.id); c.close(); post("c", c.id, null); }
  }

  private void http(OutputStream out, String url) throws IOException {
    int q = url.indexOf('?');
    MainActivity.Asset a = app.asset(q >= 0 ? url.substring(0, q) : url);
    byte[] body = a == null ? "Not found".getBytes(StandardCharsets.US_ASCII) : a.body;
    out.write(("HTTP/1.1 " + (a == null ? "404 Not Found" : "200 OK") + "\r\nContent-Type: " + (a == null ? "text/plain" : a.mime) + "; charset=utf-8\r\nContent-Length: " + body.length + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
    out.write(body);
    out.flush();
  }

  private final class Client implements Runnable {
    final int id;
    private final Socket socket;
    private final OutputStream out;
    private final LinkedBlockingQueue<byte[]> queue = new LinkedBlockingQueue<>(120);
    private volatile boolean open = true;

    Client(int id, Socket socket, OutputStream out) { this.id = id; this.socket = socket; this.out = out; }

    void queue(String text) { offer(frame(1, text.getBytes(StandardCharsets.UTF_8))); }
    // A connection too slow to keep up is closed; it can reconnect and continue.
    private void offer(byte[] f) { if (open && !queue.offer(f)) close(); }
    void close() { open = false; quiet(socket); queue.clear(); queue.offer(new byte[0]); }

    private byte[] frame(int op, byte[] p) {
      int n = p.length, h = n < 126 ? 2 : n < 65536 ? 4 : 10;
      byte[] f = new byte[h + n];
      f[0] = (byte) (0x80 | op);
      if (n < 126) f[1] = (byte) n;
      else if (n < 65536) { f[1] = 126; f[2] = (byte) (n >> 8); f[3] = (byte) n; }
      else { f[1] = 127; for (int i = 0; i < 4; i++) f[6 + i] = (byte) (n >> (24 - 8 * i)); }
      System.arraycopy(p, 0, f, h, n);
      return f;
    }

    /** Writer: sends queued frames, and a ping whenever 5 seconds pass with nothing to send. */
    @Override public void run() {
      long lastPing = System.currentTimeMillis();
      try {
        while (open) {
          byte[] f = queue.poll(1, java.util.concurrent.TimeUnit.SECONDS);
          if (f != null && f.length > 0) { out.write(f); if (queue.isEmpty()) out.flush(); }
          long now = System.currentTimeMillis();
          if (open && now - lastPing > 5000) { lastPing = now; out.write(frame(9, new byte[0])); out.flush(); }
        }
      } catch (Exception e) { close(); }
    }

    void read(DataInputStream in) throws IOException {
      java.io.ByteArrayOutputStream msg = new java.io.ByteArrayOutputStream();
      while (open) {
        int b0 = in.readUnsignedByte(), b1 = in.readUnsignedByte(), op = b0 & 15;
        long len = b1 & 127;
        if (len == 126) len = in.readUnsignedShort(); else if (len == 127) len = in.readLong();
        if ((b1 & 128) == 0 || len < 0 || len > MAX_MESSAGE) return; // clients must mask; nothing legitimate is this big
        byte[] mask = new byte[4], p = new byte[(int) len];
        in.readFully(mask);
        in.readFully(p);
        for (int i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
        if (op == 8) return;
        if (op == 9) { offer(frame(10, p)); continue; }
        if (op == 10) continue;
        if (msg.size() + p.length > MAX_MESSAGE) return;
        msg.write(p);
        if ((b0 & 128) != 0) { post("m", id, new String(msg.toByteArray(), StandardCharsets.UTF_8)); msg.reset(); }
      }
    }
  }
}
