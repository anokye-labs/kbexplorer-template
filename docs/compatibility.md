# Compatibility Matrix & Release Pinning

This document defines how **kbexplorer-template** releases line up with the
**kbx CLI** — published as the [`@anokye-labs/kbx`](https://www.npmjs.com/package/@anokye-labs/kbx)
npm package from the [`anokye-labs/kbexplorer-cli`](https://github.com/anokye-labs/kbexplorer-cli)
repo — and the contract a host repository follows when it vendors the template.

> **TL;DR** — Vendor the template at an **immutable tag** (`vX.Y.Z`), not a moving
> branch. A tag-pinned install is reproducible and is treated as **satisfied** by
> `kbx doctor` (no branch-tracking warning).

> **Issue #560 dependency:** the three-template browser, accessibility, visual,
> responsive, and performance gates are still being completed. Entries below
> describe the currently verified package/tag pinning and CLI contract, not
> a claim that the full fourth-presentation gate suite has passed.

---

## Template ↔ CLI compatibility matrix

| Template tag | Status      | Compatible kbx CLI | Notes |
|--------------|-------------|---------------------------|-------|
| `v0.4.3`     | **Current** | `>= 0.2.1`                | Registry-only KBX dependency graph with dependency fixes; Node.js >= 22.12.0. |
| `v0.4.2`     | Superseded  | `>= 0.2.1`                | Registry-only KBX dependency graph; dependency fixes are available in v0.4.3. |
| `v0.4.1`     | Superseded  | —                         | Do not pin: it retained GitHub-hosted package dependencies and has no matching GitHub Release. |
| `v0.2.0`     | Superseded  | `>= 0.1.0`                | Adds release pinning, CHANGELOG, and this matrix. |
| `v0.1.0`     | Superseded  | `>= 0.1.0`                | Initial template release. Immutable; not re-pointed. |

Compatibility is expressed against the CLI's published releases. Within a `0.x`
line, patch/minor CLI releases are expected to remain compatible; a new template
**minor** (e.g. `0.2 → 0.3`) is the signal to re-check this table before upgrading.

When in doubt, pin **both** sides:

- the template, to a tag in the table above, and
- the CLI, to a released `@anokye-labs/kbx` version (the CLI's
  `init --ref vX.Y.Z` selects the template tag at bootstrap time).

---

## The pinning contract

A *supported, reproducible* install of the template means a host repo references it
at an **immutable git tag**:

- **CLI bootstrap** — for a new install, the kbexplorer CLI selects the
  template ref at init time and records it in `.kbx.json`:

  ```bash
  npx kbx init --ref v0.4.3
  ```

  > The `init --ref` resolution itself lives in the
  > [CLI repo](https://github.com/anokye-labs/kbexplorer-cli); this template only
  > documents which tags are valid targets (see the matrix above).

- **Existing submodule** — use the [re-pinning procedure](#how-kbx-doctor-treats-a-pinned-install)
  below to update the checkout and source record together. Re-running init does
  not change an existing install.

Tracking a branch (`main`) instead of a tag is **not** reproducible: the upstream
ref moves, so two installs taken a day apart can render differently and cannot be
audited. That is precisely the situation `kbx doctor` flags.

---

## How `kbx doctor` treats a pinned install

`kbx doctor` runs in the **host** repo and checks the template source record in
`.kbx.json`. Its branch-tracking check resolves as follows:

| Recorded ref                          | doctor result | Guidance emitted |
|---------------------------------------|---------------|------------------|
| Immutable tag (`vX.Y.Z`)              | **Satisfied** | none — pinning requirement met |
| Moving branch (`main`, `master`, …)   | **Warning**   | *"Template tracks branch <name>; pin to a release tag for reproducible installs."* |
| Latest release policy                | **Satisfied** | tracks latest release |

Doctor checks the record rather than verifying the checkout, so verify and update
both when changing a pin. For an existing submodule install with a `.kbx.json`
source record, save any changes in those paths, choose a tag from the matrix and
run:

```bash
tag=v0.4.3
git -C .kbx fetch --tags &&
sha=$(git -C .kbx rev-parse --verify "refs/tags/${tag}^{commit}") &&
git -C .kbx checkout --detach "$sha" &&
node -e '
const fs = require("node:fs");
const file = ".kbx.json";
const record = JSON.parse(fs.readFileSync(file, "utf8"));
if (!record || Array.isArray(record) || record.mode !== "submodule") throw new Error("Expected a submodule source record");
record.ref = process.argv[1];
record.refType = "tag";
record.resolvedCommit = process.argv[2];
fs.writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
' "$tag" "$sha" &&
git add .kbx .kbx.json
```

Review and commit both staged files. This preserves the record's other settings;
if the source record is missing or does not describe a submodule, reconcile it
before using this procedure. After re-pinning, run `npx kbx doctor --offline`
and verify the recorded tag and `resolvedCommit` match the checkout. The doctor
ref check alone does not establish that they match.

> The doctor command's source lives in the kbexplorer **CLI** repo. This document is
> the template-side half of that contract: it enumerates the tags doctor accepts as
> "pinned" and keeps the compatibility matrix authoritative.

---

## Cutting a new template release (maintainers)

The compatibility matrix above and [`CHANGELOG.md`](../CHANGELOG.md) are updated **in
the same version-bump PR** as `package.json` `version`, so that the documented matrix
and release notes are already correct on `main` before any tag exists. Bumping the
version and updating these docs is necessary but not sufficient — a release is only
*reproducible* once an **immutable tag and GitHub Release** also exist.

After the version-bump PR (which already added this release's matrix row and CHANGELOG
entry) merges to `main`, cut the tag and release so they reflect what `main` already
documents:

```bash
git checkout main && git pull
git tag -a v0.4.3 -m "v0.4.3 — patched dependency release"
git push origin v0.4.3
gh release create v0.4.3 \
  --repo anokye-labs/kbexplorer-template \
  --title "v0.4.3" \
  --notes-file <(awk '/^## \[0.4.3\]/{capture=1} capture && /^## / && !/^## \[0.4.3\]/{exit} capture{print}' CHANGELOG.md)
```

Because the matrix and CHANGELOG were already updated in the merged PR, the pushed tag
and its release notes are accurate the moment they are created — no follow-up doc edit
is required for this release.
