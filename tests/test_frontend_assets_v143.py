from pathlib import Path
from shutil import copytree

from scripts import build_frontend_v154 as builder
from scripts.check_frontend_assets_v143 import AssetLinks, validate_assets


def test_release_frontend_asset_paths_exist():
    root = Path(__file__).resolve().parent.parent
    result = validate_assets(root)
    assert result['ok'], result['errors']
    assert result['asset_references'] >= 38  # V154 bundle optimizatsiyasi


def test_asset_parser_ignores_external_urls_and_queries():
    parser = AssetLinks()
    parser.feed('<link href="/static/app.css?v=1">'
                '<script src="/assets/geo.js?v=7"></script>'
                '<script src="https://example.com/remote.js"></script>')
    assert parser.paths == ['web/app.css', 'assets/geo.js']


def test_frontend_build_from_sources_reproduces_release(tmp_path, monkeypatch):
    released_web = builder.WEB_DIR
    released_dist = builder.DIST_DIR
    web = tmp_path / 'web'
    copytree(released_web, web, ignore=lambda _path, names: {'dist'} & set(names))
    monkeypatch.setattr(builder, 'WEB_DIR', web)
    monkeypatch.setattr(builder, 'DIST_DIR', web / 'dist')

    builder.build_all()

    for released in released_dist.iterdir():
        assert (web / 'dist' / released.name).read_bytes() == released.read_bytes()
    for name in ('index.html', 'staff.html', 'sw.js'):
        assert (web / name).read_bytes() == (released_web / name).read_bytes()
