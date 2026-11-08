/* Inject a map/GPS button beside a BINO SIGNAL address input.
   The map returns in the same tab; only this tab's sessionStorage carries coordinates.
   Existing form submission, validation and application authentication are unchanged. */
(() => {
    'use strict';
    const scriptURL = document.currentScript?.src || '';
    const mapURL = scriptURL.replace(/\/assets\/integration\.js(?:\?.*)?$/, '/map.html');
    const KEY = 'binosignal:locationselected:v43';
    const ADDRESS_SELECTORS = [
        'input[name="address"]', 'textarea[name="address"]',
        'input[name="manzil"]', 'textarea[name="manzil"]',
        '#addressInput', '#reportAddress', '#issueAddress', '#locationAddress',
        'input[id="address"]', 'textarea[id="address"]'
    ];
    let applied = false;
    function field() {
        for (const selector of ADDRESS_SELECTORS) {
            const input = document.querySelector(selector);
            if (input && !input.readOnly && !input.disabled) return input;
        }
        return null;
    }
    function hidden(form, names, fallback, value) {
        let input = names.map(name => form.querySelector('input[name="'+name+'"]')).find(Boolean);
        if (!input) {
            input = document.createElement('input');
            input.type = 'hidden'; input.name = fallback; form.appendChild(input);
        }
        input.value = String(value);
        input.dispatchEvent(new Event('input', {bubbles:true}));
        input.dispatchEvent(new Event('change', {bubbles:true}));
    }
    function refresh() {
        const address = field();
        if (!address) return;
        if (!address.dataset.binoMapButton) {
            address.dataset.binoMapButton = '1';
            const link = document.createElement('a');
            link.textContent = '📍 Xarita / GPS';
            link.href = mapURL + '?return=' + encodeURIComponent(location.pathname+location.search+location.hash);
            link.style.cssText = 'display:inline-block;margin:8px 0;padding:10px 15px;border-radius:9px;'+
                'background:#d8ae65;color:#18202b;text-decoration:none;font:600 13px system-ui;';
            link.setAttribute('aria-label','Xaritadan manzilni tanlash');
            address.insertAdjacentElement('afterend', link);
        }
        if (applied) return;
        let payload;
        try { payload=JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (_) { return; }
        if (!payload || typeof payload.address !== 'string' || !Number.isFinite(payload.lat) || !Number.isFinite(payload.lon)) return;
        if (!Number.isFinite(payload.selectedAt) || Date.now() - payload.selectedAt > 10*60*1000 || Date.now() < payload.selectedAt) {
            try { sessionStorage.removeItem(KEY); } catch (_) { /* storage denied */ }
            return;
        }
        address.value = payload.address;
        address.dispatchEvent(new Event('input',{bubbles:true}));
        address.dispatchEvent(new Event('change',{bubbles:true}));
        if (address.form) {
            hidden(address.form,['lat','latitude'],'lat',payload.lat);
            hidden(address.form,['lon','lng','longitude'],'lon',payload.lon);
            hidden(address.form,['gps_accuracy_m'],'gps_accuracy_m',payload.gpsAccuracyM ?? '');
            hidden(address.form,['boundary_verified'],'boundary_verified',payload.cityBoundaryVerified ? '1':'0');
        }
        try { sessionStorage.removeItem(KEY); } catch (_) { /* no storage */ }
        applied = true;
    }
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(document.body,{subtree:true,childList:true});
    window.addEventListener('binosignal:locationselected',refresh);
})();
