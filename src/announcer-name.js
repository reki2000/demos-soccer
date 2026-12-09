// Localised rosters for Japan and Seoul list the family name first.
// All Roman fallback names in these rosters list it last.
export function announcerName(local, roman, familyFirst, fallback = '選手') {
  const words = local?.replace(/（.*$/, '').trim().split(/[\s・]+/);
  if (words?.[0]) return familyFirst ? words[0] : words.at(-1);
  return roman?.trim().split(/\s+/).at(-1) || fallback;
}

// Line choice shared by both commentary booths: within one key, no line
// repeats until the bank is exhausted (nor the previous line right after a
// refill); `group` also keeps one line family (e.g. an opening) from
// following itself.
export function createPicker(random = Math.random) {
  const used = new Map(), lastGroup = new Map();
  return (key, count, group = i => i) => {
    const all = [...Array(count).keys()];
    let history = used.get(key) ?? [];
    let options = all.filter(i => !history.includes(i) && group(i) !== lastGroup.get(key));
    if (!options.length) {
      options = all.filter(i => count === 1 || i !== history.at(-1));
      history = [];
    }
    const pick = options[Math.floor(random() * options.length)];
    used.set(key, [...history, pick]);
    lastGroup.set(key, group(pick));
    return pick;
  };
}
export const fillTemplate = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));
