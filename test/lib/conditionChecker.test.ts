import { expect } from 'chai';
import checkCondition from '../../src/lib/conditionChecker';
import { useGlobalAdapter, type LogStubs } from '../helpers/fakeKeba';

describe('conditionChecker', () => {
    let log: LogStubs;
    beforeEach(() => {
        log = useGlobalAdapter();
    });

    describe('without expression', () => {
        it('takes booleans as they are', () => {
            expect(checkCondition(true)).to.equal(true);
            expect(checkCondition(false)).to.equal(false);
        });

        it('takes positive numbers as true', () => {
            expect(checkCondition(1)).to.equal(true);
            expect(checkCondition(0)).to.equal(false);
            expect(checkCondition(-1)).to.equal(false);
        });

        it('rejects text with a warning', () => {
            expect(checkCondition('yes')).to.equal(false);
            expect(log.warn.calledOnceWith('Could not interpret yes as boolean value!')).to.equal(true);
        });
    });

    for (const [expression, value, expected] of [
        ['true', true, true],
        ['TRUE', false, false],
        ['false', false, true],
        ['false', 0, false],
        ['2', 2, true],
        ['-1', -1, true],
        ['2', 3, false],
        ['val=0', 0, true],
        ['val=0', 1, false],
        ['!=0', 1, true],
        ['!=0', 0, false],
        ['>0', 2, true],
        ['>0', 0, false],
        ['<5', 4, true],
        ['<5', 5, false],
        ['>-5', -4, true],
        ['(val=2)', 2, true],
        ['(val=1)|(val=2)', 2, true],
        ['(val=1)|(val=2)', 1, true],
        ['(val=1)|(val=2)', 3, false],
        ['(val=1)|(val=2)|(val=3)', 3, true],
    ] as const) {
        it(`evaluates "${expression}" for ${JSON.stringify(value)} as ${expected}`, () => {
            expect(checkCondition(value, expression)).to.equal(expected);
        });
    }

    it('compares strictly, "1" is not 1', () => {
        expect(checkCondition('1', 'val=1')).to.equal(false);
    });

    it('rejects unknown expressions with a warning', () => {
        expect(checkCondition(1, '>=1')).to.equal(false);
        expect(log.warn.calledOnceWith('Could not interpret >=1 as expression!')).to.equal(true);
    });
});
