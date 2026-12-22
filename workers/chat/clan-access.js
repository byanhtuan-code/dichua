// Atomic write admission: a kick/leave/link that commits first prevents a stale clan post.
// The Pages handler supplies a canonical identity and its authenticated membership epoch.
import { CHAT } from '../../server/chat-config.js';

export async function insertClanMessage(db, message, membershipId) {
  const clanId=message.channel.slice(5);
  if(typeof membershipId!=='string'||!/^[1-9]\d{0,18}$/.test(membershipId))return false;
  const result=await db.batch([
    db.prepare(`INSERT INTO chat_messages(id,channel,seq,account_id,nick,kind,text,payload,moment_key,filtered,gg,created_at)
      SELECT ?,?,?,?,?,'user',?,?,NULL,?,0,? FROM clan_members m JOIN clans c ON c.id=m.clan_id
      JOIN players p ON p.account_id=m.account_id
      WHERE m.account_id=? AND m.clan_id=? AND m.membership_id=? AND c.archived_at IS NULL AND p.banned=0
        AND NOT EXISTS(SELECT 1 FROM account_links WHERE google_id=m.account_id)`)
      .bind(message.id,message.channel,message.seq,message.accountId,message.nick,message.text,String(message.payload||''),message.filtered?1:0,message.at,
        message.accountId,clanId,membershipId),
    // In this sequential atomic batch, changes() belongs to the immediately preceding INSERT.
    db.prepare('DELETE FROM chat_messages WHERE channel=? AND seq<=? AND changes()=1').bind(message.channel,message.seq-CHAT.history)
  ]);
  return Number(result[0].meta?.changes)===1;
}
