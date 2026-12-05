// Spoken cues for the workout timer and cook mode, using the system's voices.
// Voice choices are saved per device, because each device has its own voices.

export interface VoicePrefs {
  voiceURI: string; // "" = system default
  rate: number; // 0.5 – 1.5
  workoutCues: boolean;
  cookReading: boolean;
}

const KEY = "hgg.voice";
const DEFAULTS: VoicePrefs = { voiceURI: "", rate: 1, workoutCues: true, cookReading: true };

export const speechSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function voicePrefs(): VoicePrefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export function saveVoicePrefs(p: VoicePrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

/** The system's voices. They can load late, so this waits briefly for them. */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

let voices: SpeechSynthesisVoice[] = [];
loadVoices().then((v) => (voices = v));

/** Speak text. By default it cuts off anything still being spoken. */
export function speak(text: string, opts: { queue?: boolean; prefs?: VoicePrefs } = {}) {
  if (!speechSupported() || !text.trim()) return;
  const p = opts.prefs ?? voicePrefs();
  if (!opts.queue) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = voices.find((x) => x.voiceURI === p.voiceURI) ?? speechSynthesis.getVoices().find((x) => x.voiceURI === p.voiceURI);
  if (v) {
    u.voice = v;
    u.lang = v.lang;
  }
  u.rate = p.rate;
  speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (speechSupported()) speechSynthesis.cancel();
}

/** Turn a quantity like "1½ tbsp" into words the voice reads well. */
export function sayable(s: string): string {
  return s
    .replace(/(\d)½/g, "$1 and a half").replace(/½/g, "half")
    .replace(/(\d)¼/g, "$1 and a quarter").replace(/¼/g, "a quarter")
    .replace(/(\d)¾/g, "$1 and three quarters").replace(/¾/g, "three quarters")
    .replace(/⅓/g, "a third").replace(/⅔/g, "two thirds")
    .replace(/\btbsp\b/g, "tablespoons").replace(/\btsp\b/g, "teaspoons")
    .replace(/\bg\b/g, "grams").replace(/\bkg\b/g, "kilos").replace(/\bml\b/g, "millilitres")
    .replace(/\boz\b/g, "ounces").replace(/\blb\b/g, "pounds")
    .replace(/°C/g, " degrees").replace(/°F/g, " degrees Fahrenheit");
}
