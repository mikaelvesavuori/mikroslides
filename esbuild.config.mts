import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, relative } from "node:path";

import { build } from "esbuild";
import { minify } from "html-minifier-terser";
import { transform } from "lightningcss";

const webSrcDir = "src";
const uiDir = join(webSrcDir, "ui");
const uiStylesDir = join(uiDir, "styles");
const publicDir = join(webSrcDir, "public");
const distDir = "dist";
const distAssetsDir = join(distDir, "assets");
const packageVersion = JSON.parse(readFileSync("./package.json", "utf8")).version as string;
const skippedStaticAssetExtensions = new Set([".css", ".html", ".js", ".mjs", ".ts", ".mts"]);
const skippedMetadataFiles = new Set([".DS_Store", "Thumbs.db"]);
const allowedStaticAssets = new Set(["service-worker.js"]);

async function buildWebApp() {
  console.log("Building app bundle...");

  const result = await build({
    entryPoints: [{ in: "./src/presentation/main.ts", out: "main" }],
    outdir: distAssetsDir,
    entryNames: "[name]-[hash]",
    bundle: true,
    format: "esm",
    minify: true,
    platform: "browser",
    sourcemap: false,
    target: ["chrome109", "safari16", "edge109", "firefox109"],
    treeShaking: true,
    banner: {
      js: `/* MikroSlides v${packageVersion} */`,
    },
    metafile: true,
  });

  const jsOutput = Object.keys(result.metafile.outputs).find((output) => output.endsWith(".js"));
  if (!jsOutput) {
    throw new Error("esbuild produced no JS bundle.");
  }

  return basename(jsOutput);
}

function buildCss() {
  console.log("Optimizing CSS...");

  const cssInput = readCssInputs();
  const { code } = transform({
    filename: "styles.css",
    code: Buffer.from(cssInput),
    minify: true,
    sourceMap: false,
  });

  const hash = createHash("sha256").update(code).digest("hex").slice(0, 8);
  const fileName = `styles-${hash}.css`;
  writeFileSync(join(distAssetsDir, fileName), code);
  return fileName;
}

function readCssInputs() {
  const inputs = [join(uiDir, "styles.css")];
  if (statExists(uiStylesDir)) {
    inputs.push(
      ...readdirSync(uiStylesDir)
        .filter((entry) => extname(entry) === ".css")
        .sort()
        .map((entry) => join(uiStylesDir, entry)),
    );
  }

  return inputs.map((input) => readFileSync(input, "utf8")).join("\n");
}

async function buildHtml(jsFile: string, cssFile: string) {
  console.log("Optimizing HTML...");

  const html = readFileSync(join(uiDir, "index.html"), "utf8")
    .replaceAll("./assets/main.js", `./assets/${jsFile}`)
    .replaceAll("./assets/styles.css", `./assets/${cssFile}`);
  const optimizedHtml = await minify(html, {
    collapseWhitespace: true,
    removeComments: true,
    minifyCSS: false,
    minifyJS: false,
    removeRedundantAttributes: true,
    removeOptionalTags: true,
    removeEmptyAttributes: true,
    removeScriptTypeAttributes: true,
    removeStyleLinkTypeAttributes: true,
    useShortDoctype: true,
  });

  writeFileSync(join(distDir, "index.html"), optimizedHtml);
}

function statExists(filePath: string) {
  try {
    statSync(filePath);
    return true;
  } catch {
    return false;
  }
}

function shouldSkipStaticAsset(entry: string) {
  if (skippedMetadataFiles.has(entry) || entry.startsWith(".")) {
    return true;
  }

  if (allowedStaticAssets.has(entry)) {
    return false;
  }

  return skippedStaticAssetExtensions.has(extname(entry));
}

function copyStaticAssets(sourceDir: string, targetDir: string) {
  if (!statExists(sourceDir)) {
    return;
  }

  for (const entry of readdirSync(sourceDir)) {
    if (shouldSkipStaticAsset(entry)) {
      continue;
    }

    const sourcePath = join(sourceDir, entry);
    const targetPath = join(targetDir, entry);
    const stats = statSync(sourcePath);

    if (stats.isDirectory()) {
      mkdirSync(targetPath, { recursive: true });
      copyStaticAssets(sourcePath, targetPath);
      continue;
    }

    mkdirSync(targetDir, { recursive: true });
    cpSync(sourcePath, targetPath);
  }
}

async function main() {
  const startTime = Date.now();

  rmSync(distDir, { force: true, recursive: true });
  mkdirSync(distAssetsDir, { recursive: true });

  const jsFile = await buildWebApp();
  const cssFile = buildCss();
  await buildHtml(jsFile, cssFile);
  copyStaticAssets(uiDir, distDir);
  copyStaticAssets(publicDir, distDir);

  const durationSeconds = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`Build completed in ${durationSeconds}s`);
  console.log("Output:");
  console.log(`  ${relative(process.cwd(), join(distDir, "index.html"))}`);
  console.log(`  ${relative(process.cwd(), join(distAssetsDir, jsFile))}`);
  console.log(`  ${relative(process.cwd(), join(distAssetsDir, cssFile))}`);
}

main().catch((error) => {
  console.error("Build failed:", error);
  process.exit(1);
});
