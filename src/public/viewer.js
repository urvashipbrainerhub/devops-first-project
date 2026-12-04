// Entry page: renders the stored Delta with a read-only Quill.
// The page never contains stored HTML; Quill builds the view from the Delta.
(function () {
  var holder = document.getElementById('viewer');
  var data = document.getElementById('delta-data');
  if (!holder || !data || !window.Quill) return;
  var quill = new Quill(holder, { readOnly: true, theme: 'snow', modules: { toolbar: false } });
  quill.setContents(JSON.parse(data.textContent));
  holder.classList.add('is-ready');
})();
