import "./style.css";
const els = {
    input: document.getElementById('inputHtml'),
    output: document.getElementById('outputContent'),
    tabs: document.getElementById('tabs'),
    inputStats: document.getElementById('inputStats'),
    statusBar: document.getElementById('statusBar'),
    processBtn: document.getElementById('processBtn'),
    sampleBtn: document.getElementById('sampleBtn'),
    clearBtn: document.getElementById('clearBtn'),
    downloadBtn: document.getElementById('downloadBtn'),
    copyBtn: document.getElementById('copyBtn')
};

let generatedFiles = new Map();
let activeFile = null;
let parseErrors = 0;

function tokenize(content, kind) {
    const tokens = [];
    const openRe = kind === 'css'
        ? /\/\*\s*@file:\s*([^\s*]+)\s*\*\//g
        : /\/\/[ \t]*@file:[ \t]*([^\n]+)/g;
    const closeRe = kind === 'css'
        ? /\/\*\s*@end\s*\*\//g
        : /^[ \t]*\/\/[ \t]*@end[ \t]*$/gm;

    let m;
    while ((m = openRe.exec(content)) !== null) {
        const raw = m[1].trim();
        tokens.push({
            type: 'open',
            path: raw.replace(/\s*\[entry\]\s*$/, '').trim(),
            entry: /\[entry\]/.test(raw),
            start: m.index,
            end: openRe.lastIndex
        });
    }
    while ((m = closeRe.exec(content)) !== null) {
        tokens.push({ type: 'close', start: m.index, end: closeRe.lastIndex });
    }
    tokens.sort((a, b) => a.start - b.start);
    return tokens;
}

function extractBlocks(content, kind) {
    const tokens = tokenize(content, kind);
    const blocks = [];
    let pending = null;

    for (const t of tokens) {
        if (t.type === 'open') {
            if (pending) {
                parseErrors++;
            }
            pending = t;
        } else if (t.type === 'close') {
            if (pending) {
                blocks.push({ path: pending.path, entry: pending.entry, code: content.slice(pending.end, t.start) });
                pending = null;
            }
        }
    }
    if (pending) {
        parseErrors++;
    }
    return blocks;
}

function processJSDirectives(code) {
    const lines = code.split('\n');
    const result = [];
    let nextExport = false;

    for (const line of lines) {
        const trimmed = line.trim();

        if (trimmed.startsWith('// @import ')) {
            result.push(line.replace(/^(\s*)\/\/\s*@import\s+/, '$1import '));
            nextExport = false;
            continue;
        }

        if (trimmed === '// @export') {
            nextExport = true;
            continue;
        }

        if (nextExport && trimmed.length > 0) {
            result.push(line.replace(/^(\s*)/, '$1export '));
            nextExport = false;
            continue;
        }

        result.push(line);
    }

    return result.join('\n');
}

function firstMeaningfulLine(content) {
    return (content.split('\n').find(l => l.trim()) || '').trim();
}

function process() {
    parseErrors = 0;
    const doc = new DOMParser().parseFromString(els.input.value, 'text/html');
    generatedFiles = new Map();

    doc.querySelectorAll('style').forEach(style => {
        const content = style.textContent;

        if (firstMeaningfulLine(content) === '/* @ignore */') {
            style.textContent = content.replace(/^\s*\/\*\s*@ignore\s*\*\/\s*\n?/, '');
            return;
        }

        const blocks = extractBlocks(content, 'css');
        if (!blocks.length) return;

        blocks.forEach(b => {
            generatedFiles.set(b.path, b.code.trim());
            const link = doc.createElement('link');
            link.rel = 'stylesheet';
            link.href = './' + b.path;
            doc.head.appendChild(link);
        });
        style.remove();
    });

    doc.querySelectorAll('script').forEach(script => {
        if (script.src) return;
        const content = script.textContent;

        if (firstMeaningfulLine(content) === '// @ignore') {
            script.textContent = content.replace(/^\s*\/\/\s*@ignore\s*\n?/, '');
            return;
        }

        const blocks = extractBlocks(content, 'js');
        if (!blocks.length) return;

        const entryBlock = blocks.find(b => b.entry);

        blocks.forEach(b => {
            generatedFiles.set(b.path, processJSDirectives(b.code).trim());
        });

        if (entryBlock) {
            const newScript = doc.createElement('script');
            newScript.type = 'module';
            newScript.src = './' + entryBlock.path;
            script.replaceWith(newScript);
        } else {
            script.remove();
        }
    });

    generatedFiles.set('index.html', '<!DOCTYPE html>\n' + doc.documentElement.outerHTML);
    renderTabs();
    updateStatus();
}

function setActiveTab(name) {
    activeFile = name;
    els.tabs.querySelectorAll('button').forEach(b => {
        b.className = tabClass(b.dataset.file === name);
    });
    els.output.value = generatedFiles.get(name) || '';
}

function renderTabs() {
    els.tabs.innerHTML = '';
    const names = ['index.html', ...Array.from(generatedFiles.keys()).filter(n => n !== 'index.html')];
    names.forEach(name => {
        const btn = document.createElement('button');
        btn.textContent = name;
        btn.dataset.file = name;
        btn.className = tabClass(name === (activeFile || names[0]));
        btn.addEventListener('click', () => setActiveTab(name));
        els.tabs.appendChild(btn);
    });
    setActiveTab(activeFile && generatedFiles.has(activeFile) ? activeFile : names[0]);
    els.downloadBtn.disabled = !generatedFiles.size || parseErrors > 0;
}

function tabClass(active) {
    return `text-[11px] font-mono px-2.5 py-1 rounded whitespace-nowrap transition-colors ${
        active ? 'bg-blue-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
    }`;
}

function updateStatus() {
    const bytes = new Blob([els.input.value]).size;
    const outBytes = Array.from(generatedFiles.values()).reduce((s, v) => s + new Blob([v]).size, 0);
    els.inputStats.textContent = `${els.input.value.length} симв.`;
    const errPart = parseErrors > 0 ? ` · ERR ${parseErrors}` : '';
    els.statusBar.textContent = `IN ${formatBytes(bytes)} · OUT ${generatedFiles.size} FILES · ${formatBytes(outBytes)}${errPart}`;
}

function formatBytes(n) {
    if (n < 1024) return n + ' B';
    return (n / 1024).toFixed(1) + ' KB';
}

els.processBtn.addEventListener('click', process);

els.sampleBtn.addEventListener('click', () => {
    els.input.value = [
        '<!DOCTYPE html>',
        '<html lang="ru">',
        '<head>',
        '  <meta charset="UTF-8">',
        '  <title>Заметки</title>',
        '',
        '  <style>',
        '    /* @file: css/variables.css */',
        '    :root { --accent: #3b82f6; --bg: #0f172a; }',
        '    /* @end */',
        '',
        '    .global-padding { padding: 1rem; }',
        '',
        '    /* @file: css/app.css */',
        '    body { background: var(--bg); color: #fff; font-family: sans-serif; }',
        '    .btn { background: var(--accent); color: #fff; padding: 8px 16px; border: none; }',
        '    /* @end */',
        '  </style>',
        '',
        '  <style>',
        '    /* @ignore */',
        '    [hidden] { display: none !important; }',
        '  </style>',
        '</head>',
        '<body>',
        '',
        '  <header><h1>Мои заметки</h1></header>',
        '  <button class="btn" id="addBtn">Добавить</button>',
        '  <ul id="list"></ul>',
        '',
        '  <script type="module">',
        '    // @file: js/storage.js',
        '    // @export',
        '    const KEY = \'notes_v1\';',
        '',
        '    // @export',
        '    function saveNote(text) {',
        '      const items = JSON.parse(localStorage.getItem(KEY) || \'[]\');',
        '      items.push(text);',
        '      localStorage.setItem(KEY, JSON.stringify(items));',
        '      return items;',
        '    }',
        '    // @end',
        '',
        '    // @file: js/main.js [entry]',
        '    // @import { saveNote, KEY } from \'./storage.js\'',
        '    const list = document.getElementById(\'list\');',
        '    document.getElementById(\'addBtn\').addEventListener(\'click\', () => {',
        '      const notes = saveNote(`Заметка #${Date.now()}`);',
        '      list.innerHTML = notes.map(n => `<li>${n}</li>`).join(\'\');',
        '      console.log(\'Сохранено в\', KEY);',
        '    });',
        '    // @end',
        '  </script>',
        '',
        '  <script>',
        '    // @ignore',
        '    window.APP_READY = true;',
        '  </script>',
        '',
        '</body>',
        '</html>'
    ].join('\n');
    updateStatus();
    process();
});

els.clearBtn.addEventListener('click', () => {
    els.input.value = '';
    generatedFiles = new Map();
    activeFile = null;
    els.output.value = '';
    els.tabs.innerHTML = '';
    els.downloadBtn.disabled = true;
    updateStatus();
});

els.input.addEventListener('input', updateStatus);

els.copyBtn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(els.output.value);
    els.copyBtn.textContent = 'Готово';
    setTimeout(() => { els.copyBtn.textContent = 'Копировать'; }, 1200);
});

els.downloadBtn.addEventListener('click', async () => {
    const zip = new JSZip();
    generatedFiles.forEach((content, name) => zip.file(name, content));
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'html2modules.zip';
    a.click();
    URL.revokeObjectURL(url);
});