/* Entry point for the profile showcase prototype (flag G.PROTO.profileShowcase, OFF by default). The one hook a host profile
 * screen needs is: if (G.ProfileShowcaseEntry) G.ProfileShowcaseEntry.attach(box). With the flag off attach() adds nothing, so the
 * host screen is byte-for-byte unchanged in the DOM. The button only opens the local read-only preview. */
G.ProfileShowcaseEntry = (() => {
  function attach(host) {
    const showcase = G.ProfileShowcase;
    if (!host || !showcase || showcase.enabled() !== true) return null;
    if (host.querySelector && host.querySelector('.ps-entry')) return null;   // one entry per host, also after a re-render of the same node
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn ps-entry';
    button.textContent = G.L('profileShowcase.entry');
    button.onclick = () => showcase.open();
    host.appendChild(button);
    return button;
  }
  return Object.freeze({ attach });
})();
