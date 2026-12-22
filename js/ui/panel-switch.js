/* One kit layer at a time (Clans z85, Chat z78, Daily calendar window z55). Each panel registers { isOpen(), hide() } and calls
   enter(name) right before it shows. enter() hides the VIEW of every other open panel; it never cancels anything:
   an in-flight clan create/join or chat send keeps running (Clans keeps its result in its state, Chat keeps a pending-send flag so Send
   stays disabled after a reopen) and shows its result when the panel is opened again. The calendar window is different: it is closed
   through OnlineUI.close(), a request still running there is not cancelled (the server side completes) but its on-screen outcome is
   dropped, and reopening loads the state afresh. The old tab without this module simply skips the call (optional chaining). */
G.PanelSwitch = (() => {
  const panels = new Map();
  function register(name, api) { panels.set(name, api); }
  // Last tap wins: every open starts with begin(), and a panel that finishes opening later than a newer tap must not show itself.
  // enter(name, ticket) answers false for such a stale open (the caller returns without showing; its request is NOT cancelled and its
  // data still lands in the module). Calls without a ticket always proceed.
  let latest = 0;
  function begin() { return ++latest; }
  function enter(name, ticket) {
    if (ticket !== undefined && ticket !== latest) return false;
    for (const [other, api] of panels) {
      if (other === name) continue;
      let shown = false;
      try { shown = !!api.isOpen(); } catch { shown = false; }
      if (shown) { try { api.hide(); } catch { /* a failing hide must not block the next panel */ } }
    }
    return true;
  }
  return { register, begin, enter };
})();
