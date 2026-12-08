// Eye button on password fields: shows or hides what was typed.
(() => {
  for (const button of document.querySelectorAll('.pw-toggle')) {
    const input = button.previousElementSibling;
    if (!input) continue;
    button.hidden = false;
    button.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(show));
      button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      input.focus();
    });
    // Hide it again before sending, so the browser never stores it as plain text.
    input.form?.addEventListener('submit', () => { input.type = 'password'; });
  }
})();
