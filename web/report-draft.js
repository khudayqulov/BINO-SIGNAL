/* Keep one local report draft per browser, without contact or verification data. */
'use strict';

const reportDraft = (() => {
    const key = 'bino:report-draft:v1';
    const form = document.getElementById('report-form');
    const discard = document.getElementById('report-draft-discard');
    const status = document.getElementById('report-draft-status');
    const names = ['category', 'title', 'description', 'address', 'lat', 'lng', 'building_id'];
    const field = name => form.elements.namedItem(name);
    let pendingCategory = '';
    let savedValue = null;

    function values() {
        return Object.fromEntries(names.map(name => [
            name, field(name).value || (name === 'category' ? pendingCategory : ''),
        ]));
    }

    function snapshot() {
        return JSON.stringify(values());
    }

    function save() {
        const draft = values();
        const hasDraft = Object.values(draft).some(Boolean);
        try {
            if (hasDraft) {
                const value = JSON.stringify(draft);
                localStorage.setItem(key, value);
                savedValue = value;
            } else if (localStorage.getItem(key) === savedValue) {
                localStorage.removeItem(key);
                savedValue = null;
            }
            discard.classList.toggle('hidden', !hasDraft);
            status.textContent = '';
        } catch {
            status.textContent = ownerTr('Brauzer qoralamani saqlay olmadi.', 'Браузер не смог сохранить черновик.');
        }
    }

    function restore() {
        let draft;
        try {
            savedValue = localStorage.getItem(key);
            draft = JSON.parse(savedValue);
        } catch { return; }
        if (!draft || typeof draft !== 'object') return;

        for (const name of ['title', 'description', 'address']) {
            if (typeof draft[name] === 'string') field(name).value = draft[name].slice(0, field(name).maxLength);
        }
        if (typeof draft.category === 'string') pendingCategory = draft.category.slice(0, 80);
        if (draft.lat && draft.lng && zarafshanPilotBounds(Number(draft.lat), Number(draft.lng))) {
            field('lat').value = Number(draft.lat).toFixed(6);
            field('lng').value = Number(draft.lng).toFixed(6);
        }
        if (typeof draft.building_id === 'string' && /^[1-9]\d*$/.test(draft.building_id)) {
            field('building_id').value = draft.building_id;
        }
        if (Object.values(values()).some(Boolean)) {
            discard.classList.remove('hidden');
            status.textContent = ownerTr('Qoralama tiklandi.', 'Черновик восстановлен.');
        }
    }

    function restoreCategory() {
        if (!pendingCategory) return;
        const category = field('category');
        if ([...category.options].some(option => option.value === pendingCategory)) category.value = pendingCategory;
        pendingCategory = '';
    }

    function clearIfUnchanged(value) {
        if (snapshot() !== value) return false;
        try {
            if (localStorage.getItem(key) === savedValue) localStorage.removeItem(key);
            savedValue = null;
        } catch {
            // A storage error should never prevent a report from being submitted.
        }
        discard.classList.add('hidden');
        status.textContent = '';
        return true;
    }

    form.addEventListener('input', event => {
        if (!names.includes(event.target.name)) return;
        if (event.target.name === 'category') pendingCategory = '';
        save();
    });
    discard.addEventListener('click', () => {
        clearIfUnchanged(snapshot());
        pendingCategory = '';
        for (const name of ['category', 'title', 'description', 'address']) field(name).value = '';
        clearReportLocation();
        clearPhoto();
        field('category').focus();
        status.textContent = ownerTr('Qoralama o‘chirildi.', 'Черновик удалён.');
    });

    return {snapshot, save, restore, restoreCategory, clearIfUnchanged};
})();
