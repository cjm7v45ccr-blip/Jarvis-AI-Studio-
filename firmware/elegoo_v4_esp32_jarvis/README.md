# J.A.R.V.I.S. Elegoo Smart Robot Car V4.0 Firmware

This sketch turns the **ESP32-WROVER** camera module included in the Elegoo Smart Robot Car V4.0 kit into a Wi-Fi bridge for **Jarvis-AI-Studio**—without needing to re-flash the Arduino Uno.

## Features
- **Motor Control (`POST /command`)**: Forward, backward, left, right, and emergency stop with automatic `duration_ms` safety timeout.
- **Servo Control (`POST /command`)**: Pan the ultrasonic/camera servo (`0°–180°`).
- **Sensor Telemetry (`GET /sensor`)**: Query ultrasonic distance or line-tracking sensors from the Arduino Uno.
- **Live Camera Snapshot (`GET /capture`)**: Captures fresh JPEG frames from the OV2640 camera for Jarvis Vision.
- **mDNS + Wi-Fi STA/AP Fallback**: Connects to your home Wi-Fi (`http://jarvis-rover.local`), or falls back to AP mode (`Jarvis-Rover-V4` / `jarvis1234` at `http://192.168.4.1`).

## Flashing Instructions (Arduino IDE)
1. Install the **ESP32 by Espressif Systems** board package in Arduino IDE.
2. Open [`elegoo_v4_esp32_jarvis.ino`](./elegoo_v4_esp32_jarvis.ino) and set your `WIFI_SSID` and `WIFI_PASSWORD`.
3. Select your board under **Tools → Board → ESP32 Arduino**:
   - **Newer Elegoo V4.0 (ESP32-S3):** Select **`ESP32S3 Dev Module`**, **PSRAM: `OPI PSRAM`**, **Partition Scheme: `Huge APP (3MB No OTA/1MB SPIFFS)`**, and **Port: `/dev/cu.usbmodem...`**.
   - **Older Elegoo V4.0 (ESP32-WROVER):** Select **`ESP32 Wrover Module`**, **Partition Scheme: `Huge APP (3MB No OTA/1MB SPIFFS)`**, and **Port: `/dev/cu.usbserial-...`**.
4. Connect the camera module via USB (unplug the UART cable to the Arduino shield while flashing) and click **Upload**.

## Connecting to Jarvis-AI-Studio
Once powered on, Jarvis will automatically look for `http://jarvis-rover.local` (or you can set `ELEGOO_ROVER_URL=http://<rover-ip>` in `.env`, or tell Jarvis: *"Connect to my rover at 192.168.x.x"*).
