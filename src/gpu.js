// Which graphics hardware draws the picture, and a small picker to change it.
// Browsers do not list a machine's GPUs, to WebGL or to WebGPU: a page can only
// ask for a fast or a frugal one. So both are asked for and named, and only
// different answers are offered as a choice.
import { swapRenderer, savePower } from './scene-kit.js';

export const POWERS = [
  { power: 'high-performance', label: '高性能' },
  { power: 'low-power', label: '省電力' },
];

// "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0, D3D11)"
// becomes "NVIDIA GeForce RTX 3060".
export function gpuName(raw) {
  let name = String(raw ?? '').trim();
  const inside = /^ANGLE \((.*)\)$/.exec(name)?.[1];
  if (inside) { // vendor, device, driver; the device may hold commas in brackets
    const parts = [''];
    let depth = 0;
    for (const c of inside) {
      depth += (c === '(') - (c === ')');
      if (c === ',' && !depth) parts.push(''); else parts[parts.length - 1] += c;
    }
    name = parts[1] ?? parts[0];
  }
  if (/swiftshader|llvmpipe|softpipe|basic render/i.test(name)) return 'ソフトウェア描画';
  name = name.trim().replace(/^.*Renderer:\s*/, '').replace(/\((R|TM|C)\)/gi, '').replace(/, or similar$/i, '')
    .replace(/\s*(\(0x[\da-f]+\)|Direct3D|OpenGL|vs_\d).*$/i, '').replace(/^Mesa /, '').replace(/\s+\([^)]*\)$/, '').replace(/\s+/g, ' ').trim();
  return name || '不明なGPU';
}

export function contextGpu(gl) {
  const more = gl.getExtension('WEBGL_debug_renderer_info');
  return gpuName(gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

// Asks for one kind of GPU with a throwaway context.
function probe(power) {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: power });
  if (!gl) return null;
  const name = contextGpu(gl);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

// The GPUs there are to choose from: one entry per different answer, with the
// one in use always among them.
export function gpuChoices(current, power, ask = probe) {
  const found = [];
  for (const option of POWERS) {
    const name = option.power === power ? current : ask(option.power);
    if (!name) continue;
    const same = found.find(g => g.name === name);
    if (!same) found.push({ ...option, name, active: option.power === power });
    else if (option.power === power) Object.assign(same, option, { active: true });
  }
  return found;
}

export function mountGpuPicker(view, bar = document.querySelector('.playback')) {
  const box = document.createElement('details'), summary = document.createElement('summary'), panel = document.createElement('div');
  box.className = 'gpu-picker';
  panel.className = 'gpu-panel';
  box.append(summary, panel);
  bar.append(box);
  const add = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    panel.append(node);
    return node;
  };
  const show = () => {
    const name = contextGpu(view.renderer.getContext());
    summary.textContent = name;
    summary.title = `描画に使用中: ${name}（WebGL 2）`;
    summary.setAttribute('aria-label', summary.title);
    return name;
  };
  const list = (note = '') => {
    const name = show(), choices = gpuChoices(name, view.power);
    panel.replaceChildren();
    add('p', 'gpu-heading', '描画に使うGPU · WebGL 2');
    for (const choice of choices) {
      const button = add('button', 'gpu-option', choice.name);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(choice.active));
      if (choices.length > 1) button.append(Object.assign(document.createElement('small'), { textContent: choice.label }));
      button.disabled = choices.length < 2;
      button.addEventListener('click', () => {
        if (choice.active) return;
        let result = '';
        try {
          swapRenderer(view, choice.power);
          savePower(choice.power);
          if (contextGpu(view.renderer.getContext()) !== choice.name) result = 'ブラウザが別のGPUを割り当てました。';
        } catch (error) {
          console.error(error);
          result = '切り替えられませんでした。元のGPUで続けます。';
        }
        list(result);
        panel.querySelector('[aria-pressed="true"]')?.focus();
      });
    }
    if (choices.length < 2) note ||= 'ブラウザから使えるGPUはこの1つです。ほかのGPUがある場合は、OSのグラフィック設定でブラウザに割り当てると変わります。';
    if (note) add('p', 'gpu-note', note).setAttribute('role', 'status');
  };
  box.addEventListener('toggle', () => { if (box.open) list(); });
  box.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !box.open) return;
    box.open = false;
    summary.focus();
  });
  document.addEventListener('pointerdown', event => { if (!box.contains(event.target)) box.open = false; });
  show();
}
