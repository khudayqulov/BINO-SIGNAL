/* BINO SIGNAL v71: presentation-only house / microdistrict label.
   Never replace issue.code in APIs, tracking, notifications or the database.
   No network geocoding, and no guessed house number from coordinates. */
(function (root) {
    'use strict';
    const part = '[0-9]{1,4}[A-Za-zА-Яа-яЁё]?';
    const flags = 'iu';
    const districtTerm = '(?:mikro\\s*rayon|mikrorayon|mikro\\s*tuman|mikrotuman|м[иі]крорайон|мкр\\.?|mkr\\.?|mavze|массив)';
    const houseTerm = '(?:uy|dom|дом|bino|д\\.|house)';
    const safe = value => typeof value === 'string' ? value.trim().slice(0, 260) : '';
    const ruNow = () => typeof document !== 'undefined' && document.documentElement.lang === 'ru';
    function label(issue, opts = {}) {
        const ru = opts.lang ? opts.lang === 'ru' : ruNow();
        const districtWord = ru ? 'микрорайон' : 'mikrorayon';
        const houseWord = ru ? 'дом' : 'uy';
        const source = safe(issue && issue.address);
        const building = issue && issue.building && typeof issue.building === 'object' ? issue.building : null;
        let district = null;
        let house = null;
        let districtStyle = '';
        let detailSource = source;

        // Prefer a linked building's official data if it exists.
        if (building) {
            detailSource = [safe(building.street), safe(building.name), safe(building.number)]
                .filter(Boolean).join(', ') || source;
        }
        const text = detailSource.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
        const dm = text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${part})\\s*[- ]*(${districtTerm})(?![\\p{L}\\p{N}])`, flags)) ||
                   text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${districtTerm})\\s*(?:№|N|no\\.?|number|#)?\\s*(${part})(?![\\p{L}\\p{N}])`, flags));
        if (dm) {
            district = /^\d/.test(dm[1]) ? dm[1] : dm[2];
            if (/mavze|массив/i.test(dm[0])) districtStyle = ru ? 'массив' : 'mavze';
        }
        // A clearly labeled house number is safe to show; preserve letter suffixes.
        const hm = text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${part})\\s*[- ]*(${houseTerm})(?![\\p{L}\\p{N}])`, flags)) ||
                   text.match(new RegExp(`(?<![\\p{L}\\p{N}])(${houseTerm})\\s*(?:№|#)?\\s*(${part})(?![\\p{L}\\p{N}])`, flags));
        if (hm) house = /^\d/.test(hm[1]) ? hm[1] : hm[2];

        // With an explicit microdistrict, a comma-separated bare number is a house.
        if (!house && district) {
            const pieces = text.split(/[,;]/).map(s => s.trim());
            const numeric = pieces.find(x => new RegExp(`^${part}$`, flags).test(x) && x !== district);
            if (numeric) house = numeric;
        }
        // Local shorthand: "5-6" in an address field means 5th microdistrict / 6th house.
        // Only interpret when the entire input is exactly two integer components.
        if (!house && !district && /^\d{1,2}\s*-\s*\d{1,3}$/.test(text)) {
            [district, house] = text.split('-').map(x => x.trim());
        }
        if (building && !house && safe(building.number) && /^[\dA-Za-zА-Яа-яЁё/-]{1,12}$/.test(safe(building.number))) {
            house = safe(building.number);
        }
        const parts = [];
        if (district) parts.push(`${district}-${districtStyle || districtWord}`);
        if (house) parts.push(`${house}-${houseWord}`);
        if (parts.length) {
            if (district && !house && source && source !== text && source.length < 70) return parts[0] + ' · ' + source;
            if (!district && house && /zarafshon|зарафшан/i.test(text)) parts.push(ru ? 'Зарафшан' : 'Zarafshon');
            return parts.join(', ');
        }
        // Address is user-entered free text; never fabricate a location from a random code.
        if (source) return source;
        return ru ? 'Адрес не указан' : 'Manzil ko‘rsatilmagan';
    }
    root.BinoIssueLocation = Object.freeze({label});
})(typeof window !== 'undefined' ? window : globalThis);
