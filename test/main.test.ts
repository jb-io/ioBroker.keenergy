import { expect } from 'chai';
import {
    activeTimers,
    createMockEnvironment,
    loadAdapter,
    logged,
    object,
    runReady,
    runUnload,
    stateValue,
    type MockEnvironment,
} from './helpers/mockAdapter';
import { buildConfig, FakeKebaController, installFakeController, type Config } from './helpers/fakeKeba';

const HC0 = 'APPL.CtrlAppl.sParam.heatCircuit.0';
const TANK = 'APPL.CtrlAppl.sParam.hotWaterTank.0';
/** Variables the mask tree fixture yields with display and input level 2. */
const VARIABLE_COUNT = 2 * 3 + 7 + 2 + 7 * 3 * 2;

describe('main (wiring)', () => {
    let controller: FakeKebaController;
    let restore: () => void;

    beforeEach(() => {
        controller = new FakeKebaController();
        restore = installFakeController(controller);
    });
    afterEach(() => restore());

    /**
     * @param config differing configuration values
     * @returns the mock environment with the adapter loaded
     */
    const setup = (config: Partial<Config> = {}): MockEnvironment => {
        const env = createMockEnvironment('keenergy', buildConfig(config));
        loadAdapter(env);
        return env;
    };

    /**
     * @returns an environment whose adapter has started
     */
    const started = async (): Promise<MockEnvironment> => {
        const env = setup();
        await runReady(env.adapter);
        return env;
    };

    /**
     * Sends a state change to the adapter as js-controller would.
     *
     * @param env environment
     * @param id state id without namespace
     * @param state new state, null if deleted
     */
    const changeState = async (env: MockEnvironment, id: string, state: Partial<ioBroker.State> | null): Promise<void> => {
        await env.adapter.stateChangeHandler(`keenergy.0.${id}`, state && { ack: false, from: 'system.adapter.admin.0', ...state });
    };

    describe('start', () => {
        it('creates a state for every variable of the mask tree', async () => {
            const env = await started();

            const ids = Object.keys(env.database.getObjects('keenergy.0.APPL.*'));
            expect(ids).to.have.length(VARIABLE_COUNT);
            expect(stateValue(env, 'info.connection')).to.equal(true);
        });

        it('describes the states with name, type, unit and states of the controller', async () => {
            const env = await started();

            expect(object(env, `${HC0}.values.flowTemp`).common).to.include({
                name: 'Vorlauftemperatur',
                type: 'number',
                unit: '°C',
                write: false,
            });
            expect(object(env, `${HC0}.param.operatingMode`).common.states).to.deep.equal({
                0: 'Aus',
                1: 'Automatik',
                2: 'Tag',
                3: 'Nacht',
            });
            expect(object(env, `${TANK}.param.reheatPush`).common).to.include({ type: 'boolean', write: true });
        });

        it('subscribes the writable states only', async () => {
            const env = await started();

            const subscribed = env.adapter.subscribeStates.getCalls().map((call: { args: string[] }) => call.args[0]);
            expect(subscribed).to.include(`${HC0}.param.normalSetTemp`);
            expect(subscribed).to.include(`${TANK}.param.weekTimer.day.0.enableTime.0.start`);
            expect(subscribed).to.not.include(`${HC0}.values.flowTemp`);
            expect(subscribed).to.not.include(`${HC0}.param.operatingMode`);
        });

        it('polls with the configured update interval in seconds', async () => {
            const env = await started();

            expect(env.timers.map(({ kind, ms }) => `${kind} ${ms}`)).to.deep.equal(['interval 300000']);
        });

        it('creates nothing and does not poll if the controller cannot be reached', async () => {
            controller.failing.add('/dateTime');
            const env = setup();

            await runReady(env.adapter);

            expect(stateValue(env, 'info.connection')).to.equal(false);
            expect(logged(env, 'error')).to.include('Errors while trying to connect to 192.168.0.30');
            expect(env.database.getObjects('keenergy.0.APPL.*')).to.deep.equal({});
            expect(env.timers).to.be.empty;
        });
    });

    describe('polling', () => {
        it('writes the current values with the type of the state', async () => {
            const env = await started();

            await env.timers[0].callback();

            expect(stateValue(env, `${HC0}.values.flowTemp`)).to.equal(35.5);
            expect(stateValue(env, `${HC0}.param.normalSetTemp`)).to.equal(21);
            expect(stateValue(env, `${TANK}.param.reheatPush`)).to.equal(false);
            expect(stateValue(env, `${TANK}.values.name`)).to.equal('Speicher');
            expect(env.database.getState(`keenergy.0.${HC0}.values.flowTemp`).ack).to.equal(true);
        });

        it('reads the values in blocks of 50 variables', async () => {
            const env = await started();
            controller.requests = [];

            await env.timers[0].callback();

            const reads = controller.bodies('/var/readWriteVars').map(body => body.length);
            expect(reads).to.deep.equal([50, VARIABLE_COUNT - 50]);
        });

        it('skips the poll while the controller cannot be reached', async () => {
            const env = await started();
            controller.failing.add('/dateTime');

            await env.timers[0].callback();

            expect(stateValue(env, `${HC0}.values.flowTemp`)).to.equal(undefined);
        });
    });

    describe('state changes', () => {
        it('writes a changed value to the controller and acknowledges the value read back', async () => {
            const env = await started();

            await changeState(env, `${HC0}.param.normalSetTemp`, { val: 22.5 });

            expect(controller.vars['APPL.CtrlAppl.sParam.heatCircuit[0].param.normalSetTemp'].value).to.equal('22.5');
            expect(env.database.getState(`keenergy.0.${HC0}.param.normalSetTemp`)).to.include({ val: 22.5, ack: true });
        });

        it('ignores acknowledged values', async () => {
            const env = await started();
            controller.requests = [];

            await changeState(env, `${HC0}.param.normalSetTemp`, { val: 22.5, ack: true });

            expect(controller.requests).to.be.empty;
        });

        it('refuses null', async () => {
            const env = await started();

            await changeState(env, `${HC0}.param.normalSetTemp`, { val: null });

            expect(logged(env, 'warn')[0]).to.include('because value must not be null');
        });

        it('refuses to write read-only variables', async () => {
            const env = await started();
            controller.requests = [];

            await changeState(env, `${HC0}.values.flowTemp`, { val: 50 });

            expect(logged(env, 'warn')[0]).to.include('because var is not writable');
            expect(controller.bodies('/var/readWriteVars')).to.be.empty;
        });

        it('recreates a deleted state with the current value', async () => {
            const env = await started();
            env.database.deleteObject(`keenergy.0.${HC0}.values.flowTemp`);

            await changeState(env, `${HC0}.values.flowTemp`, null);

            expect(object(env, `${HC0}.values.flowTemp`).common.name).to.equal('Vorlauftemperatur');
            expect(stateValue(env, `${HC0}.values.flowTemp`)).to.equal(35.5);
        });
    });

    describe('unload', () => {
        it('clears the poll interval', async () => {
            const env = await started();

            await runUnload(env.adapter);

            expect(activeTimers(env)).to.be.empty;
        });

        it('calls the callback if the adapter never polled', async () => {
            controller.failing.add('/dateTime');
            const env = setup();
            await runReady(env.adapter);

            await runUnload(env.adapter);
        });
    });
});
