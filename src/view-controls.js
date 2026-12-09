// Shared behaviour for the controls inside each sport's fullscreen surface.
const $ = id => document.getElementById(id);

// Wires the arena deck plus the camera/speed button groups. Each group keeps
// aria-pressed and .active on the chosen button, then runs its action.
export function setupViewControls(actions = {}) {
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

// Both fullscreen buttons toggle the 3D viewport.
export function bindFullscreen(onError) {
  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $('viewport').requestFullscreen();
    } catch {
      onError();
    }
  };
  $('fullscreen').addEventListener('click', toggle);
  $('fullscreen-inview').addEventListener('click', toggle);
}

// Crowd / voice toggles and the in-view "start audio" button.
export function bindAudioButtons(audio, isPlaying, {startLabel, onEnabled = () => {}}) {
  const refresh = () => {
    const crowd = audio.crowdEnabled, voice = audio.commentaryEnabled;
    $('crowd-toggle').textContent = '効果音 ' + (crowd ? 'ON' : 'OFF');
    $('voice-toggle').textContent = '実況 ' + (voice ? 'ON' : 'OFF');
    $('crowd-toggle').setAttribute('aria-pressed', String(crowd));
    $('voice-toggle').setAttribute('aria-pressed', String(voice));
    $('audio-enable-inview').textContent = crowd && voice ? '♪ 音声テスト' : startLabel;
  };
  audio.onStatus = ({message, state}) => {
    $('audio-status').textContent = message;
    $('audio-status').dataset.state = state;
    refresh();
  };
  $('audio-enable-inview').addEventListener('click', async () => {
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
  const label = playing ? '一時停止' : '再生';
  $('play').textContent = playing ? 'Ⅱ' : '▶';
  $('play').setAttribute('aria-label', label);
  $('play').title = label + '（Space）';
}

// Whole seconds as mm:ss.
export const formatClock = seconds => String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
