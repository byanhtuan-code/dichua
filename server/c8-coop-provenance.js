// Server-recorded native link provenance, never a client ownership assertion or a replacement auth pipeline.
export const originLinkState=bound=>JSON.stringify(JSON.parse(bound.lineage).filter(([name])=>['account_links','link_events','password_aliases'].includes(name)).map(([name,rows])=>[name,rows||[]]));
export function nativeChoiceSql(tables){
  const tg=['link_events','account_links'].every(t=>tables.has(t))?`(q.native_kind='tg' AND EXISTS(SELECT 1 FROM link_events e JOIN account_links l ON l.google_id=e.google_id AND l.tg_id=e.tg_id AND l.linked_at=e.at
    WHERE e.code_hash=q.native_id AND e.tg_id=q.canonical AND e.google_id=CASE WHEN q.chosen_source=q.canonical THEN q.losing_source ELSE q.chosen_source END
      AND e.keep=CASE WHEN q.chosen_source=q.canonical THEN 'tg' ELSE 'web' END AND e.archive_id=q.archive_id AND e.at=q.at))`:'0';
  const password=['password_provider_receipts','password_aliases'].every(t=>tables.has(t))?`(q.native_kind='password' AND EXISTS(SELECT 1 FROM password_provider_receipts p JOIN password_aliases a ON a.source=p.source AND a.target=p.target AND a.linked_at=p.committed_at
    WHERE p.token=q.native_id AND p.target=q.canonical AND p.source=CASE WHEN q.chosen_source=q.canonical THEN q.losing_source ELSE q.chosen_source END AND p.committed_at=q.at))`:'0';
  return `(${tg} OR ${password})`;
}
