export function selectLocale(language, choices) {
  const value = String(language ?? '').replaceAll('_', '-').toLowerCase();
  const base = value.split('-')[0];
  const code = choices.find(choice => choice.toLowerCase() === value) ??
    (/^zh-(?:hant|hk|mo|tw)(?:-|$)/.test(value) ? 'zh-TW' : base === 'zh' ? 'zh-CN' : base);
  return choices.includes(code) ? code : 'en';
}
