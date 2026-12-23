const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const popup = fs.readFileSync(path.join(__dirname, '..', 'popup.js'), 'utf8');
const report = 'First claim【42†L1】 second claim【43†L2】 third claim【44†L3】';
const citations = {
  1: { title: 'A', url: 'https://a.example/' },
  2: { title: 'B', url: 'https://b.example/' },
  3: { title: 'C', url: 'https://c.example/' },
};

// Exercise the popup click handler without touching the system clipboard.
async function click(markdown, order) {
  const writes = [];
  let clickHandler;
  const elements = {
    copyBtn: { addEventListener: (_, handler) => { clickHandler = handler; } },
    status: {},
    stats: { style: {} },
  };
  vm.runInNewContext(popup, {
    document: {
      addEventListener: (_, handler) => handler(),
      getElementById: id => elements[id],
    },
    navigator: { clipboard: {
      readText: async () => markdown,
      writeText: async text => writes.push(text),
    } },
    chrome: {
      webNavigation: { getAllFrames: async () => [{ frameId: 0 }] },
      tabs: {
        query: async () => [{ id: 1 }],
        sendMessage: async (_, { action }) => action === 'extractCitationOrder'
          ? { order, count: order.length }
          : { citations, count: 3 },
      },
    },
    setTimeout: callback => callback(),
  });
  await clickHandler();
  return { writes, ...elements };
}

for (const order of [['1', '3'], ['1', '2', '2', '3']]) {
  test('leaves clipboard intact for 3 markers and ' + order.length + ' page citations', async () => {
    const { writes, status, copyBtn } = await click(report, order);
    assert.equal(writes.length, 0);
    assert.equal(status.className, 'error');
    assert.match(status.textContent, /citation count/i);
    assert.equal(copyBtn.disabled, false);
  });
}

test('matching counts allow repeated citations', async () => {
  const { writes, status } = await click(report, ['1', '2', '1']);
  assert.equal(status.className, 'success');
  assert.equal(writes.length, 1);
  assert.ok(writes[0].startsWith('First claim[^1] second claim[^2] third claim[^1]'));
  assert.ok(writes[0].includes('[^2]: [B](https://b.example/)'));
});

test('preserves the existing main-body match with a trailing references section', async () => {
  const markdown = 'Intro text. '.repeat(30) + report + '\n**References**\n【42†L1】【43†L2】';
  const { writes, stats } = await click(markdown, ['1', '2', '3']);
  assert.equal(writes.length, 1);
  assert.match(stats.innerHTML, /position-main-body/);
  assert.ok(writes[0].includes('third claim[^3]'));
});
