/* Suggestions never send coordinates or address details. */
(() => {
    'use strict';
    const form = document.getElementById('report-form');
    const host = document.getElementById('smart63-similar');
    const list = document.getElementById('smart63-similar-list');
    let timer, pending;
    function reset() {
        clearTimeout(timer);
        pending?.abort();
        host.hidden = true;
        list.replaceChildren();
    }
    async function suggest() {
        const category = form.elements.category.value;
        const title = form.elements.title.value.trim();
        if (!S.publicSuggestions || !category || title.length < 5) return;
        const request = pending = new AbortController();
        try {
            const data = await req('/similar-issues', {method:'POST', signal:request.signal,
                body:JSON.stringify({category, title}), cache:'no-store'});
            if (request.signal.aborted) return;
            for (const item of data.similar) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'btn btn-light';
                button.textContent = item.title + ' · ' + item.address + ' · ' + ownerTr('Tasdiqlash','Подтвердить');
                button.addEventListener('click', async () => {
                    button.disabled = true;
                    if (await support(item.id)) button.textContent = ownerTr('Tasdiqlandi','Подтверждено');
                    else button.disabled = false;
                });
                list.append(button);
            }
            host.hidden = !list.childElementCount;
        } catch { /* Suggestions are optional, including when offline. */ }
    }
    form.addEventListener('input', event => {
        if (!['category','title'].includes(event.target.name)) return;
        reset();
        timer = setTimeout(suggest, 700);
    });
    form.addEventListener('reset', reset);
    document.getElementById('report-draft-discard').addEventListener('click',reset);
})();
