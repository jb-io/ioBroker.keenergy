import { expect } from 'chai';
import Keba from '../../src/lib/Keba';
import MaskTreeParser from '../../src/lib/MaskTreeParser';
import { buildConfig, FakeKebaController, installFakeController, useGlobalAdapter, type Config } from '../helpers/fakeKeba';

const HC = 'APPL.CtrlAppl.sParam.heatCircuit';
const TANK = 'APPL.CtrlAppl.sParam.hotWaterTank[0]';
const POOL = 'APPL.CtrlAppl.sParam.linTabPool[3]';

describe('MaskTreeParser', () => {
    let controller: FakeKebaController;
    let restore: () => void;

    beforeEach(() => {
        controller = new FakeKebaController();
        restore = installFakeController(controller);
    });
    afterEach(() => restore());

    /**
     * @param config instance configuration
     * @returns the variables found in the mask tree fixture
     */
    async function parse(config: Partial<Config> = {}): ReturnType<MaskTreeParser['getVarsFromMaskTree']> {
        useGlobalAdapter(buildConfig(config));
        return new MaskTreeParser(new Keba()).getVarsFromMaskTree();
    }

    it('repeats masks with placeholder for every heating circuit', async () => {
        const vars = await parse();

        for (const circuit of [0, 1]) {
            expect(vars, `circuit ${circuit}`).to.have.property(`${HC}[${circuit}].values.flowTemp`);
        }
        expect(vars).to.not.have.property(`${HC}[2].values.flowTemp`);
    });

    it('marks variables writable only below the configured input level', async () => {
        const vars = await parse();

        expect(vars[`${HC}[0].values.flowTemp`]).to.include({ type: 'numeric', writable: false });
        expect(vars[`${HC}[0].param.normalSetTemp`]).to.include({ type: 'numeric', writable: true });
        expect(vars[`${HC}[0].param.operatingMode`]).to.include({ type: 'enum', writable: false });
        expect(vars[`${TANK}.param.reheatPush`]).to.include({ type: 'bool', writable: true });
        expect(vars[`${TANK}.values.name`]).to.include({ type: 'text', writable: false });
    });

    it('lets a higher input level write more variables', async () => {
        const vars = await parse({ maxInputLevel: '3' });

        expect(vars[`${HC}[0].param.operatingMode`].writable).to.equal(true);
    });

    it('skips variables above the configured display level', async () => {
        expect(await parse()).to.not.have.property(`${HC}[0].values.serviceValue`);
        expect(await parse({ maxDisplayLevel: '3' })).to.have.property(`${HC}[0].values.serviceValue`);
    });

    it('skips masks whose visibility condition is not met', async () => {
        const vars = await parse();

        // hasSolar = false
        expect(vars).to.not.have.property('APPL.CtrlAppl.sParam.solarCircuit[0].values.collectorTemp');
        // hasHeatPump = true, the mask requires false
        expect(vars).to.not.have.property(`${TANK}.values.electricHeaterPower`);
    });

    it('follows changed visibility values of the controller', async () => {
        controller.vars['APPL.CtrlAppl.sParam.options.hasSolar'].value = 'true';
        controller.vars['APPL.CtrlAppl.sParam.options.systemNumberOfHeatingCircuits'].value = '0';

        const vars = await parse();

        expect(vars).to.have.property('APPL.CtrlAppl.sParam.solarCircuit[0].values.collectorTemp');
        expect(Object.keys(vars).filter(name => name.startsWith(HC))).to.be.empty;
    });

    it('creates start and stop of three time slots per weekday for a week timer', async () => {
        const vars = await parse();

        const timer = Object.keys(vars).filter(name => name.startsWith(`${TANK}.param.weekTimer`));
        expect(timer).to.have.length(7 * 3 * 2);
        expect(vars[`${TANK}.param.weekTimer.day[6].enableTime[2].stop`]).to.include({ type: 'numeric', writable: true });
    });

    it('resolves the heating curve of a lin tab mask from the lin tab pool', async () => {
        const vars = await parse();

        expect(vars[`${HC}[0].param.linTab.fileName`]).to.include({ type: 'text', writable: false });
        expect(vars[`${POOL}.name`]).to.include({ type: 'text', writable: false });
        expect(vars[`${POOL}.noOfPoints`]).to.include({ type: 'numeric', writable: true });
        expect(Object.keys(vars).filter(name => name.startsWith(`${POOL}.points`))).to.deep.equal([
            `${POOL}.points[0].x`,
            `${POOL}.points[0].y`,
            `${POOL}.points[1].x`,
            `${POOL}.points[1].y`,
        ]);
    });

    it('enriches the variables with attributes, unit and formats', async () => {
        const vars = await parse();

        const flowTemp = vars[`${HC}[0].values.flowTemp`];
        expect(flowTemp.unit).to.equal('°C');
        expect(flowTemp.attributes).to.include({ longText: 'Vorlauftemperatur', upperLimit: '90' });
        expect(vars[`${HC}[0].param.operatingMode`].formats).to.deep.equal(['Aus', 'Automatik', 'Tag', 'Nacht']);
        expect(vars[`${TANK}.values.name`]).to.not.have.any.keys('unit', 'formats');
    });

    it('uses the imperial units if the controller is set to imperial', async () => {
        controller.vars['APPL.CtrlAppl.sParam.hmiRetainData.systemUnit'].value = 'imperial';

        const vars = await parse();

        expect(vars[`${HC}[0].values.flowTemp`].unit).to.equal('°F');
    });

    it('reads the visibility variables with one request', async () => {
        await parse();

        // The first request reads the language, the second one the visibility variables.
        const [, first] = controller.bodies('/var/readWriteVars');
        expect(first.map(({ name }: { name: string }) => name)).to.have.members([
            'APPL.CtrlAppl.sParam.options.systemNumberOfHeatingCircuits',
            'APPL.CtrlAppl.sParam.options.hasHotWaterTank',
            'APPL.CtrlAppl.sParam.options.hasSolar',
            'APPL.CtrlAppl.sParam.options.systemNumberOfHeatingCircuits',
        ]);
    });
});
