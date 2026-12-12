const lab = document.querySelector('.lab');
const modes = lab.querySelectorAll('button[data-select]');
for (const button of modes) {
  button.addEventListener('click', () => {
    lab.dataset.mode = button.dataset.select;
    for (const option of modes) option.setAttribute('aria-pressed', String(button === option));
  });
}

const choices = document.querySelectorAll('button[data-command]');
const copyButton = document.querySelector('#copy');
const label = copyButton.querySelector('span');
const original = label.textContent;
let reset;
const redact = document.querySelector('#redact');
const scope = document.querySelector('#scope');
const limitPanel = document.querySelector('#limit');
const slider = document.querySelector('#limit-mib');
const limitValue = document.querySelector('#limit-value');
const verdicts = document.querySelector('.verdicts');
const totals = verdicts.querySelectorAll('[data-bytes]');
const examples = [...document.querySelectorAll('.terminal code')].map(code => [code, code.textContent]);
function clearCopyStatus() {
  clearTimeout(reset);
  label.textContent = original;
}
function updateCommands() {
  clearCopyStatus();
  const mib = slider.valueAsNumber;
  const bytes = mib * 1048576;
  limitValue.textContent = mib + ' MiB';
  slider.setAttribute('aria-valuetext', limitValue.textContent);
  for (const total of totals) {
    const over = Number(total.dataset.bytes) > bytes;
    total.dataset.over = String(over);
    total.textContent = over ? verdicts.dataset.over : verdicts.dataset.pass;
  }
  for (const [code, example] of examples) {
    const command = example.replace(/--max-combined-bytes [0-9]+/, '--max-combined-bytes ' + bytes);
    code.textContent = redact.checked ? command : command.replace(' --redact ', ' ');
  }
  scope.textContent = redact.checked ? scope.dataset.hidden : scope.dataset.visible;
}
slider.addEventListener('input', updateCommands);
redact.disabled = false;
redact.addEventListener('change', updateCommands);
window.addEventListener('pageshow', () => {
  redact.checked = true;
  updateCommands();
});
for (const button of choices) {
  button.addEventListener('click', () => {
    clearCopyStatus();
    limitPanel.hidden = button.dataset.command !== 'budget';
    for (const option of choices) {
      const chosen = button === option;
      option.setAttribute('aria-pressed', String(chosen));
      document.getElementById('cmd-' + option.dataset.command).hidden = !chosen;
      document.getElementById('hint-' + option.dataset.command).hidden = !chosen;
    }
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
copyButton.addEventListener('click', async () => {
  const active = document.querySelector('.terminal code:not([hidden])');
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
  reset = setTimeout(() => { label.textContent = original; }, 2400);
});
