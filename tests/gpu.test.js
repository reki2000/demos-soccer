import test from 'node:test';
import assert from 'node:assert/strict';
import { gpuName, gpuChoices } from '../src/gpu.js';

test('GPU names are read out of what browsers report', () => {
  for (const [raw, name] of [
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce RTX 3060'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel UHD Graphics 620'],
    ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon Graphics'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)', 'Apple M1 Pro'],
    ['ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', 'Intel UHD Graphics 620'],
    ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'ソフトウェア描画'],
    ['NVIDIA GeForce GTX 980, or similar', 'NVIDIA GeForce GTX 980'],
    ['Adreno (TM) 650', 'Adreno 650'], ['Mali-G78', 'Mali-G78'], ['Apple GPU', 'Apple GPU'], ['', '不明なGPU'],
  ]) assert.equal(gpuName(raw), name, raw);
});

test('only GPUs that differ are offered, and the one in use is marked', () => {
  const two = gpuChoices('Fast', 'high-performance', () => 'Frugal');
  assert.deepEqual(two.map(g => [g.name, g.power, g.active]), [['Fast', 'high-performance', true], ['Frugal', 'low-power', false]]);
  const one = gpuChoices('Only', 'low-power', () => 'Only');
  assert.deepEqual(one.map(g => [g.name, g.power, g.active]), [['Only', 'low-power', true]]);
  assert.equal(gpuChoices('Only', 'high-performance', () => null).length, 1);
});
