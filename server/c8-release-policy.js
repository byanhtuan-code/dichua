// The 1.41 release uses Limited receipts in the existing save. C8 economy and journals require a separate opt-in.
export const c8MegaEnabled = (env = {}) => env.C8_MEGA_ENABLED === 'true';
export function c8MegaDisabled() {
  return new Response(JSON.stringify({ error: 'c8-mega-disabled', disabled: true }), {
    status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
