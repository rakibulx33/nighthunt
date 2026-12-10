package app.nighthunt;
import java.io.*;
public class WsClientTest {
  public static void run(String host, int port, final PrintStream o) throws Exception {
    final WsClient c = new WsClient(host, port, new WsClient.Listener() {
      public void onOpen() { synchronized (o) { o.println("OPEN"); o.flush(); } }
      public void onMessage(String t) { synchronized (o) { o.println("MSG " + t); o.flush(); } }
      public void onClose(String why) { synchronized (o) { o.println("CLOSE " + why); o.flush(); } }
    });
    c.start();
    BufferedReader r = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
    for (String l; (l = r.readLine()) != null; ) { if (l.equals("quit")) { c.close(null); Thread.sleep(200); return; } c.send(l); }
    Thread.sleep(500);
  }
}
