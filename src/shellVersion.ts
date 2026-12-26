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

export type EffectImplementation = 'gls' | 'shader';

// GNOME Shell's PACKAGE_VERSION is normally a plain "major.minor" string.
// Parse the major component strictly so prerelease/odd versions do not get
// misclassified; callers decide how to handle an unknown version.
export function parseShellMajorVersion(version: string): number | null {
    const match = /^(\d+)(?:\.|$)/.exec(version.trim());
    if (!match)
        return null;
    const major = Number(match[1]);
    return Number.isSafeInteger(major) ? major : null;
}

export function selectEffectImplementation(version: string): EffectImplementation {
    const major = parseShellMajorVersion(version);
    // GNOME 51 removed Shell.GLSLEffect. Unknown/future versions are assumed
    // to use the Clutter.ShaderEffect path.
    if (major === null || major >= 51)
        return 'shader';
    return 'gls';
}
