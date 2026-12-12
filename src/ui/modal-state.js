'use strict';

// Keep the projection identical for webview snapshots, patches and TreeView.
function presentRow({
  id, uri, relativePath, label, range, lineText, previewMatchStart, previewMatchEnd,
  rootName, initialOrder, invalid, invalidReason, pending, unavailable, identityUnknown, resultRevision
}) {
  return {
    id, uri, relativePath, label, range, lineText, previewMatchStart, previewMatchEnd,
    rootName, initialOrder, invalid, invalidReason, pending, unavailable, identityUnknown, resultRevision
  };
}

// During streaming the controller only appends to the array. Revalidation
// replaces rows and the array, so retaining the previous length is essential.
function changes(previous, state, rows) {
  if (previous.id !== state.id || previous.generation !== state.generation ||
      previous.length > rows.length || !previous.rows ||
      (state.actionBinding && previous.token !== state.actionBinding.snapshotToken)) return;
  const edits = [];
  if (previous.rows !== rows) {
    for (let i = 0; i < previous.length; i++) {
      const old = previous.rows[i], row = rows[i];
      if (old === row) continue;
      if (old.id !== row.id || edits.length >= rows.length / 2) return;
      edits.push([i, presentRow(row)]);
    }
  }
  return { length: previous.length, edits, append: rows.slice(previous.length).map(presentRow) };
}

function modalMessage(delivery, state, rows) {
  const delta = changes(delivery, state, rows);
  const sequence = ++delivery.sequence;
  Object.assign(delivery, {
    id: state.id, generation: state.generation, length: rows.length, rows,
    token: state.actionBinding?.snapshotToken
  });
  return {
    type: 'state', clientId: delivery.clientId, sequence,
    ...(delta ? { state, delta } : { state: { ...state, results: rows.map(presentRow) } })
  };
}

module.exports = { modalMessage, presentRow };
