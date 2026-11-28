const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const FIXTURES = path.join(__dirname, '..', 'fixtures');

/**
 * @param {string} name file name below test/fixtures
 */
const readFixture = name => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

/**
 * HTTP mock of the web API of a KEBA KeEnergy controller (heat pump), backed by the fixtures
 * in test/fixtures. Unknown variables read as "0", like an unset numeric parameter.
 */
class MockKeba {
    /** Creates the mock with the fixture data; call listen() to start it. */
    constructor() {
        /** Variables of the controller by name: raw value and the attributes sent with attr=1. */
        this.vars = JSON.parse(readFixture('vars.json'));
        /** Content of the mask tree (DetailMask.xml) the controller delivers. */
        this.maskTree = readFixture('DetailMask.xml');
        /**
         * All requests received so far; `abortedAt` is set when the client closed a hanging request.
         */
        this.requests = [];
        /** Paths (without query) answered with HTTP 500 */
        this.failing = new Set();
        /** When true, requests are accepted but never answered (provokes a client timeout). */
        this.hanging = false;
        this.server = http.createServer((req, res) => this.onRequest(req, res));
    }

    /**
     * Starts the server on a dynamic port on 127.0.0.1.
     *
     * @returns {Promise<string>} host as the adapter expects it ("127.0.0.1:<port>")
     */
    listen() {
        return new Promise((resolve, reject) => {
            this.server.once('error', reject);
            this.server.listen(0, '127.0.0.1', () => resolve(this.host));
        });
    }

    /** Host as the adapter expects it ("127.0.0.1:<port>"). */
    get host() {
        const address = this.server.address();
        return `127.0.0.1:${address && typeof address === 'object' ? address.port : 0}`;
    }

    /**
     * Stops the server and drops open (e.g. hanging) connections.
     *
     * @returns {Promise<void>}
     */
    close() {
        return new Promise(resolve => {
            if (!this.server.listening) {
                resolve();
                return;
            }
            this.server.close(() => resolve());
            this.server.closeAllConnections();
        });
    }

    /**
     * @param {string} pathname request path without query
     * @returns {unknown[]} bodies of all requests to that path
     */
    bodies(pathname) {
        return this.requests.filter(({ url }) => new URL(url, 'http://mock').pathname === pathname).map(({ body }) => body);
    }

    /**
     * @param {string} pathname request path without query
     * @returns {number} number of requests to that path
     */
    count(pathname) {
        return this.bodies(pathname).length;
    }

    /**
     * @returns {{ receivedAt: number, abortedAt: number }[]} hanging requests the client has given up on
     */
    aborted() {
        return this.requests.filter(({ abortedAt }) => abortedAt > 0);
    }

    /**
     * @param {http.IncomingMessage} req request
     * @param {http.ServerResponse} res response
     */
    onRequest(req, res) {
        let raw = '';
        req.setEncoding('utf8');
        req.on('data', chunk => (raw += chunk));
        req.on('end', () => {
            let body = null;
            try {
                body = raw ? JSON.parse(raw) : null;
            } catch {
                body = raw;
            }
            const request = { method: req.method ?? '', url: req.url ?? '', body, receivedAt: Date.now(), abortedAt: 0 };
            this.requests.push(request);
            if (this.hanging) {
                // The client gives up after its timeout and closes the socket.
                res.on('close', () => (request.abortedAt = Date.now()));
                return;
            }
            const { status, data } = this.handle(new URL(req.url ?? '/', 'http://mock'), body);
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(data));
        });
    }

    /**
     * @param {URL} url request URL
     * @param {unknown} body parsed JSON body
     * @returns {{ status: number, data: unknown }} HTTP status and body
     */
    handle(url, body) {
        if (this.failing.has(url.pathname)) {
            return { status: 500, data: 'Internal Server Error' };
        }
        const action = url.searchParams.get('action');
        switch (url.pathname) {
            case '/dateTime':
                return { status: 200, data: { hours: 10, minutes: 0, seconds: 0, day: 28, month: 11, year: 2026 } };
            case '/var/readAllUnits':
                return { status: 200, data: JSON.parse(readFixture('units.json')) };
            case '/var/readAllFormats':
                return { status: 200, data: JSON.parse(readFixture('formats.json')) };
            case '/readMaskTree':
                return { status: 200, data: { content: this.maskTree } };
            case '/var/readWriteVars':
                if (action === 'read') {
                    return { status: 200, data: this.read(body) };
                }
                if (action === 'set') {
                    for (const { name, value } of body) {
                        this.vars[name] = { ...this.vars[name], value };
                    }
                    return { status: 200, data: [] };
                }
                return { status: 200, data: body.map(item => this.read(item)) };
        }
        return { status: 404, data: 'Not Found' };
    }

    /**
     * @param {{ name: string, attr?: string }} item requested variable
     * @returns {{ name: string, value: string, attributes?: unknown }} the variable as the controller answers it
     */
    read(item) {
        const variable = this.vars[item.name] ?? { value: '0' };
        return item.attr === '1'
            ? { name: item.name, value: variable.value, attributes: variable.attributes ?? {} }
            : { name: item.name, value: variable.value };
    }
}

module.exports = { MockKeba };
