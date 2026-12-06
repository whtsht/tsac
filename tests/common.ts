// Helpers shared by the end-to-end test runner and the self-hosting test.

export const root = new URL("..", import.meta.url).pathname;

export interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

export async function run(cmd: string, args: string[]): Promise<Outcome> {
  const out = await new Deno.Command(cmd, { args: args, cwd: root, env: { NO_COLOR: "1" } }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

// The path in dir of the output for the test file
export function outputPath(dir: string, file: string): string {
  return dir + file.replace(/\//g, "_").replace(/\.ts$/, "");
}

export function listTests(dir: string): string[] {
  const files: string[] = [];
  try {
    for (const e of Deno.readDirSync(root + dir)) {
      if (e.isFile && e.name.endsWith(".ts")) files.push(dir + "/" + e.name);
      if (e.isDirectory) files.push(dir + "/" + e.name + "/main.ts");
    }
  } catch {
    return [];
  }
  return files.sort();
}

// Runs the jobs with at most `workers` of them at a time. The results are in the order of the jobs.
export async function runJobs<T>(jobs: (() => Promise<T>)[], workers: number): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  const running: Promise<void>[] = [];
  for (let w = 0; w < workers; w++) {
    running.push((async () => {
      while (next < jobs.length) {
        const i = next;
        next += 1;
        const job = jobs[i];
        if (job !== undefined) results[i] = await job();
      }
    })());
  }
  await Promise.all(running);
  return results;
}
