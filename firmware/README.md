# Firmware fingerprint ESP32S

Contoh Arduino/C++ ada di `elite_fingerprint/elite_fingerprint.ino`. Identitas perangkat default adalah `ESP32S-LAB-01`. Pilih ESP32 Dev Module atau profil ESP32S yang sesuai di Arduino IDE. Pada instalasi lama, pertahankan DEVICE_ID terdaftar pada server dan sketch agar tautan anggota tetap berlaku. Contoh memerlukan core dengan UART, Wi-Fi, pustaka HTTPClient/WiFiClientSecure, serta pustaka **Adafruit Fingerprint Sensor Library**. Kompatibilitas dengan unit fisik dan varian firmware AS608/R307 belum diuji.

1. Salin `secrets.example.h` ke `secrets.h` di folder sketch. Isi pin UART, Wi-Fi awal, kata sandi hotspot pengaturan, domain HTTPS, CA sertifikat yang dipercaya, dan token yang sama dengan backend. `DEVICE_ID` hanya menggunakan huruf, angka, titik, garis bawah atau tanda hubung.
2. Hubungkan GND bersama. Silangkan TX sensor → RX papan dan RX sensor → TX papan. Periksa tegangan catu dan level logika pada datasheet modul yang dipakai sebelum menghubungkan. Gunakan penyesuai level bila diperlukan. Cek baud modul, default contoh 57600.
3. Buka Serial Monitor 115200 baud dan pilih akhiran baris newline. Jalankan `ENROLL 12` saat operator menyiapkan jari anggota pada perangkat lokal. Beberapa varian memakai kode respons berbeda untuk slot kosong. Jika perintah menolak slot kosong, gunakan prosedur enrollment bawaan sensor lalu tautkan nomor slot di portal. Template sidik jari disimpan oleh sensor. Backend menerima nomor slot.
4. Dari Panel Admin, tautkan ID slot itu ke profil anggota. Lepas jari sebelum pemindaian berikutnya. Monitor menampilkan hasil presensi; mode UI tersedia melalui portal.

## Daftarkan sidik jari dari web

Buka **Panel Admin → Daftar Anggota → Daftarkan sidik jari** pada profil yang belum punya slot. Isi nomor slot kosong dan klik **Mulai pendaftaran**. Tunggu ESP32 mengambil permintaan, lalu tempel, lepas, dan tempelkan kembali jari yang sama saat diarahkan. Sensor menyimpan template. Portal menautkan nomor slot setelah perangkat melaporkan keberhasilan. Nomor slot yang sudah terisi tidak ditimpa. Jika alat sempat menyimpan sidik jari tetapi portal gagal menautkan, periksa slot lalu gunakan **Tautkan fingerprint**.

## Ganti Wi-Fi dari HP

1. Setelah ESP32 menyala, tahan tombol **BOOT** sekitar 4 detik, lalu lepaskan. Tombol ditekan saat perangkat sudah berjalan. Hotspot pengaturan juga terbuka otomatis jika ESP32 gagal tersambung selama sekitar 45 detik.
2. Dari HP, sambungkan ke Wi-Fi **ELITE-WIFI-…** dengan kata sandi hotspot yang diatur sekali lewat `WIFI_SETUP_PASSWORD`. Pilih tetap tersambung jika HP memberi tahu jaringan itu tidak punya internet.
3. Buka pop-up atau notifikasi **Masuk ke jaringan Wi-Fi** jika HP menampilkannya. Jika tidak muncul, buka **http://192.168.4.1**. Masukkan nama dan kata sandi Wi-Fi 2,4 GHz yang baru, lalu pilih **Sambungkan dan simpan**. Jika hotspot berpindah kanal saat ESP32 mencoba jaringan baru, sambungkan kembali HP ke hotspot lalu buka alamat itu lagi.
4. ESP32 menyimpan jaringan baru setelah berhasil tersambung. Informasi jaringan disimpan di memori flash sehingga tetap dipakai setelah mati listrik. Hotspot pengaturan menutup otomatis setelah penyimpanan. Jika koneksi baru gagal, ESP32 mencoba kembali pengaturan sebelumnya.
5. Periksa **Monitor Perangkat** di dashboard Admin. Status Online memastikan jaringan baru juga bisa menjangkau portal HTTPS melalui internet.

Tekan **BOOT** lagi selama 4 detik untuk menutup hotspot sebelum menyimpan. Hotspot yang tidak digunakan ditutup setelah 10 menit; perangkat yang tetap offline dapat membuka kembali hotspot untuk pemulihan. Kata sandi hotspot dipilih sekali saat pemasangan firmware dan dipakai khusus untuk pengaturan perangkat.

Firmware mengirim heartbeat sekitar 30 detik dengan status sensor, memverifikasi sertifikat TLS, dan memakai UUID tetap saat mengulang satu scan. Antrean RAM menyimpan satu scan hingga 30 detik. Setelah koneksi kembali, ulangi pemindaian jika scan telah kedaluwarsa atau papan restart. Firmware tidak mengirim scan yang sudah kedaluwarsa.

- [Daftar profil Arduino Espressif](https://docs.espressif.com/projects/arduino-esp32/en/latest/getting_started.html)
- [Pustaka Adafruit Fingerprint](https://github.com/adafruit/Adafruit-Fingerprint-Sensor-Library)

Pada Sabtu WIB, buka **Dashboard → Fingerprint Sabtu → Buka sesi fingerprint** saat presensi siap dimulai. ESP32 mengecek status sesi sekitar setiap 5 detik. Tutup sesi setelah kegiatan, atau sesi berakhir saat Sabtu berganti hari. Presensi piket Senin–Jumat memakai jadwal piket biasa.

**Monitor Perangkat** di dashboard Admin menampilkan heartbeat terakhir dan hasil pemindaian, termasuk jari tak dikenali dan kualitas gambar rendah. Gunakan sketch terbaru untuk mengirim diagnostik sensor. Pesan saat perangkat kehilangan jaringan baru bisa dikirim jika koneksi kembali sebelum antrean scan kedaluwarsa.
