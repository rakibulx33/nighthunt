package app.nighthunt;

import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * A minimal WebSocket client. The app joins games with this instead of the WebView's WebSocket,
 * because Chromium refuses WebSocket connections from a web page to a private network address.
 */
final class WsClient {
  interface Listener { void onOpen(); void onMessage(String text); void onClose(String why); }

  private static final int MAX_MESSAGE = 1 << 20;
  private final String host;
  private final int port;
  private final Listener listener;
  private final LinkedBlockingQueue<byte[]> queue = new LinkedBlockingQueue<>(200);
  private final SecureRandom random = new SecureRandom();
  private volatile Socket socket;
  private volatile boolean closed;
  private boolean reported;

  WsClient(String host, int port, Listener listener) { this.host = host; this.port = port; this.listener = listener; }

  void start() { Thread t = new Thread(new Runnable() { @Override public void run() { connectAndRead(); } }, "nh-ws-" + host); t.setDaemon(true); t.start(); }

  void send(String text) {
    if (closed) return;
    byte[] p = text.getBytes(StandardCharsets.UTF_8), mask = new byte[4];
    random.nextBytes(mask);
    byte[] f = frame(1, p, mask);
    if (!queue.offer(f)) close("Too slow"); // cannot keep up: drop the connection rather than grow without bound
  }

  void close(String why) {
    if (closed) return;
    closed = true;
    queue.clear(); queue.offer(new byte[0]);
    Socket s = socket;
    if (s != null) try { s.close(); } catch (IOException ignored) { }
    report(why);
  }

  private synchronized void report(String why) { if (!reported) { reported = true; listener.onClose(why == null ? "Connection closed" : why); } }

  private byte[] frame(int op, byte[] p, byte[] mask) {
    int n = p.length, h = (n < 126 ? 2 : n < 65536 ? 4 : 10) + 4;
    byte[] f = new byte[h + n];
    f[0] = (byte) (0x80 | op);
    int o = 2;
    if (n < 126) f[1] = (byte) (0x80 | n);
    else if (n < 65536) { f[1] = (byte) (0x80 | 126); f[2] = (byte) (n >> 8); f[3] = (byte) n; o = 4; }
    else { f[1] = (byte) (0x80 | 127); for (int i = 0; i < 4; i++) f[6 + i] = (byte) (n >> (24 - 8 * i)); o = 10; }
    System.arraycopy(mask, 0, f, o, 4);
    for (int i = 0; i < n; i++) f[o + 4 + i] = (byte) (p[i] ^ mask[i & 3]);
    return f;
  }

  private static String line(InputStream in) throws IOException {
    StringBuilder b = new StringBuilder();
    for (int c; (c = in.read()) != '\n'; ) { if (c < 0) throw new IOException("closed"); if (c != '\r') b.append((char) c); if (b.length() > 4096) throw new IOException("bad response"); }
    return b.toString();
  }

  private void connectAndRead() {
    String why = null;
    try {
      Socket s = new Socket();
      socket = s;
      if (closed) { s.close(); return; }
      s.connect(new InetSocketAddress(host, port), 5000);
      s.setTcpNoDelay(true);
      s.setSoTimeout(15000); // the server pings every 5 seconds
      byte[] kb = new byte[16];
      random.nextBytes(kb);
      String key = Base64.encodeToString(kb, Base64.NO_WRAP);
      OutputStream out = s.getOutputStream();
      out.write(("GET / HTTP/1.1\r\nHost: " + host + ":" + port + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
      out.flush();
      InputStream in = new BufferedInputStream(s.getInputStream());
      String status = line(in), accept = null;
      for (String h; !(h = line(in)).isEmpty(); ) { int i = h.indexOf(':'); if (i > 0 && h.substring(0, i).trim().equalsIgnoreCase("Sec-WebSocket-Accept")) accept = h.substring(i + 1).trim(); }
      String want = Base64.encodeToString(MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)), Base64.NO_WRAP);
      if (!status.contains(" 101") || !want.equals(accept)) { close("That is not a Night Hunt host"); return; }
      s.setSoTimeout(15000);
      Thread w = new Thread(writer(out), "nh-ws-write");
      w.setDaemon(true); w.start();
      listener.onOpen();
      read(new DataInputStream(in), out);
    } catch (java.net.SocketTimeoutException e) { why = closed ? null : "No answer from " + host + ":" + port;
    } catch (IOException e) { why = closed ? null : "Could not reach " + host + ":" + port;
    } catch (Exception e) { why = "Connection error";
    } finally { close(why); }
  }

  private Runnable writer(final OutputStream out) {
    return new Runnable() { @Override public void run() {
      try {
        while (!closed) {
          byte[] f = queue.poll(1, TimeUnit.SECONDS);
          if (f != null && f.length > 0) { out.write(f); if (queue.isEmpty()) out.flush(); }
        }
      } catch (Exception e) { close(null); }
    } };
  }

  private void read(DataInputStream in, OutputStream out) throws IOException {
    ByteArrayOutputStream msg = new ByteArrayOutputStream();
    while (!closed) {
      int b0 = in.readUnsignedByte(), b1 = in.readUnsignedByte(), op = b0 & 15;
      long len = b1 & 127;
      if (len == 126) len = in.readUnsignedShort(); else if (len == 127) len = in.readLong();
      if ((b1 & 128) != 0 || len < 0 || len > MAX_MESSAGE) return; // servers must not mask
      byte[] p = new byte[(int) len];
      in.readFully(p);
      if (op == 8) return;
      if (op == 9) { byte[] m = new byte[4]; random.nextBytes(m); if (!queue.offer(frame(10, p, m))) return; continue; }
      if (op == 10) continue;
      if (msg.size() + p.length > MAX_MESSAGE) return;
      msg.write(p);
      if ((b0 & 128) != 0) { String text = new String(msg.toByteArray(), StandardCharsets.UTF_8); msg.reset(); if (!closed) listener.onMessage(text); }
    }
  }
}
