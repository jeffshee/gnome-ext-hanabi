import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const metadataPath = path.join(process.cwd(), 'src', 'metadata.json.in');

function renderMetadata() {
    const template = fs.readFileSync(metadataPath, 'utf8');
    const rendered = template
        .replaceAll('@uuid@', 'hanabi-extension@jeffshee.github.io')
        .replaceAll('@settings_schema@', 'io.github.jeffshee.hanabi-extension')
        .replaceAll('@version@', '1');
    return JSON.parse(rendered);
}

test('metadata lists exactly GNOME 50 and 51', () => {
    const metadata = renderMetadata();
    assert.deepEqual(metadata['shell-version'], ['50', '51']);
    assert.equal(new Set(metadata['shell-version']).size, 2);
});

test('metadata placeholders are substituted with non-empty values', () => {
    const metadata = renderMetadata();
    assert.ok(metadata.uuid);
    assert.ok(metadata['gettext-domain']);
    assert.ok(metadata['settings-schema']);
    assert.equal(typeof metadata.version, 'number');
});

test('metadata keeps the session modes used by the extension', () => {
    const metadata = renderMetadata();
    assert.deepEqual(metadata['session-modes'], ['user', 'unlock-dialog']);
});
