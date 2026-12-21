// A small Markdown renderer for documents the scientific site publishes from the repository
// (issues #89, #102: docs/astra-terminal.md on /science/terminal/), so the page and the file cannot drift.
//
// It handles only what those documents use: ATX headings, paragraphs, pipe tables, fenced code
// blocks, ordered and unordered lists with one nested level, and inline code, bold and links.
// Everything else is escaped as text. Links are kept only when they point inside the page (#...)
// or to an https address; no raw HTML from the document reaches the page.

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** GitHub-style heading anchor: "1. Lexical rules" -> "1-lexical-rules". */
export function slugify(text) {
    return String(text).toLowerCase().replace(/`/g, '').replace(/[^a-z0-9 -]/g, '').trim().replace(/ /g, '-');
}

/** Inline Markdown: `code`, **bold**, [text](href). */
export function inline(text) {
    const parts = String(text).split(/(`[^`]*`)/);
    return parts.map((part) => {
        if (/^`[^`]*`$/.test(part)) return '<code>' + escapeHtml(part.slice(1, -1)) + '</code>';
        let html = escapeHtml(part);
        html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
            if (/^#[a-z0-9-]+$/.test(href) || /^https:\/\/[^\s"]+$/.test(href)) {
                const rel = href.startsWith('https:') ? ' rel="noopener"' : '';
                return `<a href="${href}"${rel}>${label}</a>`;
            }
            return label;
        });
        return html;
    }).join('');
}

function splitRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function renderTable(lines) {
    const head = splitRow(lines[0]);
    const rows = lines.slice(2).map(splitRow);
    const th = head.map((c) => `<th scope="col">${inline(c)}</th>`).join('');
    const body = rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('\n      ');
    return `<div class="table-wrap"><table>\n    <thead><tr>${th}</tr></thead>\n    <tbody>\n      ${body}\n    </tbody>\n  </table></div>`;
}

const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;

function renderList(lines) {
    // Items at indent 0, each possibly followed by more-indented items (one nested level) and
    // indented continuation text.
    const ordered = /^\d+\./.test(lines[0].trim());
    const items = [];
    for (const line of lines) {
        const m = line.match(LIST_ITEM);
        if (m && m[1].length === 0) items.push({ text: m[3], children: [] });
        else if (m) items[items.length - 1].children.push(m[3]);
        else if (items.length) {
            const last = items[items.length - 1];
            if (last.children.length) last.children[last.children.length - 1] += ' ' + line.trim();
            else last.text += ' ' + line.trim();
        }
    }
    const tag = ordered ? 'ol' : 'ul';
    const li = items.map((it) => {
        const nested = it.children.length ? '<ul>' + it.children.map((c) => `<li>${inline(c)}</li>`).join('') + '</ul>' : '';
        return `<li>${inline(it.text)}${nested}</li>`;
    }).join('\n    ');
    return `<${tag}>\n    ${li}\n  </${tag}>`;
}

/**
 * Render Markdown to HTML. options.headingOffset shifts heading levels (1 -> h2 with offset 1).
 */
export function renderMarkdown(source, options = {}) {
    const offset = options.headingOffset || 0;
    const lines = String(source).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        if (line.trim() === '') { i++; continue; }
        const fence = line.match(/^```(\w*)\s*$/);
        if (fence) {
            const code = [];
            i++;
            while (i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i++]);
            i++;
            const cls = fence[1] ? ` class="language-${fence[1]}"` : '';
            out.push(`<pre><code${cls}>${escapeHtml(code.join('\n'))}</code></pre>`);
            continue;
        }
        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
            const level = Math.min(6, heading[1].length + offset);
            out.push(`<h${level} id="${slugify(heading[2])}">${inline(heading[2])}</h${level}>`);
            i++;
            continue;
        }
        if (/^\|/.test(line.trim())) {
            const block = [];
            while (i < lines.length && /^\|/.test(lines[i].trim())) block.push(lines[i++]);
            out.push(renderTable(block));
            continue;
        }
        if (LIST_ITEM.test(line) && !/^\s/.test(line)) {
            const block = [];
            while (i < lines.length && lines[i].trim() !== '' && (LIST_ITEM.test(lines[i]) || /^\s+\S/.test(lines[i]))) block.push(lines[i++]);
            out.push(renderList(block));
            continue;
        }
        const para = [];
        while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6}\s|```|\|)/.test(lines[i]) && !(LIST_ITEM.test(lines[i]) && !/^\s/.test(lines[i]))) {
            para.push(lines[i++].trim());
        }
        out.push(`<p>${inline(para.join(' '))}</p>`);
    }
    return out.join('\n');
}

/** The first Markdown pipe table under the first heading that matches `heading`, as rows of cells. */
export function tableUnder(source, heading) {
    const lines = String(source).replace(/\r\n/g, '\n').split('\n');
    const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && heading.test(l.replace(/^#+\s+/, '')));
    if (start < 0) return null;
    let i = start + 1;
    while (i < lines.length && !/^\|/.test(lines[i].trim())) {
        if (/^#{1,6}\s/.test(lines[i])) return null;
        i++;
    }
    const rows = [];
    while (i < lines.length && /^\|/.test(lines[i].trim())) rows.push(splitRow(lines[i++]));
    return rows.slice(2);
}
