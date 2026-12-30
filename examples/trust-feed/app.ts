import { loadFeed } from './model';

const feed = document.querySelector('#feed')!;
const outage = document.querySelector<HTMLInputElement>('#outage')!;
const explanation = document.querySelector('#explanation')!;
const output = document.querySelector('pre')!;
let request = 0;

function element(tag: string, label: string) {
  const node = document.createElement(tag);
  node.textContent = label;
  return node;
}

async function render() {
  const current = ++request;
  const depth = document.querySelector<HTMLInputElement>('input[name=depth]:checked')!.value === '1' ? 1 : 2;
  document.body.classList.toggle('limited', depth === 1 && !outage.checked);
  try {
    const rows = await loadFeed(depth, outage.checked);
    if (current !== request) return;
    feed.replaceChildren();
    for (const { name, result, text } of rows) {
      if (result.status === 'unreached') continue;
      const article = document.createElement('article');
      const distance = result.status === 'found'
        ? result.hops === 1 ? '1 hop' : result.hops + ' hops'
        : 'Unavailable';
      const heading = element('h3', name);
      heading.append(element('span', distance));
      article.append(element('b', name[0]), heading, element('p', text));
      feed.append(article);
    }
    explanation.textContent = outage.checked
      ? 'Distance is unknown. This feed keeps both notes visible until the graph is available again.'
      : depth === 1
        ? 'Carol is out of range. Search two hops to reach her through Bob.'
        : 'Bob is a direct follow. Carol is two hops away through Bob.';
    output.textContent = JSON.stringify(rows.map(row => row.result), null, 2);
  } catch {
    if (current !== request) return;
    feed.replaceChildren();
    output.textContent = '';
    explanation.textContent = 'Could not load the sample graph. Reload this page to try again.';
  }
}
document.addEventListener('change', render);
void render();
