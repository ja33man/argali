/**
 * A small curated catalog for first-run recommendations. Sizes are the
 * default (Q4) download sizes from the Ollama library. `measured` marks
 * entries this project has benchmarked; others are reasonable candidates
 * that `setup` will test on the user's hardware before recommending a role.
 *
 * roles: coder (tool calling, editing, running tests), planner (structured
 * planning, few calls), critic (structured review, few calls).
 * quality: rough rank within the catalog, 1 (weak) .. 5 (strong), per role.
 */
export const MODEL_CATALOG = [
  { tag: 'qwen3:1.7b', sizeGB: 1.4, capabilities: ['tools', 'thinking'], quality: { coder: 1, planner: 1, critic: 1 }, notes: 'Tiny machines only; expect mistakes.' },
  { tag: 'qwen3:4b', sizeGB: 2.5, capabilities: ['tools', 'thinking'], quality: { coder: 2, planner: 2, critic: 2 }, notes: 'Smallest model that is usable for simple edits.' },
  { tag: 'qwen2.5-coder:7b', sizeGB: 4.7, capabilities: ['tools'], quality: { coder: 3, planner: 2, critic: 2 }, measured: true, notes: 'Fast; good for 6-8 GB GPUs.' },
  { tag: 'llama3.1:8b', sizeGB: 4.9, capabilities: ['tools'], quality: { coder: 2, planner: 2, critic: 2 }, notes: 'General model; works with retries.' },
  { tag: 'qwen3:8b', sizeGB: 5.2, capabilities: ['tools', 'thinking'], quality: { coder: 4, planner: 4, critic: 3 }, measured: true, notes: 'Best coder in our benchmark (19/19 scenarios); fits 8 GB GPUs.' },
  { tag: 'glm4:9b', sizeGB: 5.5, capabilities: ['tools'], quality: { coder: 2, planner: 2, critic: 2 }, measured: true, notes: 'Generic reviews in our critic test.' },
  { tag: 'mimo-v2.6:9b', sizeGB: 6.6, capabilities: ['tools', 'thinking', 'vision'], quality: { coder: 4, planner: 4, critic: 5 }, measured: true, efficientContext: true, notes: 'Best critic in our test; small context memory (32k fits easily).' },
  { tag: 'ornith-1.5:9b', sizeGB: 6.6, capabilities: ['tools', 'thinking', 'vision'], quality: { coder: 3, planner: 3, critic: 2 }, measured: true, efficientContext: true, notes: 'Sometimes answers structured requests with reasoning only.' },
  { tag: 'gemma4:e4b', sizeGB: 6.6, capabilities: ['tools', 'thinking', 'vision'], quality: { coder: 3, planner: 3, critic: 3 }, notes: 'Not benchmarked here yet.' },
  { tag: 'mistral-nemo:12b', sizeGB: 7.1, capabilities: ['tools'], quality: { coder: 3, planner: 2, critic: 2 }, notes: '128k context; not benchmarked here yet.' },
  { tag: 'deepseek-coder-v2:16b', sizeGB: 8.9, capabilities: [], moe: true, quality: { coder: 0, planner: 2, critic: 2 }, measured: true, notes: 'No tool calling: review/planning only.' },
  { tag: 'qwen2.5-coder:14b', sizeGB: 9.0, capabilities: ['tools'], quality: { coder: 4, planner: 3, critic: 3 }, measured: true, notes: 'Needs about 12 GB for a 16k context on the GPU.' },
  { tag: 'qwen3:14b', sizeGB: 9.3, capabilities: ['tools', 'thinking'], quality: { coder: 4, planner: 4, critic: 4 }, notes: 'Not benchmarked here yet; 12+ GB GPUs.' },
  { tag: 'gpt-oss:20b', sizeGB: 14, capabilities: ['tools', 'thinking'], moe: true, quality: { coder: 4, planner: 5, critic: 4 }, notes: 'MoE; not benchmarked here yet; 16 GB GPUs or partial offload.' },
  { tag: 'qwen3-coder:30b', sizeGB: 19, capabilities: ['tools'], moe: true, quality: { coder: 5, planner: 4, critic: 4 }, notes: 'MoE coder; 24 GB GPUs, or offload with 32+ GB RAM. Not benchmarked here yet.' },
  { tag: 'inkling-2-mini:26b-a5b-iq4_NL', sizeGB: 16.4, capabilities: ['tools', 'thinking', 'vision'], moe: true, quality: { coder: 5, planner: 5, critic: 5 }, measured: true, notes: 'Strong on paper, but with Ollama 0.40 on a Pascal GPU (GTX 10xx) its GPU path fails (Vulkan); CPU only ~4 tok/s.' },
  { tag: 'ornith-1.5:35b', sizeGB: 23, capabilities: ['tools', 'thinking', 'vision'], moe: true, quality: { coder: 4, planner: 5, critic: 4 }, measured: true, notes: 'MoE (3B active): 27 tok/s on an 11 GB GPU with 32 GB RAM; very slow with reasoning on.' },
];

/** Rough KV-cache memory for a context window, in GB. */
export function contextMemoryGB(entry, numCtx = 16_384) {
  const per16k = entry.efficientContext ? 0.5 : entry.sizeGB >= 8 ? 2.5 : 1.8;
  return per16k * (numCtx / 16_384);
}

/**
 * How a model would run on given hardware:
 *  gpu     - weights and context fit in GPU memory (fast)
 *  offload - MoE partly in system RAM (usable, slower)
 *  partial - dense model partly in RAM (noticeably slower)
 *  cpu     - no GPU, fits in RAM (slow)
 *  no      - does not fit
 */
export function fitFor(entry, { vramGB, ramGB }, numCtx = 16_384) {
  const need = entry.sizeGB + contextMemoryGB(entry, numCtx);
  const freeRam = Math.max(0, ramGB - 4);
  if (vramGB > 0 && need <= vramGB * 0.95) return 'gpu';
  if (vramGB > 0 && entry.moe && need <= vramGB * 0.95 + freeRam * 0.7) return 'offload';
  if (vramGB > 0 && need <= vramGB * 1.2 && need <= vramGB + freeRam) return 'partial';
  if (vramGB === 0 && need <= freeRam * 0.8) return 'cpu';
  return 'no';
}

const FIT_PENALTY = { gpu: 0, offload: 1, partial: 1.5, cpu: 2.5, no: Infinity };

/** Ranks catalog models for each role on this hardware. */
export function recommendModels(hardware, { numCtx = 16_384, catalog = MODEL_CATALOG, installed = [] } = {}) {
  const limits = { vramGB: hardware.gpus.reduce((sum, gpu) => sum + gpu.vramGB, 0), ramGB: hardware.ramGB };
  const installedName = (tag) => installed.find((name) => name === tag) ?? installed.find((name) => name.startsWith(`${tag}-`));
  const rows = catalog.map((entry) => {
    const name = installedName(entry.tag);
    return { ...entry, fit: fitFor(entry, limits, numCtx), installed: Boolean(name), installedAs: name };
  });
  const rank = (role) =>
    rows
      .filter((row) => row.fit !== 'no' && row.quality[role] > 0 && (role !== 'coder' || row.capabilities.includes('tools')))
      .map((row) => ({ ...row, score: row.quality[role] - FIT_PENALTY[row.fit] + (row.measured ? 0.3 : 0) + (row.installed ? 0.2 : 0) }))
      .sort((left, right) => right.score - left.score);
  return { rows, coder: rank('coder'), planner: rank('planner'), critic: rank('critic') };
}
