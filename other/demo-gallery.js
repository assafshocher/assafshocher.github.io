const gallery = document.getElementById('mcv-demos');
const filters = gallery.querySelector('.demo-filters');
const buttons = [...filters.querySelectorAll('button')];
const cards = [...gallery.querySelectorAll('.demo-grid > li')];

filters.addEventListener('click', event => {
  const selected = event.target.closest('button');
  if (!selected) return;
  for (const button of buttons) {
    button.setAttribute('aria-pressed', String(button === selected));
  }
  let visible = 0;
  for (const card of cards) {
    card.hidden = selected.dataset.topic !== 'all' && card.dataset.topic !== selected.dataset.topic;
    if (!card.hidden) visible++;
  }
  document.getElementById('demo-count').textContent =
    visible === 1 ? 'Showing 1 lecture demo.' : `Showing ${visible} lecture demos.`;
});
filters.hidden = false;
