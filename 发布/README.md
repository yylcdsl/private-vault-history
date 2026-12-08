# 私有收藏与历史 · 上架发布清单

一步做一件事，两个商店可以只选一个先上（建议先 Edge，免费且审核快）。

---

## 0. 这个文件夹里有什么

| 路径 | 用途 |
|---|---|
| `01-上传包/private-vault-history.zip` | 直接上传商店的扩展包（v0.3.18，含 _locales 双语清单，仅代码 + 图标，无测试/签名/说明文件） |
| `02-图形/截图1~5-*.png` | 1280×800 商店截图，两个商店通用 |
| `02-图形/商店图标-128.png` | Chrome 商店图标（128×128） |
| `02-图形/徽标-300x300.png` | Edge 扩展徽标（300×300，Edge 必填） |
| `02-图形/促销图-440x280.png` | 小促销磁贴（两个商店均选填，建议传） |
| `02-图形/横幅-1400x560.png` | Chrome 大型横幅（选填） |
| `03-文案/*` | 名称、简介、详细描述、权限说明、英文版，全部可直接复制 |
| `04-隐私政策/index.html` | 隐私政策网页（已托管：https://yylcdsl.github.io/private-vault-history/） |

> 截图是用扩展真实界面（同一套 HTML/CSS）渲染的示例数据，不含任何真实浏览记录。

---

## 这里已经齐了，只剩三件需要你本人操作

1. **注册开发者**：Edge 用微软账号（免费）；Chrome 用 Google 账号（一次性 5 美元）
2. **托管隐私政策**：已完成，地址 https://yylcdsl.github.io/private-vault-history/（第 3 步有细节）
3. **登录后台上传**：上传 zip、填文案、贴截图、填隐私政策链接、点提交

其余（包、图、文案、权限说明、待填字段）全部在本文件夹里，照抄即可。

---

## 1. Edge 加载项商店（免费，建议先做）

### 1.1 注册
1. 打开 https://partner.microsoft.com ，用微软账号登录
2. 注册为开发者（个人即可，免费，需邮箱验证）
3. 进入 https://partner.microsoft.com/dashboard/microsoftedge/overview
4. 点「创建新扩展」→ 新建提交

### 1.2 上传包
- 「包」页签：上传 `01-上传包/private-vault-history.zip`
- 上传成功后会解析出名称、版本 0.3.18、权限列表，核对一遍再下一步

### 1.3 可用性
- 可见性：**公开**
- 市场：全部分发（或只勾中国）
- 定价：免费

### 1.4 属性（Properties）
| 字段 | 填什么 |
|---|---|
| 显示名称 | 私有收藏与历史 |
| 分类 | 生产力 / 效率（Productivity） |
| 语言 | 简体中文（可再加 English） |
| 扩展徽标 | `02-图形/徽标-300x300.png` |
| 支持网站 | 留空 |

### 1.5 商店一览（Store listing）
| 字段 | 来源 |
|---|---|
| 简短描述 | `03-文案/中文商品页.md` 第 2 节 |
| 详细说明（≥250 字符） | `03-文案/中文商品页.md` 第 3 节 |
| 屏幕截图（最多 6 张） | `02-图形/截图1~5`，按顺序上传 |
| 小促销磁贴 | `02-图形/促销图-440x280.png` |
| 隐私政策 URL | https://yylcdsl.github.io/private-vault-history/ |

### 1.6 提交
- 测试说明：可写「安装后点工具栏图标，设置任意密码（长度不限）即可体验全部功能；无需账号、无需联网」
- 提交审核，通常 1~3 个工作日

---

## 2. Chrome Web Store（一次性 $5 开发者注册费）

### 2.1 注册
1. 打开 https://chrome.google.com/webstore/devconsole
2. 用 Google 账号登录，支付一次性 5 美元注册费（信用卡）
3. 填开发者名称与联系邮箱（会公开显示）

### 2.2 新建条目
1. 点「新增项目」→ 上传 `01-上传包/private-vault-history.zip`
2. 上传后进入「商品详情」页签填写

### 2.3 商品详情（Store listing）
| 字段 | 填什么 |
|---|---|
| 名称 | 私有收藏与历史 |
| 摘要（≤132 字符） | `03-文案/中文商品页.md` 第 2 节 |
| 说明 | `03-文案/中文商品页.md` 第 3 节 |
| 类别 | 生产力工具（Productivity） |
| 语言 | 中文（简体） |
| 商店图标 | `02-图形/商店图标-128.png` |
| 屏幕截图 | `02-图形/截图1~5`（至少 1 张，最多 5 张） |
| 小促销磁贴 | `02-图形/促销图-440x280.png`（选填） |
| 大型横幅 | `02-图形/横幅-1400x560.png`（选填） |

### 2.4 隐私规范（Privacy practices）——最容易被打回
逐项照 `03-文案/Chrome权限说明.md` 填：
1. **单一用途说明**（Single purpose）
2. **权限理由**（Permission justification）：`history` / `storage` / `contextMenus` / `activeTab` / `tabs` / `sidePanel` / `unlimitedStorage` 共 7 条，一条一段
3. **远程代码**：选「否，我没有使用远程代码」
4. **数据使用**：勾选「浏览记录（Web history）」；其余不勾
5. **三项承诺**：不出售给第三方 / 不用于无关用途 / 不用于判定信用度 —— 全部勾选
6. **隐私政策 URL**：`https://yylcdsl.github.io/private-vault-history/`

### 2.5 分发
- 可见性：公开、所有地区、免费
- 提交审核（新开发者可能 1~7 个工作日）

---

## 3. 隐私政策托管（已完成）

已用 GitHub Pages 托管，地址：

**https://yylcdsl.github.io/private-vault-history/**

- 源文件：仓库 `docs/index.html`（源文件在 `发布/04-隐私政策/index.html`，两份内容一致）
- Pages 配置：`main` 分支 / `docs` 目录
- 已验证：HTTP 200，正文完整，可直接填进两个商店后台的「隐私政策」字段

> 以后改政策正文，改 `docs/index.html` 并推送到 `main` 即可，约 1 分钟后自动重新发布。

> 注意：Chrome 审核明确要求政策放在指定字段里，写在描述里会被判为未提供。

---

## 4. 提交前 30 秒自检

- [ ] zip 里没有 `dist.pem`、`.crx`、`test/`、`.bat`、`.reg`（当前包已清理）
- [ ] 版本号与要发布的一致（当前 0.3.18）
- [ ] 在干净的 Chrome/Edge 里加载 `dist` 走一遍：设密 → 收藏 → 选目录 → 拖拽 → 清除退出
- [ ] 界面形态各试一次：默认点图标开侧边栏；设置里切「弹出面板」后点图标弹小窗口，切回即时恢复
- [ ] 隐私政策链接在无痕窗口里能打开
- [ ] 截图与实际界面一致（0.3.14 改了收藏页工具行布局，截图按 0.3.18 界面重出）

---

## 5. 上架之后

- 改动代码 → 版本号 +0.0.1 → 重新打 zip → 后台上传「新版本」→ 审核通过自动更新
- 商店安装是新扩展 ID，与开发者模式实例数据不通；迁移用导出备份 → 导入备份
- `dist.pem` 是本地 CRX 的签名私钥，**不要上传、不要提交 Git、离线备份一份**

## 6. Edge 商店提交记录

- 提交日期：2026-12-01；**状态：`Live`（已上架）**，审核当日通过
- 版本：0.3.10；Category Productivity；Visibility Public；Languages English (United States)（描述为中文）
- **Store ID**：`0RDCKBNJH278`
- **CRX ID**：`bofpnpkgkjoifbmiocnajpchhbadfmia`
- Product ID：`fa5e56be-24db-492f-8dbd-211a77883b65`
- **商店页 URL**：https://microsoftedge.microsoft.com/addons/detail/bofpnpkgkjoifbmiocnajpchhbadfmia （已验证 HTTP 200，页面标题为“私有收藏与历史 - Microsoft Edge Add-ons”）
- 注意：Edge 上架的 ID 与 Chrome 侧的 `agkjfdjoiigifaoa` **不同**——Edge 会用自家密钥重新签名；两端数据不互通，迁移靠导出/导入备份
- 上线初期商店搜索索引未收录（新扩展需 1–3 天 + 无安装量权重），先用直链分发；后续版本可加 `_locales` 声明 zh-CN 以改善中文搜索命中
## 7. 0.3.11 双语包

- 改动：`manifest.json` 加 `default_locale: zh_CN`，name/description/default_title/命令说明改为 `__MSG_*`；新增 `_locales/zh_CN/messages.json`、`_locales/en/messages.json`
- 目的：Edge 现在能识别出中文语言，可在后台给商店详情**新增「中文（简体）」语言行**，改善中文搜索命中；Chrome 侧同样按浏览器语言显示中文名或英文名
- Edge 更新流程：`Extension overview → Update` → 上传新 zip → `Store listings` 点 `Add a language` 选「中文(简体)」，把 `05-Edge上传填写表.md` 的中文文案/截图/logo 填进去 → `Publish`
- 注意：0.3.10 已 `Live`，更新提交同样要走认证；更新期间旧版本继续在架

## 8. 0.3.12 收藏唯一

- 改动：`shared/tree.js` 新增 `normalizeUrl / findUrl / addUrlUnique / dedupe`；`background.js` 的快捷键与右键菜单、`popup.js` 的「收藏当前页」三处入口统一走唯一校验；`popup.js` 载入时清理历史重复并弹 toast，导入备份时去重；`options.js` 导入/导出改走 v2 树并去重
- 规则：同一网址按「协议/主机小写 + 去掉 `#` 片段 + 去掉末尾根斜杠、保留 query」归一化后全库唯一；重复时角标闪 `=`、面板提示并定位到已有条目，不写盘
- 产物：`dist` 与 `dist.crx`、`private-vault-history.zip`（**17 项**，85.8KB）
- 更新流程：`Extension overview → Update` 上传 `发布\01-上传包\private-vault-history.zip` → `Publish`（0.3.11 若还没传，直接提交 0.3.18 即可，无需先传旧版）

## 9. 0.3.13 加密备份

- 改动：新增 shared/backup.js（pv-backup v3 信封：PBKDF2-SHA256 派生 + AES-GCM-256 加密）；popup.js 与 options.js 的导出改为弹窗另设备份密码后写密文，导入识别信封并提示输入备份密码解密；options.html 补上此前缺失的 shared/tree.js 引用
- 兼容：仍可导入早期明文备份（会提示"未加密的旧格式"），导入后统一去重、清成 v2 树
- 产物：dist、dist.crx、private-vault-history.zip（**18 项**，89.2KB）
- 测试：	est/backup-test.js 17 例（往返、错误密码、密文篡改、异常迭代参数、每次新盐）

## 10. 0.3.14 界面修复

- 「收藏当前页」与「新建文件夹」并排放到同一行，各占一半宽度
- 收藏/历史页改为「工具行固定 + 列表独立滚动」：工具行不再随内容滚走，列表滚到底部时按钮仍在可视区
- 顺带修掉窄窗口下整页被 flex 子项撑宽（页签"设置"被裁）的问题：工具行子项 min-width 归零
- 图标按钮文案同步为「导出备份（加密）」；设置页说明改为 AES-256-GCM
- 产物：dist、dist.crx、private-vault-history.zip（**18 项**，89.2KB）

## 11. 0.3.15 工具行单行化（已在 0.3.16 撤销）

- 搜索框、「收藏当前页」、「新建文件夹」合并到同一行，按钮不参与拉伸，只让搜索框按剩余宽度收缩
- 按钮字号 12px、内边距 9px，360px 级窄侧边栏下仍能单行容纳
- 产物：dist、dist.crx、private-vault-history.zip（**18 项**，89.2KB）；截图 3 已按新布局重出

## 12. 0.3.16 撤销单行排布

- 撤销 0.3.15 的「三件套挤一行」：恢复为「搜索框 + 收藏当前页」一行、「＋ 新建文件夹」独占一行的原始排布，按钮文案还原
- 保留 0.3.14 的滚动修复：工具行仍固定在顶部，只有列表滚动
- 产物：dist、dist.crx、private-vault-history.zip（**18 项**，89.2KB）；截图 3 已还原为两行排布

## 13. 0.3.17 列表顶部根行（移除工具栏「新建文件夹」）

- 收藏列表最上方新增一行「全部收藏」（虚拟根行）：带折叠箭头、`＋`（根级新建）、`改`（可改名，留空恢复默认）
- 该行只是 UI 合成行，不写进 vault —— 收藏数据仍是 v2 树的根数组，**老数据、导出备份、导入流程零改动**
- 工具栏随之下移出「＋ 新建文件夹」按钮，工具行只剩「搜索框 + 收藏当前页」；`#bm-new-folder` 监听保留空值保护
- 根行名称与展开状态存 `pv_settings.rootName / rootOpen`（明文，非隐私），旧版本无此字段时回退「全部收藏 / 展开」
- 细节：空库也显示根行（否则没有新建入口）；搜索模式不显示（结果为拍平视图）；拖到根行 = 移到根级末尾；根行不能重命名以外的删除/移动；改密时改为合并写 settings，避免抹掉 `rootName`
- 产物：dist、dist.crx、private-vault-history.zip（**18 项**，90.6KB）；截图 3 已按带根行的界面重出

## 14. 0.3.18 弹窗宽度固定 400px

- 症状：弹出面板宽度随内容变化，切「收藏」和「历史」时窗口宽窄不一，最长的那条把窗口顶到浏览器上限
- 原因：`body` 原来是 `width:100%`，弹窗宽度由内容反推；长标题/长网址在「不设上限」的容器里不会截断，直接把窗口撑宽
- 修法：`body` 固定 `width:400px`，侧边栏形态用 `html.pv-sidepanel body{width:100%}` 接管；列表行与 `.url a` 补 `min-width:0` + 块级 + 省略号
- 验证：塞入 200+ 字符标题/网址后，两个页签宽度都稳定 400px，超长文字一律「…」截断，无横向溢出
- 产物：dist、dist.crx、private-vault-history.zip（**18 项**，90.9KB）；截图无需重出（宽度与旧截图一致）
