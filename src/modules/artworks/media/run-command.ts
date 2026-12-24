import { spawn } from 'node:child_process';

const TIMEOUT_MS = 120_000;
const MAX_ERROR_LENGTH = 2_000;

/**
 * Runs a program, writes `input` to it, and returns what it prints. Fails
 * when the program does not start, reports an error, or needs too long.
 */
export const runCommand = (
  command: string,
  args: string[],
  input?: Uint8Array,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    const output: Buffer[] = [];
    let errors = '';

    child.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      errors = (errors + chunk.toString()).slice(-MAX_ERROR_LENGTH);
    });
    // A program that stops early closes its input. Its exit code tells why.
    child.stdin.on('error', () => undefined);

    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve(Buffer.concat(output));
      } else {
        reject(
          new Error(`${command} failed (${signal ?? code}): ${errors.trim()}`),
        );
      }
    });

    child.stdin.end(input);
  });
