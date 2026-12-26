// Builds and runs the focused Node test suite. GNOME/GJS modules are replaced
// by per-specifier virtual stubs so no GNOME installation is required.

import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import * as esbuild from 'esbuild';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(testsDir, '..');
const buildDir = path.join(testsDir, '.build');

const giStubs = new Map([
    ['gi://Clutter', 'Clutter'],
    ['gi://Cogl', 'Cogl'],
    ['gi://GLib', 'GLib'],
    ['gi://GObject', 'GObject'],
    ['gi://Shell', 'Shell'],
    ['gi://Gio', 'Gio'],
]);

const resourceStubs = new Map([
    ['resource:///org/gnome/shell/misc/config.js', 'config'],
    ['resource:///org/gnome/shell/misc/dbusUtils.js', 'dbusUtils'],
]);

const stubsImport = "import {Clutter, Cogl, GLib, GObject, Shell, Gio, dbusUtils, Logger, getMethods} from './tests/stubs.js';\n";

const stubPlugin = {
    name: 'hanabi-gjs-stubs',
    setup(build) {
        build.onResolve({filter: /^gi:\/\//}, args => {
            if (!giStubs.has(args.path))
                throw new Error(`No test stub for ${args.path}`);
            return {path: args.path, namespace: 'hanabi-gi'};
        });

        build.onResolve({filter: /^resource:\/\//}, args => {
            if (!resourceStubs.has(args.path))
                throw new Error(`No test stub for ${args.path}`);
            return {path: args.path, namespace: 'hanabi-resource'};
        });

        // Only alias the source logger, not arbitrary logger.js files.
        build.onResolve({filter: /^\.\/logger\.js$/}, args => {
            if (args.importer.startsWith(path.join(root, 'src') + path.sep))
                return {path: 'logger', namespace: 'hanabi-logger'};
            return null;
        });

        build.onLoad({filter: /.*/, namespace: 'hanabi-gi'}, args => {
            const name = giStubs.get(args.path);
            return {
                contents: `${stubsImport}export default ${name};\n`,
                resolveDir: root,
                loader: 'js',
            };
        });

        build.onLoad({filter: /.*/, namespace: 'hanabi-resource'}, args => {
            const kind = resourceStubs.get(args.path);
            if (kind === 'config') {
                return {
                    contents: "export const PACKAGE_VERSION = '51.2';\n",
                    resolveDir: root,
                    loader: 'js',
                };
            }
            return {
                contents: `${stubsImport}export function loadInterfaceXML(name) {\n    return dbusUtils.loadInterfaceXML(name);\n}\n`,
                resolveDir: root,
                loader: 'js',
            };
        });

        build.onLoad({filter: /.*/, namespace: 'hanabi-logger'}, () => ({
            contents: `${stubsImport}export {Logger, getMethods};\n`,
            resolveDir: root,
            loader: 'js',
        }));
    },
};

fs.rmSync(buildDir, {recursive: true, force: true});
fs.mkdirSync(buildDir, {recursive: true});

const testFiles = fs
    .readdirSync(testsDir)
    .filter(name => name.endsWith('.test.mjs'))
    .sort();

await Promise.all(
    testFiles.map(file =>
        esbuild.build({
            entryPoints: [path.join(testsDir, file)],
            outfile: path.join(buildDir, file),
            bundle: true,
            platform: 'node',
            format: 'esm',
            target: 'node20',
            plugins: [stubPlugin],
            logLevel: 'warning',
        })
    )
);

const result = spawnSync(
    process.execPath,
    ['--test', ...testFiles.map(file => path.join(buildDir, file))],
    {stdio: 'inherit'}
);

process.exit(result.status ?? 1);
