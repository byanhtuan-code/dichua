# Approved Mega stone icons

Exact source manifest SHA2566558f1015ce36d4b84ac3deed713f1ae8063e7907344a5073b76475bcbb7e3fa. These are unchanged approved native-sized exports, not board crops. The same universal files are shared by menu/HUD/flight. Kanto summit and Johto tower are owner-approved custom interpretations, not official regional emblems. Image generation does not establish third-party release rights. Existing game credits/trademarks/font/artist notices remain.

# Mega Stones / final icon package

Status: READY_FOR_SCOPED_INTEGRATOR_HANDOFF. Approved direction: concept-01.png, as approved by Mnilax (project owner). This package fulfills icon production only; it does not grant release/deployment permission.

## Files to consume

All paths below are relative to this final/ directory:

| Purpose | 24 px | 32 px | 48 px pixel master |
|---|---|---|---|
| Universal item AND HUD | universal-24.png | universal-32.png | universal-48.png |
| Kanto custom summit | kanto-24.png | kanto-32.png | kanto-48.png |
| Johto custom tower | johto-24.png | johto-32.png | johto-48.png |

HUD and universal item must reference the same universal file for a given size. No separate HUD art or duplicate is needed. Runtime destinations remain the integrator's decision; no runtime path was created here. Render on integer pixel boundaries with pixelated/nearest-neighbor scaling; use native size or integer multiples. Region names remain accessible labels.

*-generated.png are retained high-resolution source masters, not the intended game files. Native 48 px masters and 24/32 px exports derive mechanically from the same approved design family. PROMPTS-FINAL.txt and export-icons.ps1 in the parent folder retain generation and export provenance. NOTICE.md applies.

## Visual check

preview-100-percent.png has each 24/32/48 px PNG placed at its actual pixel dimensions on cream and navy backgrounds. The additional enlarged detail is explicitly labelled 2.25x and is not a native pixel-grid acceptance view. View the contact sheet at 100% image zoom for the native-size comparison.

Artist inspection: universal DNA, Kanto summit and Johto tower remain distinguishable by silhouette at 24/32/48 px. No white square backdrop or exterior white rim observed on light/dark contact sheet; natural internal highlights retained. All nine exports have transparent padding, binary alpha and zero bright pixels directly adjacent to transparency under the documented >200 RGB check. This count is a narrow diagnostic, not a proof of every perceptual condition. Saved PNG dimensions, alpha counts and SHA256 values were independently reread and match manifest.json.

## Export detail and limits

Imagegen generated the isolated transparent art. Nearest-neighbor export uses object bounds at alpha>=128 and maps alpha>=128 to255, lower alpha to0 for crisp pixel-art edges; colors are not repainted. This also resolves generated near-opaque alpha254 samples. Original alpha is retained in source masters. Initial export stopped at Kanto32 because its opaque255 count was zero; no false pass was claimed. The export was corrected specifically for binary pixel-art alpha and all nine output files were verified after rerun. Python/Pillow inspection was unavailable; no package installed and no Python image drawing used.

Kanto summit and Johto tower are owner-approved CUSTOM signs, not official regional emblems. Research report local-source-e3959ad25369119514d2

No game tests/build/services/browser stand, runtime/assets writes, integration, player-data access, new trees, live operations or protected visualization access. Menu/row arrows remain C5 scope; FX remains C3 scope. Phone/runtime visual acceptance belongs to later authorized integration.


# Provenance and usage notice

Concept direction approved by Mnilax (project owner): concept-01.png, rainbow disk / universal Mega DNA / custom Kanto summit / custom Johto tower. Later clarification: no white square backdrop, white cutout frame or pale exterior halo; natural internal highlights and the dark pixel contour remain.

New isolated icon art was created using the built-in image_gen tool with concept-01.png as visual reference. PROMPTS-FINAL.txt retains the three prompts. Generated source files are kept without alteration in final/*-generated.png. Native exports are mechanical crops/resamples with binary pixel-art alpha; no image was painted with Python and no third-party regional artwork was downloaded.

Owner photograph and UI screenshot paths are listed in README.md; source/photographer/license of the pendant photograph are unknown. Those images are not redistributed in this package. Pokemon/Mega reference motifs remain associated with their respective rights holders. AI generation and owner direction do not establish a new third-party license or legal clearance. Preserve all required existing project and upstream notices during any later authorized integration.

Kanto summit and Johto tower are our custom region-associated game signs, not official regional emblems. Johto's three tiers are a readability choice, not an architectural fact. Kanto summit was selected visually by the owner; a canonical association to a particular mountain is not asserted.

Runtime integration, menu layout, native FX, gameplay, build, deployment and release are outside this artist package. Use the same universal PNG path for HUD and item rendering rather than creating a distinct HUD illustration.
