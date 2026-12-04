#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Adafruit_Fingerprint.h>
#include <esp_system.h>
#include <time.h>
#include "secrets.h"
#include "wifi_setup.h"

#if !defined(CONFIG_IDF_TARGET_ESP32)
#error "Pilih board ESP32S sebelum kompilasi."
#endif

static_assert(SENSOR_RX_PIN >= 0 && SENSOR_TX_PIN >= 0 && SENSOR_RX_PIN != SENSOR_TX_PIN,
              "Isi pin UART ESP32S di secrets.h sesuai papan fisik.");
HardwareSerial sensorUart(1);
Adafruit_Fingerprint sensor(&sensorUart);
String pendingBody;
String pendingEnrollmentResult;
unsigned long nextEnrollmentAttempt = 0;
String saturdaySessionId;
unsigned long saturdayPermitAt = 0;
int lastScanDay = -1;
bool pendingDiagnostic = false;
unsigned long scanAt = 0, nextAttempt = 0, nextHeartbeat = 0;
bool fingerHeld = false;
bool sensorReady = false;
String serialCommand;

bool deadline(unsigned long at) {
  return static_cast<int32_t>(millis() - at) >= 0;
}

String eventId() {
  uint8_t data[16];
  esp_fill_random(data, sizeof(data));
  data[6] = (data[6] & 0x0f) | 0x40;
  data[8] = (data[8] & 0x3f) | 0x80;
  char uuid[37];
  snprintf(uuid, sizeof(uuid),
           "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
           data[0], data[1], data[2], data[3], data[4], data[5], data[6], data[7],
           data[8], data[9], data[10], data[11], data[12], data[13], data[14], data[15]);
  return String(uuid);
}

int post(const char* path, const String& json, bool reportResult = false, String* response = nullptr) {
  if (WiFi.status() != WL_CONNECTED || time(nullptr) < 1700000000) return -1;
  WiFiClientSecure connection;
  connection.setCACert(ROOT_CA);
  HTTPClient http;
  http.setConnectTimeout(3000);
  http.setTimeout(3500);
  if (!http.begin(connection, String(API_ORIGIN) + path)) return -1;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Token", DEVICE_TOKEN);
  int status = http.POST(json);
  if (status == 200 && response) *response = http.getString();
  if (status > 0 && reportResult) {
    if (status == 200) {
      const String body = http.getString();
      if (body.indexOf("\"OUT\"") >= 0) Serial.println("Absen pulang tercatat.");
      else if (body.indexOf("\"IN\"") >= 0) Serial.println("Absen masuk tercatat.");
      else Serial.println("Scan diterima; tidak ada perubahan presensi.");
    } else if (status == 404) Serial.println("Slot belum ditautkan ke anggota aktif.");
    else if (status == 401) Serial.println("Token perangkat ditolak.");
    else Serial.printf("Presensi HTTP %d\n", status);
  }
  http.end();
  return status;
}

bool waitForFinger(bool present) {
  const unsigned long started = millis();
  while (millis() - started < 15000) {
    const uint8_t result = sensor.getImage();
    if ((present && result == FINGERPRINT_OK) || (!present && result == FINGERPRINT_NOFINGER)) return true;
    delay(80);
  }
  return false;
}

const char* enroll(uint16_t slot, bool viaWeb = false) {
  const uint8_t loaded = sensor.loadModel(slot);
  // Empty slots must be confirmed by the sensor. Do not overwrite a valid template.
  if (loaded == FINGERPRINT_OK) {
    Serial.println("Slot sudah terisi. Pilih slot lain.");
    return "occupied";
  }
  if (loaded != FINGERPRINT_DBRANGEFAIL && loaded != FINGERPRINT_NOTFOUND) {
    Serial.println("Sensor tidak dapat memastikan slot kosong.");
    return "failed";
  }
  Serial.println("Tempel jari; setelah terbaca lepaskan, lalu tempel jari yang sama lagi.");
  const bool success = (!viaWeb || waitForFinger(false)) && waitForFinger(true) && sensor.image2Tz(1) == FINGERPRINT_OK &&
    waitForFinger(false) && waitForFinger(true) && sensor.image2Tz(2) == FINGERPRINT_OK &&
    sensor.createModel() == FINGERPRINT_OK && sensor.storeModel(slot) == FINGERPRINT_OK;
  fingerHeld = true;
  Serial.println(success ? "Pendaftaran berhasil." : "Pendaftaran gagal atau waktu habis.");
  return success ? "ok" : "failed";
}

void handleWebEnrollment(const String& response) {
  const int start = response.indexOf("\"enrollment\":{");
  if (start < 0) return;
  const int end = response.indexOf('}', start);
  if (end < 0) return;
  const String job = response.substring(start, end);
  const String idField = "\"id\":\"";
  const String slotField = "\"slot\":";
  const int idStart = job.indexOf(idField);
  const int slotStart = job.indexOf(slotField);
  if (idStart < 0 || slotStart < 0) return;
  const int value = idStart + idField.length();
  if (job.charAt(value + 36) != '"') return;
  const String id = job.substring(value, value + 36);
  const long slot = job.substring(slotStart + slotField.length()).toInt();
  const char* result = slot > 0 && slot < sensor.capacity ? enroll(slot, true) : "invalid_slot";
  pendingEnrollmentResult = String("{\"device_id\":\"") + DEVICE_ID +
    "\",\"enrollment_id\":\"" + id + "\",\"result\":\"" + result + "\"}";
  nextEnrollmentAttempt = millis();
}

void operatorInput() {
  if (!Serial.available()) return;
  const char key = Serial.read();
  if (key == '\r') return;
  if (key != '\n') {
    if (serialCommand.length() < 64) serialCommand += key;
    return;
  }
  if (serialCommand == "WIFI SETUP") WifiSetup::start();
  else if (serialCommand.startsWith("ENROLL ") && pendingBody.isEmpty() && sensorReady) {
    const String argument = serialCommand.substring(7);
    char* end;
    const long slot = strtol(argument.c_str(), &end, 10);
    if (argument.length() && *end == '\0' && slot > 0 && slot < sensor.capacity) enroll(slot);
    else Serial.println("Gunakan ENROLL <nomor slot dalam kapasitas sensor>.");
  }
  serialCommand = "";
}

void setup() {
  Serial.begin(115200);
  sensor.begin(SENSOR_BAUD);
  sensorUart.end();
  sensorUart.begin(SENSOR_BAUD, SERIAL_8N1, SENSOR_RX_PIN, SENSOR_TX_PIN);
  sensorReady = sensor.verifyPassword() && sensor.getParameters() == FINGERPRINT_OK;
  if (!sensorReady) Serial.println("Sensor fingerprint belum siap. Periksa UART dan catu daya.");
  WifiSetup::begin();
  configTime(0, 0, "pool.ntp.org", "time.google.com");
}

void loop() {
  WifiSetup::tick();
  operatorInput();
  const time_t utc = time(nullptr);
  const int day = utc >= 1700000000 ? ((utc + 7 * 3600) / 86400 + 4) % 7 : -1;
  if (day != lastScanDay) {
    lastScanDay = day;
    nextHeartbeat = millis();
    saturdaySessionId = "";
    pendingBody = "";
    if (day == 6) fingerHeld = true;
  }
  const bool online = WiFi.status() == WL_CONNECTED;
  if (online && !pendingEnrollmentResult.isEmpty() && deadline(nextEnrollmentAttempt)) {
    const int status = post("/api/iot/enrollment-result", pendingEnrollmentResult);
    if (status == 200 || status == 400 || status == 404 || status == 409) {
      pendingEnrollmentResult = "";
    }
    Serial.printf("Hasil pendaftaran web HTTP %d\n", status);
    nextEnrollmentAttempt = millis() + 3000;
  }
  if (day >= 0 && online && deadline(nextHeartbeat)) {
    const String body = String("{\"device_id\":\"") + DEVICE_ID +
      "\",\"sensor_ready\":" + (sensorReady ? "true" : "false") +
      ",\"enrollment_ready\":" + (pendingBody.isEmpty() && pendingEnrollmentResult.isEmpty() ? "true" : "false") + "}";
    String response;
    const int status = post("/api/iot/heartbeat", body, false, &response);
    if (day == 6) {
      const String field = "\"session_id\":\"";
      const int start = response.indexOf(field);
      String session;
      if (status == 200 && start >= 0) {
        const int value = start + field.length();
        if (response.charAt(value + 36) == '"') session = response.substring(value, value + 36);
      }
      if (session != saturdaySessionId) {
        pendingBody = "";
        fingerHeld = true;
        Serial.println(session.isEmpty() ? "Sesi fingerprint Sabtu ditutup." : "Sesi fingerprint Sabtu dibuka.");
      }
      saturdaySessionId = session;
      if (!session.isEmpty()) saturdayPermitAt = millis();
    }
    Serial.printf("Heartbeat HTTP %d\n", status);
    nextHeartbeat = millis() + (day == 6 ? 5000 : 30000);
    if (status == 200 && sensorReady && pendingBody.isEmpty() && pendingEnrollmentResult.isEmpty()) {
      handleWebEnrollment(response);
      if (!pendingEnrollmentResult.isEmpty()) return;
    }
  }
  const bool canScan = (day >= 1 && day <= 5) ||
    (day == 6 && online && !saturdaySessionId.isEmpty() && millis() - saturdayPermitAt <= 12000);
  if (!canScan) {
    if (day == 6) {
      fingerHeld = true;
      pendingBody = "";
    }
    delay(45);
    return;
  }
  if (!pendingBody.isEmpty() && millis() - scanAt >= 30000) {
    pendingBody = "";
    Serial.println("Scan kedaluwarsa. Periksa koneksi lalu tempel ulang.");
  }
  if (!pendingBody.isEmpty() && deadline(nextAttempt)) {
    const int status = post(pendingDiagnostic ? "/api/iot/scan-diagnostic" : "/api/iot/fingerprint-attendance",
                            pendingBody, !pendingDiagnostic);
    if ((status >= 200 && status < 300) || (status >= 400 && status < 500 && status != 408 && status != 425 && status != 429)) pendingBody = "";
    nextAttempt = millis() + 2500;
  }
  if (sensorReady && pendingBody.isEmpty()) {
    const uint8_t image = sensor.getImage();
    if (image == FINGERPRINT_NOFINGER) fingerHeld = false;
    else if (!fingerHeld) {
      fingerHeld = true;
      const char* diagnostic = nullptr;
      if (image == FINGERPRINT_OK) {
        const uint8_t conversion = sensor.image2Tz();
        if (conversion == FINGERPRINT_OK) {
          const uint8_t match = sensor.fingerFastSearch();
          if (match == FINGERPRINT_NOTFOUND) diagnostic = "unrecognized";
          else if (match != FINGERPRINT_OK) diagnostic = "sensor_error";
        } else if (conversion == FINGERPRINT_PACKETRECIEVEERR) diagnostic = "sensor_error";
        else diagnostic = "poor_image";
      } else if (image == FINGERPRINT_IMAGEFAIL) diagnostic = "poor_image";
      else diagnostic = "sensor_error";

      pendingDiagnostic = diagnostic != nullptr;
      String body = String("{\"device_id\":\"") + DEVICE_ID + "\",\"event_id\":\"" + eventId() + "\"";
      if (day == 6) body += ",\"session_id\":\"" + saturdaySessionId + "\"";
      if (pendingDiagnostic) {
        pendingBody = body + ",\"status\":\"" + diagnostic + "\"}";
        Serial.printf("Scan gagal: %s\n", diagnostic);
      } else {
        pendingBody = body + ",\"fingerprint_id\":" + sensor.fingerID + "}";
      }
      scanAt = nextAttempt = millis();
    }
  }
  delay(45);
}
