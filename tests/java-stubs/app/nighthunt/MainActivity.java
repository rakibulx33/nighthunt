package app.nighthunt;
import java.io.*;
/** Test stand-in for the Android activity: page scripts go to stdout, NightHost.send calls come from stdin. */
public class MainActivity {
  static final class Asset { final String mime; final byte[] body; Asset(String m, byte[] b) { mime = m; body = b; } }
  Asset asset(String p) { return p.equals("/") ? new Asset("text/html", "<h1>hi</h1>".getBytes()) : null; }
  synchronized void js(String code) { System.out.println(code); System.out.flush(); }
  public static void main(String[] a) throws Exception {
    GameServer s = new GameServer(new MainActivity(), Integer.parseInt(a[0])); s.start();
    System.out.println("READY"); System.out.flush();
    BufferedReader r = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
    for (String l; (l = r.readLine()) != null; ) { int i = l.indexOf(' '); s.send(Integer.parseInt(l.substring(0, i)), l.substring(i + 1)); }
    s.stop();
  }
}
