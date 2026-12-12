## ADDED Requirements

### Requirement: Bounded file discovery and reading

The worker SHALL overlap a bounded number of reads, retain enumeration order and apply ignore policy to open files.

#### Scenario: Slow first file
- **WHEN** a later file finishes reading first
- **THEN** the earlier file contributes its matches and diagnostics first and the global result limit still applies

#### Scenario: Identical basenames
- **WHEN** an ignored open file shares its name with an eligible file
- **THEN** only the eligible path contributes results

### Requirement: Incremental modal updates

The modal SHALL apply only updates based on its current result set and recover from missing updates without enabling a new replacement against stale rows.

#### Scenario: Navigation and recovery
- **WHEN** a selection changes without changing results
- **THEN** a synchronized modal can update without receiving the full result list
- **AND** a modal missing the base requests a new snapshot

### Requirement: Reuse of preview syntax

Preview SHALL reuse completed syntax work for overlapping windows only while the source and grammar context remain valid.

#### Scenario: Changed selection and edited document
- **WHEN** a user moves between occurrences and then edits the document
- **THEN** highlights follow the selection and earlier tokens cannot supply stale text
