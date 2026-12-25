// Location: lib/i18n/curriculum/es.ts
import type { LocalizedAcademyCurriculumPack } from "./types";

export const ACADEMY_CURRICULUM_ES: LocalizedAcademyCurriculumPack = {
  phases: {
    MODULE_01: {
      code: "PASO 1",
      shortStepLabel: "Paso 1",
      title: "Seguridad e Inicio de Sesión",
      subtitle: "Protege tus claves y verifica tu cuenta",
      taskSummary:
        "Inicia sesión con Pi, confirma la lista de seguridad y completa tu verificación inicial para activar tu cuenta.",
      unlocksTierLabel: "Miembro",
      unlocksBenefit:
        "Desbloquea el nivel Miembro, ventas en el mercado y acciones seguras en escrow.",
      lockRequirement: "Inicia sesión con Pi para comenzar el Paso 1.",
      practiceLabel: "Cuestionario de Práctica",
    },
    MODULE_02: {
      code: "PASO 2",
      shortStepLabel: "Paso 2",
      title: "Reglas Comunitarias y Swaps",
      subtitle: "Cómo funcionan las votaciones y swaps de mBZR",
      taskSummary:
        "Revisa las 5 cámaras de votación comunitaria y completa un swap de ida y vuelta 1 Test-Pi → 1,000 mBZR → 1 Test-Pi para desbloquear acceso Builder.",
      unlocksTierLabel: "Constructor",
      unlocksBenefit:
        "Desbloquea acceso Constructor, pools de staking en Pi y propuestas comunitarias.",
      lockRequirement: "Completa el Paso 1 (Seguridad e Inicio de Sesión) para desbloquear.",
      practiceLabel: "Mesa de Swap mBZR",
    },
    MODULE_03: {
      code: "PASO 3",
      shortStepLabel: "Paso 3",
      title: "Escrow Seguro y Disputas",
      subtitle: "Comercio protegido y revisión justa de disputas",
      taskSummary:
        "Aprende cómo el escrow de 48 horas protege a compradores y vendedores, y cómo los consejeros confiables resuelven disputas con equidad.",
      unlocksTierLabel: "Gestor de Red",
      unlocksBenefit:
        "Desbloquea acceso Gestor de Red, diagnósticos de nodo y herramientas de validador.",
      lockRequirement: "Completa el Paso 2 (Reglas Comunitarias y Swaps) para desbloquear.",
      practiceLabel: "Bóveda Escrow",
    },
    MODULE_04: {
      code: "PASO 4",
      shortStepLabel: "Paso 4",
      title: "Nodo y Recompensas",
      subtitle: "Mantén tu nodo en línea y gana recompensas",
      taskSummary:
        "Supervisa un 90%+ de actividad del nodo, comprende el reparto de recompensas y califica para el rol de Consejero Fundador.",
      unlocksTierLabel: "Consejero Fundador",
      unlocksBenefit:
        "Te califica para revisión de Consejeros Fundadores, liquidaciones de época y gobernanza superior.",
      lockRequirement: "Completa el Paso 3 (Escrow Seguro y Disputas) para desbloquear.",
      practiceLabel: "Monitor de Nodo",
    },
  },
  stepStatuses: {
    COMPLETED: "Completado",
    CURRENT: "Paso Actual",
    LOCKED: "Bloqueado",
  },
  roles: {
    UNSORTED_GUEST: "Nuevo Visitante",
    CADET_INITIATE: "Nuevo Pioneer",
    ECO_DEVELOPER: "Miembro Comunitario",
    DEFI_ARBITRAGEUR: "Constructor Comunitario",
    MESH_VALIDATOR: "Gestor de Red",
    GENESIS_ELDER: "Consejero Fundador",
    ARCHITECT: "Consejo Fundador",
    MERCHANT: "Vendedor y Constructor",
    NODE_OPERATOR: "Operador de Nodo",
    COMMUNITY_MANAGER: "Guía Comunitario",
    SECURITY_CIRCLE_LEAD: "Líder de Seguridad",
    NONE: "Comenzando",
  },
  chambers: {
    CITIZEN: "Grupo Comunitario",
    MERCHANT: "Grupo de Vendedores y Constructores",
    SERVICE_PROVIDER: "Grupo de Operadores de Nodo",
    GENESIS: "Grupo Fundador",
    FOUNDER: "Consejo Fundador",
  },
  sortingStatuses: {
    UNSORTED: "Sin Comenzar",
    SORTED: "Activo",
    QUARANTINED: "Cuenta Pausada",
  },
  fallbackRole: "Pioneer Comunitario",
  fallbackChamber: "Grupo Comunitario",
  fallbackSortingStatus: "Comenzando",
  gateGuidance: {
    quarantined: {
      headline: "Tu cuenta está pausada para una verificación de seguridad.",
      nextAction: "Resuelve el aviso de tu cuenta antes de subir de nivel.",
    },
    unauthenticated: {
      headline: "Explora los 4 pasos en cualquier momento. Inicia sesión con Pi para guardar tu avance.",
      nextAction: "Inicia sesión para empezar el Paso 1 (Seguridad e Inicio de Sesión) y desbloquear Miembro.",
    },
    step0: {
      headline: "Comienza el Paso 1 para activar tu cuenta Pioneer.",
      nextAction: "Termina Seguridad e Inicio de Sesión para alcanzar el nivel Miembro.",
    },
    step1: {
      headline: "¡Paso 1 superado! Estás listo para Reglas Comunitarias y Swaps.",
      nextAction: "Completa el Paso 2 para desbloquear acceso Constructor y pools de staking.",
    },
    step2: {
      headline: "¡A mitad de camino! Aprende cómo el escrow y las disputas protegen cada venta.",
      nextAction: "Completa el Paso 3 para desbloquear herramientas de Gestor de Red.",
    },
    step3: {
      headline: "¡Solo falta un paso! Aprende sobre salud del nodo y recompensas.",
      nextAction: "Completa el Paso 4 para graduarte de la Academia y calificar para Consejero Fundador.",
    },
    elderReadyUptimeOk: {
      headline: "¡Los 4 pasos de la Academia completados! Cumples los estándares de Consejero Fundador.",
      nextAction: "Mantén tu nodo en línea y participa en las votaciones comunitarias cuando quieras.",
    },
    elderReadyNeedUptime: {
      headline: "¡Los 4 pasos de la Academia completados! Cumples los estándares de Consejero Fundador.",
      nextAction: "Mantén la actividad del nodo en 90% o más para conservar todo tu poder de voto.",
    },
    allDoneNeedMetrics: {
      headline: "¡Los 4 pasos de la Academia completados!",
      nextAction: "Alcanza 85+ de Confianza, 50+ Pi en stake y 90%+ de actividad para calificar como Consejero Fundador.",
    },
  },
  newPioneerModule: {
    id: "NEW_AND_NON_PIONEER",
    badge: "Módulo para Nuevos y No-Pioneers",
    title: "Comienza Aquí: Fundamentos de Pi Network y MESH",
    subtitle: "Guía clara para nuevos visitantes y Pioneers recientes",
    intro:
      "¿Nuevo en Pi Network o visitando Bazaar MESH por primera vez? Aprende cómo funciona la minería móvil, cómo los Círculos de Seguridad construyen confianza y cómo KYC y la Migración a Mainnet convierten tu saldo en Pi real en cadena.",
    kycMigrationSummary: {
      title: "KYC y Migración a Mainnet de un Vistazo",
      summary:
        "Tu saldo en la app móvil de Pi se registra fuera de cadena hasta que verificas tu identidad y completas la Lista de Mainnet. Solo el Pi migrado a tu Pi Wallet autocustodiada puede usarse en Mainnet.",
      highlights: [
        "Saldo móvil fuera de cadena vs. saldo migrado en Mainnet: el Pi minado permanece en la app hasta que KYC sea aprobado y la migración mueva el saldo transferible a la blockchain.",
        "Dos vías oficiales de KYC: KYC Estándar (app KYC en Pi Browser) para migración completa, o Fast Track KYC (app Pi Wallet) para activación temprana de billetera Mainnet.",
        "Conoce los tres estados de KYC: Revisión en curso, Aprobación provisional (completa las verificaciones de vida pronto) y KYC aprobado.",
        "Completa la Lista de Mainnet: crea tu Pi Wallet, guarda tu frase de 24 palabras sin conexión, confirma tu dirección, fija el bloqueo y términos, completa 2FA y espera el periodo pendiente de 14 días.",
      ],
      antiScamNote:
        "Nunca compartas tu frase de 24 palabras con nadie ni pagues a terceros para acelerar KYC o la migración a Mainnet.",
    },
    onboardingSteps: [
      {
        id: "install-and-mine",
        tag: "1 · Empezar a Minar",
        title: "Descarga Pi App y Pi Browser",
        summary:
          "Instala la app oficial de Pi Network y Pi Browser, crea tu cuenta con tu nombre legal real (coincidente con tu ID para KYC) y pulsa una vez cada 24 horas para minar.",
      },
      {
        id: "build-security-circle",
        tag: "2 · Crear Confianza",
        title: "Añade 3–5 Personas de Confianza a tu Círculo de Seguridad",
        summary:
          "Añade solo personas reales que conozcas. Tu Círculo de Seguridad asegura el grafo de consenso, aumenta tu tasa de minería y desbloquea Pi de bonificación cuando aprueben KYC.",
      },
      {
        id: "complete-kyc-migration",
        tag: "3 · KYC y Mainnet",
        title: "Aprueba KYC y Completa la Lista de Mainnet",
        summary:
          "Usa KYC Estándar en Pi Browser (o Fast Track KYC en Pi Wallet), resguarda tu frase de 24 palabras sin conexión, activa 2FA y migra tu Pi transferible a Mainnet.",
      },
      {
        id: "explore-ecosystem",
        tag: "4 · Utilidad del Ecosistema",
        title: "Usa Pi Node, Fireside, DataLab y Bazaar MESH",
        summary:
          "Participa en utilidad real en Fireside Forum, DataLab, nodos Pi de escritorio y los pasos de la Academia Bazaar MESH para ganar confianza y roles comunitarios.",
      },
    ],
  },
  curriculumLessons: [
    {
      id: "mining",
      shortLabel: "Minería",
      badge: "Pilar Central 1",
      title: "Minería Móvil y Multiplicadores",
      subtitle: "Participación diaria ligera y distribución meritocrática de Pi",
      summary:
        "Pi Network distribuye Pi mediante sesiones diarias de 24 horas en el teléfono sin agotar batería ni requerir hardware especial. Tu tasa efectiva combina la tasa base mensual con bonos de utilidad, Círculo de Seguridad, bloqueo y nodo.",
      keyTakeaways: [
        "Pulsa una vez cada 24 horas en la app oficial de Pi para mantener activa tu sesión.",
        "La minería móvil acumula saldos fuera de cadena hasta que KYC y la Migración mueven el Pi transferible a Mainnet.",
        "La tasa base se ajusta conforme crece la red; la participación constante y la utilidad real fortalecen tus recompensas.",
      ],
      sections: [
        {
          heading: "Cómo se Estructuran las Recompensas",
          items: [
            "Tasa Base: Referencia global de la red ajustada periódicamente según la fórmula decreciente de emisión.",
            "Potenciadores: Fuerza del Círculo de Seguridad, compromiso de bloqueo en Mainnet, uso de apps en Pi Browser y actividad de Pi Node.",
            "Transferible vs. No Verificado: Tu Pi minado pasa a transferible tras aprobar KYC; los bonos de referidos y círculo se desbloquean cuando ellos también aprueben KYC.",
          ],
        },
      ],
    },
    {
      id: "security-circles",
      shortLabel: "Círculos Seguridad",
      badge: "Pilar Central 2",
      title: "Círculos de Seguridad y Grafo de Confianza",
      subtitle: "Cómo 3–5 conexiones reales aseguran el consenso",
      summary:
        "Un Círculo de Seguridad reúne de 3 a 5 Pioneers de confianza que conoces personalmente. Millones de círculos superpuestos forman el grafo global de confianza de Pi para distinguir personas reales de bots.",
      keyTakeaways: [
        "Añade de 3 a 5 personas reales que conozcas; llegar a 5 miembros activos maximiza tu bonificación.",
        "Los Círculos de Seguridad alimentan el grafo del Protocolo de Consenso Stellar (SCP).",
        "Añadir desconocidos o cuentas falsas pone en riesgo el Pi de bonificación si nunca completan KYC.",
      ],
      sections: [
        {
          heading: "Buenas Prácticas para un Círculo Saludable",
          items: [
            "Verifica que cada persona en tu círculo sea real y mantenga activa su cuenta.",
            "Ayuda a los miembros de tu círculo a completar KYC y la Lista de Mainnet para liberar los bonos compartidos.",
            "Revisa tu círculo periódicamente y reemplaza cuentas inactivas por contactos de confianza.",
          ],
        },
      ],
    },
    {
      id: "kyc-mainnet-migration",
      shortLabel: "KYC y Mainnet",
      badge: "Hito Esencial",
      title: "KYC y Migración a Mainnet",
      subtitle: "Cómo la verificación y la Lista de Mainnet llevan tu Pi a la billetera en cadena",
      summary:
        "KYC confirma una persona real por cuenta, mientras que la Migración a Mainnet transfiere tu Pi verificado y transferible a la blockchain viva de Pi Mainnet dentro de tu Pi Wallet autocustodiada.",
      featured: true,
      keyTakeaways: [
        "Los saldos de minería móvil están fuera de cadena; solo los saldos migrados en tu billetera Mainnet existen en la blockchain.",
        "KYC Estándar funciona en la app KYC de Pi Browser; Fast Track KYC activa tu billetera Mainnet temprano en Pi Wallet.",
        "Conoce tu estado: Revisión en curso, Aprobación provisional (requiere controles de vida) o KYC aprobado.",
        "Cada paso de la Lista de Mainnet—frase de 24 palabras sin conexión, 2FA y espera de 14 días—protege tu Pi migrado.",
      ],
      balanceComparison: {
        offChainTitle: "Saldo de Minería Móvil (Fuera de Cadena)",
        offChainPoints: [
          "Registrado dentro de la app móvil mientras minas cada día (Saldo No Verificado + Saldo Transferible).",
          "No puede gastarse en apps Mainnet ni enviarse en cadena hasta aprobar KYC y migrar.",
          "Los bonos de referidos y Círculo de Seguridad siguen sin verificar hasta que esos miembros completen KYC.",
        ],
        mainnetTitle: "Saldo Migrado en Billetera Mainnet",
        mainnetPoints: [
          "Vive directamente en la blockchain de Pi Mainnet dentro de tu Pi Wallet no custodial en Pi Browser.",
          "Controlado exclusivamente por tu frase privada de 24 palabras (nadie puede recuperarla ni restablecerla).",
          "Disponible para pagos y apps en Mainnet tras el periodo pendiente de 14 días y cualquier bloqueo activo.",
        ],
      },
      kycPathways: [
        {
          name: "KYC Estándar",
          appLocation: "Pi Browser → App KYC",
          summary:
            "Verificación completa de identidad y prueba de vida enviada mediante la aplicación oficial Pi KYC en Pi Browser.",
          bestFor:
            "Migrar tu saldo transferible minado a Mainnet y desbloquear el estado Pioneer Mainnet completo.",
        },
        {
          name: "Fast Track KYC",
          appLocation: "Pi Browser → App Pi Wallet",
          summary:
            "Vía ágil dentro de la app oficial Pi Wallet que permite activar la billetera Mainnet temprano sin esperar toda la elegibilidad móvil.",
          bestFor:
            "Pioneers nuevos o no migrados que desean activar su billetera Mainnet pronto para usar aplicaciones reales.",
        },
      ],
      kycStatuses: [
        {
          status: "Revisión en curso",
          tone: "amber",
          meaning:
            "Tu documento y prueba de vida están siendo evaluados por sistemas automáticos y validadores humanos.",
          nextStep:
            "Consulta el estado en la app oficial Pi KYC—no crees cuentas duplicadas ni pagues a nadie por acelerar.",
        },
        {
          status: "Aprobación provisional",
          tone: "cyan",
          meaning:
            "Las verificaciones iniciales pasaron, pero tu cuenta requiere controles adicionales de prueba de vida antes del cierre final.",
          nextStep:
            "Atiende los avisos de prueba de vida en la app Pi con buena iluminación para pasar a aprobación completa.",
        },
        {
          status: "KYC aprobado",
          tone: "emerald",
          meaning:
            "Tu verificación de identidad está totalmente aprobada, superando el requisito para la Migración a Mainnet.",
          nextStep:
            "Confirma que el resto de la Lista de Mainnet esté en verde para que tu saldo entre en la cola de migración.",
        },
      ],
      mainnetChecklist: [
        "Crea tu Pi Wallet oficial dentro de Pi Browser.",
        "Anota tu frase de 24 palabras sin conexión en papel o soporte físico duradero—nunca en notas en la nube, capturas ni chats.",
        "Confirma tu dirección pública de Pi Wallet en la Lista de Mainnet para recibir tu Pi en la billetera correcta.",
        "Revisa y confirma tu configuración de Bloqueo (porcentaje y duración)—tras migrar, el plazo no puede acortarse.",
        "Lee y firma el Reconocimiento de Tokens / Términos antes de la migración.",
        "Completa la verificación 2FA (correo confiable de billetera) cuando se solicite para proteger tu migración.",
        "Espera el periodo pendiente de 14 días tras la migración antes de mover los fondos desbloqueados a Saldo Disponible.",
      ],
      antiScamWarning: {
        title: "Advertencia Estricta Antiestafas — Protege tu Billetera e Identidad",
        points: [
          "NUNCA compartas tu frase de 24 palabras con nadie, aunque afirme ser del Pi Core Team, soporte de MESH o validador KYC. Quien la tenga podrá robar tu Pi permanentemente.",
          "NUNCA pagues a terceros ni sitios no oficiales para aprobar KYC o acelerar la migración. El proceso oficial ocurre únicamente dentro de Pi App y Pi Browser.",
        ],
      },
    },
    {
      id: "pi-node",
      shortLabel: "Nodo Pi",
      badge: "Pilar Central 4",
      title: "Pi Node y Consenso del Ledger",
      subtitle: "Software de escritorio que verifica transacciones y fortalece la descentralización",
      summary:
        "Pi Node se ejecuta en computadoras de escritorio con Docker para validar el estado de la blockchain y participar en quórums del Protocolo de Consenso Stellar, manteniendo la red resistente.",
      keyTakeaways: [
        "Cualquier persona con una PC confiable e internet estable puede ejecutar Pi Node.",
        "Una actividad constante y puertos correctamente configurados mejoran la fiabilidad y bonificación del nodo.",
        "En la Academia Bazaar MESH, el Paso 4 exige 90%+ de actividad para Gestor de Red y Consejero Fundador.",
      ],
      sections: [
        {
          heading: "Esenciales de Preparación del Nodo",
          items: [
            "Mantén actualizados Docker y la app oficial de Pi Node para una sincronización saludable.",
            "Conserva actividad estable y redirección de puertos limpia si participas en consenso.",
            "Combina la operación del nodo con alta seguridad en tu billetera y estado Mainnet verificado.",
          ],
        },
      ],
    },
    {
      id: "fireside",
      shortLabel: "Fireside",
      badge: "Pilar Central 5",
      title: "Foro Fireside",
      subtitle: "Publicación social Web3 con moderación curada por tokens",
      summary:
        "Fireside Forum es la plataforma social Web3 nativa dentro de Pi Browser. Los Pioneers usan tokens Fire para impulsar publicaciones valiosas, destacar canales útiles y frenar el spam.",
      keyTakeaways: [
        "Accede a Fireside directamente desde Pi Browser con tu identidad Pioneer.",
        "La curación con tokens recompensa aportes constructivos, historias comunitarias y guías educativas.",
        "Fireside demuestra utilidad real de Pi alineando atención y participación responsable.",
      ],
      sections: [
        {
          heading: "Cómo Participar Constructivamente",
          items: [
            "Comparte avances comunitarios verificados, comercios y guías educativas útiles.",
            "Usa tokens Fire con criterio para elevar debates de calidad y reducir estafas o desinformación.",
            "Desconfía de mensajes o comentarios que pidan tu frase de 24 palabras u ofrezcan KYC de pago.",
          ],
        },
      ],
    },
    {
      id: "datalab",
      shortLabel: "DataLab",
      badge: "Pilar Central 6",
      title: "DataLab y Analítica del Ecosistema",
      subtitle: "Visibilidad basada en datos sobre utilidad de red y crecimiento comunitario",
      summary:
        "DataLab ofrece a Pioneers, constructores y gestores métricas estructuradas e investigación del ecosistema para evaluar adopción real, salud transaccional y utilidad sostenible en Pi Network.",
      keyTakeaways: [
        "Evalúa indicadores reales en lugar de especulación: apps activas, pagos a comercios y participación verificada.",
        "Constructores y gestores usan estas métricas para mejorar la incorporación y la equidad en disputas.",
        "Combina DataLab con la gobernanza MESH para fundamentar propuestas con evidencia.",
      ],
      sections: [
        {
          heading: "Aplicando DataLab en MESH",
          items: [
            "Mide actividad comercial real, fiabilidad de escrow y tasas de finalización de la Academia.",
            "Usa telemetría transparente para validar la salud de la red antes de votar propuestas.",
            "Comparte aprendizajes claros y verificados con los nuevos Pioneers del ecosistema.",
          ],
        },
      ],
    },
  ],
  ui: {
    unlocks: "Desbloquea",
    readOnlyOverviewNote:
      "Resumen de solo lectura en Mainnet. Los módulos interactivos, swaps de Test-Pi y ascensos se ejecutan en el Sandbox Academy.",
    runHandsOnLab: "Abrir Práctica en Sandbox Academy",
    completedReviewStep: "Completado — Revisar Paso",
    goToCurrentStep: "Ir al Paso Actual",
    signInToStartStep: "Inicia Sesión para Empezar",
    savingProgress: "Guardando Progreso...",
    completeLevelUp: "Completar y Subir de Nivel",
    startStep: "Comenzar Paso",
    fullStepGuide: "Guía Completa del Paso",
    practiceTool: "Práctica",
    allFourSteps: "Los 4 Pasos de la Academia",
    allStepsCleared: "Todos los Pasos Completados",
    startHere: "Empieza Aquí",
    readFullKycLesson: "Leer Lección Completa de KYC y Migración a Mainnet",
    piCurriculumEyebrow: "Currículo de Pi Network",
    piCurriculumHeading: "Pilares del Ecosistema y Preparación Mainnet",
    piCurriculumSubheading:
      "Explora Minería, Círculos de Seguridad, KYC y Migración, Pi Node, Fireside y DataLab.",
    lessonsLabel: "Lecciones",
    priorityTrack: "Prioritario",
    balanceCompHeading: "Minería Fuera de Cadena vs. Billetera Mainnet",
    kycPathwaysHeading: "KYC Estándar vs. Fast Track KYC",
    bestFor: "Ideal para",
    kycStatusHeading: "Entendiendo tu Estado de KYC",
    nextStep: "Siguiente paso",
    mainnetChecklistHeading: "Esenciales de la Lista de Mainnet",
    keyTakeaways: "Puntos Clave",
    simulatorsTitle: "Laboratorio de Simuladores Comunitarios",
    simulatorsBadge: "Opcional · Solo Lectura",
    simulatorsBody:
      "Prueba ajustes de tokenomics, la cesta Pi-Compute y parámetros de propuestas DAO localmente sin alterar saldos reales. No es obligatorio para completar la Academia.",
    openSimulators: "Abrir Laboratorio de Simuladores",
    supportTitle: "Soporte Comunitario y Guías Abiertas",
    supportBadge: "Acceso Libre",
    supportBody:
      "Todas las guías de aprendizaje son gratuitas para cada Pioneer. Completar pasos guarda tu progreso y sube tu nivel automáticamente.",
    gettingStartedBadge: "Nvl 1 · Comenzando",
  },
};
