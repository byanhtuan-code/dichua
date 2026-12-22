// Run-view stylesheets of the lazy Extraction module. Every rule is scoped to an Extraction class or id, so loading them
// changes nothing outside the feature. Called once from entry.mjs mount(); dispose() removes exactly the links it added.
export const EXTRACTION_STYLES = Object.freeze(['extraction-game-ui', 'extraction-phase-scenes', 'extraction-run-plates', 'extraction-native-run', 'extraction-native-entry', 'extraction-run-view']);
export function loadExtractionStyles({ document } = {}) {
  const added = [];
  for (const name of EXTRACTION_STYLES) {
    const id = 'extraction-css-' + name;
    if (document.getElementById(id)) continue;
    const link = document.createElement('link'); link.id = id; link.rel = 'stylesheet'; link.href = 'css/' + name + '.css';
    document.head.append(link); added.push(link);
  }
  return Object.freeze({ dispose() { for (const link of added.splice(0)) link.remove(); } });
}
