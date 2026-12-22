# Runtime art provenance

`provenance.json` inventories every file in `icons/`, `items/`, `objects/`,
`regions/` and `ui/`, with its SHA256, source, license and known processing tool.
The inventory is pinned to the source revision recorded in that file.

| Directory | Source and processing | License |
|---|---|---|
| `icons/` | `tools/make_icons.py` resizes original icon inputs; those inputs are UNKNOWN. | UNKNOWN |
| `items/` | Original image source UNKNOWN. `tools/item-art.cjs` only indexes filenames. | UNKNOWN |
| `objects/` | Original image source UNKNOWN. `tools/item-art.cjs` only indexes filenames. | UNKNOWN |
| `regions/` | Original image source and generator UNKNOWN. | UNKNOWN |
| `ui/` | Exact PNG hash matches identify files from the two listed project art packages. Other files are UNKNOWN. The two service branding marks are recorded separately, as described in the existing credits. | See each file; project art package manifests do not record a distribution grant, so their license remains UNKNOWN. |

An exact package hash establishes traceability; it does not independently verify
ownership. UNKNOWN is an unresolved record, not a license or permission to
distribute. Resizing an image does not establish rights to its input. No claim
of derivation from a third-party sprite collection is made without evidence.
Mandatory licenses and artist notices remain in the existing root documents.
