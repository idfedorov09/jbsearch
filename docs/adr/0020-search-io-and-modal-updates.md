# ADR 0020: Overlap disk reads and reuse search presentation work

- Status: Accepted
- Date: 2026-12-12

## Context

File enumeration awaited every disk operation and retained all eligible paths
for Open Editors. Each navigation sent every result to the modal and started
TextMate again at the beginning of its bounded prefix. These costs increase
with the size of the workspace, result set or preview prefix.

## Decision

Allow up to four file preparations in one worker. Reduce that number as the
configured file limit grows, using 16 MiB divided by that limit with at least
one slot. This bounds the number of concurrent reads, not total process memory.
Apply each prepared effect in enumeration order. Matching, limits, diagnostics
and progress have one writer. Reuse the initial bytes from the same verified
file handle for ZIP detection, binary classification and decoding.

For Open Editors, enumerate only roots containing candidates, up to their
maximum depth. Use ripgrep type filters for small sets of literal basenames.
Keep the normal ignore rules and intersect paths exactly even with a filter.
When names cannot be represented safely, omit the name filter.

Extend [ADR 0016](0016-search-presentation-and-approval-cost.md) with an
opt-in per-webview sequence. Within a generation only streaming appends to
the same results array. Other changes replace the array and affected rows.
Maintain that invariant when adding new result producers. The modal receives
metadata, appended rows and changed rows. Initial delivery, new approvals,
reordering, shrinking or a missing base require full snapshots. A gap clears
the actionable rows and requests resynchronization. The native tree still
uses full provider snapshots. Approval and disk preflight remain independent
of presentation optimizations, as in [ADR 0014](0014-replace-all-preflight.md).

Keep completed token arrays and rule stacks for one document context, up to
128 lines and 256 KiB of token array bytes. The latter excludes rule stacks
and library allocations. Match document URI, version, hash, language, grammar
and prefix origin. Invalidate on theme or registry reset. Rebuild highlights
on every selection. Show the bounded fallback on timeout and try once more
only for a live selection. Long lines keep the plain-text fallback.

## Alternatives and consequences

Unlimited reads can exhaust descriptors and change which results reach a
limit. Positive ripgrep globs can override ignores. Cross-request ignore
caching requires independent invalidation when ignore rules change. A
host-only sequence number cannot authorize a replacement. Retaining the
whole document's tokenization would make memory use depend on file length.
The chosen limits trade some repeated work for bounded state and recovery.

## References

- [VS Code Webview and postMessage](https://code.visualstudio.com/api/references/vscode-api#Webview)
- [VS Code TextDocument](https://code.visualstudio.com/api/references/vscode-api#TextDocument)
- [ripgrep file types](https://github.com/BurntSushi/ripgrep/blob/master/GUIDE.md#manual-filtering-file-types)
- [Change design](../../openspec/changes/optimize-search-io-and-preview/design.md)
