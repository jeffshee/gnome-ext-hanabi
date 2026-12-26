// Minimal GJS stubs for the Node test suite. These intentionally model only
// the surface the focused tests execute; they are not a GNOME runtime.

// Renderer/UPower/DBus/MPRIS proxy construction.
export const proxyWrapperCalls = [];

export class FakeDBusProxy {
    constructor(bus, name, objectPath) {
        this.bus = bus;
        this.name = name;
        this.objectPath = objectPath;
    }
}

export const Gio = {
    DBus: {
        session: {name: 'session'},
        system: {name: 'system'},
    },
    DBusProxy: {
        makeProxyWrapper(interfaceXml) {
            proxyWrapperCalls.push(interfaceXml);
            return FakeDBusProxy;
        },
    },
};

// resource:///org/gnome/shell/misc/dbusUtils.js
export const dbusUtils = {
    xml: '<node/>',
    calls: [],
    loadInterfaceXML(name) {
        this.calls.push(name);
        return this.xml;
    },
};

// Shell.GLSLEffect (GNOME 50 only).
export class FakeGLSLEffect {
    constructor() {
        this.snippets = [];
    }

    add_glsl_snippet(hook, declarations, code, isReplace) {
        this.snippets.push({hook, declarations, code, isReplace});
    }
}

// Clutter.ShaderEffect (GNOME 51 path). The structural tests never paint, so
// a bare class is enough; get_texture()/actors are deliberately not modeled.
class FakeShaderEffect {}

export const Clutter = {
    ShaderEffect: FakeShaderEffect,
};

// Cogl snippet descriptor returned by the 51 implementation.
export class FakeSnippet {
    constructor(hook, declarations, post) {
        this.hook = hook;
        this.declarations = declarations;
        this.post = post;
    }
}

export const Cogl = {
    SnippetHook: {
        FRAGMENT: 'fragment',
    },
    Snippet: {
        new(hook, declarations, post) {
            return new FakeSnippet(hook, declarations, post);
        },
    },
};

export const GLib = {
    PRIORITY_DEFAULT: 0,
    SOURCE_REMOVE: false,
    timeout_add() {
        return 1;
    },
    source_remove() {},
};

export const GObject = {
    registerClass(cls) {
        return cls;
    },
};

export const Shell = {
    GLSLEffect: FakeGLSLEffect,
};

// src/logger.ts replacement.
export class Logger {
    debug() {}
    log() {}
    warn() {}
    error() {}
    trace() {}
}

export function getMethods() {
    return [];
}
