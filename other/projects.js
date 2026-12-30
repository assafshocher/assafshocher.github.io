const page = document.querySelector('.other-page');
const categories = page.querySelector('.categories');
const sections = [...page.querySelectorAll('.project-section')];
const compact = matchMedia('(max-width: 740px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const target = link => document.getElementById(link.hash.slice(1));
const current = list => list.querySelector('[aria-selected="true"]');
const available = list => [...list.querySelectorAll('a:not([hidden])')];

function selectTab(list, tab) {
  // A category can be open before an item is selected. Keep its list reachable.
  const focusable = tab || list.querySelector('a:not([hidden])');
  for (const link of list.children) {
    link.setAttribute('aria-selected', link === tab);
    link.tabIndex = link === focusable ? 0 : -1;
    target(link).hidden = link !== tab;
  }
}

function setupTabs(list) {
  list.setAttribute('role', 'tablist');
  for (const link of list.children) {
    link.setAttribute('role', 'tab');
    link.setAttribute('aria-controls', target(link).id);
    target(link).setAttribute('role', 'tabpanel');
    target(link).setAttribute('aria-labelledby', link.id);
  }
  list.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    choose(link);
  });
  list.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const tabs = available(list);
    const index = tabs.indexOf(event.target);
    const vertical = list.getAttribute('aria-orientation') === 'vertical';
    let next;
    if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs.at(-1);
    else if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) next = tabs.at(index - 1);
    else if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) next = tabs[(index + 1) % tabs.length];
    else if (event.key === ' ') next = event.target;
    else return;
    event.preventDefault();
    choose(next);
    next.focus({preventScroll: compact.matches});
  });
}

// Keep the selected icon in view without moving the page to an anchor.
function reveal(choice, animate) {
  const list = choice.parentElement;
  if (list.scrollWidth > list.clientWidth) {
    const left = choice.offsetLeft - (list.clientWidth - choice.offsetWidth) / 2;
    list.scrollTo({left, behavior: animate && !reducedMotion.matches ? 'smooth' : 'instant'});
  }
}

function choose(link, updateURL = true) {
  const category = link.parentElement === categories
    ? link : document.getElementById('category-' + link.closest('section').id);
  const section = target(category);
  const list = section.querySelector('.project-list');
  const choice = link === category ? null : link;
  const filter = section.querySelector('select');
  if (filter && (section.hidden || choice?.hidden)) {
    filter.value = '';
    for (const item of list.children) item.hidden = false;
  }

  const article = choice && target(choice);
  for (const video of page.querySelectorAll('video')) {
    if (!article?.contains(video)) video.pause();
  }
  const previous = current(list);
  if (choice && previous && previous !== choice && updateURL && !section.hidden && !previous.hidden) {
    choice.style.setProperty('--from-x', (previous.offsetLeft - choice.offsetLeft) + 'px');
    choice.style.setProperty('--from-y', (previous.offsetTop - choice.offsetTop) + 'px');
  } else if (choice) {
    choice.style.removeProperty('--from-x');
    choice.style.removeProperty('--from-y');
  }

  selectTab(categories, category);
  selectTab(list, choice);
  const items = available(list);
  const prompt = section.querySelector('.project-prompt');
  const pager = section.querySelector('.project-pager');
  prompt.hidden = Boolean(choice);
  pager.hidden = !choice || items.length < 2;
  if (choice) {
    reveal(choice, updateURL);
    pager.querySelector('span').textContent = (items.indexOf(choice) + 1) + ' / ' + items.length;
  } else {
    list.scrollLeft = 0;
  }
  page.querySelector('#project-status').textContent = (article?.querySelector('h2') || prompt).textContent.trim();
  if (updateURL && location.hash !== link.hash) {
    history.replaceState(null, '', link.hash);
  }
}

function showFromHash() {
  const link = [...page.querySelectorAll('[role="tab"]')].find(tab => tab.hash === location.hash);
  // Keep a featured project on the landing page, but honor category-only links.
  choose(link || page.querySelector('.project-choice'), false);
}

function orientLists() {
  for (const section of sections) {
    const list = section.querySelector('.project-list');
    list.setAttribute('aria-orientation', compact.matches ? 'horizontal' : 'vertical');
    if (!section.hidden && current(list)) reveal(current(list), false);
  }
}

setupTabs(categories);
for (const section of sections) {
  const list = section.querySelector('.project-list');
  setupTabs(list);
  selectTab(list, null);
  const stage = section.querySelector('.project-stage');
  function step(direction) {
    const choices = available(list);
    const index = choices.indexOf(current(list)) + direction;
    choose(choices.at(index % choices.length));
  }
  stage.querySelector('.project-pager').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) step(Number(button.dataset.step));
  });

  // Let native video controls, pinch zoom and vertical page scrolling win.
  let start;
  stage.addEventListener('touchstart', event => {
    start = event.touches.length === 1 && event.target.closest('.project-media')
      && !event.target.closest('video') ? event.touches[0] : null;
  }, {passive: true});
  stage.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 2)) step(dx < 0 ? 1 : -1);
  }, {passive: true});
  const filter = section.querySelector('select');
  if (filter) {
    filter.hidden = false;
    filter.addEventListener('change', () => {
      for (const choice of list.children) {
        choice.hidden = filter.value !== '' && choice.dataset.topic !== filter.value;
      }
      const selected = current(list);
      choose(selected && !selected.hidden ? selected : current(categories));
    });
  }
}
page.classList.add('interactive');
showFromHash();
orientLists();
compact.addEventListener('change', orientLists);
window.addEventListener('hashchange', showFromHash);

for (const trigger of page.querySelectorAll('.play-film')) {
  const video = trigger.previousElementSibling;
  video.controls = false;
  trigger.hidden = false;
  trigger.addEventListener('click', () => {
    trigger.hidden = true;
    video.controls = true;
    video.focus({preventScroll: true});
    video.play().catch(() => {
      // Interrupted playback can be resumed with the native controls.
      if (video.error) trigger.hidden = false;
    });
  });
  video.addEventListener('ended', () => {
    video.controls = false;
    trigger.hidden = false;
  });
}

const viewer = page.querySelector('.image-viewer');
const fullImage = viewer.querySelector('img');
page.querySelectorAll('.enlarge').forEach(link => {
  link.addEventListener('click', event => {
    if (!viewer.showModal || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    fullImage.src = link.href;
    fullImage.alt = link.querySelector('img').alt;
    viewer.showModal();
  });
});
viewer.addEventListener('click', () => viewer.close());
