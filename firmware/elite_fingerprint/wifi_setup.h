#pragma once

#include <DNSServer.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>
#include <esp_system.h>

namespace WifiSetup {
static_assert(sizeof(WIFI_SETUP_PASSWORD) >= 9 && sizeof(WIFI_SETUP_PASSWORD) <= 64,
              "Isi WIFI_SETUP_PASSWORD dengan 8 hingga 63 karakter.");

constexpr int bootPin = 0;  // BOOT on the ESP32 Dev Module.
constexpr unsigned long holdMs = 4000;
constexpr unsigned long fallbackMs = 45000;
constexpr unsigned long connectMs = 25000;
constexpr unsigned long hotspotMs = 120000;
constexpr unsigned long retryMs = 12000;
bool phoneHotspot = false, resumeAfterScan = false, attempted = false;
unsigned long lastAttempt = 0;
constexpr unsigned long successMs = 10000;
constexpr unsigned long idleMs = 600000;
const IPAddress portalIp(192, 168, 4, 1);
WebServer portal(portalIp, 80);
DNSServer captiveDns;
Preferences preferences;

struct Credentials {
  char ssid[33];
  char password[64];
};
Credentials current{}, candidate{};
bool canSave = false, active = false, testing = false, saved = false;
bool holding = false, handled = false;
unsigned long holdStarted = 0, disconnectedSince = 0, lastRequest = 0, phaseStarted = 0;
String nonce;
const char* message = "";

void connect(const Credentials& credentials, bool reconnect) {
  WiFi.setAutoReconnect(reconnect);
  WiFi.disconnect(false, false);
  WiFi.begin(credentials.ssid, credentials.password);
}

void reply(int status, const char* html) {
  portal.sendHeader("Cache-Control", "no-store");
  portal.sendHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
  portal.send(status, "text/html; charset=utf-8", html);
}

void startScan() {
  if (WiFi.scanComplete() == WIFI_SCAN_RUNNING) return;
  // A disconnected station can keep trying its old SSID and block a radio scan.
  if (WiFi.status() != WL_CONNECTED) {
    resumeAfterScan = true;
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false, false);
  }
  WiFi.scanNetworks(true, false, false, 220);
}

String escapeName(String name) {
  name.replace("&", "&amp;");
  name.replace("<", "&lt;");
  name.replace(">", "&gt;");
  name.replace("\"", "&quot;");
  name.replace("'", "&#39;");
  return name;
}

void networks(int count) {
  portal.sendContent(F("<div class='line'><h2>Wi-Fi sekitar</h2><a href='/?scan=1'>Pindai ulang</a></div>"));
  if (count == WIFI_SCAN_RUNNING) {
    portal.sendContent(F("<p role='status'>Mencari jaringan 2,4 GHz…</p>"));
  } else if (count <= 0) {
    portal.sendContent(count == 0 ? "Belum ada jaringan 2,4 GHz terdeteksi." : "Pemindaian gagal. Coba pindai ulang.");
  } else {
    portal.sendContent(F("<form method='get' action='/' class='list'>"));
    // ESP-IDF returns the strongest access points first.
    for (int i = 0; i < count && i < 256; ++i) {
      const String name = WiFi.SSID(i);
      if (!name.length()) continue;
      bool duplicate = false;
      for (int j = 0; j < i; ++j) {
        if (WiFi.SSID(j) == name && WiFi.encryptionType(j) == WiFi.encryptionType(i)) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;
      const int strength = WiFi.RSSI(i);
      const bool locked = WiFi.encryptionType(i) != WIFI_AUTH_OPEN;
      String row = F("<button class='row' name='network' value='");
      row += i;
      row += F("'><span aria-hidden='true' class='bars ");
      row += strength >= -60 ? "strong" : strength >= -75 ? "medium" : "weak";
      row += F("'><i></i><i></i><i></i></span><span class='name'>");
      row += escapeName(name);
      row += F("<small>");
      row += strength >= -60 ? "Sinyal kuat" : strength >= -75 ? "Sinyal sedang" : "Sinyal lemah";
      row += locked ? " · Terkunci</small></span><i class='lock'></i>" : " · Terbuka</small></span>";
      row += F("<b aria-hidden='true'>›</b></button>");
      portal.sendContent(row);
    }
    portal.sendContent(F("</form>"));
  }
  portal.sendContent(F("<a class='phone' href='/?mode=phone'>Hotspot HP ini <b>›</b></a>"
                       "<a class='manual' href='/?mode=hidden'>Jaringan tersembunyi atau lainnya</a>"));
}

void credentialsForm(int index, bool phone) {
  const bool manual = index < 0;
  const bool locked = manual || WiFi.encryptionType(index) != WIFI_AUTH_OPEN;
  String form = F("<a href='/'>‹ Pilih jaringan lain</a><h2>");
  form += manual ? String(phone ? "Hotspot HP ini" : "Jaringan lain") : escapeName(WiFi.SSID(index));
  form += F("</h2><form method='post' action='/wifi'><input type='hidden' name='nonce' value='");
  form += nonce;
  form += F("'>");
  if (phone) {
    form += F("<input type='hidden' name='mode' value='phone'><p>Isi nama dan sandi hotspot HP ini. Setelah menekan tombol, nyalakan hotspot 2,4 GHz dalam dua menit.</p>");
  }
  if (manual) {
    form += F("<label>Nama jaringan (SSID)<input name='ssid' required maxlength='32' autocomplete='off' autocapitalize='none' spellcheck='false'></label>");
  } else {
    form += F("<input type='hidden' name='ssid' value='");
    form += escapeName(WiFi.SSID(index));
    form += F("'>");
  }
  if (locked) {
    form += F("<label>Kata sandi<input name='password' type='password' minlength='8' maxlength='63' autocomplete='new-password' ");
    if (!manual) form += F("required ");
    form += F("></label>");
    if (manual) form += F("<small>Kosongkan hanya untuk jaringan terbuka.</small>");
  } else {
    form += F("<p>Jaringan terbuka. Siapa pun dapat terhubung tanpa kata sandi.</p>");
  }
  form += F("<button class='submit'>");
  form += phone ? "Mulai sambungkan hotspot" : "Sambungkan dan simpan";
  form += F("</button></form>");
  portal.sendContent(form);
}

void render() {
  const int count = WiFi.scanComplete();
  const bool phone = portal.arg("mode") == "phone";
  const bool manual = phone || portal.arg("mode") == "hidden";
  const String selected = portal.arg("network");
  const int index = selected.toInt();
  const bool chosen = selected == String(index) && index >= 0 && index < count && index < 256;
  portal.setContentLength(CONTENT_LENGTH_UNKNOWN);
  reply(200, "");
  portal.sendContent_P(R"ELITE(<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wi-Fi ELITE</title>)ELITE");
  if (testing || (!saved && !manual && count == WIFI_SCAN_RUNNING)) {
    portal.sendContent(F("<meta http-equiv='refresh' content='3;url=/'>"));
  }
  portal.sendContent_P(R"ELITE(<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f5f0;color:#182133;font:16px/1.5 system-ui,sans-serif}
main{margin:auto;max-width:480px;padding:22px 18px 36px}
header,.line,.row,.phone{display:flex;align-items:center;justify-content:space-between;gap:14px}
header{background:#182133;color:#fff;padding:22px;border-radius:20px;margin-bottom:20px}
strong{color:#ff9a45;letter-spacing:.12em;font-size:15px}
h1{font-size:25px;margin:3px 0 0;line-height:1.2;letter-spacing:-.04em}
h2{font-size:19px;overflow-wrap:anywhere;margin:16px 0}
.robot{position:relative;background:#ff973c;padding:7px;border-radius:16px;width:64px;flex:none;transform:rotate(6deg)}
.robot:before{content:"";position:absolute;top:-11px;left:29px;width:5px;height:12px;background:#ff973c;border-radius:6px}
.robot i{display:block;border-radius:10px;background:#182133;height:31px;padding:9px 12px}
.robot i:before,.robot i:after{content:"";display:block;float:left;width:7px;height:13px;background:white;border-radius:5px}
.robot i:after{float:right}
a{color:#994100;font-size:15px;font-weight:650;display:inline-block;padding:12px 0;text-underline-offset:3px}
button,input{font:inherit;color:inherit;width:100%;border:0}
button{cursor:pointer;background:white;font-weight:650}
.list{max-height:43vh;overflow:auto;background:white;border:1px solid #deded9;border-radius:16px}
.row{padding:13px 16px;text-align:left}
.row+.row{border-top:1px solid #eeede8}
.row:active,.row:hover{background:#fff4e8}
.name{flex:1;min-width:0;overflow-wrap:anywhere;white-space:pre-wrap}
small{display:block;color:#586173;font-size:13px;font-weight:400}
b{font-size:23px;line-height:1}
.bars{display:flex;align-items:flex-end;gap:3px}
.bars i{background:#a84400;width:4px;height:8px;border-radius:2px}
.bars i+i{height:14px}
.bars i:last-child{height:20px}
.weak i+i,.medium i:last-child{background:#d6d9df}
.lock{position:relative;width:13px;height:11px;border:2px solid #646e7c;border-radius:3px}
.lock:before{content:"";position:absolute;left:0;top:-9px;width:5px;height:7px;border:2px solid #646e7c;border-bottom:0;border-radius:6px 6px 0 0}
.phone,.submit{border-radius:12px;padding:14px 16px;margin-top:20px;background:#ff9538;color:#201b17;text-decoration:none;font-weight:700}
.manual{display:block;text-align:center;margin-top:6px}
label{display:block;font-weight:600;margin:16px 0 6px}
input{display:block;border-radius:10px;border:1px solid #959aa3;margin-top:6px;padding:12px;font-weight:400}
:focus-visible{outline:3px solid #205997;outline-offset:-3px}
.notice{padding:15px;background:#ffead4;border-left:4px solid #dd6500;border-radius:6px}
</style></head><body><main><header><div><strong>ELITE</strong><h1>Wi-Fi perangkat</h1></div>
<span class="robot" aria-hidden="true"><i></i></span></header>)ELITE");
  if (*message) portal.sendContent(String("<p role='status' class='notice'>") + message + "</p>");
  if (!saved && !testing) {
    if (manual || chosen) credentialsForm(manual ? -1 : index, phone);
    else networks(count);
  }
  portal.sendContent(F("</main></body></html>"));
  portal.sendContent("");
}

bool localRequest(bool userActivity = true) {
  if (portal.client().localIP() != portalIp) {
    reply(403, "Buka halaman melalui hotspot pengaturan ESP32.");
    return false;
  }
  if (userActivity) lastRequest = millis();
  return true;
}

bool portalHost() {
  const String host = portal.hostHeader();
  return host == "192.168.4.1" || host == "192.168.4.1:80";
}

void redirectToPortal() {
  if (!localRequest(false)) return;
  portal.sendHeader("Location", "http://192.168.4.1/");
  portal.sendHeader("Cache-Control", "no-store");
  portal.send(302, "text/plain", "");
}

void start() {
  if (active) return;
  WiFi.mode(WIFI_AP_STA);
  char name[24];
  snprintf(name, sizeof(name), "ELITE-WIFI-%06llX",
           static_cast<unsigned long long>(ESP.getEfuseMac() & 0xFFFFFF));
  if (!WiFi.softAPConfig(portalIp, portalIp, IPAddress(255, 255, 255, 0), IPAddress(192, 168, 4, 2), portalIp) ||
      !WiFi.softAP(name, WIFI_SETUP_PASSWORD, 1, false, 2)) {
    WiFi.mode(WIFI_STA);
    disconnectedSince = millis();
    Serial.println("Hotspot pengaturan Wi-Fi gagal dibuka.");
    return;
  }
  char key[33];
  snprintf(key, sizeof(key), "%08lx%08lx%08lx%08lx",
           static_cast<unsigned long>(esp_random()), static_cast<unsigned long>(esp_random()),
           static_cast<unsigned long>(esp_random()), static_cast<unsigned long>(esp_random()));
  nonce = key;
  active = true;
  message = "";
  lastRequest = millis();
  captiveDns.setTTL(5);
  if (!captiveDns.start(53, "*", portalIp)) Serial.println("DNS portal gagal; gunakan alamat IP pengaturan.");
  portal.begin();
  startScan();
  Serial.printf("Pengaturan Wi-Fi aktif: %s, http://192.168.4.1\n", name);
}

void stop() {
  WiFi.scanDelete();
  captiveDns.stop();
  portal.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  if (!saved && WiFi.status() != WL_CONNECTED) connect(current, true);
  else WiFi.setAutoReconnect(true);
  active = testing = saved = resumeAfterScan = false;
  disconnectedSince = millis();
  Serial.println("Hotspot pengaturan Wi-Fi ditutup.");
}

void begin() {
  pinMode(bootPin, INPUT_PULLUP);
  canSave = preferences.begin("elite-wifi", false);
  if (!canSave || preferences.getBytesLength("network") != sizeof(current) ||
      preferences.getBytes("network", &current, sizeof(current)) != sizeof(current) ||
      current.ssid[0] == '\0' || current.ssid[32] != '\0' || current.password[63] != '\0') {
    strlcpy(current.ssid, WIFI_SSID, sizeof(current.ssid));
    strlcpy(current.password, WIFI_PASSWORD, sizeof(current.password));
  }
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  connect(current, true);
  disconnectedSince = millis();

  portal.on("/", HTTP_GET, [] {
    if (!portalHost()) { redirectToPortal(); return; }
    if (!localRequest()) return;
    if (!testing && !saved && portal.arg("scan") == "1") {
      message = "";
      startScan();
    }
    render();
  });
  portal.onNotFound([] {
    if (portal.method() == HTTP_GET || portal.method() == HTTP_HEAD) redirectToPortal();
    else reply(404, "Halaman tidak ditemukan.");
  });
  portal.on("/wifi", HTTP_POST, [] {
    if (!localRequest()) return;
    if (!portalHost() || portal.arg("nonce") != nonce) { reply(403, "Muat ulang halaman pengaturan."); return; }
    if (testing || saved) { render(); return; }
    const String ssid = portal.arg("ssid");
    const String password = portal.arg("password");
    if (!ssid.length() || ssid.length() > 32 ||
        (password.length() && password.length() < 8) || password.length() > 63) {
      message = "Periksa SSID dan kata sandi. Kata sandi Wi-Fi berisi 8–63 karakter.";
      render();
      return;
    }
    memset(&candidate, 0, sizeof(candidate));
    ssid.toCharArray(candidate.ssid, sizeof(candidate.ssid));
    password.toCharArray(candidate.password, sizeof(candidate.password));
    phoneHotspot = portal.arg("mode") == "phone";
    testing = true;
    phaseStarted = millis();
    attempted = resumeAfterScan = false;
    message = phoneHotspot
      ? "Nyalakan hotspot 2,4 GHz di HP ini sekarang. ESP mencoba selama dua menit. Halaman ini boleh tertutup."
      : "Menyambungkan ke Wi-Fi. Tunggu sebentar…";
    render();
  });
}

void tick() {
  const unsigned long now = millis();
  if (digitalRead(bootPin) == LOW) {
    if (!holding) { holding = true; holdStarted = now; }
    if (!handled && now - holdStarted >= holdMs) {
      handled = true;
      if (active && !testing && !saved) stop();
      else start();
    }
  } else {
    holding = handled = false;
  }

  const bool connected = WiFi.status() == WL_CONNECTED;
  if (connected) disconnectedSince = now;
  if (!active && !connected && now - disconnectedSince >= fallbackMs) start();
  if (!active) return;

  portal.handleClient();
  if (resumeAfterScan && WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
    resumeAfterScan = false;
    if (WiFi.status() != WL_CONNECTED) connect(current, true);
    else WiFi.setAutoReconnect(true);
  }
  if (testing) {
    const unsigned long elapsed = millis() - phaseStarted;
    if (attempted && millis() - lastAttempt >= 1000 && WiFi.status() == WL_CONNECTED && WiFi.SSID() == candidate.ssid) {
      testing = false;
      if (canSave && preferences.putBytes("network", &candidate, sizeof(candidate)) == sizeof(candidate)) {
        current = candidate;
        WiFi.setAutoReconnect(true);
        saved = true;
        phaseStarted = millis();
        message = "Wi-Fi tersambung dan tersimpan. Hotspot pengaturan akan ditutup otomatis.";
        Serial.println("Wi-Fi baru tersambung dan tersimpan.");
      } else {
        connect(current, true);
        message = "Jaringan baru tersambung, tetapi penyimpanan gagal. Pengaturan sebelumnya dikembalikan.";
      }
      memset(&candidate, 0, sizeof(candidate));
    } else if (elapsed >= (phoneHotspot ? hotspotMs : connectMs)) {
      testing = false;
      memset(&candidate, 0, sizeof(candidate));
      connect(current, true);
      message = "Gagal tersambung. Periksa nama Wi-Fi, kata sandi, dan pastikan jaringan 2,4 GHz.";
      Serial.println("Wi-Fi baru gagal tersambung; pengaturan lama dipertahankan.");
    } else if ((!attempted || millis() - lastAttempt >= retryMs) && WiFi.scanComplete() != WIFI_SCAN_RUNNING) {
      attempted = true;
      lastAttempt = millis();
      connect(candidate, false);
    }
  } else if ((saved && millis() - phaseStarted >= successMs) ||
             (!saved && millis() - lastRequest >= idleMs)) {
    stop();
  }
}
}
