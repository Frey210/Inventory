# Penggunaan operasional

Keputusan pemilik 16 November 2026: aktifkan mode `live`, kosongkan data percobaan inventory, dan gunakan akun yang sudah ada. MFA bersifat opsional untuk semua peran. Pengguna yang telah mengaktifkan MFA tetap melewati verifikasi saat login; MFA dan recovery code mereka tidak direset. Kewajiban mengganti password awal serta pemeriksaan akun aktif/otorisasi tetap berlaku.

## Mulai memasukkan data asli

1. Masuk dengan akun lama. Ganti password awal bila diminta di Profil.
2. Admin/petugas gudang menyiapkan lokasi/rak, kategori dan proyek melalui Master Data. Jenis barang dan satuan dasar tetap tersedia.
3. Buat katalog barang sesuai SKU, satuan, jenis pencatatan dan lokasi sebenarnya.
4. Catat penerimaan/saldo pembukaan berdasarkan hitung fisik. Untuk unit beridentitas, lengkapi tag, kondisi dan kebutuhan kalibrasi. Tinjau lalu posting melalui alur aplikasi; jangan mengubah saldo langsung di database.
5. Cocokkan stok tersedia dengan barang fisik sebelum dipakai untuk permintaan, pengambilan komponen atau peminjaman.

## Memperbaiki salah input

Mulai 28 November 2026, akun Admin utama dapat membuka **Barang > detail barang > Koreksi Admin**. Pilih **Edit detail & kategori** untuk data katalog atau **Sesuaikan jumlah** untuk memasukkan jumlah akhir yang benar pada rak tertentu. Setiap koreksi wajib beralasan dan tercatat; stok opname biasa tetap menggunakan reviewer lain.

Untuk alat/sensor, batalkan tag unit yang terinput berlebih, bukan mengubah jumlah angka. Bila seluruh barang salah, buka **Hapus barang salah input**, ketik SKU persis, isi alasan lalu pilih **Hapus dari katalog aktif**. Tindakan ini mengarsipkan barang dan membatalkan stok salah dengan jejak audit; bukan menghapus histori permanen. Barang yang pernah diserahkan/dipinjam atau masih dalam proses harus mengikuti prosedur transaksi/aset. Admin dapat membuka daftar **Lihat barang diarsipkan** bila diperlukan.

Jika komponen salah dipilih sebagai Equipment, buka **Edit Barang**, ubah jenis menjadi **Consumable**, pertahankan satuan, periksa ringkasan jumlah/rak, centang **Konfirmasi konversi unit menjadi jumlah stok**, isi alasan lalu simpan. Unit tersedia menjadi jumlah stok pada rak asal, tanpa input ulang penerimaan dan tanpa stok ganda. Unit dipinjam/direservasi/perlu kalibrasi atau mempunyai proses/histori keluar tidak dapat dikonversi dengan shortcut ini. Tag unit lama berhenti dipakai; cetak QR barang bila dibutuhkan. Hapus dari katalog tidak memerlukan penggantian jenis dahulu.

## Arsip reset awal

Reset satu kali mengarsipkan data persiapan melalui backup terenkripsi terverifikasi dan uji restore terpisah sebelum mengosongkan katalog, unit, saldo, transaksi, lokasi/kategori/proyek/supplier, notifikasi, impor, alias QR, nomor transaksi serta pekerjaan PDF lama. Akun, password, peran, sesi, MFA, pengaturan perusahaan, referensi jenis/satuan dan audit akses akun dipertahankan. Satu audit cutover mencatat backup dan jumlah data sebelum reset. Riwayat bisnis percobaan tersedia di arsip backup, bukan bercampur dengan transaksi operasional baru.

Status eksekusi dan bukti akhir ada di `STATUS_IMPLEMENTASI.md`. Jangan mengulangi reset setelah tim mulai mengisi data asli. Restore seluruh backup lama akan menimpa transaksi baru; lakukan pemulihan terkontrol jika dibutuhkan. Mode operasional bukan pengesahan format QMS atau bukti uji kamera/printer fisik.
