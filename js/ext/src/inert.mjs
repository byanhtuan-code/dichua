// Inert stand-ins for the parts of the accepted client that S1b leaves out (owner decisions D5 and D6, 14.11):
// no pixel effects (the effect compositor is not shipped), no consumable use (no routed use op), no item pickup bridge.
// Every shape below is what runtime.mjs expects when the feature is absent; none of it touches the network or the canvas.
export const CONFIG = Object.freeze({}), POLICY = Object.freeze({});
const absent = code => () => { throw Error(code); };
export const createConsumables = absent('CONSUMABLES_NOT_AVAILABLE');
export const createConfirmedUseBridge = absent('CONSUMABLES_NOT_AVAILABLE');
export const drawHighlight = () => {};
export const createItemBridge = async () => null;
export async function create() {
  return Object.freeze({ setVisible() {}, pump() {}, sample: () => null, dispose() {} });
}
