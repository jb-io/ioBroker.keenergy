import fs from 'node:fs';
import path from 'node:path';
import axios from 'axios';
import sinon from 'sinon';
import globalUtils from '../../src/lib/globalUtils';
import vars from '../fixtures/vars.json';
import units from '../fixtures/units.json';
import formats from '../fixtures/formats.json';

const MASK_TREE = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'DetailMask.xml'), 'utf8');

/** A variable of the controller. */
export interface FakeVar {
    /** Raw value as the controller sends it (always a string) */
    value: string;
    /** Attributes sent when requested with attr=1 */
    attributes?: Record<string, string>;
}

/** A request as it reached the (fake) controller. */
export interface FakeRequest {
    /** Path including the query string */
    url: string;
    /** JSON body */
    data: any;
    /** Request timeout in ms */
    timeout?: number;
}

/**
 * The web API of a KEBA KeEnergy controller (heat pump), backed by the fixtures. Unknown
 * variables read as "0", like an unset numeric parameter.
 */
export class FakeKebaController {
    public vars: Record<string, FakeVar> = structuredClone(vars);
    public requests: FakeRequest[] = [];
    /** Paths (without query) answered with HTTP 500 */
    public failing = new Set<string>();

    /**
     * @param request incoming request
     * @returns HTTP status and body
     */
    public handle(request: FakeRequest): { status: number; data: unknown } {
        this.requests.push(request);
        const url = new URL(request.url);
        if (this.failing.has(url.pathname)) {
            return { status: 500, data: 'Internal Server Error' };
        }
        const action = url.searchParams.get('action');
        switch (url.pathname) {
            case '/dateTime':
                return { status: 200, data: { hours: 10, minutes: 0, seconds: 0, day: 28, month: 11, year: 2026 } };
            case '/var/readAllUnits':
                return { status: 200, data: units };
            case '/var/readAllFormats':
                return { status: 200, data: formats };
            case '/readMaskTree':
                return { status: 200, data: { content: MASK_TREE } };
            case '/var/readWriteVars':
                if (action === 'read') {
                    return { status: 200, data: this.read(request.data) };
                }
                if (action === 'set') {
                    for (const { name, value } of request.data as { name: string; value: string }[]) {
                        this.vars[name] = { ...this.vars[name], value };
                    }
                    return { status: 200, data: [] };
                }
                return { status: 200, data: (request.data as { name: string; attr?: string }[]).map(item => this.read(item)) };
        }
        return { status: 404, data: 'Not Found' };
    }

    /**
     * @param item requested variable
     * @param item.name variable name
     * @param item.attr "1" to include the attributes
     * @returns the variable as the controller answers it
     */
    private read(item: { name: string; attr?: string }): { name: string; value: string; attributes?: unknown } {
        const variable = this.vars[item.name] ?? { value: '0' };
        return item.attr === '1'
            ? { name: item.name, value: variable.value, attributes: variable.attributes ?? {} }
            : { name: item.name, value: variable.value };
    }

    /**
     * @param pathname request path without query
     * @returns the bodies of all requests to that path
     */
    public bodies(pathname: string): any[] {
        return this.requests.filter(({ url }) => new URL(url).pathname === pathname).map(({ data }) => data);
    }
}

/**
 * Routes all requests of the default axios instance (used by src/lib/Client.ts) to a fake
 * controller.
 *
 * @param controller the fake controller
 * @returns a function that restores the original adapter
 */
export function installFakeController(controller: FakeKebaController): () => void {
    const original = axios.defaults.adapter;
    axios.defaults.adapter = config => {
        const { status, data } = controller.handle({
            url: config.url ?? '',
            data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
            timeout: config.timeout,
        });
        const response = { status, statusText: status === 200 ? 'OK' : 'Error', data, headers: {}, config };
        if (status >= 300) {
            return Promise.reject(
                new axios.AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, null, response),
            );
        }
        return Promise.resolve(response);
    };
    return () => {
        axios.defaults.adapter = original;
    };
}

/** Instance configuration as stored by the admin UI. */
export type Config = ioBroker.AdapterConfig;

/**
 * @param overrides differing configuration values
 * @returns a usable instance configuration
 */
export const buildConfig = (overrides: Partial<Config> = {}): Config => ({
    host: '192.168.0.30',
    timeout: '3000',
    updateInterval: '300',
    languageCode: 'auto',
    systemUnit: 'auto',
    maxDisplayLevel: '2',
    maxInputLevel: '2',
    reloadAllStates: '',
    ...overrides,
});

/** Logger stubs for the lib tests. */
export interface LogStubs {
    /** silly */
    silly: sinon.SinonSpy;
    /** debug */
    debug: sinon.SinonSpy;
    /** info */
    info: sinon.SinonSpy;
    /** warn */
    warn: sinon.SinonSpy;
    /** error */
    error: sinon.SinonSpy;
}

/**
 * The lib classes reach the adapter (config and log) through the globalUtils singleton,
 * which main.ts fills on start. Tests of single classes fill it with a minimal stand-in.
 *
 * @param config instance configuration
 * @returns the logger stubs
 */
export function useGlobalAdapter(config: Config = buildConfig()): LogStubs {
    const log: LogStubs = {
        silly: sinon.spy(),
        debug: sinon.spy(),
        info: sinon.spy(),
        warn: sinon.spy(),
        error: sinon.spy(),
    };
    globalUtils.adapter = { log, config } as any;
    return log;
}
