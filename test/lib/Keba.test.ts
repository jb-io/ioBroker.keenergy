import { expect } from 'chai';
import Keba from '../../src/lib/Keba';
import { buildConfig, FakeKebaController, installFakeController, useGlobalAdapter, type Config } from '../helpers/fakeKeba';

describe('Keba', () => {
    let controller: FakeKebaController;
    let restore: () => void;

    beforeEach(() => {
        controller = new FakeKebaController();
        restore = installFakeController(controller);
    });
    afterEach(() => restore());

    /**
     * @param config instance configuration
     * @returns a Keba instance talking to the fake controller
     */
    const create = (config: Partial<Config> = {}): Keba => {
        useGlobalAdapter(buildConfig(config));
        return new Keba();
    };

    describe('checkConnection', () => {
        it('is true if the controller tells its time', async () => {
            expect(await create().checkConnection()).to.equal(true);
        });

        it('is false and logs if the controller does not answer', async () => {
            const keba = create();
            const log = useGlobalAdapter(buildConfig());
            controller.failing.add('/dateTime');

            expect(await keba.checkConnection()).to.equal(false);
            expect(log.error.lastCall.args[0]).to.equal('Errors while trying to connect to 192.168.0.30');
        });
    });

    describe('language and unit', () => {
        it('reads the language from the controller once if set to "auto"', async () => {
            const keba = create();

            expect(await keba.getLanguageCode()).to.equal('de');
            expect(await keba.getLanguageCode()).to.equal('de');

            expect(controller.bodies('/var/readWriteVars')).to.have.length(1);
        });

        it('falls back to English if the controller has no language', async () => {
            controller.vars['APPL.CtrlAppl.sParam.hmiRetainData.systemLanguage'].value = '';

            expect(await create().getLanguageCode()).to.equal('en');
        });

        it('uses the configured language without asking the controller', async () => {
            expect(await create({ languageCode: 'fr' }).getLanguageCode()).to.equal('fr');
            expect(controller.requests).to.be.empty;
        });

        it('uses the configured system unit', async () => {
            expect(await create({ systemUnit: 'imperial' }).getSystemUnit()).to.equal('imperial');
            expect(await create().getSystemUnit()).to.equal('ISO');
        });
    });

    describe('units and formats', () => {
        it('maps unit ids to the texts of the system unit and skips empty ones', async () => {
            expect(await create().readAllUnits()).to.deep.equal({ 1: '°C', 2: 'kW' });
            expect(await create({ systemUnit: 'imperial' }).readAllUnits()).to.deep.equal({ 1: '°F', 2: 'BTU/h' });
        });

        it('requests units and formats in the language of the controller', async () => {
            const keba = create();

            await keba.readAllUnits();
            await keba.readAllFormats();

            const urls = controller.requests.map(({ url }) => url);
            expect(urls).to.include('http://192.168.0.30/var/readAllUnits?action=getUnits&languageCode=de');
            expect(urls).to.include('http://192.168.0.30/var/readAllFormats?action=getFormats&languageCode=de');
        });

        it('splits format texts and skips empty ones', async () => {
            expect(await create().readAllFormats()).to.deep.equal({ 5: ['Aus', 'Automatik', 'Tag', 'Nacht'] });
        });
    });

    describe('variables', () => {
        it('reads variables in blocks of 50', async () => {
            const keba = create({ languageCode: 'en' });
            const names = Array.from({ length: 120 }, (_, index) => `APPL.CtrlAppl.sParam.test[${index}]`);

            const result = await keba.readVars(names);

            expect(result.map(({ name }) => name)).to.deep.equal(names);
            expect(controller.bodies('/var/readWriteVars').map(body => body.length)).to.deep.equal([50, 50, 20]);
            expect(controller.requests[0].url).to.equal('http://192.168.0.30/var/readWriteVars?languageCode=en');
        });

        it('requests the attributes only if asked for', async () => {
            const keba = create({ languageCode: 'en' });
            const name = 'APPL.CtrlAppl.sParam.heatCircuit[0].values.flowTemp';

            expect(await keba.readVar(name)).to.deep.equal({ name, value: '35.5' });
            expect((await keba.readVar(name, true)).attributes).to.include({ unitId: '1' });
            expect(controller.bodies('/var/readWriteVars')).to.deep.equal([[{ name }], [{ name, attr: '1' }]]);
        });

        it('writes variables as name/value pairs', async () => {
            const keba = create();

            expect(await keba.writeVars({ 'APPL.a': '1', 'APPL.b': 'true' })).to.equal(true);

            expect(controller.bodies('/var/readWriteVars')).to.deep.equal([
                [
                    { name: 'APPL.a', value: '1' },
                    { name: 'APPL.b', value: 'true' },
                ],
            ]);
        });

        it('reads the mask tree only once', async () => {
            const keba = create();

            await keba.readMaskTreeGetContent();
            const content = await keba.readMaskTreeGetContent();

            expect(content).to.include('<maskTree>');
            expect(controller.bodies('/readMaskTree')).to.deep.equal([{ filename: 'DetailMask.xml' }]);
        });
    });
});
