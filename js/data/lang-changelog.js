/* Patch notes in the other 11 game locales (js/core/i18n.js register() merges one language at a time).
 * English stays in js/data/lang-en-changelog.js; a locale without a key falls back to English. One key per line. */
G.I18n.register("ru", {
  "changelog.open": "Список изменений",
  "changelog.title": "Список изменений",
  "changelog.version": "Версия {0}",
  "changelog.new": "Новое",
  "changelog.chg": "Изменения",
  "changelog.fix": "Исправления",
  "changelog.close": "Закрыть",
  "changelog.144.new1": "Список изменений: новое окно показывает, что изменилось в каждой версии. Оно открывается один раз после обновления, а также в любой момент из раздела «Что нового».",
  "changelog.144.new2": "Кооператив: если напарник перезагрузит страницу или ненадолго потеряет связь, он сможет вернуться, и бой продолжится.",
  "changelog.144.chg1": "HUD в забеге теперь использует один золотой цвет и один набор цветов панелей, поэтому стрелки боссов, кольца рывка, слоты приёмов и метки миникарты сочетаются с остальным HUD.",
  "changelog.144.chg2": "Экран PC и миникарта теперь выполняют меньше работы: полная коллекция перерисовывается быстрее, а карта использует меньше памяти во время игры.",
  "changelog.144.chg3": "Кланы теперь используют обычные карточки и строки игры: пустой список так и сообщает, рост и цена находятся в одной карточке, а отправленные приглашения выглядят как список участников.",
  "changelog.144.chg4": "Чат и настройки теперь соответствуют остальной игре: кнопка GG, карточки правил и жалобы — обычные кнопки и карточки, а «Скрыть чат» — обычный переключатель.",
  "changelog.144.chg5": "Экраны кланов теперь следуют выбранному языку на всех языках, которые есть в игре.",
  "changelog.144.fix1": "Кооперативный забег больше не заканчивается при перезагрузке напарника: у сбитого напарника остаётся тот же отсчёт, ушедший напарник остаётся вне боя, а награды не выдаются дважды.",
  "changelog.144.fix2": "Чат снова помещается на низких экранах, а на узком экране 30-дневный календарь больше не перекрывает дни; кнопка «Забрать» остаётся на виду.",
  "changelog.144.fix3": "На экране PC фильтр «Можно повысить» теперь показывает только тех покемонов, которых действительно повысит массовое повышение.",
  "changelog.143.new1": "Сигнатурные приёмы Мега: Мега применяет свой сигнатурный приём со своим названием и эффектом.",
  "changelog.143.chg1": "Список приёмов в конце забега и отчёт об уроне называют сигнатурный приём Мега.",
  "changelog.143.chg2": "Несколько сигнатурных приёмов Мега получили новые названия.",
  "changelog.143.fix1": "Названия и описания сигнатурных приёмов Мега, которых не хватало в некоторых языках, теперь переведены."
});
G.I18n.register("de", {
  "changelog.open": "Patchnotizen",
  "changelog.title": "Patchnotizen",
  "changelog.version": "Version {0}",
  "changelog.new": "Neu",
  "changelog.chg": "Änderungen",
  "changelog.fix": "Fehlerbehebungen",
  "changelog.close": "Schließen",
  "changelog.144.new1": "Patchnotizen: Ein neues Fenster zeigt, was sich in jeder Version geändert hat. Es öffnet sich einmal nach einem Update und jederzeit über „Was ist neu“.",
  "changelog.144.new2": "Koop: Wenn dein Partner die Seite neu lädt oder die Verbindung kurz verliert, kann er zurückkehren, und der Kampf geht weiter.",
  "changelog.144.chg1": "Das HUD im Lauf nutzt jetzt ein einziges Gold und einen Satz Panelfarben, sodass Boss-Pfeile, Ausweichringe, Attackenfelder und Minimap-Markierungen zum restlichen HUD passen.",
  "changelog.144.chg2": "Der PC-Bildschirm und die Minimap leisten jetzt weniger Arbeit: Eine volle Sammlung wird schneller neu gezeichnet und die Karte braucht im Spiel weniger Speicher.",
  "changelog.144.chg3": "Clans nutzen jetzt die normalen Karten und Zeilen des Spiels: Eine leere Liste sagt das, Wachstum und Preis teilen sich eine Karte, und gesendete Einladungen entsprechen der Mitgliederliste.",
  "changelog.144.chg4": "Chat und Einstellungen passen jetzt zum Rest des Spiels: Die GG-Schaltfläche und die Karten Regeln und Melden sind normale Schaltflächen und Karten, und „Chat ausblenden“ ist ein Schalter.",
  "changelog.144.chg5": "Clan-Bildschirme folgen jetzt der gewählten Sprache in jeder Sprache, die das Spiel anbietet.",
  "changelog.144.fix1": "Ein Koop-Lauf endet nicht mehr, wenn ein Partner neu lädt: Ein besiegter Partner behält denselben Countdown, wer gegangen ist bleibt draußen, und Belohnungen werden nicht doppelt vergeben.",
  "changelog.144.fix2": "Der Chat passt wieder auf niedrige Bildschirme, und auf einem schmalen Bildschirm überlappt der 30-Tage-Kalender keine Tage mehr; die Schaltfläche Abholen bleibt sichtbar.",
  "changelog.144.fix3": "Auf dem PC-Bildschirm zeigt der Filter „Aufwertbar“ jetzt nur Pokémon, die „Alle aufwerten“ wirklich aufwertet.",
  "changelog.143.new1": "Mega-Signaturattacken: Ein Mega setzt seine eigene Signaturattacke mit eigenem Namen und Effekt ein.",
  "changelog.143.chg1": "Die Attackenliste am Laufende und der Schadensbericht nennen die Mega-Signaturattacke.",
  "changelog.143.chg2": "Mehrere Mega-Signaturattacken haben neue Namen.",
  "changelog.143.fix1": "Namen und Beschreibungen von Mega-Signaturattacken, die in einigen Sprachen fehlten, sind jetzt übersetzt."
});
G.I18n.register("es", {
  "changelog.open": "Notas del parche",
  "changelog.title": "Notas del parche",
  "changelog.version": "Versión {0}",
  "changelog.new": "Nuevo",
  "changelog.chg": "Cambios",
  "changelog.fix": "Correcciones",
  "changelog.close": "Cerrar",
  "changelog.144.new1": "Notas del parche: una nueva ventana muestra qué cambió en cada versión. Se abre una vez tras una actualización y también cuando quieras desde «Novedades».",
  "changelog.144.new2": "Cooperativo: si tu compañero recarga la página o pierde la conexión un momento, puede volver y la batalla continúa.",
  "changelog.144.chg1": "El HUD de la partida usa ahora un solo dorado y un solo conjunto de colores de panel, así que las flechas de jefe, los anillos de esquiva, las casillas de movimiento y las marcas del minimapa combinan con el resto del HUD.",
  "changelog.144.chg2": "La pantalla PC y el minimapa ahora hacen menos trabajo: una colección completa se redibuja más rápido y el mapa usa menos memoria mientras juegas.",
  "changelog.144.chg3": "Los clanes usan ahora las tarjetas y filas normales del juego: una lista vacía lo indica, el crecimiento y el precio comparten tarjeta y las invitaciones enviadas siguen el estilo de la lista de miembros.",
  "changelog.144.chg4": "El chat y los ajustes siguen ahora el estilo del resto del juego: el botón GG y las tarjetas de reglas y denuncia son botones y tarjetas normales, y «Ocultar chat» es un interruptor.",
  "changelog.144.chg5": "Las pantallas de clanes siguen ahora el idioma elegido en todos los idiomas del juego.",
  "changelog.144.fix1": "Una partida cooperativa ya no termina cuando un compañero recarga: el compañero caído conserva la misma cuenta atrás, quien se fue queda fuera y las recompensas no se dan dos veces.",
  "changelog.144.fix2": "El chat vuelve a caber en pantallas bajas y, en una pantalla estrecha, el calendario de 30 días ya no superpone los días; el botón Reclamar sigue a la vista.",
  "changelog.144.fix3": "En la pantalla PC, el filtro «Se puede subir» ahora muestra solo los Pokémon que «Subir el rango de todos» subirá de verdad.",
  "changelog.143.new1": "Movimientos característicos Mega: un Mega usa su propio movimiento característico con su nombre y efecto.",
  "changelog.143.chg1": "La lista de movimientos del final de la partida y el informe de daño nombran el movimiento característico Mega.",
  "changelog.143.chg2": "Varios movimientos característicos Mega tienen nombres nuevos.",
  "changelog.143.fix1": "Los nombres y descripciones de movimientos característicos Mega que faltaban en algunos idiomas ya están traducidos."
});
G.I18n.register("fr", {
  "changelog.open": "Notes de mise à jour",
  "changelog.title": "Notes de mise à jour",
  "changelog.version": "Version {0}",
  "changelog.new": "Nouveautés",
  "changelog.chg": "Changements",
  "changelog.fix": "Corrections",
  "changelog.close": "Fermer",
  "changelog.144.new1": "Notes de mise à jour : une nouvelle fenêtre indique ce qui a changé dans chaque version. Elle s'ouvre une fois après une mise à jour, et aussi quand vous voulez depuis « Quoi de neuf ».",
  "changelog.144.new2": "Coopération : si votre partenaire recharge la page ou perd la connexion un instant, il peut revenir et le combat continue.",
  "changelog.144.chg1": "L'ATH en partie utilise désormais un seul doré et un seul jeu de couleurs de panneaux : flèches de boss, anneaux d'esquive, cases de capacités et repères de la mini-carte s'accordent au reste de l'ATH.",
  "changelog.144.chg2": "L'écran PC et la mini-carte font désormais moins de travail : une collection complète se redessine plus vite et la carte utilise moins de mémoire pendant la partie.",
  "changelog.144.chg3": "Les clans utilisent maintenant les cartes et lignes habituelles du jeu : une liste vide l'indique, la croissance et le prix partagent une carte, et les invitations envoyées suivent le style de la liste des membres.",
  "changelog.144.chg4": "Le chat et les réglages suivent maintenant le reste du jeu : le bouton GG et les cartes Règles et Signalement sont des boutons et cartes normaux, et « Masquer le chat » est un interrupteur.",
  "changelog.144.chg5": "Les écrans de clans suivent désormais la langue choisie dans toutes les langues proposées par le jeu.",
  "changelog.144.fix1": "Une partie coopérative ne se termine plus quand un partenaire recharge : le partenaire à terre garde le même compte à rebours, celui qui est parti reste dehors, et les récompenses ne sont pas accordées deux fois.",
  "changelog.144.fix2": "Le chat tient de nouveau sur les écrans bas et, sur un écran étroit, le calendrier de 30 jours ne superpose plus les jours ; le bouton Réclamer reste visible.",
  "changelog.144.fix3": "Sur l'écran PC, le filtre « Améliorables » n'affiche plus que les Pokémon que « Augmenter tous les rangs » va réellement améliorer.",
  "changelog.143.new1": "Capacités signatures Méga : un Méga utilise sa propre capacité signature, avec son nom et son effet.",
  "changelog.143.chg1": "La liste des capacités en fin de partie et le rapport de dégâts nomment la capacité signature Méga.",
  "changelog.143.chg2": "Plusieurs capacités signatures Méga ont de nouveaux noms.",
  "changelog.143.fix1": "Les noms et descriptions des capacités signatures Méga qui manquaient dans certaines langues sont maintenant traduits."
});
G.I18n.register("it", {
  "changelog.open": "Note della patch",
  "changelog.title": "Note della patch",
  "changelog.version": "Versione {0}",
  "changelog.new": "Novità",
  "changelog.chg": "Modifiche",
  "changelog.fix": "Correzioni",
  "changelog.close": "Chiudi",
  "changelog.144.new1": "Note della patch: una nuova finestra mostra cosa è cambiato in ogni versione. Si apre una volta dopo un aggiornamento e quando vuoi da «Novità».",
  "changelog.144.new2": "Coopera: se il tuo compagno ricarica la pagina o perde la connessione per un momento, può tornare e la battaglia continua.",
  "changelog.144.chg1": "L'HUD in partita ora usa un solo oro e un solo insieme di colori dei pannelli, così frecce dei boss, anelli di scatto, caselle delle mosse e segni della minimappa si accordano al resto dell'HUD.",
  "changelog.144.chg2": "La schermata PC e la minimappa ora fanno meno lavoro: una collezione completa si ridisegna più in fretta e la mappa usa meno memoria durante la partita.",
  "changelog.144.chg3": "I clan ora usano le schede e le righe normali del gioco: un elenco vuoto lo dice, crescita e prezzo condividono una scheda, e gli inviti inviati seguono lo stile dell'elenco membri.",
  "changelog.144.chg4": "Chat e impostazioni ora seguono il resto del gioco: il pulsante GG e le schede Regole e Segnala sono pulsanti e schede normali, e «Nascondi chat» è un interruttore.",
  "changelog.144.chg5": "Le schermate dei clan ora seguono la lingua scelta in tutte le lingue offerte dal gioco.",
  "changelog.144.fix1": "Una partita co-op non finisce più quando un compagno ricarica: il compagno a terra mantiene lo stesso conto alla rovescia, chi è uscito resta fuori, e le ricompense non vengono date due volte.",
  "changelog.144.fix2": "La chat torna a stare negli schermi bassi e, su uno schermo stretto, il calendario di 30 giorni non sovrappone più i giorni; il pulsante Riscatta resta visibile.",
  "changelog.144.fix3": "Nella schermata PC, il filtro «Potenziabili» ora mostra solo i Pokémon che «Aumenta il rango di tutti» aumenterà davvero.",
  "changelog.143.new1": "Mosse distintive Mega: un Mega usa la propria mossa distintiva con nome ed effetto propri.",
  "changelog.143.chg1": "L'elenco mosse a fine partita e il rapporto danni nominano la mossa distintiva Mega.",
  "changelog.143.chg2": "Diverse mosse distintive Mega hanno nuovi nomi.",
  "changelog.143.fix1": "Nomi e descrizioni delle mosse distintive Mega che mancavano in alcune lingue sono ora tradotti."
});
G.I18n.register("ja", {
  "changelog.open": "パッチノート",
  "changelog.title": "パッチノート",
  "changelog.version": "バージョン {0}",
  "changelog.new": "新機能",
  "changelog.chg": "変更",
  "changelog.fix": "修正",
  "changelog.close": "閉じる",
  "changelog.144.new1": "パッチノート: 各バージョンの変更点をまとめた新しいウィンドウです。アップデート後に一度開き、「新着情報」からいつでも開けます。",
  "changelog.144.new2": "協力プレイ: パートナーがページを再読み込みしたり、一時的に接続が切れたりしても、戻ってくればバトルは続きます。",
  "changelog.144.chg1": "プレイ中のHUDは、金色とパネルの色を1種類ずつに統一しました。ボスの矢印、ダッシュのリング、わざの枠、ミニマップのマークがHUD全体とそろいます。",
  "changelog.144.chg2": "PC画面とミニマップの処理を軽くしました。コレクションが多くても速く描き直され、プレイ中に地図が使うメモリも減ります。",
  "changelog.144.chg3": "クランはゲーム標準のカードと行を使うようになりました。空の一覧はその旨を表示し、成長と価格は1枚のカードにまとまり、送信済みの招待はメンバー一覧と同じ見た目になります。",
  "changelog.144.chg4": "チャットと設定をゲーム全体の見た目に合わせました。GGボタン、ルールと通報のカードは標準のボタンとカードになり、「チャットを隠す」はオン/オフのスイッチです。",
  "changelog.144.chg5": "クラン画面は、ゲームで選べるすべての言語に従うようになりました。",
  "changelog.144.fix1": "協力プレイのランは、パートナーが再読み込みしても終了しなくなりました。倒れたパートナーのカウントは同じまま続き、退出したパートナーは戻らず、報酬が二重に付与されることもありません。",
  "changelog.144.fix2": "チャットが低い画面にも収まるようになり、狭い画面では30日カレンダーの日付が重ならなくなりました。「受け取る」ボタンは画面内に残ります。",
  "changelog.144.fix3": "PC画面の「ランクアップ可能」フィルターに表示されるポケモンだけが、一括ランクアップの対象になりました。",
  "changelog.143.new1": "メガシグネチャーわざ: メガは専用のシグネチャーわざを、独自の名前と効果で使います。",
  "changelog.143.chg1": "ラン終了時のわざ一覧とダメージレポートに、メガシグネチャーわざの名前が表示されます。",
  "changelog.143.chg2": "一部のメガシグネチャーわざの名前が変わりました。",
  "changelog.143.fix1": "一部の言語で欠けていたメガシグネチャーわざの名前と説明が翻訳されました。"
});
G.I18n.register("pt-BR", {
  "changelog.open": "Notas do patch",
  "changelog.title": "Notas do patch",
  "changelog.version": "Versão {0}",
  "changelog.new": "Novo",
  "changelog.chg": "Mudanças",
  "changelog.fix": "Correções",
  "changelog.close": "Fechar",
  "changelog.144.new1": "Notas do patch: uma nova janela mostra o que mudou em cada versão. Ela abre uma vez após uma atualização e também quando você quiser, em «Novidades».",
  "changelog.144.new2": "Cooperativo: se o seu parceiro recarregar a página ou perder a conexão por um instante, ele pode voltar e a batalha continua.",
  "changelog.144.chg1": "O HUD da partida agora usa um único dourado e um único conjunto de cores de painel, então setas de chefe, anéis de esquiva, espaços de golpe e marcas do minimapa combinam com o resto do HUD.",
  "changelog.144.chg2": "A tela PC e o minimapa agora fazem menos trabalho: uma coleção completa é redesenhada mais rápido e o mapa usa menos memória enquanto você joga.",
  "changelog.144.chg3": "Os clãs agora usam os cartões e linhas normais do jogo: uma lista vazia avisa, crescimento e preço ficam no mesmo cartão, e os convites enviados seguem o estilo da lista de membros.",
  "changelog.144.chg4": "O chat e as configurações agora seguem o resto do jogo: o botão GG e os cartões de regras e denúncia são botões e cartões normais, e «Ocultar chat» é um interruptor.",
  "changelog.144.chg5": "As telas de clãs agora seguem o idioma escolhido em todos os idiomas do jogo.",
  "changelog.144.fix1": "Uma partida cooperativa não termina mais quando um parceiro recarrega: o parceiro caído mantém a mesma contagem, quem saiu fica fora, e as recompensas não são dadas duas vezes.",
  "changelog.144.fix2": "O chat volta a caber em telas baixas e, em uma tela estreita, o calendário de 30 dias não sobrepõe mais os dias; o botão Resgatar continua à vista.",
  "changelog.144.fix3": "Na tela PC, o filtro «Pode subir» agora mostra só os Pokémon que «Aumentar o ranque de todos» realmente vai subir.",
  "changelog.143.new1": "Golpes característicos Mega: um Mega usa o próprio golpe característico, com seu nome e efeito.",
  "changelog.143.chg1": "A lista de golpes no fim da partida e o relatório de dano nomeiam o golpe característico Mega.",
  "changelog.143.chg2": "Vários golpes característicos Mega têm nomes novos.",
  "changelog.143.fix1": "Nomes e descrições de golpes característicos Mega que faltavam em alguns idiomas agora estão traduzidos."
});
G.I18n.register("tr", {
  "changelog.open": "Yama notları",
  "changelog.title": "Yama notları",
  "changelog.version": "Sürüm {0}",
  "changelog.new": "Yeni",
  "changelog.chg": "Değişiklikler",
  "changelog.fix": "Düzeltmeler",
  "changelog.close": "Kapat",
  "changelog.144.new1": "Yama notları: her sürümde nelerin değiştiğini gösteren yeni bir pencere. Bir güncellemeden sonra bir kez açılır ve «Yenilikler» bölümünden istediğiniz zaman açabilirsiniz.",
  "changelog.144.new2": "İşbirliği: ortağınız sayfayı yenilerse veya bağlantısı kısa süre koparsa geri dönebilir ve savaş devam eder.",
  "changelog.144.chg1": "Oyun içi HUD artık tek bir altın ve tek bir panel rengi seti kullanıyor; patron okları, atılma halkaları, hamle kutuları ve mini harita işaretleri HUD'un geri kalanıyla uyumlu.",
  "changelog.144.chg2": "PC ekranı ve mini harita artık daha az iş yapıyor: dolu bir koleksiyon daha hızlı yeniden çiziliyor ve harita oynarken daha az bellek kullanıyor.",
  "changelog.144.chg3": "Klanlar artık oyunun normal kartlarını ve satırlarını kullanıyor: boş liste bunu söylüyor, büyüme ve fiyat aynı kartta, gönderilen davetler üye listesiyle aynı görünümde.",
  "changelog.144.chg4": "Sohbet ve Ayarlar artık oyunun geri kalanına uyuyor: GG düğmesi ile Kurallar ve Bildir kartları normal düğme ve kartlar, «Sohbeti gizle» ise aç/kapat anahtarı.",
  "changelog.144.chg5": "Klan ekranları artık oyunun sunduğu tüm dillerde seçilen dili izliyor.",
  "changelog.144.fix1": "İşbirliği koşusu bir ortak sayfayı yenilediğinde artık bitmiyor: düşen ortak aynı geri sayımı korur, ayrılan ortak dışarıda kalır ve ödüller iki kez verilmez.",
  "changelog.144.fix2": "Sohbet kısa ekranlara yeniden sığıyor ve dar bir ekranda 30 günlük takvim günleri artık üst üste bindirmiyor; «Al» düğmesi görünür kalıyor.",
  "changelog.144.fix3": "PC ekranında «Yükseltilebilir» filtresi artık yalnızca toplu rütbe yükseltmenin gerçekten yükselteceği Pokémon'ları gösteriyor.",
  "changelog.143.new1": "Mega imza hamleleri: bir Mega, kendi adı ve etkisiyle kendi imza hamlesini kullanır.",
  "changelog.143.chg1": "Koşu sonu hamle listesi ve hasar raporu Mega imza hamlesini adlandırır.",
  "changelog.143.chg2": "Birkaç Mega imza hamlesinin adı değişti.",
  "changelog.143.fix1": "Bazı dillerde eksik olan Mega imza hamlesi adları ve açıklamaları artık çevrildi."
});
G.I18n.register("vi", {
  "changelog.open": "Ghi chú bản cập nhật",
  "changelog.title": "Ghi chú bản cập nhật",
  "changelog.version": "Phiên bản {0}",
  "changelog.new": "Mới",
  "changelog.chg": "Thay đổi",
  "changelog.fix": "Sửa lỗi",
  "changelog.close": "Đóng",
  "changelog.144.new1": "Ghi chú bản cập nhật: cửa sổ mới cho biết mỗi phiên bản có gì thay đổi. Cửa sổ mở một lần sau khi cập nhật và mở lại bất cứ lúc nào từ «Có gì mới».",
  "changelog.144.new2": "Chơi chung: nếu đồng đội tải lại trang hoặc mất kết nối trong chốc lát, họ có thể quay lại và trận đấu vẫn tiếp tục.",
  "changelog.144.chg1": "HUD trong trận giờ dùng một màu vàng và một bộ màu khung thống nhất, nên mũi tên trùm, vòng lướt, ô chiêu thức và dấu trên bản đồ nhỏ hài hòa với phần còn lại của HUD.",
  "changelog.144.chg2": "Màn hình PC và bản đồ nhỏ giờ xử lý ít hơn: bộ sưu tập đầy đủ vẽ lại nhanh hơn và bản đồ dùng ít bộ nhớ hơn khi bạn chơi.",
  "changelog.144.chg3": "Bang hội giờ dùng thẻ và hàng chuẩn của game: danh sách trống sẽ báo rõ, mức tăng và giá nằm chung một thẻ, lời mời đã gửi giống danh sách thành viên.",
  "changelog.144.chg4": "Trò chuyện và Cài đặt giờ theo phong cách chung: nút GG cùng thẻ Nội quy và Báo cáo là nút và thẻ chuẩn, còn «Ẩn trò chuyện» là công tắc bật/tắt.",
  "changelog.144.chg5": "Màn hình bang hội giờ theo ngôn ngữ đã chọn ở mọi ngôn ngữ mà game có.",
  "changelog.144.fix1": "Trận chơi chung không còn kết thúc khi đồng đội tải lại: đồng đội bị hạ giữ nguyên đếm ngược, người đã rời vẫn ở ngoài, và phần thưởng không được trao hai lần.",
  "changelog.144.fix2": "Trò chuyện lại vừa với màn hình thấp và trên màn hình hẹp, lịch 30 ngày không còn chồng các ngày; nút Nhận vẫn hiện.",
  "changelog.144.fix3": "Trên màn hình PC, bộ lọc «Có thể tăng hạng» giờ chỉ hiện những Pokémon mà «Tăng hạng tất cả» thật sự sẽ tăng.",
  "changelog.143.new1": "Chiêu đặc trưng Mega: một Mega dùng chiêu đặc trưng riêng với tên và hiệu ứng riêng.",
  "changelog.143.chg1": "Danh sách chiêu cuối trận và báo cáo sát thương ghi tên chiêu đặc trưng Mega.",
  "changelog.143.chg2": "Một số chiêu đặc trưng Mega có tên mới.",
  "changelog.143.fix1": "Tên và mô tả chiêu đặc trưng Mega bị thiếu ở một số ngôn ngữ đã được dịch."
});
G.I18n.register("zh", {
  "changelog.open": "补丁说明",
  "changelog.title": "补丁说明",
  "changelog.version": "版本 {0}",
  "changelog.new": "新增",
  "changelog.chg": "变更",
  "changelog.fix": "修复",
  "changelog.close": "关闭",
  "changelog.144.new1": "补丁说明：新窗口会列出每个版本的改动。更新后会打开一次，也可以随时从「最新消息」打开。",
  "changelog.144.new2": "合作：如果队友刷新页面或短暂断线，他们可以回来，战斗继续进行。",
  "changelog.144.chg1": "战斗内 HUD 现在统一使用一种金色和一套面板配色，首领箭头、冲刺环、招式格和迷你地图标记都与 HUD 其余部分一致。",
  "changelog.144.chg2": "PC 界面和迷你地图的负担更小：完整收藏重绘更快，游玩时地图占用的内存也更少。",
  "changelog.144.chg3": "公会现在使用游戏通用的卡片和行：空列表会给出提示，成长与价格合在一张卡片里，已发送的邀请与成员列表样式一致。",
  "changelog.144.chg4": "聊天和设置现在与游戏其他部分一致：GG 按钮以及规则和举报卡片改用普通按钮和卡片，「隐藏聊天」是开关。",
  "changelog.144.chg5": "公会界面现在跟随所选语言，支持游戏提供的所有语言。",
  "changelog.144.fix1": "队友刷新页面时，合作对局不再结束：倒下的队友保留原来的倒计时，离开的队友保持离场，奖励也不会重复发放。",
  "changelog.144.fix2": "聊天重新适配矮屏幕，窄屏下 30 天日历不再重叠日期，「领取」按钮保持可见。",
  "changelog.144.fix3": "在 PC 界面，「可升阶」筛选现在只显示全部升阶真正会提升的宝可梦。",
  "changelog.143.new1": "Mega 专属招式：Mega 形态使用自己的专属招式，拥有自己的名称和效果。",
  "changelog.143.chg1": "对局结束时的招式列表和伤害报告会显示 Mega 专属招式的名称。",
  "changelog.143.chg2": "多个 Mega 专属招式有了新名称。",
  "changelog.143.fix1": "部分语言中缺失的 Mega 专属招式名称和说明现已翻译。"
});
G.I18n.register("zh-Hant", {
  "changelog.open": "更新說明",
  "changelog.title": "更新說明",
  "changelog.version": "版本 {0}",
  "changelog.new": "新增",
  "changelog.chg": "變更",
  "changelog.fix": "修正",
  "changelog.close": "關閉",
  "changelog.144.new1": "更新說明：新視窗會列出每個版本的改動。更新後會開啟一次，也可以隨時從「最新消息」開啟。",
  "changelog.144.new2": "合作：如果隊友重新整理頁面或短暫斷線，他們可以回來，戰鬥繼續進行。",
  "changelog.144.chg1": "戰鬥內 HUD 現在統一使用一種金色和一套面板配色，首領箭頭、衝刺環、招式格和迷你地圖標記都與 HUD 其餘部分一致。",
  "changelog.144.chg2": "PC 畫面和迷你地圖的負擔更小：完整收藏重繪更快，遊玩時地圖佔用的記憶體也更少。",
  "changelog.144.chg3": "公會現在使用遊戲通用的卡片和列：空清單會顯示提示，成長與價格合在同一張卡片，已送出的邀請與成員清單樣式一致。",
  "changelog.144.chg4": "聊天和設定現在與遊戲其他部分一致：GG 按鈕以及規則和檢舉卡片改用一般按鈕和卡片，「隱藏聊天」是開關。",
  "changelog.144.chg5": "公會畫面現在跟隨所選語言，支援遊戲提供的所有語言。",
  "changelog.144.fix1": "隊友重新整理頁面時，合作對局不再結束：倒下的隊友保留原本的倒數，離開的隊友維持離場，獎勵也不會重複發放。",
  "changelog.144.fix2": "聊天重新適配矮螢幕，窄螢幕下 30 天日曆不再重疊日期，「領取」按鈕保持可見。",
  "changelog.144.fix3": "在 PC 畫面，「可升階」篩選現在只顯示全部升階真正會提升的寶可夢。",
  "changelog.143.new1": "Mega 專屬招式：Mega 形態使用自己的專屬招式，擁有自己的名稱和效果。",
  "changelog.143.chg1": "對局結束時的招式清單和傷害報告會顯示 Mega 專屬招式的名稱。",
  "changelog.143.chg2": "多個 Mega 專屬招式有了新名稱。",
  "changelog.143.fix1": "部分語言中缺少的 Mega 專屬招式名稱和說明現已翻譯。"
});

G.I18n.register("es", {
  "changelog.145.new1": "El cooperativo ya está abierto para todos los jugadores con sesión iniciada.",
  "changelog.145.chg1": "En el modo Mega, la vida y el daño de los enemigos empiezan en x2 y suben hasta x3 en 25 minutos. Las partidas normales mantienen su dificultad.",
  "changelog.145.fix1": "Problema conocido: si recargas como invitado durante una partida cooperativa, pierdes la recompensa de esa partida. Las recompensas nunca se entregan dos veces.",
  "changelog.146.new1": "Únete al evento de Fusión, completa el libro del evento y sube en la clasificación para ganar premios.",
  "changelog.146.chg1": "En solitario, la evolución Mega se activa a los 30:00, pero aún puedes conseguirla antes con KO.",
  "changelog.146.chg2": "La pantalla de inicio de sesión, el panel de creación de clanes y las ventanas de recompensas tienen un nuevo aspecto.",
  "changelog.146.fix1": "El contador de jugadores conectados en el chat ahora es más fiable."
});
G.I18n.register("pt-BR", {
  "changelog.145.new1": "O cooperativo agora está aberto a todos os jogadores conectados.",
  "changelog.145.chg1": "No modo Mega, a vida e o dano dos inimigos começam em x2 e sobem até x3 em 25 minutos. As partidas normais mantêm a dificuldade de sempre.",
  "changelog.145.fix1": "Problema conhecido: se você recarregar como convidado durante uma partida cooperativa, perde a recompensa dessa partida. Recompensas nunca são concedidas duas vezes.",
  "changelog.146.new1": "Entre no evento de Fusão, preencha seu livro do evento e suba no ranking para ganhar prêmios.",
  "changelog.146.chg1": "Nas partidas solo, a evolução Mega por tempo agora acontece aos 30:00, mas você ainda pode conquistá-la antes com nocautes.",
  "changelog.146.chg2": "A tela de login, o painel de criação de clã e as janelas de recompensas estão de cara nova.",
  "changelog.146.fix1": "A contagem de jogadores online no chat agora é mais confiável."
});
G.I18n.register("ru", {
  "changelog.145.new1": "Кооператив теперь открыт для всех вошедших игроков.",
  "changelog.145.chg1": "В режиме Mega здоровье и урон врагов начинаются с x2 и растут до x3 за 25 минут. В обычных забегах сложность прежняя.",
  "changelog.145.fix1": "Известная проблема: если гость перезагрузит страницу во время кооперативного забега, награда за этот забег пропадёт. Награды никогда не выдаются дважды.",
  "changelog.146.new1": "Участвуй в событии «Слияние», заполняй книгу события и поднимайся в рейтинге за призами.",
  "changelog.146.chg1": "В одиночных забегах Mega-эволюция по таймеру теперь срабатывает на 30:00, но её можно получить раньше за нокауты.",
  "changelog.146.chg2": "Экран входа, панель создания клана и окна наград получили новый облик.",
  "changelog.146.fix1": "Счётчик игроков онлайн в чате теперь работает надёжнее."
});
G.I18n.register("fr", {
  "changelog.145.new1": "La coopération est désormais ouverte à tous les joueurs connectés.",
  "changelog.145.chg1": "En mode Mega, les PV et les dégâts des ennemis commencent à x2 et montent jusqu’à x3 en 25 minutes. Les parties normales gardent leur difficulté habituelle.",
  "changelog.145.fix1": "Problème connu : si vous rechargez en tant qu’invité pendant une partie en coopération, vous perdez la récompense de cette partie. Les récompenses ne sont jamais accordées deux fois.",
  "changelog.146.new1": "Participe à l’événement Fusion, remplis ton livre d’événement et grimpe au classement pour gagner des prix.",
  "changelog.146.chg1": "En solo, l’évolution Mega se déclenche à 30:00, mais tu peux toujours la débloquer plus tôt en mettant des ennemis KO.",
  "changelog.146.chg2": "L’écran de connexion, le panneau de création de clan et les fenêtres de récompenses font peau neuve.",
  "changelog.146.fix1": "Le compteur de joueurs en ligne dans le chat est désormais plus fiable."
});
G.I18n.register("de", {
  "changelog.145.new1": "Koop ist jetzt für alle angemeldeten Spieler geöffnet.",
  "changelog.145.chg1": "Im Mega-Modus starten KP und Schaden der Gegner bei x2 und steigen in 25 Minuten auf x3. Normale Läufe behalten ihre gewohnte Schwierigkeit.",
  "changelog.145.fix1": "Bekanntes Problem: Wenn du als Gast während eines Koop-Laufs neu lädst, verlierst du die Belohnung dieses Laufs. Belohnungen werden nie doppelt vergeben.",
  "changelog.146.new1": "Stürz dich ins Fusionsevent, fülle dein Eventbuch und klettere für Preise in der Rangliste nach oben.",
  "changelog.146.chg1": "In Solo-Läufen wird die Mega-Entwicklung jetzt bei 30:00 ausgelöst, aber du kannst sie dir früher durch KOs verdienen.",
  "changelog.146.chg2": "Der Anmeldebildschirm, das Fenster zur Clangründung und die Belohnungsfenster haben einen neuen Look.",
  "changelog.146.fix1": "Die Online-Anzeige im Chat ist jetzt zuverlässiger."
});
G.I18n.register("zh", {
  "changelog.145.new1": "合作模式现已向所有已登录玩家开放。",
  "changelog.145.chg1": "在Mega模式中，敌人的HP和伤害从x2开始，在25分钟内升至x3。普通游戏的难度保持不变。",
  "changelog.145.fix1": "已知问题：如果你以游客身份在合作游戏中重新加载页面，将失去该局的奖励。奖励绝不会重复发放。",
  "changelog.146.new1": "参加融合活动，填满活动图鉴，冲击排行榜赢取奖励。",
  "changelog.146.chg1": "单人对局的计时Mega进化现在会在30:00触发，你仍然可以通过击倒敌人提前进化。",
  "changelog.146.chg2": "登录界面、公会创建面板和奖励窗口换上了新外观。",
  "changelog.146.fix1": "聊天窗口的在线人数显示现在更可靠了。"
});
G.I18n.register("zh-Hant", {
  "changelog.145.new1": "合作模式現已向所有已登入玩家開放。",
  "changelog.145.chg1": "在Mega模式中，敵人的HP與傷害從x2開始，在25分鐘內升至x3。一般遊戲的難度維持不變。",
  "changelog.145.fix1": "已知問題：如果你以訪客身分在合作遊戲中重新載入頁面，將失去該局的獎勵。獎勵絕不會重複發放。",
  "changelog.146.new1": "參加融合活動，填滿活動圖鑑，挑戰排行榜贏取獎勵。",
  "changelog.146.chg1": "單人對局的計時Mega進化現在會在30:00觸發，你仍然可以透過擊倒敵人提前進化。",
  "changelog.146.chg2": "登入畫面、公會建立面板和獎勵視窗換上了新外觀。",
  "changelog.146.fix1": "聊天視窗的線上人數顯示現在更可靠了。"
});
G.I18n.register("ja", {
  "changelog.145.new1": "協力プレイがサインインしたすべてのプレイヤーに開放されました。",
  "changelog.145.chg1": "Megaモードでは、敵のHPと攻撃力がx2から始まり、25分かけてx3まで上がります。通常のランの難易度は変わりません。",
  "changelog.145.fix1": "既知の問題：協力プレイ中にゲストとして再読み込みすると、そのランの報酬は失われます。報酬が二重に付与されることはありません。",
  "changelog.146.new1": "融合イベントに参加してイベント図鑑を埋め、ランキング上位を目指して報酬を手に入れよう。",
  "changelog.146.chg1": "ソロでは時間経過によるMega進化が30:00で発動するようになりましたが、KOを重ねれば早めに進化できます。",
  "changelog.146.chg2": "ログイン画面、クラン設立パネル、報酬ウィンドウのデザインが新しくなりました。",
  "changelog.146.fix1": "チャットのオンライン人数がより正確に表示されるようになりました。"
});
G.I18n.register("tr", {
  "changelog.145.new1": "Ortak oyun artık giriş yapmış tüm oyunculara açık.",
  "changelog.145.chg1": "Mega modunda düşmanların HP'si ve hasarı x2 ile başlar ve 25 dakikada x3'e çıkar. Normal oyunların zorluğu değişmez.",
  "changelog.145.fix1": "Bilinen sorun: Ortak oyun sırasında misafir olarak sayfayı yenilersen o oyunun ödülünü kaybedersin. Ödüller asla iki kez verilmez.",
  "changelog.146.new1": "Füzyon etkinliğine katıl, etkinlik kitabını doldur ve ödüller için sıralamada yüksel.",
  "changelog.146.chg1": "Tek kişilik oyunlarda süreye bağlı Mega evrim artık 30:00’da gerçekleşiyor, ama nakavtlarla daha erken de kazanabilirsin.",
  "changelog.146.chg2": "Giriş ekranı, klan kurma paneli ve ödül pencereleri yeni bir görünüme kavuştu.",
  "changelog.146.fix1": "Sohbetteki çevrimiçi oyuncu sayacı artık daha güvenilir."
});
G.I18n.register("it", {
  "changelog.145.new1": "La cooperativa è ora aperta a tutti i giocatori che hanno effettuato l’accesso.",
  "changelog.145.chg1": "In modalità Mega, i PS e i danni dei nemici partono da x2 e salgono fino a x3 in 25 minuti. Le partite normali mantengono la solita difficoltà.",
  "changelog.145.fix1": "Problema noto: se ricarichi come ospite durante una partita cooperativa, perdi la ricompensa di quella partita. Le ricompense non vengono mai assegnate due volte.",
  "changelog.146.new1": "Partecipa all’evento Fusione, completa il libro dell’evento e scala la classifica per vincere premi.",
  "changelog.146.chg1": "In solitaria l’evoluzione Mega a tempo si attiva ora a 30:00, ma puoi ottenerla prima grazie ai KO.",
  "changelog.146.chg2": "La schermata di accesso, il pannello di creazione del clan e le finestre delle ricompense hanno un nuovo look.",
  "changelog.146.fix1": "Il contatore dei giocatori online nella chat ora è più affidabile."
});
G.I18n.register("vi", {
  "changelog.145.new1": "Chế độ hợp tác giờ đã mở cho tất cả người chơi đã đăng nhập.",
  "changelog.145.chg1": "Trong chế độ Mega, HP và sát thương của kẻ địch bắt đầu ở x2 và tăng dần lên x3 trong 25 phút. Các lượt chơi thường vẫn giữ độ khó như cũ.",
  "changelog.145.fix1": "Lỗi đã biết: nếu bạn tải lại trang với tư cách khách trong lượt chơi hợp tác, bạn sẽ mất phần thưởng của lượt đó. Phần thưởng không bao giờ được trao hai lần.",
  "changelog.146.new1": "Tham gia sự kiện Hợp Nhất, hoàn thành sổ sự kiện và leo bảng xếp hạng để giành phần thưởng.",
  "changelog.146.chg1": "Trong lượt chơi solo, Tiến hóa Mega theo thời gian giờ kích hoạt ở mốc 30:00, nhưng bạn vẫn có thể tiến hóa sớm hơn nhờ KO.",
  "changelog.146.chg2": "Màn hình đăng nhập, bảng lập bang hội và các cửa sổ phần thưởng đã có giao diện mới.",
  "changelog.146.fix1": "Số người chơi trực tuyến trong chat giờ hiển thị ổn định hơn."
});
G.I18n.register("ru", {
  "changelog.149.new1": "Ежедневные награды: забирайте по одной награде каждый день в календаре в меню.",
  "changelog.149.new2": "Подарок к версии 1.49: войдите и откройте подарок в главном меню, чтобы получить один Универсальный Mega-камень, а затем выберите форму в Limited Mega. Подарок доступен 30 дней."
});
G.I18n.register("de", {
  "changelog.149.new1": "Tagesbelohnungen: Hol dir jeden Tag eine Belohnung aus dem Kalender im Menü.",
  "changelog.149.new2": "Ein Geschenk zu Version 1.49: Melde dich an und öffne das Geschenk im Hauptmenü, um einen Universellen Mega-Stein zu erhalten, und wähle dann eine Form in Limited Mega. Das Geschenk ist 30 Tage lang verfügbar."
});
G.I18n.register("es", {
  "changelog.149.new1": "Premios diarios: reclama una recompensa cada día en el calendario del menú.",
  "changelog.149.new2": "Un regalo por la versión 1.49: inicia sesión y abre el regalo en el menú principal para recibir una Piedra Mega universal; luego elige una forma en Limited Mega. El regalo está disponible durante 30 días."
});
G.I18n.register("fr", {
  "changelog.149.new1": "Récompenses du jour : récupère une récompense chaque jour dans le calendrier du menu.",
  "changelog.149.new2": "Un cadeau pour la version 1.49 : connecte-toi et ouvre le cadeau dans le menu principal pour recevoir une Pierre Mega universelle, puis choisis une forme dans Limited Mega. Le cadeau est disponible pendant 30 jours."
});
G.I18n.register("it", {
  "changelog.149.new1": "Premi giornalieri: riscuoti una ricompensa ogni giorno dal calendario nel menu.",
  "changelog.149.new2": "Un regalo per la versione 1.49: accedi e apri il regalo nel menu principale per ricevere una Pietra Mega universale, poi scegli una forma in Limited Mega. Il regalo è disponibile per 30 giorni."
});
G.I18n.register("ja", {
  "changelog.149.new1": "デイリー報酬：メニューのカレンダーから毎日1つ報酬を受け取れます。",
  "changelog.149.new2": "バージョン1.49の記念ギフト：ログインしてメインメニューのギフトを開くと、ユニバーサル Mega ストーンを1個受け取れます。その後 Limited Mega でフォルムを選んでください。ギフトは30日間受け取れます。"
});
G.I18n.register("pt-BR", {
  "changelog.149.new1": "Prêmios diários: resgate uma recompensa todo dia no calendário do menu.",
  "changelog.149.new2": "Um presente pela versão 1.49: entre e abra o presente no menu principal para receber uma Pedra Mega universal, depois escolha uma forma no Limited Mega. O presente fica disponível por 30 dias."
});
G.I18n.register("tr", {
  "changelog.149.new1": "Günlük ödüller: menüdeki takvimden her gün bir ödül al.",
  "changelog.149.new2": "1.49 sürümü hediyesi: giriş yap ve ana menüdeki hediyeyi açarak bir Evrensel Mega Taşı al, sonra Limited Mega’da bir form seç. Hediye 30 gün boyunca alınabilir."
});
G.I18n.register("vi", {
  "changelog.149.new1": "Thưởng hằng ngày: nhận một phần thưởng mỗi ngày từ lịch trong menu.",
  "changelog.149.new2": "Quà mừng phiên bản 1.49: đăng nhập và mở hộp quà ở menu chính để nhận một Đá Mega phổ thông, rồi chọn một dạng trong Limited Mega. Quà có thể nhận trong 30 ngày."
});
G.I18n.register("zh", {
  "changelog.149.new1": "每日奖励：每天在菜单的日历中领取一份奖励。",
  "changelog.149.new2": "1.49版本礼物：登录后在主菜单打开礼物，即可获得一颗通用 Mega 石，然后到 Limited Mega 选择一种形态。礼物可在30天内领取。"
});
G.I18n.register("zh-Hant", {
  "changelog.149.new1": "每日獎勵：每天在選單的日曆中領取一份獎勵。",
  "changelog.149.new2": "1.49版本禮物：登入後在主選單打開禮物，即可獲得一顆通用 Mega 石，然後到 Limited Mega 選擇一種形態。禮物可在30天內領取。"
});
G.I18n.register("ru", {
  "changelog.155.chg1": "Классический интерфейс снова включён по умолчанию. Новый можно включить в настройках.",
  "changelog.155.chg2": "В новом интерфейсе плашки типов на главном экране читаются лучше, а меню паузы занимает весь экран.",
  "changelog.155.fix1": "Облачное сохранение правильно перезагружается после конфликта с сервером.",
  "changelog.153.fix1": "Облачные сохранения, которые перестали обновляться после ежедневной награды, восстанавливаются при входе в аккаунт. Ожидавшие награды приходят один раз.",
  "changelog.153.fix2": "Пока портал разлома или босса готовится, игра показывает сообщение об ожидании.",
  "changelog.152.new1": "Новый интерфейс во всей игре.",
  "changelog.151.new1": "За вечный режим теперь дают награды: пыль и билеты, с дневным лимитом.",
  "changelog.150.new1": "Вечный режим со своей таблицей рекордов.",
  "changelog.150.new2": "Сезоны.",
  "changelog.150.new3": "Финальные боссы регионов.",
  "changelog.150.new4": "В профиле видны избранные покемоны, Mega-формы и статистика.",
  "changelog.150.chg1": "В коопе оба игрока могут использовать Mega-эволюцию, а забег продолжается, если хост вышел.",
  "changelog.150.chg2": "В чате видны аватары и рамки.",
  "changelog.150.fix1": "Порталы разломов и боссов больше не подвешивают игру."
});
G.I18n.register("de", {
  "changelog.155.chg1": "Die klassische Oberfläche ist wieder Standard. Die neue Oberfläche kannst du in den Optionen einschalten.",
  "changelog.155.chg2": "Die neue Oberfläche hat besser lesbare Typ-Plaketten auf dem Hauptbildschirm und ein Pausenmenü im Vollbild.",
  "changelog.155.fix1": "Cloud-Spielstände werden nach einem Konflikt mit dem Server richtig neu geladen.",
  "changelog.153.fix1": "Cloud-Spielstände, die nach einer Tagesbelohnung nicht mehr aktualisiert wurden, werden beim Anmelden wiederhergestellt. Ausstehende Belohnungen kommen genau einmal an.",
  "changelog.153.fix2": "Riss- und Bossportale zeigen eine Wartemeldung, während sie vorbereitet werden.",
  "changelog.152.new1": "Eine neue Oberfläche im ganzen Spiel.",
  "changelog.151.new1": "Endlos-Läufe geben jetzt Belohnungen: Staub und Tickets, mit einem Tageslimit.",
  "changelog.150.new1": "Endlos-Modus mit eigener Rangliste.",
  "changelog.150.new2": "Saisons.",
  "changelog.150.new3": "Endbosse der Regionen.",
  "changelog.150.new4": "Profile zeigen deine Favoriten, Mega-Formen und Statistiken.",
  "changelog.150.chg1": "Im Koop können beide Spieler die Mega-Entwicklung nutzen, und der Lauf geht weiter, wenn der Host geht.",
  "changelog.150.chg2": "Der Chat zeigt Avatare und Rahmen.",
  "changelog.150.fix1": "Riss- und Bossportale frieren das Spiel nicht mehr ein."
});
G.I18n.register("es", {
  "changelog.155.chg1": "La interfaz clásica vuelve a ser la predeterminada. Puedes activar la nueva interfaz en Ajustes.",
  "changelog.155.chg2": "La nueva interfaz tiene etiquetas de tipo más claras en la pantalla principal y un menú de pausa a pantalla completa.",
  "changelog.155.fix1": "Las partidas guardadas en la nube se recargan bien tras un conflicto con el servidor.",
  "changelog.153.fix1": "Las partidas en la nube que dejaron de actualizarse tras una recompensa diaria se recuperan al iniciar sesión. Las recompensas pendientes se entregan una sola vez.",
  "changelog.153.fix2": "Los portales de grieta y de jefe muestran un mensaje de espera mientras se preparan.",
  "changelog.152.new1": "Una nueva interfaz en todo el juego.",
  "changelog.151.new1": "Las partidas de Infinito ahora dan recompensas: polvo y boletos, con un límite diario.",
  "changelog.150.new1": "Modo Infinito con su propia clasificación.",
  "changelog.150.new2": "Temporadas.",
  "changelog.150.new3": "Jefes finales de región.",
  "changelog.150.new4": "Los perfiles muestran tus favoritos, formas Mega y estadísticas.",
  "changelog.150.chg1": "En cooperativo, los dos jugadores pueden usar la evolución Mega, y la partida sigue si el anfitrión se va.",
  "changelog.150.chg2": "El chat muestra avatares y marcos.",
  "changelog.150.fix1": "Los portales de grieta y de jefe ya no congelan el juego."
});
G.I18n.register("fr", {
  "changelog.155.chg1": "L’interface classique est de nouveau activée par défaut. Tu peux activer la nouvelle interface dans les Réglages.",
  "changelog.155.chg2": "La nouvelle interface a des étiquettes de type plus lisibles sur l’écran principal et un menu de pause en plein écran.",
  "changelog.155.fix1": "Les sauvegardes cloud se rechargent correctement après un conflit avec le serveur.",
  "changelog.153.fix1": "Les sauvegardes cloud qui ne se mettaient plus à jour après une récompense du jour sont rétablies à la connexion. Les récompenses en attente sont remises une seule fois.",
  "changelog.153.fix2": "Les portails de faille et de boss affichent un message d’attente pendant leur préparation.",
  "changelog.152.new1": "Une nouvelle interface dans tout le jeu.",
  "changelog.151.new1": "Les parties en mode Infini donnent maintenant des récompenses : poussière et tickets, avec une limite par jour.",
  "changelog.150.new1": "Mode Infini avec son propre classement.",
  "changelog.150.new2": "Saisons.",
  "changelog.150.new3": "Boss finaux des régions.",
  "changelog.150.new4": "Les profils affichent tes favoris, tes formes Mega et tes statistiques.",
  "changelog.150.chg1": "En coopération, les deux joueurs peuvent utiliser l’évolution Mega, et la partie continue si l’hôte s’en va.",
  "changelog.150.chg2": "Le chat affiche les avatars et les cadres.",
  "changelog.150.fix1": "Les portails de faille et de boss ne figent plus le jeu."
});
G.I18n.register("it", {
  "changelog.155.chg1": "L’interfaccia classica è di nuovo quella predefinita. Puoi attivare la nuova interfaccia nelle Impostazioni.",
  "changelog.155.chg2": "La nuova interfaccia ha etichette dei tipi più leggibili nella schermata principale e un menu di pausa a schermo intero.",
  "changelog.155.fix1": "I salvataggi cloud si ricaricano correttamente dopo un conflitto con il server.",
  "changelog.153.fix1": "I salvataggi cloud che non si aggiornavano più dopo una ricompensa giornaliera si ripristinano quando accedi. Le ricompense in attesa vengono consegnate una sola volta.",
  "changelog.153.fix2": "I portali delle fratture e dei boss mostrano un messaggio di attesa mentre si preparano.",
  "changelog.152.new1": "Una nuova interfaccia in tutto il gioco.",
  "changelog.151.new1": "Le partite in Infinito ora danno ricompense: polvere e biglietti, con un limite giornaliero.",
  "changelog.150.new1": "Modalità Infinito con una classifica dedicata.",
  "changelog.150.new2": "Stagioni.",
  "changelog.150.new3": "Boss finali delle regioni.",
  "changelog.150.new4": "I profili mostrano i tuoi preferiti, le forme Mega e le statistiche.",
  "changelog.150.chg1": "In co-op entrambi i giocatori possono usare l’evoluzione Mega, e la partita continua se l’host esce.",
  "changelog.150.chg2": "La chat mostra avatar e cornici.",
  "changelog.150.fix1": "I portali delle fratture e dei boss non bloccano più il gioco."
});
G.I18n.register("ja", {
  "changelog.155.chg1": "クラシック画面が再び標準になりました。新しい画面は設定でオンにできます。",
  "changelog.155.chg2": "新しい画面では、メイン画面のタイプ表示が見やすくなり、一時停止メニューが全画面になりました。",
  "changelog.155.fix1": "サーバーとの競合のあと、クラウドセーブが正しく再読み込みされるようになりました。",
  "changelog.153.fix1": "デイリー報酬のあとに更新が止まったクラウドセーブは、ログインすると復旧します。保留中の報酬は一度だけ届きます。",
  "changelog.153.fix2": "裂け目とボスのポータルは、準備中に待機メッセージを表示します。",
  "changelog.152.new1": "ゲーム全体の画面が新しくなりました。",
  "changelog.151.new1": "エンドレスで報酬がもらえるようになりました。ダストとチケットで、1日の上限があります。",
  "changelog.150.new1": "専用ランキング付きのエンドレスモード。",
  "changelog.150.new2": "シーズン。",
  "changelog.150.new3": "各地方の最終ボス。",
  "changelog.150.new4": "プロフィールにお気に入り、Mega フォーム、統計が表示されます。",
  "changelog.150.chg1": "協力プレイでは両方のプレイヤーが Mega シンカでき、ホストが抜けてもランは続きます。",
  "changelog.150.chg2": "チャットにアバターとフレームが表示されます。",
  "changelog.150.fix1": "裂け目とボスのポータルでゲームが固まらなくなりました。"
});
G.I18n.register("pt-BR", {
  "changelog.155.chg1": "A interface clássica voltou a ser a padrão. Você pode ativar a nova interface em Opções.",
  "changelog.155.chg2": "A nova interface tem etiquetas de tipo mais legíveis na tela principal e um menu de pausa em tela cheia.",
  "changelog.155.fix1": "Os saves na nuvem são recarregados corretamente após um conflito com o servidor.",
  "changelog.153.fix1": "Os saves na nuvem que pararam de atualizar após uma recompensa diária se recuperam quando você entra na conta. As recompensas pendentes são entregues uma única vez.",
  "changelog.153.fix2": "Os portais de fenda e de chefe mostram uma mensagem de espera enquanto são preparados.",
  "changelog.152.new1": "Uma nova interface em todo o jogo.",
  "changelog.151.new1": "As partidas do Infinito agora dão recompensas: pó e bilhetes, com limite diário.",
  "changelog.150.new1": "Modo Infinito com ranking próprio.",
  "changelog.150.new2": "Temporadas.",
  "changelog.150.new3": "Chefes finais das regiões.",
  "changelog.150.new4": "Os perfis mostram seus favoritos, formas Mega e estatísticas.",
  "changelog.150.chg1": "No cooperativo, os dois jogadores podem usar a evolução Mega, e a partida continua se o anfitrião sair.",
  "changelog.150.chg2": "O chat mostra avatares e molduras.",
  "changelog.150.fix1": "Os portais de fenda e de chefe não travam mais o jogo."
});
G.I18n.register("tr", {
  "changelog.155.chg1": "Klasik arayüz yeniden varsayılan oldu. Yeni arayüzü Ayarlar’dan açabilirsin.",
  "changelog.155.chg2": "Yeni arayüzde ana ekrandaki tür etiketleri daha okunaklı, duraklatma menüsü ise tam ekran.",
  "changelog.155.fix1": "Bulut kayıtları, sunucuyla yaşanan bir çakışmadan sonra doğru şekilde yeniden yükleniyor.",
  "changelog.153.fix1": "Günlük ödülden sonra güncellenmeyen bulut kayıtları, giriş yaptığında düzeliyor. Bekleyen ödüller bir kez teslim edilir.",
  "changelog.153.fix2": "Yarık ve patron portalları hazırlanırken bir bekleme mesajı gösteriyor.",
  "changelog.152.new1": "Oyunun tamamında yeni bir arayüz.",
  "changelog.151.new1": "Sonsuz modu artık ödül veriyor: günlük sınırla toz ve bilet.",
  "changelog.150.new1": "Kendi sıralaması olan Sonsuz modu.",
  "changelog.150.new2": "Sezonlar.",
  "changelog.150.new3": "Bölgelerin son patronları.",
  "changelog.150.new4": "Profiller favorilerini, Mega formlarını ve istatistiklerini gösteriyor.",
  "changelog.150.chg1": "Ortak oyunda iki oyuncu da Mega evrim kullanabilir ve ev sahibi ayrılırsa oyun devam eder.",
  "changelog.150.chg2": "Sohbette avatarlar ve çerçeveler görünüyor.",
  "changelog.150.fix1": "Yarık ve patron portalları artık oyunu dondurmuyor."
});
G.I18n.register("vi", {
  "changelog.155.chg1": "Giao diện cổ điển lại là mặc định. Bạn có thể bật giao diện mới trong Cài đặt.",
  "changelog.155.chg2": "Giao diện mới có nhãn hệ dễ đọc hơn ở màn hình chính và menu tạm dừng toàn màn hình.",
  "changelog.155.fix1": "Bản lưu đám mây tải lại đúng sau khi xung đột với máy chủ.",
  "changelog.153.fix1": "Bản lưu đám mây ngừng cập nhật sau khi nhận thưởng hằng ngày sẽ được khôi phục khi bạn đăng nhập. Phần thưởng đang chờ được trao một lần.",
  "changelog.153.fix2": "Cổng khe nứt và cổng trùm hiện thông báo chờ trong lúc chuẩn bị.",
  "changelog.152.new1": "Giao diện mới trong toàn bộ trò chơi.",
  "changelog.151.new1": "Chế độ Vô tận giờ có phần thưởng: bụi và vé, với giới hạn mỗi ngày.",
  "changelog.150.new1": "Chế độ Vô tận với bảng xếp hạng riêng.",
  "changelog.150.new2": "Mùa giải.",
  "changelog.150.new3": "Trùm cuối của các vùng.",
  "changelog.150.new4": "Hồ sơ hiển thị mục yêu thích, dạng Mega và thống kê của bạn.",
  "changelog.150.chg1": "Trong chế độ hợp tác, cả hai người chơi đều có thể Tiến hóa Mega, và lượt chơi vẫn tiếp tục nếu chủ phòng rời đi.",
  "changelog.150.chg2": "Trò chuyện hiển thị ảnh đại diện và khung.",
  "changelog.150.fix1": "Cổng khe nứt và cổng trùm không còn làm treo trò chơi."
});
G.I18n.register("zh", {
  "changelog.155.chg1": "经典界面重新成为默认界面。你可以在设置中开启新界面。",
  "changelog.155.chg2": "新界面的主界面属性标签更清晰，暂停菜单改为全屏。",
  "changelog.155.fix1": "与服务器发生冲突后，云存档现在能正确重新加载。",
  "changelog.153.fix1": "领取每日奖励后停止更新的云存档，会在你登录时恢复。待领取的奖励只发放一次。",
  "changelog.153.fix2": "裂隙和首领传送门在准备时会显示等待提示。",
  "changelog.152.new1": "整个游戏换上了新界面。",
  "changelog.151.new1": "无尽模式现在有奖励：星尘和抽奖券，每日有上限。",
  "changelog.150.new1": "无尽模式，拥有独立排行榜。",
  "changelog.150.new2": "赛季。",
  "changelog.150.new3": "各地区的最终首领。",
  "changelog.150.new4": "个人资料会显示你的收藏、Mega形态和统计数据。",
  "changelog.150.chg1": "在合作模式中，两名玩家都可以进行Mega进化，房主离开后对局仍会继续。",
  "changelog.150.chg2": "聊天中会显示头像和边框。",
  "changelog.150.fix1": "裂隙和首领传送门不再让游戏卡死。"
});
G.I18n.register("zh-Hant", {
  "changelog.155.chg1": "經典介面重新成為預設介面。你可以在設定中開啟新介面。",
  "changelog.155.chg2": "新介面的主畫面屬性標籤更清晰，暫停選單改為全螢幕。",
  "changelog.155.fix1": "與伺服器發生衝突後，雲端存檔現在能正確重新載入。",
  "changelog.153.fix1": "領取每日獎勵後停止更新的雲端存檔，會在你登入時恢復。待領取的獎勵只發放一次。",
  "changelog.153.fix2": "裂隙和首領傳送門在準備時會顯示等待提示。",
  "changelog.152.new1": "整個遊戲換上了新介面。",
  "changelog.151.new1": "無盡模式現在有獎勵：星塵和抽獎券，每日有上限。",
  "changelog.150.new1": "無盡模式，擁有獨立排行榜。",
  "changelog.150.new2": "賽季。",
  "changelog.150.new3": "各地區的最終首領。",
  "changelog.150.new4": "個人資料會顯示你的收藏、Mega型態和統計資料。",
  "changelog.150.chg1": "在合作模式中，兩名玩家都可以進行Mega進化，房主離開後對局仍會繼續。",
  "changelog.150.chg2": "聊天中會顯示頭像和邊框。",
  "changelog.150.fix1": "裂隙和首領傳送門不再讓遊戲卡死。"
});
