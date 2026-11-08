/* BINO SIGNAL — pure geospatial helpers. No network or browser dependencies. */
(function (root) {
    'use strict';
    const RAD = Math.PI / 180;
    const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
    const validPoint = (p) => p && p.lat != null && p.lon != null &&
        String(p.lat).trim() !== '' && String(p.lon).trim() !== '' &&
        Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)) &&
        Math.abs(Number(p.lat)) <= 90 && Math.abs(Number(p.lon)) <= 180;

    function distanceMeters(a, b) {
        if (!validPoint(a) || !validPoint(b)) return Infinity;
        const dLat = (Number(b.lat) - Number(a.lat)) * RAD;
        const dLon = (Number(b.lon) - Number(a.lon)) * RAD;
        const m = Math.sin(dLat / 2) ** 2 + Math.cos(Number(a.lat) * RAD) *
            Math.cos(Number(b.lat) * RAD) * Math.sin(dLon / 2) ** 2;
        return 6371000 * 2 * Math.atan2(Math.sqrt(m), Math.sqrt(Math.max(0, 1 - m)));
    }

    // GeoJSON coordinates are [longitude, latitude]. Holes are subtracted.
    function inRing([lon, lat], ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [xi, yi] = ring[i];
            const [xj, yj] = ring[j];
            const intersect = ((yi > lat) !== (yj > lat)) &&
                (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-30) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function inPolygon(point, polygon) {
        if (!Array.isArray(polygon) || !polygon.length || !inRing(point, polygon[0])) return false;
        return !polygon.slice(1).some(ring => inRing(point, ring));
    }

    function inGeoJSON(point, data) {
        if (!Array.isArray(point) || point.length !== 2 || !data) return false;
        if (data.type === 'Feature') return inGeoJSON(point, data.geometry);
        if (data.type === 'FeatureCollection') return data.features.some(f => inGeoJSON(point, f));
        if (data.type === 'Polygon') return inPolygon(point, data.coordinates);
        if (data.type === 'MultiPolygon') return data.coordinates.some(poly => inPolygon(point, poly));
        return false;
    }

    const STATUS = {
        new: 'new', pending: 'new', open: 'new', submitted: 'new', created: 'new',
        in_progress: 'progress', working: 'progress', assigned: 'progress', processing: 'progress',
        progress: 'progress', resolved: 'resolved', done: 'resolved', closed: 'resolved',
        completed: 'resolved', fixed: 'resolved'
    };

    function normalizeIssue(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const rawLat = raw.lat ?? raw.latitude ?? raw.location?.lat;
        const rawLon = raw.lon ?? raw.lng ?? raw.longitude ?? raw.location?.lon ?? raw.location?.lng;
        if (rawLat == null || rawLon == null) return null;
        const lat = Number(rawLat), lon = Number(rawLon);
        if (!validPoint({ lat, lon })) return null;
        const confirmations = clamp(Number(raw.confirmations ?? raw.confirm_count ?? raw.votes ?? 0) || 0, 0, 1000000);
        const status = STATUS[String(raw.status ?? raw.state ?? 'new').toLowerCase()] ?? 'new';
        const string = (v, max) => String(v ?? '').slice(0, max);
        return {
            id: string(raw.id ?? raw.public_id ?? '', 60),
            lat, lon,
            category: string(raw.category ?? raw.type ?? 'Boshqa', 80),
            status,
            confirmations,
            priority: confirmations >= 10 || raw.priority === 'high' || raw.high_priority === true,
            publicAddress: string(raw.public_address ?? raw.map_address ?? '', 160),
            // No phone, resident names, apartment number or descriptions exposed here.
        };
    }

    function betterFix(next, old) {
        if (!next || !validPoint(next) || !Number.isFinite(next.accuracy) || next.accuracy <= 0) return false;
        const time = Number(next.timestamp) || Date.now();
        if (time > 1e12 && (time > Date.now() + 60000 || Date.now() - time > 120000)) return false;
        if (!old) return true;
        const oldTime = Number(old.timestamp) || 0;
        if (time < oldTime - 1000) return false;
        // A materially newer position can be more useful even with similar accuracy.
        return next.accuracy + 3 < old.accuracy ||
            (time - oldTime > 15000 && next.accuracy < old.accuracy * 1.6) ||
            (distanceMeters(next, old) > Math.max(next.accuracy, old.accuracy) * 1.5 && time > oldTime);
    }

    const api = { validPoint, distanceMeters, inGeoJSON, normalizeIssue, betterFix };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.BinoGeo = api;
})(typeof window !== 'undefined' ? window : globalThis);
