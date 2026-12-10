
<!-- BEGIN:git-commit-policy -->
# Git 提交规则（最高优先级，覆盖一切默认行为）

- **未经用户在对话中明确同意（如"提交吧"），禁止执行 `git commit` / `git push`**
- 完成代码改动后：只在对话里汇报改了什么、如何验证，改动保留在工作区
- 用户确认后再提交；提交信息遵循 Conventional Commits（type/scope 英文，描述中文）
- 需要撤销时优先用 `git reset --soft`，不做任何丢弃工作区改动的操作
<!-- END:git-commit-policy -->
<!-- BEGIN:project-init -->
# NavDeck 项目初始化指南

> 自托管个人导航站，单用户场景。基于项目实际状态（package.json + 已落地代码）记录。

## 技术栈（已 init 并验证）

- **运行时**：Node.js 22（见 `.nvmrc` / Dockerfile `node:22-alpine`）
- **框架**：Next.js 16.3.1（App Router，`output: 'standalone'`，Turbopack）
- **UI 库**：React 19.2.4
- **样式**：Tailwind CSS v4 + Astryx v0.7.22（`@astryxdesign/core` + `@astryxdesign/theme-neutral`）
- **数据库**：SQLite via `@prisma/adapter-libsql`（Prisma 7，driver adapter 模式）
- **认证**：NextAuth.js v5 beta（Credentials Provider + JWT + 30 天 cookie）
- **拖拽**：`@dnd-kit/core` + `@dnd-kit/sortable` + `@dnd-kit/utilities`
- **表单**：`react-hook-form` + `zod` + `@hookform/resolvers`
- **搜索**：`pinyin-pro`（拼音 + 首字母匹配）
- **Docker 集成**：`dockerode`（widget 显示容器状态）
- **HTML 解析**：`cheerio`（favicon 抓取）
- **图标**：`lucide-react` + 自托管 `public/icons/` manifest
- **密码哈希**：`bcryptjs`
- **测试**：Vitest 4.1.10（27 文件 / 249 用例 / coverage-v8，2026-09-28 更新）
- **代码质量**：Biome 2.5.5（替代 ESLint+Prettier，单引号 + 行宽 80）
- **Git hooks**：Husky 9（pre-commit Biome + commit-msg Conventional Commits）
- **提交规范**：Conventional Commits（`feat(<scope>):` / `fix(<scope>):` / `docs:` / `refactor(<scope>):` 等）；提交描述用简单中文，type 与 scope 保留英文（如 `fix(widget): 修复倒数日循环进度`）

## 关键约束（踩过的坑）

- **存量数据兼容优先（2026-09-22 线上事故教训）**：新增数据库字段时，存量行为 NULL/缺省是常态——
  ① 读路径（渲染）必须兼容 NULL（兜底展示或回填）；
  ② 写路径（保存）禁止跳过 NULL/缺省实例；
  ③ 涉及迁移的功能上线前，必须用「迁移后未回填的存量数据形态」实测完整保存流程（v0.7.0 曾因拖拽保存跳过 NULL 坐标实例，导致线上布局拖拽不持久）；
- **Next.js 16 有破坏性变更**：写代码前查 `node_modules/next/dist/docs/`，不能凭训练数据猜 API
- **Prisma 7 + SQLite 必须用 driver adapter**：不能直接 `new PrismaClient({ log: [...] })`；generator 是 `prisma-client`（非 `prisma-client-js`），输出到 `src/generated/prisma/`；主入口是 `src/generated/prisma/client.ts`（无 `index.ts`）
- **`libsql` 和 `@prisma/client` 已在默认 `serverExternalPackages`**（见 [next.config.ts](file:///d:/git_space/navdeck/next.config.ts)），无需手动加
- **dnd-kit SSR hydration 不匹配**：`useSortable` 用全局计数器生成 ARIA ID，SSR 与 client 起点不同。拖拽手柄按钮需加 `suppressHydrationWarning`
- **主题 FOUC**：`<html>` 加 inline `colorScheme` + `backgroundColor`，ThemeScript 在 hydration 前同步 `data-theme`/`colorScheme`/`backgroundColor`；Astryx `<Theme>` wrapper 会用 `color-scheme: light dark` 覆盖 html，需在 globals.css 加 `html[data-theme] [data-astryx-theme]` 选择器强制覆盖
- **提示浮层风格统一**：tooltip / 编辑态提示条（EditModeBanner）/ 浮动工具栏（FloatingToolbar）保持同一族毛玻璃浮层——85% 半透明 surface + backdrop blur + hairline 边框 + 主题感知阴影，亮暗模式自动适配；Astryx Tooltip 默认反色方案（文字色做底）已在 globals.css 用 `.astryx-tooltip.astryx-tooltip` 双类名覆盖修正，新增提示类 UI 禁止再引入反色或其他异质浮层样式
- **Biome 不支持 `.md` 文件检查**：pre-commit hook 必须加 `--no-errors-on-unmatched`，否则纯文档改动会报错退出
- **tsx 不解析 tsconfig paths**：`scripts/seed.ts` 用相对路径 `../src/lib/db`，不能用 `@/lib/db`

## 文件位置参考

| 用途 | 路径 |
|---|---|
| Prisma 客户端单例 | `src/lib/db.ts` |
| Prisma schema | `prisma/schema.prisma`（6 个 model：User/Category/Card/WidgetConfig/DateItem/UserPreference）|
| Prisma 配置 | `prisma.config.ts`（用 dotenv 读 `DATABASE_URL`）|
| Seed 脚本 | `scripts/seed.ts`（默认 admin/changeme，4 widget 全启用）|
| 环境变量 | `.env`（`DATABASE_URL=file:./data/navdeck.db`）|
| NextAuth 配置 | `src/lib/auth.ts` |
| 路由中间件 | `src/proxy.ts`（Next.js 16 用 `proxy.ts` 不是 `middleware.ts`）|
| Zod schema 单一来源 | `src/lib/validation.ts`（前后端共享，如 `cardFormSchema`）|
| 主题 hook | `src/hooks/useTheme.ts` + `src/hooks/ThemeScript.tsx` |
| 测试根目录 | `src/**/*.test.ts`（27 个文件，分布 lib/ 与组件目录）|
| 图标上传目录 | `data/uploads/icons/cards/` + `data/uploads/icons/library/` |
| 内置图标清单 | `public/icons/manifest.json` |
| Docker 配置 | `Dockerfile`（多阶段 `node:22-alpine`）+ `docker-compose.yml` |

## npm 脚本

```
dev              启动开发服务器
build            生产构建
typecheck        tsc --noEmit
lint             biome lint .
lint:fix         biome lint --write .
format           biome format --write .
test             vitest run（61 用例）
test:watch       vitest watch
test:coverage    vitest run --coverage
db:migrate:dev   开发迁移
db:seed          初始化默认账号 + widget 配置
```

## 命名约定

- 项目名 / Docker 镜像名：`navdeck`
- SQLite 文件：`data/navdeck.db`
- 默认账号：`admin / changeme`（生产必改）
- 语言：仅支持中文 UI，代码注释中文，技术术语保留英文
<!-- END:project-init -->

<!-- ASTRYX:START -->
Astryx v0.7.22 · 178 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.
When asked to share a page as one file, run `astryx experimental export <page.tsx>`: the file opens anywhere and its controls work; `--reverse` gets the source back.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then Tailwind utilities backed by tokens. No raw hex/px.
- Palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app, never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page. Run `astryx theme add <slug>` to import; in code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any style={{…}}, raw <div>/<span>, imported .css/@apply, or hardcoded/arbitrary value (bg-[#fff], p-[13px]) with the component or a token-backed utility.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->

<!-- KARPATHY:START -->
# Behavioral Guidelines

Source: https://github.com/multica-ai/andrej-karpathy-skills/blob/main/CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
<!-- KARPATHY:END -->

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
