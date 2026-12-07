# Edge 加载项上传填写表（v0.3.16）

Partner Center → Edge → **Create new extension** 之后，按下面逐项复制。所有文案已在 `03-文案/` 里有原文，这里是按 Edge 表单顺序的对应关系。

## 0. 账户状态

- 未通过账户验证前，`Publish` 不可用，但可以先建条目、填资料、传包（存草稿）。
- 入口：Edge 总览页黄色提示条里的 `Open Account Settings` → 完成邮箱验证；若显示 `Pending` 就等（个人账户通常 1–3 个工作日）。

## 1. Packages（上传包）

`发布\01-上传包\private-vault-history.zip`（18 项，89.2KB，manifest 版本 0.3.16，含 `_locales/zh_CN` 与 `_locales/en`）

## 2. Availability

- Visibility：`Public`
- Markets：`All markets`（若要控量，可先只勾中国 + 美国）

## 3. Properties

| 字段 | 填什么 |
| --- | --- |
| Category | `Productivity` |
| Website | 可留空；或填 `https://yylcdsl.github.io/private-vault-history/` |
| Support contact detail | 可留空；建议填 `https://yylcdsl.github.io/private-vault-history/` |
| Mature content | 不勾 |

## 4. Privacy

**Single purpose description（≤1000 字符，英文版）**

```
Provide a password-protected private space for bookmarks and browsing history: web pages the user explicitly saves and visits made during private sessions are encrypted inside the extension, and the native browser history for that time range is deleted only when the user explicitly asks. No other purpose.
```

**Permission justification**

- `history`：capture visits via `chrome.history.onVisited` only while private mode is on; delete the range from unlock time to now via `chrome.history.deleteRange` only when the user clicks "Clean exit". Never read for any other purpose; never transmitted.
- `storage`：store encrypted vault (bookmarks + history), password-derived hash and salts, and session metadata locally. The AES key lives only in `storage.session` (cleared on browser restart).
- `contextMenus`：add "Add to private bookmarks" entries on pages/links so the user can pick a target folder. Menu items mirror the user's own folder tree; page content is not read.
- `activeTab`：read the current tab's title and URL when the user clicks "Save current page" or uses the context menu. Only on explicit user action.
- `tabs`：get the active tab's title/URL for the save button, and open saved URLs with `chrome.tabs.create` when the user clicks a bookmark. Tab content is never read or modified.
- `sidePanel`：render the extension's own UI in the browser side panel. The user can switch to a popup in Settings; the permission is used for rendering only.
- `unlimitedStorage`：avoid quota failures when the vault grows. Data stays local; nothing is transmitted.

**Are you using remote code?** → `No`. All scripts are packaged in the submitted zip; no remote scripts, no `eval`, no dynamic code generation.

**Data usage** → 只勾 `Web history`，其余全部不勾。

**三项承诺** → 全部勾选（不出售数据 / 不用于单一用途之外 / 不用于信用、贷款、保险判定）。

**Privacy policy URL**

```
https://yylcdsl.github.io/private-vault-history/
```

## 5. Store listing

**名称**：`私有收藏与历史`（英文 `Private Vault & History`）

**简短描述（中文）**

```
密码保护的私有收藏与浏览记录，数据加密存于本机，与浏览器原生书签、历史完全隔离。
```

**详细描述（中文）**：`03-文案/中文商品页.md` 第 3 节整段（≥250 字符）

**详细描述（英文）**：`03-文案/English-listing.md` 的 Detailed description 整段

**图形资源**
- 商店图标：`02-图形/徽标-300x300.png`
- 截图（1280×800，最多 6 张）：`截图1-设置密码.png`、`截图2-解锁.png`、`截图3-私有收藏.png`、`截图4-私有历史.png`、`截图5-设置与清除.png`
- 促销图（选填）：`促销图-440x280.png`

## 6. Notes for certification（英文粘贴，约 900 字符）

```
Extension: Private Vault & History 0.3.16 (Manifest V3, localized name via _locales).

What it does: a password-protected vault for bookmarks and private browsing history, encrypted on-device. No network requests, no remote code, no eval, no remote scripts — everything ships in the package.

How to test:
1. Install, click the toolbar icon. Default UI is the popup; Settings lets you switch to a side panel.
2. First run: set a password (any non-empty string; no minimum length). The vault unlocks immediately.
3. Bookmarks tab: "Save current page" adds the active tab; folders can be created, renamed and dragged.
4. History tab: visits are recorded via chrome.history.onVisited only while the vault is unlocked. Entries are encrypted into chrome.storage and never leave the device.
5. "Clean exit" button: calls chrome.history.deleteRange(T0, now) for this profile, then locks. This is the only place history is deleted.
6. Export writes a plaintext JSON backup to Downloads on user action.

No test account, server, login or subscription is required. You can verify zero outbound requests in DevTools → Network while exercising all features.

Notes:
- All data is stored locally; chrome.storage.session holds the AES key and is cleared on browser restart.
- Web history is collected locally only, encrypted with AES-256-GCM, and is not transmitted.
- Password cannot be recovered by design (documented in the listing); uninstalling removes all data.
```

## 7. 提交后

- 点 `Publish` → 进入认证，官方口径最多 7 个工作日。
- 状态变 `In the Store` 后可拿到 `https://microsoftedge.microsoft.com/addons/detail/{id}` 链接，回填 README 与 `发布/README.md`。
- 后续更新：同一条目上传递增版本号的 zip（当前 0.3.16 已备好，下版从 0.3.17 起）。
