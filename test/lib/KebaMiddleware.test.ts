import { expect } from 'chai';
import KebaMiddleware from '../../src/lib/KebaMiddleware';
import { FakeKebaController, installFakeController, useGlobalAdapter } from '../helpers/fakeKeba';

const HC0 = 'APPL.CtrlAppl.sParam.heatCircuit.0';
const TANK = 'APPL.CtrlAppl.sParam.hotWaterTank.0';

describe('KebaMiddleware', () => {
    let controller: FakeKebaController;
    let restore: () => void;
    let middleware: KebaMiddleware;

    beforeEach(() => {
        controller = new FakeKebaController();
        restore = installFakeController(controller);
        useGlobalAdapter();
        middleware = new KebaMiddleware();
    });
    afterEach(() => restore());

    describe('state configurations', () => {
        it('uses ids without brackets and keeps the variable name in native', async () => {
            const configurations = await middleware.getStateConfigurations();

            expect(configurations).to.have.property(`${HC0}.values.flowTemp`);
            expect(configurations[`${HC0}.values.flowTemp`].native).to.deep.equal({
                name: 'APPL.CtrlAppl.sParam.heatCircuit[0].values.flowTemp',
                type: 'numeric',
            });
            expect(Object.keys(configurations).filter(id => id.includes('['))).to.be.empty;
        });

        it('describes a state with name, unit and limits of the controller', async () => {
            const configuration = await middleware.getStateConfiguration(`${HC0}.param.normalSetTemp`);

            expect(configuration.common).to.deep.equal({
                name: 'Raumsolltemperatur',
                type: 'number',
                role: 'value',
                read: true,
                write: true,
                unit: '°C',
                max: 30,
                min: 10,
            });
        });

        it('lists the format texts as states', async () => {
            const configuration = await middleware.getStateConfiguration(`${HC0}.param.operatingMode`);

            expect(configuration.common.states).to.deep.equal({ 0: 'Aus', 1: 'Automatik', 2: 'Tag', 3: 'Nacht' });
        });

        it('parses the mask tree only once', async () => {
            await middleware.getStateConfigurations();
            await middleware.getStateConfigurations();

            expect(controller.bodies('/readMaskTree')).to.have.length(1);
        });
    });

    describe('reading', () => {
        it('converts the values to the state type', async () => {
            await middleware.getStateConfigurations();
            const ids = [`${HC0}.values.flowTemp`, `${TANK}.param.reheatPush`, `${TANK}.values.name`, `${HC0}.param.operatingMode`];

            expect(await middleware.readStates(ids)).to.deep.equal({
                [`${HC0}.values.flowTemp`]: 35.5,
                [`${TANK}.param.reheatPush`]: false,
                [`${TANK}.values.name`]: 'Speicher',
                [`${HC0}.param.operatingMode`]: '1',
            });
        });

        it('reads a single state', async () => {
            await middleware.getStateConfigurations();

            expect(await middleware.readState(`${HC0}.param.normalSetTemp`)).to.equal(21);
        });
    });

    describe('writing', () => {
        it('writes the value as text and returns the value read back', async () => {
            await middleware.getStateConfigurations();

            expect(await middleware.writeState(`${HC0}.param.normalSetTemp`, 22.5)).to.equal(22.5);

            expect(controller.bodies('/var/readWriteVars').at(-2)).to.deep.equal([
                { name: 'APPL.CtrlAppl.sParam.heatCircuit[0].param.normalSetTemp', value: '22.5' },
            ]);
        });

        it('writes booleans as "true"/"false"', async () => {
            await middleware.getStateConfigurations();

            expect(await middleware.writeState(`${TANK}.param.reheatPush`, true)).to.equal(true);

            expect(controller.vars['APPL.CtrlAppl.sParam.hotWaterTank[0].param.reheatPush'].value).to.equal('true');
        });

        it('refuses to write read-only states', async () => {
            await expect(middleware.writeState(`${HC0}.values.flowTemp`, 40)).to.be.rejectedWith(
                `State ${HC0}.values.flowTemp is not writable.`,
            );
            expect(controller.bodies('/var/readWriteVars').some(body => body[0]?.value === '40')).to.equal(false);
        });
    });
});
