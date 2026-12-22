/* Native policy-accepted client claims. This is not server-observed combat.
 * Keep each typed finish in its own durable record, outside the native score queue. */
G.C8MegaClaims = (() => {
  const PREFIX = 'pt.c8.mega.claim.v1.', ID = /^[a-f0-9]{32}$/;
  const ENCOUNTER_WAIT_MS = 6000;
  const copy = value => JSON.parse(JSON.stringify(value));
  const DELIVERY_PROTOCOL = 'native-daily-original/v1';
  const DELIVERY_FIELDS = ['protocol', 'id', 'admission', 'created', 'finishId'];
  const daily = record => ['daily-ranked', 'daily-training'].includes(record.mode);
  const host = record => record.mode === 'coop-host';
  const member = record => record.mode === 'coop-member';
  const coop = record => host(record) || member(record);
  const MODES = ['ordinary-solo', 'daily-ranked', 'daily-training', 'coop-host', 'coop-member'];
  const canonicalDelivery = record => record.mode === 'daily-ranked' && record.admission?.deliveryProtocol === DELIVERY_PROTOCOL;
  const endpoint = record => daily(record) ? '/api/mega-daily' : '/api/mega-run';
  function create(io) {
    let current = null, generation = 0, preparation = null;
    const enabled = mode => ['coop-host', 'coop-member'].includes(mode) || typeof io.enabled !== 'function' || io.enabled() === true;
    const bindings = new WeakMap(), pendingEncounters = new WeakMap();
    const same = record => {
      const identity = io.identity();
      return identity && identity.owner === record.owner && identity.created === record.created;
    };
    const live = token => current === token && !token.ended && same(token.record);
    const save = record => {
      const key = PREFIX + record.requestId, text = JSON.stringify(record);
      io.storage.setItem(key, text);
      if (io.storage.getItem(key) !== text) throw Error('claim-storage');
    };
    async function prepare(record) {
      if (!enabled(record.mode)) return false;
      if (!same(record) && io.refresh) await io.refresh();
      if (!same(record) || !await io.flush()) return false;
      if (io.refresh) await io.refresh();
      return same(record);
    }
    async function coopRequest(record, op, input) {
      if (member(record)) return io.memberRequest ? io.memberRequest(op, copy(input), record) : null;
      return io.coopRequest ? io.coopRequest(op, copy(input)) : null;
    }
    async function admit(record, forCancellation = false) {
      if (!enabled(record.mode)) return null;
      if (record.admission) return record.admission;
      if ((record.disabled && !(daily(record) && record.disabled === 'pending-limit')) || !await prepare(record)) return null;
      if (record.cancelled && !record.nativeFinish && !forCancellation) return null;
      if (coop(record)) {
        record.startAttempted = true;
        // A refusal belongs to the attempt that earned it: the next press must not repeat an old `pending-limit` after
        // a network break, so the previous answer is dropped before the request and the new one (if any) replaces it.
        delete record.startAnswer; save(record);
        const response = await coopRequest(record, 'start', { room: record.room, runId: record.runId,
          requestId: record.requestId, created: record.created });
        const admission = response?.body?.admission;
        if (response?.status === 200 && response.body?.ok === true && ID.test(admission?.id) && admission.created === record.created &&
            admission.mode === record.mode && typeof admission.region === 'string' &&
            ['admitted', 'accepted', 'rejected', 'cancelled', 'abandoned'].includes(admission.state) &&
            (host(record) ? typeof admission.catalogRevision === 'string' && typeof admission.policyRevision === 'string' :
              response.body.participationRecorded === true)) {
          record.admission = copy(admission); record.region = admission.region;
          record.startAnswer = copy(response.body); delete record.disabled;
        } else if (response?.body && typeof response.body === 'object') {
          // Keep the server's own refusal with the attempt: the provider names `pending-limit` from it, and Copy
          // diagnostics shows the raw code. `disabled` stays untouched here, so the same press can be repeated.
          record.startAnswer = copy(response.body);
        }
        save(record); // Late/abandoned UI completions still belong to this original journal.
        return record.admission || null;
      }
      if (record.mode === 'daily-ranked' && !record.day) {
        const config = await io.dailyConfig();
        if (config?.status !== 200 || !config.body?.day || !same(record)) return null;
        record.day = config.body.day; save(record);
      }
      if (record.mode === 'daily-ranked' && !record.nativeStartAttempted) {
        record.nativeStartAttempted = true; save(record);
        const native = await io.dailyStart(); // Existing native ranked try consumption, never training/ordinary fallback.
        if (native?.status === 200 && native.body?.ranked === true && native.body.config?.day === native.body.day) record.day = native.body.day;
        else if (native?.status) { record.disabled = 'ranked-unavailable'; save(record); return null; }
        save(record);
      }
      if (!same(record) || (record.cancelled && !record.nativeFinish && !forCancellation)) return null;
      record.startAttempted = true; save(record);
      const startBody = daily(record) ? { action: 'start', mode: record.mode, requestId: record.requestId, created: record.created,
        ...(record.mode === 'daily-ranked' ? { day: record.day,
          ...(record.deliveryProtocolRequested ? { deliveryProtocol: record.deliveryProtocolRequested } : {}) } : {}) } : {
        action: 'start', v: 1, requestId: record.requestId, created: record.created,
        mode: 'ordinary-solo', region: record.region
      };
      const response = await io.request(endpoint(record), startBody);
      const admission = response?.body?.admission;
      if (response?.status === 409 && response.body?.error === 'pending-limit') record.disabled = 'pending-limit';
      else if (daily(record) && response?.status === 200 && ID.test(admission?.id) && admission.created === record.created && admission.mode === record.mode &&
          admission.config?.day === admission.day && admission.config.region === admission.region && G.DEX_BY[admission.config.partner] &&
          (!record.deliveryProtocolRequested || admission.deliveryProtocol === null || admission.deliveryProtocol === DELIVERY_PROTOCOL) &&
          (record.mode === 'daily-ranked' ? admission.parentId === admission.day : ID.test(admission.parentId))) {
        record.admission = copy(admission); record.region = admission.region; delete record.disabled; save(record);
      } else if (!daily(record) && response?.status === 200 && ID.test(admission?.id) && admission.created === record.created &&
          admission.mode === 'ordinary-solo' && admission.region === record.region) record.admission = copy(admission);
      save(record); // Also retain a late/cancelled response under its original owner.
      return record.admission || null;
    }
    function cancel() {
      invalidatePreparation();
      const previous = current;
      current = null;
      if (previous) {
        previous.ended = true; previous.record.cancelled = true;
        try { save(previous.record); } catch { /* Keep the prior durable record; never arm this cancelled token. */ }
      }
    }
    function invalidatePreparation() { generation++; preparation = null; }
    async function beginReady(options) {
      if (!enabled(options.mode)) { invalidatePreparation(); return null; }
      if (options.recoveryOnly === true) invalidatePreparation();
      else cancel();
      if (!MODES.includes(options.mode)) return null;
      const pending = preparation = { generation, line: io.line?.() };
      try {
        if (io.refresh) await io.refresh(); // Actual native profile supplies historyKey before begin.
        if (pending.generation !== generation || (io.line && pending.line !== io.line())) return null;
        return begin(options);
      } catch { return null; }
      finally { if (preparation === pending) preparation = null; }
    }
    function recoverMemberToken(options) {
      if (Object.keys(options).sort().join('|') !== 'mode|recoveryOnly|room|runId' || options.mode !== 'coop-member' ||
          options.recoveryOnly !== true || ![options.room, options.runId].every(value => ID.test(value || ''))) return null;
      const identity = io.identity();
      if (!identity || !ID.test(identity.owner || '') || !Number.isSafeInteger(identity.created) || identity.created < 0) return null;
      const matches = [];
      for (let i = 0; i < io.storage.length; i++) {
        const key = io.storage.key(i);
        if (!key?.startsWith(PREFIX)) continue;
        let record;
        try { record = JSON.parse(io.storage.getItem(key)); } catch { return null; }
        if (record?.mode !== 'coop-member' || record.room !== options.room || record.runId !== options.runId ||
            record.owner !== identity.owner || record.created !== identity.created) continue;
        matches.push({ key, record });
      }
      if (matches.length !== 1) return null;
      const { key, record } = matches[0], admission = record.admission;
      if (record.v !== 1 || !ID.test(record.requestId || '') || key !== PREFIX + record.requestId ||
          !ID.test(admission?.id || '') || admission.created !== record.created || admission.mode !== 'coop-member' ||
          !['admitted', 'accepted'].includes(admission.state) || record.disabled || record.cancelRequested || record.cancelReceipt || record.finish) return null;
      if (record.receipt && !memberReceipt(record, record.receipt)) return null;
      if (admission.state === 'accepted' && !record.receipt) return null;
      invalidatePreparation();
      if (current) current.ended = true; // Detach memory only; never rewrite original journal evidence on lookup.
      const token = current = { record, ended: !!record.receipt, pending: 0, serial: Promise.resolve(), recoveryOnly: true };
      token.ready = Promise.resolve(copy(admission));
      return token; // No save, new ID, flush, registration, claim or admission authority is created here.
    }
    function begin(options) {
      if (!enabled(options.mode)) return null;
      if (options.recoveryOnly === true) return recoverMemberToken(options);
      const { mode, region, room, runId, requestId } = options;
      cancel();
      const identity = io.identity();
      if (!MODES.includes(mode) || !identity || !ID.test(identity.owner) || !Number.isSafeInteger(identity.created)) return null;
      const cooperative = ['coop-host', 'coop-member'].includes(mode);
      if (cooperative && ![room, runId, requestId].every(value => ID.test(value || ''))) return null;
      let retained = null;
      if (cooperative) {
        try { retained = JSON.parse(io.storage.getItem(PREFIX + requestId)); } catch { return null; }
        if (retained && (retained.v !== 1 || retained.owner !== identity.owner || retained.created !== identity.created ||
            retained.mode !== mode || retained.room !== room || retained.runId !== runId)) return null;
      }
      const record = retained || { v: 1, owner: identity.owner, created: identity.created, mode, region,
        requestId: cooperative ? requestId : io.id(), entries: [], defeats: [], riftOrdinal: 0, startAttempted: false,
        ...(cooperative ? { room, runId } : {}),
        ...(mode === 'daily-ranked' ? { deliveryProtocolRequested: DELIVERY_PROTOCOL } : {}) };
      if (!ID.test(record.requestId)) throw Error('claim-id');
      if (cooperative) delete record.cancelled; // Local detachment never revives a server-terminal admission.
      if (retained && (record.nativeFinish || record.finish || record.receipt || record.cancelReceipt || record.cancelRequested)) return null;
      try { save(record); } catch { return null; } // No admission without durable retry identity.
      const token = current = { record, ended: false, pending: 0, serial: Promise.resolve() };
      token.ready = admit(record).catch(() => null);
      return token;
    }
    async function encounter(token, kind, nativeSlot, spawnSimTimeMs) {
      if (!token || current !== token || token.ended || member(token.record) || !['ordinary', 'rift'].includes(kind)) return null;
      if (!Number.isSafeInteger(nativeSlot) || nativeSlot < 1 || !Number.isSafeInteger(spawnSimTimeMs) || spawnSimTimeMs < 0) throw Error('claim-slot');
      // HOTFIX-rift: the entry is journaled when the encounter happens, admitted or not, so the journal order is the
      // order the server must see. Every earlier entry the server may not have recorded is replayed below first.
      let entry = token.record.entries.find(e => e.kind === kind && e.nativeSlot === nativeSlot);
      if (!entry) {
        entry = { entryId: io.id(), kind, nativeSlot, spawnSimTimeMs };
        token.record.entries.push(entry);
        try { save(token.record); } catch { return null; }
      }
      if (entry.stale) return null;
      if (pendingEncounters.has(entry)) return pendingEncounters.get(entry);
      token.pending++;
      const operation = token.serial.then(async () => {
        await token.ready;
        if (entry.stale) return null;
        const record = token.record;
        const admitted = record.admission?.state === 'admitted' && same(record);
        if (!enabled(record.mode) || (!admitted && !await prepare(record))) return null;
        if (entry.stale || !live(token)) return null;
        const admission = await admit(record);
        if (!admission || entry.stale || !live(token)) return null;
        const issue = async e => {
          const input = { admission: admission.id, entryId: e.entryId, kind: e.kind, nativeSlot: e.nativeSlot, spawnSimTimeMs: e.spawnSimTimeMs };
          return host(record) ? await io.issueHostEncounter?.(copy(input), record) :
            await io.request(endpoint(record), { action: 'encounter', ...(!daily(record) ? { v: 1 } : {}), ...input });
        };
        if (!entry.instance) {
          if ((!admitted && !await prepare(record)) || entry.stale || !live(token)) return null;
          // An earlier encounter already played plain. Its original entry ID is replayed: the server answers its stored
          // row, or records it now, so the slot order matches. It is marked stale and is never armed or claimed.
          for (const e of record.entries) {
            if (e === entry) break;
            if (e.instance) continue;
            const prior = await issue(e);
            if (!live(token)) return null;
            if (prior?.status !== 200 || !ID.test(prior.body?.instance)) return null;
            e.instance = prior.body.instance; e.stale = true;
            if (prior.body.descriptor) e.descriptor = copy(prior.body.descriptor);
            save(record);
            if (entry.stale) return null;
          }
          const response = await issue(entry);
          if (!live(token)) return null;
          const descriptor = response?.body?.descriptor;
          if (response?.status !== 200 || !ID.test(response.body?.instance) || !descriptor ||
              (!daily(record) ? descriptor.catalogRevision !== admission.catalogRevision :
                typeof descriptor.catalogRevision !== 'string' || (!!record.catalogRevision && descriptor.catalogRevision !== record.catalogRevision)) || descriptor.kind !== kind ||
              descriptor.nativeSlot !== nativeSlot || descriptor.spawnSimTimeMs !== entry.spawnSimTimeMs || typeof descriptor.mega !== 'boolean') return null;
          if (kind === 'rift' && !G.DEX_BY[descriptor.dex]?.leg) return null;
          if (descriptor.mega && !G.MEGAS.some(m => m.key === descriptor.key && m.dex === descriptor.dex && m.form === descriptor.form && m.kind === descriptor.titleKind)) return null;
          if (daily(record)) record.catalogRevision = descriptor.catalogRevision;
          // Keep a valid late receipt for slot ordering. A timed-out entry remains stale and cannot arm.
          entry.instance = response.body.instance; entry.descriptor = copy(descriptor); save(record);
        }
        return live(token) && !entry.stale ? copy(entry) : null;
      });
      token.serial = operation.catch(() => null);
      let timer;
      const deadline = new Promise(resolve => {
        timer = setTimeout(() => {
          // Keep the original entry ID for ordered replay. The expired slot can never arm a Mega.
          if (!entry.instance) {
            entry.stale = true;
            try { save(token.record); } catch { /* The in-memory slot stays stale. */ }
          }
          resolve(null);
        }, ENCOUNTER_WAIT_MS);
      });
      const result = Promise.race([token.serial, deadline]);
      pendingEncounters.set(entry, result);
      try { return await result; } finally { clearTimeout(timer); pendingEncounters.delete(entry); token.pending--; }
    }
    function nextRift(token) {
      if (!token || current !== token || token.ended) return null;
      // HOTFIX-rift: the next rift slot follows the journal, not a counter that also counted unjournaled portals.
      token.record.riftOrdinal = token.record.entries.filter(e => e.kind === 'rift').length + 1; save(token.record);
      return token.record.riftOrdinal;
    }
    function arm(token, enemy, issued) {
      if (!token || !live(token) || member(token.record) || (host(token.record) && io.hostActive && !io.hostActive(token.record)) || !issued || bindings.has(enemy)) return false;
      const entry = token.record.entries.find(e => e.instance === issued.instance);
      if (!entry?.descriptor || entry.stale || JSON.stringify(entry.descriptor) !== JSON.stringify(issued.descriptor)) return false;
      const d = entry.descriptor;
      if (d.dex && enemy.def?.dex !== d.dex) return false;
      if (d.mega) {
        const form = G.MEGAS.find(m => m.key === d.key && m.dex === d.dex && m.form === d.form && m.kind === d.titleKind);
        if (!form) return false;
        G.Mega.arm(enemy, form);
      }
      bindings.set(enemy, { token, instance: entry.instance });
      return true;
    }
    function defeated(enemy, simulationMs) {
      const bound = bindings.get(enemy);
      if (!bound || current !== bound.token || bound.token.ended || !enemy.dead || enemy.remote || !enemy.mega || !enemy.def?.dex) return false;
      const record = bound.token.record;
      if (host(record) && io.hostActive && !io.hostActive(record)) return false;
      const entry = record.entries.find(e => e.instance === bound.instance);
      if (!entry?.descriptor.mega || enemy.mega.key !== entry.descriptor.key ||
          !Number.isSafeInteger(simulationMs) || simulationMs < entry.spawnSimTimeMs) return false;
      if (!record.defeats.some(d => d.instance === bound.instance)) {
        record.defeats.push({ instance: bound.instance, defeatedAtMs: simulationMs }); save(record);
      }
      return true;
    }
    function deliveryIdentity(record, value) {
      if (!value || value.protocol !== DELIVERY_PROTOCOL || !ID.test(value.id) || value.admission !== record.admission?.id ||
          value.created !== record.created || value.finishId !== record.finish?.megaClaim?.finishId) return null;
      const identity = Object.fromEntries(DELIVERY_FIELDS.map(key => [key, value[key]]));
      if (record.delivery?.identity && !DELIVERY_FIELDS.every(key => identity[key] === record.delivery.identity[key])) return null;
      return identity;
    }
    function observeDelivery(record, value) {
      const identity = deliveryIdentity(record, value);
      if (!identity || !['committed', 'acknowledged'].includes(value.state) || !Number.isSafeInteger(value.creditedRevision) ||
          value.creditedRevision < 1 || !Number.isSafeInteger(value.revision) || value.revision < value.creditedRevision ||
          (record.delivery?.creditedRevision !== undefined && record.delivery.creditedRevision !== value.creditedRevision)) return false;
      record.delivery = { ...record.delivery, identity, creditedRevision: value.creditedRevision,
        stage: record.delivery?.stage || 'delivery-pending' };
      return true; // Never persist a second canonical wallet copy in the claims journal.
    }
    function hostReceipt(record, receipt) {
      const finish = record.finish;
      return finish && receipt?.accepted === true && receipt.admission === finish.admissionId &&
        receipt.finishId === finish.finishId && receipt.room === finish.room && receipt.run === finish.runId &&
        receipt.elapsedMs === finish.elapsedMs && receipt.catalogRevision === record.admission.catalogRevision &&
        receipt.policyRevision === record.admission.policyRevision &&
        receipt.assurance === record.admission.policyRevision &&
        JSON.stringify(receipt.defeats) === JSON.stringify(finish.defeats.map(d => [d.instance, d.defeatedAtMs]).sort((a,b) => a[0].localeCompare(b[0])));
    }
    function memberReceipt(record, receipt) {
      return receipt?.accepted === true && receipt.admission === record.admission?.id && ID.test(receipt.claimId || '') &&
        receipt.room === record.room && receipt.run === record.runId && receipt.assurance === 'policy-accepted-client-claim/1' &&
        typeof receipt.sourceEarned === 'boolean' &&
        Array.isArray(receipt.defeats) && receipt.defeats.every(d => Array.isArray(d) && d.length === 2 &&
          ID.test(d[0]) && Number.isSafeInteger(d[1]) && d[1] >= 0);
    }
    async function recoverMember(record) {
      if (!member(record) || record.receipt || record.cancelReceipt || !record.admission || !same(record)) return null;
      const evidence = await coopRequest(record, 'evidence', { admission: record.admission.id });
      if (evidence?.body) { record.memberEvidence = copy(evidence.body); save(record); }
      const proof = evidence?.body;
      if (evidence?.status !== 200 || !same(record) || proof?.participationRecorded !== true ||
          proof.admission?.id !== record.admission.id || proof.admission.room !== record.room || proof.admission.run !== record.runId ||
          !Array.isArray(proof.instances) || !proof.instances.some(e => ID.test(e.instance || '') && e.sharedAccepted === true)) return evidence;
      record.claimRequested = true; save(record); // Selector only; no peer/client defeat authority.
      const response = await coopRequest(record, 'claim', { admission: record.admission.id });
      if (response?.body) record.memberAnswer = copy(response.body);
      if (response?.status === 200 && memberReceipt(record, response.body?.receipt)) record.receipt = copy(response.body.receipt);
      if (response?.abandoned) record.lastUiAbandoned = true;
      save(record); // Original accepted receipt survives late leave/session/account UI changes.
      return response;
    }
    async function send(record) {
      if (member(record)) return recoverMember(record);
      if (host(record)) {
        if (!record.nativeFinish || record.receipt || !same(record)) return null;
        const admission = record.admission;
        if (!admission) return null; // Permanent finish replay never starts/requeues a cleared native run.
        if (!record.finish) {
          const elapsedMs = record.nativeFinish.elapsedMs;
          if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > 3600000) return null;
          record.finish = { room: record.room, runId: record.runId, finishId: admission.id, admissionId: admission.id,
            elapsedMs, defeats: copy(record.defeats) };
          save(record);
        }
        if (io.refresh) await io.refresh();
        if (!same(record)) return null;
        const response = await coopRequest(record, 'finish', record.finish);
        if (response?.body) record.hostAnswer = copy(response.body);
        if (response?.status === 200 && hostReceipt(record, response.body?.receipt)) record.receipt = copy(response.body.receipt);
        save(record); return response;
      }
      const recoverSelector = canonicalDelivery(record) && record.receipt?.accepted === true && !record.delivery?.identity;
      if (!record.nativeFinish || (record.receipt && !recoverSelector) || record.disabled) return null;
      if (canonicalDelivery(record) && record.finish) {
        // An uncertain original finish may already have credited the canonical save.
        // Replay its immutable body without uploading a stale wallet or newer unsynced progress first.
        if (io.refresh) await io.refresh();
        if (!same(record)) return null;
      } else if (!await prepare(record)) return null;
      const admission = await admit(record);
      if (!admission || !same(record)) return null;
      if (!record.finish) {
        record.finish = { ...copy(record.nativeFinish), ...(daily(record) ? {
          [record.mode === 'daily-ranked' ? 'day' : 'attempt']: admission.parentId, created: record.created
        } : { rid: admission.id }),
          megaClaim: { v: 1, admission: admission.id, finishId: admission.id, defeats: copy(record.defeats) } };
        save(record); // Entire ORIGINAL payload survives lost replies/reload/new runs.
      }
      // Share the native upload gap; never turn a second queued finish into a fast-run rejection.
      const last = JSON.parse(io.storage.getItem('pt.runs.last') || 'null'), now = (io.now || Date.now)();
      if (!daily(record) && last && last.rid !== admission.id && now - last.at < 61000) return null;
      if (!daily(record)) io.storage.setItem('pt.runs.last', JSON.stringify({ rid: admission.id, at: now }));
      const path = daily(record) ? (record.mode === 'daily-ranked' ? '/api/daily/finish' : '/api/daily/training/finish') : '/api/run';
      const response = await io.request(path, copy(record.finish));
      const receipt = response?.body?.megaClaim;
      if (response?.status === 200 && receipt?.admission === admission.id && receipt.finishId === admission.id && typeof receipt.accepted === 'boolean') {
        record.receipt = copy(receipt);
        if (canonicalDelivery(record) && receipt.accepted) {
          record.delivery ||= { stage: 'delivery-pending' };
          if (!observeDelivery(record, response.body.delivery)) record.delivery.lastError = 'delivery-selector-pending';
        } else if (record.mode === 'daily-ranked') {
          record.legacyDelivery = 'legacy-reconciliation-open';
          if (!response.body.repeat) record.nativeAnswer = copy(response.body);
        }
        save(record);
      }
      return response;
    }
    async function reconcileDelivery(record) {
      if (!canonicalDelivery(record) || record.receipt?.accepted !== true || record.delivery?.stage === 'ACK') return null;
      record.delivery ||= { stage: 'delivery-pending' }; save(record);
      if (!record.delivery.identity) await send(record); // Original finish replay recovers the server-issued selector, never a new finish.
      const identity = record.delivery.identity;
      if (!identity || !same(record) || !io.adoptDailyDelivery || !io.ackDailyDelivery) return null;
      const adopted = await io.adoptDailyDelivery(copy(identity), { owner: record.owner, created: record.created });
      const delivery = adopted?.body?.delivery;
      if (!adopted?.ok || adopted.durableAdopted !== true || !same(record) || !observeDelivery(record, delivery)) {
        record.delivery.lastError = adopted?.error || 'delivery-pending'; save(record); return adopted;
      }
      const adoptedRevision = delivery.revision;
      record.delivery.stage = 'durably-adopted'; record.delivery.adoptedRevision = adoptedRevision;
      delete record.delivery.lastError; save(record); // Durable journal phase before attempting ACK.
      if (!same(record)) return null;
      const response = await io.ackDailyDelivery(copy(identity), adoptedRevision);
      const ack = response?.body?.delivery;
      if (response?.status === 200 && response.body?.ok === true && response.body.acknowledged === true && same(record) &&
          deliveryIdentity(record, ack) && ack.state === 'acknowledged' && ack.creditedRevision === record.delivery.creditedRevision &&
          Number.isSafeInteger(ack.creditedRevision) && ack.creditedRevision > 0 && Number.isSafeInteger(ack.revision) &&
          ack.revision >= ack.creditedRevision && ack.revision === adoptedRevision) {
        record.delivery.stage = 'ACK'; record.delivery.ack = copy(ack); delete record.delivery.lastError;
      } else record.delivery.lastError = response?.body?.error || 'delivery-ack-pending';
      save(record); return response; // Lost/stale ACK keeps identity; next menu re-queries/adopts the exact current revision.
    }
    const hasFinish = record => !!(record.nativeFinish || record.finish || record.receipt);
    async function sendCancellation(record) {
      if (!record.cancelRequested || record.cancelReceipt || record.cancelConflict || (member(record) ? !!record.receipt : hasFinish(record))) return null;
      if ((record.startAttempted === false && !record.admission) || !await prepare(record)) return null;
      const admission = await admit(record, true);
      if (!admission || (member(record) ? !!record.receipt : hasFinish(record)) || !same(record)) return null;
      if (member(record)) {
        const response = await coopRequest(record, 'cancel', { admission: admission.id });
        if (response?.body) record.memberCancelAnswer = copy(response.body);
        if (response?.status === 200 && response.body?.cancelled === true) record.cancelReceipt = copy(response.body);
        else if (response?.status === 200 && memberReceipt(record, response.body?.receipt)) record.receipt = copy(response.body.receipt);
        else if (response?.status === 200 && response.body?.claimable === true) record.claimable = true;
        save(record); return response;
      }
      const response = host(record)
        // A co-op host cancels through its own route: the server re-checks that no coop receipt or native finalization
        // exists, so a finish that reached the server first is preserved and reports `claim-finalized` here.
        ? await coopRequest(record, 'cancel', { admission: admission.id })
        : await io.request(endpoint(record), { action: 'cancel', ...(!daily(record) ? { v: 1 } : {}), admission: admission.id });
      if (response?.status === 200 && response.body?.ok === true && response.body.cancelled === true &&
          response.body.admission?.id === admission.id && response.body.admission.state === 'cancelled') {
        record.cancelReceipt = copy(response.body); save(record);
      } else if (response?.status === 409 && response.body?.error === 'claim-finalized') {
        record.cancelConflict = copy(response.body); save(record); // Preserve/recover the original finish, never call it cancelled.
      }
      return response;
    }
    async function cancelUnfinished(token) {
      if (!token || (member(token.record) ? !!token.record.receipt : hasFinish(token.record))) return { cancelled: false, reason: 'finish-retained' };
      token.record.cancelRequested = true; save(token.record);
      token.ended = true;
      if (current === token) cancel();
      await token.ready; await token.serial;
      if (member(token.record) ? !!token.record.receipt : hasFinish(token.record)) return { cancelled: false, reason: 'finish-retained' };
      const response = await sendCancellation(token.record);
      return { cancelled: !!token.record.cancelReceipt, response };
    }
    /* A co-op attempt that never entered the run is cancelled by its durable request id: the room window may already be
       gone, so the journal record, not a live token, is the handle. The record keeps its original request id and payload;
       only a start that reached the server can be cancelled (a record without an attempt has no admission to free). A
       finish, a receipt or a member claim keeps the admission: those are the reward's own evidence. */
    async function cancelAttempt(requestId) {
      if (!ID.test(requestId || '')) return { cancelled: false, reason: 'claim-id' };
      const token = current;
      if (token && !token.ended && token.record.requestId === requestId) return cancelUnfinished(token);
      let record;
      try { record = JSON.parse(io.storage.getItem(PREFIX + requestId)); } catch { return { cancelled: false, reason: 'claim-storage' }; }
      if (!record || record.v !== 1 || record.requestId !== requestId || !same(record)) return { cancelled: false, reason: 'not-owner' };
      if (member(record) ? !!record.receipt : hasFinish(record)) return { cancelled: false, reason: 'finish-retained' };
      if (record.cancelReceipt) return { cancelled: true, reason: 'repeat' };
      if (record.startAttempted === false && !record.admission) return { cancelled: false, reason: 'not-started' };
      record.cancelRequested = true; save(record);
      if (record.cancelConflict) return { cancelled: false, reason: 'claim-finalized' };
      const response = await sendCancellation(record);
      return { cancelled: !!record.cancelReceipt, response };
    }
    async function finish(token, nativeFinish) {
      if (!token) return { typed: false };
      const record = token.record;
      token.ended = true;
      if (!record.nativeFinish) { record.nativeFinish = copy(nativeFinish); save(record); }
      await token.ready; await token.serial;
      if (record.disabled) return { typed: false, reason: record.disabled };
      return { typed: true, response: await send(record) };
    }
    async function drain() {
      const results = [];
      if (io.refresh) await io.refresh(); // A reload/menu action may not have a cached native profile yet.
      // No slicing, age limit, deletion, or reassignment to a linked identity.
      for (let i = 0; i < io.storage.length; i++) {
        const key = io.storage.key(i);
        if (!key?.startsWith(PREFIX)) continue;
        const record = JSON.parse(io.storage.getItem(key));
        if (record?.v !== 1 || !ID.test(record.requestId) || !same(record)) continue;
        if (!enabled(record.mode)) continue;
        if (member(record)) {
          if (record.cancelRequested && !record.cancelReceipt && !record.receipt) results.push(await sendCancellation(record));
          if (!record.cancelReceipt && !record.receipt) results.push(await recoverMember(record));
          continue;
        }
        if (record.nativeFinish && !record.receipt) results.push(await send(record));
        else if (record.cancelRequested && !record.cancelReceipt && !record.cancelConflict) results.push(await sendCancellation(record));
        if (record.receipt?.accepted && canonicalDelivery(record) && record.delivery?.stage !== 'ACK') results.push(await reconcileDelivery(record));
      }
      return results;
    }
    function pendingDailyDelivery() {
      if (!enabled('daily-ranked')) return false;
      for (let i = 0; i < io.storage.length; i++) {
        const key = io.storage.key(i);
        if (!key?.startsWith(PREFIX)) continue;
        const record = JSON.parse(io.storage.getItem(key));
        if (record?.v === 1 && same(record) && canonicalDelivery(record) && record.nativeFinish &&
            record.receipt?.accepted !== false && record.delivery?.stage !== 'ACK') return true;
      }
      return false;
    }
    /* A cancellation that was marked on a page that went away (pagehide before the run started) is retried at the menu
       with the rest of the journal: the same scan shape as the daily delivery, no new storage key. */
    function pendingCancellations() {
      for (let i = 0; i < io.storage.length; i++) {
        const key = io.storage.key(i);
        if (!key?.startsWith(PREFIX)) continue;
        const record = JSON.parse(io.storage.getItem(key));
        if (record?.v === 1 && same(record) && record.cancelRequested && !record.cancelReceipt && !record.cancelConflict &&
            !(member(record) ? !!record.receipt : hasFinish(record))) return true;
      }
      return false;
    }
    async function beginDaily(mode) {
      if (!['daily-ranked', 'daily-training'].includes(mode)) return null;
      let token = current;
      if (token && !token.ended && token.record.mode === mode && !token.record.admission &&
          (!token.record.disabled || token.record.disabled === 'pending-limit')) {
        if (!await prepare(token.record)) return null;
        token.ready = admit(token.record).catch(() => null); // Explicit retry retains the original native parent/request ID.
      } else token = await beginReady({ mode });
      if (!token) return null;
      await token.ready;
      return live(token) && token.record.admission ? token : null;
    }
    function dailyRun(token) {
      if (!token || !daily(token.record) || !live(token) || !token.record.admission) return null;
      return { config: copy(token.record.admission.config), ranked: token.record.mode === 'daily-ranked', c8Claim: token };
    }
    function captureSolo(enemies) {
      if(!current || !live(current) || current.record.disabled)return null;
      if(current.record.mode!=='ordinary-solo' || current.pending || !current.record.admission)throw Error('Solo claim is not ready');
      return {record:copy(current.record),bindings:enemies.flatMap(enemy=>{
        const bound=bindings.get(enemy);return bound?.token===current?[{enemy,instance:bound.instance}]:[];
      })};
    }
    async function restoreSolo(snapshot) {
      if(!snapshot)return null;
      const record=copy(snapshot.record);
      if(record.mode!=='ordinary-solo' || !same(record) || !record.admission || record.cancelRequested || record.nativeFinish || !io.read)throw Error('Saved solo claim is unavailable');
      const response=await io.read('/api/mega-run?admission='+record.admission.id);
      if(response?.status!==200 || response.body.admission?.state!=='admitted' || response.body.admission.created!==record.created)throw Error('Saved solo admission is unavailable');
      // HOTFIX-rift: a server row the checkpoint does not know is armable only if this device's durable journal shows
      // it was issued fresh (not replayed after a refusal). Without that proof it is stale: never armed, never claimed.
      let journal=null;try{journal=JSON.parse(io.storage.getItem(PREFIX+record.requestId));}catch{journal=null;}
      const known=journal&&journal.created===record.created&&journal.admission?.id===record.admission.id&&Array.isArray(journal.entries)?journal.entries:[];
      const fresh=(issued,d)=>{const j=known.find(e=>e?.instance===issued.instance);
        return !!j&&!j.stale&&j.kind===d.kind&&j.nativeSlot===d.nativeSlot&&JSON.stringify(j.descriptor)===JSON.stringify(d);};
      for(const issued of response.body.encounters||[]) {
        const d=issued.descriptor;
        if(record.entries.some(e=>e.instance===issued.instance))continue;
        const stale=!fresh(issued,d);
        const open=record.entries.find(e=>!e.instance&&e.kind===d.kind&&e.nativeSlot===d.nativeSlot);
        if(open){open.instance=issued.instance;open.descriptor=copy(d);if(stale)open.stale=true;}
        else record.entries.push({entryId:io.id(),kind:d.kind,nativeSlot:d.nativeSlot,spawnSimTimeMs:d.spawnSimTimeMs,instance:issued.instance,descriptor:copy(d),...(stale?{stale:true}:{})});
      }
      invalidatePreparation();if(current)current.ended=true;
      const token=current={record,ended:false,pending:0,serial:Promise.resolve(),ready:Promise.resolve(copy(record.admission))};
      save(record);
      for(const b of snapshot.bindings)bindings.set(b.enemy,{token,instance:b.instance});
      return token;
    }
    function stageSoloFinish(token,run) {
      if(!live(token) || token.record.mode!=='ordinary-solo' || run.soloRunId!==token.record.admission?.id)return false;
      if(!token.record.nativeFinish){token.record.nativeFinish=copy(run);save(token.record);}
      return true;
    }
    return { captureSolo, restoreSolo, stageSoloFinish, begin, beginReady, beginDaily, dailyRun, pendingDailyDelivery, pendingCancellations, invalidatePreparation, cancelUnfinished, cancelAttempt, encounter, nextRift, arm, defeated, finish, drain, cancel,
      requiresDailyDelivery: token => !!token && canonicalDelivery(token.record),
      get current() { return current; }, active: token => !!token && enabled(token.record.mode) && live(token) && !token.record.disabled,
      participating: token => !!token && enabled(token.record.mode) && !member(token.record) && !token.record.disabled,
      get waitingEncounter() {
        return current && !current.ended && current.pending > 0 ? current.record.entries.find(entry => pendingEncounters.has(entry))?.kind : null;
      },
      get waiting() { return !!preparation || (!!current && !current.ended && current.pending > 0); } };
  }
  const identity = () => G.Server?.on && G.Server.historyKey() && G.DB?.save
    ? { owner: G.Server.historyKey(), created: G.DB.save.created } : null;
  function hostSession(record) {
    const session = G.CoopUIRender?.session(), binding = session?.nativeRun, who = identity();
    return !session?.incomingStartBlocked && binding?.room === record.room && binding.run === record.runId &&
      session.hostMegaAdmission?.id === record.admission?.id && who?.owner === record.owner && who.created === record.created ? session : null;
  }
  const client = create({ storage: localStorage, identity, enabled: () => G.Server?.me?.c8MegaEnabled === true, line: () => G.DB?.save,
    flush: () => G.SoloRun?.running ? Promise.resolve(true) : G.Cloud.flush(), refresh: () => G.Server.refresh(true),
    dailyConfig: () => G.Server.daily(), dailyStart: () => G.Server.dailyStart(),
    coopRequest: (op, input) => {
      const build = G.CoopUIProvider?.clientBuild();
      return build ? G.Cloud.api('/api/coop/mega-host', { method: 'POST', body: JSON.stringify({ v: build, p: 1, op, ...input }) }) :
        Promise.resolve({ status: 0, body: { error: 'coop-build-unavailable' } });
    },
    hostActive: record => !!hostSession(record),
    issueHostEncounter: async (input, record) => {
      const session = hostSession(record);
      if (!session) return { status: 0, body: { error: 'coop-binding' } };
      const { admission, ...fields } = input;
      const response = await session.issueHostMegaEncounter(fields);
      if (hostSession(record) !== session) return { status: 0, body: { error: 'coop-binding' } };
      return { status: response?.ok ? 200 : 0, body: response?.body || { error: response?.error?.code || 'unavailable' } };
    },
    memberRequest: async (op, input, record) => {
      const methods = { start: 'registerMegaParticipant', evidence: 'readMegaParticipantEvidence',
        claim: 'claimMegaParticipant', cancel: 'cancelMegaParticipant' };
      const session = G.CoopUIRender?.session();
      const provider = session?.room?.id === record.room && !session.incomingStartBlocked ? session : G.CoopUIProvider;
      const response = await provider?.[methods[op]]?.(input);
      return { status: response?.ok ? 200 : 0, body: response?.body || { error: response?.error?.code || 'unavailable' },
        ...(response?.abandoned ? { abandoned: true } : {}) };
    },
    adoptDailyDelivery: (identity, expected) => G.Cloud.c8Operation
      ? G.Cloud.c8Operation('/api/mega-daily', identity, expected, { receiptOnly: true, receiptKind: 'daily-original-delivery' })
      : Promise.resolve({ ok: false, error: 'daily-adoption-api-unavailable' }),
    ackDailyDelivery: (identity, rev) => G.Cloud.api('/api/mega-daily', { method: 'POST', body: JSON.stringify({ action: 'delivery-ack', ...identity, rev }) }),
    read: path => G.Cloud.api(path),
    request: (path, body) => G.Cloud.api(path, { method: 'POST', body: JSON.stringify(body) }),
    id: () => crypto.randomUUID().replaceAll('-', '') });
  return { ...client, create, get current() { return client.current; }, get waiting() { return client.waiting; },
    get waitingEncounter() { return client.waitingEncounter; } };
})();
