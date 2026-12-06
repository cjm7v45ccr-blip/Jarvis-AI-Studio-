/*
 * J.A.R.V.I.S. Firmware for Elegoo Smart Robot Car V4.0 (ESP32-WROVER-B / CAM)
 *
 * Bridges Wi-Fi HTTP/JSON commands & OV2640 camera captures from Jarvis-AI-Studio
 * to the stock Elegoo Arduino Uno (ATmega328P) over UART at 9600 baud.
 *
 * Hardware: Elegoo Smart Robot Car V4.0 ESP32-WROVER Camera Module
 * Board setting in Arduino IDE: "ESP32 Wrover Module"
 *   - Partition Scheme: "Huge APP (3MB No OTA/1MB SPIFFS)"
 *   - PSRAM: Enabled (if option appears)
 *   - Upload Speed: 115200 (or 921600)
 *
 * IMPORTANT: When uploading via USB-TTL / Elegoo uploader, make sure the
 * camera/upload switch or jumper is in the upload position, and disconnect
 * or switch off the Arduino Uno motor power if sharing UART pins.
 */

#include <WiFi.h>
#include <WiFiUdp.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include "esp_camera.h"

// ============================================================================
// 1. WI-FI CONFIGURATION (Edit these for your home Wi-Fi)
// ============================================================================
const char* WIFI_SSID     = "MySpectrumWiFi58-2G";
const char* WIFI_PASSWORD = "terrificnest756";

// Fallback Access Point if home Wi-Fi is not configured or fails to connect
const char* AP_SSID       = "Jarvis-Rover-V4";
const char* AP_PASSWORD   = "jarvis1234";
const char* MDNS_HOSTNAME = "jarvis-rover"; // Reachable at http://jarvis-rover.local

// ============================================================================
// 2. CAMERA PINOUT (Auto-selects ESP32-S3 vs ESP32-WROVER)
// ============================================================================
#if defined(CONFIG_IDF_TARGET_ESP32S3)
  // Elegoo V4.0 ESP32-S3-WROOM Camera Pinout (ESP32S3-EYE / WROOM CAM)
  #define PWDN_GPIO_NUM     -1
  #define RESET_GPIO_NUM    -1
  #define XCLK_GPIO_NUM     15
  #define SIOD_GPIO_NUM      4
  #define SIOC_GPIO_NUM      5

  #define Y9_GPIO_NUM       16
  #define Y8_GPIO_NUM       17
  #define Y7_GPIO_NUM       18
  #define Y6_GPIO_NUM       12
  #define Y5_GPIO_NUM       10
  #define Y4_GPIO_NUM        8
  #define Y3_GPIO_NUM        9
  #define Y2_GPIO_NUM       11

  #define VSYNC_GPIO_NUM     6
  #define HREF_GPIO_NUM      7
  #define PCLK_GPIO_NUM     13

  // On ESP32-S3, Serial0 is only defined when USB CDC On Boot is Enabled; otherwise Serial IS UART0 (TX=43, RX=44)
  #if defined(ARDUINO_USB_CDC_ON_BOOT) && ARDUINO_USB_CDC_ON_BOOT
    #define UNO_SERIAL Serial0
  #else
    #define UNO_SERIAL Serial
  #endif
#else
  // Legacy Elegoo V4.0 ESP32-WROVER Camera Pinout (OV2640)
  #define PWDN_GPIO_NUM     -1
  #define RESET_GPIO_NUM    -1
  #define XCLK_GPIO_NUM     21
  #define SIOD_GPIO_NUM     26
  #define SIOC_GPIO_NUM     27

  #define Y9_GPIO_NUM       35
  #define Y8_GPIO_NUM       34
  #define Y7_GPIO_NUM       39
  #define Y6_GPIO_NUM       36
  #define Y5_GPIO_NUM       19
  #define Y4_GPIO_NUM       18
  #define Y3_GPIO_NUM        5
  #define Y2_GPIO_NUM        4
  #define VSYNC_GPIO_NUM    25
  #define HREF_GPIO_NUM     23
  #define PCLK_GPIO_NUM     22

  #define UNO_SERIAL Serial
#endif

// ============================================================================
// 3. STATE & SAFETY TIMER
// ============================================================================
WebServer server(80);
WiFiServer streamServer(81);
WiFiUDP udp;
const uint16_t UDP_CONTROL_PORT = 8888;
SemaphoreHandle_t cameraMutex = nullptr;
SemaphoreHandle_t latestFrameMutex = nullptr;
uint8_t* latestJpegBuf = nullptr;
size_t latestJpegLen = 0;
size_t latestJpegCap = 0;
unsigned long latestJpegMs = 0;
int activeMoveD1 = 9;
int activeMoveSpeed = 0;

bool cameraReady = false;
bool apModeActive = false;
bool uartDetected = false;
int uartRxPin = 44;
int uartTxPin = 43;
unsigned long autoStopAtMs = 0;
String lastCommand = "none";
unsigned long lastCommandMs = 0;
bool drivingForward = false;
int latestDistanceCm = -1;
String activeQualityPreset = "med";

// Onboard real-time autonomous explore state machine (zero Wi-Fi/cloud delay)
enum OnboardAutoState {
  AUTO_IDLE = 0,
  AUTO_DRIVING_FWD,
  AUTO_BACKING_UP,
  AUTO_SCAN_LEFT_WAIT,
  AUTO_SCAN_RIGHT_WAIT,
  AUTO_TURNING
};
OnboardAutoState onboardAutoState = AUTO_IDLE;
int autoCenterDeg = 60;
int autoSpeed = 175;
int autoLeftCm = 0;
int autoRightCm = 0;
unsigned long autoNextActionMs = 0;
unsigned long lastUltrasonicPollMs = 0;

// ============================================================================
// 4. UART BRIDGE TO ARDUINO UNO (9600 baud, stock Elegoo V4 JSON protocol)
// ============================================================================
void sendToUno(const String& jsonCmd) {
  UNO_SERIAL.print(jsonCmd);
  UNO_SERIAL.flush();
  lastCommand = jsonCmd;
  lastCommandMs = millis();
}

String queryUno(const String& jsonCmd, unsigned long timeoutMs = 300) {
  // Drain any stale serial data first
  while (UNO_SERIAL.available()) {
    UNO_SERIAL.read();
  }
  UNO_SERIAL.print(jsonCmd);
  UNO_SERIAL.flush();

  unsigned long start = millis();
  String response = "";
  while (millis() - start < timeoutMs) {
    while (UNO_SERIAL.available()) {
      char c = (char)UNO_SERIAL.read();
      response += c;
      if (c == '}' || c == '\n') {
        delay(5);
        while (UNO_SERIAL.available()) {
          response += (char)UNO_SERIAL.read();
        }
        response.trim();
        return response;
      }
    }
    delay(2);
  }
  response.trim();
  return response;
}

int parseDistanceCm(const String& raw) {
  int val = -1;
  bool foundDigit = false;
  for (int i = 0; i < (int)raw.length(); i++) {
    if (isDigit(raw[i])) {
      if (!foundDigit) {
        val = 0;
        foundDigit = true;
      }
      val = val * 10 + (raw[i] - '0');
    } else if (foundDigit) {
      break;
    }
  }
  return val;
}

int readUltrasonicCm() {
  String raw = queryUno("{\"H\":1,\"N\":21,\"D1\":2}", 55);
  int cm = parseDistanceCm(raw);
  if (cm > 0) latestDistanceCm = cm;
  return cm;
}

bool autoDetectUnoUart() {
#if defined(CONFIG_IDF_TARGET_ESP32S3)
  // Safe non-camera, non-PSRAM, non-USB GPIO pairs on Elegoo ESP32-S3-WROOM
  const int candidates[][2] = {
    {44, 43}, {43, 44},
    {3, 40},  {40, 3},
    {1, 2},   {2, 1},
    {47, 48}, {48, 47},
    {21, 14}, {14, 21},
    {38, 39}, {39, 38},
    {41, 42}, {42, 41},
    {3, 1},   {1, 3}
  };
  const int count = sizeof(candidates) / sizeof(candidates[0]);
  for (int i = 0; i < count; i++) {
    int rx = candidates[i][0];
    int tx = candidates[i][1];
    UNO_SERIAL.end();
    delay(15);
    UNO_SERIAL.begin(9600, SERIAL_8N1, rx, tx);
    delay(40);
    String resp = queryUno("{\"H\":1,\"N\":21,\"D1\":2}", 220);
    if (resp.length() > 0 && (resp.indexOf('}') >= 0 || resp.indexOf('_') >= 0)) {
      uartRxPin = rx;
      uartTxPin = tx;
      uartDetected = true;
      return true;
    }
  }
  // Restore default 44/43 if none responded
  UNO_SERIAL.end();
  UNO_SERIAL.begin(9600, SERIAL_8N1, 44, 43);
  uartDetected = false;
  return false;
#else
  String resp = queryUno("{\"H\":1,\"N\":21,\"D1\":2}", 250);
  uartDetected = (resp.length() > 0);
  return uartDetected;
#endif
}

void stopMotors() {
  // Elegoo V4.0 stock protocol: N=100 clears/stops all motion, N=1 D1=0 D2=0 D3=0 stops motors
  activeMoveD1 = 9;
  activeMoveSpeed = 0;
  sendToUno("{\"N\":1,\"D1\":0,\"D2\":0,\"D3\":0}");
  delay(10);
  sendToUno("{\"N\":100}");
  autoStopAtMs = 0;
}

// ============================================================================
// 5. CAMERA INITIALIZATION
// ============================================================================
bool initCamera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0       = Y2_GPIO_NUM;
  config.pin_d1       = Y3_GPIO_NUM;
  config.pin_d2       = Y4_GPIO_NUM;
  config.pin_d3       = Y5_GPIO_NUM;
  config.pin_d4       = Y6_GPIO_NUM;
  config.pin_d5       = Y7_GPIO_NUM;
  config.pin_d6       = Y8_GPIO_NUM;
  config.pin_d7       = Y9_GPIO_NUM;
  config.pin_xclk     = XCLK_GPIO_NUM;
  config.pin_pclk     = PCLK_GPIO_NUM;
  config.pin_vsync    = VSYNC_GPIO_NUM;
  config.pin_href     = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn     = PWDN_GPIO_NUM;
  config.pin_reset    = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;

  if (psramFound()) {
    // Allocate max VGA buffer upfront so runtime switching up to High (VGA) succeeds cleanly
    config.frame_size   = FRAMESIZE_VGA;
    config.jpeg_quality = 14;
    config.fb_count     = 2;
    config.grab_mode    = CAMERA_GRAB_LATEST;
  } else {
    config.frame_size   = FRAMESIZE_CIF;
    config.jpeg_quality = 16;
    config.fb_count     = 1;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    return false;
  }

  sensor_t* s = esp_camera_sensor_get();
  if (s != nullptr) {
    // Start at Medium (CIF 400x296) for smooth default Wi-Fi FPS; High switches up to VGA
    s->set_framesize(s, FRAMESIZE_CIF);
    s->set_quality(s, 15);
    activeQualityPreset = "med";
#if defined(CONFIG_IDF_TARGET_ESP32S3)
    // Elegoo V4.0 ESP32-S3 camera is mounted 180° rotated
    s->set_vflip(s, 1);
    s->set_hmirror(s, 1);
#else
    s->set_vflip(s, 0);
    s->set_hmirror(s, 0);
#endif
  }
  return true;
}

// ============================================================================
// 6. MINIMAL JSON FIELD EXTRACTOR (zero external JSON library dependencies)
// ============================================================================
String extractJsonString(const String& body, const String& key, const String& fallback = "") {
  String pattern = "\"" + key + "\"";
  int keyIdx = body.indexOf(pattern);
  if (keyIdx < 0) return fallback;
  int colonIdx = body.indexOf(':', keyIdx + pattern.length());
  if (colonIdx < 0) return fallback;
  int q1 = body.indexOf('"', colonIdx + 1);
  if (q1 < 0) return fallback;
  int q2 = body.indexOf('"', q1 + 1);
  if (q2 < 0) return fallback;
  return body.substring(q1 + 1, q2);
}

int extractJsonInt(const String& body, const String& key, int fallback = 0) {
  String pattern = "\"" + key + "\"";
  int keyIdx = body.indexOf(pattern);
  if (keyIdx < 0) return fallback;
  int colonIdx = body.indexOf(':', keyIdx + pattern.length());
  if (colonIdx < 0) return fallback;
  int i = colonIdx + 1;
  while (i < (int)body.length() && (body[i] == ' ' || body[i] == '\t' || body[i] == '"')) {
    i++;
  }
  int start = i;
  if (i < (int)body.length() && body[i] == '-') i++;
  while (i < (int)body.length() && isDigit(body[i])) {
    i++;
  }
  if (i == start) return fallback;
  return body.substring(start, i).toInt();
}

// ============================================================================
// 7. HTTP ENDPOINTS
// ============================================================================
void sendCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}

void handleOptions() {
  sendCorsHeaders();
  server.send(204);
}

void handleRoot() {
  sendCorsHeaders();
  String html = R"rawliteral(<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>J.A.R.V.I.S. Rover V4</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #070b12; color: #d8f8ff; margin: 0; padding: 24px; }
    .card { max-width: 520px; margin: 0 auto; background: #0e1624; border: 1px solid #1e3a52; border-radius: 12px; padding: 20px; }
    h1 { margin: 0 0 8px; font-size: 20px; color: #78ffe2; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 16px 0; }
    button { background: #12263a; color: #78ffe2; border: 1px solid #2b5b78; padding: 12px; border-radius: 8px; cursor: pointer; font-weight: 600; }
    button:hover { background: #1a3752; }
    img { width: 100%; border-radius: 8px; border: 1px solid #1e3a52; margin-top: 12px; background: #000; }
    pre { background: #05080d; padding: 10px; border-radius: 8px; font-size: 12px; overflow-x: auto; }
  </style>
</head>
<body>
  <div class="card">
    <h1>J.A.R.V.I.S. Elegoo Rover V4</h1>
    <p>ESP32-WROVER Bridge Online</p>
    <div class="grid">
      <div></div>
      <button onclick="cmd({action:'move',direction:'forward',speed:160,duration_ms:700})">Forward</button>
      <div></div>
      <button onclick="cmd({action:'move',direction:'left',speed:160,duration_ms:500})">Left</button>
      <button onclick="cmd({action:'stop'})">STOP</button>
      <button onclick="cmd({action:'move',direction:'right',speed:160,duration_ms:500})">Right</button>
      <div></div>
      <button onclick="cmd({action:'move',direction:'backward',speed:160,duration_ms:700})">Back</button>
      <div></div>
    </div>
    <div class="grid">
      <button onclick="cmd({action:'servo',servo:1,angle:150})">Look Left</button>
      <button onclick="cmd({action:'servo',servo:1,angle:90})">Look Center</button>
      <button onclick="cmd({action:'servo',servo:1,angle:30})">Look Right</button>
    </div>
    <button onclick="refreshCam()" style="width:100%">Refresh Camera Snapshot</button>
    <img id="cam" src="/capture" alt="Rover Camera" />
    <pre id="out">Ready.</pre>
  </div>
  <script>
    async function cmd(payload) {
      const r = await fetch('/command', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload) });
      document.getElementById('out').textContent = await r.text();
    }
    function refreshCam() {
      document.getElementById('cam').src = '/capture?t=' + Date.now();
    }
  </script>
</body>
</html>)rawliteral";
  server.send(200, "text/html", html);
}

void handleStatus() {
  sendCorsHeaders();
  String ip = apModeActive ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  long rssi = apModeActive ? 0 : WiFi.RSSI();
  String json = "{";
  json += "\"ok\":true,";
  json += "\"device\":\"elegoo-smart-car-v4\",";
  json += "\"ip\":\"" + ip + "\",";
  json += "\"mode\":\"" + String(apModeActive ? "AP" : "STA") + "\",";
  json += "\"rssi\":" + String(rssi) + ",";
  json += "\"cameraReady\":" + String(cameraReady ? "true" : "false") + ",";
  json += "\"uartDetected\":" + String(uartDetected ? "true" : "false") + ",";
  json += "\"uartRx\":" + String(uartRxPin) + ",";
  json += "\"uartTx\":" + String(uartTxPin) + ",";
  String safeCmd = lastCommand;
  safeCmd.replace("\"", "'");
  json += "\"autoMode\":\"" + String(onboardAutoState == AUTO_IDLE ? "idle" : "explore") + "\",";
  json += "\"quality\":\"" + activeQualityPreset + "\",";
  json += "\"distanceCm\":" + String(latestDistanceCm) + ",";
  json += "\"uptimeMs\":" + String(millis()) + ",";
  json += "\"lastCommand\":\"" + safeCmd + "\"";
  json += "}";
  server.send(200, "application/json", json);
}

String processControlJson(const String& body, int* httpCode = nullptr) {
  if (httpCode) *httpCode = 200;
  String action = extractJsonString(body, "action", "");
  action.toLowerCase();

  if (action == "stop") {
    onboardAutoState = AUTO_IDLE;
    drivingForward = false;
    stopMotors();
    return "{\"ok\":true,\"action\":\"stop\"}";
  }

  if (action == "auto") {
    String mode = extractJsonString(body, "mode", "explore");
    mode.toLowerCase();
    if (mode == "off" || mode == "stop" || mode == "idle") {
      onboardAutoState = AUTO_IDLE;
      drivingForward = false;
      stopMotors();
      return "{\"ok\":true,\"action\":\"auto\",\"mode\":\"idle\"}";
    }
    autoCenterDeg = constrain(extractJsonInt(body, "center", 60), 20, 160);
    autoSpeed = constrain(extractJsonInt(body, "speed", 175), 90, 255);
    sendToUno("{\"H\":1,\"N\":5,\"D1\":1,\"D2\":" + String(autoCenterDeg) + "}");
    delay(40);
    sendToUno("{\"H\":1,\"N\":3,\"D1\":3,\"D2\":" + String(autoSpeed) + "}");
    drivingForward = true;
    autoStopAtMs = 0;
    onboardAutoState = AUTO_DRIVING_FWD;
    lastUltrasonicPollMs = millis();
    return "{\"ok\":true,\"action\":\"auto\",\"mode\":\"explore\"}";
  }

  if (action == "move") {
    onboardAutoState = AUTO_IDLE;
    String dir = extractJsonString(body, "direction", "forward");
    dir.toLowerCase();
    int speed = constrain(extractJsonInt(body, "speed", 160), 0, 255);
    int durationMs = constrain(extractJsonInt(body, "duration_ms", 1000), 100, 10000);
    int trim = constrain(extractJsonInt(body, "trim", 0), -25, 25);

    // Elegoo V4.0 N=3 Car Motion Control:
    // D1: 1=Left, 2=Right, 3=Forward, 4=Backward, 9=Stop
    // D2: Speed (0..255)
    int d1 = 9;
    if (dir == "left") d1 = 1;
    else if (dir == "right") d1 = 2;
    else if (dir == "forward") d1 = 3;
    else if (dir == "backward" || dir == "back" || dir == "reverse") d1 = 4;
    else if (dir == "stop") {
      drivingForward = false;
      stopMotors();
      return "{\"ok\":true,\"action\":\"stop\"}";
    } else {
      if (httpCode) *httpCode = 400;
      return "{\"ok\":false,\"error\":\"Invalid direction\"}";
    }

    drivingForward = (d1 == 3);
    // Apply differential motor trim on straight forward drives when trim != 0
    if (d1 == 3 && trim != 0) {
      int leftSpd = constrain(speed + (trim * 2), 0, 255);
      int rightSpd = constrain(speed - (trim * 2), 0, 255);
      activeMoveD1 = d1;
      activeMoveSpeed = speed;
      String unoCmd = "{\"H\":1,\"N\":4,\"D1\":" + String(leftSpd) + ",\"D2\":" + String(rightSpd) + "}";
      sendToUno(unoCmd);
    } else if (d1 != activeMoveD1 || speed != activeMoveSpeed) {
      activeMoveD1 = d1;
      activeMoveSpeed = speed;
      String unoCmd = "{\"H\":1,\"N\":3,\"D1\":" + String(d1) + ",\"D2\":" + String(speed) + "}";
      sendToUno(unoCmd);
    }
    autoStopAtMs = millis() + (unsigned long)durationMs;

    return "{\"ok\":true,\"action\":\"move\",\"direction\":\"" + dir +
           "\",\"speed\":" + String(speed) +
           ",\"trim\":" + String(trim) +
           ",\"duration_ms\":" + String(durationMs) + "}";
  }

  if (action == "servo") {
    int servoId = constrain(extractJsonInt(body, "servo", 1), 1, 2);
    int angle = constrain(extractJsonInt(body, "angle", 90), 0, 180);

    String unoCmd = "{\"H\":1,\"N\":5,\"D1\":" + String(servoId) + ",\"D2\":" + String(angle) + "}";
    sendToUno(unoCmd);

    return "{\"ok\":true,\"action\":\"servo\",\"servo\":" + String(servoId) +
           ",\"angle\":" + String(angle) + "}";
  }

  if (action == "quality") {
    String preset = extractJsonString(body, "preset", "med");
    preset.toLowerCase();
    sensor_t* s = esp_camera_sensor_get();
    if (!s) {
      if (httpCode) *httpCode = 503;
      return "{\"ok\":false,\"error\":\"Camera unavailable\"}";
    }
    if (cameraMutex && xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(1500)) != pdTRUE) {
      if (httpCode) *httpCode = 503;
      return "{\"ok\":false,\"error\":\"Camera busy\"}";
    }
    int fsRes = 0;
    int qRes = 0;
    if (preset == "low" || preset == "fast") {
      preset = "low";
      fsRes = s->set_framesize(s, FRAMESIZE_QVGA); // 320x240 max FPS
      qRes = s->set_quality(s, 26);
    } else if (preset == "high" || preset == "sharp") {
      preset = "high";
      fsRes = s->set_framesize(s, psramFound() ? FRAMESIZE_VGA : FRAMESIZE_CIF); // 640x480 sharp
      qRes = s->set_quality(s, 10);
    } else {
      preset = "med";
      fsRes = s->set_framesize(s, FRAMESIZE_CIF);  // 400x296 smooth + crisp
      qRes = s->set_quality(s, 15);
    }
    // Discard one stale DMA frame so the stream immediately outputs the new resolution
    camera_fb_t* stale = esp_camera_fb_get();
    if (stale) esp_camera_fb_return(stale);
    activeQualityPreset = preset;
    if (cameraMutex) xSemaphoreGive(cameraMutex);

    return "{\"ok\":true,\"action\":\"quality\",\"preset\":\"" + preset +
           "\",\"framesizeOk\":" + String(fsRes == 0 ? "true" : "false") +
           ",\"qualityOk\":" + String(qRes == 0 ? "true" : "false") + "}";
  }

  if (action == "leds") {
    int mask = extractJsonInt(body, "mask", 0);
    String cmd = "{\"H\":1,\"N\":200,\"D1\":" + String(mask) + "}";
    sendToUno(cmd);
    return "{\"ok\":true,\"action\":\"leds\",\"mask\":" + String(mask) + "}";
  }

  if (action == "raw") {
    String rawJson = extractJsonString(body, "json", "");
    if (rawJson.length() == 0) {
      if (httpCode) *httpCode = 400;
      return "{\"ok\":false,\"error\":\"Missing raw json\"}";
    }
    sendToUno(rawJson);
    return "{\"ok\":true,\"action\":\"raw\"}";
  }

  if (httpCode) *httpCode = 400;
  return "{\"ok\":false,\"error\":\"Unsupported action\"}";
}

void handleUdpPacket() {
  int packetSize = udp.parsePacket();
  while (packetSize > 0) {
    char buf[384];
    int len = udp.read(buf, sizeof(buf) - 1);
    if (len > 0) {
      buf[len] = '\0';
      processControlJson(String(buf));
    }
    packetSize = udp.parsePacket();
  }
}

void handleCommand() {
  sendCorsHeaders();
  String body = server.hasArg("plain") ? server.arg("plain") : "";
  if (body.length() == 0) {
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"Empty JSON body\"}");
    return;
  }
  int code = 200;
  String resp = processControlJson(body, &code);
  server.send(code, "application/json", resp);
}

void handleSensor() {
  sendCorsHeaders();
  String type = server.hasArg("type") ? server.arg("type") : "ultrasonic";
  type.toLowerCase();

  String unoCmd = "{\"H\":1,\"N\":21,\"D1\":2}"; // Ultrasonic distance query
  if (type == "line" || type == "line_tracking" || type == "ir") {
    unoCmd = "{\"H\":1,\"N\":22,\"D1\":0}";     // Line-tracking sensor query
  }

  String raw = queryUno(unoCmd, 350);
  String json = "{\"ok\":true,\"type\":\"" + type + "\",\"raw\":\"" + raw + "\"}";
  server.send(200, "application/json", json);
}

void cacheLatestFrame(const uint8_t* buf, size_t len) {
  if (!buf || len == 0) return;
  if (latestFrameMutex && xSemaphoreTake(latestFrameMutex, pdMS_TO_TICKS(20)) == pdTRUE) {
    if (len > latestJpegCap) {
      uint8_t* nextBuf = (uint8_t*)realloc(latestJpegBuf, len);
      if (nextBuf) {
        latestJpegBuf = nextBuf;
        latestJpegCap = len;
      }
    }
    if (latestJpegBuf && len <= latestJpegCap) {
      memcpy(latestJpegBuf, buf, len);
      latestJpegLen = len;
      latestJpegMs = millis();
    }
    xSemaphoreGive(latestFrameMutex);
  }
}

void handleCapture() {
  sendCorsHeaders();
  if (!cameraReady) {
    server.send(503, "application/json", "{\"ok\":false,\"error\":\"Camera not initialized\"}");
    return;
  }

  // If the live stream cached a fresh frame within the last 350ms, serve it immediately!
  if (latestFrameMutex && xSemaphoreTake(latestFrameMutex, pdMS_TO_TICKS(30)) == pdTRUE) {
    if (latestJpegBuf && latestJpegLen > 0 && (millis() - latestJpegMs) < 350) {
      server.sendHeader("Content-Disposition", "inline; filename=capture.jpg");
      server.send_P(200, "image/jpeg", (const char*)latestJpegBuf, latestJpegLen);
      xSemaphoreGive(latestFrameMutex);
      return;
    }
    xSemaphoreGive(latestFrameMutex);
  }

  if (cameraMutex) {
    if (xSemaphoreTake(cameraMutex, pdMS_TO_TICKS(1500)) != pdTRUE) {
      server.send(503, "application/json", "{\"ok\":false,\"error\":\"Camera busy\"}");
      return;
    }
  }

  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    if (cameraMutex) xSemaphoreGive(cameraMutex);
    server.send(500, "application/json", "{\"ok\":false,\"error\":\"Camera capture failed\"}");
    return;
  }

  cacheLatestFrame(fb->buf, fb->len);
  server.sendHeader("Content-Disposition", "inline; filename=capture.jpg");
  server.send_P(200, "image/jpeg", (const char*)fb->buf, fb->len);
  esp_camera_fb_return(fb);

  if (cameraMutex) xSemaphoreGive(cameraMutex);
}

void mjpegStreamTask(void* param) {
  (void)param;
  const char* boundary = "jarvisframe";
  uint8_t* txBuf = nullptr;
  size_t txCap = 0;

  while (true) {
    WiFiClient client = streamServer.available();
    if (!client) {
      vTaskDelay(pdMS_TO_TICKS(25));
      continue;
    }
    client.setNoDelay(true);

    // Drain incoming HTTP request headers
    unsigned long reqStart = millis();
    while (client.connected() && millis() - reqStart < 400) {
      if (client.available()) {
        String line = client.readStringUntil('\n');
        if (line == "\r" || line.length() == 0) break;
      } else {
        vTaskDelay(pdMS_TO_TICKS(5));
      }
    }

    client.println("HTTP/1.1 200 OK");
    client.println("Access-Control-Allow-Origin: *");
    client.printf("Content-Type: multipart/x-mixed-replace; boundary=%s\r\n", boundary);
    client.println("Cache-Control: no-cache");
    client.println("Connection: close");
    client.println();

    while (client.connected() && cameraReady) {
      if (cameraMutex) xSemaphoreTake(cameraMutex, portMAX_DELAY);
      camera_fb_t* fb = esp_camera_fb_get();
      if (!fb) {
        if (cameraMutex) xSemaphoreGive(cameraMutex);
        vTaskDelay(pdMS_TO_TICKS(30));
        continue;
      }

      size_t frameLen = fb->len;
      if (frameLen > txCap) {
        uint8_t* nextTx = (uint8_t*)realloc(txBuf, frameLen);
        if (nextTx) {
          txBuf = nextTx;
          txCap = frameLen;
        }
      }
      if (txBuf && frameLen <= txCap) {
        memcpy(txBuf, fb->buf, frameLen);
        cacheLatestFrame(txBuf, frameLen);
      }
      esp_camera_fb_return(fb);
      if (cameraMutex) xSemaphoreGive(cameraMutex);

      if (!txBuf || frameLen > txCap) {
        vTaskDelay(pdMS_TO_TICKS(30));
        continue;
      }

      char hdr[128];
      int hdrLen = snprintf(hdr, sizeof(hdr),
                            "--%s\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n",
                            boundary, (unsigned int)frameLen);
      client.write((const uint8_t*)hdr, hdrLen);
      size_t written = client.write(txBuf, frameLen);
      client.write((const uint8_t*)"\r\n", 2);

      if (written == 0) break;
      vTaskDelay(pdMS_TO_TICKS(10)); // Full-speed smooth streaming
    }
    client.stop();
  }
}

// ============================================================================
// 8. SETUP & LOOP
// ============================================================================
void setup() {
  // Elegoo V4.0 Uno <-> ESP32 UART runs at 9600 baud
#if defined(CONFIG_IDF_TARGET_ESP32S3)
  UNO_SERIAL.begin(9600, SERIAL_8N1, 44, 43); // Explicit RX=44, TX=43 on ESP32-S3
#else
  UNO_SERIAL.begin(9600);
#endif
#if defined(ARDUINO_USB_CDC_ON_BOOT) && ARDUINO_USB_CDC_ON_BOOT
  Serial.begin(115200);
  delay(800);
  Serial.println("\n[Jarvis Rover] Booting...");
#else
  delay(200);
#endif

  cameraReady = initCamera();
#if defined(ARDUINO_USB_CDC_ON_BOOT) && ARDUINO_USB_CDC_ON_BOOT
  Serial.printf("[Jarvis Rover] Camera ready: %s\n", cameraReady ? "YES" : "NO");
#endif

  // Try connecting to home Wi-Fi first (unless left as placeholder)
  bool connected = false;
  if (String(WIFI_SSID) != "YOUR_WIFI_SSID" && strlen(WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    unsigned long start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
      delay(250);
    }
    connected = (WiFi.status() == WL_CONNECTED);
  }

  if (!connected) {
    apModeActive = true;
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASSWORD);
  }

  MDNS.begin(MDNS_HOSTNAME);

#if defined(ARDUINO_USB_CDC_ON_BOOT) && ARDUINO_USB_CDC_ON_BOOT
  if (apModeActive) {
    Serial.printf("[Jarvis Rover] Wi-Fi STA failed. AP Mode: %s | IP: %s\n",
                  AP_SSID, WiFi.softAPIP().toString().c_str());
  } else {
    Serial.printf("[Jarvis Rover] Wi-Fi Connected! IP: %s | mDNS: http://%s.local\n",
                  WiFi.localIP().toString().c_str(), MDNS_HOSTNAME);
  }
#endif

  server.on("/", HTTP_GET, handleRoot);
  server.on("/status", HTTP_GET, handleStatus);
  server.on("/command", HTTP_POST, handleCommand);
  server.on("/command", HTTP_OPTIONS, handleOptions);
  server.on("/sensor", HTTP_GET, handleSensor);
  server.on("/capture", HTTP_GET, handleCapture);
  server.on("/scan_uart", HTTP_GET, []() {
    sendCorsHeaders();
    bool ok = autoDetectUnoUart();
    String json = "{\"ok\":" + String(ok ? "true" : "false") +
                  ",\"uartDetected\":" + String(uartDetected ? "true" : "false") +
                  ",\"uartRx\":" + String(uartRxPin) +
                  ",\"uartTx\":" + String(uartTxPin) + "}";
    server.send(200, "application/json", json);
  });

  autoDetectUnoUart();
#if defined(ARDUINO_USB_CDC_ON_BOOT) && ARDUINO_USB_CDC_ON_BOOT
  Serial.printf("[Jarvis Rover] Uno UART detected: %s (RX=%d, TX=%d)\n",
                uartDetected ? "YES" : "NO", uartRxPin, uartTxPin);
#endif

  server.begin();
  udp.begin(UDP_CONTROL_PORT);
  cameraMutex = xSemaphoreCreateMutex();
  latestFrameMutex = xSemaphoreCreateMutex();
  streamServer.begin();
  xTaskCreatePinnedToCore(mjpegStreamTask, "mjpegStreamTask", 4096, nullptr, 2, nullptr, 1);
}

void loop() {
  handleUdpPacket();
  server.handleClient();
  handleUdpPacket();
  unsigned long now = millis();

  // Real-time onboard autonomous exploration (zero Wi-Fi/cloud latency)
  if (onboardAutoState != AUTO_IDLE) {
    if (onboardAutoState == AUTO_DRIVING_FWD) {
      if (now - lastUltrasonicPollMs >= 85) {
        lastUltrasonicPollMs = now;
        int cm = readUltrasonicCm();
        if (cm > 0 && cm <= 28) {
          drivingForward = false;
          if (cm <= 15) {
            sendToUno("{\"H\":1,\"N\":3,\"D1\":4,\"D2\":" + String(autoSpeed) + "}");
            onboardAutoState = AUTO_BACKING_UP;
            autoNextActionMs = now + 200;
          } else {
            stopMotors();
            sendToUno("{\"H\":1,\"N\":5,\"D1\":1,\"D2\":" + String(min(180, autoCenterDeg + 55)) + "}");
            onboardAutoState = AUTO_SCAN_LEFT_WAIT;
            autoNextActionMs = now + 200;
          }
        }
      }
    } else if (onboardAutoState == AUTO_BACKING_UP && (long)(now - autoNextActionMs) >= 0) {
      stopMotors();
      sendToUno("{\"H\":1,\"N\":5,\"D1\":1,\"D2\":" + String(min(180, autoCenterDeg + 55)) + "}");
      onboardAutoState = AUTO_SCAN_LEFT_WAIT;
      autoNextActionMs = now + 200;
    } else if (onboardAutoState == AUTO_SCAN_LEFT_WAIT && (long)(now - autoNextActionMs) >= 0) {
      autoLeftCm = readUltrasonicCm();
      if (autoLeftCm <= 0) autoLeftCm = 40;
      sendToUno("{\"H\":1,\"N\":5,\"D1\":1,\"D2\":" + String(max(0, autoCenterDeg - 55)) + "}");
      onboardAutoState = AUTO_SCAN_RIGHT_WAIT;
      autoNextActionMs = now + 230;
    } else if (onboardAutoState == AUTO_SCAN_RIGHT_WAIT && (long)(now - autoNextActionMs) >= 0) {
      autoRightCm = readUltrasonicCm();
      if (autoRightCm <= 0) autoRightCm = 40;
      sendToUno("{\"H\":1,\"N\":5,\"D1\":1,\"D2\":" + String(autoCenterDeg) + "}");
      // Turn decisively toward the clearer side (or spin around if both blocked)
      int turnD1 = (autoLeftCm >= autoRightCm) ? 1 : 2;
      unsigned long turnMs = (autoLeftCm < 24 && autoRightCm < 24) ? 560 : 340;
      sendToUno("{\"H\":1,\"N\":3,\"D1\":" + String(turnD1) + ",\"D2\":" + String(min(255, autoSpeed + 15)) + "}");
      onboardAutoState = AUTO_TURNING;
      autoNextActionMs = now + turnMs;
    } else if (onboardAutoState == AUTO_TURNING && (long)(now - autoNextActionMs) >= 0) {
      sendToUno("{\"H\":1,\"N\":3,\"D1\":3,\"D2\":" + String(autoSpeed) + "}");
      drivingForward = true;
      onboardAutoState = AUTO_DRIVING_FWD;
      lastUltrasonicPollMs = now;
    }
    return;
  }

  // Live ultrasonic telemetry + onboard collision guard during manual driving
  unsigned long pollInterval = drivingForward ? 150 : 500;
  if (uartDetected && (now - lastUltrasonicPollMs >= pollInterval)) {
    lastUltrasonicPollMs = now;
    int cm = readUltrasonicCm();
    if (drivingForward && cm > 0 && cm <= 15) {
      drivingForward = false;
      stopMotors();
    }
  }

  // Safety auto-stop after duration_ms
  if (autoStopAtMs != 0 && (long)(now - autoStopAtMs) >= 0) {
    drivingForward = false;
    stopMotors();
  }
}
