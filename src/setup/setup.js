import { describeHardware, detectLocalHardware, isLocalServer } from './hardware.js';
import { recommendModels } from './catalog.js';
import { chooseRoles, probeModel } from './probe.js';
import { updateUserSettings } from '../config.js';

const FIT_LABEL = { gpu: 'fits on GPU', offload: 'GPU + RAM (MoE)', partial: 'partly in RAM (slower)', cpu: 'CPU only (slow)', no: 'too big' };

/**
 * First-run setup: find the server, learn the hardware, recommend and pull
 * models, test the installed ones and write the roles to settings.
 *
 * io: { print(text), ask(question, defaultAnswer) -> string, confirm(question, defaultYes) -> boolean,
 *       status(text), table(rows) }
 * deps: { makeClient(model, options), baseUrl, dataDir, interactive, hardware (preset) }
 */
export async function runSetup({ io, makeClient, baseUrl, dataDir, interactive = true, hardware: preset, numCtx = 16_384, pull = interactive, testLimit = 6 }) {
  const client = makeClient(undefined);
  io.print(`Ollama server: ${baseUrl}`);
  let version = 'unknown';
  try {
    version = await client.version();
  } catch (error) {
    throw new Error(`Cannot reach Ollama at ${baseUrl}: ${error.message}. Start it with "ollama serve" or set OLLAMA_HOST.`);
  }
  io.print(`Ollama version: ${version}`);

  // 1. Hardware.
  let hardware = preset;
  if (!hardware && isLocalServer(baseUrl)) {
    hardware = await detectLocalHardware();
    io.print(`Hardware (this machine): ${describeHardware(hardware)}`);
  }
  if (!hardware) {
    io.print('The server is on another machine, so its hardware cannot be detected from here.');
    if (!interactive) throw new Error('Pass the server hardware with --vram GB and --ram GB for a non-interactive setup.');
    const vram = Number((await io.ask('GPU memory (VRAM) of the server in GB, 0 for none', '8')).replace(',', '.'));
    const ram = Number((await io.ask('System RAM of the server in GB', '32')).replace(',', '.'));
    if (!Number.isFinite(vram) || !Number.isFinite(ram)) throw new Error('Please enter numbers');
    hardware = { source: 'user', gpus: vram > 0 ? [{ name: 'GPU', vramGB: vram }] : [], ramGB: ram, unifiedMemory: false };
    io.print(`Hardware (as entered): ${describeHardware(hardware)}`);
  }

  // 2. Installed models and recommendations.
  let installed = await client.listModels();
  let recommendations = recommendModels(hardware, { numCtx, installed });
  io.print(`\nInstalled models: ${installed.length ? installed.join(', ') : '(none)'}`);
  io.table(
    recommendations.rows
      .filter((row) => row.fit !== 'no' || row.installed)
      .map((row) => ({
        model: row.tag,
        size: `${row.sizeGB} GB`,
        fit: FIT_LABEL[row.fit],
        installed: row.installed ? 'yes' : '',
        notes: row.notes,
      })),
  );

  // 3. Offer the best missing models for each role.
  const wanted = [];
  for (const role of ['coder', 'planner', 'critic']) {
    const best = recommendations[role][0];
    if (best && !best.installed && !wanted.includes(best.tag)) wanted.push(best.tag);
  }
  if (wanted.length && pull) {
    const total = wanted.reduce((sum, tag) => sum + (recommendations.rows.find((row) => row.tag === tag)?.sizeGB ?? 0), 0);
    if (await io.confirm(`Download the recommended model(s) ${wanted.join(', ')} (about ${Math.round(total)} GB)?`, true)) {
      for (const tag of wanted) {
        io.status(`Downloading ${tag}`);
        await client.pull(tag, { onProgress: (text) => io.status(`Downloading ${tag}: ${text}`) });
        io.print(`Downloaded ${tag}`);
      }
      installed = await client.listModels();
      recommendations = recommendModels(hardware, { numCtx, installed });
    }
  } else if (wanted.length) {
    io.print(`Recommended but not installed: ${wanted.join(', ')} (ollama pull <name>)`);
  }

  // 4. Test the installed candidates on this server.
  const candidates = [];
  for (const list of [recommendations.coder, recommendations.planner, recommendations.critic]) {
    for (const row of list) {
      if (row.installed && !candidates.includes(row.installedAs)) candidates.push(row.installedAs);
    }
  }
  const toTest = candidates.slice(0, testLimit);
  if (!toTest.length) throw new Error('No suitable model is installed. Install one, e.g. "ollama pull qwen3:8b", and run setup again.');
  io.print(`\nTesting ${toTest.length} model(s): speed, GPU share, tool calling, JSON output. Each one is loaded once; this takes a few minutes.`);
  const probes = [];
  for (const tag of toTest) {
    io.status(`Testing ${tag}`);
    let capabilities;
    try {
      capabilities = (await client.showModel(tag)).capabilities;
    } catch {
      capabilities = undefined;
    }
    const probe = await probeModel(makeClient, tag, { numCtx, capabilities });
    probes.push(probe);
    io.print(`  ${tag}: ${probe.error ? `error: ${probe.error}` : `${probe.tokensPerSecond ?? '?'} tok/s, ${probe.gpuShare ?? '?'}% GPU, tools ${probe.toolCall}, JSON ${probe.json}${probe.promptCache === undefined ? '' : `, prompt cache ${probe.promptCache ? 'yes' : 'NO (slow as an agent)'}`}`}`);
    await client.unload?.(tag);
  }

  // 5. Roles and settings.
  const roles = chooseRoles(probes, recommendations);
  if (!roles.coder) throw new Error('None of the tested models passed the tool-calling and JSON checks. See the results above.');
  io.print(`\nSuggested setup:\n  main model / coder: ${roles.coder}\n  planner:            ${roles.planner}\n  critic:             ${roles.critic}`);
  const save = interactive ? await io.confirm('Save this to ~/.argali/settings.json?', true) : true;
  if (save) {
    await updateUserSettings((settings) => {
      settings.ollama = { ...(settings.ollama ?? {}), baseUrl, model: roles.coder };
      settings.build = { ...(settings.build ?? {}), models: { ...(settings.build?.models ?? {}), planner: roles.planner, coder: roles.coder, critic: roles.critic } };
      settings.hardware = { gpus: hardware.gpus, ramGB: hardware.ramGB, source: hardware.source };
      return settings;
    }, dataDir ? { dataDir } : {});
    io.print('Saved. Start working with: argali');
  }
  return { hardware, probes, roles, recommendations };
}
