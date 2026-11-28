# Koreksi input oleh Admin

Permintaan pemilik, 28 November 2026: perbaiki kesalahan input awal melalui Admin utama tanpa meminta tim gudang mengulang pekerjaan. Akses khusus role ADMIN; bukan tambahan hak untuk Gudang, Teknisi, Auditor atau akun teknis.

## Alur penggunaan

1. Buka Barang, cari SKU, buka detail, lalu pilih **Koreksi Admin**.
2. **Edit detail & kategori** memakai editor katalog existing: nama, SKU, kategori, foto, spesifikasi, lokasi default dan minimum stok. Alasan koreksi wajib untuk edit Admin. Mengubah lokasi default tidak memindahkan saldo/unit fisik. Satuan atau pola pencatatan hanya dapat dikoreksi Admin bila belum ada saldo, unit, ledger atau baris transaksi.
3. **Sesuaikan jumlah** untuk consumable: pilih rak, tampilkan saldo, masukkan jumlah akhir yang benar (boleh nol), isi alasan, simpan. Ini penyesuaian yang langsung diposting oleh Admin, berbeda dari stock opname yang tetap memerlukan reviewer terpisah. Bukan jalan pintas pengadaan/penerimaan barang baru.
4. **Koreksi unit salah input** untuk alat/sensor: pilih tag unit yang terinput berlebih, isi alasan dan batalkan. Unit dipertahankan sebagai identitas historis dengan status `voided`/Input dibatalkan, tanpa membuat saldo jumlah. Penambahan unit tetap lewat Barang masuk, dengan SKU terisi dari shortcut.
5. **Hapus barang salah input** dibuka lewat disclosure terpisah. Wajib ketik SKU persis dan alasan; label tombol **Hapus dari katalog aktif**. Barang diarsipkan, seluruh saldo quantity per rak dikompensasi ke nol melalui ledger, unit aman dibatalkan. Kode, dokumen penerimaan dan audit tidak dihapus permanen. Admin dapat membuka **Lihat barang diarsipkan**; kode SKU tidak otomatis tersedia untuk dipakai ulang.

## Pengaman

- Ketiga aksi koreksi memakai server policy ADMIN, actor aktif terbaru, validasi, alasan, versi item, transaksi Serializable, shared advisory lock dan kunci idempotensi existing. Audit dan ledger memakai transaction client yang sama. Penyesuaian saldo menolak expected balance yang sudah berubah dan satuan pecahan tidak valid.
- Draft, permintaan submitted/approved dan opname draft/review terkait harus diselesaikan atau dibatalkan dahulu. Freeze lokasi serta reservasi tetap menghalangi. Penghapusan input awal ditolak jika barang sudah pernah diserahkan/dipinjam atau unit sedang dalam custody, instalasi maupun pemeriksaan. Unit yang pernah dipinjam tidak bisa dibatalkan sebagai salah input.
- Status unit `voided` tidak boleh mempunyai loan/request/custodian; check constraint PostgreSQL diperluas melalui migration `20261128000000_admin_input_corrections`. Perawatan/kalibrasi tidak dapat mengaktifkan ulang unit tersebut. Tag tetap unik, sehingga label lama tidak menunjuk unit baru.
- Barang arsip/unit voided tidak muncul dalam katalog aktif, pilihan/cetakan label baru, pindai operasional dan laporan stok/unit aktif. Opname tidak membuat baris dari saldo nol barang arsip. Riwayat transaksi, nota, audit dan ekspor riwayat tetap ada.
- Halaman memakai komponen/form/feedback existing, ikon Lucide, input bersatuan, tombol bahaya, konfirmasi inline, Back modul, serta layout satu kolom pada ponsel. Tidak ada modal atau library baru.

## Acceptance

Uji PostgreSQL: role denial, stok nol/positif, pecahan, alasan, versi/expected balance stale, reservasi, freeze/draft, retry, koreksi bersamaan, ledger seimbang, arsip tanpa menghapus dokumen, koreksi satuan unused vs used, pembatalan unit dan penolakan reaktivasi maintenance. Uji browser: edit kategori, penyesuaian, konfirmasi salah/benar, katalog arsip, role Gudang, scan/label unit dibatalkan dan desktop/mobile. Deployment harus backup terenkripsi terverifikasi, uji migration pada restore terpisah, migration job tunggal, rekonsiliasi read-only dan smoke HTTPS; tidak mengoreksi data produksi atas nama tim tanpa SKU/jumlah/alasan yang jelas.
