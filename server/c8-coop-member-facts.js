// Correlated to the immutable guest right `r`; shared outcome authority stays with the native HOST winner.
export const MEMBER_FACT_ROWS=`SELECT s.instance,json_extract(d.value,'$[1]') AS defeated_at,s.host_admission,h.native_nonce,h.payload_hash
 FROM c8_coop_participants p
 JOIN c8_mega_admissions m ON m.id=p.admission AND m.account_id=p.account_id AND m.original_subject=p.original_subject AND m.save_created=p.save_created AND m.mode='coop-member'
 JOIN c8_coop_encounter_participants s ON s.participant_admission=p.admission AND s.account_id=p.account_id AND s.original_subject=p.original_subject AND s.save_created=p.save_created AND s.room=p.room AND s.run=p.run
 JOIN c8_mega_encounters e ON e.id=s.instance AND e.admission=s.host_admission
 JOIN c8_coop_admission_bindings b ON b.admission=s.host_admission AND b.parent_key=p.parent_key AND b.room=s.room AND b.run=s.run
 JOIN c8_coop_claim_receipts h ON h.admission=s.host_admission AND h.room=s.room AND h.run=s.run
 JOIN c8_mega_admissions a ON a.id=h.admission AND a.account_id=h.account_id AND a.original_subject=h.original_subject AND a.save_created=h.save_created AND a.mode='coop-host' AND a.state='accepted' AND a.finish_id=h.finish_id AND a.payload_hash=h.payload_hash AND a.native_nonce=h.native_nonce
 JOIN c8_coop_finalizations n ON n.admission_id=h.admission AND n.room=h.room AND n.run=h.run AND n.account_id=h.account_id AND n.original_host=h.original_subject AND n.finish_id=h.finish_id AND n.payload_hash=h.payload_hash AND n.nonce=h.native_nonce
 JOIN json_each(h.receipt,'$.defeats') d ON json_extract(d.value,'$[0]')=s.instance
 WHERE p.admission=r.admission AND p.account_id=r.account_id AND p.original_subject=r.original_subject AND p.save_created=r.save_created AND p.room=r.room AND p.run=r.run
 AND json_extract(e.descriptor,'$.mega')=1 AND json_extract(e.descriptor,'$.catalogRevision')=a.catalog_revision
 AND json_extract(h.receipt,'$.accepted')=1 AND json_extract(h.receipt,'$.admission')=h.admission AND json_extract(h.receipt,'$.finishId')=h.finish_id
 AND json_type(d.value,'$[1]')='integer' AND json_extract(d.value,'$[1]')>=e.spawn_sim_ms AND json_extract(d.value,'$[1]')<=json_extract(h.receipt,'$.elapsedMs')
 ORDER BY s.instance`;
export const MEMBER_FACT_JSON=`(SELECT json_group_array(json_array(instance,defeated_at,host_admission,native_nonce,payload_hash)) FROM (${MEMBER_FACT_ROWS}))`;
