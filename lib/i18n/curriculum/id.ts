// Location: lib/i18n/curriculum/id.ts
import type { LocalizedAcademyCurriculumPack } from "./types";

export const ACADEMY_CURRICULUM_ID: LocalizedAcademyCurriculumPack = {
  phases: {
    MODULE_01: {
      code: "LANGKAH 1",
      shortStepLabel: "Langkah 1",
      title: "Keamanan & Masuk Akun",
      subtitle: "Lindungi kunci Anda & verifikasi akun Anda",
      taskSummary:
        "Masuk dengan Pi, konfirmasi daftar periksa keamanan, dan selesaikan verifikasi awal untuk mengaktifkan akun Anda.",
      unlocksTierLabel: "Anggota",
      unlocksBenefit:
        "Membuka status Anggota, berjualan di marketplace, dan aksi escrow yang aman.",
      lockRequirement: "Masuk dengan Pi untuk memulai Langkah 1.",
      practiceLabel: "Kuis Latihan",
    },
    MODULE_02: {
      code: "LANGKAH 2",
      shortStepLabel: "Langkah 2",
      title: "Aturan Komunitas & Swap",
      subtitle: "Cara kerja voting majelis & swap mBZR",
      taskSummary:
        "Tinjau 5 majelis voting komunitas, lalu selesaikan swap bolak-balik 1 Test-Pi → 1,000 mBZR → 1 Test-Pi untuk membuka akses Pembangun.",
      unlocksTierLabel: "Pembangun",
      unlocksBenefit:
        "Membuka akses Pembangun, pool staking Pi, dan pengajuan proposal komunitas.",
      lockRequirement: "Selesaikan Langkah 1 (Keamanan & Masuk Akun) untuk membuka.",
      practiceLabel: "Meja Swap mBZR",
    },
    MODULE_03: {
      code: "LANGKAH 3",
      shortStepLabel: "Langkah 3",
      title: "Escrow Aman & Sengketa",
      subtitle: "Perdagangan terlindungi & tinjauan sengketa yang adil",
      taskSummary:
        "Pelajari bagaimana escrow 48 jam melindungi pembeli dan penjual, serta bagaimana peninjau tepercaya menyelesaikan sengketa secara adil.",
      unlocksTierLabel: "Pengelola Jaringan",
      unlocksBenefit:
        "Membuka akses Pengelola Jaringan, pemeriksaan node, dan alat validator.",
      lockRequirement: "Selesaikan Langkah 2 (Aturan Komunitas & Swap) untuk membuka.",
      practiceLabel: "Brankas Escrow",
    },
    MODULE_04: {
      code: "LANGKAH 4",
      shortStepLabel: "Langkah 4",
      title: "Node & Imbalan",
      subtitle: "Jaga node tetap online & raih imbalan",
      taskSummary:
        "Pantau uptime node 90%+, pahami pembagian imbalan komunitas, dan penuhi syarat kepengurusan Founding Elder.",
      unlocksTierLabel: "Founding Elder",
      unlocksBenefit:
        "Memenuhi syarat tinjauan Founding Elder, penyelesaian epoch, dan kepengurusan tingkat puncak.",
      lockRequirement: "Selesaikan Langkah 3 (Escrow Aman & Sengketa) untuk membuka.",
      practiceLabel: "Monitor Node",
    },
  },
  stepStatuses: {
    COMPLETED: "Selesai",
    CURRENT: "Langkah Saat Ini",
    LOCKED: "Terkunci",
  },
  roles: {
    UNSORTED_GUEST: "Pengunjung Baru",
    CADET_INITIATE: "Pioneer Baru",
    ECO_DEVELOPER: "Anggota Komunitas",
    DEFI_ARBITRAGEUR: "Pembangun Komunitas",
    MESH_VALIDATOR: "Pengelola Jaringan",
    GENESIS_ELDER: "Founding Elder",
    ARCHITECT: "Dewan Pendiri",
    MERCHANT: "Penjual & Pembangun",
    NODE_OPERATOR: "Operator Node",
    COMMUNITY_MANAGER: "Pemandu Komunitas",
    SECURITY_CIRCLE_LEAD: "Pemimpin Keamanan",
    NONE: "Baru Memulai",
  },
  chambers: {
    CITIZEN: "Majelis Komunitas",
    MERCHANT: "Majelis Penjual & Pembangun",
    SERVICE_PROVIDER: "Majelis Operator Node",
    GENESIS: "Majelis Pendiri",
    FOUNDER: "Dewan Pendiri",
  },
  sortingStatuses: {
    UNSORTED: "Belum Dimulai",
    SORTED: "Aktif",
    QUARANTINED: "Akun Dijeda",
  },
  fallbackRole: "Pioneer Komunitas",
  fallbackChamber: "Majelis Komunitas",
  fallbackSortingStatus: "Baru Memulai",
  gateGuidance: {
    quarantined: {
      headline: "Akun Anda dijeda sementara untuk pemeriksaan keamanan.",
      nextAction: "Selesaikan pemberitahuan akun Anda sebelum naik level.",
    },
    unauthenticated: {
      headline: "Jelajahi semua 4 langkah kapan saja. Masuk dengan Pi untuk menyimpan progres.",
      nextAction: "Masuk untuk memulai Langkah 1 (Keamanan & Masuk Akun) dan membuka status Anggota.",
    },
    step0: {
      headline: "Mulai Langkah 1 untuk mengaktifkan akun Pioneer Anda.",
      nextAction: "Selesaikan Keamanan & Masuk Akun untuk mencapai level Anggota.",
    },
    step1: {
      headline: "Langkah 1 selesai! Anda siap untuk Aturan Komunitas & Swap.",
      nextAction: "Selesaikan Langkah 2 untuk membuka akses Pembangun dan pool staking Pi.",
    },
    step2: {
      headline: "Setengah jalan! Pelajari cara escrow dan sengketa menjaga keamanan transaksi.",
      nextAction: "Selesaikan Langkah 3 untuk membuka alat Pengelola Jaringan.",
    },
    step3: {
      headline: "Tinggal satu langkah lagi! Pelajari kesehatan node dan imbalan komunitas.",
      nextAction: "Selesaikan Langkah 4 untuk menuntaskan Akademi dan memenuhi syarat Founding Elder.",
    },
    elderReadyUptimeOk: {
      headline: "Semua 4 langkah Akademi selesai! Anda memenuhi standar Founding Elder.",
      nextAction: "Jaga node tetap online dan ikuti voting komunitas kapan saja.",
    },
    elderReadyNeedUptime: {
      headline: "Semua 4 langkah Akademi selesai! Anda memenuhi standar Founding Elder.",
      nextAction: "Pertahankan uptime node 90% atau lebih tinggi untuk menjaga penuh hak suara Anda.",
    },
    allDoneNeedMetrics: {
      headline: "Semua 4 langkah Akademi selesai!",
      nextAction: "Capai Skor Kepercayaan 85+, 50+ Pi di-stake, dan uptime 90%+ untuk syarat Founding Elder.",
    },
  },
  newPioneerModule: {
    id: "NEW_AND_NON_PIONEER",
    badge: "Modul Baru & Non-Pioneer",
    title: "Mulai di Sini: Dasar Pi Network & MESH",
    subtitle: "Panduan mudah dipahami bagi pengunjung baru dan Pioneer pemula",
    intro:
      "Baru mengenal Pi Network atau pertama kali mengunjungi Bazaar MESH? Pelajari cara kerja penambangan seluler, bagaimana Lingkaran Keamanan membangun kepercayaan, serta bagaimana KYC dan Migrasi Mainnet mengubah saldo aplikasi menjadi Pi Mainnet asli di blockchain.",
    kycMigrationSummary: {
      title: "Ringkasan Singkat KYC & Migrasi Mainnet",
      summary:
        "Saldo aplikasi seluler Pi dicatat secara off-chain hingga Anda memverifikasi identitas dan menuntaskan Daftar Periksa Mainnet. Hanya Pi yang telah bermigrasi ke Pi Wallet mandiri Anda yang dapat digunakan di Mainnet.",
      highlights: [
        "Saldo penambangan off-chain vs. saldo dompet Mainnet termigrasi: Pi hasil tambang tetap di aplikasi sampai KYC lulus dan migrasi memindahkan saldo transferable ke blockchain.",
        "Dua jalur KYC resmi: Standard KYC (aplikasi KYC di Pi Browser) untuk migrasi penuh, atau Fast Track KYC (aplikasi Pi Wallet) untuk aktivasi dompet Mainnet lebih awal.",
        "Pantau tiga status KYC: Sedang ditinjau, Persetujuan sementara (segera selesaikan pemeriksaan liveness lanjutan), dan KYC lulus.",
        "Tuntaskan Daftar Periksa Mainnet—buat Pi Wallet, simpan frasa 24 kata secara offline, konfirmasi alamat dompet, atur lockup & ketentuan token, selesaikan 2FA, dan tunggu masa tunda 14 hari pasca-migrasi.",
      ],
      antiScamNote:
        "Jangan pernah membagikan frasa 24 kata Anda kepada siapa pun dan jangan pernah membayar pihak ketiga untuk mempercepat KYC atau migrasi Mainnet.",
    },
    onboardingSteps: [
      {
        id: "install-and-mine",
        tag: "1 · Mulai Menambang",
        title: "Unduh Aplikasi Pi & Pi Browser",
        summary:
          "Pasang aplikasi resmi Pi Network dan Pi Browser, buat akun Pioneer dengan nama legal asli Anda (sesuai identitas untuk KYC), lalu ketuk sekali setiap 24 jam untuk menambang.",
      },
      {
        id: "build-security-circle",
        tag: "2 · Bangun Kepercayaan",
        title: "Tambahkan 3–5 Orang Tepercaya ke Lingkaran Keamanan",
        summary:
          "Tambahkan hanya orang nyata yang Anda kenal. Lingkaran Keamanan mengamankan grafik konsensus jaringan, meningkatkan laju tambang, dan membuka bonus Pi saat mereka lulus KYC.",
      },
      {
        id: "complete-kyc-migration",
        tag: "3 · KYC & Mainnet",
        title: "Lulus KYC & Selesaikan Daftar Periksa Mainnet",
        summary:
          "Gunakan Standard KYC di aplikasi KYC Pi Browser (atau Fast Track KYC di Pi Wallet), cadangkan frasa 24 kata secara offline, aktifkan 2FA, dan migrasikan Pi transferable ke Mainnet.",
      },
      {
        id: "explore-ecosystem",
        tag: "4 · Utilitas Ekosistem",
        title: "Gunakan Pi Node, Fireside, DataLab & Bazaar MESH",
        summary:
          "Ikuti utilitas nyata di Fireside Forum, wawasan DataLab, Pi Node desktop, dan langkah Akademi Bazaar MESH untuk meraih kepercayaan komunitas dan peran kepengurusan.",
      },
    ],
  },
  curriculumLessons: [
    {
      id: "mining",
      shortLabel: "Penambangan",
      badge: "Pilar Inti 1",
      title: "Penambangan Seluler & Peningkat Laju",
      subtitle: "Partisipasi harian hemat baterai dan distribusi Pi yang adil",
      summary:
        "Pi Network mendistribusikan Pi melalui sesi penambangan seluler 24 jam tanpa menguras baterai atau perangkat khusus. Laju efektif Anda menggabungkan laju dasar bulanan dengan bonus utilitas, Lingkaran Keamanan, lockup, dan node.",
      keyTakeaways: [
        "Ketuk sekali setiap 24 jam di aplikasi resmi Pi agar sesi penambangan tetap aktif.",
        "Penambangan seluler mencatat saldo off-chain hingga KYC dan Migrasi Mainnet memindahkan Pi transferable ke on-chain.",
        "Laju dasar menyesuaikan pertumbuhan jaringan—partisipasi rutin dan utilitas nyata memperkuat imbalan Anda.",
      ],
      sections: [
        {
          heading: "Struktur Imbalan Penambangan",
          items: [
            "Laju Dasar: Standar jaringan global yang diperbarui berkala sesuai formula penerbitan menurun Pi.",
            "Penguat (Booster): Kekuatan Lingkaran Keamanan, komitmen lockup Mainnet, penggunaan aplikasi Pi Browser, dan uptime Pi Node.",
            "Transferable vs. Belum Terverifikasi: Pi hasil tambang pribadi menjadi transferable setelah lulus KYC; bonus rujukan dan lingkaran terbuka saat anggota tersebut juga lulus KYC.",
          ],
        },
      ],
    },
    {
      id: "security-circles",
      shortLabel: "Lingkaran Keamanan",
      badge: "Pilar Inti 2",
      title: "Lingkaran Keamanan & Grafik Kepercayaan",
      subtitle: "Bagaimana 3–5 koneksi dunia nyata mengamankan konsensus",
      summary:
        "Lingkaran Keamanan adalah kelompok 3 hingga 5 Pioneer tepercaya yang Anda kenal langsung. Jutaan lingkaran yang saling terhubung membentuk grafik kepercayaan global Pi untuk membedakan manusia asli dari bot.",
      keyTakeaways: [
        "Tambahkan 3 hingga 5 orang asli yang Anda kenal—mencapai 5 anggota aktif memaksimalkan bonus Lingkaran Keamanan.",
        "Lingkaran Keamanan menyuplai grafik kepercayaan Stellar Consensus Protocol (SCP) yang melindungi buku besar.",
        "Menambahkan orang asing atau akun palsu berisiko membuat bonus Pi hangus jika mereka tidak lulus KYC.",
      ],
      sections: [
        {
          heading: "Praktik Terbaik Lingkaran yang Sehat",
          items: [
            "Pastikan setiap orang di lingkaran Anda adalah manusia nyata yang aktif mengelola akunnya.",
            "Bantu anggota lingkaran menyelesaikan KYC dan Daftar Periksa Mainnet agar bonus bersama dapat dipindahkan.",
            "Tinjau lingkaran Anda secara berkala dan ganti entri tidak aktif dengan rekan tepercaya.",
          ],
        },
      ],
    },
    {
      id: "kyc-mainnet-migration",
      shortLabel: "KYC & Mainnet",
      badge: "Tonggak Penting",
      title: "KYC & Migrasi Mainnet",
      subtitle: "Bagaimana verifikasi identitas dan Daftar Periksa Mainnet memindahkan Pi ke dompet on-chain Anda",
      summary:
        "KYC memastikan satu manusia nyata per akun, sedangkan Migrasi Mainnet memindahkan Pi terverifikasi yang dapat ditransfer ke blockchain Pi Mainnet langsung di dalam Pi Wallet mandiri Anda.",
      featured: true,
      keyTakeaways: [
        "Saldo tambang di aplikasi bersifat off-chain—hanya saldo dompet Mainnet termigrasi yang hidup di blockchain Pi.",
        "Standard KYC dijalankan di aplikasi KYC Pi Browser; Fast Track KYC mengaktifkan dompet Mainnet lebih awal di aplikasi Pi Wallet.",
        "Kenali status Anda: Sedang ditinjau, Persetujuan sementara (perlu liveness lanjutan), atau KYC lulus.",
        "Setiap langkah Daftar Periksa Mainnet—termasuk penyimpanan offline frasa 24 kata, 2FA, dan masa tunggu 14 hari—melindungi Pi Anda.",
      ],
      balanceComparison: {
        offChainTitle: "Saldo Penambangan Seluler (Off-Chain)",
        offChainPoints: [
          "Dicatat di dalam aplikasi seluler Pi saat Anda menambang setiap hari (Saldo Belum Terverifikasi + Transferable).",
          "Tidak dapat dibelanjakan di aplikasi Mainnet atau dikirim on-chain sebelum lulus KYC dan migrasi.",
          "Bonus rujukan dan Lingkaran Keamanan tetap belum terverifikasi hingga anggota tersebut juga lulus KYC.",
        ],
        mainnetTitle: "Saldo Dompet Mainnet Termigrasi",
        mainnetPoints: [
          "Berada langsung di blockchain Pi Mainnet dalam Pi Wallet non-kustodial Anda di Pi Browser.",
          "Dikendalikan sepenuhnya oleh frasa rahasia 24 kata Anda (tidak ada pihak pusat yang dapat meresetnya).",
          "Dapat digunakan untuk transaksi dan aplikasi Mainnet setelah masa tunda 14 hari dan lockup selesai.",
        ],
      },
      kycPathways: [
        {
          name: "Standard KYC",
          appLocation: "Pi Browser → Aplikasi KYC",
          summary:
            "Verifikasi identitas dan liveness lengkap yang diajukan melalui aplikasi resmi Pi KYC di Pi Browser.",
          bestFor:
            "Memigrasikan saldo transferable hasil tambang Anda ke Mainnet dan membuka status Pioneer Mainnet penuh.",
        },
        {
          name: "Fast Track KYC",
          appLocation: "Pi Browser → Aplikasi Pi Wallet",
          summary:
            "Jalur verifikasi ringkas di dalam aplikasi resmi Pi Wallet untuk mengaktifkan dompet Mainnet lebih awal tanpa menunggu syarat tambang penuh.",
          bestFor:
            "Pioneer baru atau belum bermigrasi yang ingin segera memiliki dompet Mainnet aktif untuk bertransaksi di aplikasi.",
        },
      ],
      kycStatuses: [
        {
          status: "Sedang ditinjau",
          tone: "amber",
          meaning:
            "Data identitas dan liveness Anda sedang diproses oleh verifikasi otomatis dan validator KYC manusia.",
          nextStep:
            "Pantau berkala di aplikasi resmi Pi Browser KYC—jangan buat akun ganda atau membayar siapa pun untuk mempercepat.",
        },
        {
          status: "Persetujuan sementara",
          tone: "cyan",
          meaning:
            "Pemeriksaan awal berhasil, tetapi akun Anda memerlukan pemeriksaan liveness otomatis tambahan sebelum persetujuan akhir.",
          nextStep:
            "Perhatikan notifikasi liveness di aplikasi Pi dan selesaikan segera di tempat terang agar beralih ke persetujuan penuh.",
        },
        {
          status: "KYC lulus",
          tone: "emerald",
          meaning:
            "Verifikasi identitas Anda disetujui sepenuhnya, memenuhi gerbang KYC untuk Migrasi Mainnet.",
          nextStep:
            "Pastikan seluruh langkah Daftar Periksa Mainnet lainnya berwarna hijau agar saldo transferable masuk antrean migrasi.",
        },
      ],
      mainnetChecklist: [
        "Buat Pi Wallet resmi Anda di dalam Pi Browser.",
        "Tulis frasa 24 kata Anda secara offline di kertas atau media fisik tahan lama—jangan pernah simpan di catatan cloud, tangkapan layar, atau chat.",
        "Konfirmasi alamat publik Pi Wallet Anda di Daftar Periksa Mainnet agar Pi masuk ke dompet yang tepat.",
        "Tinjau dan tetapkan pilihan Lockup (persentase dan durasi)—setelah bermigrasi, durasi lockup tidak dapat diperpendek.",
        "Baca dan tandatangani Pengakuan Token / Ketentuan sebelum migrasi dijalankan.",
        "Selesaikan verifikasi 2FA (konfirmasi email tepercaya dompet) saat diminta untuk melindungi dompet migrasi.",
        "Tunggu masa tunda 14 hari pasca-migrasi sebelum memindahkan dana yang tidak terkunci ke Saldo Tersedia.",
      ],
      antiScamWarning: {
        title: "Peringatan Keras Anti-Penipuan — Lindungi Dompet & Identitas Anda",
        points: [
          "JANGAN PERNAH membagikan frasa 24 kata Anda kepada siapa pun—meski mengaku Pi Core Team, dukungan MESH Academy, atau validator KYC. Siapa pun yang memilikinya dapat mencuri Pi Anda secara permanen.",
          "JANGAN PERNAH membayar perantara atau situs tidak resmi untuk kelulusan KYC atau percepatan migrasi. Proses resmi hanya berlangsung di aplikasi Pi dan Pi Browser resmi.",
        ],
      },
    },
    {
      id: "pi-node",
      shortLabel: "Pi Node",
      badge: "Pilar Inti 4",
      title: "Pi Node & Konsensus Buku Besar",
      subtitle: "Perangkat lunak desktop yang memverifikasi transaksi dan memperkuat desentralisasi",
      summary:
        "Pi Node berjalan di komputer desktop bersama Docker untuk memvalidasi status blockchain dan berpartisipasi dalam kuorum Stellar Consensus Protocol agar buku besar Pi tetap tangguh.",
      keyTakeaways: [
        "Siapa pun dengan komputer desktop andal dan internet stabil dapat menjalankan Pi Node.",
        "Uptime konsisten dan pengaturan port terbuka yang tepat meningkatkan keandalan serta bonus node.",
        "Di Bazaar MESH Academy, Langkah 4 memantau standar uptime 90%+ untuk Pengelola Jaringan dan Founding Elder.",
      ],
      sections: [
        {
          heading: "Kesiapan Dasar Node",
          items: [
            "Pastikan Docker dan aplikasi desktop Pi Node resmi selalu terbaru agar sinkronisasi lancar.",
            "Jaga uptime stabil dan port forwarding rapi saat menjalankan node peserta konsensus.",
            "Padukan operasi Node dengan keamanan dompet yang kuat dan status Mainnet terverifikasi.",
          ],
        },
      ],
    },
    {
      id: "fireside",
      shortLabel: "Fireside",
      badge: "Pilar Inti 5",
      title: "Forum Fireside",
      subtitle: "Publikasi sosial Web3 dengan moderasi berbasis token",
      summary:
        "Fireside Forum adalah platform sosial Web3 asli Pi di dalam Pi Browser. Pioneer menggunakan token Fire untuk mendukung posting berkualitas, mengangkat kanal bermanfaat, dan menekan spam.",
      keyTakeaways: [
        "Akses Fireside langsung dari Pi Browser dengan identitas Pioneer Anda.",
        "Kurasi berbasis token menghargai posting konstruktif, kisah komunitas lokal, dan panduan edukasi.",
        "Fireside menunjukkan utilitas Pi nyata dengan menyelaraskan perhatian dan partisipasi bertanggung jawab.",
      ],
      sections: [
        {
          heading: "Berpartisipasi secara Konstruktif",
          items: [
            "Bagikan pembaruan komunitas terverifikasi, etalase pedagang, dan panduan belajar yang bermanfaat.",
            "Gunakan token Fire secara bijak untuk menaikkan diskusi bermutu dan meredam penipuan.",
            "Jangan pernah percaya DM atau komentar yang meminta frasa 24 kata atau menawarkan jasa KYC berbayar.",
          ],
        },
      ],
    },
    {
      id: "datalab",
      shortLabel: "DataLab",
      badge: "Pilar Inti 6",
      title: "DataLab & Analitik Ekosistem",
      subtitle: "Visibilitas berbasis data atas utilitas jaringan dan pertumbuhan komunitas",
      summary:
        "DataLab membekali Pioneer, pembangun, dan pengelola dengan metrik ekosistem terstruktur dan wawasan riset untuk menilai adopsi aplikasi nyata, kesehatan transaksi, dan utilitas berkelanjutan.",
      keyTakeaways: [
        "Pantau indikator utilitas nyata bukan spekulasi: aplikasi aktif, penyelesaian pedagang, dan partisipasi terverifikasi.",
        "Pembangun dan pengelola memanfaatkan analitik untuk memperbaiki onboarding dan keadilan sengketa.",
        "Gabungkan wawasan DataLab dengan tata kelola MESH agar proposal komunitas selalu berbasis bukti.",
      ],
      sections: [
        {
          heading: "Menerapkan Wawasan DataLab di MESH",
          items: [
            "Ukur aktivitas pedagang nyata, keandalan escrow, dan tingkat penyelesaian Akademi.",
            "Gunakan telemetri transparan untuk memeriksa kesehatan jaringan sebelum memilih proposal.",
            "Bagikan ringkasan edukatif yang jelas dan terverifikasi kepada Pioneer baru.",
          ],
        },
      ],
    },
  ],
  ui: {
    unlocks: "Membuka",
    readOnlyOverviewNote:
      "Ringkasan hanya-baca di Mainnet. Penyelesaian modul interaktif, swap Test-Pi, dan kenaikan tier dijalankan di Sandbox Academy.",
    runHandsOnLab: "Jalankan Lab Praktik di Sandbox Academy",
    completedReviewStep: "Selesai — Tinjau Langkah",
    goToCurrentStep: "Ke Langkah Saat Ini",
    signInToStartStep: "Masuk untuk Memulai",
    savingProgress: "Menyimpan Progres...",
    completeLevelUp: "Selesaikan & Naik Level",
    startStep: "Mulai Langkah",
    fullStepGuide: "Panduan Lengkap",
    practiceTool: "Latihan",
    allFourSteps: "Semua 4 Langkah Akademi",
    allStepsCleared: "Semua Langkah Selesai",
    startHere: "Mulai di Sini",
    readFullKycLesson: "Baca Pelajaran Lengkap KYC & Migrasi Mainnet",
    piCurriculumEyebrow: "Kurikulum Pi Network",
    piCurriculumHeading: "Pilar Utama Ekosistem & Kesiapan Mainnet",
    piCurriculumSubheading:
      "Jelajahi Penambangan, Lingkaran Keamanan, KYC & Migrasi Mainnet, Pi Node, Fireside, dan DataLab.",
    lessonsLabel: "Pelajaran",
    priorityTrack: "Jalur Prioritas",
    balanceCompHeading: "Penambangan Off-Chain vs. Dompet Mainnet",
    kycPathwaysHeading: "Standard KYC vs. Fast Track KYC",
    bestFor: "Cocok untuk",
    kycStatusHeading: "Memahami Status KYC Anda",
    nextStep: "Langkah berikutnya",
    mainnetChecklistHeading: "Inti Daftar Periksa Mainnet",
    keyTakeaways: "Poin Penting",
    simulatorsTitle: "Lab Simulator Komunitas",
    simulatorsBadge: "Opsional · Hanya-Baca",
    simulatorsBody:
      "Uji preset tokenomics, pergeseran Pi-Compute Basket, dan parameter proposal DAO secara lokal tanpa mengubah saldo asli. Tidak wajib untuk kelulusan Akademi.",
    openSimulators: "Buka Lab Simulator Komunitas",
    supportTitle: "Dukungan Komunitas & Panduan Terbuka",
    supportBadge: "Akses Gratis",
    supportBody:
      "Semua panduan belajar tetap gratis bagi setiap Pioneer. Menyelesaikan langkah akan menyimpan progres dan menaikkan level Anda secara otomatis.",
    gettingStartedBadge: "Lvl 1 · Memulai",
  },
};
