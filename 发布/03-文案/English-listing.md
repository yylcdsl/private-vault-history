# English listing (Chrome / Edge)

## Name
Private Vault & History

## Short description (≤132 chars)
Password-protected private bookmarks and browsing history, AES-256 encrypted and stored only on your device.

## Detailed description

```
Password-protected private bookmarks and browsing history.

Private Vault & History gives your browser a locked room that only you can open. Bookmarks and history you save here are encrypted with a key derived from your password (AES-256-GCM) and stored inside the extension — they never appear in the browser's own bookmarks bar or history list.

FEATURES
· Private bookmarks: save the current page, or right-click any page/link and choose a target folder
· Tree folders: create, rename, delete and move multi-level folders; drag rows to reorder, drop onto a folder to file it
· Private history: records visits while private mode is on; searchable, individually deletable, capped at 5,000 entries
· Clean exit: one click removes native browser history from the moment you unlocked until now, then locks the vault
· Locked by default: after a browser restart the vault is locked again and requires your password
· Choose the layout: a compact popup (default) or a persistent side panel that stays open while you browse; switch anytime, same data and features
· Shortcut: Alt+Shift+S saves the current page to the root folder
· Backup: export/import a plaintext JSON backup to move your data

SECURITY
· Key derived via PBKDF2 (150,000 iterations, two salts); the password itself is never stored
· Bookmarks and history are encrypted at rest with AES-256-GCM; the key lives in memory and session storage only
· Five wrong attempts trigger a 30-second lockout
· No network requests at all: no account, no telemetry, no ads, no analytics — your data never leaves the device

LIMITATIONS (stated honestly)
· While private mode is on, the native browser history still records visits; the extension deletes that time range when you clean-exit. The browser API cannot block recording in advance.
· Clean-exit deletes history for the whole browser profile in that time range, including other normal windows.
· Recently closed tabs, address-bar suggestions and new-tab top sites are outside the browser history API and may linger briefly.
· A forgotten password cannot be recovered; the data becomes permanently unreadable.
· Uninstalling the extension deletes all private data — export a backup first.
```

## Category
Productivity

## Tags
privacy, bookmarks, history, encryption, productivity
