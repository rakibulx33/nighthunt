import java.io.*;
/** Test harness: joins a host with the app's WsClient. Prints OPEN / MSG <text> / CLOSE <why>; sends each stdin line. */
public class ClientMain {
  public static void main(String[] a) throws Exception {
    final PrintStream o = System.out;
    app.nighthunt.WsClientTest.run(a[0], Integer.parseInt(a[1]), o);
  }
}
