# Search I/O and preview validation

Validated on 2026-12-12 with Node.js 22.23.2 and Ubuntu 24.04.5 x86-64.
The baseline was commit `207aacc1297c`. The candidate was the local P1 change
on top of that commit, still version 0.4.7. See [ADR 0020](../adr/0020-search-io-and-modal-updates.md)
for the concurrency, delivery and cache limits.

## Reproducible component measurements

Run the same driver twice, once with the path to a baseline source tree
with its runtime dependencies installed and once with the current source.

```sh
node test/performance/search-io-and-preview.js /path/to/baseline
node test/performance/search-io-and-preview.js
```

Each run creates a temporary flat directory of 10,000 small JavaScript files
and checks result counts. The two runs were sequential after desktop testing.
For each scope the driver discards one warm-up and takes five samples.

| Measurement | Baseline | P1 |
| --- | ---: | ---: |
| Workspace, absent string, median ms | 4,153 | 3,218 |
| Open Editors, three clean documents with exclusions, median ms | 107 | 60 |
| First message, 5,000 rows, JSON bytes | 807,058 | 807,091 |
| Selection change, same rows, JSON bytes | 807,058 | 456 |
| Mock grammar calls across 20 adjacent selections | 2,890 | 154 |

The workspace samples in ms were 4,104 / 4,153 / 4,115 / 4,319 / 4,500
and 3,281 / 3,218 / 3,620 / 3,051 / 3,011. Open Editors samples were
102 / 107 / 99 / 133 / 107 and 60 / 64 / 60 / 58 / 67.
Disk timings depend on storage and cache state. The message and grammar
fixtures isolate repeated work. They do not measure transport latency,
real grammar speed, memory use or time to paint.

## Automated verification

- `npm run check`, `npm test` (1,020 passed), `npm run spec:check` (41 passed).
- Both browser scripts passed in Chromium 159.0.8154.6 with a mock webview.
  They include missing and stale modal updates, resynchronization, virtualized
  rows and replacement approval checks.
- `npm run package` verified the universal VSIX, including the nested client.
  `npm run package:matrix` built and verified all seven artifacts. The
  standalone universal package and the universal matrix package had identical
  contents in all 88 entries.
- Desktop automation used Playwright 1.65.2 and X11/Xvfb with isolated
  profiles, synthetic workspaces and installed Linux x64 and universal VSIX
  files. Archive SHA-256 values, editor commits and installed package hashes
  were checked. The unpacked Electron sandbox helper lacked the required
  installation permissions. Chromium sandboxing was disabled for those test
  launches only.

Each cell in the two package columns counts completed checks. The desktop
median combines three searches per package for 1,000 matches in 100 files.
It includes the 150 ms debounce, processing, counter rendering and polling
every 50 ms. The baseline is from the earlier compatibility run.

| VS Code | Linux x64 | Universal | Baseline ms | P1 ms |
| --- | ---: | ---: | ---: | ---: |
| 1.143.1 | 25/25 | 25/25 | 337.5 | 306 |
| 1.144.1 | 25/25 | 25/25 | 360.5 | 346.5 |
| 1.145.3 | 25/25 | 25/25 | 347 | 299 |
| 1.146.0 | 25/25 | 25/25 | 353 | 353.5 |
| 1.147.0 | 25/25 | 25/25 | 380.5 | 289 |
| 1.148.0 | 25/25 | 25/25 | 335.5 | 354.5 |
| 1.149.1 | 25/25 | 25/25 | 345.5 | 355 |
| 1.150.0 | 25/25 | 25/25 | 340 | 371.5 |
| 1.151.0 Insiders (`fe7fbeb4f453`) | 25/25 | 25/25 | 333.5 | 343 |

Across 54 observations per revision the median went from 343 to 335 ms.
Load and concurrency varied across runs. The per-build values move in both
directions, so these results cannot establish a general UI speedup.

During the first universal batch the launcher exited with SIGTERM. On
1.143.1 and 1.150.0 the browser closed during Replace All. On Insiders
the runner timed out waiting for Replace. The cause was not established.
All nine universal runs completed in fresh profiles with unchanged packages.
The totals exclude the three interrupted attempts.

## Manual checklist for real VS Code (not run)

- [ ] In a multi-root workspace, open files with identical names, an ignored
      file and an unsaved buffer. Toggle exclusions and compare Open Editors
      against the expected paths and buffer contents.
- [ ] Cancel a large search while results stream, then change the query.
      Check ordering, truncation, progress and replacement availability.
- [ ] Navigate a long list, edit a selected match, undo and rerun. Ensure
      the stale selection cannot authorize Replace All.
- [ ] Change themes, edit a multiline comment and navigate rapidly while
      preview loads. Check colors, selected highlights and scroll position.
- [ ] Repeat with the sandbox enabled, on Windows, macOS and physical Remote
      SSH. Measure cold and warm searches independently on representative
      workspaces before drawing conclusions about interactive latency.

## Pre-release verification

On December 12, 2026, [PR #14](https://github.com/idfedorov09/jbsearch/pull/14)
merged into beta as `08587d3b3ca3ec57577f1e48dceeb70d5000c9f0`.
A clean clone of the candidate passed the syntax checks, 1,020 tests,
41 strict OpenSpec checks, universal packaging and seven pre-release builds.

- The seven [merge build artifacts](https://github.com/idfedorov09/jbsearch/actions/runs/49013933976)
  were reproduced locally using the merge timestamp, UTC and umask 0022.
  All SHA-256 values matched.
- Both [Marketplace](https://github.com/idfedorov09/jbsearch/actions/runs/49013933821)
  and [Open VSX](https://github.com/idfedorov09/jbsearch/actions/runs/49013933945)
  published version 0.4.8. Open VSX initially failed on the universal package
  and the exact record was absent. A retry of the failed job at the same
  commit succeeded. The first failure's cause is unknown. A separate check
  confirmed the identity, version, pre-release marker, platform and SHA-256
  of all 14 records against the merge artifacts.
- The 0.4.8 Linux x64 and universal artifacts each passed 25 automated
  desktop checks on 1.143.1, 1.150.0 and 1.151.0 Insiders. These 150 checks
  used the same Linux/Xvfb setup and sandbox exception described above.
  The manual checklist and other platform limitations still apply.
