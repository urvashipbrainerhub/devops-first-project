// Entry form: Quill editor, live word count, draft autosave (in this browser only)
// and Ctrl+S to save. On submit the Delta goes into a hidden field; the server
// rebuilds the plain text and #tags itself.
(function () {
  var form = document.getElementById('entry-form');
  var holder = document.getElementById('editor');
  var field = document.getElementById('body_rich');
  if (!form || !holder || !field || !window.Quill) return;

  var quill = new Quill(holder, {
    theme: 'snow',
    placeholder: 'Write about your day… add #tags anywhere',
    modules: {
      toolbar: [
        [{ header: [1, 2, 3, false] }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        [{ list: 'ordered' }, { list: 'bullet' }, { list: 'check' }],
        ['blockquote', { align: [] }],
        ['link', 'clean'],
      ],
    },
  });

  var start = document.getElementById('delta-data');
  if (start) quill.setContents(JSON.parse(start.textContent));

  // ----- word count -----
  var counter = document.getElementById('word-count');
  function countWords() {
    var words = quill.getText().trim().split(/\s+/).filter(Boolean).length;
    if (counter) counter.textContent = words + (words === 1 ? ' word' : ' words');
  }
  countWords();

  // ----- drafts: kept in this browser until the form is saved -----
  var key = 'journal-draft:' + (form.getAttribute('data-draft-key') || 'new');
  var status = document.getElementById('draft-status');
  var store = null;
  try { store = window.localStorage; store.getItem(key); } catch (e) { store = null; }
  var titleInput = form.querySelector('[name=title]');
  var whenInput = form.querySelector('[name=entry_at]');

  function say(text) { if (status) status.textContent = text; }

  if (store) {
    try {
      var saved = JSON.parse(store.getItem(key) || 'null');
      if (saved && saved.delta && !form.querySelector('.alert-bad')) {
        quill.setContents(saved.delta);
        if (titleInput && saved.title != null) titleInput.value = saved.title;
        if (whenInput && saved.when) whenInput.value = saved.when;
        var mood = saved.mood != null ? form.querySelector('[name=mood][value="' + saved.mood + '"]') : null;
        if (mood) mood.checked = true;
        countWords();
        say('Unsaved draft restored');
      }
    } catch (e) { /* ignore a broken draft */ }
  }

  var timer = null;
  var changed = false;
  function saveDraft() {
    if (!store) return;
    var moodPicked = form.querySelector('[name=mood]:checked');
    try {
      store.setItem(key, JSON.stringify({
        delta: quill.getContents(),
        title: titleInput ? titleInput.value : '',
        when: whenInput ? whenInput.value : '',
        mood: moodPicked ? moodPicked.value : null,
      }));
      say('Draft saved in this browser');
    } catch (e) { /* storage full or blocked */ }
  }
  function onChange() {
    changed = true;
    countWords();
    clearTimeout(timer);
    timer = setTimeout(saveDraft, 800);
  }
  quill.on('text-change', onChange);
  form.addEventListener('input', onChange);
  form.addEventListener('change', onChange);

  form.addEventListener('submit', function () {
    field.value = JSON.stringify(quill.getContents());
    changed = false;
    clearTimeout(timer);
    try { if (store) store.removeItem(key); } catch (e) { /* ignore */ }
  });

  // Ctrl+S / Cmd+S saves the entry
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      if (form.requestSubmit) form.requestSubmit(); else form.submit();
    }
  });

  window.addEventListener('beforeunload', function (e) {
    if (changed) { e.preventDefault(); e.returnValue = ''; }
  });
})();
