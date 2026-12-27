// Copyright (C) 2026 Jeff Shee <jeffshee8969@gmail.com> and contributors
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.
//
// SPDX-License-Identifier: GPL-3.0-or-later

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Gio from 'gi://Gio';
import UPower from 'gi://UPowerGlib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Logger} from './logger.js';
import {DBusWrapper, MprisWrapper, UPowerWrapper} from './dbus.js';
import {APPLICATION_ID} from './constants.js';
import type {PlaybackState} from './playbackState.js';
import type HanabiExtension from './extension.js';

const logger = new Logger('autoPause');

export class AutoPause {
    private playbackState: PlaybackState;
    private modules: AutoPauseModule[];

    constructor(extension: HanabiExtension) {
        this.playbackState = extension.getPlaybackState();

        const settings = extension.getSettings();
        this.modules = [
            new PauseOnMaximizeOrFullscreenModule(settings),
            new PauseOnFocusModule(settings),
            new PauseOnBatteryModule(settings),
            new PauseOnMprisPlayingModule(settings),
        ];
        this.modules.forEach(module =>
            module.connect('updated', () => this.eval())
        );
    }

    enable(): void {
        this.modules.forEach(module => module.enable());
    }

    eval(): void {
        if (this.modules.some(module => module.shouldAutoPause()))
            this.playbackState.autoPause();
        else
            this.playbackState.autoPlay();
    }

    disable(): void {
        this.modules.forEach(module => module.disable());
    }
}

// ---------------------------------------------------------------------------
// Base class
// ---------------------------------------------------------------------------

const AutoPauseModule = GObject.registerClass(
    {
        Signals: {updated: {}},
    },
    class AutoPauseModule extends GObject.Object {
        protected settings: Gio.Settings;
        protected logger: Logger;

        constructor(settings: Gio.Settings, moduleName?: string) {
            super();
            this.settings = settings;
            this.logger = moduleName
                ? new Logger(`autoPause::${moduleName}`)
                : logger;
        }

        enable(): void { }

        protected update(): void {
            this.emit('updated');
        }

        shouldAutoPause(): boolean {
            return false;
        }

        disable(): void { }
    }
);

type AutoPauseModule = InstanceType<typeof AutoPauseModule>;

// ---------------------------------------------------------------------------
// Pause On Maximize Or Fullscreen
// ---------------------------------------------------------------------------

const PauseOnMaximizeOrFullscreenMode = Object.freeze({
    never: 0,
    anyMonitor: 1,
    allMonitors: 2,
});

interface WindowEntry {
    metaWindow: Meta.Window;
    signals: number[];
}

const PauseOnMaximizeOrFullscreenModule = GObject.registerClass(
    class PauseOnMaximizeOrFullscreenModule extends AutoPauseModule {
        private states: {
            maximizedOrFullscreenOnAnyMonitor: boolean;
            maximizedOrFullscreenOnAllMonitors: boolean;
            inOverview: boolean;
            onLockScreen: boolean;
        };

        private conditions: { pauseOnMaximizeOrFullscreen: number };
        private workspaceManager: Meta.WorkspaceManager | null;
        private activeWorkspace: Meta.Workspace | null;
        private activeWorkspaceChangedId: number | null;
        private windows: WindowEntry[];
        private windowAddedId: number | null;
        private windowRemovedId: number | null;
        private overviewShowingId: number | null;
        private overviewHiddenId: number | null;
        private sessionModeUpdatedId: number | null;
        private showingDesktopChangedId: number | null;

        constructor(settings: Gio.Settings) {
            super(settings, 'maximizeOrFullscreen');
            this.states = {
                maximizedOrFullscreenOnAnyMonitor: false,
                maximizedOrFullscreenOnAllMonitors: false,
                inOverview: false,
                onLockScreen: false,
            };
            this.conditions = {
                pauseOnMaximizeOrFullscreen: this.settings.get_int(
                    'pause-on-maximize-or-fullscreen'
                ),
            };
            this.settings.connect(
                'changed::pause-on-maximize-or-fullscreen',
                () => {
                    this.conditions.pauseOnMaximizeOrFullscreen =
                        this.settings.get_int('pause-on-maximize-or-fullscreen');
                    this.update();
                }
            );

            this.workspaceManager = null;
            this.activeWorkspace = null;
            this.activeWorkspaceChangedId = null;
            this.windows = [];
            this.windowAddedId = null;
            this.windowRemovedId = null;
            this.overviewShowingId = null;
            this.overviewHiddenId = null;
            this.sessionModeUpdatedId = null;
            this.showingDesktopChangedId = null;
        }

        override enable(): void {
            this.overviewShowingId = Main.overview.connect('showing', () => {
                this.logger.debug('overview showing');
                this.update();
            });
            this.overviewHiddenId = Main.overview.connect('hidden', () => {
                this.logger.debug('overview hidden');
                this.update();
            });
            this.sessionModeUpdatedId = Main.sessionMode.connect('updated', () => {
                this.update();
            });

            this.workspaceManager = global.workspace_manager;
            this.activeWorkspace = this.workspaceManager.get_active_workspace();
            this.activeWorkspaceChangedId = this.workspaceManager.connect(
                'active-workspace-changed',
                (wm: Meta.WorkspaceManager) => this.onActiveWorkspaceChanged(wm)
            );
            // The show-desktop shortcut hides windows without minimizing them,
            // so no per-window signal fires; watch the workspace-level signal.
            this.showingDesktopChangedId = this.workspaceManager.connect(
                'showing-desktop-changed',
                () => {
                    this.logger.debug('showing-desktop changed');
                    this.update();
                }
            );

            this.activeWorkspace
                .list_windows()
                .forEach(w => this.onWindowAdded(w, false));
            this.windowAddedId = this.activeWorkspace.connect(
                'window-added',
                (_workspace: Meta.Workspace, window: Meta.Window) => this.onWindowAdded(window)
            );
            this.windowRemovedId = this.activeWorkspace.connect(
                'window-removed',
                (_workspace: Meta.Workspace, window: Meta.Window) => this.onWindowRemoved(window)
            );

            this.update();
        }

        private onWindowAdded(metaWindow: Meta.Window, doUpdate = true): void {
            if (metaWindow.title?.includes(APPLICATION_ID) || metaWindow.skip_taskbar)
                return;

            const signals: number[] = [];
            signals.push(metaWindow.connect('notify::maximized-horizontally', () => {
                this.logger.debug('maximized-horizontally changed');
                this.update();
            }));
            signals.push(metaWindow.connect('notify::maximized-vertically', () => {
                this.logger.debug('maximized-vertically changed');
                this.update();
            }));
            signals.push(metaWindow.connect('notify::fullscreen', () => {
                this.logger.debug('fullscreen changed');
                this.update();
            }));
            signals.push(metaWindow.connect('notify::minimized', () => {
                this.logger.debug('minimized changed');
                this.update();
            }));
            // Bug fix: the renderer window may have a null title when first mapped
            // (Wayland hasn't propagated the title yet). We watch for title changes
            // to remove it from tracking once it's identified as the renderer.
            signals.push(
                metaWindow.connect('notify::title', () => {
                    this.logger.debug('title changed');
                    if (metaWindow.title?.includes(APPLICATION_ID) || metaWindow.skip_taskbar)
                        this.removeTrackedWindow(metaWindow);
                    else
                        this.update();
                })
            );
            this.windows.push({metaWindow, signals});
            this.logger.debug(`Window ${metaWindow.title} added`);
            if (doUpdate)
                this.update();
        }

        private removeTrackedWindow(metaWindow: Meta.Window): void {
            this.windows = this.windows.filter(window => {
                if (window.metaWindow === metaWindow) {
                    window.signals.forEach(signal => metaWindow.disconnect(signal));
                    return false;
                }
                return true;
            });
            this.logger.debug(`Window ${metaWindow.title} removed`);
            this.update();
        }

        private onWindowRemoved(metaWindow: Meta.Window): void {
            if (metaWindow.title?.includes(APPLICATION_ID) || metaWindow.skip_taskbar)
                return;

            this.removeTrackedWindow(metaWindow);
        }

        private onActiveWorkspaceChanged(workspaceManager: Meta.WorkspaceManager): void {
            this.windows.forEach(({metaWindow, signals}) => {
                signals.forEach(signal => metaWindow.disconnect(signal));
            });
            this.windows = [];

            if (this.windowAddedId && this.activeWorkspace) {
                this.activeWorkspace.disconnect(this.windowAddedId);
                this.windowAddedId = null;
            }
            if (this.windowRemovedId && this.activeWorkspace) {
                this.activeWorkspace.disconnect(this.windowRemovedId);
                this.windowRemovedId = null;
            }
            this.activeWorkspace = null;

            this.activeWorkspace = workspaceManager.get_active_workspace();
            this.logger.debug(
                `Active workspace changed to ${this.activeWorkspace.workspace_index}`
            );

            this.activeWorkspace
                .list_windows()
                .forEach(w => this.onWindowAdded(w, false));
            this.windowAddedId = this.activeWorkspace.connect(
                'window-added',
                (_workspace: Meta.Workspace, window: Meta.Window) => this.onWindowAdded(window)
            );
            this.windowRemovedId = this.activeWorkspace.connect(
                'window-removed',
                (_workspace: Meta.Workspace, window: Meta.Window) => this.onWindowRemoved(window)
            );

            this.update();
        }

        override update(): void {
            // showing_on_its_workspace() is false for minimized windows and for
            // windows hidden by the show-desktop shortcut, so neither counts as
            // covering the wallpaper.
            // Also filter windows with null titles: a null-title window is unidentified —
            // it may be the renderer before Wayland has propagated its title to Meta.
            // The notify::title handler in onWindowAdded will remove it once its identity is known.
            const metaWindows = this.windows
                .map(({metaWindow}) => metaWindow)
                .filter(
                    w =>
                        w.title !== null &&
                        !w.title.includes(APPLICATION_ID) &&
                        w.showing_on_its_workspace()
                );

            const monitors = Main.layoutManager.monitors;

            this.states.maximizedOrFullscreenOnAnyMonitor =
                metaWindows.some(w => w.is_maximized() || w.fullscreen);

            const monitorsWithMaximized = metaWindows.reduce<Record<number, boolean>>(
                (acc, w) => {
                    if (w.is_maximized() || w.fullscreen)
                        acc[w.get_monitor()] = true;
                    return acc;
                },
                {}
            );
            this.states.maximizedOrFullscreenOnAllMonitors = monitors.every(
                monitor => monitorsWithMaximized[monitor.index]
            );

            this.states.inOverview = Main.overview.visible;
            this.states.onLockScreen =
                Main.sessionMode.currentMode === 'unlock-dialog';

            super.update();
        }

        override shouldAutoPause(): boolean {
            // Maximized/fullscreen windows don't cover the wallpaper while the
            // overview or the lock screen is shown.
            if (this.states.inOverview || this.states.onLockScreen) {
                this.logger.debug('shouldAutoPause: false (overview or lock screen)');
                return false;
            }

            let res = false;
            if (
                this.conditions.pauseOnMaximizeOrFullscreen ===
                PauseOnMaximizeOrFullscreenMode.anyMonitor &&
                this.states.maximizedOrFullscreenOnAnyMonitor
            )
                res = true;
            if (
                this.conditions.pauseOnMaximizeOrFullscreen ===
                PauseOnMaximizeOrFullscreenMode.allMonitors &&
                this.states.maximizedOrFullscreenOnAllMonitors
            )
                res = true;
            this.logger.debug('shouldAutoPause:', res);
            return res;
        }

        override disable(): void {
            this.workspaceManager?.disconnect(this.activeWorkspaceChangedId!);
            if (this.showingDesktopChangedId !== null)
                this.workspaceManager?.disconnect(this.showingDesktopChangedId);
            this.windows.forEach(({metaWindow, signals}) =>
                signals.forEach(signal => metaWindow.disconnect(signal))
            );
            this.activeWorkspace?.disconnect(this.windowAddedId!);
            this.activeWorkspace?.disconnect(this.windowRemovedId!);

            if (this.overviewShowingId !== null)
                Main.overview.disconnect(this.overviewShowingId);
            if (this.overviewHiddenId !== null)
                Main.overview.disconnect(this.overviewHiddenId);
            if (this.sessionModeUpdatedId !== null)
                Main.sessionMode.disconnect(this.sessionModeUpdatedId);

            this.workspaceManager = null;
            this.activeWorkspace = null;
            this.activeWorkspaceChangedId = null;
            this.windows = [];
            this.windowAddedId = null;
            this.windowRemovedId = null;
            this.overviewShowingId = null;
            this.overviewHiddenId = null;
            this.sessionModeUpdatedId = null;
            this.showingDesktopChangedId = null;
        }
    }
);

// ---------------------------------------------------------------------------
// Pause On Window Focus
// ---------------------------------------------------------------------------

const PauseOnFocusModule = GObject.registerClass(
    class PauseOnFocusModule extends AutoPauseModule {
        private states: { windowFocused: boolean };
        private conditions: { pauseOnFocus: boolean };
        private display: Meta.Display | null;
        private focusWindowChangedId: number | null;
        private trackedWindow: Meta.Window | null;
        private appearsFocusedId: number | null;

        constructor(settings: Gio.Settings) {
            super(settings, 'focus');
            this.states = {windowFocused: false};
            this.conditions = {
                pauseOnFocus: this.settings.get_boolean('pause-on-focus'),
            };
            this.settings.connect('changed::pause-on-focus', () => {
                this.conditions.pauseOnFocus = this.settings.get_boolean('pause-on-focus');
                this.update();
            });

            this.display = null;
            this.focusWindowChangedId = null;
            this.trackedWindow = null;
            this.appearsFocusedId = null;
        }

        override enable(): void {
            this.display = global.display;
            this.focusWindowChangedId = this.display.connect(
                'notify::focus-window',
                () => {
                    this.logger.debug('focus-window changed');
                    this.trackFocusWindow();
                    this.update();
                }
            );
            this.trackFocusWindow();
            this.update();
        }

        private trackFocusWindow(): void {
            if (this.appearsFocusedId && this.trackedWindow) {
                this.trackedWindow.disconnect(this.appearsFocusedId);
                this.appearsFocusedId = null;
                this.trackedWindow = null;
            }

            const focusWindow = this.display?.focus_window;
            if (focusWindow) {
                this.trackedWindow = focusWindow;
                this.appearsFocusedId = focusWindow.connect(
                    'notify::appears-focused',
                    () => {
                        this.logger.debug(`appears-focused changed: ${focusWindow.appears_focused} for ${focusWindow.title}`);
                        this.update();
                    }
                );
            }
        }

        override update(): void {
            const focusWindow = this.display?.focus_window;
            this.states.windowFocused =
                focusWindow !== null &&
                focusWindow !== undefined &&
                focusWindow.appears_focused &&
                !focusWindow.minimized &&
                focusWindow.title !== null &&
                !focusWindow.title.includes(APPLICATION_ID) &&
                !focusWindow.skip_taskbar;

            this.logger.debug(
                `Window focused: ${this.states.windowFocused}, title: ${focusWindow?.title}, appears_focused: ${focusWindow?.appears_focused}`
            );
            super.update();
        }

        override shouldAutoPause(): boolean {
            const res = this.conditions.pauseOnFocus && this.states.windowFocused;
            this.logger.debug('shouldAutoPause:', res);
            return res;
        }

        override disable(): void {
            if (this.focusWindowChangedId && this.display)
                this.display.disconnect(this.focusWindowChangedId);
            if (this.appearsFocusedId && this.trackedWindow)
                this.trackedWindow.disconnect(this.appearsFocusedId);
            this.trackedWindow = null;
            this.display = null;
            this.focusWindowChangedId = null;
            this.appearsFocusedId = null;
        }
    }
);

// ---------------------------------------------------------------------------
// Pause On Battery
// ---------------------------------------------------------------------------

const PauseOnBatteryMode = Object.freeze({
    never: 0,
    lowBattery: 1,
    always: 2,
});

const PauseOnBatteryModule = GObject.registerClass(
    class PauseOnBatteryModule extends AutoPauseModule {
        private states: { onBattery: boolean; lowBattery: boolean };
        private conditions: { pauseOnBattery: number; lowBatteryThreshold: number };
        private upower: UPowerWrapper;

        constructor(settings: Gio.Settings) {
            super(settings, 'battery');
            this.states = {onBattery: false, lowBattery: false};
            this.conditions = {
                pauseOnBattery: this.settings.get_int('pause-on-battery'),
                lowBatteryThreshold: this.settings.get_int('low-battery-threshold'),
            };
            this.settings.connect('changed::pause-on-battery', () => {
                this.conditions.pauseOnBattery = this.settings.get_int('pause-on-battery');
                this.update();
            });
            this.settings.connect('changed::low-battery-threshold', () => {
                this.conditions.lowBatteryThreshold = this.settings.get_int('low-battery-threshold');
                this.update();
            });

            this.upower = new UPowerWrapper();
        }

        override enable(): void {
            this.upower.proxy.connect(
                'g-properties-changed',
                (_proxy: Gio.DBusProxy, properties: GLib.Variant) => {
                    const payload = properties.deep_unpack<Record<string, unknown>>();
                    if (!('State' in payload) && !('Percentage' in payload))
                        return;
                    this.logger.debug(
                        `State ${payload['State']}, Percentage ${payload['Percentage']}`
                    );
                    this.update();
                }
            );
            this.update();
        }

        override update(): void {
            const state = this.upower.getState();
            const percentage = this.upower.getPercentage();

            this.states.onBattery =
                state === UPower.DeviceState.PENDING_DISCHARGE ||
                state === UPower.DeviceState.DISCHARGING;
            this.states.lowBattery =
                this.states.onBattery &&
                percentage <= this.conditions.lowBatteryThreshold;

            super.update();
        }

        override shouldAutoPause(): boolean {
            let res = false;
            if (
                this.conditions.pauseOnBattery === PauseOnBatteryMode.lowBattery &&
                this.states.lowBattery
            )
                res = true;
            if (
                this.conditions.pauseOnBattery === PauseOnBatteryMode.always &&
                this.states.onBattery
            )
                res = true;
            this.logger.debug('shouldAutoPause:', res);
            return res;
        }

        override disable(): void { }
    }
);

// ---------------------------------------------------------------------------
// Pause On MPRIS Playing
// ---------------------------------------------------------------------------

interface MediaPlayerEntry {
    playbackStatus: string;
    mpris: MprisWrapper;
    mprisPropertiesChangedId: number;
}

const PauseOnMprisPlayingModule = GObject.registerClass(
    class PauseOnMprisPlayingModule extends AutoPauseModule {
        private states: { mprisPlaying: boolean };
        private conditions: { pauseOnMprisPlaying: boolean };
        private dbus: DBusWrapper;
        private mediaPlayers: Record<string, MediaPlayerEntry>;
        private nameOwnerChangedId: number | null = null;

        constructor(settings: Gio.Settings) {
            super(settings, 'mpris');
            this.states = {mprisPlaying: false};
            this.conditions = {
                pauseOnMprisPlaying: this.settings.get_boolean('pause-on-mpris-playing'),
            };
            this.settings.connect('changed::pause-on-mpris-playing', () => {
                this.conditions.pauseOnMprisPlaying =
                    this.settings.get_boolean('pause-on-mpris-playing');
                this.update();
            });

            this.dbus = new DBusWrapper();
            this.mediaPlayers = {};
        }

        override enable(): void {
            const mprisNames = this.queryMprisNames();
            mprisNames.forEach(mprisName => {
                this.logger.debug('Media Player found:', mprisName);
                this.addMediaPlayer(mprisName);
            });
            this.logger.debug(this.stringifyMediaPlayers());


            this.nameOwnerChangedId = this.dbus.proxy.connectSignal(
                'NameOwnerChanged',
                (
                    _proxy: Gio.DBusProxy,
                    _sender: string,
                    [name, oldOwner, newOwner]: [string, string, string]
                ) => {
                    if (!name.startsWith('org.mpris.MediaPlayer2.'))
                        return;
                    const mprisName = name;
                    if (oldOwner === '') {
                        this.logger.debug('Media Player created:', mprisName);
                        this.addMediaPlayer(mprisName);
                    } else if (newOwner === '') {
                        this.logger.debug('Media Player destroyed:', mprisName);
                        this.removeMediaPlayer(mprisName);
                    }
                    this.logger.debug(this.stringifyMediaPlayers());
                    this.update();
                }
            );

            this.update();
        }

        private addMediaPlayer(mprisName: string): void {
            // Tracked as 'Stopped' until the proxy has loaded the real status.
            const mpris: MprisWrapper = new MprisWrapper(mprisName, error => {
                if (this.mediaPlayers[mprisName]?.mpris !== mpris)
                    return;
                if (error) {
                    this.logger.debug(`Failed to connect to ${mprisName}:`, (error as Error).message);
                    return;
                }
                this.mediaPlayers[mprisName].playbackStatus = mpris.getPlaybackStatus();
                this.logger.debug(this.stringifyMediaPlayers());
                this.update();
            });
            const handler = this.mprisPropertiesChangedFactory(mprisName);
            const mprisPropertiesChangedId = mpris.proxy.connect('g-properties-changed', handler);
            this.mediaPlayers[mprisName] = {
                playbackStatus: 'Stopped',
                mpris,
                mprisPropertiesChangedId,
            };
        }

        private removeMediaPlayer(mprisName: string): void {
            const entry = this.mediaPlayers[mprisName];
            if (!entry)
                return;
            entry.mpris.cancel();
            entry.mpris.proxy.disconnect(entry.mprisPropertiesChangedId);
            delete this.mediaPlayers[mprisName];
        }

        private queryMprisNames(): string[] {
            try {
                const [names] = this.dbus.listNames();
                return names.filter(name => name.startsWith('org.mpris.MediaPlayer2.'));
            } catch (e) {
                this.logger.error('Error:', (e as Error).message);
            }
            return [];
        }

        private mprisPropertiesChangedFactory(
            mprisName: string
        ): (_proxy: Gio.DBusProxy, properties: GLib.Variant) => void {
            return (_proxy, properties) => {
                const payload = properties.deep_unpack<Record<string, GLib.Variant>>();
                if (!('PlaybackStatus' in payload))
                    return;
                this.mediaPlayers[mprisName].playbackStatus =
                    payload['PlaybackStatus'].deep_unpack() as string;
                this.logger.debug(this.stringifyMediaPlayers());
                this.update();
            };
        }

        private stringifyMediaPlayers(): string {
            const summary = Object.fromEntries(
                Object.entries(this.mediaPlayers).map(([key, value]) => [
                    key,
                    {playbackStatus: value.playbackStatus},
                ])
            );
            return JSON.stringify(summary, null, 2);
        }

        override update(): void {
            this.states.mprisPlaying = Object.values(this.mediaPlayers).some(
                p => p.playbackStatus === 'Playing'
            );
            super.update();
        }

        override shouldAutoPause(): boolean {
            const res = this.conditions.pauseOnMprisPlaying && this.states.mprisPlaying;
            this.logger.debug('shouldAutoPause:', res);
            return res;
        }

        override disable(): void {
            // Otherwise the handler outlives the extension and keeps tracking new players.
            if (this.nameOwnerChangedId !== null) {
                this.dbus.proxy.disconnectSignal(this.nameOwnerChangedId);
                this.nameOwnerChangedId = null;
            }
            Object.keys(this.mediaPlayers).forEach(mprisName => this.removeMediaPlayer(mprisName));
        }
    }
);
