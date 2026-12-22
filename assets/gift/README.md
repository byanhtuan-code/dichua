# Gift campaign icons and opening effect

Runtime copies of the VFX Gift package (`local-source-68340f7ac48079b44acf`, MANIFEST.json SHA256
`239c20a0ea2eb6189392dbe386068455c6d74eda71f05c44ef7ea11969dfbc9c`). Original hand-authored pixel geometry
and PNG encoding: no third-party artwork, font, code or image-generation service is involved. Files are copied
byte-for-byte; the hashes below are the delivered values.

| File | PNG size | Frames | SHA256 |
|---|---|---|---|
| `gift-32.png` | 32×32 | 1 | `7ee50b06e34db3230239f85710bd79f96b237373e386465f9018c0a23fbf7eb4` |
| `gift-48.png` | 48×48 | 1 | `f3b987ee68b911553d7de26b7adf6fe6493dddc365da1f9a19b0b7a5bcce197f` |
| `gift-64.png` | 64×64 | 1 | `15795d60bc874a9ccf68b665f5ccb73a7dfbaa1e5c1a1b92262d959186df4f6b` |
| `gift-open-128.png` | 1024×128 | 8 × 128×128 | `224cc71d08d7c528f8544c5029e8e5629af10b28eb42c17a03b0a9dd83defbd2` |
| `gift-open-static-128.png` | 128×128 | 1 | `f1006140d34b0d989974afc366be288975bcb71736b654744466fbcbeb58c3c5` |

- Native 32/48/64 icons: use the matching size, smoothing off, integer coordinates.
- Opening: `sx = frame × 128`, 90 ms per frame, 720 ms total, once only, index clamped to 7.
- Reduce motion, Calm and `prefers-reduced-motion: reduce` use the static final frame and play nothing.
- Playback is presentation only: it never claims, consumes or acknowledges a reward.

The Universal Mega Stone in the window is the existing approved `assets/mega/stones/universal-32.png` shown at
64 CSS px by exact 2× nearest-neighbour. Its bytes, attribution and notices are unchanged by this package.
