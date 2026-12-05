import { mkdir, readFile, writeFile } from 'node:fs/promises';

const files = {
  '/': ['dist/index.html', 'text/html; charset=utf-8'],
  '/entry': ['dist/entry.html', 'text/html; charset=utf-8'],
  '/ready': ['dist/ready.html', 'text/html; charset=utf-8'],
  '/lookup': ['dist/lookup.html', 'text/html; charset=utf-8'],
  '/result': ['dist/result.html', 'text/html; charset=utf-8'],
  '/app.js': ['dist/app.js', 'text/javascript; charset=utf-8'],
  '/app.css': ['dist/app.css', 'text/css; charset=utf-8'],
  '/access.css': ['worker/access.css', 'text/css; charset=utf-8'],
  '/face-express.jpg': ['dist/face-express.jpg', 'image/jpeg', true],
  '/assets/nunito-latin.woff2': ['dist/assets/nunito-latin.woff2', 'font/woff2', true],
  '/assets/Nunito-OFL.txt': ['dist/assets/Nunito-OFL.txt', 'text/plain; charset=utf-8']
};

const entries = await Promise.all(Object.entries(files).map(async ([url, [path, type, base64 = false]]) => [
  url, { type, data: await readFile(path, base64 ? 'base64' : 'utf8'), base64 }
]));
const [login, worker] = await Promise.all(
  ['worker/login.js', 'worker/index.js'].map(path => readFile(path, 'utf8'))
);

await mkdir('dist/server', { recursive: true });
await writeFile('dist/server/index.js', [
  `const ASSETS = ${JSON.stringify(Object.fromEntries(entries))};`, login, worker
].join('\n'));
