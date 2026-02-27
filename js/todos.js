// todos.js — Persistent cyberpunk mission log (todo panel)

const STORAGE_KEY = 'neotab-todos';

let todos = [];

// Cached DOM elements
let listEl = null;
let countEl = null;
let clearBtn = null;
let tooltipEl = null;
let tooltipTimeout = null;
let dragSrcIndex = null;

export function initTodos() {
  todos = loadTodos();

  // Cache DOM elements once
  listEl = document.getElementById('todo-list');
  countEl = document.getElementById('todo-count');
  clearBtn = document.getElementById('todo-clear');

  // Set onclick once instead of reassigning every render
  if (clearBtn) clearBtn.onclick = clearCompleted;

  // Create shared tooltip element
  tooltipEl = document.createElement('div');
  tooltipEl.className = 'todo-tooltip';
  document.body.appendChild(tooltipEl);

  // Tooltip hover via delegation
  listEl?.addEventListener('mouseover', (e) => {
    const textEl = e.target.closest('.todo-text');
    if (!textEl) return;
    // Only show if text is actually truncated
    if (textEl.scrollWidth <= textEl.clientWidth) return;
    clearTimeout(tooltipTimeout);
    tooltipEl.textContent = textEl.textContent;
    const rect = textEl.getBoundingClientRect();
    tooltipEl.style.left = `${rect.left}px`;
    tooltipEl.style.top = `${rect.bottom + 6}px`;
    tooltipEl.classList.add('visible');
  });

  listEl?.addEventListener('mouseout', (e) => {
    const textEl = e.target.closest('.todo-text');
    if (!textEl) return;
    tooltipTimeout = setTimeout(() => tooltipEl.classList.remove('visible'), 80);
  });

  render();
}

export function addTodo(text) {
  todos.push({ id: Date.now(), text, done: false });
  saveTodos();
  render();
}

function toggleTodo(id) {
  const t = todos.find(t => t.id === id);
  if (t) t.done = !t.done;
  saveTodos();
  render();
}

function removeTodo(id) {
  todos = todos.filter(t => t.id !== id);
  saveTodos();
  render();
}

function clearCompleted() {
  todos = todos.filter(t => !t.done);
  saveTodos();
  render();
}

function render() {
  if (!listEl) return;

  listEl.innerHTML = '';

  if (todos.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'todo-empty';
    empty.textContent = 'NO ACTIVE MISSIONS';
    listEl.appendChild(empty);
  } else {
    for (let i = 0; i < todos.length; i++) {
      const todo = todos[i];
      const row = document.createElement('div');
      row.className = 'todo-item' + (todo.done ? ' done' : '');
      row.draggable = true;
      row.dataset.index = i;

      // Drag handle
      const grip = document.createElement('span');
      grip.className = 'todo-grip';
      grip.innerHTML = '<svg viewBox="0 0 8 14" width="8" height="14"><circle cx="2" cy="2" r="1" fill="currentColor"/><circle cx="6" cy="2" r="1" fill="currentColor"/><circle cx="2" cy="7" r="1" fill="currentColor"/><circle cx="6" cy="7" r="1" fill="currentColor"/><circle cx="2" cy="12" r="1" fill="currentColor"/><circle cx="6" cy="12" r="1" fill="currentColor"/></svg>';

      const check = document.createElement('button');
      check.className = 'todo-check';
      check.innerHTML = todo.done
        ? '<svg viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 8l3 3 5-6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'
        : '<svg viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
      check.addEventListener('click', () => toggleTodo(todo.id));

      const text = document.createElement('span');
      text.className = 'todo-text';
      text.textContent = todo.text;

      const del = document.createElement('button');
      del.className = 'todo-delete';
      del.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>';
      del.addEventListener('click', () => removeTodo(todo.id));

      // Drag events
      row.addEventListener('dragstart', (e) => {
        dragSrcIndex = i;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => {
        row.classList.remove('dragging');
        dragSrcIndex = null;
        listEl.querySelectorAll('.todo-item').forEach(el => el.classList.remove('drag-over'));
      });
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        // Show drop indicator
        listEl.querySelectorAll('.todo-item').forEach(el => el.classList.remove('drag-over'));
        if (dragSrcIndex !== null && dragSrcIndex !== i) {
          row.classList.add('drag-over');
        }
      });
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragSrcIndex !== null && dragSrcIndex !== i) {
          const moved = todos.splice(dragSrcIndex, 1)[0];
          todos.splice(i, 0, moved);
          saveTodos();
          render();
        }
      });

      row.appendChild(grip);
      row.appendChild(check);
      row.appendChild(text);
      row.appendChild(del);
      listEl.appendChild(row);
    }
  }

  // Update footer
  const active = todos.filter(t => !t.done).length;
  const completed = todos.filter(t => t.done).length;
  if (countEl) countEl.textContent = `${active} ACTIVE`;
  if (clearBtn) clearBtn.style.display = completed > 0 ? '' : 'none';
}

function loadTodos() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveTodos() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
  } catch { /* ignore */ }
}
