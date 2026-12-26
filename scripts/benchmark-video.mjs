import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const fixturesDir = path.join(rootDir, 'benchmarks', 'fixtures');
const outputsDir = path.join(rootDir, 'benchmarks', 'outputs');
fs.mkdirSync(outputsDir, { recursive: true });

const label = process.argv[2] || 'run';
const appPort = Number(process.env.BENCH_APP_PORT || 3099);
const apiPort = Number(process.env.BENCH_API_PORT || 3100);
const edgePath =
  process.env.BENCH_BROWSER ||
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const CASES = [
  {
    id: '1080p_30s_transcode',
    label: '30s 1080p (12Mbps -> WhatsApp Optimized)',
    filename: 'bench_1080p_30s.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: '1080p_30s_compliant',
    label: '30s 1080p (4.5Mbps compliant -> WhatsApp Optimized)',
    filename: 'bench_1080p_30s_compliant.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: '1080p_60s',
    label: '60s 1080p (WhatsApp Optimized)',
    filename: 'bench_1080p_60s.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: '1080p_120s',
    label: '2-min 1080p (WhatsApp Optimized)',
    filename: 'bench_1080p_120s.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: '4k_30s',
    label: '30s 4K -> 1080p (WhatsApp Optimized)',
    filename: 'bench_4k_30s.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: '60fps_20s',
    label: '20s 1080p 60fps (WhatsApp Optimized)',
    filename: 'bench_1080p_60fps_20s.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: 'hevc_iphone_20s',
    label: '20s iPhone HEVC MOV (WhatsApp Optimized)',
    filename: 'bench_hevc_iphone_20s.mov',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
  {
    id: 'large_file_4k',
    label: 'Large 40s 4K ~100MB (WhatsApp Optimized)',
    filename: 'bench_large_file.mp4',
    preset: 'whatsapp-optimized',
    outputFormat: 'mp4',
  },
];

function verifyOutputWithFfmpeg(filePath, origPath, sameResolution) {
  if (!ffmpegPath || !fs.existsSync(filePath)) {
    return { decodeOk: false, audioStreams: 0, error: 'missing file' };
  }
  const decodeRes = spawnSync(
    ffmpegPath,
    ['-v', 'error', '-i', filePath, '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const infoRes = spawnSync(
    ffmpegPath,
    ['-hide_banner', '-i', filePath],
    { encoding: 'utf8' },
  );
  const stderr = infoRes.stderr || '';
  const hasAudioStream = /Stream #\d+:\d+.*Audio:/i.test(stderr);
  const hasVideoStream = /Stream #\d+:\d+.*Video:/i.test(stderr);

  let ssim = null;
  let psnr = null;
  if (decodeRes.status === 0 && sameResolution && origPath && fs.existsSync(origPath)) {
    const qRes = spawnSync(
      ffmpegPath,
      [
        '-t', '3', '-i', origPath,
        '-t', '3', '-i', filePath,
        '-lavfi', '[0:v][1:v]ssim;[0:v][1:v]psnr',
        '-f', 'null', '-',
      ],
      { encoding: 'utf8' },
    );
    if (qRes.status === 0) {
      const combined = `${qRes.stdout}\n${qRes.stderr}`;
      const sm = combined.match(/All:([0-9.]+)/);
      const pm = combined.match(/average:(inf|[0-9.]+)/i);
      if (sm?.[1]) ssim = Number(sm[1]);
      if (pm?.[1]) psnr = pm[1].toLowerCase() === 'inf' ? 'inf' : Number(pm[1]);
    }
  }

  return {
    decodeOk: decodeRes.status === 0 && decodeRes.stderr.trim() === '',
    hasVideoStream,
    hasAudioStream,
    ssim,
    psnr,
    decodeStderr: decodeRes.stderr.trim().slice(0, 200),
  };
}

async function waitForUrl(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

let resolveCompletion;
const completionPromise = new Promise((resolve) => {
  resolveCompletion = resolve;
});

const savedOutputPaths = new Map();

const apiServer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${apiPort}`);
  if (url.pathname !== '/log') {
    console.log(`[bench-api] ${req.method} ${url.pathname}`);
  }

  if (url.pathname === '/log' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      console.log(`[bench-browser] ${body}`);
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  if (url.pathname === '/manifest') {
    const onlyIds = process.env.BENCH_ONLY
      ? new Set(process.env.BENCH_ONLY.split(',').map((s) => s.trim()))
      : null;
    const filtered = onlyIds ? CASES.filter((c) => onlyIds.has(c.id)) : CASES;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(filtered));
    return;
  }

  if (url.pathname.startsWith('/fixture/')) {
    const filename = decodeURIComponent(url.pathname.slice('/fixture/'.length));
    const fullPath = path.join(fixturesDir, path.basename(filename));
    if (!fs.existsSync(fullPath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const stat = fs.statSync(fullPath);
    res.writeHead(200, {
      'Content-Type': filename.endsWith('.mov') ? 'video/quicktime' : 'video/mp4',
      'Content-Length': stat.size,
    });
    fs.createReadStream(fullPath).pipe(res);
    return;
  }

  if (url.pathname.startsWith('/output/') && req.method === 'POST') {
    const id = decodeURIComponent(url.pathname.slice('/output/'.length));
    const outPath = path.join(outputsDir, `${label}_${id}.mp4`);
    const ws = fs.createWriteStream(outPath);
    req.pipe(ws);
    ws.on('finish', () => {
      savedOutputPaths.set(id, outPath);
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  if (url.pathname === '/progress' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        const item = JSON.parse(body);
        const dur = item.status === 'ok' ? `${(item.durationMs / 1000).toFixed(2)}s` : item.status;
        const sizeInfo =
          item.status === 'ok'
            ? `${(item.originalSizeBytes / 1048576).toFixed(1)}MB -> ${((item.outputSizeBytes || 0) / 1048576).toFixed(1)}MB`
            : item.error || '';
        console.log(
          `[bench:${label}] ${item.label} | ${dur} | ${item.engineUsed || '-'} | ${sizeInfo} | heap=${item.peakHeapMb ?? 'n/a'}MB`,
        );
      } catch {
        // ignore
      }
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  if (url.pathname === '/complete' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      res.writeHead(200);
      res.end('ok');
      try {
        resolveCompletion(JSON.parse(body));
      } catch (err) {
        resolveCompletion({ error: String(err), results: [] });
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

await new Promise((resolve) => apiServer.listen(apiPort, '127.0.0.1', resolve));
console.log(`[bench:${label}] Fixture API listening on http://127.0.0.1:${apiPort}`);

// Start Next.js production server (run `npm run build` before benchmarking)
console.log(`[bench:${label}] Starting Next.js production server on port ${appPort}…`);
const nextProc = spawn(
  process.platform === 'win32' ? 'cmd.exe' : 'npx',
  process.platform === 'win32'
    ? ['/c', 'npx', 'next', 'start', '-p', String(appPort)]
    : ['next', 'start', '-p', String(appPort)],
  { cwd: rootDir, stdio: ['ignore', 'pipe', 'pipe'] },
);
nextProc.stderr?.on('data', (d) => {
  const s = d.toString().trim();
  if (s) console.log(`[next-err] ${s.slice(0, 240)}`);
});

let browserProc = null;
const userDataDir = path.join(rootDir, 'benchmarks', `.edge-profile-${label}`);

try {
  await waitForUrl(`http://127.0.0.1:${appPort}/benchmark`, 60_000);
  console.log(`[bench:${label}] App ready. Launching Edge for real WebCodecs benchmark…`);

  const targetUrl = `http://127.0.0.1:${appPort}/benchmark?autorun=1&api=${encodeURIComponent(`http://127.0.0.1:${apiPort}`)}&label=${encodeURIComponent(label)}`;
  const debugPort = 9229;
  browserProc = spawn(
    edgePath,
    [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--enable-precise-memory-info',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-gpu-sandbox',
      targetUrl,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  browserProc.stderr?.on('data', (d) => {
    const s = d.toString().trim();
    if (s && /error|fatal|devtools|listening/i.test(s)) {
      console.log(`[edge-err] ${s.slice(0, 200)}`);
    }
  });

  // Attach CDP to stream browser console & uncaught exceptions
  (async () => {
    try {
      await waitForUrl(`http://127.0.0.1:${debugPort}/json`, 15_000);
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        ws.onopen = () => {
          ws.send(JSON.stringify({ id: 1, method: 'Runtime.enable' }));
          ws.send(JSON.stringify({ id: 2, method: 'Log.enable' }));
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg.method === 'Runtime.consoleAPICalled') {
              const txt = (msg.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
              console.log(`[console.${msg.params?.type}] ${txt.slice(0, 220)}`);
            } else if (msg.method === 'Runtime.exceptionThrown') {
              console.log(`[exception] ${msg.params?.exceptionDetails?.text} ${msg.params?.exceptionDetails?.exception?.description || ''}`);
            }
          } catch {
            // ignore
          }
        };
      }
    } catch (e) {
      console.log(`[cdp] Could not attach: ${e.message}`);
    }
  })();

  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Benchmark timed out after 10 minutes')), 600_000),
  );

  const report = await Promise.race([completionPromise, timeoutPromise]);

  // Verify every saved output with ffmpeg-static for decode, audio & quality integrity
  for (const r of report.results || []) {
    const outPath = savedOutputPaths.get(r.id);
    if (r.status === 'ok' && outPath) {
      const origPath = path.join(fixturesDir, r.filename);
      const sameRes = r.originalResolution && r.originalResolution === r.outputResolution;
      r.ffmpegVerification = verifyOutputWithFfmpeg(outPath, origPath, Boolean(sameRes));
    }
  }

  const reportPath = path.join(rootDir, 'benchmarks', `${label}.json`);
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ label, recordedAt: new Date().toISOString(), ...report }, null, 2),
  );
  console.log(`[bench:${label}] Report saved to ${reportPath}`);
} finally {
  if (browserProc) {
    try {
      browserProc.kill();
    } catch {
      // ignore
    }
  }
  try {
    if (process.platform === 'win32' && nextProc.pid) {
      spawnSync('taskkill', ['/PID', String(nextProc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      nextProc.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
  apiServer.close();
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
process.exit(0);
