# Light-theme form control visibility

Mint dashboard controls now have a soft green-grey fill (#e4eee9) and muted sage border (#708e81). Inputs, textareas, dropdowns, comboboxes/listboxes and editable text surfaces share the treatment. Placeholder text remains readable; focus, disabled, read-only and invalid states stay distinct. Checkbox/radio styling preserves native semantics and keyboard interaction, with explicit compact square/circle dimensions, emerald selection and a visible checkbox mark. Forced-colour mode restores native checkbox/radio appearance. Shared confirmation textareas are included.

Scope: screen media and the authenticated Original Mint dashboard only. Existing Dark/public/print styles, form layouts, validation, permissions, data and submit behaviour are unchanged. Colour/range/hidden/action inputs are excluded from the general field fill rule.

Validation: production build passed; source comparison confirms pre-existing CSS unchanged. Normal and placeholder text contrast pass 4.5:1; white checked-state mark passes 4.5:1. Real configuration inputs, select, textarea and date fields reviewed with fictional data. Checkbox checked/unchecked interaction verified; computed size is square and checked fill is emerald. No records were submitted. No new implementation-mirroring tests were added for this visual adjustment.
