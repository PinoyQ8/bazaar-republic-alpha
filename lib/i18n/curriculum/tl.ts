// Location: lib/i18n/curriculum/tl.ts
import type { LocalizedAcademyCurriculumPack } from "./types";

export const ACADEMY_CURRICULUM_TL: LocalizedAcademyCurriculumPack = {
  phases: {
    MODULE_01: {
      code: "HAKBANG 1",
      shortStepLabel: "Hakbang 1",
      title: "Seguridad at Pag-Sign In",
      subtitle: "Protektahan ang iyong mga susi at i-verify ang account",
      taskSummary:
        "Mag-sign in gamit ang Pi, kumpirmahin ang safety checklist, at tapusin ang panimulang beripikasyon upang ma-activate ang iyong account.",
      unlocksTierLabel: "Miyembro",
      unlocksBenefit:
        "Binubuksan ang antas ng Miyembro, pagbebenta sa merkado, at ligtas na aksyon sa escrow.",
      lockRequirement: "Mag-sign in gamit ang Pi upang simulan ang Hakbang 1.",
      practiceLabel: "Pagsasanay na Pagsusulit",
    },
    MODULE_02: {
      code: "HAKBANG 2",
      shortStepLabel: "Hakbang 2",
      title: "Alituntunin ng Komunidad at Swap",
      subtitle: "Paano gumagana ang boto ng grupo at mBZR swap",
      taskSummary:
        "Suriin ang 5 grupo ng pagboto sa komunidad, pagkatapos ay kumpletuhin ang 1 Test-Pi → 1,000 mBZR → 1 Test-Pi round-trip swap upang mabuksan ang Builder access.",
      unlocksTierLabel: "Builder",
      unlocksBenefit:
        "Binubuksan ang Builder access, Pi staking pools, at mga panukala ng komunidad.",
      lockRequirement: "Tapusin muna ang Hakbang 1 (Seguridad at Pag-Sign In) upang mabuksan.",
      practiceLabel: "mBZR Swap Desk",
    },
    MODULE_03: {
      code: "HAKBANG 3",
      shortStepLabel: "Hakbang 3",
      title: "Ligtas na Escrow at Dispute",
      subtitle: "Protektadong kalakalan at patas na pagsusuri ng dispute",
      taskSummary:
        "Alamin kung paano pinoprotektahan ng 48-oras na escrow ang mga buyer at seller, at kung paano patas na lumulutas ng dispute ang mga pinagkakatiwalaang tagasuri.",
      unlocksTierLabel: "Network Steward",
      unlocksBenefit:
        "Binubuksan ang Network Steward access, pagsusuri ng node, at validator tools.",
      lockRequirement: "Tapusin muna ang Hakbang 2 (Alituntunin ng Komunidad at Swap) upang mabuksan.",
      practiceLabel: "Escrow Vault",
    },
    MODULE_04: {
      code: "HAKBANG 4",
      shortStepLabel: "Hakbang 4",
      title: "Node at Gantimpala",
      subtitle: "Panatilihing online ang iyong node at kumita ng gantimpala",
      taskSummary:
        "Subaybayan ang 90%+ uptime ng node, unawain ang hatian ng gantimpala sa komunidad, at maging kwalipikado para sa Founding Elder stewardship.",
      unlocksTierLabel: "Founding Elder",
      unlocksBenefit:
        "Nagbibigay ng kwalipikasyon para sa Founding Elder review, reward settlements, at mataas na pangangasiwa.",
      lockRequirement: "Tapusin muna ang Hakbang 3 (Ligtas na Escrow at Dispute) upang mabuksan.",
      practiceLabel: "Node Monitor",
    },
  },
  stepStatuses: {
    COMPLETED: "Tapos na",
    CURRENT: "Kasalukuyang Hakbang",
    LOCKED: "Naka-lock",
  },
  roles: {
    UNSORTED_GUEST: "Bagong Bisita",
    CADET_INITIATE: "Bagong Pioneer",
    ECO_DEVELOPER: "Miyembro ng Komunidad",
    DEFI_ARBITRAGEUR: "Builder ng Komunidad",
    MESH_VALIDATOR: "Network Steward",
    GENESIS_ELDER: "Founding Elder",
    ARCHITECT: "Founding Council",
    MERCHANT: "Seller at Builder",
    NODE_OPERATOR: "Node Operator",
    COMMUNITY_MANAGER: "Gabay ng Komunidad",
    SECURITY_CIRCLE_LEAD: "Safety Lead",
    NONE: "Nagsisimula Pa Lamang",
  },
  chambers: {
    CITIZEN: "Grupo ng Komunidad",
    MERCHANT: "Grupo ng Seller at Builder",
    SERVICE_PROVIDER: "Grupo ng Node Operator",
    GENESIS: "Founding Group",
    FOUNDER: "Founding Council",
  },
  sortingStatuses: {
    UNSORTED: "Hindi Pa Nasimulan",
    SORTED: "Aktibo",
    QUARANTINED: "Naka-pause ang Account",
  },
  fallbackRole: "Pioneer ng Komunidad",
  fallbackChamber: "Grupo ng Komunidad",
  fallbackSortingStatus: "Nagsisimula Pa Lamang",
  gateGuidance: {
    quarantined: {
      headline: "Naka-pause ang iyong account para sa pagsusuri ng seguridad.",
      nextAction: "Lutasin muna ang abiso sa iyong account bago mag-level up.",
    },
    unauthenticated: {
      headline: "Tingnan ang lahat ng 4 hakbang anumang oras. Mag-sign in gamit ang Pi upang i-save ang progreso.",
      nextAction: "Mag-sign in upang simulan ang Hakbang 1 (Seguridad at Pag-Sign In) at maging Miyembro.",
    },
    step0: {
      headline: "Simulan ang Hakbang 1 upang i-activate ang iyong Pioneer account.",
      nextAction: "Tapusin ang Seguridad at Pag-Sign In upang maabot ang antas ng Miyembro.",
    },
    step1: {
      headline: "Tapos na ang Hakbang 1! Handa ka na para sa Alituntunin ng Komunidad at Swap.",
      nextAction: "Tapusin ang Hakbang 2 upang mabuksan ang Builder access at Pi staking pools.",
    },
    step2: {
      headline: "Kalahati na! Alamin kung paano pinoprotektahan ng escrow at dispute ang mga transaksyon.",
      nextAction: "Tapusin ang Hakbang 3 upang mabuksan ang Network Steward tools.",
    },
    step3: {
      headline: "Isang hakbang na lang! Alamin ang kalusugan ng node at gantimpala ng komunidad.",
      nextAction: "Tapusin ang Hakbang 4 upang makumpleto ang Academy at maging kwalipikado sa Founding Elder.",
    },
    elderReadyUptimeOk: {
      headline: "Tapos na lahat ng 4 hakbang sa Academy! Pasado ka sa pamantayan ng Founding Elder.",
      nextAction: "Panatilihing online ang iyong node at sumali sa pagboto ng komunidad anumang oras.",
    },
    elderReadyNeedUptime: {
      headline: "Tapos na lahat ng 4 hakbang sa Academy! Pasado ka sa pamantayan ng Founding Elder.",
      nextAction: "Panatilihin ang 90% o mas mataas na node uptime upang mapanatili ang buong kapangyarihan sa pagboto.",
    },
    allDoneNeedMetrics: {
      headline: "Tapos na ang lahat ng 4 hakbang sa Academy!",
      nextAction: "Magtayo ng 85+ Trust Score, 50+ naka-stake na Pi, at 90%+ uptime upang maging kwalipikado sa Founding Elder.",
    },
  },
  newPioneerModule: {
    id: "NEW_AND_NON_PIONEER",
    badge: "Module para sa Bago at Non-Pioneer",
    title: "Magsimula Rito: Mga Batayan ng Pi Network at MESH",
    subtitle: "Malinaw na gabay para sa mga bagong bisita at bagong Pioneer",
    intro:
      "Bago ka ba sa Pi Network o unang beses sa Bazaar MESH? Alamin kung paano gumagana ang mobile mining, paano nagtatayo ng tiwala ang Security Circles, at paano nagiging totoong on-chain Mainnet Pi ang balanse sa app sa pamamagitan ng KYC at Mainnet Migration.",
    kycMigrationSummary: {
      title: "Mabilisang Buod ng KYC at Mainnet Migration",
      summary:
        "Naitatala muna nang off-chain ang balanse mo sa Pi mobile app hanggang ma-verify ang iyong pagkakakilanlan at matapos ang Mainnet Checklist. Ang na-migrate na Pi lamang sa iyong self-custodial Pi Wallet ang magagamit sa Mainnet.",
      highlights: [
        "Off-chain na mobile mining balance vs. na-migrate na Mainnet wallet balance: nananatili sa app ang na-mine na Pi hanggang maaprubahan ang KYC at mailipat sa blockchain.",
        "Dalawang opisyal na landas ng KYC: Standard KYC (Pi Browser KYC app) para sa buong migration, o Fast Track KYC (Pi Wallet app) para sa maagang pag-activate ng Mainnet wallet.",
        "Subaybayan ang tatlong estado ng KYC: Review in progress, Tentative approval (tapusin agad ang follow-up liveness check), at KYC passed.",
        "Kumpletuhin ang Mainnet Checklist—gumawa ng Pi Wallet, isulat nang offline ang 24-word passphrase, kumpirmahin ang wallet address, itakda ang lockup at token terms, tapusin ang 2FA, at hintayin ang 14-araw na pending period.",
      ],
      antiScamNote:
        "Huwag kailanman ibahagi ang iyong 24-word passphrase kaninuman at huwag magbayad sa sinuman upang pabilisin ang KYC o Mainnet migration.",
    },
    onboardingSteps: [
      {
        id: "install-and-mine",
        tag: "1 · Simulan ang Mining",
        title: "I-download ang Pi App at Pi Browser",
        summary:
          "I-install ang opisyal na Pi Network app at Pi Browser, gumawa ng Pioneer account gamit ang totoong legal na pangalan (tugma sa ID para sa KYC), at pumindot minsan tuwing 24 oras upang mag-mine.",
      },
      {
        id: "build-security-circle",
        tag: "2 · Magtayo ng Tiwala",
        title: "Magdagdag ng 3–5 Pinagkakatiwalaang Tao sa Security Circle",
        summary:
          "Mga totoong taong kakilala at pinagkakatiwalaan mo lang ang idagdag. Pinatatatag ng Security Circle ang network consensus at pinabibilis ang mining rate mo—at bubukas ang bonus Pi kapag pumasa sila sa KYC.",
      },
      {
        id: "complete-kyc-migration",
        tag: "3 · KYC at Mainnet",
        title: "Pumasa sa KYC at Tapusin ang Mainnet Checklist",
        summary:
          "Gamitin ang Standard KYC sa Pi Browser KYC app (o Fast Track KYC sa Pi Wallet), itago nang offline ang 24-word passphrase, tapusin ang 2FA, at i-migrate ang transferable Pi sa Mainnet.",
      },
      {
        id: "explore-ecosystem",
        tag: "4 · Gamit sa Ecosystem",
        title: "Gamitin ang Pi Node, Fireside, DataLab at Bazaar MESH",
        summary:
          "Makiisa sa totoong utilidad sa Fireside Forum, DataLab, desktop Pi Nodes, at Bazaar MESH Academy upang magkamit ng tiwala ng komunidad at papel sa pamamahala.",
      },
    ],
  },
  curriculumLessons: [
    {
      id: "mining",
      shortLabel: "Mining",
      badge: "Haligi 1",
      title: "Mobile Mining at Rate Boosts",
      subtitle: "Matipid sa bateryang araw-araw na pakikilahok at patas na pamamahagi ng Pi",
      summary:
        "Ipinamamahagi ng Pi Network ang Pi sa pamamagitan ng 24-oras na mobile mining session nang hindi inuubos ang baterya o nangangailangan ng espesyal na hardware. Pinagsasama ng iyong mining rate ang buwanang base rate at mga boost mula sa utility, Security Circle, lockup, at node.",
      keyTakeaways: [
        "Pindutin minsan tuwing 24 oras sa opisyal na Pi app upang manatiling aktibo ang mining session.",
        "Off-chain muna ang balanse ng mobile mining hanggang ilipat ito ng KYC at Mainnet Migration sa blockchain.",
        "Nagbabago ang base mining rate habang lumalaki ang network—pinatatatag ng tuloy-tuloy na paggamit at utility ang iyong gantimpala.",
      ],
      sections: [
        {
          heading: "Paano Binubuo ang Mining Rewards",
          items: [
            "Base Rate: Pangkalahatang baseline ng network na regular na ina-adjust ayon sa bumababang formula ng Pi.",
            "Boosters: Lakas ng Security Circle, Mainnet lockup commitment, paggamit ng Pi Browser apps, at uptime ng Pi Node.",
            "Transferable vs. Unverified: Nagiging transferable ang sariling na-mine na Pi kapag pumasa ka sa KYC; ang bonus mula sa referral at Security Circle ay bubukas kapag pumasa rin sila sa KYC.",
          ],
        },
      ],
    },
    {
      id: "security-circles",
      shortLabel: "Security Circles",
      badge: "Haligi 2",
      title: "Security Circles at Trust Graph",
      subtitle: "Paano pinoprotektahan ng 3–5 totoong koneksyon ang consensus",
      summary:
        "Ang Security Circle ay grupo ng 3 hanggang 5 pinagkakatiwalaang Pioneer na kilala mo nang personal. Sama-sama, milyun-milyong Security Circle ang bumubuo sa pandaigdigang trust graph ng Pi upang ihiwalay ang totoong tao sa mga bot.",
      keyTakeaways: [
        "Magdagdag ng 3 hanggang 5 totoong taong kilala mo sa personal—ang 5 aktibong miyembro ang nagbibigay ng pinakamataas na boost.",
        "Pinapakain ng Security Circles ang Stellar Consensus Protocol (SCP) trust graph na nagbabantay sa ledger.",
        "Nanganganib ang bonus Pi kung magdaragdag ng mga hindi kilala o pekeng account na hindi papasa sa KYC.",
      ],
      sections: [
        {
          heading: "Pinakamainam na Gawain para sa Maayos na Circle",
          items: [
            "Tiyakin na bawat miyembro ay totoong tao na aktibong gumagamit ng sariling account.",
            "Tulungan ang iyong mga kasama sa Security Circle na tapusin ang KYC at Mainnet Checklist upang maging transferable ang bonus.",
            "Suriin paminsan-minsan ang iyong circle at palitan ang hindi aktibo o hindi beripikadong entry ng pinagkakatiwalaang kaibigan.",
          ],
        },
      ],
    },
    {
      id: "kyc-mainnet-migration",
      shortLabel: "KYC at Mainnet",
      badge: "Mahalagang Yugto",
      title: "KYC at Mainnet Migration",
      subtitle: "Paano inililipat ng beripikasyon at Mainnet Checklist ang Pi papunta sa iyong on-chain wallet",
      summary:
        "Tinitiyak ng KYC (Know Your Customer) na isang totoong tao lamang bawat account, habang inililipat ng Mainnet Migration ang iyong beripikado at transferable na Pi papunta sa live Pi Mainnet blockchain sa loob ng self-custodial Pi Wallet mo.",
      featured: true,
      keyTakeaways: [
        "Off-chain record ang balanse sa mobile app—ang na-migrate lamang sa Mainnet wallet ang live sa Pi blockchain.",
        "Tumatakbo ang Standard KYC sa Pi Browser KYC app; pinapagana naman ng Fast Track KYC ang maagang pag-activate ng Mainnet wallet sa Pi Wallet app.",
        "Alamin ang estado mo: Sinusuri pa, Pansamantalang Aprubado (kailangan ng liveness follow-up), o Pasado sa KYC.",
        "Bawat hakbang sa Mainnet Checklist—kabilang ang offline na 24-word passphrase, 2FA, at 14-araw na pending period—ay nagpoprotekta sa iyong na-migrate na Pi.",
      ],
      balanceComparison: {
        offChainTitle: "Off-Chain Mobile Mining Balance",
        offChainPoints: [
          "Sinusubaybayan sa loob ng Pi mobile app habang nagmi-mine ka araw-araw (Unverified + Transferable Balance).",
          "Hindi pa maaaring gastusin sa Mainnet apps o ipadala on-chain hanggang pumasa sa KYC at matapos ang migration.",
          "Nananatiling unverified ang referral at Security Circle bonus hanggang makapasa rin sa KYC ang mga kasama mo.",
        ],
        mainnetTitle: "Na-migrate na Mainnet Wallet Balance",
        mainnetPoints: [
          "Nasa mismong Pi Mainnet blockchain sa loob ng iyong non-custodial Pi Wallet sa Pi Browser.",
          "Kontrolado lamang ng iyong pribadong 24-word passphrase (walang sentrong maaaring mag-reset o magbalik nito).",
          "Magagamit sa mga transaksyon at app sa Mainnet matapos ang 14-araw na pending period at anumang lockup.",
        ],
      },
      kycPathways: [
        {
          name: "Standard KYC",
          appLocation: "Pi Browser → KYC App",
          summary:
            "Kumpletong beripikasyon ng ID at liveness na isinusumite sa opisyal na Pi KYC app sa loob ng Pi Browser.",
          bestFor:
            "Paglilipat ng na-mine mong Transferable Balance papuntang Mainnet at pagkumpleto ng Pioneer Mainnet status.",
        },
        {
          name: "Fast Track KYC",
          appLocation: "Pi Browser → Pi Wallet App",
          summary:
            "Pinadaling beripikasyon sa loob ng opisyal na Pi Wallet app na nagbibigay ng maagang Mainnet wallet activation kahit bago pa matapos ang lahat ng mining requirements.",
          bestFor:
            "Mga bagong Pioneer o hindi pa na-migrate na nais magkaroon agad ng aktibong Mainnet wallet para sa ecosystem apps.",
        },
      ],
      kycStatuses: [
        {
          status: "Sinusuri pa (Review in progress)",
          tone: "amber",
          meaning:
            "Kasalukuyang pinoproseso ng automated verification at mga human KYC validator ang isinumite mong ID at liveness check.",
          nextStep:
            "Bumalik paminsan-minsan sa opisyal na Pi Browser KYC app—huwag gumawa ng dobleng account o magbayad kaninuman.",
        },
        {
          status: "Pansamantalang Aprubado (Tentative)",
          tone: "cyan",
          meaning:
            "Pumasa ang paunang KYC check, ngunit kailangan pa ng dagdag na automated liveness follow-up bago ang pinal na clearance.",
          nextStep:
            "Abangan ang liveness prompt sa Pi app at tapusin ito agad sa maliwanag na lugar upang lumipat sa buong pag-apruba.",
        },
        {
          status: "Pasado sa KYC (KYC passed)",
          tone: "emerald",
          meaning:
            "Ganap nang aprubado ang iyong beripikasyon ng pagkakakilanlan para sa Mainnet Migration.",
          nextStep:
            "Siguraduhing berde lahat ng natitirang hakbang sa Mainnet Checklist upang pumasok sa migration queue ang transferable balance mo.",
        },
      ],
      mainnetChecklist: [
        "Gumawa ng opisyal na Pi Wallet sa loob ng Pi Browser.",
        "Isulat ang 24-word passphrase nang offline sa papel o matibay na taguan—huwag i-save sa cloud notes, screenshot, o chat apps.",
        "Kumpirmahin ang iyong Pi Wallet public address sa Mainnet Checklist upang sa tamang wallet pumasok ang na-migrate na Pi.",
        "Suriin at itakda ang iyong Lockup (porsiyento at tagal)—kapag na-migrate na, hindi na maaaring paikliin ang lockup.",
        "Basahin at lagdaan ang Token Acknowledgment / Terms bago magsimula ang migration.",
        "Kumpletuhin ang 2FA (trusted email wallet confirmation) kapag hiniling upang protektahan ang migration wallet mo.",
        "Hintayin ang 14-araw na pending period pagkatapos ng migration bago mailipat ang unlocked funds sa Available Balance.",
      ],
      antiScamWarning: {
        title: "Mahigpit na Babala Laban sa Scam — Protektahan ang Wallet at Pagkakakilanlan",
        points: [
          "HUWAG KAILANMAN ibahagi ang 24-word passphrase mo kaninuman—kahit magpakilala pang Pi Core Team, MESH Academy support, o KYC validator. Sinumang may hawak nito ay maaaring nakawin nang permanente ang iyong Pi.",
          "HUWAG KAILANMAN magbayad sa mga broker o di-opisyal na website para sa KYC approval o mas mabilis na migration. Sa opisyal na Pi app at Pi Browser lamang ito ginagawa.",
        ],
      },
    },
    {
      id: "pi-node",
      shortLabel: "Pi Node",
      badge: "Haligi 4",
      title: "Pi Node at Ledger Consensus",
      subtitle: "Desktop software na nagbe-verify ng transaksyon at nagpapatatag ng desentralisasyon",
      summary:
        "Tumatakbo ang Pi Node sa desktop computer kasama ang Docker upang patunayan ang estado ng blockchain at makiisa sa Stellar Consensus Protocol quorum slices, kaya nananatiling desentralisado at matatag ang Pi ledger.",
      keyTakeaways: [
        "Sinumang may maaasahang desktop computer at matatag na internet ay maaaring magpatakbo ng Pi Node.",
        "Pinagaganda ng tuloy-tuloy na uptime at tamang open ports ang pagiging maaasahan ng node at node bonus.",
        "Sa Bazaar MESH Academy, sinusubaybayan ng Hakbang 4 ang 90%+ uptime para sa Network Steward at Founding Elder.",
      ],
      sections: [
        {
          heading: "Mga Mahalagang Hakbang sa Kahandaan ng Node",
          items: [
            "Panatilihing updated ang Docker at opisyal na Pi Node desktop app upang maayos ang ledger sync.",
            "Panatilihin ang tuloy-tuloy na uptime at maayos na port forwarding kung lumalahok sa consensus.",
            "Sabayan ng matibay na seguridad ng wallet at beripikadong Mainnet status ang pagpapatakbo ng Node.",
          ],
        },
      ],
    },
    {
      id: "fireside",
      shortLabel: "Fireside",
      badge: "Haligi 5",
      title: "Fireside Forum",
      subtitle: "Web3 social platform na may token-curated na moderasyon",
      summary:
        "Ang Fireside Forum ang katutubong Web3 social platform ng Pi sa loob ng Pi Browser. Gumagamit ang mga Pioneer ng Fire tokens upang suportahan ang makabuluhang post, palakasin ang magagandang channel, at labanan ang spam.",
      keyTakeaways: [
        "Buksan ang Fireside nang direkta sa Pi Browser gamit ang iyong Pioneer identity.",
        "Ginagantimpalaan ng token curation ang makabuluhang post, kwento ng komunidad, at gabay sa pagkatuto.",
        "Ipinapakita ng Fireside ang totoong gamit ng Pi sa pamamagitan ng responsableng pakikilahok.",
      ],
      sections: [
        {
          heading: "Makabuluhang Pakikilahok",
          items: [
            "Magbahagi ng beripikadong balita ng komunidad, tampok na merchant, at kapaki-pakinabang na gabay.",
            "Gamitin nang matalino ang Fire tokens upang itampok ang de-kalidad na talakayan at pigilan ang scam.",
            "Huwag magtiwala sa mga DM o komento na humihingi ng 24-word passphrase o nag-aalok ng bayad na KYC.",
          ],
        },
      ],
    },
    {
      id: "datalab",
      shortLabel: "DataLab",
      badge: "Haligi 6",
      title: "DataLab at Ecosystem Analytics",
      subtitle: "Malinaw na datos ukol sa utility ng network at paglago ng komunidad",
      summary:
        "Nagbibigay ang DataLab sa mga Pioneer, builder, at steward ng maayos na sukatan at pananaliksik sa ecosystem upang masuri ang totoong paggamit ng app, kalusugan ng transaksyon, at pangmatagalang utility sa Pi Network.",
      keyTakeaways: [
        "Subaybayan ang totoong utility sa halip na haka-haka: aktibong app, settlement ng merchant, at beripikadong pakikilahok.",
        "Ginagamit ng mga builder at steward ang analytics upang pagbutihin ang onboarding at patas na dispute resolution.",
        "Isama ang kaalaman mula sa DataLab sa MESH governance upang nakabatay sa ebidensya ang mga panukala.",
      ],
      sections: [
        {
          heading: "Paggamit ng DataLab sa MESH",
          items: [
            "Sukatin ang totoong aktibidad ng merchant, pagiging maaasahan ng escrow, at pagkumpleto ng onboarding.",
            "Gumamit ng malinaw na telemetry bago bumoto sa mga panukala ng pamamahala.",
            "Magbahagi ng malinaw at beripikadong aral sa mga bagong Pioneer sa ecosystem.",
          ],
        },
      ],
    },
  ],
  ui: {
    unlocks: "Bubuksan",
    readOnlyOverviewNote:
      "Read-only na buod sa Mainnet. Ang aktwal na pagkumpleto ng module, Test-Pi swap, at pag-angat ng antas ay ginagawa sa Academy Sandbox.",
    runHandsOnLab: "Buksan ang Hands-On Lab sa Academy Sandbox",
    completedReviewStep: "Tapos na — Balikan ang Hakbang",
    goToCurrentStep: "Pumunta sa Kasalukuyang Hakbang",
    signInToStartStep: "Mag-Sign In upang Simulan",
    savingProgress: "Sine-save ang Progreso...",
    completeLevelUp: "Kumpletuhin at Mag-Level Up",
    startStep: "Simulan ang Hakbang",
    fullStepGuide: "Buong Gabay ng Hakbang",
    practiceTool: "Pagsasanay",
    allFourSteps: "Lahat ng 4 Hakbang sa Academy",
    allStepsCleared: "Tapos na Lahat ng Hakbang",
    startHere: "Magsimula Rito",
    readFullKycLesson: "Basahin ang Buong Aralin sa KYC at Mainnet Migration",
    piCurriculumEyebrow: "Kurikulum ng Pi Network",
    piCurriculumHeading: "Mga Pangunahing Haligi at Kahandaan sa Mainnet",
    piCurriculumSubheading:
      "Tuklasin ang Mining, Security Circles, KYC at Mainnet Migration, Pi Node, Fireside, at DataLab.",
    lessonsLabel: "Aralin",
    priorityTrack: "Prayoridad",
    balanceCompHeading: "Off-Chain Mining vs. Na-migrate na Mainnet Wallet",
    kycPathwaysHeading: "Standard KYC vs. Fast Track KYC",
    bestFor: "Pinakamainam para sa",
    kycStatusHeading: "Pag-unawa sa Iyong KYC Status",
    nextStep: "Susunod na hakbang",
    mainnetChecklistHeading: "Mahahalagang Hakbang sa Mainnet Checklist",
    keyTakeaways: "Mga Pangunahing Aral",
    simulatorsTitle: "Community Simulators Lab",
    simulatorsBadge: "Opsyonal · Read-Only",
    simulatorsBody:
      "Subukan ang mga preset ng tokenomics, Pi-Compute Basket, at parameter ng DAO proposal nang lokal nang hindi binabago ang live na balanse. Hindi kailangan para matapos ang Academy.",
    openSimulators: "Buksan ang Community Simulators Lab",
    supportTitle: "Suporta ng Komunidad at Libreng Gabay",
    supportBadge: "Bukás sa Lahat",
    supportBody:
      "Nananatiling libre ang lahat ng gabay sa pagkatuto para sa bawat Pioneer. Awtomatikong nase-save ang progreso at tumataas ang antas mo kapag natapos ang mga hakbang.",
    gettingStartedBadge: "Lvl 1 · Nagsisimula",
  },
};
