// Location: lib/i18n/curriculum/zh.ts
import type { LocalizedAcademyCurriculumPack } from "./types";

export const ACADEMY_CURRICULUM_ZH: LocalizedAcademyCurriculumPack = {
  phases: {
    MODULE_01: {
      code: "第 1 步",
      shortStepLabel: "第 1 步",
      title: "安全与登录验证",
      subtitle: "保护您的密钥并验证账户",
      taskSummary:
        "使用 Pi 登录，确认安全核对清单，并完成初始验证以激活您的账户。",
      unlocksTierLabel: "成员",
      unlocksBenefit: "解锁成员等级、市场卖家发布权限以及安全托管操作。",
      lockRequirement: "请先使用 Pi 登录以开始第 1 步。",
      practiceLabel: "安全练习测验",
    },
    MODULE_02: {
      code: "第 2 步",
      shortStepLabel: "第 2 步",
      title: "社区规则与兑换",
      subtitle: "了解议院投票与 mBZR 兑换机制",
      taskSummary:
        "熟悉 5 个社区投票议院，然后完成一次 1 Test-Pi → 1,000 mBZR → 1 Test-Pi 往返兑换演练，解锁建设者权限。",
      unlocksTierLabel: "建设者",
      unlocksBenefit: "解锁建设者权限、Pi 质押池与社区治理提案权限。",
      lockRequirement: "请先完成第 1 步（安全与登录验证）以解锁。",
      practiceLabel: "mBZR 兑换台",
    },
    MODULE_03: {
      code: "第 3 步",
      shortStepLabel: "第 3 步",
      title: "安全托管与争议仲裁",
      subtitle: "受保护交易与公正争议复核",
      taskSummary:
        "学习 48 小时托管如何保护买卖双方，以及可信仲裁员如何公正裁决争议。",
      unlocksTierLabel: "网络管理员",
      unlocksBenefit: "解锁网络管理员权限、节点巡检与验证器工具。",
      lockRequirement: "请先完成第 2 步（社区规则与兑换）以解锁。",
      practiceLabel: "托管金库",
    },
    MODULE_04: {
      code: "第 4 步",
      shortStepLabel: "第 4 步",
      title: "节点与激励分配",
      subtitle: "保持节点在线并获取社区激励",
      taskSummary:
        "跟踪 90%+ 节点在线率，理解社区收益分配机制，并满足创始长老治理资格。",
      unlocksTierLabel: "创始长老",
      unlocksBenefit: "具备创始长老仲裁评审、周期结算与最高级别治理资格。",
      lockRequirement: "请先完成第 3 步（安全托管与争议仲裁）以解锁。",
      practiceLabel: "节点监控",
    },
  },
  stepStatuses: {
    COMPLETED: "已完成",
    CURRENT: "当前步骤",
    LOCKED: "未解锁",
  },
  roles: {
    UNSORTED_GUEST: "新访客",
    CADET_INITIATE: "新先锋",
    ECO_DEVELOPER: "社区成员",
    DEFI_ARBITRAGEUR: "社区建设者",
    MESH_VALIDATOR: "网络管理员",
    GENESIS_ELDER: "创始长老",
    ARCHITECT: "创始议会",
    MERCHANT: "卖家与建设者",
    NODE_OPERATOR: "节点运营者",
    COMMUNITY_MANAGER: "社区向导",
    SECURITY_CIRCLE_LEAD: "安全负责人",
    NONE: "入门阶段",
  },
  chambers: {
    CITIZEN: "社区议院",
    MERCHANT: "商户与建设者议院",
    SERVICE_PROVIDER: "节点运营者议院",
    GENESIS: "创始议院",
    FOUNDER: "创始委员会",
  },
  sortingStatuses: {
    UNSORTED: "尚未开始",
    SORTED: "活跃",
    QUARANTINED: "账户已暂停",
  },
  fallbackRole: "社区先锋",
  fallbackChamber: "社区议院",
  fallbackSortingStatus: "入门阶段",
  gateGuidance: {
    quarantined: {
      headline: "您的账户因安全复核已暂时暂停。",
      nextAction: "请先处理账户安全提示，再继续升级。",
    },
    unauthenticated: {
      headline: "随时浏览全部 4 个步骤；使用 Pi 登录即可保存进度。",
      nextAction: "登录并开始第 1 步（安全与登录验证）以解锁成员等级。",
    },
    step0: {
      headline: "开始第 1 步以激活您的先锋账户。",
      nextAction: "完成安全与登录验证即可升级至成员等级。",
    },
    step1: {
      headline: "第 1 步已通过！现在可以进入社区规则与兑换。",
      nextAction: "完成第 2 步即可解锁建设者权限与 Pi 质押池。",
    },
    step2: {
      headline: "进度过半！学习托管与争议仲裁如何保障交易安全。",
      nextAction: "完成第 3 步即可解锁网络管理员工具。",
    },
    step3: {
      headline: "还差最后一步！了解节点健康度与社区激励。",
      nextAction: "完成第 4 步即可毕业并具备创始长老资格。",
    },
    elderReadyUptimeOk: {
      headline: "全部 4 步学院课程已完成！您已达到创始长老标准。",
      nextAction: "保持节点稳定在线，随时参与社区投票。",
    },
    elderReadyNeedUptime: {
      headline: "全部 4 步学院课程已完成！您已达到创始长老标准。",
      nextAction: "请保持 90% 及以上的节点在线率以维持完整投票权重。",
    },
    allDoneNeedMetrics: {
      headline: "全部 4 步学院课程已完成！",
      nextAction: "累计 85+ 信任分、50+ Pi 质押量及 90%+ 在线率即可晋升创始长老。",
    },
  },
  newPioneerModule: {
    id: "NEW_AND_NON_PIONEER",
    badge: "新手与非先锋入门模块",
    title: "从这里开始：Pi Network 与 MESH 基础",
    subtitle: "面向首次访客与新先锋的通俗入门指南",
    intro:
      "刚接触 Pi Network 或首次来到 Bazaar MESH？了解手机挖矿如何运作、安全圈如何建立真实信任，以及 KYC 与主网迁移如何将应用内余额转化为链上真实主网 Pi。",
    kycMigrationSummary: {
      title: "KYC 与主网迁移一览",
      summary:
        "在完成身份认证与主网核对清单之前，您的 Pi 手机端余额属于链下记录。只有迁移至您自托管 Pi 钱包的余额才能在主网使用。",
      highlights: [
        "链下手机挖矿余额 vs. 已迁移主网钱包余额：挖出的 Pi 留在应用内，直至 KYC 通过且主网迁移将可转移余额上链。",
        "两条官方 KYC 通道：标准 KYC（Pi 浏览器 KYC 应用）用于完整余额迁移；快速通道 KYC（Pi 钱包应用）用于提前激活主网钱包。",
        "关注三种 KYC 状态：审核中、暂定通过（需及时完成后续活体复核）以及 KYC 已通过。",
        "完成主网核对清单：创建 Pi 钱包、离线抄写 24 个助记词、确认钱包地址、设定锁仓与条款、完成 2FA，并等待迁移后 14 天待定周期。",
      ],
      antiScamNote:
        "切勿向任何人透露您的 24 位助记词，也切勿向第三方付费加速 KYC 或主网迁移。",
    },
    onboardingSteps: [
      {
        id: "install-and-mine",
        tag: "1 · 开始挖矿",
        title: "下载 Pi 应用与 Pi 浏览器",
        summary:
          "安装官方 Pi Network 应用与 Pi 浏览器，使用与身份证件一致的真实合法姓名注册先锋账户，每 24 小时点击一次即可参与挖矿。",
      },
      {
        id: "build-security-circle",
        tag: "2 · 建立信任",
        title: "向安全圈添加 3–5 位可信亲友",
        summary:
          "仅添加现实中认识且信任的人。安全圈不仅强化网络共识图谱、提升挖矿速率，还会在成员通过 KYC 后解锁额外 Pi 奖励。",
      },
      {
        id: "complete-kyc-migration",
        tag: "3 · KYC 与主网",
        title: "通过 KYC 并完成主网核对清单",
        summary:
          "在 Pi 浏览器 KYC 应用完成标准 KYC（或在 Pi 钱包完成快速 KYC），离线备份 24 位助记词，完成 2FA 并将可转移 Pi 迁移至主网。",
      },
      {
        id: "explore-ecosystem",
        tag: "4 · 生态实用场景",
        title: "体验 Pi Node、Fireside、DataLab 与 Bazaar MESH",
        summary:
          "通过 Fireside 论坛、DataLab 数据洞察、桌面 Pi 节点以及 Bazaar MESH 学院步骤参与真实生态应用，赢取社区信任与治理角色。",
      },
    ],
  },
  curriculumLessons: [
    {
      id: "mining",
      shortLabel: "手机挖矿",
      badge: "核心支柱 1",
      title: "手机挖矿与速率加成",
      subtitle: "低能耗每日参与与按贡献分配 Pi",
      summary:
        "Pi Network 通过每 24 小时一次的手机会话分发 Pi，不耗电也无需专业矿机。您的实际速率由月度基础速率与生态使用、安全圈、锁仓及节点奖励共同组成。",
      keyTakeaways: [
        "每 24 小时在官方 Pi 应用点击一次，即可保持挖矿会话活跃。",
        "手机挖矿累计的是链下余额，须通过 KYC 与主网迁移才可上链。",
        "基础速率随网络壮大动态调整，持续参与和真实生态使用可增强回报。",
      ],
      sections: [
        {
          heading: "挖矿奖励构成方式",
          items: [
            "基础速率：全网统一基准，按 Pi 递减发行模型定期调整。",
            "加成项：安全圈完整度、主网锁仓承诺、Pi 浏览器应用使用及 Pi 节点在线率。",
            "可转移 vs. 未验证：个人挖出部分在通过 KYC 后转为可转移；推荐与安全圈奖励在对应成员通过 KYC 后解锁。",
          ],
        },
      ],
    },
    {
      id: "security-circles",
      shortLabel: "安全圈",
      badge: "核心支柱 2",
      title: "安全圈与信任图谱",
      subtitle: "3–5 个真实关系如何守护共识安全",
      summary:
        "安全圈由 3 到 5 位您亲自认识并信任的先锋组成。数百万个相互交织的安全圈共同构成 Pi 全球信任图谱，帮助网络区分真实用户与机器人。",
      keyTakeaways: [
        "添加 3 至 5 位现实中相识的真实用户——凑满 5 位活跃成员可获最高安全圈加成。",
        "安全圈为恒星共识协议（SCP）提供底层信任图谱，保护账本安全。",
        "添加陌生人或虚假账号可能导致对应奖励因未通过 KYC 而无法解锁。",
      ],
      sections: [
        {
          heading: "维护健康安全圈的最佳实践",
          items: [
            "确认圈内每位成员均为活跃维护账户的真实个人。",
            "协助安全圈成员完成 KYC 与主网核对清单，使共享奖励转为可转移余额。",
            "定期检查安全圈，用可信伙伴替换长期不活跃或未验证的成员。",
          ],
        },
      ],
    },
    {
      id: "kyc-mainnet-migration",
      shortLabel: "KYC 与主网",
      badge: "核心里程碑",
      title: "KYC 与主网迁移",
      subtitle: "身份认证与主网核对清单如何将 Pi 从手机端转入链上钱包",
      summary:
        "KYC（实名认证）确保每个账户对应唯一真实自然人；主网迁移则将已验证的可转移 Pi 转入 Pi 主网区块链上的自托管 Pi 钱包。",
      featured: true,
      keyTakeaways: [
        "应用内手机挖矿余额属于链下记录——只有已迁移至主网钱包的余额位于 Pi 区块链上。",
        "标准 KYC 在 Pi 浏览器 KYC 应用进行；快速通道 KYC 可在 Pi 钱包应用提前激活主网钱包。",
        "了解状态含义：审核中、暂定通过（需配合后续活体检测）或 KYC 已通过。",
        "主网核对清单的每一步——包括离线保存 24 位助记词、2FA 与 14 天待定期——都在保护您的主网资产。",
      ],
      balanceComparison: {
        offChainTitle: "链下手机挖矿余额",
        offChainPoints: [
          "每日挖矿时在 Pi 手机应用中累计（包含未验证余额与可转移余额）。",
          "在通过 KYC 并完成迁移之前，无法直接在主网应用消费或链上转账。",
          "推荐与安全圈加成部分须待相关成员通过 KYC 后才可验证解锁。",
        ],
        mainnetTitle: "已迁移主网钱包余额",
        mainnetPoints: [
          "直接存在于 Pi 主网区块链上，由您在 Pi 浏览器中的非托管 Pi 钱包掌管。",
          "完全由您的 24 位私密助记词控制（任何中心机构均无法找回或重置）。",
          "在 14 天待定期及锁仓期结束后，即可用于主网交易与生态应用。",
        ],
      },
      kycPathways: [
        {
          name: "标准 KYC (Standard KYC)",
          appLocation: "Pi 浏览器 → KYC 应用",
          summary: "在 Pi 浏览器官方 KYC 应用中提交完整的证件与活体身份验证。",
          bestFor: "将手机端挖出的可转移余额完整迁移至主网，并获得完整主网先锋资格。",
        },
        {
          name: "快速通道 KYC (Fast Track KYC)",
          appLocation: "Pi 浏览器 → Pi 钱包应用",
          summary:
            "在官方 Pi 钱包应用内的精简验证通道，可在未满足完整挖矿周期前提前激活主网钱包。",
          bestFor: "希望尽早启用主网钱包并体验主网应用的新先锋或尚未迁移用户。",
        },
      ],
      kycStatuses: [
        {
          status: "审核中 (Review in progress)",
          tone: "amber",
          meaning: "您提交的证件与活体信息正在由自动化系统与人类 KYC 验证员审核。",
          nextStep: "请在官方 Pi 浏览器 KYC 应用中耐心查看进度，切勿重复建号或付费加急。",
        },
        {
          status: "暂定通过 (Tentative approval)",
          tone: "cyan",
          meaning: "初步 KYC 校验已通过，但在最终放行前还需完成额外的自动活体复核。",
          nextStep: "请留意 Pi 应用内的活体检测提示，并在光线充足环境下及时完成复核。",
        },
        {
          status: "KYC 已通过 (KYC passed)",
          tone: "emerald",
          meaning: "您的身份验证已完全通过，满足主网迁移的 KYC 门槛。",
          nextStep: "请确认主网核对清单其余步骤均为绿色，使可转移余额进入迁移队列。",
        },
      ],
      mainnetChecklist: [
        "在 Pi 浏览器中创建官方 Pi 钱包。",
        "将 24 位助记词离线抄写在纸张或耐用物理介质上——切勿存入云笔记、截图或聊天软件。",
        "在主网核对清单中确认您的 Pi 钱包公钥地址，确保迁移准确进入您掌管的钱包。",
        "审慎确认锁仓选项（比例与期限）——一旦迁移，锁仓时长不可缩短。",
        "在迁移执行前仔细阅读并签署代币确认协议 / 条款。",
        "按提示完成 2FA（可信邮箱钱包二次确认）以保护迁移钱包安全。",
        "等待迁移后 14 天待定期：主网迁移资金在链上待定 14 天后，解锁部分方可转入可用余额。",
      ],
      antiScamWarning: {
        title: "严格防诈骗警告 — 保护您的钱包与身份",
        points: [
          "切勿向任何人透露 24 位助记词——即便对方自称 Pi Core Team、MESH 学院客服或 KYC 验证员。掌握助记词即可永久盗走您的全部 Pi。",
          "切勿向任何中介或非官方网站付费购买 KYC 通过或加速迁移服务。官方 KYC 与迁移仅在官方 Pi 应用与 Pi 浏览器内进行。",
        ],
      },
    },
    {
      id: "pi-node",
      shortLabel: "Pi 节点",
      badge: "核心支柱 4",
      title: "Pi 节点与账本共识",
      subtitle: "验证交易并增强去中心化的桌面端软件",
      summary:
        "Pi 节点在桌面电脑上配合 Docker 运行，负责验证区块链状态并参与恒星共识协议法定人数切片，保障 Pi 账本去中心化与稳健运行。",
      keyTakeaways: [
        "任何拥有稳定桌面电脑和可靠网络的用户都可运行 Pi Node 软件。",
        "持续在线与正确开放端口可提升节点可靠性及节点奖励。",
        "在 Bazaar MESH 学院中，第 4 步跟踪 90%+ 在线率标准以认证网络管理员与创始长老。",
      ],
      sections: [
        {
          heading: "节点就绪要点",
          items: [
            "保持 Docker 与官方 Pi Node 桌面应用为最新版本，确保账本同步健康。",
            "参与共识节点时维持稳定在线并正确配置端口转发。",
            "在运行节点的同时做好个人钱包安全防护并保持已验证的主网状态。",
          ],
        },
      ],
    },
    {
      id: "fireside",
      shortLabel: "Fireside",
      badge: "核心支柱 5",
      title: "Fireside 论坛",
      subtitle: "基于代币策展治理的 Web3 社交平台",
      summary:
        "Fireside 论坛是 Pi 浏览器原生的 Web3 社交平台。先锋使用 Fire 代币打赏优质内容、助推高价值频道，并通过去中心化策展抑制垃圾信息。",
      keyTakeaways: [
        "使用您的先锋身份直接在 Pi 浏览器中进入 Fireside。",
        "代币策展机制激励建设性发帖、本地社区故事与教育指南。",
        "Fireside 将社区关注度与负责任参与绑定，展现 Pi 的真实应用价值。",
      ],
      sections: [
        {
          heading: "建设性参与方式",
          items: [
            "分享经核实的社区进展、商户展示与实用的教学指南。",
            "理性使用 Fire 代币推升高质量讨论，抵制诈骗与不实信息。",
            "切勿轻信索要 24 位助记词或兜售付费 KYC 的私信与评论。",
          ],
        },
      ],
    },
    {
      id: "datalab",
      shortLabel: "DataLab",
      badge: "核心支柱 6",
      title: "DataLab 与生态分析",
      subtitle: "以数据驱动洞察网络效用与社区增长",
      summary:
        "DataLab 为先锋、建设者与管理员提供结构化的生态指标与研究洞察，帮助客观评估真实应用采用率、交易健康度与 Pi 网络的可持续效用。",
      keyTakeaways: [
        "关注真实效用指标而非投机：活跃应用、商户结算与经验证参与。",
        "建设者与管理员借助生态数据优化新手引导、留存体验与争议公正性。",
        "将 DataLab 洞察与 MESH 治理结合，让社区提案建立在事实依据之上。",
      ],
      sections: [
        {
          heading: "在 MESH 中应用 DataLab 洞察",
          items: [
            "量化真实商户活动、托管履约可靠性与学院新手完成率。",
            "在治理投票前参考透明遥测数据验证网络健康状况。",
            "向新加入生态的先锋分享清晰、经过核查的教育要点。",
          ],
        },
      ],
    },
  ],
  ui: {
    unlocks: "解锁内容",
    readOnlyOverviewNote:
      "主网上为只读概览模式。互动模块完成、Test-Pi 兑换和等级晋升均在学院沙盒中执行。",
    runHandsOnLab: "前往学院沙盒运行实操实验",
    completedReviewStep: "已完成 — 回顾步骤",
    goToCurrentStep: "前往当前步骤",
    signInToStartStep: "登录以开始步骤",
    savingProgress: "正在保存进度...",
    completeLevelUp: "完成并升级",
    startStep: "开始此步骤",
    fullStepGuide: "完整步骤指南",
    practiceTool: "练习工具",
    allFourSteps: "全部 4 个学院步骤",
    allStepsCleared: "全部步骤已完成",
    startHere: "从这里开始",
    readFullKycLesson: "阅读完整的 KYC 与主网迁移课程",
    piCurriculumEyebrow: "Pi Network 课程体系",
    piCurriculumHeading: "核心生态支柱与主网就绪指南",
    piCurriculumSubheading:
      "深入探索手机挖矿、安全圈、KYC 与主网迁移、Pi 节点、Fireside 与 DataLab。",
    lessonsLabel: "节课程",
    priorityTrack: "优先必修",
    balanceCompHeading: "链下手机挖矿 vs. 已迁移主网钱包",
    kycPathwaysHeading: "标准 KYC vs. 快速通道 KYC",
    bestFor: "适用人群",
    kycStatusHeading: "读懂您的 KYC 状态",
    nextStep: "下一步",
    mainnetChecklistHeading: "主网核对清单要点",
    keyTakeaways: "核心要点",
    simulatorsTitle: "社区模拟器实验室",
    simulatorsBadge: "可选 · 只读",
    simulatorsBody:
      "在本地压力测试代币经济预设、Pi-Compute 篮子变化和 DAO 提案参数，不会改动真实余额。此项不计入学院毕业要求。",
    openSimulators: "打开社区模拟器实验室",
    supportTitle: "社区支持与开放指南",
    supportBadge: "免费开放",
    supportBody:
      "所有学习指南对每位先锋永久免费。完成步骤会自动保存进度并升级您的社区等级。",
    gettingStartedBadge: "Lvl 1 · 入门阶段",
  },
};
