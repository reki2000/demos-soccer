// Shared behaviour for the controls inside each sport's fullscreen surface.
import { icon, fillIcons } from './icons.js';
const $ = id => document.getElementById(id);

// Wires the arena deck plus the camera/speed button groups. Each group keeps
// aria-pressed and .active on the chosen button, then runs its action.
export function setupViewControls(actions = {}) {
  fillIcons();
  wakeControls($('viewport'));
  const deck = document.querySelector('.arena-controls');
  const summary = deck.querySelector('summary');
  deck.addEventListener('keydown', event => {
    if (event.key === 'Escape' && deck.open) {
      event.preventDefault();
      deck.open = false;
      summary.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (deck.open && !deck.contains(event.target)) deck.open = false;
  });
  for (const key of ['camera', 'speed']) bindChoice(key, actions[key]);
}

// The floating buttons rest slightly dimmed and brighten while in use.
function wakeControls(viewport) {
  let timer;
  const wake = () => {
    viewport.classList.add('controls-awake');
    clearTimeout(timer);
    timer = setTimeout(() => viewport.classList.remove('controls-awake'), 3000);
  };
  for (const type of ['pointermove', 'pointerdown', 'focusin']) viewport.addEventListener(type, wake, { passive: true });
  wake();
}

// An on/off tile; `onChange` receives the new state.
export function bindToggle(id, onChange = () => {}) {
  $(id).addEventListener('click', () => {
    const on = $(id).getAttribute('aria-pressed') !== 'true';
    $(id).setAttribute('aria-pressed', String(on));
    onChange(on);
  });
}

function label(id, text) {
  $(id).setAttribute('aria-label', text);
  $(id).title = text;
}

// One click handler per option button of a `data-<key>` group.
export function bindChoice(key, onSelect, aria = true) {
  const buttons = document.querySelectorAll(`[data-${key}]`);
  for (const button of buttons) {
    if (aria) button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    button.addEventListener('click', () => {
      for (const option of buttons) {
        if (aria) option.setAttribute('aria-pressed', String(option === button));
        option.classList.toggle('active', option === button);
      }
      onSelect?.(button.dataset[key], button);
    });
  }
}

// Play/pause button, reset buttons and the Space shortcut.
export function bindPlayback(toggle, restart) {
  $('play').addEventListener('click', toggle);
  $('reset').addEventListener('click', restart);
  $('new-match').addEventListener('click', restart);
  document.addEventListener('keydown', event => {
    if (event.code !== 'Space' || ['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA', 'SUMMARY'].includes(document.activeElement?.tagName)) return;
    event.preventDefault();
    toggle();
  });
}

// Windows larger than full HD get proportionally larger controls, so they
// cover the same share of the picture as at 1920x1080.
export const uiScale = (width, height) => Math.max(1, Math.min(width / 1920, height / 1080));

function scaleControls() {
  const apply = () => document.documentElement.style.setProperty('--ui-scale', uiScale(window.innerWidth, window.innerHeight));
  window.addEventListener('resize', apply);
  apply();
}

// The 3D viewport starts out filling the browser window; the button shrinks it
// into the page, and from there expands it to the whole screen. Browsers
// without element fullscreen (iPhone) fill the window again instead.
export function bindFullscreen() {
  const viewport = $('viewport');
  const show = expanded => {
    viewport.classList.toggle('expanded', expanded);
    $('fullscreen-inview').firstElementChild.innerHTML = icon(expanded ? 'shrink' : 'expand');
    label('fullscreen-inview', expanded ? '元の大きさに縮小' : '全画面に拡大');
  };
  $('fullscreen-inview').addEventListener('click', async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (viewport.classList.contains('expanded')) return show(false);
    try {
      await viewport.requestFullscreen();
    } catch {
      show(true);
    }
  });
  show(true);
  scaleControls();
  document.addEventListener('fullscreenchange', () => show(document.fullscreenElement === viewport));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement) show(false);
  });
}

// Crowd / voice tiles and the speaker button that switches both together.
export function bindAudioButtons(audio, isPlaying, {onEnabled = () => {}} = {}) {
  const refresh = () => {
    const crowd = audio.crowdEnabled, voice = audio.commentaryEnabled;
    $('crowd-toggle').setAttribute('aria-pressed', String(crowd));
    $('voice-toggle').setAttribute('aria-pressed', String(voice));
    $('audio-enable-inview').setAttribute('aria-pressed', String(crowd || voice));
    label('audio-enable-inview', crowd || voice ? '音声をまとめてオフ' : '音声をまとめてオン');
  };
  audio.onStatus = ({message, state}) => {
    $('audio-status').textContent = message;
    $('audio-status').dataset.state = state;
    refresh();
  };
  $('audio-enable-inview').addEventListener('click', async () => {
    if (audio.crowdEnabled || audio.commentaryEnabled) {
      audio.setCommentary(false);
      await audio.setCrowd(false);
      return refresh();
    }
    // Speech synthesis must be started within the actual user click, before any await.
    const supported = audio.setCommentary(true);
    if (supported) audio.testSpeech();
    const crowdReady = await audio.setCrowd(true);
    audio.setPlaying(isPlaying());
    refresh();
    onEnabled(supported, crowdReady);
  });
  $('crowd-toggle').addEventListener('click', async () => {
    await audio.setCrowd(!audio.crowdEnabled);
    audio.setPlaying(isPlaying());
    refresh();
  });
  $('voice-toggle').addEventListener('click', () => {
    const enabled = !audio.commentaryEnabled;
    if (audio.setCommentary(enabled) && enabled) audio.testSpeech();
    refresh();
  });
  refresh();
}

// Fills the home/away selects; picking the other side's team swaps the two.
export function bindTeamSelects(list, teams, label, onChange) {
  ['home', 'away'].forEach((side, index) => {
    const select = $(side + '-select');
    for (const item of list) select.add(new Option(label(item), item.id));
    select.value = teams[index].id;
    select.addEventListener('change', () => {
      const next = list.find(item => item.id === select.value);
      if (teams[1 - index].id === next.id) {
        teams[1 - index] = teams[index];
        $((index ? 'home' : 'away') + '-select').value = teams[index].id;
      }
      teams[index] = next;
      onChange();
    });
  });
}

export function setPlayButton(playing) {
  const text = playing ? '一時停止' : '再生';
  $('play').innerHTML = `<i data-icon>${icon(playing ? 'pause' : 'play')}</i>`;
  $('play').setAttribute('aria-label', text);
  $('play').title = text + '（Space）';
}

// Prepares a small map for drawing in its own `width` x `height` units, with as
// many pixels as it covers on the display, so it stays sharp at any size.
export function sharpContext(canvas, width, height) {
  const shown = canvas.getBoundingClientRect().width * (canvas.clientWidth / canvas.offsetWidth || 0);
  const pixels = Math.round(shown * (window.devicePixelRatio || 1)) || canvas.width;
  if (canvas.width !== pixels) {
    canvas.width = pixels;
    canvas.height = Math.round(pixels * height / width);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  return ctx;
}

// Whole seconds as mm:ss.
export const formatClock = seconds => String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
