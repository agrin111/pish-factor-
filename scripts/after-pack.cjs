/**
 * Aghrin PishFactor — کوچک‌سازی بسته ویندوز (afterPack در electron-builder)
 *
 * electron-builder همه وابستگی‌های تولیدی package.json را داخل resources/app/node_modules
 * کپی می‌کند (next، @next/swc، @prisma/client، sharp، react و …)، در حالی که سرور Next.js
 * نسخه trace‌شده و کامل خودش را در .next/standalone/node_modules دارد. پوسته دسکتاپ
 * (desktop/*.cjs) فقط این سه بسته را لازم دارد:
 *
 *   embedded-postgres  ← اجرای PostgreSQL همراه برنامه
 *   pg                 ← ساخت دیتابیس و اعمال migrationها
 *   electron-updater   ← به‌روزرسانی خودکار
 *
 * این اسکریپت پس از ساخت پوشه win-unpacked و پیش از ساخت Setup/Portable اجرا می‌شود و:
 *   ۱) هر بسته‌ای را که در زنجیره وابستگی این سه بسته نیست از resources/app/node_modules حذف می‌کند؛
 *   ۲) فایل‌های اضافه PostgreSQL را حذف می‌کند (ترجمه پیام‌ها، کتابخانه‌های wxWidgets مربوط به
 *      StackBuilder، فایل‌های .lib توسعه، ecpg و …) — فایل‌های لازم برای initdb/postgres/pg_ctl می‌مانند؛
 *   ۳) از standalone، باینری sharp (next/image استفاده نمی‌شود) و typescript را حذف می‌کند؛
 *   ۴) فایل‌های *.map، *.d.ts و README بسته‌ها را پاک می‌کند.
 * در پایان وجود فایل‌های حیاتی بررسی می‌شود تا بسته خراب منتشر نشود.
 */
const fs = require('node:fs');
const path = require('node:path');

/** بسته‌هایی که پوسته دسکتاپ مستقیماً require/import می‌کند. */
const DESKTOP_RUNTIME_PACKAGES = ['embedded-postgres', 'pg', 'electron-updater'];

/** فایل‌های اجرایی PostgreSQL که embedded-postgres استفاده می‌کند. */
const PG_KEEP_EXECUTABLES = new Set(['postgres.exe', 'initdb.exe', 'pg_ctl.exe']);
/** DLLهای اضافه داخل native/bin (هیچ‌کدام از postgres/initdb/pg_ctl آن‌ها را import نمی‌کنند). */
const PG_DROP_BIN_DLLS = [
  /^wx.*\.dll$/i, // wxWidgets ← StackBuilder/pgAdmin
  /^libecpg.*\.dll$/i, // Embedded SQL in C
  /^libpgtypes\.dll$/i,
  /^testplug\.dll$/i,
  /^icuio\d+\.dll$/i,
  /^icutu\d+\.dll$/i,
  /^libcurl\.dll$/i, // فقط برای OAuth کلاینت libpq-oauth
];

let freedBytes = 0;
const removed = [];

function sizeOf(target) {
  let st;
  try {
    st = fs.lstatSync(target);
  } catch {
    return 0;
  }
  if (!st.isDirectory()) return st.size;
  let total = 0;
  for (const entry of fs.readdirSync(target)) total += sizeOf(path.join(target, entry));
  return total;
}

function remove(target, label) {
  if (!fs.existsSync(target)) return;
  const bytes = sizeOf(target);
  fs.rmSync(target, { recursive: true, force: true });
  freedBytes += bytes;
  if (label) removed.push({ label, bytes });
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** یافتن پوشه بسته به روش Node: از پوشه درخواست‌کننده به سمت بالا تا ریشه برنامه. */
function resolvePackageDir(name, fromDir, appDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    if (path.resolve(dir) === path.resolve(appDir)) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** مجموعه پوشه‌های همه بسته‌های لازم (زنجیره کامل dependencies و optionalDependencies). */
function collectRuntimeClosure(appDir) {
  const keep = new Set();
  const queue = [];
  for (const name of DESKTOP_RUNTIME_PACKAGES) {
    const dir = resolvePackageDir(name, appDir, appDir);
    if (!dir) throw new Error(`[after-pack] بسته لازم پوسته دسکتاپ پیدا نشد: ${name}`);
    queue.push(dir);
  }
  while (queue.length > 0) {
    const dir = queue.shift();
    if (keep.has(dir)) continue;
    keep.add(dir);
    const pkg = readJson(path.join(dir, 'package.json')) || {};
    const deps = { ...(pkg.optionalDependencies || {}), ...(pkg.dependencies || {}) };
    for (const dep of Object.keys(deps)) {
      const depDir = resolvePackageDir(dep, dir, appDir);
      if (depDir) queue.push(depDir); // وابستگی اختیاری پلتفرم دیگر نصب نشده است؛ مشکلی نیست
    }
  }
  return keep;
}

/** حذف بسته‌های سطح اول node_modules که در زنجیره لازم نیستند. */
function pruneDesktopNodeModules(appDir) {
  const nodeModules = path.join(appDir, 'node_modules');
  if (!fs.existsSync(nodeModules)) return;
  const keep = collectRuntimeClosure(appDir);
  const isKept = (dir) => {
    const real = fs.realpathSync(dir);
    for (const k of keep) {
      if (real === k || k.startsWith(real + path.sep)) return true;
    }
    return false;
  };
  for (const entry of fs.readdirSync(nodeModules)) {
    const full = path.join(nodeModules, entry);
    if (entry === '.bin') {
      remove(full);
      continue;
    }
    if (entry.startsWith('@')) {
      for (const scoped of fs.readdirSync(full)) {
        const scopedDir = path.join(full, scoped);
        if (!isKept(scopedDir)) remove(scopedDir, `node_modules/${entry}/${scoped}`);
      }
      if (fs.readdirSync(full).length === 0) fs.rmSync(full, { recursive: true, force: true });
      continue;
    }
    if (!isKept(full)) remove(full, `node_modules/${entry}`);
  }
  console.log(`  • بسته‌های باقی‌مانده پوسته دسکتاپ: ${keep.size}`);
}

/** حذف بخش‌های غیرضروری PostgreSQL همراه برنامه. */
function prunePostgres(appDir) {
  const pgPackage = resolvePackageDir('@embedded-postgres/windows-x64', appDir, appDir);
  if (!pgPackage) return;
  const native = path.join(pgPackage, 'native');
  const label = (p) => `postgres/${path.relative(native, p).split(path.sep).join('/')}`;

  for (const sub of ['share/locale', 'share/doc', 'share/man', 'include', 'doc', 'symbols', 'pgAdmin 4', 'stackbuilder']) {
    remove(path.join(native, sub), label(path.join(native, sub)));
  }

  const bin = path.join(native, 'bin');
  if (fs.existsSync(bin)) {
    for (const file of fs.readdirSync(bin)) {
      const full = path.join(bin, file);
      const lower = file.toLowerCase();
      const dropExe = lower.endsWith('.exe') && !PG_KEEP_EXECUTABLES.has(lower);
      const dropDll = PG_DROP_BIN_DLLS.some((re) => re.test(file));
      const dropSymbols = lower.endsWith('.pdb');
      if (dropExe || dropDll || dropSymbols) remove(full, label(full));
    }
  }

  const lib = path.join(native, 'lib');
  if (fs.existsSync(lib)) {
    for (const file of fs.readdirSync(lib)) {
      const lower = file.toLowerCase();
      const full = path.join(lib, file);
      if (lower.endsWith('.lib') || lower.endsWith('.a') || lower.endsWith('.pdb') || lower === 'pkgconfig') {
        remove(full, label(full));
      }
    }
  }
}

/** حذف بخش‌های بدون استفاده از node_modules سرور Next.js (standalone). */
function pruneStandalone(standaloneDir) {
  const nm = path.join(standaloneDir, 'node_modules');
  if (!fs.existsSync(nm)) return;
  // sharp فقط برای بهینه‌سازی تصویر next/image است؛ برنامه از آن استفاده نمی‌کند (images.unoptimized)
  remove(path.join(nm, '@img'), 'standalone/node_modules/@img (sharp)');
  remove(path.join(nm, 'sharp'), 'standalone/node_modules/sharp');
  // typescript فقط برای خواندن next.config.ts در زمان build است؛ standalone تنظیمات را داخل server.js دارد
  remove(path.join(nm, 'typescript'), 'standalone/node_modules/typescript');
  // موتورهای Prisma برای پلتفرم‌های غیر ویندوز (در صورت وجود)
  const prismaClient = path.join(nm, '.prisma', 'client');
  if (fs.existsSync(prismaClient)) {
    for (const file of fs.readdirSync(prismaClient)) {
      if (/(query_engine|libquery_engine|schema-engine)/.test(file) && !/windows/i.test(file)) {
        remove(path.join(prismaClient, file), `standalone/.prisma/client/${file}`);
      }
    }
  }
}

const JUNK_FILE = /(\.map|\.d\.ts|\.d\.mts|\.d\.cts|\.tsbuildinfo|\.markdown)$|^(changelog|history|readme)(\.md|\.txt)?$/i;

/** حذف فایل‌های بدون کاربرد در زمان اجرا (source map، تعریف‌های TypeScript، README) داخل یک node_modules. */
function pruneJunk(nodeModules) {
  if (!fs.existsSync(nodeModules)) return;
  let bytes = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && JUNK_FILE.test(entry.name)) {
        bytes += sizeOf(full);
        fs.rmSync(full, { force: true });
      }
    }
  };
  walk(nodeModules);
  freedBytes += bytes;
  removed.push({ label: `*.map / *.d.ts / README در ${path.relative(path.dirname(path.dirname(nodeModules)), nodeModules)}`, bytes });
}

function assertExists(file, what) {
  if (!fs.existsSync(file)) {
    throw new Error(`[after-pack] فایل حیاتی پس از کوچک‌سازی پیدا نشد (${what}): ${file}`);
  }
}

function verify(appDir, standaloneDir, platform) {
  for (const name of DESKTOP_RUNTIME_PACKAGES) {
    assertExists(path.join(appDir, 'node_modules', name, 'package.json'), name);
  }
  assertExists(path.join(standaloneDir, 'server.js'), 'Next.js server');
  assertExists(path.join(standaloneDir, 'assets', 'fonts', 'Vazirmatn-Regular.ttf'), 'فونت PDF');
  assertExists(path.join(standaloneDir, 'node_modules', 'pdfkit', 'js', 'data', 'Helvetica.afm'), 'pdfkit data');
  assertExists(path.join(standaloneDir, 'node_modules', 'exceljs', 'package.json'), 'exceljs');
  assertExists(path.join(standaloneDir, 'node_modules', 'next', 'package.json'), 'next');
  assertExists(path.join(standaloneDir, 'node_modules', '@prisma', 'client', 'package.json'), '@prisma/client');
  if (platform === 'win32') {
    const native = path.join(appDir, 'node_modules', '@embedded-postgres', 'windows-x64', 'native');
    for (const file of ['bin/postgres.exe', 'bin/initdb.exe', 'bin/pg_ctl.exe', 'bin/libpq.dll', 'share/postgres.bki', 'lib/plpgsql.dll', 'lib/dict_snowball.dll']) {
      assertExists(path.join(native, file), 'PostgreSQL');
    }
    if (!fs.readdirSync(path.join(native, 'bin')).some((f) => /^icudt\d+\.dll$/i.test(f))) {
      throw new Error('[after-pack] داده ICU (icudt*.dll) برای PostgreSQL پیدا نشد');
    }
    const engines = fs.readdirSync(path.join(standaloneDir, 'node_modules', '.prisma', 'client'));
    if (!engines.some((f) => /windows/i.test(f))) {
      throw new Error('[after-pack] موتور Prisma ویندوز در standalone پیدا نشد');
    }
  }
}

exports.default = async function afterPack(context) {
  const platform = context.electronPlatformName;
  const resources =
    platform === 'darwin'
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(context.appOutDir, 'resources');
  const appDir = path.join(resources, 'app');
  const standaloneDir = path.join(appDir, '.next', 'standalone');
  const before = sizeOf(context.appOutDir);

  console.log('\n✂ کوچک‌سازی بسته ویندوز (after-pack)…');
  pruneDesktopNodeModules(appDir);
  prunePostgres(appDir);
  pruneStandalone(standaloneDir);
  pruneJunk(path.join(appDir, 'node_modules'));
  pruneJunk(path.join(standaloneDir, 'node_modules'));
  verify(appDir, standaloneDir, platform);

  const after = sizeOf(context.appOutDir);
  const big = removed.filter((item) => item.bytes >= 500_000).sort((a, b) => b.bytes - a.bytes);
  const small = removed.filter((item) => item.bytes < 500_000);
  for (const item of big) console.log(`  − ${item.label} (${(item.bytes / 1e6).toFixed(1)} MB)`);
  if (small.length > 0) {
    const smallBytes = small.reduce((sum, item) => sum + item.bytes, 0);
    console.log(`  − ${small.length} مورد کوچک دیگر (${(smallBytes / 1e6).toFixed(1)} MB)`);
  }
  console.log(
    `✔ حجم پوشه برنامه: ${(before / 1e6).toFixed(0)} MB → ${(after / 1e6).toFixed(0)} MB ` +
      `(${(freedBytes / 1e6).toFixed(0)} MB حذف شد)\n`,
  );
};

// برای آزمایش دستی روی یک پوشه win-unpacked:  node scripts/after-pack.cjs release/win-unpacked
if (require.main === module) {
  const target = process.argv[2];
  if (!target) {
    console.error('usage: node scripts/after-pack.cjs <appOutDir> [platform]');
    process.exit(1);
  }
  exports
    .default({ appOutDir: path.resolve(target), electronPlatformName: process.argv[3] || 'win32', packager: { appInfo: {} } })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
