// T106: installer link for the top-bar download button. Empty = button hidden (installer not published yet, T107).
G.DESKTOP_DOWNLOAD_URL = '';
(() => {
  const link = document.getElementById('desktop-download');
  if (!link) return;
  const url = G.DESKTOP_DOWNLOAD_URL;
  const hide = () => link.classList.add('hidden');
  if (G.UI_V2_ENABLED === true && !/^Win/i.test(navigator.userAgentData?.platform || navigator.platform)) return hide();
  if (!url || typeof window.__ptDesktopBg === 'function') return hide();
  link.href = url;
  link.classList.remove('hidden');
  Object.defineProperty(window, '__ptDesktopBg', {
    configurable: true,
    set(shim) {
      Object.defineProperty(window, '__ptDesktopBg', { value: shim, writable: true, enumerable: true, configurable: true });
      if (typeof shim === 'function') hide();
    }
  });
})();
