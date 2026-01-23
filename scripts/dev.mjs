import { context } from "esbuild";
import { mkdir, rm, cp } from "node:fs/promises";
import { join } from "node:path";

const repoRoot = process.cwd();
const srcDir = join(repoRoot, "src");
const distDir = join(repoRoot, "dist");

async function ensureCleanDir(dir) {
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
}

async function copyStaticFiles() {
  await mkdir(join(distDir, "ui"), { recursive: true });
  await mkdir(join(distDir, "background"), { recursive: true });
  await mkdir(join(distDir, "content"), { recursive: true });

  await cp(join(srcDir, "manifest.json"), join(distDir, "manifest.json"));
  await cp(join(srcDir, "ui", "app.html"), join(distDir, "ui", "app.html"));
  await cp(join(srcDir, "ui", "panel.html"), join(distDir, "ui", "panel.html"));
  await cp(join(srcDir, "ui", "popup.html"), join(distDir, "ui", "popup.html"));
  await cp(join(srcDir, "ui", "styles.css"), join(distDir, "ui", "styles.css"));
}

await ensureCleanDir(distDir);
await copyStaticFiles();

const ctx = await context({
  entryPoints: [
    join(srcDir, "background", "service-worker.ts"),
    join(srcDir, "content", "content-script.ts"),
    join(srcDir, "ui", "app.ts"),
    join(srcDir, "ui", "popup.ts")
  ],
  bundle: true,
  outdir: distDir,
  outbase: srcDir,
  entryNames: "[dir]/[name]",
  format: "iife",
  sourcemap: true,
  target: "es2022",
  legalComments: "none"
});

await ctx.watch();
console.log("开发构建监听中：dist/（手动在 chrome://extensions 重新加载）");
