// todos.js — Persistent cyberpunk mission log (todo panel)

const STORAGE_KEY = 'neotab-todos';

let todos = [];

export function initTodos() {
  todos = loadTodos();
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
  const list = document.getElementById('todo-list');
  const count = document.getElementById('todo-count');
  const clearBtn = document.getElementById('todo-clear');
  if (!list) return;

  list.innerHTML = '';

  if (todos.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'todo-empty';
    empty.textContent = 'NO ACTIVE MISSIONS';
    list.appendChild(empty);
  } else {
    for (const todo of todos) {
      const row = document.createElement('div');
      row.className = 'todo-item' + (todo.done ? ' done' : '');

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

      row.appendChild(check);
      row.appendChild(text);
      row.appendChild(del);
      list.appendChild(row);
    }
  }

  // Update footer
  const active = todos.filter(t => !t.done).length;
  const completed = todos.filter(t => t.done).length;
  if (count) count.textContent = `${active} ACTIVE`;
  if (clearBtn) {
    clearBtn.style.display = completed > 0 ? '' : 'none';
    clearBtn.onclick = clearCompleted;
  }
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
