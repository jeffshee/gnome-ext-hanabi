import assert from 'node:assert/strict';
import test from 'node:test';

import {
    DBusWrapper,
    MprisWrapper,
    RendererWrapper,
    UPowerWrapper,
} from '../src/dbus.ts';
import {
    APPLICATION_ID,
    RENDERER_OBJECT_PATH,
} from '../src/constants.ts';
import {
    dbusUtils,
    FakeDBusProxy,
    Gio,
    proxyWrapperCalls,
} from './stubs.js';

function lastProxyCall() {
    return proxyWrapperCalls[proxyWrapperCalls.length - 1];
}

test('renderer proxy is constructed with new on the session bus', () => {
    proxyWrapperCalls.length = 0;
    const wrapper = new RendererWrapper();

    assert.ok(wrapper.proxy instanceof FakeDBusProxy);
    assert.equal(wrapper.proxy.bus, Gio.DBus.session);
    assert.equal(wrapper.proxy.name, APPLICATION_ID);
    assert.equal(wrapper.proxy.objectPath, RENDERER_OBJECT_PATH);
    assert.match(lastProxyCall(), /<interface name="io\.github\.jeffshee\.HanabiRenderer">/);
    assert.match(lastProxyCall(), /<method name="setPlay"\/>/);
});

test('UPower proxy is constructed with new on the system bus', () => {
    proxyWrapperCalls.length = 0;
    dbusUtils.calls.length = 0;
    dbusUtils.xml = '<upower/>';

    const wrapper = new UPowerWrapper();

    assert.ok(wrapper.proxy instanceof FakeDBusProxy);
    assert.equal(wrapper.proxy.bus, Gio.DBus.system);
    assert.equal(wrapper.proxy.name, 'org.freedesktop.UPower');
    assert.equal(
        wrapper.proxy.objectPath,
        '/org/freedesktop/UPower/devices/DisplayDevice'
    );
    assert.deepEqual(dbusUtils.calls, ['org.freedesktop.UPower.Device']);
    assert.equal(lastProxyCall(), '<upower/>');
});

test('freedesktop D-Bus proxy is constructed with new on the session bus', () => {
    proxyWrapperCalls.length = 0;
    dbusUtils.calls.length = 0;
    dbusUtils.xml = '<dbus/>';

    const wrapper = new DBusWrapper();

    assert.ok(wrapper.proxy instanceof FakeDBusProxy);
    assert.equal(wrapper.proxy.bus, Gio.DBus.session);
    assert.equal(wrapper.proxy.name, 'org.freedesktop.DBus');
    assert.equal(wrapper.proxy.objectPath, '/org/freedesktop/DBus');
    assert.deepEqual(dbusUtils.calls, ['org.freedesktop.DBus']);
    assert.equal(lastProxyCall(), '<dbus/>');
});

test('MPRIS proxy is constructed with new for the player name', () => {
    proxyWrapperCalls.length = 0;
    dbusUtils.calls.length = 0;
    dbusUtils.xml = '<mpris/>';

    const wrapper = new MprisWrapper('org.mpris.MediaPlayer2.player');

    assert.ok(wrapper.proxy instanceof FakeDBusProxy);
    assert.equal(wrapper.proxy.bus, Gio.DBus.session);
    assert.equal(wrapper.proxy.name, 'org.mpris.MediaPlayer2.player');
    assert.equal(wrapper.proxy.objectPath, '/org/mpris/MediaPlayer2');
    assert.deepEqual(dbusUtils.calls, ['org.mpris.MediaPlayer2.Player']);
    assert.equal(lastProxyCall(), '<mpris/>');
});

test('missing interface XML throws a clear error', () => {
    const previousXml = dbusUtils.xml;
    dbusUtils.xml = null;
    try {
        assert.throws(
            () => new UPowerWrapper(),
            new Error('D-Bus interface XML could not be loaded')
        );
        assert.throws(
            () => new DBusWrapper(),
            new Error('D-Bus interface XML could not be loaded')
        );
        assert.throws(
            () => new MprisWrapper('org.mpris.MediaPlayer2.player'),
            new Error('D-Bus interface XML could not be loaded')
        );
    } finally {
        dbusUtils.xml = previousXml;
    }
});
