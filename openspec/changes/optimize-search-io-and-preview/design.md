## Context

Source identity, replacement approvals and presentation ordering follow ADRs 0012 through 0016.

## Goals / Non-Goals

Reduce repeated work without changing the search model, native TreeView or replacement authority.

## Decisions

Follow [ADR 0020](../../../docs/adr/0020-search-io-and-modal-updates.md). Use the stable [Webview messaging API](https://code.visualstudio.com/api/references/vscode-api#Webview) and [TextDocument](https://code.visualstudio.com/api/references/vscode-api#TextDocument) versions. Use ripgrep type filters only for literal names. Keep state recovery distinct from replacement approval.

## Risks / Trade-offs

Parallel reads retain more in-flight bytes. Bound the window by file limits. Restrict the preview cache to a small working set. Resynchronize dropped modal updates and keep full snapshots for initial and reordered data.
