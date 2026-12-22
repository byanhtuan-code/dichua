// Additive task catalog. English keys are stable; native species names come from the existing dictionary.
(() => {
  const keys = ['title','calendar','banner','stones','unlock','owned','claim','recover','day','choose','error','activate','before','live','after','disabled'];
  const rows = {
    en: ['Mega Evolution','Daily calendar','Limited banner','Stones: {0}','Unlock','Unlocked','Claim','Recover · 150 dust','Day {0} / 30','Choose a Mega','Unavailable. Refresh before trying again.','Mega Evolve','Not started','Live','Ended','Not scheduled'],
    es: ['Megaevolución','Calendario diario','Banner limitado','Piedras: {0}','Desbloquear','Desbloqueado','Reclamar','Recuperar · 150 de polvo','Día {0} / 30','Elige una Mega','No disponible. Actualiza antes de reintentar.','Megaevolucionar','No iniciado','Activo','Finalizado','Sin programar'],
    'pt-BR': ['Megaevolução','Calendário diário','Banner limitado','Pedras: {0}','Desbloquear','Desbloqueado','Resgatar','Recuperar · 150 de poeira','Dia {0} / 30','Escolha uma Mega','Indisponível. Atualize antes de tentar novamente.','Megaevoluir','Não iniciado','Ativo','Encerrado','Não agendado'],
    ru: ['Mega-эволюция','Ежедневный календарь','Лимитный баннер','Камни: {0}','Открыть','Открыто','Забрать','Восстановить · 150 пыли','День {0} / 30','Выбери Mega','Недоступно. Обнови перед повторной попыткой.','Mega-эволюция','Не начался','Активен','Завершён','Не запланирован'],
    fr: ['Mega-Évolution','Calendrier quotidien','Bannière limitée','Pierres : {0}','Débloquer','Débloqué','Récupérer','Rattraper · 150 poussières','Jour {0} / 30','Choisis une Mega','Indisponible. Actualise avant de réessayer.','Mega-évoluer','Pas commencé','En cours','Terminé','Non programmé'],
    de: ['Mega-Entwicklung','Täglicher Kalender','Limitierter Banner','Steine: {0}','Freischalten','Freigeschaltet','Abholen','Nachholen · 150 Staub','Tag {0} / 30','Wähle eine Mega','Nicht verfügbar. Vor dem nächsten Versuch aktualisieren.','Mega-Entwicklung','Nicht gestartet','Aktiv','Beendet','Nicht geplant'],
    zh: ['Mega进化','每日签到','限时卡池','进化石：{0}','解锁','已解锁','领取','补签 · 150星尘','第{0}天 / 30','选择Mega','暂不可用，请刷新后重试。','Mega进化','未开始','进行中','已结束','尚未安排'],
    'zh-Hant': ['Mega進化','每日簽到','限時卡池','進化石：{0}','解鎖','已解鎖','領取','補簽 · 150星塵','第{0}天 / 30','選擇Mega','暫不可用，請重新整理後重試。','Mega進化','未開始','進行中','已結束','尚未安排'],
    ja: ['Megaシンカ','デイリーカレンダー','期間限定ガチャ','ストーン：{0}','解放','解放済み','受け取る','補填 · ほしのすな150','{0}日目 / 30','Megaを選ぶ','利用できません。更新してから再試行してください。','Megaシンカ','開始前','開催中','終了','未定'],
    tr: ['Mega Evrim','Günlük takvim','Süreli afiş','Taş: {0}','Kilidi aç','Açıldı','Al','Telafi et · 150 toz','Gün {0} / 30','Bir Mega seç','Kullanılamıyor. Yeniden denemeden önce yenile.','Mega Evrim','Başlamadı','Etkin','Bitti','Planlanmadı'],
    it: ['Megaevoluzione','Calendario giornaliero','Banner limitato','Pietre: {0}','Sblocca','Sbloccato','Riscatta','Recupera · 150 polvere','Giorno {0} / 30','Scegli una Mega','Non disponibile. Aggiorna prima di riprovare.','Megaevolvi','Non iniziato','Attivo','Terminato','Non programmato'],
    vi: ['Tiến hóa Mega','Lịch hằng ngày','Banner giới hạn','Đá: {0}','Mở khóa','Đã mở khóa','Nhận','Điểm danh bù · 150 bụi','Ngày {0} / 30','Chọn một Mega','Chưa khả dụng. Hãy làm mới trước khi thử lại.','Tiến hóa Mega','Chưa bắt đầu','Đang mở','Đã kết thúc','Chưa lên lịch']
  };
  const refresh = { en: 'Refresh', es: 'Actualizar', 'pt-BR': 'Atualizar', ru: 'Обновить', fr: 'Actualiser', de: 'Aktualisieren', zh: '刷新', 'zh-Hant': '重新整理', ja: '更新', tr: 'Yenile', it: 'Aggiorna', vi: 'Làm mới' };
  const details = {
  "en": {
    "c8.busy": "Processing…",
    "c8.ready": "Ready",
    "c8.uncertain": "Outcome unconfirmed. Refresh before continuing.",
    "c8.retryPurchase": "Retry the same purchase",
    "c8.nextReward": "Next reward",
    "c8.cycle": "Cycle {0}",
    "c8.claimedToday": "Already claimed today",
    "c8.stoneReward": "Mega Stone",
    "c8.pool": "Ordinary rewards: Generation I–II Pokémon.",
    "c8.guarantee": "600 pulls grant both a Mega Stone and the permanent unlock of your chosen Mega.",
    "c8.carry": "Unfinished progress carries over to the next limited banner.",
    "c8.purchaseUnavailable": "Purchases are unavailable until durable recovery is supported.",
    "c8.pendingDetails": "Original purchase: {0} · {1} pulls · {2} · banner {3}",
    "c8.retryNotice": "Retry resends the original purchase and may complete it. Refresh does not start a purchase."
  },
  "es": {
    "c8.busy": "Procesando…",
    "c8.ready": "Listo",
    "c8.uncertain": "Resultado sin confirmar. Actualiza antes de continuar.",
    "c8.retryPurchase": "Reintentar la misma compra",
    "c8.nextReward": "Próxima recompensa",
    "c8.cycle": "Ciclo {0}",
    "c8.claimedToday": "Ya reclamado hoy",
    "c8.stoneReward": "Megapiedra",
    "c8.pool": "Recompensas normales: Pokémon de las generaciones I–II.",
    "c8.guarantee": "600 tiradas otorgan una megapiedra y el desbloqueo permanente de la Mega elegida.",
    "c8.carry": "El progreso incompleto pasa al siguiente banner limitado.",
    "c8.purchaseUnavailable": "Compras no disponibles hasta contar con recuperación persistente.",
    "c8.pendingDetails": "Compra original: {0} · {1} tiradas · {2} · banner {3}",
    "c8.retryNotice": "Reintentar reenvía la compra original y puede completarla. Actualizar no inicia una compra."
  },
  "pt-BR": {
    "c8.busy": "Processando…",
    "c8.ready": "Pronto",
    "c8.uncertain": "Resultado não confirmado. Atualize antes de continuar.",
    "c8.retryPurchase": "Repetir a mesma compra",
    "c8.nextReward": "Próxima recompensa",
    "c8.cycle": "Ciclo {0}",
    "c8.claimedToday": "Já resgatado hoje",
    "c8.stoneReward": "Megapedra",
    "c8.pool": "Recompensas comuns: Pokémon das gerações I–II.",
    "c8.guarantee": "600 invocações concedem uma Megapedra e o desbloqueio permanente da Mega escolhida.",
    "c8.carry": "O progresso incompleto passa para o próximo banner limitado.",
    "c8.purchaseUnavailable": "Compras indisponíveis até haver recuperação persistente.",
    "c8.pendingDetails": "Compra original: {0} · {1} invocações · {2} · banner {3}",
    "c8.retryNotice": "Tentar novamente reenvia a compra original e pode concluí-la. Atualizar não inicia uma compra."
  },
  "ru": {
    "c8.busy": "Обработка…",
    "c8.ready": "Готово",
    "c8.uncertain": "Результат не подтверждён. Обнови перед продолжением.",
    "c8.retryPurchase": "Повторить ту же покупку",
    "c8.nextReward": "Следующая награда",
    "c8.cycle": "Цикл {0}",
    "c8.claimedToday": "Сегодня уже забрано",
    "c8.stoneReward": "Mega-камень",
    "c8.pool": "Обычные награды: покемоны I–II поколений.",
    "c8.guarantee": "600 круток дают и Mega-камень, и постоянное открытие выбранной Mega.",
    "c8.carry": "Незавершённый прогресс переносится на следующий лимитный баннер.",
    "c8.purchaseUnavailable": "Покупки недоступны без надёжного восстановления операции.",
    "c8.pendingDetails": "Исходная покупка: {0} · {1} круток · {2} · баннер {3}",
    "c8.retryNotice": "Повтор заново отправит исходную покупку и может завершить её. Обновление не начинает покупку."
  },
  "fr": {
    "c8.busy": "Traitement…",
    "c8.ready": "Prêt",
    "c8.uncertain": "Résultat non confirmé. Actualise avant de continuer.",
    "c8.retryPurchase": "Réessayer le même achat",
    "c8.nextReward": "Prochaine récompense",
    "c8.cycle": "Cycle {0}",
    "c8.claimedToday": "Déjà récupéré aujourd’hui",
    "c8.stoneReward": "Mega-Gemme",
    "c8.pool": "Récompenses normales : Pokémon des générations I–II.",
    "c8.guarantee": "600 tirages donnent une Mega-Gemme et le déblocage permanent de la Mega choisie.",
    "c8.carry": "La progression inachevée est conservée pour la prochaine bannière limitée.",
    "c8.purchaseUnavailable": "Achats indisponibles sans récupération persistante.",
    "c8.pendingDetails": "Achat initial : {0} · {1} tirages · {2} · bannière {3}",
    "c8.retryNotice": "Réessayer renvoie l’achat initial et peut le finaliser. Actualiser ne lance pas d’achat."
  },
  "de": {
    "c8.busy": "Wird verarbeitet…",
    "c8.ready": "Bereit",
    "c8.uncertain": "Ergebnis unbestätigt. Vor dem Fortfahren aktualisieren.",
    "c8.retryPurchase": "Denselben Kauf erneut versuchen",
    "c8.nextReward": "Nächste Belohnung",
    "c8.cycle": "Zyklus {0}",
    "c8.claimedToday": "Heute bereits abgeholt",
    "c8.stoneReward": "Mega-Stein",
    "c8.pool": "Normale Belohnungen: Pokémon der Generationen I–II.",
    "c8.guarantee": "600 Ziehungen gewähren sowohl einen Mega-Stein als auch die dauerhafte Freischaltung der gewählten Mega-Entwicklung.",
    "c8.carry": "Unvollständiger Fortschritt wird auf den nächsten limitierten Banner übertragen.",
    "c8.purchaseUnavailable": "Käufe sind ohne dauerhafte Wiederherstellung nicht verfügbar.",
    "c8.pendingDetails": "Ursprünglicher Kauf: {0} · {1} Ziehungen · {2} · Banner {3}",
    "c8.retryNotice": "Erneut versuchen sendet den ursprünglichen Kauf und kann ihn abschließen. Aktualisieren startet keinen Kauf."
  },
  "zh": {
    "c8.busy": "处理中…",
    "c8.ready": "就绪",
    "c8.uncertain": "结果尚未确认，请刷新后再继续。",
    "c8.retryPurchase": "重试同一笔购买",
    "c8.nextReward": "下次奖励",
    "c8.cycle": "第{0}轮",
    "c8.claimedToday": "今日已领取",
    "c8.stoneReward": "Mega进化石",
    "c8.pool": "普通奖励：第一、二世代宝可梦。",
    "c8.guarantee": "600次抽取同时获得一枚Mega进化石和所选Mega的永久解锁。",
    "c8.carry": "未完成的进度将保留至下一个限时卡池。",
    "c8.purchaseUnavailable": "尚不支持持久恢复，暂无法购买。",
    "c8.pendingDetails": "原购买：{0} · {1}次抽取 · {2} · 卡池{3}",
    "c8.retryNotice": "重试会重新发送原购买，并可能完成购买。刷新不会发起购买。"
  },
  "zh-Hant": {
    "c8.busy": "處理中…",
    "c8.ready": "就緒",
    "c8.uncertain": "結果尚未確認，請重新整理後再繼續。",
    "c8.retryPurchase": "重試同一筆購買",
    "c8.nextReward": "下次獎勵",
    "c8.cycle": "第{0}輪",
    "c8.claimedToday": "今日已領取",
    "c8.stoneReward": "Mega進化石",
    "c8.pool": "普通獎勵：第一、二世代寶可夢。",
    "c8.guarantee": "600次抽取同時獲得一枚Mega進化石和所選Mega的永久解鎖。",
    "c8.carry": "未完成的進度將保留至下一個限時卡池。",
    "c8.purchaseUnavailable": "尚不支援持久恢復，暫時無法購買。",
    "c8.pendingDetails": "原購買：{0} · {1}次抽取 · {2} · 卡池{3}",
    "c8.retryNotice": "重試會重新傳送原購買，並可能完成購買。重新整理不會發起購買。"
  },
  "ja": {
    "c8.busy": "処理中…",
    "c8.ready": "準備完了",
    "c8.uncertain": "結果は未確認です。更新してから続けてください。",
    "c8.retryPurchase": "同じ購入を再試行",
    "c8.nextReward": "次の報酬",
    "c8.cycle": "第{0}サイクル",
    "c8.claimedToday": "本日は受け取り済み",
    "c8.stoneReward": "Megaストーン",
    "c8.pool": "通常報酬：第I・第II世代のポケモン。",
    "c8.guarantee": "600回でMegaストーンと選んだMegaの永久解放の両方を獲得します。",
    "c8.carry": "未達成の進捗は次の期間限定ガチャに引き継がれます。",
    "c8.purchaseUnavailable": "永続的な復旧に対応するまで購入できません。",
    "c8.pendingDetails": "元の購入：{0} · {1}回 · {2} · ガチャ{3}",
    "c8.retryNotice": "再試行は元の購入を再送し、購入が成立する場合があります。更新では購入を開始しません。"
  },
  "tr": {
    "c8.busy": "İşleniyor…",
    "c8.ready": "Hazır",
    "c8.uncertain": "Sonuç doğrulanmadı. Devam etmeden önce yenile.",
    "c8.retryPurchase": "Aynı satın almayı yeniden dene",
    "c8.nextReward": "Sonraki ödül",
    "c8.cycle": "Döngü {0}",
    "c8.claimedToday": "Bugün zaten alındı",
    "c8.stoneReward": "Mega Taşı",
    "c8.pool": "Normal ödüller: I–II. nesil Pokémon.",
    "c8.guarantee": "600 çekiliş hem bir Mega Taşı hem de seçilen Mega için kalıcı açılım sağlar.",
    "c8.carry": "Tamamlanmamış ilerleme sonraki süreli afişe aktarılır.",
    "c8.purchaseUnavailable": "Kalıcı kurtarma desteklenene kadar satın alma kullanılamaz.",
    "c8.pendingDetails": "İlk satın alma: {0} · {1} çekiliş · {2} · afiş {3}",
    "c8.retryNotice": "Yeniden deneme ilk satın almayı tekrar gönderir ve tamamlayabilir. Yenileme satın alma başlatmaz."
  },
  "it": {
    "c8.busy": "Elaborazione…",
    "c8.ready": "Pronto",
    "c8.uncertain": "Esito non confermato. Aggiorna prima di continuare.",
    "c8.retryPurchase": "Riprova lo stesso acquisto",
    "c8.nextReward": "Prossima ricompensa",
    "c8.cycle": "Ciclo {0}",
    "c8.claimedToday": "Già riscattato oggi",
    "c8.stoneReward": "Megapietra",
    "c8.pool": "Ricompense normali: Pokémon delle generazioni I–II.",
    "c8.guarantee": "600 estrazioni danno sia una Megapietra sia lo sblocco permanente della Mega scelta.",
    "c8.carry": "I progressi incompleti passano al prossimo banner limitato.",
    "c8.purchaseUnavailable": "Acquisti non disponibili senza recupero persistente.",
    "c8.pendingDetails": "Acquisto originale: {0} · {1} estrazioni · {2} · banner {3}",
    "c8.retryNotice": "Riprova invia di nuovo l’acquisto originale e può completarlo. Aggiornare non avvia acquisti."
  },
  "vi": {
    "c8.busy": "Đang xử lý…",
    "c8.ready": "Sẵn sàng",
    "c8.uncertain": "Chưa xác nhận kết quả. Hãy làm mới trước khi tiếp tục.",
    "c8.retryPurchase": "Thử lại cùng giao dịch",
    "c8.nextReward": "Phần thưởng tiếp theo",
    "c8.cycle": "Chu kỳ {0}",
    "c8.claimedToday": "Đã nhận hôm nay",
    "c8.stoneReward": "Đá Mega",
    "c8.pool": "Phần thưởng thường: Pokémon thế hệ I–II.",
    "c8.guarantee": "600 lượt quay nhận cả một Đá Mega và mở khóa vĩnh viễn Mega đã chọn.",
    "c8.carry": "Tiến độ chưa hoàn tất được chuyển sang banner giới hạn tiếp theo.",
    "c8.purchaseUnavailable": "Chưa thể mua khi chưa hỗ trợ khôi phục bền vững.",
    "c8.pendingDetails": "Giao dịch gốc: {0} · {1} lượt · {2} · banner {3}",
    "c8.retryNotice": "Thử lại gửi lại giao dịch gốc và có thể hoàn tất giao dịch. Làm mới không bắt đầu giao dịch mua."
  }
};
  for (const [language, values] of Object.entries(rows)) G.I18n.register(language,
    { ...Object.fromEntries(keys.map((key, i) => ['c8.' + key, values[i]])), 'c8.refresh': refresh[language], ...details[language] });
})();

// R4 distinguishes GET status, existing-receipt recovery and an explicit paid retry.
(() => {
  const rows = {
  "en": [
    "Check status",
    "Recover existing purchase",
    "Retry may send the original purchase and complete it. Refresh does not start a purchase."
  ],
  "es": [
    "Consultar estado",
    "Recuperar la compra original",
    "Reintentar puede enviar la compra original y completarla. Actualizar no inicia compras."
  ],
  "pt-BR": [
    "Verificar status",
    "Recuperar a compra original",
    "Tentar novamente pode enviar a compra original e concluí-la. Atualizar não inicia compras."
  ],
  "ru": [
    "Проверить статус",
    "Восстановить исходную покупку",
    "Повтор может отправить исходную покупку и завершить её. Обновление не начинает покупку."
  ],
  "fr": [
    "Vérifier le statut",
    "Récupérer l’achat initial",
    "Réessayer peut envoyer et finaliser l’achat initial. Actualiser ne lance pas d’achat."
  ],
  "de": [
    "Status prüfen",
    "Ursprünglichen Kauf wiederherstellen",
    "Erneut versuchen kann den ursprünglichen Kauf senden und abschließen. Aktualisieren startet keinen Kauf."
  ],
  "zh": [
    "检查状态",
    "恢复原购买",
    "重试可能发送并完成原购买。刷新不会发起购买。"
  ],
  "zh-Hant": [
    "檢查狀態",
    "恢復原購買",
    "重試可能傳送並完成原購買。重新整理不會發起購買。"
  ],
  "ja": [
    "状況を確認",
    "元の購入を復旧",
    "再試行は元の購入を送信し、成立させる場合があります。更新では購入を開始しません。"
  ],
  "tr": [
    "Durumu kontrol et",
    "İlk satın almayı kurtar",
    "Yeniden deneme ilk satın almayı gönderebilir ve tamamlayabilir. Yenileme satın alma başlatmaz."
  ],
  "it": [
    "Controlla stato",
    "Recupera l’acquisto originale",
    "Riprova può inviare e completare l’acquisto originale. Aggiornare non avvia acquisti."
  ],
  "vi": [
    "Kiểm tra trạng thái",
    "Khôi phục giao dịch gốc",
    "Thử lại có thể gửi và hoàn tất giao dịch gốc. Làm mới không bắt đầu mua."
  ]
};
  for (const [language, values] of Object.entries(rows)) G.I18n.register(language, {
    'c8.checkStatus': values[0], 'c8.recoverPurchase': values[1], 'c8.retryNotice': values[2]
  });
})();
