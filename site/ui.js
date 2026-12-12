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
for (const button of choices) {
  button.addEventListener('click', () => {
    clearTimeout(reset);
    label.textContent = original;
    for (const option of choices) {
      const chosen = button === option;
      option.setAttribute('aria-pressed', String(chosen));
      document.getElementById('cmd-' + option.dataset.command).hidden = !chosen;
      document.getElementById('hint-' + option.dataset.command).hidden = !chosen;
    }
  });
}
copyButton.addEventListener('click', async () => {
  const active = document.querySelector('.terminal code:not([hidden])');
  try {
    await navigator.clipboard.writeText(active.textContent);
    if (active.hidden) return;
    label.textContent = copyButton.dataset.done;
  } catch {
    if (active.hidden) return;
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
