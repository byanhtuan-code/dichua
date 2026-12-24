// Every key the game may ask for. On the player's thing.
const KEYS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c) => "Key" + c).concat([..."0123456789"].map((c) => "Digit" + c), [..."0123456789"].map((c) => "Numpad" + c), ["F1", "F2", "F4", "F5", "F6", "F7", "F8", "F9", "F10"],
  ["NumpadEnter", "Space", "Enter", "Escape", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "ShiftLeft", "ShiftRight", "ControlLeft", "AltLeft", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Comma", "Period", "Slash", "Backslash", "Semicolon", "Quote", "BracketLeft", "BracketRight", "Minus", "Equal", "Backquote", "NumpadAdd", "NumpadSubtract"]);
export const codes = KEYS;
/** The mouse as well, for clicks so short that no frame sees them. */
export const mouse = ["Mouse0", "Mouse2", "Mouse1", "Mouse3", "Mouse4"];
const ALL = [...KEYS, ...mouse];
export const schema = Object.fromEntries(ALL.map((k) => [k, "button"]));
export const starts = Object.fromEntries(ALL.map((k) => [k, k]));
