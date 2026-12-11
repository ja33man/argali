import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { isLocalServer, parseNvidiaSmi, usableVram } from '../src/setup/hardware.js';
import { fitFor, recommendModels } from '../src/setup/catalog.js';
import { chooseRoles } from '../src/setup/probe.js';
import { runSetup } from '../src/setup/setup.js';

const temporaryDirectories = [];
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const pascal = { gpus: [{ name: 'GTX 1080 Ti', vramGB: 11 }], ramGB: 32 };

describe('hardware detection', () => {
  it('parses nvidia-smi output and sums VRAM', () => {
    const gpus = parseNvidiaSmi('NVIDIA GeForce GTX 1080 Ti, 11264\nNVIDIA RTX 4090, 24564\n');
    assert.deepEqual(gpus.map((gpu) => gpu.vramGB), [11, 24]);
    assert.equal(usableVram({ gpus }), 35);
  });

  it('recognizes local servers', () => {
    assert.equal(isLocalServer('http://localhost:11434'), true);
    assert.equal(isLocalServer('http://127.0.0.1:11434'), true);
    assert.equal(isLocalServer('http://gpu-box:11434'), false);
  });
});

describe('model recommendations', () => {
  it('classifies fit by VRAM, RAM and MoE', () => {
    assert.equal(fitFor({ sizeGB: 5.2 }, { vramGB: 11, ramGB: 32 }), 'gpu');
    assert.equal(fitFor({ sizeGB: 23, moe: true }, { vramGB: 11, ramGB: 32 }), 'offload');
    assert.equal(fitFor({ sizeGB: 23 }, { vramGB: 11, ramGB: 32 }), 'no');
    assert.equal(fitFor({ sizeGB: 9.0 }, { vramGB: 11, ramGB: 32 }), 'partial');
    assert.equal(fitFor({ sizeGB: 5.2 }, { vramGB: 0, ramGB: 16 }), 'cpu');
  });

  it('ranks tool-capable models for coding and maps installed tags', () => {
    const recommendations = recommendModels(pascal, { installed: ['qwen3:8b', 'deepseek-coder-v2:16b-lite-instruct-q4_0'] });
    assert.ok(!recommendations.coder.some((row) => row.tag === 'deepseek-coder-v2:16b'));
    assert.ok(recommendations.critic.some((row) => row.installedAs === 'deepseek-coder-v2:16b-lite-instruct-q4_0'));
    assert.equal(recommendations.rows.find((row) => row.tag === 'qwen3-coder:30b').fit, 'offload');
    const small = recommendModels({ gpus: [{ vramGB: 4 }], ramGB: 8 }, {});
    assert.ok(small.coder.every((row) => row.sizeGB < 8));
  });

  it('chooses roles only among models that passed the checks', () => {
    const recommendations = {
      coder: [{ tag: 'a', installedAs: 'a:1' }, { tag: 'b', installedAs: 'b:1' }],
      planner: [{ tag: 'c', installedAs: 'c:1' }, { tag: 'b', installedAs: 'b:1' }],
      critic: [{ tag: 'b', installedAs: 'b:1' }],
    };
    const probes = [
      { tag: 'a:1', toolCall: 'failed', json: 'ok', tokensPerSecond: 40 },
      { tag: 'b:1', toolCall: 'native', json: 'ok', tokensPerSecond: 30 },
      { tag: 'c:1', error: 'out of memory' },
    ];
    assert.deepEqual(chooseRoles(probes, recommendations), { coder: 'b:1', planner: 'b:1', critic: 'b:1' });
  });

  it('prefers a coder whose prompt is cached, keeping the other as critic', () => {
    const recommendations = {
      coder: [{ tag: 'big', installedAs: 'big:35b' }, { tag: 'small', installedAs: 'small:9b' }],
      planner: [{ tag: 'big', installedAs: 'big:35b' }],
      critic: [{ tag: 'big', installedAs: 'big:35b' }],
    };
    const probes = [
      { tag: 'big:35b', toolCall: 'native', json: 'ok', tokensPerSecond: 26, promptCache: false },
      { tag: 'small:9b', toolCall: 'native', json: 'ok', tokensPerSecond: 43, promptCache: true },
    ];
    assert.deepEqual(chooseRoles(probes, recommendations), { coder: 'small:9b', planner: 'big:35b', critic: 'big:35b' });
  });
});

describe('setup flow', () => {
  it('tests installed models and saves the chosen roles', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'argali-setup-'));
    temporaryDirectories.push(dataDir);
    const printed = [];
    const makeClient = (model) => ({
      model,
      async version() { return '0.40.0'; },
      async listModels() { return ['qwen3:8b']; },
      async showModel() { return { capabilities: ['completion', 'tools'] }; },
      async runningModels() { return [{ name: 'qwen3:8b', size: 100, size_vram: 100 }]; },
      async unload() {},
      async chat(request) {
        if (request.tools) return { role: 'assistant', content: '', tool_calls: [{ function: { name: 'get_weather', arguments: { city: 'Paris' } } }] };
        if (request.format) return { role: 'assistant', content: '{"city":"Paris","country":"France","is_capital":true}' };
        return { role: 'assistant', content: 'def fib(n): ...', stats: { outputTokens: 100, evalDurationMs: 2_500 } };
      },
    });
    const io = { print: (text) => printed.push(text), status() {}, table() {}, async ask() { return ''; }, async confirm() { return true; } };
    const result = await runSetup({ io, makeClient, baseUrl: 'http://gpu-box:11434', dataDir, interactive: false, hardware: { ...pascal, source: 'flags' }, pull: false });
    assert.equal(result.roles.coder, 'qwen3:8b');
    assert.equal(result.probes[0].tokensPerSecond, 40);
    assert.equal(result.probes[0].gpuShare, 100);
    assert.equal(result.probes[0].toolCall, 'native');
    const settings = JSON.parse(await readFile(path.join(dataDir, 'settings.json'), 'utf8'));
    assert.equal(settings.ollama.model, 'qwen3:8b');
    assert.equal(settings.build.models.critic, 'qwen3:8b');
    assert.ok(printed.some((line) => /Recommended but not installed/u.test(line)));
  });

  it('asks for remote hardware when it cannot be detected and fails clearly when unattended', async () => {
    const makeClient = () => ({ async version() { return '1'; } });
    const io = { print() {}, status() {}, table() {} };
    await assert.rejects(runSetup({ io, makeClient, baseUrl: 'http://gpu-box:11434', interactive: false }), /--vram GB and --ram GB/u);
  });
});
