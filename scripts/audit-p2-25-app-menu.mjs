/**
 * R3 · G-7「原生菜单」审计脚本。
 *
 * ## 对标依据
 * `napcat-desktop-features.md` B 类 #2（实测对方 exe）：
 * ```
 * [EXE:CopyCutPasteSelectAllUndoRedoMinimizeMaximizeFullscreenHideHideOthersShowAllCloseWindowAboutServicesBringAllToFront]
 * [EXE:accelerator]
 * ```
 *
 * ## 逐项对照
 * features 证据里的每一项，都要能在这个菜单里找到对应。
 * macOS 专属项（HideOthers / ShowAll / Services）单独标注为「不做」并说明理由。
 *
 * 用法：node scripts/audit-p2-25-app-menu.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIST = path.join(ROOT, 'dist', 'main');

let passed = 0;
let failed = 0;
const failures = [];
function ok(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; failures.push(`${name}${extra ? ' :: ' + extra : ''}`); console.log(`  FAIL  ${name}${extra ? ' :: ' + extra : ''}`); }
}
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

console.log('\n=== R3 · G-7 原生菜单审计 ===\n');

const menu = await import(pathToFileURL(path.join(DIST, 'app-menu.js')).href);
const template = menu.buildAppMenuTemplate();

/* ---------------- 1. 顶级菜单 ---------------- */
console.log('[1] 顶级菜单');
{
  const labels = template.map((m) => m.label);
  ok('有 4 个顶级菜单', template.length === 4, labels.join(','));
  ok('编辑', labels.includes('编辑'));
  ok('视图', labels.includes('视图'));
  ok('窗口', labels.includes('窗口'));
  ok('帮助', labels.includes('帮助'));
  ok('每个顶级菜单都有 submenu', template.every((m) => Array.isArray(m.submenu) && m.submenu.length > 0));
}

/* ---------------- 2. features 证据逐项对照 ---------------- */
console.log('\n[2] features B 类 #2 证据逐项对照');
{
  /** 收集模板里所有 role。 */
  const roles = new Set();
  const walk = (items) => {
    for (const it of items) {
      if (it.role) roles.add(it.role);
      if (it.submenu) walk(it.submenu);
    }
  };
  walk(template);

  // 证据里有的、我们做了的
  const expected = [
    ['Copy', 'copy'], ['Cut', 'cut'], ['Paste', 'paste'], ['SelectAll', 'selectAll'],
    ['Undo', 'undo'], ['Redo', 'redo'], ['Minimize', 'minimize'],
    ['Fullscreen', 'togglefullscreen'], ['Hide', 'hide'], ['CloseWindow', 'close'],
    ['BringAllToFront', 'front']
  ];
  for (const [label, role] of expected) {
    ok(`证据项 ${label} → role '${role}'`, roles.has(role));
  }

  // Maximize：Electron 没有 'maximize' role，用 'window'（切换最大化）
  ok("证据项 Maximize → role 'window'（Electron 无 maximize role）", roles.has('window'));

  // About：我们用自定义项（走「设置 → 关于」），不是 role 'about'
  const aboutItem = template
    .flatMap((m) => (Array.isArray(m.submenu) ? m.submenu : []))
    .find((it) => String(it.label ?? '').includes('关于'));
  ok('证据项 About → 有「关于 SnowCatQQ Desktop」项', !!aboutItem);
  ok('关于项走既有的设置入口', typeof aboutItem?.click === 'function');

  // macOS 专属：明确不做
  const macOnly = ['hideOthers', 'services'];
  ok('macOS 专属项（HideOthers/Services）不做', !macOnly.some((r) => roles.has(r)));

  // 源码里要写明为什么不做
  const src = read('src/main/app-menu.ts');
  ok('源码注明 macOS 专属项不做的理由', src.includes('macOS'));
  ok('源码注明与 features 证据的对应关系', src.includes('features'));
}

/* ---------------- 3. 原生 role 而非自绘点击 ---------------- */
console.log('\n[3] 用原生 role（焦点上下文正确）');
{
  const src = read('src/main/app-menu.ts');
  ok('编辑菜单全部用 role', /role: 'undo'/.test(src) && /role: 'copy'/.test(src) && /role: 'paste'/.test(src));
  ok('窗口菜单用 role minimize / close', /role: 'minimize'/.test(src) && /role: 'close'/.test(src));
  ok('说明了为什么用 role（焦点上下文）', src.includes('焦点'));
  /*
   * 自绘点击要尽量少 —— 能用原生 role 的就用 role（焦点上下文才正确）。
   * 目前允许两处，都有明确理由：
   *   - 「关于 SnowCatQQ Desktop」：复用既有的设置入口
   *   - 「收起 / 展开侧栏」：原生 role 没有这个能力，只能自绘
   * 以后新增自绘点击必须先改这里的白名单，并写清理由。
   */
  const ALLOWED_CLICKS = ['关于 SnowCatQQ Desktop', '收起 / 展开侧栏'];
  const customClicks = template
    .flatMap((m) => (Array.isArray(m.submenu) ? m.submenu : []))
    .filter((it) => typeof it.click === 'function')
    .map((it) => String(it.label ?? ''));
  const unexpected = customClicks.filter((l) => !ALLOWED_CLICKS.includes(l));
  ok('自绘点击都在白名单里（每处都有明确理由）',
    unexpected.length === 0,
    unexpected.length ? `未登记：${unexpected.join(' | ')}` : `现有：${customClicks.join(' | ')}`);
  ok('「关于」与「收起/展开侧栏」两处自绘点击都在',
    customClicks.includes('关于 SnowCatQQ Desktop')
    && customClicks.includes('收起 / 展开侧栏'),
    `现有：${customClicks.join(' | ')}`);
}

/* ---------------- 4. 安装与弹出 ---------------- */
console.log('\n[4] 安装与弹出');
{
  const src = read('src/main/app-menu.ts');
  ok('有 installAppMenu', /export function installAppMenu/.test(src));
  ok('用 Menu.setApplicationMenu 注册（accelerator 才全局生效）', /Menu\.setApplicationMenu/.test(src));
  ok('有 popupAppMenu', /export function popupAppMenu/.test(src));
  ok('popup 用 menu.popup()', /\.popup\(\{/.test(src));
  ok('popup 定位用光标位置', /getCursorScreenPoint/.test(src));

  const idx = read('src/main/index.ts');
  ok('主进程已安装菜单', /installAppMenu\(\)/.test(idx));
  ok('不再用 setApplicationMenu(null) 禁用菜单', !/setApplicationMenu\(null\)/.test(idx));
  ok('不再 import 未使用的 Menu', !/import \{ app, BrowserWindow, Menu \}/.test(idx));

  const ipc = read('src/main/ipc.ts');
  const preload = read('src/preload/index.ts');
  const types = read('src/shared/types.ts');
  ok('IPC 有 menu:popup', /ipcMain\.handle\('menu:popup'/.test(ipc));
  ok('preload 有 menuPopup', /menuPopup: \(\) => invoke\('menu:popup'\)/.test(preload));
  ok('ShellApi 有 menuPopup', /menuPopup\(\): Promise<boolean>/.test(types));
}

/* ---------------- 5. 标题栏入口 ---------------- */
// 2026-11-24 修正：原来读的是 components/TitleBar.tsx —— 那是**未接线**的残件，
// 断言全在钉幻影。现在核对**实挂**的 ui.tsx TitleBar（残件已于 2026-12-08 删除）。
console.log('\n[5] 标题栏入口');
{
  const tb = read('src/renderer/ui.tsx');
  ok('标题栏有菜单按钮', /title-menu/.test(tb));
  ok('有 aria-label', /aria-label="应用菜单"/.test(tb));
  ok('有 title 提示', /title="应用菜单/.test(tb));
  ok('点击调用 menuPopup', /\.menuPopup\(\)/.test(tb));
  // JSX 片段里比较顺序：菜单按钮必须在最左（先于侧栏切换按钮）
  const jsx = tb.slice(tb.indexOf('<header className="titlebar">'));
  ok('菜单按钮在最左（先于侧栏切换，符合菜单惯例）',
    jsx.indexOf('title-menu') >= 0 && jsx.indexOf('title-menu') < jsx.indexOf('titlebar-sidebar-btn'));
}

/* ---------------- 6. 品牌名残留（R0 遗漏，支柱 1 应有之义） ---------------- */
console.log('\n[6] 用户可见品牌名（支柱 1）');
{
  const comp = read('src/renderer/pages/Components.tsx');
  const settings = read('src/renderer/pages/Settings.tsx');
  const terminal = read('src/renderer/pages/TerminalPage.tsx');
  const capture = read('src/renderer/pages/CapturePage.tsx');
  ok('组件页不再写「NapCat Base」', !/>NapCat Base</.test(comp));
  // 2026-12-08 修正：原来读的是未接线的 components/SettingsModal.tsx（幻影），
  // 真正的品牌残留在实挂的 Settings.tsx / TerminalPage.tsx —— 现改钉活文件。
  ok('设置页不再写可见品牌名「NapCat Base」', !/NapCat Base/.test(settings));
  ok('终端横幅不再写可见品牌名「NapCat Base」', !/NapCat Base/.test(terminal));
  ok('截图路径说明用的是新目录', !capture.includes('%APPDATA%\\napcat-base\\screenshots'));
  ok('截图路径说明提到 snowcatqq-desktop', capture.includes('snowcatqq-desktop'));

  // 必须保留的契约标识
  const remote = read('src/renderer/pages/Remote.tsx');
  const webview = read('src/renderer/components/WebWebView.tsx');
  ok('远端目录名 napcat-base 保留（远端部署契约，改了会失联）', remote.includes('napcat-base'));
  ok('webview partition 保留（内核资源分区契约）', webview.includes('napcat-base-webui'));
}

console.log(`\n=== 结果：${passed} PASS / ${failed} FAIL ===\n`);
if (failed > 0) {
  console.log('失败项：');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
