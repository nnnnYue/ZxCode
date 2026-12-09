import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

// 运行时验收仅操作独立 fixture；不注册产品退出钩子，不创建真实会话。
// 反馈诊断归档（feedbackLogArchive）域已随 v4.2.0 剔除，本脚本只保留 CLI 内存诊断验收。
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const outputRoot = resolve(
  process.argv[2] ?? join(root, "packages/desktop/.e2e-artifacts", `cli-diagnostics-${Date.now()}`),
);
await mkdir(outputRoot, { recursive: true });
const output = await mkdtemp(join(outputRoot, "run-"));
const require = createRequire(join(root, "package.json"));
const runtime = process.argv[3] ?? require("electron");
const memorySource = join(root, "apps/zcode-cli/packages/adapters/src/memory-diagnostics/index.ts");
const collectorSource = join(root, "packages/services/src/zcode-agent/agentStderrCollector.ts");
const report = { platform: process.platform, runtime, checks: [], children: [], sourceHashes: {} };
for (const path of [
  memorySource,
  collectorSource,
  join(dirname(memorySource), "recorder.ts"),
  join(root, "packages/shared/src/memoryDiagnostics.ts"),
]) {
  report.sourceHashes[path.slice(root.length + 1)] = createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}
async function bundle(source, name, minify = false) {
  const path = join(output, name);
  await build({
    stdin: { contents: source, resolveDir: root, loader: "ts" },
    outfile: path,
    platform: "node",
    format: "cjs",
    bundle: true,
    minify,
    sourcemap: false,
    logLevel: "silent",
  });
  return path;
}
const adapters = await bundle(
  `export { AgentStderrCollector, createAgentStderrTail } from ${JSON.stringify(collectorSource)};`,
  "adapters.cjs",
);
const { AgentStderrCollector, createAgentStderrTail } = await import(pathToFileURL(adapters).href);
async function check(name, action) {
  try {
    const details = await action();
    report.checks.push({ name, passed: true, details });
  } catch (error) {
    report.checks.push({ name, passed: false, error: String(error) });
  }
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.checks.at(-1)));
}
const crashMarker = "E2E_DIAGNOSTIC_FAILURE";
const secret = "E2E_PRIVATE_CONTENT";
await check("fatal-header-bounded-retention", async () => {
  const tail = createAgentStderrTail();
  tail.append(`FATAL ERROR: Reached heap limit token=${secret}`);
  for (let i = 0; i < 40; i++) tail.append(`${i}: 0x12345678 native_frame`);
  assert.equal(tail.snapshot().tail.length, 20);
  assert.match(tail.snapshot().tail[0], /^FATAL ERROR:/);
  assert.ok(!JSON.stringify(tail.snapshot()).includes(secret));
  tail.append("ordinary later warning");
  assert.ok(!tail.snapshot().tail.some((line) => line.startsWith("FATAL ERROR:")));
});

const childPath = await bundle(
  `
import { startCliMemoryDiagnostics, createMemoryDiagnosticRecorder } from ${JSON.stringify(memorySource)};
import { performance } from 'node:perf_hooks';
async function main() {
const mode = process.argv[2], directory = process.argv[3];
console.log(JSON.stringify({event:'runtime', versions:process.versions}));
if(mode === 'pending-write') {
 const recorder = createMemoryDiagnosticRecorder({bundlePath:process.argv[1], metadata:()=>({instanceId:'00000000-0000-4000-8000-000000000000',pid:process.pid,version:'probe',commit:'probe',node:process.versions.node,v8:process.versions.v8,bundleSha256:''}),
 profiler:{start:async()=>0,read:async()=>({head:{id:1,selfSize:0,callFrame:{functionName:'',url:'',lineNumber:0,columnNumber:0},children:[]},durationMs:0}),reset:async()=>0,dispose(){}},
 readMemory:()=>({...process.memoryUsage(),heapLimit:4000000000}),readCounters:()=>({sessions:0}),write:()=>new Promise(()=>{})});
 await recorder.start(); void recorder.sample(); await Promise.resolve(); recorder.stop();
 console.log(JSON.stringify({event:'finished'}));
} else {
 const diagnostics = mode === 'off' ? undefined : startCliMemoryDiagnostics(()=>({sessions:1}),{directory});
 // 同一轮的业务计算过去被 await 计时误算为 Inspector 工作。
 const until=performance.now()+50; while(performance.now()<until) Math.sqrt(Math.random());
 if(mode === 'normal' || mode === 'off' || mode === 'storage-failure') {
   if(mode === 'storage-failure') await new Promise(resolve=>setTimeout(resolve,16000));
   diagnostics?.stop(); console.log(JSON.stringify({event:'finished'}));
 } else {
   globalThis.retained=[];
   function allocateProbe(){ for(let j=0;j<32;j++) globalThis.retained.push(Array.from({length:10000},(_,i)=>({i,label:'probe-'+j+'-'+i}))); }
   allocateProbe();
   setTimeout(()=>{
     console.log(JSON.stringify({event:'fault-start'}));
     if(mode==='oom') { while(true) globalThis.retained.push(new Array(100000).fill({value:1})); }
     else throw new Error(${JSON.stringify(crashMarker + " token=" + secret)});
   },17000);
 }
}
}
void main();
`,
  "probe-child.cjs",
  true,
);
async function runChild(mode) {
  const directory = join(output, "memory", mode);
  await mkdir(dirname(directory), { recursive: true });
  if (mode === "storage-failure") await writeFile(directory, "not a directory");
  const startedAt = Date.now();
  return new Promise((resolveChild, reject) => {
    const child = spawn(runtime, ["--max-old-space-size=128", childPath, mode, directory], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stderrTail = createAgentStderrTail();
    let stdout = "";
    let finishedAt;
    let watchdog;
    // 使用产品已有的 stderr 解码器。Host 日志格式由验收器复现，未启动完整 App。
    const collector = new AgentStderrCollector(child.stderr, (line) => stderrTail.append(line));
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.includes('"event":"finished"')) finishedAt ??= Date.now();
    });
    child.once("error", reject);
    // 仅测试 watchdog；产品不增加 timer、signal 或退出屏障。
    watchdog = setTimeout(() => {
      child.kill();
      reject(new Error(`${mode}: child did not exit`));
    }, 40_000);
    child.once("close", async (code, signal) => {
      clearTimeout(watchdog);
      try {
        await collector.waitForDrain();
        await writeFile(join(output, `${mode}-stdout.log`), stdout);
        await writeFile(join(output, `${mode}-stderr.log`), stderrTail.snapshot().tail.join("\n"));
        const item = {
          mode,
          code,
          signal,
          elapsedMs: Date.now() - startedAt,
          ...(finishedAt ? { exitAfterFinishedMs: Date.now() - finishedAt } : {}),
          directory,
        };
        report.children.push(item);
        resolveChild({ ...item, tail: stderrTail.snapshot().tail });
      } catch (error) {
        reject(error);
      }
    });
  });
}
for (const mode of ["off", "normal", "pending-write", "storage-failure"]) {
  await check(`exit-${mode}`, async () => {
    const child = await runChild(mode);
    assert.equal(child.code, 0);
    assert.ok(child.exitAfterFinishedMs < 2000, "diagnostics kept process alive after finish");
    return { elapsedMs: child.elapsedMs, exitAfterFinishedMs: child.exitAfterFinishedMs };
  });
}
for (const mode of ["exception", "oom"]) {
  await check(`capture-${mode}`, async () => {
    const child = await runChild(mode);
    assert.ok(child.code !== 0 || child.signal);
    const names = await readdir(child.directory);
    const records = await Promise.all(
      names
        .filter((name) => name.endsWith(".jsonl"))
        .map(async (name) => JSON.parse(await readFile(join(child.directory, name), "utf8"))),
    );
    const record = records.find(
      (item) => item.sampler.profileCapturedAt > 0 && item.allocations.length > 0,
    );
    assert.ok(record, `no allocation evidence: ${JSON.stringify(records.map((r) => r.sampler))}`);
    assert.equal(
      record.bundleSha256,
      createHash("sha256")
        .update(await readFile(childPath))
        .digest("hex"),
    );
    if (mode === "oom") {
      const nativeFrame = /^[ \t]*\d+:[ \t]*(?:0x[0-9a-f]+|[0-9a-f]{8,16})(?=[ \t]|$)/i;
      const expectedFrames = child.tail.filter((line) => nativeFrame.test(line));
      assert.ok(expectedFrames.length > 0, "runtime emitted no native OOM frames");
    }
    return {
      allocations: record.allocations.length,
      heapBytes: record.samples.at(-1).heapUsed,
      sourcePosition: record.allocations[0].stack.at(-1),
      directory: child.directory,
    };
  });
}
await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
console.log(`Evidence: ${output}`);
if (report.checks.some((check) => !check.passed)) process.exitCode = 1;
