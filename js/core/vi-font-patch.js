/* Doi toan bo chu Canvas 2D tu Pixelify sang Be Vietnam Pro va toi uu kich thuoc chu nho */
(function () {
  var FAMILY = "'Be Vietnam Pro', system-ui, -apple-system, 'Segoe UI', sans-serif";
  var FONT_RE = /['"]?Pixelify(?:\s*(?:Sans|PS))?['"]?|['"]?Plate Rounded['"]?/gi;
  var SIZE_RE = /(\d+(?:\.\d+)?)px/i;

  function rewriteCanvasFont(v) {
    if (typeof v !== 'string') return v;
    var out = v.replace(FONT_RE, FAMILY);
    var m = SIZE_RE.exec(out);
    if (m) {
      var px = parseFloat(m[1]);
      if (px > 0 && px <= 13) {
        var nextPx = Math.max(11, Math.round(px + 1));
        out = out.replace(SIZE_RE, nextPx + 'px');
        if (!/\b(bold|[6-9]00)\b/i.test(out)) {
          out = '600 ' + out;
        }
      }
    }
    return out;
  }

  var proto = typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype;
  var desc = proto && Object.getOwnPropertyDescriptor(proto, 'font');
  if (desc && desc.set) {
    Object.defineProperty(proto, 'font', {
      configurable: true,
      get: function () { return desc.get.call(this); },
      set: function (v) { desc.set.call(this, rewriteCanvasFont(v)); }
    });
  }

  if (document.fonts && document.fonts.load) {
    document.fonts.load('500 14px "Be Vietnam Pro"', 'Tiếng Việt').catch(function () {});
    document.fonts.load('600 14px "Be Vietnam Pro"', 'Tiếng Việt').catch(function () {});
    document.fonts.load('700 16px "Be Vietnam Pro"', 'Tiếng Việt').catch(function () {});
  }
})();