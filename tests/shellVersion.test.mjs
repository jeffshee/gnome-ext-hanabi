import assert from 'node:assert/strict';
import test from 'node:test';

import {
    parseShellMajorVersion,
    selectEffectImplementation,
} from '../src/shellVersion.ts';

test('parseShellMajorVersion extracts the major component', () => {
    assert.equal(parseShellMajorVersion('50'), 50);
    assert.equal(parseShellMajorVersion('50.0'), 50);
    assert.equal(parseShellMajorVersion('51.2'), 51);
    assert.equal(parseShellMajorVersion('51.alpha'), 51);
    assert.equal(parseShellMajorVersion(' 52.0 '), 52);
});

test('parseShellMajorVersion rejects unknown or unsafe versions', () => {
    assert.equal(parseShellMajorVersion(''), null);
    assert.equal(parseShellMajorVersion('fifty'), null);
    assert.equal(parseShellMajorVersion('51beta'), null);
    assert.equal(parseShellMajorVersion('999999999999999999999'), null);
});

test('selectEffectImplementation keeps GNOME 50 on GLSLEffect', () => {
    assert.equal(selectEffectImplementation('50'), 'gls');
    assert.equal(selectEffectImplementation('50.7'), 'gls');
});

test('selectEffectImplementation uses ShaderEffect on 51 and unknown versions', () => {
    assert.equal(selectEffectImplementation('51.0'), 'shader');
    assert.equal(selectEffectImplementation('51.2'), 'shader');
    assert.equal(selectEffectImplementation('52.0'), 'shader');
    assert.equal(selectEffectImplementation('not-a-version'), 'shader');
    assert.equal(selectEffectImplementation(''), 'shader');
});
