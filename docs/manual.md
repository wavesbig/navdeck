# NavDeck 使用手册

> 自托管 Docker 导航站，为 NAS 玩家而生。卡片化管理你的所有自托管服务，一眼掌握 NAS 状态。

---

## 01 认识 NavDeck

NavDeck 是一个部署在你自己 NAS 上的**导航起始页**。把 qBittorrent、Jellyfin、Alist 这些自托管服务做成一张张卡片，配合实时 Docker 状态监控和智能内外网地址切换，点一下就能到达正确的地方。

| 功能 | 说明 |
|------|------|
| 卡片化导航 | 分类组织 + 拖拽排序 + 批量管理，服务再多也井井有条 |
| Widget 栏 | NAS 状态、资源水位、qBittorrent、倒数日 / 正数日，实例化自由组合 |
| 内外网自动切换 | 在家走内网，在外走公网，点击卡片永远跳对地址 |
| 反代规则同步 | 一键把 Lucky 或 Gately 的反代规则同步成卡片 |
| 拼音全局搜索 | `⌘/Ctrl + K` 唤起，支持拼音和首字母缩写匹配 |
| 备份与迁移 | 一键导出 zip 全量备份；支持直接导入 Sun-Panel 配置文件或数据库迁移 |

## 02 快速上手

### 登录

首次使用请查看 `.env` 中的默认账号（`admin / changeme`），登录后请立即前往「设置 → 通用」修改密码。

![登录页](manual/img/01-login.png)

### 基本操作速查

| 操作 | 效果 |
|------|------|
| `⌘/Ctrl + K` | 全局搜索卡片 |
| 顶部搜索框 | 输入任意关键词回车，直接跳转当前选中的搜索引擎 |
| 右上工具栏「编辑」按钮 | 进入编辑模式，可拖拽卡片 / 分类，二次点击进入批量删除 |
| 右上工具栏「主题」按钮 | 明暗主题切换 |
| 右上用户菜单「关于」 | 查看版本号与更新日志 |
| Widget 栏 ＋ 按钮 | 添加新的 Widget 实例 |

手机等窄屏设备可点右上角的「⋯ 更多操作」，打开编辑、主题切换、设置等操作。进入编辑模式后，可点菜单旁的「完成」退出。

## 03 主页总览

主页自上而下分为四个区域：**品牌与时间**、**全局搜索框**、**Widget 栏**和**分类卡片区**。Widget 栏横贯首屏，网格按宽度自动 4 列 / 2 列切换。

![主页](manual/img/02-dashboard.png)

## 04 卡片与分类

### 添加卡片

点击分类标题旁的 **＋** 新建卡片，填写名称与地址即可。图标有三种来源：

1. **自动抓取 favicon** —— 填完地址自动尝试获取网站图标
2. **内置图标库** —— 275+ 精选自托管服务图标，支持搜索
3. **本地上传** —— 上传自定义图片

### 拖入 / 粘贴快速创建

把浏览器地址栏的 URL、书签或网页中的链接直接拖到 NavDeck 页面上，会出现「松开以添加卡片」的放置提示；松手后自动打开新建卡片弹框并**预填地址**。也可以在页面上直接 `Ctrl + V` 粘贴链接，效果相同。两种方式都会**优先抓取网站标题作为卡片名称**，抓取失败回退为域名，补上分类保存即可。

- 仅识别 http/https 链接
- 拖入文件（如图标上传）不受影响
- 与编辑模式下的卡片排序拖拽互不干扰

![拖入链接放置提示](manual/img/13-drag-create.png)

![松手后自动打开新建弹框并预填地址](manual/img/14-drag-create-modal.png)

### 卡片地址与内外网

每张卡片可以同时配置**内网地址**和**外网地址**。网络策略设为「自动」时，NavDeck 会探测哪个地址可达并优先跳转；也可以在「设置 → 通用」固定为内网或外网模式。

### 卡片打开方式

编辑卡片时，「打开方式」分段选择决定点击行为：

- **新标签页** —— 默认，在新标签页打开目标站点
- **弹框** —— 在当前页以 iframe 弹框打开，右下角手柄可拖拽调整宽高，尺寸自动保存

![打开方式分段选择](manual/img/15-card-open-mode.png)

![弹框预览](manual/img/16-card-dialog-preview.png)

弹框打开前会预检目标站点的嵌入限制，被拒绝时提供「新标签页打开」兜底。无论卡片设置了哪种方式，右键菜单始终有「弹框打开」入口。

### 分类管理

「设置 → 分类」中可以新建、重命名、拖拽排序分类，删除分类时其中的卡片会自动移入「未分类」。右上角也提供「导入 Sun-Panel」入口，可批量迁移已有面板数据（详见 [从 Sun-Panel 迁移导入](#从-sun-panel-迁移导入)）。

![分类管理](manual/img/07-settings-categories.png)

### 空状态

还没有任何卡片时，主页会显示空状态引导——「开始搭建你的导航台」，提供两个入口：

- **创建卡片**：打开新建卡片弹框，新卡片默认归入「未分类」
- **同步反代规则**：跳转「设置 → 同步」，配置 Lucky 或 Gately

添加第一张卡片后，空状态会自动消失。

![空状态引导](manual/img/12-empty-state.png)

## 05 全局搜索

按 `⌘/Ctrl + K` 唤起全局搜索。匹配规则覆盖**名称子串、全拼和拼音首字母缩写**——输入「jlc」也能找到「Jellyfin」。

![全局搜索](manual/img/03-search.png)

顶部搜索框则是**搜索引擎跳转入口**：输入非卡片关键词回车，直接用当前选中的引擎搜索。引擎可以在「设置 → 搜索」中增删改和排序。

![搜索设置](manual/img/08-settings-search.png)

## 06 Widget 小组件

Widget 栏支持 4 种小组件，**同类可重复添加、每个实例独立配置**，支持调整大小和拖拽排序：

| Widget | 说明 |
|--------|------|
| NAS 状态 | Docker 容器运行状态总览（在线 / 停止 / 总数） |
| 资源水位 | CPU / 内存 / 磁盘 IO 实时水位，30 秒自动刷新 |
| qBittorrent | 下载/上传速度、做种统计与剩余空间，10 秒自动刷新 |
| 倒数日 | 距离未来的重要日子还有几天，支持多日期项与每月重复 |
| 正数日 | 过去的重要日子已经过去了多少天 |

![添加 Widget](manual/img/04-widget-add.png)

> Docker 数据通过挂载的 `docker.sock`（或 `DOCKER_HOST`）获取；不可用时 Widget 会降级显示，不影响其他功能。

**qBittorrent 配置说明**：

- 添加时未配置连接会就地填写表单，右键 Widget「设置」可随时修改，保存时自动验证连接
- 填写 qB WebUI 根地址与账号密码（与浏览器登录 qB 相同）；生产部署推荐使用内网地址直连
- 走反向代理访问时，需关闭 qB 的「启用 Host header 属性验证」，并确保代理未拦截 `/api/` 请求
- 登录失败会自动退避重试，连续失败 3 次暂停以避免触发 qB IP 封禁；修正配置后在「设置」重新保存即可恢复
- 连接密码明文保存在配置中并随备份导出，请注意保管备份文件

## 07 反代规则同步

NavDeck 可以读取 Lucky 或 Gately 的 Web 反代规则，支持手动同步和后台自动同步。重新打开同步设置时，会恢复上次选中的来源页签。

**Lucky** 在后台「设置」页底部获取 **OpenToken**。

![Lucky 同步](manual/img/09-settings-integrations.png)

**Gately** 在后台打开「系统 → 设置 → API 令牌」，点击「新建令牌」。名称可填 `navdeck`，按需选择过期时间，仅将「Web 服务」设为「只读」（`webservice:read`）。点击「新建」后复制令牌。

![Gately 新建令牌界面，仅授予 Web 服务只读权限](manual/img/18-gately-api-token.png)

回到 NavDeck 的「设置 → 同步」，选择来源，填入后台地址与令牌，保存后启用规则同步。从 Lucky 迁移时，先在 Lucky 页签停用同步，再到 Gately 页签点击「立即同步」。反代规则的前端域名会用作卡片的外网地址，后端地址会用作内网地址。

Lucky 和 Gately 可以同时启用，各自保存连接、同步开关和「新卡片默认分类」。两个来源有相同网址时，可以在各自的分类里各建一张卡片。后续同步会按来源更新原卡片。

「自动同步」默认关闭。Lucky 和 Gately 可分别选择 15 分钟、30 分钟、1 小时（默认）、3 小时或 6 小时。已有间隔短于 15 分钟时，按 15 分钟执行。保存后，运行中的 NavDeck 按各自间隔同步，关闭浏览器后仍会运行。最近一次手动同步也计入该来源的间隔。同步页按上海时间显示上次同步时间。

当前来源删除或停用规则时，NavDeck 会标记对应卡片失效。同步页可以清理失效卡片，也可以恢复手动删除时跳过的规则。

停用 Lucky 并改用 Gately 时，外网地址与规则一对一匹配的旧卡片会继续使用，保留原有名称、分类和图标。若 Gately 已为同一规则建卡，重复卡片会出现在失效列表中，可手动清理。同步使用 Gately 监听器配置的外部访问协议和端口。[Gately API 文档](https://gately.cn/docs/reference/api-reference)

## 08 外观与壁纸

「设置 → 外观」提供明暗主题（亮色 / 暗色 / 跟随系统）、界面字体大小、卡片状态灯开关，以及自定义首页壁纸。

![外观设置](manual/img/06-settings-appearance.png)

![亮色主题](manual/img/02-dashboard.png)

![暗色主题](manual/img/11-dashboard-dark.png)

上传过的图标与壁纸统一在「设置 → 素材」中管理，可查看引用情况并安全清理。

![素材管理](manual/img/10-settings-assets.png)

## 09 站点设置

「设置 → 通用」集中管理站点级配置：

- **品牌** —— 自定义站点标题与 Logo
- **账号 / 安全** —— 修改用户名与密码（首次登录后务必改密）
- **网络** —— 网络策略：自动探测 / 固定内网 / 固定外网

![通用设置](manual/img/05-settings-general.png)

## 10 备份、恢复与数据导入

### 全量备份与恢复

「设置 → 通用 → 备份与恢复」：

- **导出备份** —— 一键下载 zip 压缩包，完整包含全站配置数据以及用户上传的所有图标与壁纸文件
- **从备份恢复** —— 上传备份 zip，在事务中清空重建并还原上传素材，无缝迁移至新实例

> 建议在修改大量配置或迁移 NAS 前先导出一份全量备份。

### 从 Sun-Panel 迁移导入

如果你此前使用 Sun-Panel 作为导航页，可一键批量导入分类与卡片，无需重新录入。

**操作入口**：
- 「设置 → 通用 → 备份与恢复」→ **导入 Sun-Panel**
- 「设置 → 分类」右上角 → **导入 Sun-Panel**

**支持格式**：
- **JSON 配置文件**：Sun-Panel 导出的 `.json` / `.sun-panel.json`
- **SQLite 数据库**：容器数据卷中的 `database.db` / `sun-panel.db`（原服务关闭时也能直接拷贝文件导入）

**导入模式**：
- **追加导入（推荐）**：保留现有数据，同名分类自动合并追加，其余分类依次新建
- **覆盖导入**：清空当前卡片与分类后重建；小组件、壁纸、搜索引擎与账号不受影响

**智能转换与容错**：
- **内外网对齐**：`lanUrl` 对应内网，`url` 对应外网；单地址时自动互为兜底
- **协议补齐**：自动为缺失协议的地址补齐 `http://`，防止死链
- **小窗保留**：Sun-Panel 的小窗模式（`openMethod: 3`）自动转换为 NavDeck 弹框 iframe 打开
- **图标适配**：图片外链完整保留，文本图标优雅降级为首字母色块

![从 Sun-Panel 导入预览](manual/img/17-sun-panel-import.png)

## 11 部署

推荐使用 Docker Compose 一键部署（详见仓库根目录 [README](../README.md)）：

```bash
docker compose up -d --build
```

容器启动时自动执行数据库迁移与种子写入，数据持久化在 `./data` 目录。Docker 监控需挂载 `/var/run/docker.sock`。

**安装到主屏（PWA）**：手机或桌面浏览器访问 NavDeck 后，在浏览器菜单中选择「添加到主屏幕 / 安装应用」，即可像原生应用一样独立窗口打开；静态资源会本地缓存，二次打开更快。

## 12 开源致谢

NavDeck 站在众多优秀开源项目的肩膀上，感谢这些项目（排名不分先后）：

| 项目 | 用途 |
|------|------|
| [Next.js](https://nextjs.org) | 全栈框架（App Router + Turbopack） |
| [React](https://react.dev) / [TypeScript](https://www.typescriptlang.org) | UI 与类型系统 |
| [Astryx](https://github.com/facebook/astryx) | UI 组件库与设计系统（neutral 主题） |
| [Tailwind CSS](https://tailwindcss.com) | 原子化样式 |
| [Prisma](https://www.prisma.io) + [libsql](https://turso.tech/libsql) | 数据库 ORM 与 SQLite 驱动 |
| [Auth.js (NextAuth v5)](https://authjs.dev) + [bcrypt.js](https://github.com/dcodeIO/bcrypt.js) | 认证与密码哈希 |
| [dnd-kit](https://dndkit.com) | 卡片 / 分类 / Widget 拖拽排序 |
| [React Hook Form](https://react-hook-form.com) + [Zod](https://zod.dev) | 表单与数据校验 |
| [pinyin-pro](https://github.com/zh-lx/pinyin-pro) | 拼音 / 首字母搜索匹配 |
| [dockerode](https://github.com/apocas/dockerode) | Docker 容器状态与资源监控 |
| [cheerio](https://github.com/cheeriojs/cheerio) | favicon 抓取解析 |
| [Lucide](https://lucide.dev) | 界面图标 |
| [dashboard-icons (homarr-labs)](https://github.com/homarr-labs/dashboard-icons) | 275+ 内置自托管服务图标 |
| [Lucky](https://lucky666.cn) | 反代规则 OpenAPI 同步数据源 |
| [SWR](https://swr.vercel.app) / [date-fns](https://github.com/date-fns/date-fns) / [adm-zip](https://github.com/cthackers/adm-zip) | 数据请求 / 日期处理 / 备份打包 |
| [Vitest](https://vitest.dev) / [Playwright](https://playwright.dev) | 单元测试与端到端测试 |
| [Biome](https://biomejs.dev) / [Husky](https://typicode.github.io/husky) / [commitlint](https://commitlint.js.org) | 代码质量与提交规范 |

**特别感谢** homarr-labs 的 dashboard-icons 项目为内置图标库提供数据源，以及 Lucky 项目的 OpenAPI 让导航站与反代规则无缝联动。

Widget 视觉设计参考了多款优秀作品：NaviDash 的卡片阴影配方与入场动画、Nothing OS 日期小组件的排版、Days Matter 的倒数日详情页、KWGT 的品牌像素强调色——感谢这些设计带来的灵感。

NavDeck 基于 [MIT License](../LICENSE) 开源，欢迎 Star、Issue 与 PR。
