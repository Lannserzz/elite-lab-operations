#pragma once
#include <Arduino.h>
#include <Ticker.h>
#include <atomic>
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

enum class Signal { Idle, Connected, Processing, Accepted, Rejected, Closed, Retry };
inline Ticker timer;
inline std::atomic<Signal> requested{Signal::Idle};
inline std::atomic<bool> searching{true};

inline void color(bool showRed, bool showGreen) {
  digitalWrite(red, showRed ? HIGH : LOW);
  digitalWrite(green, showGreen ? HIGH : LOW);
}

// Timer tetap berjalan saat permintaan HTTPS sedang menunggu respons.
inline void update() {
  static Signal current = Signal::Idle;
  static unsigned long started = 0;
  const unsigned long now = millis();
  const Signal next = requested.exchange(Signal::Idle);
  if (next != Signal::Idle && (next != Signal::Connected || current == Signal::Idle)) {
    current = next;
    started = now;
  }
  const unsigned long elapsed = now - started;
  switch (current) {
    case Signal::Connected:
      if (elapsed < 450) return color(false, true);
      break;
    case Signal::Processing:
      return color(true, true);
    case Signal::Accepted:
    case Signal::Rejected:
      if (elapsed < 1200) return color(current == Signal::Rejected, current == Signal::Accepted);
      break;
    case Signal::Closed:
      if (elapsed < 700) return color(elapsed < 180 || (elapsed >= 350 && elapsed < 530), false);
      break;
    case Signal::Retry:
      return color((elapsed / 200) % 2 == 0, false);
    case Signal::Idle:
      break;
  }
  current = Signal::Idle;
  const bool yellow = searching && (now / 450) % 2 == 0;
  color(yellow, yellow);
}

inline void begin() {
  pinMode(red, OUTPUT);
  pinMode(green, OUTPUT);
  Serial.println("Tes LED: merah, hijau, kuning.");
  color(true, false);
  delay(350);
  color(false, true);
  delay(350);
  color(true, true);
  delay(350);
  color(false, false);
  timer.attach_ms(40, update);
}

inline void processing() { requested = Signal::Processing; }
inline void accepted() { requested = Signal::Accepted; }
inline void rejected() { requested = Signal::Rejected; }
inline void closed() { requested = Signal::Closed; }
inline void networkError() { requested = Signal::Retry; }
inline void connected() {
  Signal idle = Signal::Idle;
  requested.compare_exchange_strong(idle, Signal::Connected);
}
}  // namespace ScanLed
