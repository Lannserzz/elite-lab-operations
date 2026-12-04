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

void render() {
  String page = F("<!doctype html><html lang='id'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                  "<title>Wi-Fi ELITE</title>");
  if (testing) page += F("<meta http-equiv='refresh' content='3;url=/'>");
  page += F("<style>body{max-width:32rem;margin:3rem auto;padding:0 1rem;font:1rem system-ui;color:#18232b}"
            "input,button{display:block;box-sizing:border-box;width:100%;padding:.8rem;margin:.4rem 0 1rem;font:inherit}"
            "button{background:#18564b;color:white;border:0;border-radius:.35rem}p{line-height:1.5}</style>"
            "<h1>Wi-Fi perangkat ELITE</h1>");
  if (*message) page += String("<p role='status'>") + message + "</p>";
  if (!saved && !testing) {
    page += F("<form method='post' action='/wifi'><input type='hidden' name='nonce' value='");
    page += nonce;
    page += F("'><label>Nama Wi-Fi (SSID)<input name='ssid' required maxlength='32' autocomplete='off'></label>"
              "<label>Kata sandi Wi-Fi<input name='password' type='password' maxlength='63' autocomplete='new-password'></label>"
              "<p>Gunakan jaringan 2,4 GHz. Kosongkan kata sandi hanya untuk jaringan terbuka.</p>"
              "<button type='submit'>Sambungkan dan simpan</button></form>");
  }
  reply(200, page.c_str());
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
  Serial.printf("Pengaturan Wi-Fi aktif: %s, http://192.168.4.1\n", name);
}

void stop() {
  captiveDns.stop();
  portal.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  active = testing = saved = false;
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
    if (localRequest()) render();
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
    testing = true;
    phaseStarted = millis();
    message = "Sedang mencoba menyambung ke jaringan baru...";
    connect(candidate, false);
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
  if (testing) {
    if (millis() - phaseStarted >= 1000 && WiFi.status() == WL_CONNECTED && WiFi.SSID() == candidate.ssid) {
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
    } else if (millis() - phaseStarted >= connectMs) {
      testing = false;
      memset(&candidate, 0, sizeof(candidate));
      connect(current, true);
      message = "Gagal tersambung. Periksa nama Wi-Fi, kata sandi, dan pastikan jaringan 2,4 GHz.";
      Serial.println("Wi-Fi baru gagal tersambung; pengaturan lama dipertahankan.");
    }
  } else if ((saved && millis() - phaseStarted >= successMs) ||
             (!saved && millis() - lastRequest >= idleMs)) {
    stop();
  }
}
}
