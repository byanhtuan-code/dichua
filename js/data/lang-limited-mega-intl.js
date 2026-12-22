// P9-B translations for the limited Mega banner: the info block, its "Signature move" label and the one "Mega: ..." line.
// One file for all eleven languages, like js/data/c8-mega-locales.js: the per-language catalogs (lang-<code>.js) are
// pinned byte for byte by tests/license-check.cjs, so new approved strings for this feature live in their own sidecar
// next to js/data/lang-en-limited-mega.js. "Mega" and move names stay in Latin script, as everywhere else.
(() => {
  const rows = {
  es: {
    'limited.infoLead': '{0} en una partida', 'limited.infoMinute': 'Minuto de la partida',
    'limited.infoMinuteSolo': 'La Mega Evolución se desbloquea en este minuto',
    'limited.infoMinuteLine': 'Aquí se desbloquea la Mega Evolución; en cooperativo se abre en {0}',
    'limited.infoSkill': 'Movimiento característico',
    'limited.infoSkillLine': 'Esta forma aún no tiene movimiento característico en los datos del juego',
    'limited.infoMissing': 'no está en los datos del juego', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball persigue a su objetivo'
  },
  'pt-BR': {
    'limited.infoLead': '{0} em uma partida', 'limited.infoMinute': 'Minuto da partida',
    'limited.infoMinuteSolo': 'A Megaevolução fica disponível neste minuto',
    'limited.infoMinuteLine': 'Aqui a Megaevolução fica disponível; no cooperativo ela abre em {0}',
    'limited.infoSkill': 'Golpe característico',
    'limited.infoSkillLine': 'Esta forma ainda não tem golpe característico nos dados do jogo',
    'limited.infoMissing': 'não está nos dados do jogo', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball persegue o alvo'
  },
  ru: {
    'limited.infoLead': '{0} в забеге', 'limited.infoMinute': 'Минута забега',
    'limited.infoMinuteSolo': 'Mega-эволюция становится доступна на этой минуте',
    'limited.infoMinuteLine': 'Здесь открывается Mega-эволюция; в кооперативе — на {0}',
    'limited.infoSkill': 'Фирменный приём',
    'limited.infoSkillLine': 'У этой формы пока нет фирменного приёма в данных игры',
    'limited.infoMissing': 'нет в данных игры', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball наводится на цель'
  },
  fr: {
    'limited.infoLead': '{0} en partie', 'limited.infoMinute': 'Minute de la partie',
    'limited.infoMinuteSolo': 'La Méga-Évolution se débloque à cette minute',
    'limited.infoMinuteLine': 'La Méga-Évolution se débloque ici ; en coopération, à {0}',
    'limited.infoSkill': 'Attaque signature',
    'limited.infoSkillLine': "Cette forme n'a pas encore d'attaque signature dans les données du jeu",
    'limited.infoMissing': 'absent des données du jeu', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball poursuit sa cible'
  },
  de: {
    'limited.infoLead': '{0} im Lauf', 'limited.infoMinute': 'Spielminute',
    'limited.infoMinuteSolo': 'Die Mega-Entwicklung wird in dieser Minute verfügbar',
    'limited.infoMinuteLine': 'Hier wird die Mega-Entwicklung verfügbar; im Koop erst bei {0}',
    'limited.infoSkill': 'Signatur-Attacke',
    'limited.infoSkillLine': 'Für diese Form gibt es noch keine Signatur-Attacke in den Spieldaten',
    'limited.infoMissing': 'nicht in den Spieldaten', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball folgt dem Ziel'
  },
  zh: {
    'limited.infoLead': '{0} 在对局中', 'limited.infoMinute': '对局分钟',
    'limited.infoMinuteSolo': '本分钟解锁 Mega 进化',
    'limited.infoMinuteLine': '本分钟解锁 Mega 进化；合作模式在 {0} 解锁',
    'limited.infoSkill': '招牌招式',
    'limited.infoSkillLine': '该形态在游戏数据中还没有招牌招式',
    'limited.infoMissing': '游戏数据中没有', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball 会追踪目标'
  },
  'zh-Hant': {
    'limited.infoLead': '{0} 在對局中', 'limited.infoMinute': '對局分鐘',
    'limited.infoMinuteSolo': '本分鐘解鎖 Mega 進化',
    'limited.infoMinuteLine': '本分鐘解鎖 Mega 進化；合作模式在 {0} 解鎖',
    'limited.infoSkill': '招牌招式',
    'limited.infoSkillLine': '該形態在遊戲資料中還沒有招牌招式',
    'limited.infoMissing': '遊戲資料中沒有', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball 會追蹤目標'
  },
  ja: {
    'limited.infoLead': '{0}（プレイ中）', 'limited.infoMinute': 'プレイ時間',
    'limited.infoMinuteSolo': 'この分で Mega シンカが使えるようになる',
    'limited.infoMinuteLine': 'ここで Mega シンカが使える；協力プレイでは {0}',
    'limited.infoSkill': '専用技',
    'limited.infoSkillLine': 'このフォルムの専用技はまだゲームデータにない',
    'limited.infoMissing': 'ゲームデータにない', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball が敵を追尾する'
  },
  tr: {
    'limited.infoLead': '{0} bir koşuda', 'limited.infoMinute': 'Koşu dakikası',
    'limited.infoMinuteSolo': 'Mega Evrim bu dakikada açılır',
    'limited.infoMinuteLine': 'Burada Mega Evrim açılır; iş birliğinde {0}',
    'limited.infoSkill': 'İmza hamle',
    'limited.infoSkillLine': 'Bu formun oyun verisinde henüz imza hamlesi yok',
    'limited.infoMissing': 'oyun verisinde yok', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball hedefini takip eder'
  },
  it: {
    'limited.infoLead': '{0} in una partita', 'limited.infoMinute': 'Minuto della partita',
    'limited.infoMinuteSolo': 'La Megaevoluzione si sblocca a questo minuto',
    'limited.infoMinuteLine': 'Qui si sblocca la Megaevoluzione; in coop a {0}',
    'limited.infoSkill': 'Mossa distintiva',
    'limited.infoSkillLine': 'Questa forma non ha ancora una mossa distintiva nei dati di gioco',
    'limited.infoMissing': 'non è nei dati di gioco', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball insegue il bersaglio'
  },
  vi: {
    'limited.infoLead': '{0} trong một lượt chơi', 'limited.infoMinute': 'Phút trong trận',
    'limited.infoMinuteSolo': 'Tiến hóa Mega mở khóa ở phút này',
    'limited.infoMinuteLine': 'Tại đây mở khóa Tiến hóa Mega; chế độ hợp tác mở ở {0}',
    'limited.infoSkill': 'Chiêu thức đặc trưng',
    'limited.infoSkillLine': 'Hình thái này chưa có chiêu thức đặc trưng trong dữ liệu trò chơi',
    'limited.infoMissing': 'không có trong dữ liệu trò chơi', 'limited.megaEffect': 'Mega',
    'limited.megaEffectHoming': 'Shadow Ball tự động bám theo mục tiêu'
  }
  };
  for (const [language, values] of Object.entries(rows)) G.I18n.register(language, values);
})();