// Test the deployed browser code using only built-in Node modules.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const origin = 'https://example.test';
function worker() {
    const handlers = {};
    const cached = new Set();
    const store = {
        addAll: async requests => requests.forEach(req => cached.add(req.url)),
        match: async url => cached.has(url) ? url : undefined
    };
    const context = {
        location: {origin}, URL, Response,
        Request: class {constructor(url) { this.url = url; }},
        caches: {open: async () => store},
        self: {addEventListener: (type, fn) => {handlers[type]=fn;}, skipWaiting: () => {}},
        fetch: async () => {throw Error('offline');}
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../web/sw.js'),'utf8'),context);
    function request(url,mode='cors',method='GET') {
        let result;
        handlers.fetch({request:{url:origin+url,mode,method,headers:new Headers()},respondWith:r=>{result=r;}});
        return result;
    }
    return {handlers,cached,request};
}

test('first offline navigation can load versioned worker notes and their assets',async()=>{
    const {handlers,cached,request}=worker();
    let pending;
    handlers.install({waitUntil:promise=>{pending=promise;}});
    await pending;
    const web = path.join(__dirname,'../web');
    const link = fs.readFileSync(path.join(web,'staff.html'),'utf8').match(/href="(\/static\/worker-offline[^"]+)"/)[1];
    assert.equal(await request(link,'navigate'),link);
    const page = fs.readFileSync(path.join(web,'worker-offline-v62.html'),'utf8');
    for (const [,asset] of page.matchAll(/(?:href|src)="(\/static\/[^"]+)"/g)) {
        assert.ok(cached.has(asset));
        assert.equal(await request(asset),asset);
    }
    assert.equal(await request('/xodim','navigate'),'/static/offline.html');
});

test('API, arbitrary static URLs, photos and writes bypass Cache Storage',()=>{
    const {request}=worker();
    for (const url of ['/api/citizen/dashboard','/api/staff/me','/photos/test.jpg','/static/index.html','/static/icons/icon-192.png?private=1']) {
        assert.equal(request(url),undefined);
    }
    assert.equal(request('/api/staff/me','navigate'),undefined);
    assert.equal(request('/static/offline.html','cors','POST'),undefined);
});
