// Markdown to safe Pango markup and readable blocks for the desktop panel.
export function escapeMarkup(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Native formatting for common TeX expressions; unknown commands remain readable.
export function mathMarkup(source) {
    const symbols = {alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε',
        theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', phi: 'φ',
        omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Sigma: 'Σ', Omega: 'Ω',
        cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤',
        ge: '≥', geq: '≥', neq: '≠', approx: '≈', infty: '∞', sum: '∑', prod: '∏',
        int: '∫', partial: '∂', nabla: '∇', in: '∈', notin: '∉', to: '→',
        rightarrow: '→', Leftarrow: '⇐', Rightarrow: '⇒', forall: '∀', exists: '∃',
        sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', ln: 'ln', lim: 'lim'};
    let index = 0;
    const skipSpaces = () => { while (/\s/.test(source[index] ?? '') && index < source.length) index++; };
    function rawGroup() {
        skipSpaces();
        if (source[index] !== '{') return source[index++] ?? '';
        const start = ++index;
        let nesting = 1;
        while (index < source.length && nesting) {
            if (source[index] === '{') nesting++;
            if (source[index] === '}') nesting--;
            index++;
        }
        return source.slice(start, nesting ? index : index - 1);
    }
    function atom() {
        skipSpaces();
        if (index >= source.length) return '';
        const char = source[index++];
        if (char === '{') return sequence(true);
        if (char !== '\\') return /[a-zA-Z]/.test(char) ? `<i>${char}</i>` : escapeMarkup(char);
        const match = source.slice(index).match(/^[a-zA-Z]+|^./);
        const command = match?.[0] ?? '';
        index += command.length;
        if (command === 'frac' || command === 'dfrac' || command === 'tfrac') {
            const numerator = atom(), denominator = atom();
            return `(${numerator}) ⁄ (${denominator})`;
        }
        if (command === 'sqrt') {
            skipSpaces();
            let degree = '';
            if (source[index] === '[') {
                const end = source.indexOf(']', index + 1);
                if (end !== -1) { degree = `<sup>${escapeMarkup(source.slice(index + 1, end))}</sup>`; index = end + 1; }
            }
            return `${degree}√(${atom()})`;
        }
        if (['text', 'mathrm', 'operatorname'].includes(command)) return escapeMarkup(rawGroup());
        if (['mathbf', 'boldsymbol'].includes(command)) return `<b>${atom()}</b>`;
        if (command === 'mathit') return `<i>${atom()}</i>`;
        if (command === 'left' || command === 'right') return '';
        if (command === ',' || command === ';' || command === ':' || command === 'quad' || command === 'qquad') return ' ';
        if (command === '!') return '';
        if (['{', '}', '$', '%', '_', '&'].includes(command)) return escapeMarkup(command);
        return symbols[command] ?? escapeMarkup('\\' + command);
    }
    function sequence(group = false) {
        let out = '';
        while (index < source.length) {
            const char = source[index];
            if (char === '}' && group) { index++; break; }
            if (char === '^' || char === '_') {
                index++;
                const tag = char === '^' ? 'sup' : 'sub';
                out += `<${tag}>${atom()}</${tag}>`;
            } else if (/\s/.test(char)) {
                out += ' '; index++;
            } else out += atom();
        }
        return out;
    }
    return sequence();
}

export function inlineMarkup(text, links = [], depth = 0) {
    if (depth > 5) return escapeMarkup(text);
    const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|(?<!\w)__([^_]+)__(?!\w)|\*([^*\n]+)\*|(?<!\w)_([^_\n]+)_(?!\w)|~~([^~]+)~~|!?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\$\$([^$]+?)\$\$|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)|\\\((.+?)\\\)/g;
    let output = '', offset = 0;
    for (const match of text.matchAll(pattern)) {
        output += escapeMarkup(text.slice(offset, match.index));
        if (match[1] !== undefined)
            output += `<span font_family="monospace" foreground="#d3bff3">${escapeMarkup(match[1])}</span>`;
        else if (match[2] !== undefined || match[3] !== undefined)
            output += `<b>${inlineMarkup(match[2] ?? match[3], links, depth + 1)}</b>`;
        else if (match[4] !== undefined || match[5] !== undefined)
            output += `<i>${inlineMarkup(match[4] ?? match[5], links, depth + 1)}</i>`;
        else if (match[6] !== undefined)
            output += `<s>${inlineMarkup(match[6], links, depth + 1)}</s>`;
        else if (match[9] !== undefined || match[10] !== undefined || match[11] !== undefined)
            output += mathMarkup(match[9] ?? match[10] ?? match[11]);
        else {
            const [label, url] = [match[7], match[8]];
            if (!match[0].startsWith('!') && !links.some(link => link.url === url && link.label === label))
                links.push({label, url});
            output += `<span foreground="#cabbf7" underline="single">${escapeMarkup(label)}</span>`;
        }
        offset = match.index + match[0].length;
    }
    return output + escapeMarkup(text.slice(offset));
}

function cells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/)
        .map(cell => cell.trim().replace(/\\\|/g, '|'));
}

export function parseMarkdown(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    const special = line => /^\s*(?:#{1,6}\s|```|~~~|>|[-+*]\s|\d+[.)]\s|\$\$|\\\[)/.test(line) || /^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line);
    for (let i = 0; i < lines.length;) {
        const line = lines[i];
        if (!line.trim()) { i++; continue; }
        const fence = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
        if (fence) {
            const body = [];
            const marker = fence[1][0];
            const closing = new RegExp(`^\\s*${marker}{${fence[1].length},}\\s*$`);
            i++;
            while (i < lines.length && !closing.test(lines[i])) body.push(lines[i++]);
            if (i < lines.length) i++;
            blocks.push({type: 'code', text: body.join('\n'), language: fence[2].trim()});
            continue;
        }
        const display = line.match(/^\s*(\$\$|\\\[)(.*)$/);
        if (display) {
            const end = display[1] === '$$' ? '$$' : '\\]';
            const body = [];
            let remainder = display[2];
            i++;
            while (true) {
                const closing = remainder.indexOf(end);
                if (closing !== -1) {
                    body.push(remainder.slice(0, closing));
                    const trailing = remainder.slice(closing + end.length).trim();
                    if (trailing) lines.splice(i, 0, trailing);
                    break;
                }
                body.push(remainder);
                if (i >= lines.length) break;
                remainder = lines[i++];
            }
            blocks.push({type: 'math', text: body.join('\n').trim()});
            continue;
        }
        const heading = line.match(/^\s*(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/);
        if (heading) { blocks.push({type: 'heading', level: heading[1].length, text: heading[2]}); i++; continue; }
        if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { blocks.push({type: 'rule'}); i++; continue; }
        if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
            const rows = [cells(line)];
            i += 2;
            while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
            blocks.push({type: 'table', rows});
            continue;
        }
        const list = line.match(/^(\s*)([-+*]|\d+[.)])\s+(.*)$/);
        if (list) {
            let content = list[3];
            i++;
            while (i < lines.length && /^\s+\S/.test(lines[i]) && !special(lines[i])) content += ' ' + lines[i++].trim();
            blocks.push({type: 'list', indent: Math.min(4, Math.floor(list[1].length / 2)),
                marker: /^\d/.test(list[2]) ? list[2] : '•', text: content});
            continue;
        }
        if (/^\s*>/.test(line)) {
            const quote = [];
            while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
            blocks.push({type: 'quote', text: quote.join('\n')});
            continue;
        }
        const paragraph = [line];
        i++;
        while (i < lines.length && lines[i].trim() && !special(lines[i])) {
            if (i + 1 < lines.length && lines[i].includes('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) break;
            paragraph.push(lines[i++]);
        }
        blocks.push({type: 'paragraph', text: paragraph.join('\n')});
    }
    return blocks;
}
