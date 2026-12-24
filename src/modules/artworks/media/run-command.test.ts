import { describe, expect, it } from 'vitest';

import { runCommand } from './run-command.js';

const node = (script: string, input?: Uint8Array) =>
  runCommand(process.execPath, ['-e', script], input);

describe('runCommand', () => {
  it('gives the input to the program and returns its output', async () => {
    const output = await node(
      'process.stdin.pipe(process.stdout)',
      Buffer.from('frames'),
    );

    expect(output.toString()).toBe('frames');
  });

  it('fails with the message and the exit code of the program', async () => {
    await expect(
      node('console.error("bad file"); process.exitCode = 3'),
    ).rejects.toThrow(/failed \(3\): bad file/);
  });

  it('fails when the program stops before it reads all input', async () => {
    await expect(
      node('process.exit(1)', new Uint8Array(5_000_000)),
    ).rejects.toThrow(/failed \(1\)/);
  });

  it('fails when the program does not exist', async () => {
    await expect(runCommand('no-such-program', [])).rejects.toThrow('ENOENT');
  });
});
