import assert from 'node:assert/strict';
import test from 'node:test';

import {createRoundedCornersEffectClass} from '../src/roundedCornersEffect.ts';
import {
    Clutter,
    Cogl,
    FakeGLSLEffect,
    FakeSnippet,
} from './stubs.js';

function prototypeMethods(cls) {
    return Object.getOwnPropertyNames(cls.prototype);
}

test('GLS factory keeps the GNOME 50 Shell.GLSLEffect implementation', () => {
    const Effect = createRoundedCornersEffectClass('gls');

    assert.ok(Effect.prototype instanceof FakeGLSLEffect);
    const methods = prototypeMethods(Effect);
    assert.ok(methods.includes('vfunc_build_pipeline'));
    assert.ok(!methods.includes('vfunc_get_static_snippet'));

    const effect = new Effect();
    effect.vfunc_build_pipeline();

    assert.equal(effect.snippets.length, 1);
    const [snippet] = effect.snippets;
    assert.equal(snippet.hook, Cogl.SnippetHook.FRAGMENT);
    assert.equal(snippet.isReplace, false);
    assert.match(snippet.declarations, /uniform vec4 bounds/);
    assert.match(snippet.code, /rounded_rect_coverage/);
});

test('shader factory uses Clutter.ShaderEffect and a static snippet', () => {
    const Effect = createRoundedCornersEffectClass('shader');

    assert.ok(Effect.prototype instanceof Clutter.ShaderEffect);
    const methods = prototypeMethods(Effect);
    assert.ok(methods.includes('vfunc_get_static_snippet'));
    assert.ok(!methods.includes('vfunc_build_pipeline'));

    const effect = new Effect();
    const snippet = effect.vfunc_get_static_snippet();

    assert.ok(snippet instanceof FakeSnippet);
    assert.equal(snippet.hook, Cogl.SnippetHook.FRAGMENT);
    assert.match(snippet.declarations, /uniform vec4 bounds/);
    assert.match(snippet.post, /rounded_rect_coverage/);
});

test('both implementations share the same shader source', () => {
    const glsEffect = new (createRoundedCornersEffectClass('gls'))();
    glsEffect.vfunc_build_pipeline();
    const glsSnippet = glsEffect.snippets[0];

    const shaderEffect = new (createRoundedCornersEffectClass('shader'))();
    const shaderSnippet = shaderEffect.vfunc_get_static_snippet();

    assert.equal(shaderSnippet.declarations, glsSnippet.declarations);
    assert.equal(shaderSnippet.post, glsSnippet.code);
});

test('both implementations expose the public effect API', () => {
    for (const implementation of ['gls', 'shader']) {
        const Effect = createRoundedCornersEffectClass(implementation);
        for (const method of [
            'setBounds',
            'setClipRadius',
            'setBorderStroke',
            'setBorderColor',
            'vfunc_paint_target',
        ]) {
            assert.equal(
                typeof Effect.prototype[method],
                'function',
                `${implementation} is missing ${method}`
            );
        }
    }
});
