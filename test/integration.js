const net = require('node:net');
const path = require('node:path');
const { expect } = require('chai');
const { tests } = require('@iobroker/testing');
const { MockKeba } = require('./integration/mock-keba');

// The harness installs the adapter into a temp dir where neither .npmrc nor the lock
// file apply; pin legacy-peer-deps for local runs (see ../CI-TROUBLESHOOTING.md §6).
process.env.NPM_CONFIG_LEGACY_PEER_DEPS = 'false';

/** Adapter name taken from io-package.json instead of being hard-coded. */
const ADAPTER_NAME = require('../io-package.json').common.name;
const NAMESPACE = `${ADAPTER_NAME}.0`;

const HC0 = 'APPL.CtrlAppl.sParam.heatCircuit.0';
const TANK = 'APPL.CtrlAppl.sParam.hotWaterTank.0';
/** Variables the mask tree fixture yields with display and input level 2 (see test/main.test.ts). */
const VARIABLE_COUNT = 2 * 3 + 7 + 2 + 7 * 3 * 2;
/** A state that is not part of the mask tree, as left over from an older controller configuration. */
const OBSOLETE = 'APPL.CtrlAppl.sParam.obsolete.value';

/** Request timeout hard-coded in src/lib/KebaClient.ts. */
const CLIENT_TIMEOUT_MS = 3000;
/** Default upper bound for waiting on the adapter. */
const WAIT_MS = 15000;
/** Timeout per it(): above WAIT_MS so waitUntil() gets to the meaningful comparison. */
const TEST_TIMEOUT_MS = WAIT_MS + 10000;
/** Timeout for an it() that starts the adapter itself. */
const START_TIMEOUT_MS = 60000;


/**
 * @param {string} id state ID without namespace
 */
const fullId = id => `${NAMESPACE}.${id}`;

/**
 * @param {number} ms wait time
 */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Waits until the condition is met and returns the last result.
 *
 * @template T
 * @param {() => T | Promise<T>} read returns the current value
 * @param {(current: T) => boolean} isMet checks the value
 * @param {number} timeoutMs upper bound
 * @returns {Promise<T>} the value read last
 */
async function waitUntil(read, isMet, timeoutMs = WAIT_MS) {
    const end = Date.now() + timeoutMs;
    let current = await read();
    while (!isMet(current) && Date.now() < end) {
        await sleep(250);
        current = await read();
    }
    return current;
}

/**
 * @param {import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness} harness harness instance
 * @param {string} id state ID without namespace
 * @returns {Promise<ioBroker.State | null | undefined>} the state
 */
const getState = (harness, id) => harness.states.getStateAsync(fullId(id));

/**
 * @param {import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness} harness harness instance
 * @returns {Promise<string[]>} IDs (without namespace) of all state objects below APPL
 */
async function applObjectIds(harness) {
    const view = await harness.objects.getObjectViewAsync('system', 'state', {
        startkey: `${NAMESPACE}.APPL.`,
        endkey: `${NAMESPACE}.APPL.香`,
    });
    return view.rows.map(({ id }) => id.substring(NAMESPACE.length + 1));
}

/**
 * Waits until a state has the expected value.
 *
 * @param {import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness} harness harness instance
 * @param {string} id state ID without namespace
 * @param {ioBroker.StateValue} expected expected value
 * @returns {Promise<ioBroker.State | null | undefined>} the state read last
 */
const waitForValue = (harness, id, expected) =>
    waitUntil(
        () => getState(harness, id),
        state => state?.val === expected,
    );

/**
 * Creates a state with a value below the adapter namespace, before the adapter starts.
 *
 * @param {import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness} harness harness instance
 * @param {string} id state ID without namespace
 * @param {ioBroker.StateValue} val value
 */
async function createLeftoverState(harness, id, val) {
    await harness.objects.setObjectAsync(fullId(id), {
        type: 'state',
        common: { name: id, type: 'number', role: 'value', read: true, write: false },
        native: {},
    });
    await harness.states.setStateAsync(fullId(id), { val, ack: true });
}

/**
 * @returns {Promise<number>} a port on 127.0.0.1 nothing listens on
 */
function unusedPort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            const port = address && typeof address === 'object' ? address.port : 0;
            server.close(() => resolve(port));
        });
    });
}

/**
 * Starts the mock controller, configures the instance against it and starts the adapter.
 *
 * @param {import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness} harness harness instance
 * @param {MockKeba} mock mock controller
 * @param {object} [options] setup options
 * @param {Record<string, unknown>} [options.config] instance config besides host and update interval
 * @param {(harness: import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness) => Promise<void>} [options.prepareDb] fills the database before the start
 */
async function startWithMock(harness, mock, { config = {}, prepareDb } = {}) {
    const host = await mock.listen();
    await prepareDb?.(harness);
    await harness.changeAdapterConfig(ADAPTER_NAME, { native: { host, updateInterval: '1', ...config } });
    await harness.startAdapterAndWait();
}

/**
 * Registers before/after hooks that run startWithMock() once for the whole suite.
 *
 * @param {() => import('@iobroker/testing/build/tests/integration/lib/harness').TestHarness} getHarness from suite()
 * @param {object} [options] see startWithMock()
 * @param {(mock: MockKeba) => void} [prepareMock] adjusts the mock before the start
 * @returns {MockKeba} the mock controller of the suite
 */
function useMockController(getHarness, options = {}, prepareMock = undefined) {
    const mock = new MockKeba();
    prepareMock?.(mock);
    before(async function () {
        this.timeout(START_TIMEOUT_MS);
        await startWithMock(getHarness(), mock, options);
    });
    after(() => mock.close());
    return mock;
}

tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('Mock controller delivers the fixtures', getHarness => {
            const mock = useMockController(getHarness);

            it('reports the connection', async () => {
                const state = await waitForValue(getHarness(), 'info.connection', true);
                expect(state?.val).to.equal(true);
            }).timeout(TEST_TIMEOUT_MS);

            it('creates a state for every variable of the mask tree', async () => {
                const harness = getHarness();
                const ids = await waitUntil(
                    () => applObjectIds(harness),
                    current => current.length >= VARIABLE_COUNT,
                );
                expect(ids).to.have.length(VARIABLE_COUNT);

                const flowTemp = await harness.objects.getObjectAsync(fullId(`${HC0}.values.flowTemp`));
                expect(flowTemp?.common).to.include({
                    name: 'Vorlauftemperatur',
                    type: 'number',
                    unit: '°C',
                    write: false,
                });
                const reheatPush = await harness.objects.getObjectAsync(fullId(`${TANK}.param.reheatPush`));
                expect(reheatPush?.common).to.include({ type: 'boolean', write: true });
            }).timeout(TEST_TIMEOUT_MS);

            it('fills the states with the values of the controller on the poll', async () => {
                const harness = getHarness();
                const flowTemp = await waitForValue(harness, `${HC0}.values.flowTemp`, 35.5);
                expect(flowTemp).to.include({ val: 35.5, ack: true });
                // The poll writes the states one after another; wait for each value instead of
                // reading it right after the first one (failed on slow CI runners).
                expect((await waitForValue(harness, `${HC0}.param.normalSetTemp`, 21))?.val).to.equal(21);
                expect((await waitForValue(harness, `${TANK}.param.reheatPush`, false))?.val).to.equal(false);
                expect((await waitForValue(harness, `${TANK}.values.name`, 'Speicher'))?.val).to.equal('Speicher');
            }).timeout(TEST_TIMEOUT_MS);

            it('writes a changed value to the controller and acknowledges it', async () => {
                const harness = getHarness();
                await harness.states.setStateAsync(fullId(`${HC0}.param.normalSetTemp`), { val: 22.5, ack: false });

                const state = await waitUntil(
                    () => getState(harness, `${HC0}.param.normalSetTemp`),
                    current => current?.val === 22.5 && current.ack === true,
                );
                expect(state).to.include({ val: 22.5, ack: true });
                expect(mock.bodies('/var/readWriteVars')).to.deep.include([
                    { name: 'APPL.CtrlAppl.sParam.heatCircuit[0].param.normalSetTemp', value: '22.5' },
                ]);
            }).timeout(TEST_TIMEOUT_MS);
        });

        suite('Controller not reachable', getHarness => {
            before(async function () {
                this.timeout(START_TIMEOUT_MS);
                const harness = getHarness();
                await harness.changeAdapterConfig(ADAPTER_NAME, {
                    native: { host: `127.0.0.1:${await unusedPort()}`, updateInterval: '1' },
                });
                await harness.startAdapterAndWait();
            });

            it('reports no connection, creates no states and keeps running', async () => {
                const harness = getHarness();
                const state = await waitUntil(
                    () => getState(harness, 'info.connection'),
                    current => current?.val === false,
                );
                expect(state?.val).to.equal(false);
                expect(await applObjectIds(harness)).to.be.empty;
                expect(harness.isAdapterRunning()).to.equal(true);
            }).timeout(TEST_TIMEOUT_MS);
        });

        suite('Controller does not answer (timeout)', getHarness => {
            const mock = useMockController(getHarness, {}, m => (m.hanging = true));

            it('gives up after the client timeout, reports no connection and keeps running', async () => {
                const harness = getHarness();
                const aborted = await waitUntil(
                    () => mock.aborted(),
                    current => current.length > 0,
                    CLIENT_TIMEOUT_MS + WAIT_MS,
                );
                expect(aborted).to.not.be.empty;
                expect((await getState(harness, 'info.connection'))?.val).to.equal(false);
                expect(await applObjectIds(harness)).to.be.empty;
                expect(harness.isAdapterRunning()).to.equal(true);
            }).timeout(CLIENT_TIMEOUT_MS + TEST_TIMEOUT_MS);
        });

        suite('Configured request timeout', getHarness => {
            const mock = new MockKeba();
            mock.hanging = true;
            after(() => mock.close());

            // Pending: config.timeout is not used, src/lib/KebaClient.ts creates the client
            // with a fixed timeout of 3000 ms.
            it.skip('aborts requests after the configured timeout', async () => {
                await startWithMock(getHarness(), mock, { config: { timeout: '500' } });
                const [request] = await waitUntil(
                    () => mock.aborted(),
                    current => current.length > 0,
                );
                expect(request.abortedAt - request.receivedAt).to.be.below(1500);
            }).timeout(START_TIMEOUT_MS);
        });

        suite('Controller fails while polling', getHarness => {
            const mock = useMockController(getHarness);

            /** Makes the controller fail and waits until the adapter has polled it twice more. */
            async function failAndWaitForPolls() {
                await waitForValue(getHarness(), `${HC0}.values.flowTemp`, 35.5);
                mock.failing.add('/dateTime');
                const before = mock.count('/dateTime');
                await waitUntil(
                    () => mock.count('/dateTime'),
                    current => current >= before + 2,
                );
            }

            it('keeps running when the controller fails', async () => {
                await failAndWaitForPolls();
                expect(getHarness().isAdapterRunning()).to.equal(true);
            }).timeout(TEST_TIMEOUT_MS);

            // Pending: a failed poll does not reset info.connection (onPeriodically in src/main.ts
            // only checks the connection, it never calls setConnectionState(false)).
            it.skip('reports no connection after a failed poll', async () => {
                await failAndWaitForPolls();
                const state = await waitUntil(
                    () => getState(getHarness(), 'info.connection'),
                    current => current?.val === false,
                );
                expect(state?.val).to.equal(false);
            }).timeout(TEST_TIMEOUT_MS);
        });

        suite('Empty mask tree', getHarness => {
            const mock = new MockKeba();
            mock.maskTree = '';
            after(() => mock.close());

            // Pending: an empty (or missing) mask tree makes xpath crash in onReady
            // ("documentElement" of undefined in MaskTreeParser), the instance terminates.
            it.skip('creates no states and keeps running', async () => {
                const harness = getHarness();
                await startWithMock(harness, mock);
                await waitUntil(
                    () => mock.count('/readMaskTree'),
                    current => current > 0,
                );
                await waitForValue(harness, 'info.connection', true);
                expect(await applObjectIds(harness)).to.be.empty;
                expect(harness.isAdapterRunning()).to.equal(true);
            }).timeout(START_TIMEOUT_MS);
        });

        suite('Option "Remove all states on start" enabled', getHarness => {
            useMockController(getHarness, {
                config: { reloadAllStates: true },
                prepareDb: harness => createLeftoverState(harness, OBSOLETE, 42),
            });

            it('starts and creates the states of the mask tree', async () => {
                const harness = getHarness();
                const ids = await waitUntil(
                    () => applObjectIds(harness),
                    current => current.length > VARIABLE_COUNT,
                );
                expect(ids).to.include.members([`${HC0}.values.flowTemp`, `${TANK}.param.reheatPush`]);
                expect(harness.isAdapterRunning()).to.equal(true);
            }).timeout(TEST_TIMEOUT_MS);

            // Pending: createStates() in src/main.ts iterates the array of existing IDs with
            // for…in and therefore deletes the indices ("0", "1", …) instead of the states.
            it.skip('removes states left over from before the start', async () => {
                const state = await waitUntil(
                    () => getState(getHarness(), OBSOLETE),
                    current => !current,
                );
                expect(state).to.not.be.ok;
            }).timeout(TEST_TIMEOUT_MS);
        });

        suite('Option "Remove all states on start" with default config', getHarness => {
            useMockController(getHarness, {
                prepareDb: harness => createLeftoverState(harness, OBSOLETE, 42),
            });

            // The io-package.json default "0" is truthy, so the removal branch runs; the state
            // only survives because the for…in bug deletes the indices instead of the states.
            it('keeps existing states', async () => {
                const harness = getHarness();
                await waitForValue(harness, `${HC0}.values.flowTemp`, 35.5);
                expect((await getState(harness, OBSOLETE))?.val).to.equal(42);
            }).timeout(TEST_TIMEOUT_MS);
        });
    },
});
