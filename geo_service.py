"""BINO SIGNAL map read-only API: cache, rate-limit, and public-data sanitization.
No new user accounts or database migrations. Works with stdlib Python 3.10+.
"""
from __future__ import annotations

import json
import math
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parent
CENTER = (41.568824, 64.202665)  # approximate center, NEVER used as official city boundary
ALLOWED_STATUSES = {
    "new": "new", "open": "new", "pending": "new", "created": "new", "submitted": "new",
    "assigned": "progress", "working": "progress", "progress": "progress", "in_progress": "progress",
    "processing": "progress", "resolved": "resolved", "closed": "resolved", "completed": "resolved",
    "done": "resolved", "fixed": "resolved",
}


def number(value: Any, default=0.0):
    try:
        v = float(value)
        return v if math.isfinite(v) else default
    except (TypeError, ValueError):
        return default


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2-lon1) / 2) ** 2
    return 12742 * math.atan2(math.sqrt(a), math.sqrt(max(0, 1-a)))


def near_center(lat: float, lon: float, limit_km: float = 27) -> bool:
    return distance_km(lat, lon, *CENTER) < limit_km


def valid_polygon(feature: Any) -> bool:
    if not isinstance(feature, dict):
        return False
    if feature.get("type") == "Feature":
        return valid_polygon(feature.get("geometry"))
    if feature.get("type") == "FeatureCollection":
        return any(valid_polygon(x) for x in feature.get("features", []))
    return feature.get("type") in ("Polygon", "MultiPolygon") and isinstance(feature.get("coordinates"), list)


def sanitize_issue(source: dict) -> dict | None:
    """Only fields explicitly meant to be public; no private address, description, phone or person."""
    if not isinstance(source, dict):
        return None
    location = source.get("location") if isinstance(source.get("location"), dict) else {}
    lat = number(source.get("lat", source.get("latitude", location.get("lat"))), None)
    lon = number(source.get("lon", source.get("lng", source.get("longitude", location.get("lon")))), None)
    if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    count = max(0, min(int(number(source.get("confirmations", source.get("confirm_count", 0)))), 1000000))
    status = ALLOWED_STATUSES.get(str(source.get("status", "new")).lower(), "new")
    return {
        "id": str(source.get("id", source.get("public_id", "")))[:60],
        "lat": lat, "lon": lon,
        "category": str(source.get("category", source.get("type", "Boshqa")))[:80],
        "status": status, "confirmations": count,
        "priority": count >= 10 or source.get("high_priority") is True,
        "public_address": str(source.get("public_address", ""))[:160],
    }


class MapError(Exception):
    def __init__(self, message: str, status: int = 503):
        super().__init__(message)
        self.status = status


class GeoService:
    def __init__(self, issues_provider: Callable[[], list[dict]] | None = None):
        self.issues_provider = issues_provider or self._file_issues
        self.cache: dict[str, tuple[float, Any]] = {}
        self.lock = threading.RLock()
        self.last_remote: dict[str, float] = {}
        self.user_agent = os.getenv("BINOSIGNAL_MAP_USER_AGENT", "BinoSignalMap/0.43 (Zarafshon pilot; set BINOSIGNAL_MAP_USER_AGENT)")

    def _file_issues(self) -> list[dict]:
        path = ROOT / "data" / "public_issues.json"
        if not path.exists():
            return []
        try:
            rows = json.loads(path.read_text(encoding="utf-8"))
            return rows if isinstance(rows, list) else []
        except (json.JSONDecodeError, OSError):
            return []

    def cached(self, key: str, ttl: float, producer):
        with self.lock:
            item = self.cache.get(key)
            if item and time.monotonic() - item[0] < ttl:
                return item[1]
        value = producer()
        with self.lock:
            # Prevent unbounded memory usage when arbitrary map searches are sent.
            now=time.monotonic()
            if len(self.cache) >= 256:
                self.cache = {k: v for k, v in self.cache.items() if now - v[0] < 600}
            if len(self.cache) >= 256:
                for old in list(self.cache)[:len(self.cache)-255]:
                    self.cache.pop(old, None)
            self.cache[key] = (now, value)
        return value

    def remote(self, service: str, endpoint: str, params: dict, limit=3_000_000, timeout=15) -> Any:
        # Conservative global per-service throttle across requests in this process.
        with self.lock:
            interval = {"nominatim": 1.1, "photon": 1.2, "overpass": 4.0}.get(service, 1.1)
            wait = max(0, self.last_remote.get(service, 0) + interval - time.monotonic())
            if wait:
                time.sleep(wait)
            self.last_remote[service] = time.monotonic()
        url = endpoint + "?" + urllib.parse.urlencode(params)
        request = urllib.request.Request(url, headers={"User-Agent": self.user_agent, "Accept": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                raw = response.read(limit + 1)
                if len(raw) > limit:
                    raise MapError("Geo response too large", 502)
                return json.loads(raw)
        except (ValueError, urllib.error.URLError, TimeoutError, OSError) as error:
            raise MapError("Geoservice temporarily unavailable", 503) from error

    def boundary(self) -> dict:
        def compute():
            local = ROOT / "data" / "zarafshon_boundary.geojson"
            if local.exists():
                data = json.loads(local.read_text(encoding="utf-8"))
                if valid_polygon(data):
                    return {"geojson": data, "source": "local_verified_geojson"}
            rows = self.remote("nominatim", "https://nominatim.openstreetmap.org/search", {
                "q": "Zarafshon, Navoiy, Uzbekistan", "format": "jsonv2",
                "polygon_geojson": 1, "limit": 6, "addressdetails": 1
            })
            candidates = []
            for row in rows:
                geo = row.get("geojson")
                if not valid_polygon(geo):
                    continue
                name = str(row.get("display_name", "")).lower()
                if not any(x in name for x in ("navoiy", "navoi", "навои")):
                    continue
                if not near_center(number(row.get("lat")), number(row.get("lon")), 35):
                    continue
                if row.get("type") != "administrative" or row.get("category", row.get("class")) != "boundary":
                    # A landuse, place or residential polygon is not a municipality boundary.
                    continue
                candidates.append(geo)
            if not candidates:
                raise MapError("Verified city boundary not available from OpenStreetMap")
            return {"geojson": candidates[0], "source": "OpenStreetMap / Nominatim administrative boundary"}
        return self.cached("boundary", 7*86400, compute)

    def search(self, q: str) -> dict:
        q = q.strip()[:120]
        if len(q) < 3:
            raise MapError("Query too short", 400)
        def compute():
            rows = self.remote("photon", "https://photon.komoot.io/api/", {
                "q": q, "limit": 10, "lat": CENTER[0], "lon": CENTER[1], "lang": "ru"
            })
            results = []
            for item in rows.get("features", []):
                xy = (item.get("geometry") or {}).get("coordinates", [])
                if len(xy) < 2:
                    continue
                lon, lat = number(xy[0], None), number(xy[1], None)
                if lon is None or lat is None or not near_center(lat, lon, 22):
                    continue
                tags = item.get("properties", {})
                label = ", ".join(str(tags.get(k)) for k in ("name", "street", "housenumber", "city") if tags.get(k))
                results.append({"lat": lat, "lon": lon, "name": label or q})
                if len(results) == 6:
                    break
            return {"results": results}
        return self.cached("search:"+q.casefold(), 3600, compute)

    def reverse(self, lat: float, lon: float) -> dict:
        if not near_center(lat, lon, 25):
            raise MapError("Outside project area", 400)
        key = f"reverse:{lat:.5f}:{lon:.5f}"
        def compute():
            row = self.remote("nominatim", "https://nominatim.openstreetmap.org/reverse", {
                "lat": f"{lat:.6f}", "lon": f"{lon:.6f}", "format": "jsonv2", "addressdetails": 1, "zoom": 18
            })
            addr = row.get("address") or {}
            pieces = [addr.get(k) for k in ("road", "pedestrian", "house_number", "suburb") if addr.get(k)]
            full = ", ".join(pieces) or str(row.get("display_name", "")).split(",")[0]
            return {"address": full[:260], "source":"OSM nearest object (approximate)"}
        return self.cached(key, 86400, compute)

    def buildings(self, south: float, west: float, north: float, east: float) -> dict:
        if south >= north or west >= east or north-south > .015 or east-west > .018:
            raise MapError("Viewport too large; zoom in", 400)
        if not near_center((south+north)/2, (west+east)/2, 25):
            raise MapError("Outside project area", 400)
        key = "buildings:" + ":".join(f"{v:.4f}" for v in (south,west,north,east))
        def compute():
            query = (f'[out:json][timeout:20];way["building"]'
                     f'({south:.6f},{west:.6f},{north:.6f},{east:.6f});out geom 220;')
            rows = self.remote("overpass", "https://overpass.kumi.systems/api/interpreter", {"data":query}, timeout=28, limit=5_000_000)
            features = []
            for row in rows.get("elements", []):
                coords = [[p["lon"],p["lat"]] for p in row.get("geometry", []) if "lat" in p and "lon" in p]
                if len(coords) < 4:
                    continue
                if coords[0] != coords[-1]:
                    coords.append(coords[0])
                tags = row.get("tags", {})
                features.append({"type":"Feature", "properties":{
                    "osm_id":row.get("id"), "addr:street":tags.get("addr:street", ""),
                    "addr:housenumber":tags.get("addr:housenumber", ""),
                    "addr:place":tags.get("addr:place", "")},
                    "geometry":{"type":"Polygon", "coordinates":[coords]}})
            return {"type":"FeatureCollection", "features":features}
        return self.cached(key, 600, compute)

    def issues(self) -> dict:
        # IMPORTANT: the host may provide a DB callback; only sanitized fields leave the server.
        raw = self.issues_provider()
        if not isinstance(raw, list):
            raise MapError("Issue source must return list", 500)
        return {"issues":[item for item in (sanitize_issue(x) for x in raw[:5000]) if item is not None]}

    def handle(self, path: str, query: dict[str, list[str]]) -> tuple[int, dict]:
        def param(name, fallback=""):
            return (query.get(name) or [fallback])[0]
        try:
            if path == "/api/bs-map/boundary":
                return 200, self.boundary()
            if path == "/api/bs-map/search":
                return 200, self.search(param("q"))
            if path == "/api/bs-map/reverse":
                lat, lon = number(param("lat"), None), number(param("lon"), None)
                if lat is None or lon is None:
                    raise MapError("Invalid coordinates", 400)
                return 200, self.reverse(lat, lon)
            if path == "/api/bs-map/buildings":
                values = [number(param(k), None) for k in ("south","west","north","east")]
                if any(v is None for v in values):
                    raise MapError("Invalid bounding box", 400)
                return 200, self.buildings(*values)
            if path == "/api/bs-map/issues":
                return 200, self.issues()
            return 404, {"error":"API endpoint not found"}
        except MapError as exc:
            return exc.status, {"error":str(exc)}
        except (ValueError, TypeError, OSError, json.JSONDecodeError) as exc:
            return 500, {"error":"Internal map data error"}
