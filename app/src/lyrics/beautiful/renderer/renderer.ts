// Ported from Beautiful Lyrics (https://github.com/sobrycen/beautiful-lyrics),
// Original author: SoCalifornian.
// The Spicetify player bindings are replaced by renderer/clock.ts.
// @ts-nocheck
import { Maid, Giveable } from '../modules/Maid'
import { syllablesText, textDirection } from '../languages'
import type { RendererClock } from './clock'
import type { LineExtras, TransformedLyrics } from '../convert'
import type { BaseVocals, SyncedVocals } from './types'
import { LyricsScroller, type VocalGroups } from './scroller'
import InterludeVisual from './components/Interlude'
import StaticVocals from './components/StaticVocals'
import LineVocals from './components/LineVocals'
import SyllableVocals from './components/SyllableVocals'
import '../lyrics.scss'

export default class LyricsRenderer implements Giveable {
	private Maid: Maid = new Maid()

	/**
	 * The reading and translated rows our host draws under a vocal, if it has
	 * them (BitChord: am-lyrics-style subtext instead of upstream's swap).
	 */
	private static AppendExtras(
		container: HTMLElement,
		source: LineExtras & { RomanizedText?: string },
		showRomanization: boolean
	) {
		if (showRomanization && source.RomanizedText) {
			const romanization = document.createElement('div')
			romanization.classList.add('VocalRomanization')
			romanization.textContent = source.RomanizedText
			container.appendChild(romanization)
		}
		if (source.Translation) {
			const translation = document.createElement('div')
			translation.classList.add('VocalTranslation')
			translation.textContent = source.Translation
			container.appendChild(translation)
		}
	}

	constructor(
		parentContainer: HTMLDivElement,
		transformedLyrics: TransformedLyrics, showRomanization: boolean,
		clock: RendererClock
	) {
		// The song-level alignment only justifies the column; each group's
		// direction comes from its own script, so a Devanagari line in a
		// song franc calls Urdu keeps laying its syllables left-to-right.
		const songDirection = transformedLyrics.NaturalAlignment === 'Right' ? 'rtl' : 'ltr'
		// Create our containers
		const scrollContainer = this.Maid.Give(document.createElement("div"))
		scrollContainer.classList.add("LyricsScrollContainer")
		const lyricsContainer = this.Maid.Give(document.createElement("div"))
		lyricsContainer.classList.add("Lyrics")
		scrollContainer.appendChild(lyricsContainer)

		// Now set our natural-alignment
		lyricsContainer.classList.add(`NaturallyAligned${transformedLyrics.NaturalAlignment}`)

		// Now handle creating our vocals
		if (transformedLyrics.Type === "Static") {
			// Populate our lines (not technically VocalGroups since we're static)
			const lines: VocalGroups<BaseVocals> = []
			for (const line of transformedLyrics.Lines) {
				// Create our container
				const lineContainer = this.Maid.Give(document.createElement("div"))
				lineContainer.classList.add("VocalsGroup")
				lineContainer.style.direction = textDirection(line.Text)

				// Now add our static vocals
				lines.push(
					{
						GroupContainer: lineContainer,
						Vocals: [
							this.Maid.Give(
								new StaticVocals(
									lineContainer, line,
									false
								)
							)
						]
					}
				)
				LyricsRenderer.AppendExtras(lineContainer, line as LineExtras & { RomanizedText?: string }, showRomanization)

				// Parent our container
				lyricsContainer.appendChild(lineContainer)
			}

			// Create our scroller
			this.Maid.Give(new LyricsScroller(scrollContainer, lyricsContainer, lines, false))
		} else {
			// Store our vocal-groups
			const vocalGroups: VocalGroups<SyncedVocals> = []
			const vocalGroupStartTimes: number[] = []

			// Now populate our vocal-groups based on our type
			if (transformedLyrics.Type === "Line") {
				for (const vocalGroup of transformedLyrics.Content) {
					// Create our container
					const vocalGroupContainer = this.Maid.Give(document.createElement("button"))
					vocalGroupContainer.classList.add("VocalsGroup")
					vocalGroupContainer.style.direction = (
						vocalGroup.Type === "Vocal" ? textDirection(vocalGroup.Text) : songDirection
					)

					// Determine our how we populate/manipulate this container
					if (vocalGroup.Type === "Vocal") {
						// Add our alignment
						if (vocalGroup.OppositeAligned) {
							vocalGroupContainer.classList.add("AlignedOpposite")
						}

						// Now add our lead/background vocals
						vocalGroups.push(
							{
								GroupContainer: vocalGroupContainer,
								Vocals: [
									this.Maid.Give(
										new LineVocals(
											vocalGroupContainer, vocalGroup,
											false
										)
									)
								]
							}
						)
						vocalGroupStartTimes.push(vocalGroup.StartTime)
						LyricsRenderer.AppendExtras(vocalGroupContainer, vocalGroup as LineExtras & { RomanizedText?: string }, showRomanization)
					} else {
						vocalGroups.push(
							{
								GroupContainer: vocalGroupContainer,
								Vocals: [this.Maid.Give(new InterludeVisual(vocalGroupContainer, vocalGroup))]
							}
						)
						vocalGroupStartTimes.push(vocalGroup.StartTime)
					}

					// Parent our container
					lyricsContainer.appendChild(vocalGroupContainer)
				}
			} else {
				for (const vocalGroup of transformedLyrics.Content) {
					// Create our container
					const vocalGroupContainer = this.Maid.Give(document.createElement("button"))
					vocalGroupContainer.classList.add("VocalsGroup")
					vocalGroupContainer.style.direction = (
						vocalGroup.Type === "Vocal"
							? textDirection(
								`${syllablesText(vocalGroup.Lead.Syllables)} ${vocalGroup.Background?.map((background) => syllablesText(background.Syllables)).join(" ") ?? ""}`,
							)
							: songDirection
					)

					// Determine our how we populate/manipulate this container
					if (vocalGroup.Type === "Vocal") {
						// Add our alignment
						if (vocalGroup.OppositeAligned) {
							vocalGroupContainer.classList.add("AlignedOpposite")
						}

						// Now add our lead/background vocals
						const vocals = []
						let startTime = vocalGroup.Lead.StartTime
						vocals.push(
							this.Maid.Give(
								new SyllableVocals(
									vocalGroupContainer, vocalGroup.Lead.Syllables, false,
									showRomanization
								)
							)
						)
						if (vocalGroup.Background !== undefined) {
							for(const backgroundVocal of vocalGroup.Background) {
								startTime = Math.min(startTime, backgroundVocal.StartTime)
								vocals.push(
									this.Maid.Give(
										new SyllableVocals(
											vocalGroupContainer, backgroundVocal.Syllables, true,
											showRomanization
										)
									)
								)
							}
						}
						vocalGroups.push(
							{
								GroupContainer: vocalGroupContainer,
								Vocals: vocals
							}
						)
						vocalGroupStartTimes.push(startTime)
						// Syllable groups draw their readings under each syllable,
						// so the line only carries the translation row.
						LyricsRenderer.AppendExtras(vocalGroupContainer, vocalGroup as LineExtras, false)
					} else {
						vocalGroups.push(
							{
								GroupContainer: vocalGroupContainer,
								Vocals: [this.Maid.Give(new InterludeVisual(vocalGroupContainer, vocalGroup))]
							}
						)
						vocalGroupStartTimes.push(vocalGroup.StartTime)
					}

					// Parent our container
					lyricsContainer.appendChild(vocalGroupContainer)
				}
			}

			// Now create our scroller
			const scroller = this.Maid.Give(
				new LyricsScroller(
					scrollContainer, lyricsContainer,
					vocalGroups, true
				)
			)

			// Handle our time-update
			let justSkippedByVocal = false
			this.Maid.Give(
				clock.onStep(
					(deltaTime, skipped) => {
						this.Update(
							scroller, vocalGroups,
							transformedLyrics.EndTime,
							clock.timestamp(), deltaTime, skipped, (justSkippedByVocal || undefined)
						)

						if (skipped && justSkippedByVocal) {
							justSkippedByVocal = false
						}
					}
				)
			)

			// Immediately update ourselves
			this.Update(
				scroller, vocalGroups,
				transformedLyrics.EndTime,
				clock.timestamp(), (1 / 60), true
			)

			// Handle time-skipping
			for (const [index, vocalGroup] of vocalGroups.entries()) {
				const startTime = vocalGroupStartTimes[index]

				for (const vocal of vocalGroup.Vocals) {
					vocal.RequestedTimeSkip.Connect(
						() => {
							justSkippedByVocal = true
							clock.seekTo(startTime)
						}
					)
				}
			}
		}

		// Now parent our container
		parentContainer.appendChild(scrollContainer)
	}

	// Private Methods
	private Update(
		scroller: LyricsScroller<SyncedVocals>, vocalGroups: VocalGroups<SyncedVocals>,
		lyricsEndTime: number,
		timestamp: number, deltaTime: number, skipped?: true, skippedByVocal?: true
	) {
		// Go through and animate everything that we can
		for (const vocalGroup of vocalGroups) {
			for (const vocal of vocalGroup.Vocals) {
				vocal.Animate(timestamp, deltaTime, skipped)
			}
		}

		// Define whether or not our lyrics ended
		scroller.SetLyricsEnded(timestamp >= lyricsEndTime)

		// If we did skip then we need to tell the scroller that
		if (skipped) {
			scroller.ForceToActive(skippedByVocal)
		}
	}

	// Deconstructor
	public Destroy() {
		this.Maid.Destroy()
	}
}
