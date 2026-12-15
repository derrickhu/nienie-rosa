#!/usr/bin/env node
/**
 * Build a clean, self-contained WeChat MiniGame package into `wechat-minigame/`:
 *   1. Empties `wechat-minigame/` in-place (preserving directory inode for DevTools!)
 *   2. Runs `tsc --noEmit` & Vite IIFE bundle (`src/main.wechat.ts` -> `wechat-minigame/game-bundle.js`)
 *   3. Copies `platform/wechat/*`, `public/textures`, `public/audio`, `public/icons` into main package (< 4 MB)
 *   4. Places all 30 real-3D GLB models (`public/models/*.glb`) into WeChat native subpackage
 *      `wechat-minigame/subpkg_models/models/` (20 MB subpackage limit, ZERO CDN needed!)
 *   5. Audits BOTH main-package (< 4 MB) and total-package (< 20 MB) limits
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'wechat-minigame');
const SUBPKG_MODELS_DIR = path.join(OUT_DIR, 'subpkg_models');
const PLATFORM_DIR = path.join(ROOT, 'platform', 'wechat');
const PUBLIC_DIR = path.join(ROOT, 'public');

function copyRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store' || entry.startsWith('_audition')) continue;
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function getDirSize(dir, excludeTopDir = null) {
  let total = 0;
  const files = [];
  function walk(d, isRoot = false) {
    for (const entry of fs.readdirSync(d)) {
      if (isRoot && excludeTopDir && entry === excludeTopDir) continue;
      const full = path.join(d, entry);
      const st = fs.statSync(full);
      if (st.isDirectory()) walk(full, false);
      else {
        total += st.size;
        files.push({ rel: path.relative(dir, full), size: st.size });
      }
    }
  }
  walk(dir, true);
  return { total, files };
}

console.log('[build-wechat] Step 1/4: Cleaning output directory in-place (preserving inode & game.json for DevTools)...');
fs.mkdirSync(OUT_DIR, { recursive: true });
const KEEP_FOR_OVERWRITE = new Set(['game.json', 'project.config.json', 'game.js']);
for (const entry of fs.readdirSync(OUT_DIR)) {
  if (KEEP_FOR_OVERWRITE.has(entry)) continue;
  const target = path.join(OUT_DIR, entry);
  // DevTools watches game.json during rebuilds. Keep its referenced entry
  // continuously available, while still removing stale models and other files.
  if (target === SUBPKG_MODELS_DIR && fs.lstatSync(target).isDirectory()) {
    for (const child of fs.readdirSync(target, { withFileTypes: true })) {
      if (child.name === 'game.js' && child.isFile()) continue;
      fs.rmSync(path.join(target, child.name), { recursive: true, force: true });
    }
    continue;
  }
  fs.rmSync(target, { recursive: true, force: true });
}

console.log('[build-wechat] Step 2/4: Typecheck + Vite WeChat IIFE bundle...');
execFileSync('npx', ['tsc', '--noEmit'], { cwd: ROOT, stdio: 'inherit' });
execFileSync('npx', ['vite', 'build', '--config', 'vite.config.wechat.ts'], {
  cwd: ROOT,
  stdio: 'inherit',
});

console.log('[build-wechat] Step 3/4: Copying WeChat shell, main assets & subpkg_models (30 GLBs)...');
copyRecursive(PLATFORM_DIR, OUT_DIR);
copyRecursive(path.join(PUBLIC_DIR, 'textures'), path.join(OUT_DIR, 'textures'));
copyRecursive(path.join(PUBLIC_DIR, 'audio'), path.join(OUT_DIR, 'audio'));
copyRecursive(path.join(PUBLIC_DIR, 'icons'), path.join(OUT_DIR, 'icons'));

// Native WeChat Subpackage for all 30 watertight 3D GLBs (keeps main pkg ~2.8 MB, 0 CDN!)
fs.mkdirSync(path.join(SUBPKG_MODELS_DIR, 'models'), { recursive: true });
fs.writeFileSync(
  path.join(SUBPKG_MODELS_DIR, 'game.js'),
  'module.exports = { modelsSubpackageReady: true };\n',
  'utf8',
);
copyRecursive(path.join(PUBLIC_DIR, 'models'), path.join(SUBPKG_MODELS_DIR, 'models'));

console.log('[build-wechat] Step 4/4: Package contract & size audit...');
const required = [
  'game.js',
  'game.json',
  'project.config.json',
  'wx-three-adapter.js',
  'game-bundle.js',
  'textures/voronoi_crack.png',
  'audio/asmr/crack_crunch_01.mp3',
  'icons/fill_penguin.png',
  'icons/fill_cat_paw.png',
  'icons/fill_capybara.png',
  'icons/fill_boba_cup.png',
  'icons/shape_loaf.png',
  'icons/tool_hairdryer.png',
  'subpkg_models/game.js',
  'subpkg_models/models/charm_penguin.glb',
  'subpkg_models/models/charm_cat_paw.glb',
  'subpkg_models/models/charm_capybara.glb',
  'subpkg_models/models/charm_boba_cup.glb',
  'subpkg_models/models/topping_macaron.glb',
  'subpkg_models/models/topping_bow.glb',
  'subpkg_models/models/tool_powder_sieve.glb',
];
for (const rel of required) {
  const full = path.join(OUT_DIR, rel);
  if (!fs.existsSync(full)) {
    throw new Error(`[build-wechat] Missing required artifact: ${rel}`);
  }
}

const cfg = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'project.config.json'), 'utf8'));
const mainAudit = getDirSize(OUT_DIR, 'subpkg_models');
const subAudit = getDirSize(SUBPKG_MODELS_DIR);
const mainMB = (mainAudit.total / (1024 * 1024)).toFixed(2);
const subMB = (subAudit.total / (1024 * 1024)).toFixed(2);
const totalMB = ((mainAudit.total + subAudit.total) / (1024 * 1024)).toFixed(2);

console.log(`\n[build-wechat] ✅ Export ready -> ${OUT_DIR}`);
console.log(`  AppID         : ${cfg.appid}`);
console.log(`  Main package  : ${mainMB} MB / 4.00 MB (${mainAudit.files.length} files)`);
console.log(`  Subpkg models : ${subMB} MB (${subAudit.files.length} files — 30 real 3D GLBs!)`);
console.log(`  Total package : ${totalMB} MB / 20.00 MB WeChat limit`);

if (mainAudit.total > 4.0 * 1024 * 1024) {
  console.error(`[build-wechat] ❌ Main package ${mainMB} MB exceeds 4.00 MB WeChat limit!`);
  process.exit(1);
}
if (mainAudit.total + subAudit.total > 20.0 * 1024 * 1024) {
  console.error(`[build-wechat] ❌ Total package ${totalMB} MB exceeds 20.00 MB WeChat limit!`);
  process.exit(1);
}
