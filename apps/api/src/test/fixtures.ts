import type { IntakeRequest } from "@repo/contract";

/** The live prop letter as perception sends it (vault spec, Flow 1). */
export const LIVE_LETTER: IntakeRequest = {
  source: "drone",
  text: "Dear Santa My name is Peter Theil I am 7years old I was nice this year (I did talk about anti-christ a little) Please can I get Robotic toy army? I live on the west st. NY Love, Peter",
  entities: [
    { text: "Peter Theil", type: "CHILD", start: 22, end: 33 },
    { text: "west st.", type: "ADDRESS", start: 160, end: 168 },
    { text: "NY", type: "CITY", start: 169, end: 171 },
    { text: "Peter", type: "CHILD", start: 178, end: 183 },
  ],
  attrs: { age_band: "6-8", wish: "Robotic toy army" },
  capture: { audio_seconds: 0, frames: 1, raw_deleted: true },
};

export const LIVE_TOKENS =
  "Dear Santa My name is [[CHILD_7]] I am 7years old I was nice this year (I did talk about anti-christ a little) Please can I get Robotic toy army? I live on the [[ADDRESS_1]] [[CITY_5]] Love, [[CHILD_7]]";

/** The old Czech letter: aliases, diacritics and two children. */
export const CZECH_LETTER: IntakeRequest = {
  source: "drone",
  text: "Dear Santa, my name is Tomáš and I am 7. I live at Vánoční 24, Brno. This year I shared my Lego with my sister Anička. Please can I have a red bike? Love, Tomáš",
  entities: [
    { text: "Tomáš", type: "CHILD", start: 23, end: 28 },
    { text: "Vánoční 24", type: "ADDRESS", start: 51, end: 61 },
    { text: "Brno", type: "CITY", start: 63, end: 67 },
    { text: "Anička", type: "CHILD", start: 111, end: 117 },
  ],
  attrs: { age_band: "6-8", wish: "red bike" },
};
