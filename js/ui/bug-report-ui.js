/* A reviewed local draft. Only explicit fields and coarse device details may reach the clipboard. */
G.BugReportUI = (() => {
  const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const text = key => G.L('bugReport.' + key);
  const line = (key, value) => text(key) + ': ' + value;
  const known = value => typeof value === 'string' && /^[0-9A-Za-z.+_-]{1,32}$/.test(value) ? value : text('unknown');
  const size = value => Number.isFinite(value) && value > 0 ? String(Math.min(10000, Math.round(value))) : text('unknown');
  // Recognized credential, account-identifier and address shapes. A value may be bare or quoted and a JSON key may end
  // with its own quote, so a pasted JSON line is filtered too. Matching cannot prove that arbitrary opaque text is
  // harmless, so the privacy note still asks for a review and the recognized values are removed before the copy.
  const hidden = () => text('hidden');
  // Label tail: optional closing key quote, separator, then a double-quoted, single-quoted or bare value. A truncated
  // quote at the end of the input still matches, because the closing quote is optional.
  const valueTail = String.raw`(["']?)(\s*[:=]\s*)(?:"((?:[^"\\\r\n]|\\.)*)"?|'((?:[^'\\\r\n]|\\.)*)'?|([^\s,;"'<>]+))`;
  const masked = (match, label, close, separate, doubleQuoted, singleQuoted) => label + close + separate
    + (doubleQuoted !== undefined ? '"' + hidden() + '"' : singleQuoted !== undefined ? "'" + hidden() + "'" : hidden());
  const filters = [
    [/\b(authorization|proxy-authorization)\b["']?\s*:\s*[^\r\n]*/gi, (match, label) => label + ': ' + hidden()],
    [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => hidden()],
    [/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}/g, () => hidden()],
    [/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, () => 'Bearer ' + hidden()],
    [/\b\d{5,}:[A-Za-z0-9_-]{20,}/g, () => hidden()],
    [new RegExp(String.raw`\b((?:[A-Za-z][A-Za-z0-9 _-]{0,23}?)?(?:token|secret|password|passphrase|passcode|api[ _-]?key|access[ _-]?key|cookie|session[ _-]?id))\b` + valueTail, 'gi'), masked],
    [new RegExp(String.raw`\b((?:account|user|player|profile|save|room|telegram|discord|chat|message|order|ticket|device)[ _-]?id)\b` + valueTail, 'gi'), masked],
    [new RegExp(String.raw`\b(id)\b` + valueTail, 'gi'), masked],
    [/\b((?:account|user|player|profile|save|room|telegram|discord|chat|message|order|ticket|device)[ _-]?id|id)\b\s+\d{3,}/gi,
      (match, label) => label + '=' + hidden()],
    // Keys with a well-known issued form, so a pasted credential is recognized even without a label.
    [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bAIza[0-9A-Za-z_-]{30,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/g,
      () => hidden()]
  ];
  function filter(value) { let out = String(value); for (const [pattern, replace] of filters) out = out.replace(pattern, replace); return out; }
  function details(includeDevice) {
    const tag = document.querySelector('script[src*="app.min.js?v="]');
    const build = tag?.getAttribute('src')?.match(/[?&]v=([0-9a-f]{8,64})(?:&|$)/i)?.[1];
    const lines = [line('version', known(G.displayVersion())), line('build', build || text('unknown'))];
    if (!includeDevice) return lines;
    // Classify the browser locally; never retain or print its full user-agent string.
    const ua = typeof navigator.userAgent === 'string' ? navigator.userAgent.slice(0, 512) : '';
    // An iPad on desktop UA reports MacIntel with touch points, the same rule Settings uses for its iOS handling.
    const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const os = /Android/i.test(ua) ? 'Android' : ios ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Macintosh|Mac OS/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : text('unknown');
    const browser = /Edg(?:e|A|iOS)?\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : text('unknown');
    lines.push(line('os', os), line('browser', browser), line('viewport', size(window.innerWidth) + ' × ' + size(window.innerHeight)),
      line('input', text(navigator.maxTouchPoints > 0 ? 'touch' : 'pointer')));
    return lines;
  }
  function draft(fields, includeDevice) {
    const clean = value => filter(String(value || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, 2000));
    return [text('title'), ...details(includeDevice), '', line('happened', clean(fields.happened)), '',
      line('steps', clean(fields.steps)), '', line('expected', clean(fields.expected))].join('\n');
  }
  function open(container) {
    const field = key => `<label for="bug-${key}">${esc(text(key))}</label><textarea class="field" id="bug-${key}" maxlength="2000" rows="3" spellcheck="false"></textarea>`;
    container.innerHTML = `<section class="bug-report" aria-labelledby="bug-title"><h3 id="bug-title">${esc(text('title'))}</h3>` +
      `<p class="sub">${esc(text('localNote'))}</p><p class="sub">${esc(text('privacyNote'))}</p>` +
      field('happened') + field('steps') + field('expected') +
      `<label class="bug-device"><input id="bug-device" type="checkbox">${esc(text('includeDevice'))}</label>` +
      `<div class="row wrap"><button type="button" class="btn gold" id="bug-preview">${esc(text('preview'))}</button><button type="button" class="btn" id="bug-back">${esc(text('back'))}</button></div>` +
      `<label for="bug-draft">${esc(text('review'))}</label><textarea class="field" id="bug-draft" rows="7" maxlength="8000" spellcheck="false" translate="no"></textarea>` +
      `<button type="button" class="btn" id="bug-copy" disabled>${esc(text('copy'))}</button><p class="sub" id="bug-status" role="status" aria-live="polite"></p></section>`;
    const panel = container.querySelector('.bug-report'), $ = id => panel.querySelector('#bug-' + id);
    const preview = $('draft'), copy = $('copy'), status = $('status');
    const invalidate = () => { preview.value = ''; copy.disabled = true; status.textContent = text('previewAgain'); };
    for (const key of ['happened', 'steps', 'expected']) $(key).oninput = invalidate;
    $('device').onchange = invalidate;
    $('preview').onclick = () => {
      preview.value = draft({ happened: $('happened').value, steps: $('steps').value, expected: $('expected').value }, $('device').checked);
      copy.disabled = false; status.textContent = text('reviewNote'); preview.focus();
    };
    preview.oninput = () => { copy.disabled = !preview.value.trim(); status.textContent = ''; };
    copy.onclick = async () => {
      if (copy.disabled || !preview.value.trim()) return;
      // The editable preview is filtered again: the clipboard never receives a value the reviewer cannot see.
      const reviewed = preview.value, safe = filter(reviewed);
      if (safe !== reviewed) preview.value = safe;
      copy.disabled = true;
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(safe);
        if (panel.isConnected) status.textContent = text(safe === reviewed ? 'copied' : 'redactedCopy');
      } catch (error) {
        if (panel.isConnected) { status.textContent = text('copyFallback'); preview.focus(); preview.select(); }
      } finally { if (panel.isConnected) copy.disabled = !preview.value.trim(); }
    };
    $('back').onclick = () => { G.SettingsUI.open('about'); document.getElementById('set-bug-report')?.focus(); };
    container.scrollTop = 0; $('happened').focus();
  }
  return { open };
})();
