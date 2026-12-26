import assert from 'node:assert/strict';
import test from 'node:test';

import {Shell} from './stubs.js';

// This file is bundled separately from the structural tests. The module under
// test must be imported only after Shell.GLSLEffect is removed, otherwise the
// ESM cache would make this regression check vacuous.
test('shader implementation loads when Shell.GLSLEffect is unavailable', async () => {
    const original = Shell.GLSLEffect;
    Shell.GLSLEffect = undefined;
    try {
        const effectModule = await import('../src/roundedCornersEffect.ts');

        assert.equal(effectModule.selectedEffectImplementation, 'shader');
        const Effect = effectModule.createRoundedCornersEffectClass('shader');
        const effect = new Effect();
        assert.equal(typeof effect.setBounds, 'function');
        assert.equal(
            effect.vfunc_get_static_snippet().hook,
            'fragment'
        );
    } finally {
        Shell.GLSLEffect = original;
    }
});
