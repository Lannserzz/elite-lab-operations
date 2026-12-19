#pragma once
#include <Arduino.h>
#include <Ticker.h>
#include "driver/gpio.h"

namespace ScanLed {
constexpr int red = 13;
constexpr int green = 12;
constexpr int blue = -1;  // Isi hanya setelah sambungan kanal biru dikonfirmasi.
constexpr bool activeLow = false;  // true untuk LED common anode tanpa pembalik.

constexpr bool available(int pin) {
  return GPIO_IS_VALID_OUTPUT_GPIO(pin) && pin != SENSOR_RX_PIN && pin != SENSOR_TX_PIN &&
         pin != 4 && pin != 0 && (pin < 6 || pin > 11);
}
static_assert(available(red) && available(green) && red != green, "Periksa pin merah dan hijau.");
static_assert(blue == -1 || (available(blue) && blue != red && blue != green), "Periksa pin biru.");

inline Ticker timer;
inline void set(int pin, bool on) {
  if (pin >= 0) digitalWrite(pin, on != activeLow ? HIGH : LOW);
}
inline void off() {
  set(red, false);
  set(green, false);
  set(blue, false);
}
inline void begin() {
  pinMode(red, OUTPUT);
  pinMode(green, OUTPUT);
  if (blue >= 0) pinMode(blue, OUTPUT);
  off();
}
inline void pulse(int pin, unsigned long duration) {
  timer.detach();
  off();
  if (pin < 0) return;
  set(pin, true);
  timer.once_ms(duration, off);
}
inline void blink(int pin) {
  timer.detach();
  off();
  if (pin < 0) return;
  set(pin, true);
  timer.attach_ms<int>(200, [](int channel) {
    digitalWrite(channel, !digitalRead(channel));
  }, pin);
}
inline void processing() { blink(blue); }
inline void accepted() { pulse(green, 1200); }
inline void rejected() { pulse(red, 1200); }
inline void networkError() { blink(red); }
}  // namespace ScanLed
