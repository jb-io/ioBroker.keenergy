import { expect } from 'chai';
import KebaStateTransformer from '../../src/lib/KebaStateTransformer';

describe('KebaStateTransformer', () => {
    const transformer = new KebaStateTransformer();

    describe('transformNameToId', () => {
        it('turns array indices into id segments', () => {
            expect(transformer.transformNameToId('APPL.CtrlAppl.sParam.heatCircuit[1].values.flowTemp')).to.equal(
                'APPL.CtrlAppl.sParam.heatCircuit.1.values.flowTemp',
            );
        });

        it('handles nested indices', () => {
            expect(
                transformer.transformNameToId('APPL.CtrlAppl.sParam.hotWaterTank[0].param.weekTimer.day[6].enableTime[2].stop'),
            ).to.equal('APPL.CtrlAppl.sParam.hotWaterTank.0.param.weekTimer.day.6.enableTime.2.stop');
        });

        it('keeps names without index', () => {
            expect(transformer.transformNameToId('APPL.CtrlAppl.sParam.options.hasSolar')).to.equal(
                'APPL.CtrlAppl.sParam.options.hasSolar',
            );
        });
    });

    describe('transformVarToSate', () => {
        it('maps the variable types to state types', () => {
            const types = ['numeric', 'bool', 'enum', 'text'].map(
                type => transformer.transformVarToSate('x', { name: 'x', type, writable: false }).common.type,
            );

            expect(types).to.deep.equal(['number', 'boolean', 'string', 'string']);
        });

        it('builds a read-only state with the variable name and type in native', () => {
            const state = transformer.transformVarToSate('APPL.x', { name: 'APPL.x', type: 'text', writable: false });

            expect(state).to.deep.equal({
                type: 'state',
                common: { name: 'APPL.x', type: 'string', role: 'value', read: true, write: false },
                native: { name: 'APPL.x', type: 'text' },
            });
        });

        it('uses long text, unit and limits', () => {
            const state = transformer.transformVarToSate('APPL.t', {
                name: 'APPL.t',
                type: 'numeric',
                writable: true,
                unit: '°C',
                attributes: { longText: 'Raumsolltemperatur', upperLimit: '30', lowerLimit: '10' },
            });

            expect(state.common).to.deep.equal({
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

        it('turns formats into states and names empty entries', () => {
            const state = transformer.transformVarToSate('APPL.m', {
                name: 'APPL.m',
                type: 'enum',
                writable: true,
                formats: ['Aus', '', 'Tag'],
            });

            expect(state.common.states).to.deep.equal({ 0: 'Aus', 1: 'UNDEFINED (1)', 2: 'Tag' });
        });

        it('ignores empty limits', () => {
            const state = transformer.transformVarToSate('APPL.t', {
                name: 'APPL.t',
                type: 'numeric',
                writable: true,
                attributes: { upperLimit: '', lowerLimit: '' },
            });

            expect(state.common).to.not.have.any.keys('min', 'max');
        });
    });
});
