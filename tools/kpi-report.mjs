// PARAHUB weekly product/health KPI snapshot.
// Usage: node tools/kpi-report.mjs [--json]
// Reads the configured SQLite database (PARAHUB_DATA_DIR) without changing data.
import { db } from '../server/db.js';

const json = process.argv.includes('--json');
const now = Date.now();
const DAY = 86_400_000;
const d7 = now - 7 * DAY;
const d14 = now - 14 * DAY;
const d30 = now - 30 * DAY;
const one = (sql, ...params) => db.prepare(sql).get(...params) || {};
const all = (sql, ...params) => db.prepare(sql).all(...params);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

const users = one(`SELECT
  COUNT(*) AS total,
  SUM(CASE WHEN moderation_status='approved' THEN 1 ELSE 0 END) AS approved,
  SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new7,
  SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END) AS prev7
FROM users WHERE is_demo=0`, d7, d14, d7);

const videos = one(`SELECT
  SUM(CASE WHEN v.moderation_status='approved' AND v.is_primary=1 THEN 1 ELSE 0 END) AS approved,
  SUM(CASE WHEN v.moderation_status='approved' AND v.is_primary=1 AND v.created_at >= ? THEN 1 ELSE 0 END) AS new7,
  SUM(CASE WHEN v.moderation_status='pending' THEN 1 ELSE 0 END) AS pending
FROM videos v JOIN users u ON u.id=v.user_id WHERE u.is_demo=0`, d7);
const demoVideos = one(`SELECT COUNT(*) AS c FROM videos v JOIN users u ON u.id=v.user_id WHERE u.is_demo=1 AND v.is_primary=1 AND v.moderation_status='approved'`).c;
const visible = one(`SELECT COUNT(DISTINCT u.id) AS c FROM users u JOIN videos v ON v.user_id=u.id AND v.is_primary=1
  WHERE u.is_demo=0 AND u.age>=18 AND u.discoverable=1 AND u.moderation_status='approved'
    AND u.featured_reels=1 AND u.name NOT LIKE 'Видео%Бот%' AND v.moderation_status='approved'`).c;

// Activation: real users from the last 30 days who uploaded an approved primary video.
const cohort = all(`SELECT u.id, u.created_at, MIN(v.created_at) AS first_video
  FROM users u LEFT JOIN videos v ON v.user_id=u.id AND v.moderation_status='approved' AND v.is_primary=1
  WHERE u.is_demo=0 AND u.created_at>=? GROUP BY u.id`, d30);
const activated = cohort.filter((r) => r.first_video && r.first_video >= r.created_at && r.first_video - r.created_at <= DAY).length;
const withVideo = cohort.filter((r) => r.first_video).length;

const activity = one(`SELECT
  SUM(CASE WHEN u.last_seen_at >= ? THEN 1 ELSE 0 END) AS active7,
  SUM(CASE WHEN u.last_seen_at >= ? AND EXISTS (SELECT 1 FROM videos v WHERE v.user_id=u.id AND v.is_primary=1 AND v.moderation_status='approved') THEN 1 ELSE 0 END) AS activeWithVideo7
FROM users u WHERE u.is_demo=0`, d7, d7);

const likes = one(`SELECT
  SUM(CASE WHEN l.created_at>=? THEN 1 ELSE 0 END) AS last7,
  SUM(CASE WHEN l.created_at>=? AND l.created_at<? THEN 1 ELSE 0 END) AS prev7,
  COUNT(DISTINCT CASE WHEN l.created_at>=? THEN l.liker_id END) AS likers7
FROM likes l JOIN users u ON u.id=l.liker_id WHERE u.is_demo=0`, d7, d14, d7, d7);
const mutual = one(`SELECT
  SUM(CASE WHEN a.created_at>=? OR b.created_at>=? THEN 1 ELSE 0 END) AS last7,
  COUNT(*) AS total
FROM likes a JOIN likes b ON b.liker_id=a.target_id AND b.target_id=a.liker_id AND a.liker_id < a.target_id
JOIN users u ON u.id=a.liker_id WHERE u.is_demo=0`, d7, d7);
const views = one(`SELECT COUNT(*) AS c FROM views w JOIN videos v ON v.id=w.video_id JOIN users u ON u.id=v.user_id
  WHERE u.is_demo=0 AND w.created_at>=?`, d7).c;

const dialogue = one(`SELECT
  (SELECT COUNT(*) FROM conversations c WHERE c.created_at>=?) AS new7,
  (SELECT COUNT(*) FROM conversations c WHERE c.created_at>=?
     AND (SELECT COUNT(DISTINCT m.sender_id) FROM messages m WHERE m.conversation_id=c.id)>=2) AS replied30,
  (SELECT COUNT(*) FROM conversations c WHERE c.created_at>=?) AS total30`, d7, d30, d30);
const messages = one(`SELECT COUNT(*) AS c FROM messages m JOIN users u ON u.id=m.sender_id WHERE u.is_demo=0 AND m.created_at>=?`, d7).c;
const hasRequests = Boolean(
  db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='requests'").get(),
);
const requests = hasRequests
  ? one(`SELECT
      (SELECT COUNT(*) FROM requests r JOIN users u ON u.id=r.user_id WHERE u.is_demo=0 AND r.status='active' AND r.expires_at>?) AS active,
      (SELECT COUNT(*) FROM requests r JOIN users u ON u.id=r.user_id WHERE u.is_demo=0 AND r.created_at>=?) AS new7,
      (SELECT COUNT(*) FROM request_responses r JOIN users u ON u.id=r.user_id WHERE u.is_demo=0 AND r.created_at>=?) AS responses7`, now, d7, d7)
  : { active: 0, new7: 0, responses7: 0 };
const hasScreenTests = Boolean(
  db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='screen_test_entries'").get(),
);
const hasScreenTestVotes = Boolean(
  db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='screen_test_votes'").get(),
);
const screenTests = hasScreenTests
  ? one(`SELECT COUNT(*) AS entries7 FROM screen_test_entries e JOIN users u ON u.id=e.user_id
      WHERE u.is_demo=0 AND e.created_at>=?`, d7)
  : { entries7: 0 };
const screenTestVotes = hasScreenTestVotes
  ? one(`SELECT COUNT(*) AS votes7 FROM screen_test_votes v JOIN users u ON u.id=v.voter_id
      WHERE u.is_demo=0 AND v.created_at>=?`, d7)
  : { votes7: 0 };
const hasMerchOrders = Boolean(
  db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='merch_orders'").get(),
);
const merchOrders = hasMerchOrders
  ? one(`SELECT
      COALESCE(SUM(CASE WHEN status='reserved' THEN 1 ELSE 0 END),0) AS reserved,
      COALESCE(SUM(CASE WHEN status='reserved' AND payment_method='prh' THEN price_prh ELSE 0 END),0) AS reservedPrh,
      COALESCE(SUM(CASE WHEN status='reserved' AND payment_method='rub' THEN 1 ELSE 0 END),0) AS reservedRub,
      COALESCE(SUM(CASE WHEN payment_method='prh' AND created_at>=? THEN price_prh ELSE 0 END),0) AS prhSpent7
    FROM merch_orders`, d7)
  : { reserved: 0, reservedPrh: 0, reservedRub: 0, prhSpent7: 0 };
const referrals7 = one(`SELECT COUNT(*) AS invites7,
  COALESCE(SUM(CASE WHEN reward_days > 0 THEN 1 ELSE 0 END),0) AS completed7,
  COALESCE(SUM(CASE WHEN reward_days > 0 THEN reward_days ELSE 0 END),0) AS rewardDays7
  FROM referrals WHERE created_at >= ?`, d7);
const hasReferralEvents = Boolean(
  db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='referral_events'").get(),
);
const referralEvents7 = hasReferralEvents
  ? one(`SELECT COALESCE(SUM(CASE WHEN source='qr' THEN 1 ELSE 0 END),0) AS qrScans7,
      COALESCE(SUM(CASE WHEN source='link' THEN 1 ELSE 0 END),0) AS linkVisits7
      FROM referral_events WHERE created_at >= ?`, d7)
  : { qrScans7: 0, linkVisits7: 0 };
const subs = one(`SELECT COUNT(DISTINCT s.user_id) AS active FROM subscriptions s JOIN users u ON u.id=s.user_id
  WHERE u.is_demo=0 AND s.status='active' AND (s.is_lifetime=1 OR s.expires_at>?)`, now).active;

const visits = one(`SELECT
  COUNT(*) AS hits,
  COUNT(DISTINCT visitor_id) AS uniques,
  COUNT(DISTINCT CASE WHEN visitor_id IN (SELECT visitor_id FROM analytics_visits WHERE created_at>=? AND created_at<?) THEN visitor_id END) AS returning_visitors
FROM analytics_visits WHERE created_at>=?`, d14, d7, d7);
const cities = all(`SELECT COALESCE(NULLIF(u.city,''),'—') AS city, COUNT(*) AS c
  FROM users u JOIN videos v ON v.user_id=u.id AND v.is_primary=1 AND v.moderation_status='approved'
  WHERE u.is_demo=0 AND u.discoverable=1 AND u.moderation_status='approved' AND u.featured_reels=1
  GROUP BY u.city ORDER BY c DESC LIMIT 5`);

const report = {
  generatedAt: new Date(now).toISOString(),
  supply: {
    realVisibleVideoProfiles: visible,
    realApprovedPrimaryVideos: videos.approved || 0,
    newVideos7: videos.new7 || 0,
    pendingVideos: videos.pending || 0,
    demoVideos,
    topCities: cities,
  },
  users: {
    realTotal: users.total || 0,
    approved: users.approved || 0,
    new7: users.new7 || 0,
    newPrev7: users.prev7 || 0,
    active7: activity.active7 || 0,
    activeWithVideo7: activity.activeWithVideo7 || 0,
  },
  activation: {
    cohort30: cohort.length,
    gotVideo30: withVideo,
    recordedWithin24h: activated,
    recordWithin24hPct: pct(activated, cohort.length),
  },
  engagement: {
    likes7: likes.last7 || 0,
    likesPrev7: likes.prev7 || 0,
    likers7: likes.likers7 || 0,
    views7: views,
    mutualPairs7: mutual.last7 || 0,
    mutualPairsTotal: mutual.total || 0,
    newConversations7: dialogue.new7 || 0,
    messages7: messages,
  },
  dialogue: {
    conversations30: dialogue.total30 || 0,
    twoWayConversations30: dialogue.replied30 || 0,
    replyRatePct: pct(dialogue.replied30, dialogue.total30),
  },
  money: { activeSubscribers: subs },
  requests: { active: requests.active || 0, new7: requests.new7 || 0, responses7: requests.responses7 || 0 },
  screenTests: { entries7: screenTests.entries7 || 0, votes7: screenTestVotes.votes7 || 0 },
  merch: {
    reserved: merchOrders.reserved || 0,
    reservedRub: merchOrders.reservedRub || 0,
    reservedPrh: merchOrders.reservedPrh || 0,
    prhSpent7: merchOrders.prhSpent7 || 0,
  },
  referrals: {
    invites7: referrals7.invites7 || 0,
    completed7: referrals7.completed7 || 0,
    rewardDays7: referrals7.rewardDays7 || 0,
    qrScans7: referralEvents7.qrScans7 || 0,
    linkVisits7: referralEvents7.linkVisits7 || 0,
  },
  traffic: {
    visits7: visits.hits || 0,
    uniqueVisitors7: visits.uniques || 0,
    returningVisitors7: visits.returning_visitors || 0,
  },
  warnings: [],
};

if (visible < 20) report.warnings.push('Ликвидность критическая: меньше 20 видимых реальных видео. Не масштабировать платный трафик — сначала пригласить авторов.');
if (cohort.length >= 10 && report.activation.recordWithin24hPct < 20) report.warnings.push('Меньше 20% новых пользователей записывают видео за 24 часа — упростить онбординг записи.');
if (dialogue.total30 >= 10 && report.dialogue.replyRatePct < 50) report.warnings.push('Меньше половины диалогов получают ответы обоих участников — работать над первым сообщением и уведомлениями.');
if (report.money.activeSubscribers === 0) report.warnings.push('Нет активных платных подписок. Сначала проверить ценность бесплатного контакта, затем упаковку PARAHUB+.');

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`\nPARAHUB · KPI на ${report.generatedAt}\n`);
  console.log('ПРЕДЛОЖЕНИЕ');
  console.log(`  Реальных видимых видео: ${report.supply.realVisibleVideoProfiles} (цель первого этапа: 50–100)`);
  console.log(`  Реальных одобренных видео всего: ${report.supply.realApprovedPrimaryVideos}; новых за 7 дней: ${report.supply.newVideos7}`);
  console.log(`  На модерации видео: ${report.supply.pendingVideos}; демо-видео: ${report.supply.demoVideos}`);
  console.log('  Города: ' + (cities.map((c) => `${c.city} ${c.c}`).join(', ') || '—'));
  console.log('\nПОЛЬЗОВАТЕЛИ И АКТИВАЦИЯ');
  console.log(`  Реальных пользователей: ${report.users.realTotal}; новых 7д: ${report.users.new7} (пред. период ${report.users.newPrev7}); активны 7д: ${report.users.active7}`);
  console.log(`  Видео за 24ч среди новых за 30д: ${activated}/${cohort.length} (${report.activation.recordWithin24hPct}%)`);
  console.log(`  Вовлечение: лайков 7д ${report.engagement.likes7} (пред. ${report.engagement.likesPrev7}), взаимных пар 7д ${report.engagement.mutualPairs7}, просмотров 7д ${report.engagement.views7}`);
  console.log(`  Диалоги: новых 7д ${report.engagement.newConversations7}, сообщений 7д ${report.engagement.messages7}`);
  console.log(`  Запросы: активных ${report.requests.active}, новых 7д ${report.requests.new7}, откликов 7д ${report.requests.responses7}`);
  console.log(`  Кинопробы недели: новых участий 7д ${report.screenTests.entries7}, голосов 7д ${report.screenTests.votes7}`);
  console.log(`  Мерч: активных броней ${report.merch.reserved} (₽ ${report.merch.reservedRub}, PRH ${report.merch.reservedPrh}), списано PRH 7д ${report.merch.prhSpent7}`);
  console.log(`  Рефералы: приглашено 7д ${report.referrals.invites7}, дошли до награды ${report.referrals.completed7} (+${report.referrals.rewardDays7} дней), QR-сканов 7д ${report.referrals.qrScans7}, переходов по ссылке 7д ${report.referrals.linkVisits7}`);
  console.log(`  Переписка с ответом обоих участников за 30д: ${report.dialogue.twoWayConversations30}/${report.dialogue.conversations30} (${report.dialogue.replyRatePct}%)`);
  console.log(`\nДЕНЬГИ И ТРАФИК`);
  console.log(`  Активных подписчиков: ${report.money.activeSubscribers}`);
  console.log(`  Визиты 7д: ${report.traffic.visits7}, уникальных ${report.traffic.uniqueVisitors7}, вернувшихся ${report.traffic.returningVisitors7}`);
  if (report.warnings.length) {
    console.log('\nЧТО ДЕЛАТЬ В ПЕРВУЮ ОЧЕРЕДЬ');
    for (const warning of report.warnings) console.log('  • ' + warning);
  }
  console.log();
}
