const lab = document.querySelector('.lab');
const modes = lab.querySelectorAll('button[data-select]');
for (const button of modes) {
  button.addEventListener('click', () => {
    lab.dataset.mode = button.dataset.select;
    for (const option of modes) option.setAttribute('aria-pressed', String(button === option));
  });
}

const choices = document.querySelectorAll('button[data-command]');
const clearCopyStatus = bindCopy(document.querySelector('#copy'));
bindCopy(document.querySelector('#copy-step'));
const redact = document.querySelector('#redact');
const html = document.querySelector('#html');
const exclude = document.querySelector('#exclude');
const excluded = document.querySelector('#excluded');
const limitReads = document.querySelector('#limit-reads');
const readNote = document.querySelector('#read-note');
const save = document.querySelector('#save');
const scope = document.querySelector('#scope');
const budgets = [...document.querySelectorAll('[data-budget]')].map(panel => {
  const slider = panel.querySelector('input');
  const label = panel.querySelector('strong');
  const verdicts = panel.querySelector('.verdicts');
  const totals = verdicts.querySelectorAll('[data-bytes]');
  return {
    panel, slider,
    update() {
      const mib = slider.valueAsNumber;
      const bytes = mib * 1048576;
      label.textContent = mib + ' MiB';
      slider.setAttribute('aria-valuetext', label.textContent);
      for (const total of totals) {
        const over = Number(total.dataset.bytes) > bytes;
        total.dataset.over = String(over);
        total.textContent = over ? verdicts.dataset.over : verdicts.dataset.pass;
      }
      return ['cmd-' + panel.dataset.budget, bytes];
    },
  };
});
const examples = [...document.querySelectorAll('#inspect .terminal code')].map(code => [code, code.textContent]);
function updateCommands() {
  clearCopyStatus();
  const active = document.querySelector('[data-command][aria-pressed=true]');
  html.disabled = !active.hasAttribute('data-html');
  // A cached homepage can predate the optional limit control.
  const hashable = active.hasAttribute('data-hash');
  const cap = hashable && limitReads?.checked ? ' ' + limitReads.value : '';
  if (limitReads) limitReads.disabled = !hashable;
  if (readNote) readNote.hidden = !cap;
  if (html.disabled) html.checked = false;
  if (html.checked) redact.checked = true;
  redact.disabled = html.checked;
  save.hidden = !html.checked;
  // Preserve the choice across all folder examples, including JSON.
  exclude.disabled = !examples.some(([code]) => !code.hidden && code.dataset.local);
  excluded.hidden = exclude.disabled || !exclude.checked;
  const limits = new Map(budgets.map(budget => budget.update()));
  for (const [code, example] of examples) {
    if (code.hidden) {
      code.textContent = example;
      continue;
    }
    const command = limits.has(code.id) ?
      example.replace(/(--max-(?:combined|store-copy)-bytes) [0-9]+/, '$1 ' + limits.get(code.id)) : example;
    const local = code.dataset.local ? command + ' ' + code.dataset.local : command.replace(' --redact ', ' ');
    const visible = redact.checked ? command : local;
    const line = (html.checked ? command + ' --html' : visible) +
      (excluded.hidden ? '' : ' --exclude archive') + cap;
    // Wrap at argument boundaries without changing the copied command.
    code.replaceChildren(...line.split(/( +)/).map(word => {
      if (!word.trim()) return word;
      const token = document.createElement('span');
      token.textContent = word;
      return token;
    }));
  }
  scope.textContent = redact.checked ? scope.dataset.hidden : scope.dataset.visible;
}
for (const { slider } of budgets) slider.addEventListener('input', updateCommands);
html.addEventListener('change', updateCommands);
exclude.addEventListener('change', updateCommands);
limitReads?.addEventListener('change', updateCommands);
redact.addEventListener('change', updateCommands);
window.addEventListener('pageshow', () => {
  redact.checked = true;
  updateCommands();
});
for (const button of choices) {
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-pressed') !== 'true') redact.checked = true;
    for (const { panel } of budgets) panel.hidden = panel.dataset.budget !== button.dataset.command;
    for (const option of choices) {
      const chosen = button === option;
      option.setAttribute('aria-pressed', String(chosen));
      document.getElementById('cmd-' + option.dataset.command).hidden = !chosen;
      document.getElementById('hint-' + option.dataset.command).hidden = !chosen;
    }
    updateCommands();
  });
}
function openExample() {
  const button = [...choices].find(option => '#' + option.id === location.hash);
  if (!button) return;
  button.click();
  button.closest('.options').scrollIntoView({ block: 'start' });
}
updateCommands();
openExample();
window.addEventListener('hashchange', openExample);
function bindCopy(copyButton) {
  const label = copyButton.querySelector('span');
  const original = label.textContent;
  let reset;
  function clear() {
    clearTimeout(reset);
    label.textContent = original;
  }
  copyButton.addEventListener('click', async () => {
    const active = copyButton.closest('.terminal').querySelector('code:not([hidden])');
    const command = active.textContent;
    try {
      await navigator.clipboard.writeText(command);
      if (active.hidden || active.textContent !== command) return;
      label.textContent = copyButton.dataset.done;
    } catch {
      if (active.hidden || active.textContent !== command) return;
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(active);
      selection.removeAllRanges();
      selection.addRange(range);
      label.textContent = copyButton.dataset.fail;
    }
    clearTimeout(reset);
    reset = setTimeout(clear, 2400);
  });
  return clear;
}
