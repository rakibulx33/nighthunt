package org.json;
public class JSONArray {
  private final java.util.List<Object> l = new java.util.ArrayList<>();
  public JSONArray put(Object o) { l.add(o); return this; }
  public JSONArray put(int o) { l.add(o); return this; }
  public int length() { return l.size(); }
  public String toString() {
    StringBuilder b = new StringBuilder("[");
    for (Object o : l) { if (b.length() > 1) b.append(','); if (o instanceof String) { b.append('"'); for (char c : ((String) o).toCharArray()) { if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < 32) b.append(String.format("\\u%04x", (int) c)); else b.append(c); } b.append('"'); } else b.append(o); }
    return b.append(']').toString();
  }
}
