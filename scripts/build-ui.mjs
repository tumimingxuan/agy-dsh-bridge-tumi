import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const uiDir = path.join(rootDir, 'src', 'ui');
const distDir = path.join(rootDir, 'dist');
const outHtmlPath = path.join(distDir, 'app.html');

async function build() {
  fs.mkdirSync(distDir, { recursive: true });

  const bundled = await esbuild.build({
    entryPoints: [path.join(uiDir, 'app.js')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: false,
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });

  const jsCode = bundled.outputFiles[0].text;
  const cssCode = fs.readFileSync(path.join(uiDir, 'styles.css'), 'utf8');
  const htmlTemplate = fs.readFileSync(path.join(uiDir, 'index.html'), 'utf8');

  const safeJs = jsCode.replace(/<\/script>/gi, '<\\/script>');
  const safeCss = cssCode.replace(/<\/style>/gi, '<\\/style>');

  const toDataUri = (relPath) => {
    const abs = path.join(uiDir, relPath);
    const b64 = fs.readFileSync(abs).toString('base64');
    return `data:image/png;base64,${b64}`;
  };

  const agyWaitingUri = toDataUri('assets/agy-waiting.png');
  const agyWorkingUri = toDataUri('assets/agy-working-sheet.png');
  const dshWaitingUri = toDataUri('assets/dsh-waiting.png');
  const dshWorkingUri = toDataUri('assets/dsh-working-sheet.png');
  const dshAllUri = toDataUri('assets/dsh-all.png');

  // 自动扫描 assets/models 目录下的模型专属像素立绘（*-waiting.png / *-working-sheet.png）
  const modelSprites = {};
  const modelsDir = path.join(uiDir, 'assets', 'models');
  if (fs.existsSync(modelsDir)) {
    for (const file of fs.readdirSync(modelsDir)) {
      if (file.endsWith('-waiting.png')) {
        const key = file.slice(0, -'-waiting.png'.length).toLowerCase();
        modelSprites[key] = modelSprites[key] || {};
        modelSprites[key].waiting = toDataUri(`assets/models/${file}`);
      } else if (file.endsWith('-working-sheet.png')) {
        const key = file.slice(0, -'-working-sheet.png'.length).toLowerCase();
        modelSprites[key] = modelSprites[key] || {};
        modelSprites[key].working = toDataUri(`assets/models/${file}`);
      }
    }
  }
  const modelSpritesJson = JSON.stringify(modelSprites).replace(/<\/script>/gi, '<\\/script>');

  const finalHtml = htmlTemplate
    .replace('/*__INLINE_CSS__*/', () => safeCss)
    .replace('/*__INLINE_JS__*/', () => safeJs)
    .replaceAll('__AGY_AVATAR_WAITING__', () => agyWaitingUri)
    .replaceAll('__AGY_AVATAR_WORKING__', () => agyWorkingUri)
    .replaceAll('__DSH_AVATAR_WAITING__', () => dshWaitingUri)
    .replaceAll('__DSH_AVATAR_WORKING__', () => dshWorkingUri)
    .replaceAll('__DSH_AVATAR_ALL__', () => dshAllUri)
    .replace('__DSH_MODEL_SPRITES__', () => modelSpritesJson);

  fs.writeFileSync(outHtmlPath, finalHtml, 'utf8');
  const sizeKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
  console.log(`Built single-file DSH Bridge Monitor UI -> ${outHtmlPath} (${sizeKb} KiB)`);
}

build().catch((err) => {
  console.error('Failed to build DSH Bridge Monitor UI:', err);
  process.exit(1);
});
