/**
 * 构建期预编译样式：把 Tailwind 产物内联成 TS 常量，供 Worker 以静态资源形式下发。
 *
 * 为什么不用 CDN 的在线编译器：`cdn.tailwindcss.com` 是一个运行时 JIT 编译器，
 * 每次打开页面都要下载约 78 KB 脚本并在浏览器里现场生成样式；FontAwesome 还要再拉
 * 一份 CSS + 字体文件。两者合计让每次打开管理后台付约 414 KB（压缩传输）的代价。
 * 预编译后：首次约 25 KB，重复打开只剩 API JSON。
 *
 * 用法：npm run build:css（deploy 前自动执行）
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const input = resolve(root, 'src/styles/tailwind.css');
const tmp = resolve(root, '.wrangler/css/app.css');
const output = resolve(root, 'src/styles/generated.ts');

mkdirSync(dirname(tmp), { recursive: true });

// 直接调用 Tailwind CLI 的入口脚本，避免 Windows 下 npx.cmd 的 spawn EINVAL
const tailwindCli = resolve(root, 'node_modules/tailwindcss/lib/cli.js');

execFileSync(
  process.execPath,
  [tailwindCli, '-i', input, '-o', tmp, '--minify', '--config', resolve(root, 'tailwind.config.js')],
  { cwd: root, stdio: 'inherit' }
);

const css = readFileSync(tmp, 'utf8').trim();
const hash = createHash('sha256').update(css).digest('hex').slice(0, 10);

const banner = `/* 该文件由 scripts/build-css.mjs 生成，请勿手工编辑。源文件：src/styles/tailwind.css */\n`;
const contents =
  banner +
  `export const APP_CSS_HASH = ${JSON.stringify(hash)};\n` +
  `export const APP_CSS = ${JSON.stringify(css)};\n`;

// 用项目自己的 Prettier 配置落盘：CI 会先重建本文件再跑 format:check，
// 生成器输出若不符合格式，门禁会在每次构建后稳定失败。
writeFileSync(
  output,
  await prettier.format(contents, {
    ...(await prettier.resolveConfig(output)),
    filepath: output,
  }),
  'utf8'
);
rmSync(tmp, { force: true });

const kb = (Buffer.byteLength(css, 'utf8') / 1024).toFixed(1);
console.log(`[build:css] ${output} 已生成（${kb} KiB，hash=${hash}）`);
