import { initDuckDB, loadStarlinkData, setupSpeedtestView, getSchemas, runSQL, rowCount } from './duckdb.js';
import { questionToSQL } from './llm.js';

const $ = (sel) => document.querySelector(sel);
const apiKeyInput = $('#apikey');
const statusText = $('#status-text');
const messages = $('#messages');
const form = $('#chat-form');
const questionInput = $('#question');
const submitBtn = form.querySelector('button[type="submit"]');

let schemas = null;

apiKeyInput.value = localStorage.getItem('anthropic_api_key') || '';
apiKeyInput.addEventListener('input', () => {
  localStorage.setItem('anthropic_api_key', apiKeyInput.value.trim());
});

document.querySelectorAll('button.example').forEach((btn) => {
  btn.addEventListener('click', () => {
    questionInput.value = btn.textContent;
    form.requestSubmit();
  });
});

async function boot() {
  try {
    setStatus('Loading DuckDB-WASM...');
    await initDuckDB();
    setStatus('Fetching Starlink catalog...');
    await loadStarlinkData();
    setStatus('Registering Ookla speedtest view (S3 parquet)...');
    await setupSpeedtestView();
    schemas = await getSchemas();
    const n = await rowCount();
    setStatus(
      `Ready - ${n.toLocaleString()} Starlink rows local, Ookla Q4 2024 speedtest tiles via S3.`,
      'ready'
    );
    questionInput.disabled = false;
    submitBtn.disabled = false;
    questionInput.focus();
  } catch (err) {
    console.error(err);
    setStatus(`Failed to initialise: ${err.message}`, 'error');
  }
}

function setStatus(text, kind = '') {
  statusText.textContent = text;
  statusText.className = kind;
}

function el(tag, opts = {}, ...children) {
  const node = document.createElement(tag);
  if (opts.className) node.className = opts.className;
  if (opts.text != null) node.textContent = opts.text;
  for (const child of children) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function renderTable({ columns, rows }) {
  if (!rows.length) return el('em', { text: '(no rows)' });

  const table = el('table');
  const thead = el('thead');
  const headRow = el('tr');
  columns.forEach((c) => headRow.appendChild(el('th', { text: c })));
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  rows.slice(0, 50).forEach((r) => {
    const tr = el('tr');
    columns.forEach((c) => {
      const v = r[c];
      const display =
        v === null || v === undefined ? ''
        : v instanceof Date ? v.toISOString().slice(0, 10)
        : String(v);
      tr.appendChild(el('td', { text: display }));
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  const wrapper = el('div');
  wrapper.appendChild(table);
  if (rows.length > 50) {
    wrapper.appendChild(el('p', { className: 'hint', text: `…showing first 50 of ${rows.length} rows` }));
  }
  return wrapper;
}

function appendMessage(role, contentNode) {
  const div = el('div', { className: `msg ${role}` });
  div.appendChild(el('div', {
    className: 'role',
    text: role === 'user' ? 'You' : role === 'error' ? 'Error' : 'Assistant'
  }));
  if (typeof contentNode === 'string') {
    div.appendChild(el('p', { text: contentNode }));
  } else {
    div.appendChild(contentNode);
  }
  messages.appendChild(div);
  div.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return div;
}

function makeSpinnerMessage() {
  const div = el('div', { className: 'msg assistant' });
  div.appendChild(el('div', { className: 'role', text: 'Assistant' }));
  const p = el('p');
  p.appendChild(el('span', { className: 'spinner' }));
  p.appendChild(document.createTextNode(' Thinking...'));
  div.appendChild(p);
  messages.appendChild(div);
  div.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return div;
}

function replaceWithResult(node, sql, result) {
  node.replaceChildren();
  node.appendChild(el('div', { className: 'role', text: 'Assistant' }));
  const pre = el('pre');
  pre.appendChild(el('code', { text: sql }));
  node.appendChild(pre);
  node.appendChild(renderTable(result));
}

function replaceWithError(node, message) {
  node.className = 'msg error';
  node.replaceChildren();
  node.appendChild(el('div', { className: 'role', text: 'Error' }));
  node.appendChild(el('p', { text: message }));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const question = questionInput.value.trim();
  if (!question) return;
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    appendMessage('error', 'Set your Anthropic API key first.');
    return;
  }

  appendMessage('user', question);
  questionInput.value = '';
  submitBtn.disabled = true;

  const placeholder = makeSpinnerMessage();

  try {
    const sql = await questionToSQL({ apiKey, question, schemas });
    const result = await runSQL(sql);
    replaceWithResult(placeholder, sql, result);
  } catch (err) {
    replaceWithError(placeholder, err.message);
  } finally {
    submitBtn.disabled = false;
    questionInput.focus();
  }
});

boot();
