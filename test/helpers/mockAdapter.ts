/**
 * Shared helpers for the wiring tests of `src/main.ts`.
 *
 * The adapter is loaded via proxyquire with a stubbed `@iobroker/adapter-core`, whose
 * `Adapter` base class copies the mock adapter of `@iobroker/testing` onto the real
 * instance. Timers are recorded instead of scheduled, so a test decides when a poll runs.
 *
 * Quirks of the mock adapter this helper works around:
 * - `terminate()` throws, see {@link runReady}.
 * - `setTimeout`/`setInterval`/`clearTimeout`/`clearInterval`/`delay` are missing.
 * - `extendObject`/`setState`/... return nothing when called without callback, so code
 *   that chains `.then()` on them (instead of using the `*Async` variant) needs promises.
 * - `delObjectAsync` is missing although `delObject` is implemented.
 * - `objectExists` and `FORBIDDEN_CHARS` are missing.
 */
import path from 'node:path';
import { utils } from '@iobroker/testing';
import proxyquire from 'proxyquire';
import sinon from 'sinon';

/** A timer created by the adapter through `this.setTimeout()` or `this.setInterval()`. */
export interface RecordedTimer {
    /** Created by setTimeout or setInterval */
    kind: 'timeout' | 'interval';
    /** The function the adapter wants to run */
    callback: (...args: unknown[]) => unknown;
    /** Requested delay or interval in milliseconds */
    ms: number;
    /** Cleared by the adapter, or a timeout that already ran */
    cleared: boolean;
}

/** The mock adapter, database and helpers a wiring test works with. */
export interface MockEnvironment {
    /** Mock adapter of `@iobroker/testing`, its stubs are copied onto the adapter instance */
    adapter: any;
    /** Mock database behind the adapter */
    database: any;
    /** Assertion helpers of `@iobroker/testing` */
    asserts: ReturnType<typeof utils.unit.createAsserts>;
    /** All timers the adapter created, in creation order. */
    timers: RecordedTimer[];
}

/** Methods whose callback variant is turned into one returning a promise. */
const PROMISIFIED = ['extendObject', 'setObject', 'setObjectNotExists', 'setState', 'getState', 'delObject'];

/**
 * Creates the mock adapter and database and adds what the mock is missing.
 *
 * @param name adapter name, used for the namespace (`<name>.0`)
 * @param config instance configuration (`adapter.config`)
 * @returns the mock environment
 */
export function createMockEnvironment(name: string, config: object): MockEnvironment {
    // Every mock brings a few hundred fakes of the default sandbox; drop those of earlier
    // tests, otherwise sinon warns about a leak. Standalone stubs keep working.
    sinon.restore();
    const { adapter, database } = utils.unit.createMocks({ name, config } as any);
    const asserts = utils.unit.createAsserts(database, adapter);
    const timers: RecordedTimer[] = [];
    const target = adapter as unknown as Record<string, any>;

    const record =
        (kind: RecordedTimer['kind']) =>
        (callback: RecordedTimer['callback'], ms: number): RecordedTimer => {
            const timer: RecordedTimer = { kind, callback, ms, cleared: false };
            timers.push(timer);
            return timer;
        };
    const clear = (timer: RecordedTimer | undefined): void => {
        if (timer) {
            timer.cleared = true;
        }
    };
    target.setTimeout = record('timeout');
    target.setInterval = record('interval');
    target.clearTimeout = clear;
    target.clearInterval = clear;
    target.delay = (): Promise<void> => Promise.resolve();
    // Same pattern as js-controller (adapter.FORBIDDEN_CHARS)
    target.FORBIDDEN_CHARS = /[^._\-/ :!#$%&()+=@^{}|~\p{Ll}\p{Lu}\p{Nd}]+/gu;
    target.objectExists = (id: string): Promise<boolean> =>
        Promise.resolve(database.hasObject(id.startsWith(`${adapter.namespace}.`) ? id : `${adapter.namespace}.${id}`));

    for (const method of PROMISIFIED) {
        const original = target[method];
        const variants: { async?: (...args: unknown[]) => Promise<unknown> } = {};
        // A spy (for assertions) that returns a promise when called without callback. The
        // *Async variant goes through the spy as well if the mock does not bring its own.
        const spy = sinon.spy((...args: unknown[]): unknown => {
            if (typeof args[args.length - 1] === 'function') {
                return original(...args);
            }
            return variants.async!(...args);
        });
        variants.async = target[`${method}Async`] ?? promisify(spy);
        target[method] = spy;
        target[`${method}Async`] = variants.async;
    }

    return { adapter, database, asserts, timers };
}

/**
 * @param fn callback style function `(…args, cb(err, result))`
 * @returns the promise variant
 */
function promisify(fn: (...args: any[]) => void) {
    return (...args: unknown[]): Promise<unknown> =>
        new Promise((resolve, reject) =>
            fn(...args, (error: unknown, result: unknown) =>
                error ? reject(error instanceof Error ? error : new Error(JSON.stringify(error))) : resolve(result),
            ),
        );
}

/**
 * Loads `src/main.ts` with the mock adapter and instantiates the adapter.
 *
 * @param env mock environment from {@link createMockEnvironment}
 * @param stubs further proxyquire stubs, keys relative to `src/main.ts`
 * @param mainPath path of the main module relative to the repository root
 * @returns the factory result (the adapter instance)
 */
export function loadAdapter(env: MockEnvironment, stubs: Record<string, unknown> = {}, mainPath = 'src/main'): any {
    const factory = proxyquire(path.join(__dirname, '..', '..', mainPath), {
        '@iobroker/adapter-core': {
            // The constructor must not return the mock: "this" would then be the mock object,
            // whose prototype lacks the class methods. The stubs are copied onto the real
            // instance instead; the handlers still end up on the mock, because its on()
            // writes them there through a closure.
            Adapter: function (this: Record<string, unknown>): void {
                Object.assign(this, env.adapter);
            },
            EXIT_CODES: { INVALID_ADAPTER_CONFIG: 2, ADAPTER_REQUESTED_TERMINATION: 11, NO_ERROR: 0 },
            '@noCallThru': true,
        },
        ...stubs,
    }) as (options: unknown) => unknown;

    return factory({});
}

/**
 * Wraps a stub module for proxyquire so that `import X from './module'` gets `X`.
 *
 * @param defaultExport the default export
 * @param named further named exports
 * @returns the module object
 */
export function esModule(defaultExport: unknown, named: Record<string, unknown> = {}): Record<string, unknown> {
    return { __esModule: true, default: defaultExport, ...named, '@noCallThru': true };
}

/**
 * Runs the ready handler and catches the exception the mock throws in `terminate()`.
 *
 * @param adapter mock adapter
 * @returns true if the adapter terminated
 */
export async function runReady(adapter: any): Promise<boolean> {
    try {
        await adapter.readyHandler();
    } catch (error) {
        if (!String(error).includes('terminate')) {
            throw error;
        }
    }
    return adapter.terminate.called === true;
}

/**
 * Runs the unload handler and waits for its callback.
 *
 * @param adapter mock adapter
 */
export async function runUnload(adapter: any): Promise<void> {
    await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('unload callback was not called')), 1000);
        void adapter.unloadHandler(() => {
            clearTimeout(timeout);
            resolve();
        });
    });
}

/**
 * Runs the callbacks of all pending (not cleared) timers of a kind once and waits for them.
 * Timers created while running are not run, call it again for the next round.
 *
 * @param env mock environment
 * @param kind which timers to run, both if omitted
 */
export async function runTimers(env: MockEnvironment, kind?: RecordedTimer['kind']): Promise<void> {
    const due = env.timers.filter(timer => !timer.cleared && (!kind || timer.kind === kind));
    for (const timer of due) {
        if (timer.kind === 'timeout') {
            timer.cleared = true;
        }
        await timer.callback();
    }
}

/**
 * @param env mock environment
 * @returns the timers that are still active
 */
export function activeTimers(env: MockEnvironment): RecordedTimer[] {
    return env.timers.filter(timer => !timer.cleared);
}

/**
 * @param env mock environment
 * @param id state id with or without namespace
 * @returns the value of the state in the mock database
 */
export function stateValue(env: MockEnvironment, id: string): unknown {
    const full = id.startsWith(`${env.adapter.namespace}.`) ? id : `${env.adapter.namespace}.${id}`;
    return env.database.getState(full)?.val;
}

/**
 * @param env mock environment
 * @param id object id with or without namespace
 * @returns the object in the mock database
 */
export function object(env: MockEnvironment, id: string): any {
    const full = id.startsWith(`${env.adapter.namespace}.`) ? id : `${env.adapter.namespace}.${id}`;
    return env.database.getObject(full);
}

/**
 * @param env mock environment
 * @param level log level
 * @returns all messages logged with that level
 */
export function logged(env: MockEnvironment, level: 'error' | 'warn' | 'info' | 'debug'): string[] {
    return env.adapter.log[level].getCalls().map((call: { args: unknown[] }) => String(call.args[0]));
}
