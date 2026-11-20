from pathlib import Path

from scripts.check_frontend_assets_v143 import AssetLinks, validate_assets


def test_release_frontend_asset_paths_exist():
    root = Path(__file__).resolve().parent.parent
    result = validate_assets(root)
    assert result['ok'], result['errors']
    assert result['asset_references'] >= 40  # V154 bundle optimizatsiyasi


def test_asset_parser_ignores_external_urls_and_queries():
    parser = AssetLinks()
    parser.feed('<link href="/static/app.css?v=1">'
                '<script src="/assets/geo.js?v=7"></script>'
                '<script src="https://example.com/remote.js"></script>')
    assert parser.paths == ['web/app.css', 'assets/geo.js']
