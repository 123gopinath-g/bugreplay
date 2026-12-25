/**
 * Cross-platform concurrent dev launcher (Windows / macOS / Linux)
 * Runs BugReplay backend (port 4000) and frontend Vite server (port 5173)
 * with zero extra npm dependencies needed at the root level.
 */
const { spawn } = require('child_process');
const path = require('path');

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const procs = [];

function start(name, color, cwd, args) {
  const child = spawn(npmCmd, args, {
    cwd: path.join(__dirname, '..', cwd),
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });

  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;

  child.stdout.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) process.stdout.write(prefix + line + '\n');
    }
  });

  child.stderr.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) process.stderr.write(prefix + line + '\n');
    }
  });

  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      process.stdout.write(`${prefix}exited with code ${code}\n`);
    }
  });

  procs.push(child);
}

console.log('\nStarting BugReplay (GFORNEX TECHNOLOGIES)...');
console.log('  Backend API : http://localhost:4000');
console.log('  Dashboard   : http://localhost:5173\n');

start('BACKEND', '36', 'backend', ['run', 'dev']);
start('FRONTEND', '32', 'frontend', ['run', 'dev']);

function shutdown() {
  for (const p of procs) {
    try {
      p.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
