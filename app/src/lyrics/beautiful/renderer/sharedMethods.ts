// Vendored from Beautiful Lyrics (https://github.com/sobrycen/beautiful-lyrics),
// used with the project owner's permission. Original author: SoCalifornian.
// @ts-nocheck
// NPM
import Spline from "cubic-spline"

// Imported Types
import type { TimeValueRange } from "./types"

// Methods
export const GetSpline = (range: TimeValueRange) => {
	const times = range.map((value) => value.Time)
	const values = range.map((value) => value.Value)

	return new Spline(times, values)
}

export const Clamp = (value: number, min: number, max: number): number => {
	return Math.max(min, Math.min(value, max))
}