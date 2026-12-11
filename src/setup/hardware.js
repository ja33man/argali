import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';

const run = promisify(execFile);
const GB = 1024 ** 3;

/** Parses `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits`. */
export function parseNvidiaSmi(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, memoryMiB] = line.split(',').map((part) => part.trim());
      return { name, vramGB: Math.round((Number(memoryMiB) / 1024) * 10) / 10, vendor: 'nvidia' };
    })
    .filter((gpu) => gpu.name && Number.isFinite(gpu.vramGB));
}

async function tryRun(command, args) {
  try {
    const { stdout } = await run(command, args, { timeout: 5_000 });
    return stdout;
  } catch {
    return undefined;
  }
}

/**
 * Describes the machine this process runs on. Only meaningful when Ollama
 * runs here too; for a remote server the user is asked instead.
 */
export async function detectLocalHardware({ platform = process.platform, arch = process.arch } = {}) {
  const ramGB = Math.round((os.totalmem() / GB) * 10) / 10;
  const cpus = os.cpus();
  const hardware = {
    source: 'detected',
    platform,
    cpu: cpus[0]?.model?.replace(/\s+/gu, ' ').trim() ?? 'unknown',
    cores: cpus.length,
    ramGB,
    gpus: [],
    unifiedMemory: false,
  };
  if (platform === 'darwin' && arch === 'arm64') {
    // Apple Silicon: the GPU uses system memory; macOS lets it use roughly
    // two thirds to three quarters of it.
    hardware.unifiedMemory = true;
    const chip = (await tryRun('sysctl', ['-n', 'machdep.cpu.brand_string']))?.trim();
    hardware.gpus.push({ name: chip || 'Apple Silicon GPU', vramGB: Math.round(ramGB * (ramGB >= 64 ? 0.75 : 0.66) * 10) / 10, vendor: 'apple' });
    return hardware;
  }
  const nvidia = await tryRun('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
  if (nvidia) hardware.gpus.push(...parseNvidiaSmi(nvidia));
  return hardware;
}

export function isLocalServer(baseUrl) {
  try {
    const host = new URL(baseUrl).hostname.replace(/^\[|\]$/gu, '');
    return ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(host) || host === os.hostname();
  } catch {
    return false;
  }
}

/** Total GPU memory usable by one model (largest GPU; Ollama can split but this is the safe figure). */
export function usableVram(hardware) {
  const gpus = hardware?.gpus ?? [];
  if (!gpus.length) return 0;
  return gpus.reduce((total, gpu) => total + gpu.vramGB, 0);
}

export function describeHardware(hardware) {
  const gpu = hardware.gpus.length
    ? hardware.gpus.map((item) => `${item.name} (${item.vramGB} GB${hardware.unifiedMemory ? ' usable of unified memory' : ''})`).join(', ')
    : 'no GPU found (CPU only)';
  return `${gpu}; RAM ${hardware.ramGB} GB${hardware.cores ? `; ${hardware.cores} CPU threads` : ''}`;
}
