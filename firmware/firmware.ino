#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include "wifi.local.h"

constexpr char ROBOT_URL[] = "http://192.168.45.149:8080/robot";

constexpr int RX2_PIN = 16, TX2_PIN = 17;
constexpr unsigned long watchdogMs = 350;
String line, telemetry, session;
bool overflow = false, moving = false, connected = false;
unsigned long lastMotion = 0, lastPoll = 0;
SemaphoreHandle_t uartLock;

void forwardCommand(char cmd) {
  xSemaphoreTake(uartLock, portMAX_DELAY);
  Serial2.write(cmd);
  moving = cmd != 'S';
  lastMotion = millis();
  xSemaphoreGive(uartLock);
}

// Runs even when the network client is waiting on a partial MQTT packet.
void watchMotion(void*) {
  for (;;) {
    bool usbStop = false;
    for (int i = 0; i < 64 && Serial.available(); ++i) {
      int input = Serial.read();
      if (input == 'S' || input == 's') usbStop = true;
    }
    xSemaphoreTake(uartLock, portMAX_DELAY);
    if (usbStop || (moving && millis() - lastMotion >= watchdogMs)) {
      Serial2.write('S');
      moving = false;
    }
    xSemaphoreGive(uartLock);
    if (usbStop) Serial.println("EMERGENCY STOP SENT");
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void pollPi() {
  HTTPClient http;
  http.setConnectTimeout(120);
  http.setTimeout(120);
  bool ok = false;
  if (WiFi.status() == WL_CONNECTED && http.begin(ROBOT_URL)) {
    if (!session.length()) session = String(esp_random(), HEX) + String(esp_random(), HEX);
    http.addHeader("Content-Type", "application/json");
    String body = "{\"session\":\"" + session + "\"";
    if (telemetry.length()) body += ",\"telemetry\":" + telemetry;
    body += "}";
    unsigned long started = millis();
    if (http.POST(body) == 200) {
      JsonDocument response;
      String payload = http.getString();
      if (millis() - started <= 180 && !deserializeJson(response, payload)
          && response["cmd"].is<const char*>()) {
        String cmd = response["cmd"].as<String>();
        ok = cmd.isEmpty() || (cmd.length() == 1 && strchr("FBLRS", cmd[0]));
        if (ok && cmd.length()) forwardCommand(cmd[0]);
      }
    }
    http.end();
  }
  if (!ok) {
    if (connected) forwardCommand('S');
    session = "";
  }
  connected = ok;
  telemetry = "";
}
void setup() {
  Serial.begin(115200);
  Serial2.begin(38400, SERIAL_8N1, RX2_PIN, TX2_PIN);
  Serial2.write('S');
  uartLock = xSemaphoreCreateMutex();
  if (!uartLock || xTaskCreate(watchMotion, "watchMotion", 2048, nullptr, 2, nullptr) != pdPASS)
    for (;;) delay(1000);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.println("NYXIE GATEWAY READY");
}

void loop() {
  for (int count = 0; count < 128 && Serial2.available(); ++count) {
    char c = Serial2.read();
    Serial.write(c);
    if (c == '\n') {
      line.trim();
      if (!overflow && line.startsWith("{")) {
        JsonDocument doc;
        if (!deserializeJson(doc, line) && doc.is<JsonObject>()) telemetry = line;
      }
      line = "";
      overflow = false;
    } else if (line.length() < 400) line += c;
    else overflow = true;
  }
  if (millis() - lastPoll >= (connected ? 40 : 250)) {
    lastPoll = millis();
    pollPi();
  }
  delay(1);
}

