// Ponte JDBC do VVPost: roda o SQL já conferido pelo VVPost (database/gate.ts) com um driver JDBC
// (o .jar que o DBeaver baixou, por exemplo). Fala por linhas de JSON no stdin e no stdout; o stderr
// vai para o log. Sem dependências: compila com `javac --release 11` (scripts/build-jdbc-bridge.mjs).
//
// Pedido:   {"id":1,"url":"jdbc:...","user":"..","password":"..","sql":"..","values":[..],"readOnly":true,
//            "rowLimit":200,"timeoutMs":30000,"batchRows":0,"session":"id","end":false}
// Resposta: {"id":1,"fields":[..]} e {"id":1,"rows":[[..]]} (exportação, um lote por vez: espera {"ack":1}),
//           depois {"id":1,"result":{..}} ou {"id":1,"error":{"message":"..","code":".."}}.

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.sql.Array;
import java.sql.Blob;
import java.sql.Clob;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.sql.Types;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;

public final class VVPostJdbc {
  private static final PrintStream OUT = new PrintStream(System.out, false, StandardCharsets.UTF_8);
  private static BufferedReader in;
  private static final Map<String, Session> SESSIONS = new HashMap<>();

  private static final class Session {
    final Connection conn;
    int n;
    Session(Connection conn) {
      this.conn = conn;
    }
  }

  public static void main(String[] args) throws Exception {
    in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    send("{\"ready\":true}");
    String line;
    while ((line = in.readLine()) != null) {
      if (line.isEmpty()) continue;
      Object id = null;
      try {
        Map<String, Object> req = obj(new Json(line).value());
        id = req.get("id");
        if (req.containsKey("ack")) continue;
        Map<String, Object> result = handle(req);
        send("{\"id\":" + Json.write(id) + ",\"result\":" + Json.write(result) + "}");
      } catch (Throwable err) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("message", message(err));
        if (err instanceof SQLException && ((SQLException) err).getSQLState() != null) e.put("code", ((SQLException) err).getSQLState());
        send("{\"id\":" + Json.write(id) + ",\"error\":" + Json.write(e) + "}");
      }
    }
    for (Session s : SESSIONS.values()) close(s.conn);
  }

  private static String message(Throwable err) {
    String m = err.getMessage();
    if (m == null || m.isEmpty()) m = err.getClass().getSimpleName();
    if (err instanceof ClassNotFoundException || err instanceof NoClassDefFoundError) m = "classe ausente no driver JDBC: " + m;
    return m;
  }

  private static void send(String json) {
    OUT.print(json);
    OUT.print('\n');
    OUT.flush();
  }

  private static Map<String, Object> handle(Map<String, Object> req) throws Exception {
    String sessionId = req.get("session") == null ? null : String.valueOf(req.get("session"));
    if (sessionId != null && Boolean.TRUE.equals(req.get("end"))) {
      Session s = SESSIONS.remove(sessionId);
      if (s != null) {
        try {
          s.conn.rollback();
        } finally {
          close(s.conn);
        }
      }
      return summary(new ArrayList<>(), new ArrayList<>(), 0, false, "ROLLBACK");
    }
    boolean readOnly = !Boolean.FALSE.equals(req.get("readOnly"));
    int batch = num(req.get("batchRows"), 0);
    if (sessionId != null && batch == 0) return inSession(sessionId, req, readOnly);
    Connection conn = open(req);
    try {
      conn.setAutoCommit(false);
      if (readOnly) {
        try {
          conn.setReadOnly(true);
        } catch (SQLException ignored) {
          // nem todo driver aceita: a transação termina em ROLLBACK de qualquer jeito
        }
      }
      Map<String, Object> data = batch > 0 ? stream(conn, req, batch) : run(conn, req);
      if (readOnly) conn.rollback();
      else conn.commit();
      return data;
    } catch (Exception err) {
      try {
        conn.rollback();
      } catch (SQLException ignored) {
        // a conexão caiu
      }
      throw err;
    } finally {
      close(conn);
    }
  }

  private static Map<String, Object> inSession(String id, Map<String, Object> req, boolean readOnly) throws Exception {
    Session s = SESSIONS.get(id);
    if (s == null) {
      Connection conn = open(req);
      conn.setAutoCommit(false);
      s = new Session(conn);
      SESSIONS.put(id, s);
    }
    Savepoint sp = s.conn.setSavepoint("vv_" + (++s.n));
    try {
      Map<String, Object> data = run(s.conn, req);
      if (readOnly) s.conn.rollback(sp);
      release(s.conn, sp);
      return data;
    } catch (Exception err) {
      try {
        s.conn.rollback(sp);
        release(s.conn, sp);
      } catch (SQLException dead) {
        SESSIONS.remove(id);
        close(s.conn);
      }
      throw err;
    }
  }

  private static void release(Connection conn, Savepoint sp) {
    try {
      conn.releaseSavepoint(sp);
    } catch (SQLException ignored) {
      // Oracle e outros não liberam savepoint: some no fim da transação
    }
  }

  private static Connection open(Map<String, Object> req) throws SQLException {
    Properties props = new Properties();
    Object user = req.get("user");
    Object password = req.get("password");
    if (user != null) props.setProperty("user", String.valueOf(user));
    if (password != null) props.setProperty("password", String.valueOf(password));
    Object extra = req.get("properties");
    if (extra instanceof Map) for (Map.Entry<?, ?> e : ((Map<?, ?>) extra).entrySet()) props.setProperty(String.valueOf(e.getKey()), String.valueOf(e.getValue()));
    int timeoutMs = num(req.get("timeoutMs"), 30000);
    DriverManager.setLoginTimeout(Math.max(1, (timeoutMs + 999) / 1000));
    return DriverManager.getConnection(String.valueOf(req.get("url")), props);
  }

  private static PreparedStatement prepare(Connection conn, Map<String, Object> req) throws SQLException {
    PreparedStatement st = conn.prepareStatement(String.valueOf(req.get("sql")));
    int timeoutMs = num(req.get("timeoutMs"), 30000);
    st.setQueryTimeout(Math.max(1, (timeoutMs + 999) / 1000));
    Object values = req.get("values");
    if (values instanceof List) {
      List<?> list = (List<?>) values;
      for (int i = 0; i < list.size(); i++) bind(st, i + 1, list.get(i));
    }
    return st;
  }

  private static void bind(PreparedStatement st, int i, Object v) throws SQLException {
    if (v == null) st.setNull(i, Types.NULL);
    else if (v instanceof String) st.setString(i, (String) v);
    else if (v instanceof Boolean) st.setBoolean(i, (Boolean) v);
    else if (v instanceof Long) st.setLong(i, (Long) v);
    else if (v instanceof BigDecimal) st.setBigDecimal(i, (BigDecimal) v);
    else if (v instanceof Double) st.setDouble(i, (Double) v);
    else st.setString(i, Json.write(v));
  }

  private static Map<String, Object> run(Connection conn, Map<String, Object> req) throws SQLException {
    int rowLimit = Math.max(1, num(req.get("rowLimit"), 200));
    String command = command(String.valueOf(req.get("sql")));
    try (PreparedStatement st = prepare(conn, req)) {
      st.setMaxRows(rowLimit + 1);
      if (!st.execute()) {
        int count = st.getUpdateCount();
        return summary(new ArrayList<>(), new ArrayList<>(), Math.max(0, count), false, command);
      }
      try (ResultSet rs = st.getResultSet()) {
        List<Map<String, Object>> fields = fields(rs.getMetaData());
        List<Object> rows = new ArrayList<>();
        boolean truncated = false;
        int cols = fields.size();
        while (rs.next()) {
          if (rows.size() >= rowLimit) {
            truncated = true;
            break;
          }
          Map<String, Object> row = new LinkedHashMap<>();
          for (int c = 1; c <= cols; c++) row.put(String.valueOf(fields.get(c - 1).get("name")), value(rs, c));
          rows.add(row);
        }
        return summary(rows, fields, rows.size(), truncated, command);
      }
    }
  }

  private static Map<String, Object> stream(Connection conn, Map<String, Object> req, int batch) throws Exception {
    Object id = req.get("id");
    try (PreparedStatement st = prepare(conn, req)) {
      st.setFetchSize(batch);
      if (!st.execute()) return summary(new ArrayList<>(), new ArrayList<>(), Math.max(0, st.getUpdateCount()), false, command(String.valueOf(req.get("sql"))));
      try (ResultSet rs = st.getResultSet()) {
        List<Map<String, Object>> fields = fields(rs.getMetaData());
        emit(id, "fields", fields);
        int cols = fields.size();
        int total = 0;
        List<Object> rows = new ArrayList<>();
        while (rs.next()) {
          List<Object> row = new ArrayList<>(cols);
          for (int c = 1; c <= cols; c++) row.add(value(rs, c));
          rows.add(row);
          if (rows.size() >= batch) {
            total += rows.size();
            emit(id, "rows", rows);
            rows = new ArrayList<>();
          }
        }
        if (!rows.isEmpty()) {
          total += rows.size();
          emit(id, "rows", rows);
        }
        return summary(new ArrayList<>(), fields, total, false, "SELECT");
      }
    }
  }

  /** Um lote da exportação: o host grava e responde {"ack":id}; sem ack, o lote seguinte espera. */
  private static void emit(Object id, String key, Object data) throws Exception {
    send("{\"id\":" + Json.write(id) + ",\"" + key + "\":" + Json.write(data) + "}");
    String line = in.readLine();
    if (line == null) throw new IllegalStateException("o VVPost fechou a ponte");
    Map<String, Object> ack = obj(new Json(line).value());
    if (ack.get("error") != null) throw new IllegalStateException(String.valueOf(ack.get("error")));
  }

  private static List<Map<String, Object>> fields(ResultSetMetaData md) throws SQLException {
    List<Map<String, Object>> out = new ArrayList<>();
    for (int c = 1; c <= md.getColumnCount(); c++) {
      Map<String, Object> f = new LinkedHashMap<>();
      String label = md.getColumnLabel(c);
      f.put("name", label == null || label.isEmpty() ? md.getColumnName(c) : label);
      String type = md.getColumnTypeName(c);
      if (type != null) f.put("type", type.toLowerCase());
      out.add(f);
    }
    return out;
  }

  private static Object value(ResultSet rs, int c) throws SQLException {
    Object v = rs.getObject(c);
    if (v == null || rs.wasNull()) return null;
    return plain(v);
  }

  private static Object plain(Object v) throws SQLException {
    if (v instanceof String || v instanceof Boolean) return v;
    if (v instanceof Integer || v instanceof Short || v instanceof Byte) return ((Number) v).longValue();
    if (v instanceof Long) {
      long l = (Long) v;
      return Math.abs(l) <= 9007199254740991L ? (Object) l : String.valueOf(l);
    }
    if (v instanceof BigInteger) return v.toString();
    if (v instanceof BigDecimal) {
      BigDecimal d = (BigDecimal) v;
      return d.precision() <= 15 ? (Object) d : d.toPlainString();
    }
    if (v instanceof Float || v instanceof Double) {
      double d = ((Number) v).doubleValue();
      return Double.isFinite(d) ? (Object) d : String.valueOf(d);
    }
    if (v instanceof byte[]) return "\\x" + hex((byte[]) v);
    if (v instanceof Blob) {
      Blob b = (Blob) v;
      long n = Math.min(b.length(), 1 << 20);
      return "\\x" + hex(b.getBytes(1, (int) n));
    }
    if (v instanceof Clob) {
      Clob cl = (Clob) v;
      return cl.getSubString(1, (int) Math.min(cl.length(), 1 << 20));
    }
    if (v instanceof Array) {
      Object arr = ((Array) v).getArray();
      List<Object> out = new ArrayList<>();
      if (arr instanceof Object[]) for (Object o : (Object[]) arr) out.add(o == null ? null : plain(o));
      return out;
    }
    if (v instanceof java.sql.Timestamp) return ((java.sql.Timestamp) v).toLocalDateTime().toString();
    if (v instanceof java.time.temporal.TemporalAccessor) return v.toString();
    return v.toString();
  }

  private static String hex(byte[] b) {
    StringBuilder sb = new StringBuilder(b.length * 2);
    for (byte x : b) sb.append(Character.forDigit((x >> 4) & 0xf, 16)).append(Character.forDigit(x & 0xf, 16));
    return sb.toString();
  }

  private static String command(String sql) {
    String s = sql.replaceAll("(?s)^(\\s|--[^\\n]*\\n|/\\*.*?\\*/)+", "");
    int end = 0;
    while (end < s.length() && Character.isLetter(s.charAt(end))) end++;
    return end == 0 ? "OK" : s.substring(0, end).toUpperCase();
  }

  private static Map<String, Object> summary(List<Object> rows, List<Map<String, Object>> fields, int rowCount, boolean truncated, String command) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("rows", rows);
    m.put("fields", fields);
    m.put("rowCount", rowCount);
    m.put("truncated", truncated);
    m.put("command", command);
    return m;
  }

  private static void close(Connection conn) {
    try {
      conn.close();
    } catch (SQLException ignored) {
      // já fechada
    }
  }

  private static int num(Object v, int fallback) {
    if (v instanceof Number) return (int) Math.min(Integer.MAX_VALUE, ((Number) v).longValue());
    return fallback;
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> obj(Object v) {
    if (!(v instanceof Map)) throw new IllegalArgumentException("pedido inválido");
    return (Map<String, Object>) v;
  }

  /** JSON mínimo: o bastante para os pedidos do VVPost e as respostas. */
  static final class Json {
    private final String s;
    private int i;

    Json(String s) {
      this.s = s;
    }

    Object value() {
      ws();
      if (i >= s.length()) throw new IllegalArgumentException("JSON incompleto");
      char c = s.charAt(i);
      if (c == '{') {
        i++;
        Map<String, Object> m = new LinkedHashMap<>();
        ws();
        if (s.charAt(i) == '}') {
          i++;
          return m;
        }
        for (;;) {
          ws();
          String k = string();
          ws();
          expect(':');
          m.put(k, value());
          ws();
          if (s.charAt(i) == ',') {
            i++;
            continue;
          }
          expect('}');
          return m;
        }
      }
      if (c == '[') {
        i++;
        List<Object> l = new ArrayList<>();
        ws();
        if (s.charAt(i) == ']') {
          i++;
          return l;
        }
        for (;;) {
          l.add(value());
          ws();
          if (s.charAt(i) == ',') {
            i++;
            continue;
          }
          expect(']');
          return l;
        }
      }
      if (c == '"') return string();
      if (s.startsWith("true", i)) {
        i += 4;
        return Boolean.TRUE;
      }
      if (s.startsWith("false", i)) {
        i += 5;
        return Boolean.FALSE;
      }
      if (s.startsWith("null", i)) {
        i += 4;
        return null;
      }
      int start = i;
      while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
      String n = s.substring(start, i);
      if (n.isEmpty()) throw new IllegalArgumentException("JSON inválido na posição " + start);
      if (n.indexOf('.') < 0 && n.indexOf('e') < 0 && n.indexOf('E') < 0) {
        try {
          return Long.parseLong(n);
        } catch (NumberFormatException big) {
          return new BigDecimal(n);
        }
      }
      return new BigDecimal(n);
    }

    private String string() {
      expect('"');
      StringBuilder sb = new StringBuilder();
      while (s.charAt(i) != '"') {
        char c = s.charAt(i++);
        if (c != '\\') {
          sb.append(c);
          continue;
        }
        char e = s.charAt(i++);
        switch (e) {
          case 'n': sb.append('\n'); break;
          case 't': sb.append('\t'); break;
          case 'r': sb.append('\r'); break;
          case 'b': sb.append('\b'); break;
          case 'f': sb.append('\f'); break;
          case 'u': sb.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
          default: sb.append(e);
        }
      }
      i++;
      return sb.toString();
    }

    private void ws() {
      while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++;
    }

    private void expect(char c) {
      if (i >= s.length() || s.charAt(i) != c) throw new IllegalArgumentException("JSON inválido: esperava " + c + " na posição " + i);
      i++;
    }

    static String write(Object v) {
      StringBuilder sb = new StringBuilder();
      write(sb, v);
      return sb.toString();
    }

    private static void write(StringBuilder sb, Object v) {
      if (v == null) sb.append("null");
      else if (v instanceof String) quote(sb, (String) v);
      else if (v instanceof Boolean || v instanceof Long || v instanceof Integer) sb.append(v);
      else if (v instanceof BigDecimal) sb.append(((BigDecimal) v).toPlainString());
      else if (v instanceof Double) sb.append(v);
      else if (v instanceof Map) {
        sb.append('{');
        boolean first = true;
        for (Map.Entry<?, ?> e : ((Map<?, ?>) v).entrySet()) {
          if (!first) sb.append(',');
          first = false;
          quote(sb, String.valueOf(e.getKey()));
          sb.append(':');
          write(sb, e.getValue());
        }
        sb.append('}');
      } else if (v instanceof List) {
        sb.append('[');
        boolean first = true;
        for (Object o : (List<?>) v) {
          if (!first) sb.append(',');
          first = false;
          write(sb, o);
        }
        sb.append(']');
      } else quote(sb, v.toString());
    }

    private static void quote(StringBuilder sb, String s) {
      sb.append('"');
      for (int k = 0; k < s.length(); k++) {
        char c = s.charAt(k);
        if (c == '"' || c == '\\') sb.append('\\').append(c);
        else if (c == '\n') sb.append("\\n");
        else if (c == '\r') sb.append("\\r");
        else if (c == '\t') sb.append("\\t");
        else if (c < 0x20 || c == 0x2028 || c == 0x2029) sb.append(String.format("\\u%04x", (int) c));
        else sb.append(c);
      }
      sb.append('"');
    }
  }
}
