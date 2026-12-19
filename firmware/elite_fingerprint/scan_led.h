#pragma once
#include <Arduino.h>
#include <Ticker.h>
#include "driver/gpio.h"

namespace ScanLed {
// LED dua warna dengan katoda bersama ke GND.
constexpr int red = 13;
constexpr int green = 12;

constexpr bool available(int pin) {
  return GPIO_IS_VALID_OUTPUT_GPIO(pin) && pin != SENSOR_RX_PIN && pin != SENSOR_TX_PIN &&
         pin != 0 && (pin < 6 || pin > 11);
}
static_assert(available(red) && available(green) && red != green, "Periksa pin merah dan hijau.");

inline Ticker timer;
inline void off() {
  digitalWrite(red, LOW);
  digitalWrite(green, LOW);
}
inline void begin() {
  pinMode(red, OUTPUT);
  pinMode(green, OUTPUT);
  off();
}
inline void processing() {
  timer.detach();
  // Kedua warna menyala bersamaan hingga ada hasil scan atau kesalahan jaringan.
  digitalWrite(red, HIGH);
  digitalWrite(green, HIGH);
}
inline void pulse(int pin) {
  timer.detach();
  off();
  digitalWrite(pin, HIGH);
  timer.once_ms(1200, off);
}
inline void accepted() { pulse(green); }
inline void rejected() { pulse(red); }
inline void networkError() {
  timer.detach();
  digitalWrite(green, LOW);
  digitalWrite(red, HIGH);
  timer.attach_ms(200, []() {
    digitalWrite(red, !digitalRead(red));
  });
}
}  // namespace ScanLed
