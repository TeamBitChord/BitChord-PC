// Vendored from Beautiful Lyrics (https://github.com/sobrycen/beautiful-lyrics),
// used with the project owner's permission. Original author: SoCalifornian.
// @ts-nocheck
// Packages
import Spring from "../modules/LegacySpring"
import type { Event } from "../modules/Signal"

// General Types
type TimeValue = {
	Time: number;
	Value: number;
}
type TimeValueRange = TimeValue[]
type Springs = {
	Scale: Spring;
	YOffset: Spring;
	Glow: Spring;
}
type LiveText = {
	Object: HTMLSpanElement;
	Springs: Springs;
}
type LyricState = ("Idle" | "Active" | "Sung")

// Shared Class Definitions
type BaseVocals = object
interface SyncedVocals extends BaseVocals {
	// Public Properties
	ActivityChanged: Event<(isActive: boolean) => void>
	RequestedTimeSkip: Event<() => void>

	// Public Methods
	Animate(songTimestamp: number, deltaTime: number, isImmediate?: true): void
	SetBlur(blurDistance: number): void
	IsActive(): boolean
}

// Exports
export { TimeValue, TimeValueRange, Springs, LiveText, LyricState, BaseVocals, SyncedVocals }