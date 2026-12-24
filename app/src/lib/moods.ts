/**
 * The moods a "Mood for You" card — or a Find Your Mood tile — can be.
 * Apple Music's own set: the first seven are its "Find Your Mood" stations,
 * the rest are the activities in its Moods and Activities room.
 *
 * Each mood is played from one of YouTube Music's mood/genre category ids,
 * which is the same in every interface language — the label beside it is not —
 * so a mood is found by this alone. [shelfWords] steer each mood to the
 * shelves inside its category that fit (Heartbreak to "Breakups & heartbreak",
 * Wellbeing to "Mindfulness & meditation", …).
 */
export interface Mood {
  id: string;
  /** Display label, e.g. "Energy", "Feeling Blue". */
  label: string;
  /** A line under the label, e.g. "High-voltage tracks to keep you moving." */
  line: string;
  /** YouTube Music mood/genre category browse params. */
  params: string;
  /** Words that score a shelf title toward this mood. */
  shelfWords: string[];
  /** One of Apple's seven "Find Your Mood" stations, rather than an activity. */
  isCore: boolean;
}

/** YouTube Music's mood categories, by id. */
const CHILL = 'ggMPOg1uX1JOQWZFeDByc2Jm';
const COMMUTE = 'ggMPOg1uX044Z2o5WERLckpU';
const ENERGIZE = 'ggMPOg1uX2lRZUZiMnNrQnJW';
const FEEL_GOOD = 'ggMPOg1uXzZQbDB5eThLRTQ3';
const FOCUS = 'ggMPOg1uX0NvNGNhWThMYWRh';
const GAMING = 'ggMPOg1uX3NmUVV4Vzl3WGQ0';
const PARTY = 'ggMPOg1uX0pmQ0s2V0JRclZs';
const ROMANCE = 'ggMPOg1uX0FzQ2FhZWtUY211';
const SAD = 'ggMPOg1uX0JLQ0gySWZKZVY1';
const SLEEP = 'ggMPOg1uX1MxaFQ3Z0JMZkN4';
const WORKOUT = 'ggMPOg1uX09LWkhnTjRGRUJh';

export const MOODS: Mood[] = [
  // Find Your Mood (Apple's seven)
  { id: 'ENERGY', label: 'Energy', line: 'High-voltage tracks to keep you moving.', params: ENERGIZE, shelfWords: [], isCore: true },
  { id: 'RELAX', label: 'Relax', line: 'Easy, soothing sounds to slow things down.', params: CHILL, shelfWords: ['unwind', 'peaceful', 'relaxing', 'laidback'], isCore: true },
  { id: 'FEELING_BLUE', label: 'Feeling Blue', line: 'Sad songs for when you need them.', params: SAD, shelfWords: ['sad', 'melanchol', 'lonely'], isCore: true },
  { id: 'FEEL_GOOD', label: 'Feel Good', line: 'Bright, upbeat songs to lift the day.', params: FEEL_GOOD, shelfWords: [], isCore: true },
  { id: 'FOCUS', label: 'Focus', line: 'Steady music to keep you in the zone.', params: FOCUS, shelfWords: [], isCore: true },
  { id: 'HEARTBREAK', label: 'Heartbreak', line: 'Breakup anthems, one tear at a time.', params: SAD, shelfWords: ['heartbreak', 'breakup', 'break-up', 'broken', 'heartache'], isCore: true },
  { id: 'LOVE', label: 'Love', line: 'Romantic songs for the moment.', params: ROMANCE, shelfWords: [], isCore: true },

  // Moods and Activities
  { id: 'AFTER_HOURS', label: 'After Hours', line: 'Late-night grooves for when the city goes quiet.', params: CHILL, shelfWords: ['deep grooves', 'electronic', 'jazz', 'r&b'], isCore: false },
  { id: 'ALONE_TIME', label: 'Alone Time', line: 'Mellow songs for time to yourself.', params: CHILL, shelfWords: ['mellow', 'acoustic', 'laidback'], isCore: false },
  { id: 'CHILL', label: 'Chill', line: 'Laid-back sounds to take it easy.', params: CHILL, shelfWords: ['chill', 'chilled'], isCore: false },
  { id: 'COMMUTING', label: 'Commuting', line: 'The right soundtrack for the road.', params: COMMUTE, shelfWords: [], isCore: false },
  { id: 'EATING_COOKING', label: 'Eating & Cooking', line: 'Warm, easy music for the kitchen and the table.', params: CHILL, shelfWords: ['coffee', 'soul', 'jazz', 'r&b'], isCore: false },
  { id: 'EVENING', label: 'Evening', line: 'Gentle songs to wind the day down.', params: CHILL, shelfWords: ['unwind', 'acoustic', 'laidback', 'jazz'], isCore: false },
  { id: 'FITNESS', label: 'Fitness', line: 'Hard-hitting tracks to push you further.', params: WORKOUT, shelfWords: ['gym', 'cardio', 'essentials'], isCore: false },
  { id: 'GAMING', label: 'Gaming', line: 'Soundtracks to level up to.', params: GAMING, shelfWords: [], isCore: false },
  { id: 'HOME', label: 'Home', line: 'Easy listening for a slow day in.', params: CHILL, shelfWords: ['coffee shop', 'chill pop', 'laidback'], isCore: false },
  { id: 'MORNING', label: 'Morning', line: 'Bright songs to start the day right.', params: FEEL_GOOD, shelfWords: ['happy', 'confident', 'pop'], isCore: false },
  { id: 'MOTIVATION', label: 'Motivation', line: 'Anthems to get you up and going.', params: ENERGIZE, shelfWords: ['motivation', 'power', 'beast'], isCore: false },
  { id: 'OUTDOORS', label: 'Outdoors', line: 'Music for fresh air and open roads.', params: WORKOUT, shelfWords: ['outdoor', 'running'], isCore: false },
  { id: 'PARTY', label: 'Party', line: 'Crowd-pleasers to keep the night going.', params: PARTY, shelfWords: [], isCore: false },
  { id: 'SLEEP', label: 'Sleep', line: 'Soft, calming sounds to drift off to.', params: SLEEP, shelfWords: [], isCore: false },
  { id: 'SOCIAL', label: 'Social', line: 'Songs everyone in the room will know.', params: PARTY, shelfWords: ['party today', 'chill party', 'throwback'], isCore: false },
  { id: 'SPORTS', label: 'Sports', line: 'Game-day energy, start to finish.', params: ENERGIZE, shelfWords: ['beast', 'power', 'hip-hop'], isCore: false },
  { id: 'SUMMERTIME', label: 'Summertime Sounds', line: 'Sunny songs for long, warm days.', params: FEEL_GOOD, shelfWords: ['dance', 'kicking back', 'feel-good pop'], isCore: false },
  { id: 'HOLIDAY', label: 'Holiday', line: 'Festive favourites for the season.', params: FEEL_GOOD, shelfWords: ['throwback', 'happy'], isCore: false },
  { id: 'WEEKEND', label: 'Weekend', line: 'Feel-good music for your days off.', params: PARTY, shelfWords: ['party today', 'dance'], isCore: false },
  { id: 'WELLBEING', label: 'Wellbeing', line: 'Calm music for mindfulness and yoga.', params: CHILL, shelfWords: ['mindfulness', 'meditation', 'yoga'], isCore: false },
  { id: 'WORK', label: 'Work', line: 'Steady instrumentals to get things done.', params: FOCUS, shelfWords: ['flow', 'instrumental', 'reading'], isCore: false },
] as const;

export type MoodId = (typeof MOODS)[number]['id'];

export function moodById(id: string): Mood | undefined {
  return MOODS.find((m) => m.id === id);
}

export function coreMoods(): Mood[] {
  return MOODS.filter((m) => m.isCore);
}

/**
 * A mood at random, leaning on the hour: most of the time one that suits it
 * (Focus mid-morning, Love late in the evening), sometimes any of them.
 * Only Apple's seven Find Your Mood moods, as on Apple Music's own Top Picks.
 */
export function moodForHour(hour: number, random: () => number = Math.random): MoodId {
  const suited: MoodId[] = (() => {
    if (hour >= 5 && hour <= 8) return ['ENERGY', 'FEEL_GOOD', 'FOCUS'];
    if (hour >= 9 && hour <= 11) return ['FOCUS', 'FEEL_GOOD', 'ENERGY'];
    if (hour >= 12 && hour <= 16) return ['FEEL_GOOD', 'FOCUS', 'ENERGY', 'RELAX'];
    if (hour >= 17 && hour <= 19) return ['ENERGY', 'FEEL_GOOD', 'RELAX'];
    if (hour >= 20 && hour <= 22) return ['LOVE', 'RELAX', 'HEARTBREAK', 'FEEL_GOOD'];
    return ['RELAX', 'FEELING_BLUE', 'HEARTBREAK', 'LOVE'];
  })();
  const core = coreMoods();
  return random() < 0.7
    ? suited[Math.min(Math.floor(random() * suited.length), suited.length - 1)]!
    : core[Math.min(Math.floor(random() * core.length), core.length - 1)]!.id;
}

/** Words that steer a mood station toward the listener's own scene, by locale. */
export function regionHints(locale = typeof navigator !== 'undefined' ? navigator.language : 'en'): string[] {
  const country = locale.split('-')[1]?.toUpperCase() ?? '';
  switch (country) {
    case 'IN':
      return ['bollywood', 'indian', 'hindi', 'punjabi', 'desi'];
    case 'PK':
      return ['pakistani', 'urdu', 'punjabi'];
    case 'KR':
      return ['k-pop', 'korean'];
    case 'JP':
      return ['j-pop', 'japanese'];
    case 'BR':
      return ['brazil', 'sertanejo', 'funk'];
    case 'MX':
    case 'ES':
    case 'AR':
    case 'CO':
    case 'CL':
    case 'PE':
      return ['latin', 'latino', 'reggaeton'];
    default:
      return [];
  }
}
