import test from 'node:test';
import assert from 'node:assert/strict';
import { inkColor } from '../src/utils/inkColor.ts';

test('Keep the supplied colour and choose readable lettering', () => {
    assert.deepEqual(inkColor('White', '#fff'), { backgroundColor: '#ffffff', color: '#000' });
    assert.deepEqual(inkColor('Black', ' 101010 '), { backgroundColor: '#101010', color: '#fff' });
    assert.equal(inkColor('Magenta', '#EC008C').color, '#000');
    assert.equal(inkColor('Cyan', '#004').color, '#fff');
    assert.equal(inkColor('Yellow', '#FFF200').color, '#000');
});

test('Handle missing and invalid swatches', () => {
    assert.equal(inkColor('Cyan', null).backgroundColor, '#00AEEF');
    assert.equal(inkColor('Other', 'transparent').backgroundColor, '#808080');
});
