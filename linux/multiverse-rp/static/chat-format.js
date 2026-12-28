// Maintain the Linux copy. Run node tools/check_chat_format.cjs --sync to refresh the Windows copy.
function createMultiverseChatFormat({compactParagraphs}) {
    function parseRichText(text) {
        const parts = [];
        let currentText = "";
        let i = 0;
        while (i < text.length) {
            if (text[i] === '*' && text[i+1] === '*') {
                if (currentText) parts.push({ type: 'text', content: currentText });
                currentText = "";
                let j = i + 2;
                while (j < text.length && !(text[j] === '*' && text[j+1] === '*')) j++;
                parts.push({ type: 'bold', content: text.substring(i + 2, j) });
                i = j + 2;
            } else if (text[i] === '*') {
                if (currentText) parts.push({ type: 'text', content: currentText });
                currentText = "";
                let j = i + 1;
                while (j < text.length && text[j] !== '*') j++;
                parts.push({ type: 'italic', content: text.substring(i + 1, j) });
                i = j + 1;
            } else if (text[i] === '-' && (i === 0 || text[i-1] === '\n')) {
                if (currentText) parts.push({ type: 'text', content: currentText });
                currentText = "";
                let j = i + 1;
                while (j < text.length && text[j] !== '\n') j++;
                parts.push({ type: 'list', content: text.substring(i + 1, j) });
                i = j;
            } else {
                currentText += text[i];
                i++;
            }
        }
        if (currentText) parts.push({ type: 'text', content: currentText });
        return parts;
    }

    function applyRichText(element, text) {
        // Style each source line without modifying dialogue, whitespace, or saved transcript.
        // Markdown is still interpreted by the existing rich-text parser.
        element.replaceChildren();
        // Render blank paragraph separators as a small visual gap instead of
        // preserving a full-height empty line. The saved story text is untouched.
        const source = String(text ?? '');
        const lines = (compactParagraphs ? source.replace(/\r\n?/g, '\n') : source).split('\n');
        let previousWasBlank = false;
        const speakerLine = /^\s*(?:\*\*)?[\p{L}][\p{L}\p{M} .'-]{0,36}:(?:\*\*)?\s*/u;
        const textingLine = /^\s*(?:\*\*)?(?:sent|received|text|sms|message)(?:\*\*)?:\s*/i;
        let openQuote = null; // spans multiple lines within one assistant message
        lines.forEach((line, index) => {
            if (compactParagraphs && !line.trim()) {
                if (!previousWasBlank && index > 0 && index < lines.length - 1) {
                    const gap = document.createElement('span');
                    gap.className = 'rp-paragraph-gap';
                    gap.style.cssText = 'display:block;height:0.55em;line-height:0';
                    element.appendChild(gap);
                }
                previousWasBlank = true;
                return;
            }
            if (index && !previousWasBlank) element.appendChild(document.createTextNode('\n'));
            previousWasBlank = false;
            const wrapper = document.createElement('span');
            wrapper.className = textingLine.test(line) ? 'rp-texting' :
                speakerLine.test(line) ? 'rp-dialogue' : 'rp-narration';
            // Inline spoken words are visually distinct even when surrounded by italic narration.
            // Do not change the underlying story text or saved messages.
            const appendFormatted = (target, fragment) => {
                for (const part of parseRichText(fragment)) {
                    const span = document.createElement('span');
                    if (part.type === 'bold') span.className = 'rich-bold';
                    else if (part.type === 'italic') span.className = 'rich-italic';
                    else if (part.type === 'list') span.className = 'rich-list-item';
                    span.textContent = part.content;
                    target.appendChild(span);
                }
            };
            // A quote may continue across lines (e.g. a character's sung lyrics).
            // Keep its typography until the matching closing quote, without changing the saved text.
            let position = 0;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                const isOpen = !openQuote && (ch === '"' || ch === '“');
                const isClose = openQuote && ((openQuote === '"' && ch === '"') ||
                    (openQuote === '“' && ch === '”'));
                if (!isOpen && !isClose) continue;
                if (i > position) {
                    const chunk = document.createElement('span');
                    if (openQuote) chunk.className = 'rp-spoken';
                    appendFormatted(chunk, line.slice(position, i));
                    wrapper.appendChild(chunk);
                }
                const marker = document.createElement('span');
                marker.className = 'rp-spoken';
                marker.textContent = ch;
                wrapper.appendChild(marker);
                openQuote = isOpen ? ch : null;
                position = i + 1;
            }
            if (position < line.length) {
                const chunk = document.createElement('span');
                if (openQuote) chunk.className = 'rp-spoken';
                appendFormatted(chunk, line.slice(position));
                wrapper.appendChild(chunk);
            }
            element.appendChild(wrapper);
        });
    }

    function messageClipboardHtml(text, role) {
        const body = document.createElement('div');
        applyRichText(body, text);
        for (const node of Array.from(body.childNodes)) {
            if (node.nodeType === Node.TEXT_NODE) node.replaceWith(document.createElement('br'));
            else if (node.matches('.rp-paragraph-gap')) {
                node.replaceWith(document.createElement('br'), document.createElement('br'));
            }
        }
        const formats = [
            ['.rich-bold, .rp-spoken', 'strong'],
            ['.rich-italic', 'em']
        ];
        if (role === 'assistant') formats.push(['.rp-narration', 'em']);
        for (const [selector, tag] of formats) {
            for (const span of body.querySelectorAll(selector)) {
                const formatted = document.createElement(tag);
                if (span.matches('.rp-spoken')) formatted.style.fontStyle = 'normal';
                formatted.append(...span.childNodes);
                span.replaceWith(formatted);
            }
        }
        for (const item of body.querySelectorAll('.rich-list-item')) {
            item.replaceWith(document.createTextNode('• ' + item.textContent.trimStart()));
        }
        return body.innerHTML;
    }

    async function copyMessage(button, plain, role) {
        const html = messageClipboardHtml(plain, role);
        let copied = false;
        if (navigator.clipboard?.write && window.ClipboardItem) {
            try {
                await navigator.clipboard.write([new ClipboardItem({
                    'text/plain': new Blob([plain], {type: 'text/plain'}),
                    'text/html': new Blob([html], {type: 'text/html'})
                })]);
                copied = true;
            } catch {
                // Try the synchronous copy event when the browser rejects an async write.
            }
        }
        if (!copied) {
            // ClipboardItem is unavailable on the private server's HTTP LAN address.
            const onCopy = event => {
                if (!event.clipboardData) return;
                event.clipboardData.setData('text/plain', plain);
                event.clipboardData.setData('text/html', html);
                event.preventDefault();
                copied = true;
            };
            document.addEventListener('copy', onCopy, {once: true});
            try {
                document.execCommand('copy');
            } catch {
                // The button reports when the browser blocks both copy methods.
            } finally {
                document.removeEventListener('copy', onCopy);
            }
        }
        const label = copied ? 'Copied' : 'Copy failed';
        button.textContent = label;
        button.setAttribute('aria-label', copied ? 'Message copied' : 'Could not copy message');
        clearTimeout(button.copyFeedbackTimer);
        button.copyFeedbackTimer = setTimeout(() => {
            button.textContent = 'Copy';
            button.setAttribute('aria-label', 'Copy message');
        }, 1800);
    }

    return {applyRichText, copyMessage};
}
