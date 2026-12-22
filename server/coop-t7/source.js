import { bad, validId } from '../../workers/coop/common.js';
import { key } from './model.js';

// The opaque credit line is a separate shared-ledger identity, not part of this source key.
export function participantSourceKey(runId, slotId) {
  if (!validId(runId) || !validId(slotId)) bad('source-identity');
  return 'coop:' + runId + ':' + slotId;
}

// Registration/slot allocation belongs to the shared adapter. This only validates its stored reference.
export function registeredParticipantSource(row, runId, memberUid) {
  if (!row || row.run_id !== runId || row.member_uid !== memberUid) bad('source-binding');
  const sourceKey = participantSourceKey(runId, row.slot_id);
  if (row.source_key !== sourceKey) bad('source-binding');
  return Object.freeze({ runId, slotId: row.slot_id, sourceKey });
}

// The caller is server code with a reviewed policy definition. No HTTP policy is accepted here.
// This freezes a definition; it neither calculates a reward nor registers a shared adapter.
export function rewardPolicySnapshot(policy) {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy) || !key(policy.version)) bad('reward-policy');
  let payload;
  try {
    payload = JSON.stringify(policy, (_name, value) => {
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol' ||
          (typeof value === 'number' && !Number.isFinite(value))) throw Error('non-json-policy');
      return value;
    });
  } catch { bad('reward-policy'); }
  return Object.freeze({ version: policy.version, payload });
}

export function sameRewardPolicy(storedVersion, storedPayload, serverPolicy) {
  if (!serverPolicy || typeof storedPayload !== 'string') return false;
  const expected = rewardPolicySnapshot(serverPolicy);
  return storedVersion === expected.version && storedPayload === expected.payload;
}
