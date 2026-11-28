import { expect } from 'chai';
import KebaClient from '../../src/lib/KebaClient';
import { FakeKebaController, installFakeController, useGlobalAdapter, type LogStubs } from '../helpers/fakeKeba';

describe('KebaClient', () => {
    let controller: FakeKebaController;
    let restore: () => void;
    let log: LogStubs;
    let client: KebaClient;

    beforeEach(() => {
        controller = new FakeKebaController();
        restore = installFakeController(controller);
        log = useGlobalAdapter();
        client = new KebaClient();
    });
    afterEach(() => restore());

    it('posts to the configured host with a timeout of 3 s', async () => {
        await client.getDateTime();

        expect(controller.requests[0]).to.deep.include({
            url: 'http://192.168.0.30/dateTime?action=getDateTime',
            timeout: 3000,
        });
    });

    it('reads language and system unit', async () => {
        expect(await client.getLanguageCode()).to.equal('de');
        expect(await client.getSystemUnit()).to.equal('ISO');
        expect(controller.bodies('/var/readWriteVars')).to.deep.equal([
            { name: 'APPL.CtrlAppl.sParam.hmiRetainData.systemLanguage' },
            { name: 'APPL.CtrlAppl.sParam.hmiRetainData.systemUnit' },
        ]);
    });

    it('unwraps units, formats and the mask tree', async () => {
        expect(await client.readAllUnits('de')).to.have.length(3);
        expect(await client.readAllFormats('de')).to.have.length(2);
        expect(await client.readMaskTreeGetContent()).to.match(/^<\?xml/);
    });

    describe('on errors', () => {
        beforeEach(() => {
            for (const path of ['/dateTime', '/var/readWriteVars', '/var/readAllUnits', '/var/readAllFormats', '/readMaskTree']) {
                controller.failing.add(path);
            }
        });

        it('resolves with empty values instead of rejecting', async () => {
            expect(await client.getDateTime()).to.equal(null);
            expect(await client.getLanguageCode()).to.equal(null);
            expect(await client.getSystemUnit()).to.equal(null);
            expect(await client.readAllUnits('de')).to.deep.equal([]);
            expect(await client.readAllFormats('de')).to.deep.equal([]);
            expect(await client.readMaskTreeGetContent()).to.equal('');
            expect(await client.readVars('de', [{ name: 'APPL.a' }])).to.deep.equal([]);
            expect(await client.writeVars([{ name: 'APPL.a', value: '1' }])).to.equal(false);
        });

        it('logs the failed request and the affected variables', async () => {
            await client.writeVars([{ name: 'APPL.a', value: '1' }]);

            const errors = log.error.getCalls().map(call => call.args[0] as string);
            expect(errors[0]).to.equal(
                'POST http://192.168.0.30/var/readWriteVars?action=set (error) Request failed with status code 500',
            );
            expect(errors[1]).to.equal('Failed writing vars (1): \n"["APPL.a"]');
        });
    });
});
