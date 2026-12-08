// Structured reference data for Japanese Kana, Korean Hangul Block Builder, Mandarin 4-Tone Trainer, and English Phonics.

export interface KanaGlyph {
  kana: string;
  romaji: string;
  mnemonic: string;
}

export const HIRAGANA_ROWS: Array<{rowLabel: string; glyphs: Array<KanaGlyph | null>}> = [
  {
    rowLabel: 'Vowels',
    glyphs: [
      {kana: 'あ', romaji: 'a', mnemonic: 'Looks like an apple with a cross stem'},
      {kana: 'い', romaji: 'i', mnemonic: 'Two standing eels side by side'},
      {kana: 'う', romaji: 'u', mnemonic: 'Sideways U with an accent dash on top'},
      {kana: 'え', romaji: 'e', mnemonic: 'An energetic bird flapping its wings'},
      {kana: 'お', romaji: 'o', mnemonic: 'Round belly with a tiny floating UFO'},
    ],
  },
  {
    rowLabel: 'K-',
    glyphs: [
      {kana: 'か', romaji: 'ka', mnemonic: 'Cutting blade plus a crisp side stroke'},
      {kana: 'き', romaji: 'ki', mnemonic: 'An old skeleton key with two teeth'},
      {kana: 'く', romaji: 'ku', mnemonic: 'Cuckoo beak pointing left'},
      {kana: 'け', romaji: 'ke', mnemonic: 'A keg with a curved stave'},
      {kana: 'こ', romaji: 'ko', mnemonic: 'Two coins stacked top and bottom'},
    ],
  },
  {
    rowLabel: 'S-',
    glyphs: [
      {kana: 'さ', romaji: 'sa', mnemonic: 'Flipped mirror of ki with one crossbar'},
      {kana: 'し', romaji: 'shi', mnemonic: 'Fishing hook curved smoothly upward'},
      {kana: 'す', romaji: 'su', mnemonic: 'A loop of noodle swinging down'},
      {kana: 'せ', romaji: 'se', mnemonic: 'Say "se" with a wide open mouth shape'},
      {kana: 'そ', romaji: 'so', mnemonic: 'Zigzag sewing stitch down to a curve'},
    ],
  },
  {
    rowLabel: 'T-',
    glyphs: [
      {kana: 'た', romaji: 'ta', mnemonic: 'Clearly spells t + a on the right'},
      {kana: 'ち', romaji: 'chi', mnemonic: 'Cheerleader shaped like the number 5'},
      {kana: 'つ', romaji: 'tsu', mnemonic: 'A tsunami wave curling forward'},
      {kana: 'て', romaji: 'te', mnemonic: 'Broken tail of a dog'},
      {kana: 'と', romaji: 'to', mnemonic: 'A toe with a tiny splinter'},
    ],
  },
  {
    rowLabel: 'N-',
    glyphs: [
      {kana: 'な', romaji: 'na', mnemonic: 'A knot tied next to a cross'},
      {kana: 'に', romaji: 'ni', mnemonic: 'Needle and thread on a knee'},
      {kana: 'ぬ', romaji: 'nu', mnemonic: 'Swirled noodles with a tiny loop tail'},
      {kana: 'ね', romaji: 'ne', mnemonic: 'A cat (neko) curled beside a pole'},
      {kana: 'の', romaji: 'no', mnemonic: 'Classic "No" road sign spiral'},
    ],
  },
  {
    rowLabel: 'H-',
    glyphs: [
      {kana: 'は', romaji: 'ha', mnemonic: 'H + a looping tail laughing "ha!"'},
      {kana: 'ひ', romaji: 'hi', mnemonic: 'A big smiling grin saying "hee"'},
      {kana: 'ふ', romaji: 'fu', mnemonic: 'Mt. Fuji peak with soft clouds beside it'},
      {kana: 'へ', romaji: 'he', mnemonic: 'A pointing hill peak'},
      {kana: 'ほ', romaji: 'ho', mnemonic: 'Like ha with two horizontal beams ("ho ho")'},
    ],
  },
  {
    rowLabel: 'M-',
    glyphs: [
      {kana: 'ま', romaji: 'ma', mnemonic: 'Mama holding a baby with a loop'},
      {kana: 'み', romaji: 'mi', mnemonic: '21-style swoop ("me at 21")'},
      {kana: 'む', romaji: 'mu', mnemonic: 'Cow face saying "moo" with an upward horn'},
      {kana: 'め', romaji: 'me', mnemonic: 'Swirled eye (me) without nu’s loop'},
      {kana: 'も', romaji: 'mo', mnemonic: 'Fishing hook catching "more" worms'},
    ],
  },
  {
    rowLabel: 'Y- / R- / W-',
    glyphs: [
      {kana: 'や', romaji: 'ya', mnemonic: 'Yak antlers curving across a line'},
      {kana: 'ゆ', romaji: 'yu', mnemonic: 'Unicorn fish swimming right'},
      {kana: 'よ', romaji: 'yo', mnemonic: 'A yo-yo dangling from a finger'},
      {kana: 'ら', romaji: 'ra', mnemonic: 'Rabbit ears above a curved body'},
      {kana: 'り', romaji: 'ri', mnemonic: 'Two swaying reeds by a river'},
    ],
  },
  {
    rowLabel: 'R- / W- / N',
    glyphs: [
      {kana: 'る', romaji: 'ru', mnemonic: 'Curled loop holding a ruby inside'},
      {kana: 'れ', romaji: 're', mnemonic: 'Reindeer kicking its back leg out'},
      {kana: 'ろ', romaji: 'ro', mnemonic: 'Same as ru without the jewel loop'},
      {kana: 'わ', romaji: 'wa', mnemonic: 'White swan gliding left'},
      {kana: 'を / ん', romaji: 'wo / n', mnemonic: 'Object particle wo (o) and nasal n'},
    ],
  },
];

export const KATAKANA_ROWS: Array<{rowLabel: string; glyphs: Array<KanaGlyph | null>}> = [
  {
    rowLabel: 'Vowels',
    glyphs: [
      {kana: 'ア', romaji: 'a', mnemonic: 'Sharp axe head'},
      {kana: 'イ', romaji: 'i', mnemonic: 'Easel standing tall'},
      {kana: 'ウ', romaji: 'u', mnemonic: 'Angular roof frame'},
      {kana: 'エ', romaji: 'e', mnemonic: 'Elevator doorway'},
      {kana: 'オ', romaji: 'o', mnemonic: 'Opera singer kicking out'},
    ],
  },
  {
    rowLabel: 'K-',
    glyphs: [
      {kana: 'カ', romaji: 'ka', mnemonic: 'Sharp version of hiragana ka'},
      {kana: 'キ', romaji: 'ki', mnemonic: 'Top half of hiragana ki'},
      {kana: 'ク', romaji: 'ku', mnemonic: 'Sharp bird wing'},
      {kana: 'ケ', romaji: 'ke', mnemonic: 'Sideways K tilted right'},
      {kana: 'コ', romaji: 'ko', mnemonic: 'Two sharp corners'},
    ],
  },
  {
    rowLabel: 'S-',
    glyphs: [
      {kana: 'サ', romaji: 'sa', mnemonic: 'Fence rail holding sardines'},
      {kana: 'シ', romaji: 'shi', mnemonic: 'Smiley face looking up-right'},
      {kana: 'ス', romaji: 'su', mnemonic: 'Ski jumper zooming down'},
      {kana: 'セ', romaji: 'se', mnemonic: 'Angular twin of hiragana se'},
      {kana: 'ソ', romaji: 'so', mnemonic: 'One dash + steep downward stroke'},
    ],
  },
  {
    rowLabel: 'T-',
    glyphs: [
      {kana: 'タ', romaji: 'ta', mnemonic: 'Wrapped taco shell'},
      {kana: 'チ', romaji: 'chi', mnemonic: 'Cheerleader holding a baton'},
      {kana: 'ツ', romaji: 'tsu', mnemonic: 'Two dots looking straight down (vs shi)'},
      {kana: 'テ', romaji: 'te', mnemonic: 'Telephone pole with top bars'},
      {kana: 'ト', romaji: 'to', mnemonic: 'Totem pole with side branch'},
    ],
  },
  {
    rowLabel: 'N-',
    glyphs: [
      {kana: 'ナ', romaji: 'na', mnemonic: 'Sharp knife cross'},
      {kana: 'ニ', romaji: 'ni', mnemonic: 'Two horizontal needles (and kanji for 2)'},
      {kana: 'ヌ', romaji: 'nu', mnemonic: 'Chopsticks crossing a noodle'},
      {kana: 'ネ', romaji: 'ne', mnemonic: 'Nest perched on a pole'},
      {kana: 'ノ', romaji: 'no', mnemonic: 'Single diagonal slash'},
    ],
  },
  {
    rowLabel: 'H- / M-',
    glyphs: [
      {kana: 'ハ', romaji: 'ha', mnemonic: 'Two wide laughing teeth'},
      {kana: 'ヒ', romaji: 'hi', mnemonic: 'Person sitting saying "he"'},
      {kana: 'フ', romaji: 'fu', mnemonic: 'Sharp corner hook'},
      {kana: 'マ', romaji: 'ma', mnemonic: 'Manta ray gliding'},
      {kana: 'ミ', romaji: 'mi', mnemonic: 'Three slanted missile lines'},
    ],
  },
  {
    rowLabel: 'Y- / R- / W-',
    glyphs: [
      {kana: 'ヤ', romaji: 'ya', mnemonic: 'Sharp twin of hiragana ya'},
      {kana: 'ユ', romaji: 'yu', mnemonic: 'U-boat periscope'},
      {kana: 'ヨ', romaji: 'yo', mnemonic: 'Backwards E ("yo!")'},
      {kana: 'ラ', romaji: 'ra', mnemonic: 'Raptor perched above a ramp'},
      {kana: 'リ', romaji: 'ri', mnemonic: 'Straight twin reeds'},
    ],
  },
  {
    rowLabel: 'R- / W- / N',
    glyphs: [
      {kana: 'ル', romaji: 'ru', mnemonic: 'Two roots branching out'},
      {kana: 'レ', romaji: 're', mnemonic: 'Razor blade edge'},
      {kana: 'ロ', romaji: 'ro', mnemonic: 'Square robot mouth'},
      {kana: 'ワ', romaji: 'wa', mnemonic: 'Wine glass rim'},
      {kana: 'ン', romaji: 'n', mnemonic: 'One dot looking up-right (vs so)'},
    ],
  },
];

// Korean Hangul Composer Data (Unicode AC00 + initial*588 + medial*28 + final)
export const HANGUL_INITIALS: Array<{jamo: string; romaji: string; name: string; tip: string}> = [
  {jamo: 'ㄱ', romaji: 'g/k', name: 'Giyeok', tip: 'Soft unvoiced g/k at start of word'},
  {jamo: 'ㄲ', romaji: 'kk', name: 'Ssang-giyeok', tip: 'Tense, unaspirated k'},
  {jamo: 'ㄴ', romaji: 'n', name: 'Nieun', tip: 'Clean n, tongue behind top teeth'},
  {jamo: 'ㄷ', romaji: 'd/t', name: 'Digeut', tip: 'Soft d/t without breath puff'},
  {jamo: 'ㄸ', romaji: 'tt', name: 'Ssang-digeut', tip: 'Tense, tight t sound'},
  {jamo: 'ㄹ', romaji: 'r/l', name: 'Rieul', tip: 'Quick flap r between vowels; l at end'},
  {jamo: 'ㅁ', romaji: 'm', name: 'Mieum', tip: 'Clear lips-closed m'},
  {jamo: 'ㅂ', romaji: 'b/p', name: 'Bieup', tip: 'Soft b/p without heavy puff'},
  {jamo: 'ㅃ', romaji: 'pp', name: 'Ssang-bieup', tip: 'Tense, crisp p'},
  {jamo: 'ㅅ', romaji: 's', name: 'Siot', tip: 'Gentle s (becomes sh before i/y)'},
  {jamo: 'ㅆ', romaji: 'ss', name: 'Ssang-siot', tip: 'Sharp, tight hiss ss'},
  {jamo: 'ㅇ', romaji: '(silent)/ng', name: 'Ieung', tip: 'Silent at start; ng when in final batchim'},
  {jamo: 'ㅈ', romaji: 'j', name: 'Jieut', tip: 'Soft j without heavy breath'},
  {jamo: 'ㅉ', romaji: 'jj', name: 'Ssang-jieut', tip: 'Tense, tight jj'},
  {jamo: 'ㅊ', romaji: 'ch', name: 'Chieut', tip: 'Aspirated ch with a puff of air'},
  {jamo: 'ㅋ', romaji: 'k', name: 'Kieuk', tip: 'Strong aspirated k with puff of air'},
  {jamo: 'ㅌ', romaji: 't', name: 'Tieut', tip: 'Strong aspirated t with puff of air'},
  {jamo: 'ㅍ', romaji: 'p', name: 'Pieup', tip: 'Strong aspirated p with puff of air'},
  {jamo: 'ㅎ', romaji: 'h', name: 'Hieut', tip: 'Breathy h sound'},
];

export const HANGUL_MEDIALS: Array<{jamo: string; romaji: string; tip: string}> = [
  {jamo: 'ㅏ', romaji: 'a', tip: 'Open "ah" as in father'},
  {jamo: 'ㅐ', romaji: 'ae', tip: 'Bright "eh" as in care'},
  {jamo: 'ㅑ', romaji: 'ya', tip: '"yah"'},
  {jamo: 'ㅒ', romaji: 'yae', tip: '"yeh"'},
  {jamo: 'ㅓ', romaji: 'eo', tip: 'Relaxed "uh/aw" with wide jaw'},
  {jamo: 'ㅔ', romaji: 'e', tip: '"eh" as in bet'},
  {jamo: 'ㅕ', romaji: 'yeo', tip: '"yuh"'},
  {jamo: 'ㅖ', romaji: 'ye', tip: '"yeh"'},
  {jamo: 'ㅗ', romaji: 'o', tip: 'Rounded "oh" with small lip circle'},
  {jamo: 'ㅘ', romaji: 'wa', tip: '"wah"'},
  {jamo: 'ㅙ', romaji: 'wae', tip: '"weh"'},
  {jamo: 'ㅚ', romaji: 'oe', tip: 'Sounds like "weh"'},
  {jamo: 'ㅛ', romaji: 'yo', tip: '"yo"'},
  {jamo: 'ㅜ', romaji: 'u', tip: '"oo" as in moon'},
  {jamo: 'ㅝ', romaji: 'wo', tip: '"wuh"'},
  {jamo: 'ㅞ', romaji: 'we', tip: '"weh"'},
  {jamo: 'ㅟ', romaji: 'wi', tip: '"wee"'},
  {jamo: 'ㅠ', romaji: 'yu', tip: '"yoo"'},
  {jamo: 'ㅡ', romaji: 'eu', tip: 'Smile flat lips and say "uh"'},
  {jamo: 'ㅢ', romaji: 'ui', tip: '"eu + i" blend'},
  {jamo: 'ㅣ', romaji: 'i', tip: '"ee" as in see'},
];

// Subset of common final consonants with exact Unicode tail indices (0..27)
export const HANGUL_FINALS: Array<{index: number; jamo: string; romaji: string; label: string}> = [
  {index: 0, jamo: '∅', romaji: '', label: 'None (open)'},
  {index: 1, jamo: 'ㄱ', romaji: 'k', label: 'ㄱ (unreleased k)'},
  {index: 4, jamo: 'ㄴ', romaji: 'n', label: 'ㄴ (n)'},
  {index: 7, jamo: 'ㄷ', romaji: 't', label: 'ㄷ (unreleased t)'},
  {index: 8, jamo: 'ㄹ', romaji: 'l', label: 'ㄹ (l)'},
  {index: 16, jamo: 'ㅁ', romaji: 'm', label: 'ㅁ (m)'},
  {index: 17, jamo: 'ㅂ', romaji: 'p', label: 'ㅂ (unreleased p)'},
  {index: 19, jamo: 'ㅅ', romaji: 't', label: 'ㅅ (stops as t)'},
  {index: 21, jamo: 'ㅇ', romaji: 'ng', label: 'ㅇ (ng)'},
];

export function composeHangulSyllable(
  initialIdx: number,
  medialIdx: number,
  finalIdx: number,
): {syllable: string; romanization: string} {
  const codePoint = 0xac00 + initialIdx * 588 + medialIdx * 28 + finalIdx;
  const syllable = String.fromCharCode(codePoint);
  const initRaw = HANGUL_INITIALS[initialIdx]?.romaji ?? '';
  const initPart =
    initRaw === '(silent)/ng'
      ? ''
      : initRaw.includes('/')
        ? initRaw.split('/')[0]
        : initRaw;
  const medPart = HANGUL_MEDIALS[medialIdx]?.romaji ?? '';
  const finPart = HANGUL_FINALS.find((f) => f.index === finalIdx)?.romaji ?? '';
  return {
    syllable,
    romanization: `${initPart}${medPart}${finPart}`,
  };
}

export const BATCHIM_RULES = [
  {
    id: 'resyllabification',
    title: 'Linking into ㅇ (Yeon-eum)',
    rule: 'When a final consonant is followed by a silent ㅇ vowel, the consonant jumps smoothly into the next syllable.',
    exampleWord: '한국어',
    spelledSound: 'han-gug-eo → [한구거 han-gu-geo]',
    meaning: 'Korean language',
  },
  {
    id: 'unreleased_stops',
    title: '7 Final Stop Sounds',
    rule: 'Letters ㅅ, ㅈ, ㅊ, ㅌ at the bottom of a syllable neutralize to an unreleased [t] stop before a pause or consonant.',
    exampleWord: '있어요 / 꽃',
    spelledSound: '꽃 [꼳 kkot] · 있어요 [이써요 i-sseo-yo]',
    meaning: 'Flower / There is',
  },
  {
    id: 'nasalization',
    title: 'Nasal Assimilation (ㄱ/ㅂ + ㄴ/ㅁ)',
    rule: 'Before ㄴ or ㅁ, final ㄱ sounds like ㅇ (ng) and final ㅂ sounds like ㅁ (m) so the word flows without stopping.',
    exampleWord: '입니다 / 국물',
    spelledSound: '입니다 [임니다 im-ni-da] · 국물 [궁물 gung-mul]',
    meaning: 'Is (formal) / Soup broth',
  },
];

// Mandarin 4-Tone + Neutral Minimal Pairs
export interface MandarinToneGroup {
  baseSound: string;
  label: string;
  tones: Array<{
    toneNumber: 1 | 2 | 3 | 4 | 5;
    toneName: string;
    contourText: string;
    pinyin: string;
    hanzi: string;
    meaning: string;
  }>;
}

export const MANDARIN_TONE_GROUPS: MandarinToneGroup[] = [
  {
    baseSound: 'ma',
    label: 'ma (Classic 5-tone contrast)',
    tones: [
      {toneNumber: 1, toneName: '1st Flat', contourText: '55 High Level', pinyin: 'mā', hanzi: '妈', meaning: 'mom'},
      {toneNumber: 2, toneName: '2nd Rising', contourText: '35 Rising', pinyin: 'má', hanzi: '麻', meaning: 'hemp / numb'},
      {toneNumber: 3, toneName: '3rd Dipping', contourText: '214 Low Dip', pinyin: 'mǎ', hanzi: '马', meaning: 'horse'},
      {toneNumber: 4, toneName: '4th Falling', contourText: '51 Sharp Drop', pinyin: 'mà', hanzi: '骂', meaning: 'scold'},
      {toneNumber: 5, toneName: 'Neutral', contourText: 'Light & Short', pinyin: 'ma', hanzi: '吗', meaning: 'question particle'},
    ],
  },
  {
    baseSound: 'shi',
    label: 'shi (High-frequency daily words)',
    tones: [
      {toneNumber: 1, toneName: '1st Flat', contourText: '55 High Level', pinyin: 'shī', hanzi: '师', meaning: 'teacher / master'},
      {toneNumber: 2, toneName: '2nd Rising', contourText: '35 Rising', pinyin: 'shí', hanzi: '十', meaning: 'ten'},
      {toneNumber: 3, toneName: '3rd Dipping', contourText: '214 Low Dip', pinyin: 'shǐ', hanzi: '史', meaning: 'history'},
      {toneNumber: 4, toneName: '4th Falling', contourText: '51 Sharp Drop', pinyin: 'shì', hanzi: '是', meaning: 'to be (is/am/are)'},
      {toneNumber: 5, toneName: 'Neutral', contourText: 'Light & Short', pinyin: 'shi', hanzi: '识', meaning: 'knowledge (in 认识 rènshi)'},
    ],
  },
  {
    baseSound: 'yi',
    label: 'yi (Essential verbs & numbers)',
    tones: [
      {toneNumber: 1, toneName: '1st Flat', contourText: '55 High Level', pinyin: 'yī', hanzi: '一', meaning: 'one'},
      {toneNumber: 2, toneName: '2nd Rising', contourText: '35 Rising', pinyin: 'yí', hanzi: '移', meaning: 'move / shift'},
      {toneNumber: 3, toneName: '3rd Dipping', contourText: '214 Low Dip', pinyin: 'yǐ', hanzi: '椅', meaning: 'chair'},
      {toneNumber: 4, toneName: '4th Falling', contourText: '51 Sharp Drop', pinyin: 'yì', hanzi: '意', meaning: 'meaning / idea'},
      {toneNumber: 5, toneName: 'Neutral', contourText: 'Light & Short', pinyin: 'yi', hanzi: '意', meaning: 'light syllable (in 主意 zhǔyi)'},
    ],
  },
];

export const PINYIN_INITIALS_TRAPS: Array<{symbol: string; soundTip: string; example: string}> = [
  {symbol: 'q', soundTip: 'Like "ch" in cheese with smile lips and crisp air', example: 'qù 去 (to go)'},
  {symbol: 'x', soundTip: 'Like "sh" in sheep with tongue tip behind lower teeth', example: 'xièxie 谢谢 (thanks)'},
  {symbol: 'j', soundTip: 'Like "j" in jeep with flat smiling lips', example: 'jiā 家 (home)'},
  {symbol: 'zh', soundTip: 'Curl tongue tip slightly back like "j" in jar', example: 'zhè 这 (this)'},
  {symbol: 'ch', soundTip: 'Curled-tongue "ch" with a strong puff of air', example: 'chī 吃 (to eat)'},
  {symbol: 'sh', soundTip: 'Curled-tongue "sh" as in shirt', example: 'shū 书 (book)'},
  {symbol: 'r', soundTip: 'Tongue curled back near roof without touching', example: 'rén 人 (person)'},
  {symbol: 'z / c', soundTip: 'z = "dz" (cards), c = crisp "ts" (cats)', example: 'zài 在 / cài 菜'},
  {symbol: 'ü', soundTip: 'Say "ee" while rounding lips tightly like "oo"', example: 'nǚ 女 (female) / lǜ 绿 (green)'},
];

export const ENGLISH_PHONICS_CARDS = [
  {
    id: 'reduction_gonna',
    categoryTag: 'Connected Reduction',
    symbol: 'gonna / wanna / gotta',
    reading: '/ˈɡʌnə/ · /ˈwɑːnə/ · /ˈɡɑːtə/',
    meaningOrRule: 'Native speakers smoothly blend "going to", "want to", and "got to" in casual spoken rhythm.',
    strokeOrArticulationTip: 'Keep the final vowel relaxed as a quick schwa ("uh") instead of stressing "to".',
    exampleWord: "I'm gonna grab coffee—wanna come?",
    exampleReading: 'aim GUH-nuh grab KAW-fee — WAH-nuh kuhm',
    exampleMeaning: 'Casual everyday invitation',
  },
  {
    id: 'flap_t',
    categoryTag: 'American Flap-T',
    symbol: 't → d (water / better / later)',
    reading: '/ˈwɔːɾər/ · /ˈbeɾər/ · /ˈleɪɾər/',
    meaningOrRule: 'When a "t" sits between two vowel sounds in an unstressed syllable, it becomes a quick soft tap like "d".',
    strokeOrArticulationTip: 'Tap your tongue lightly once against the ridge behind your top teeth with zero puff of air.',
    exampleWord: 'Catch you later after the meeting.',
    exampleReading: 'kach yuh LAY-der AF-ter thuh MEE-ding',
    exampleMeaning: 'Natural farewell with smooth linking',
  },
  {
    id: 'word_stress_contrast',
    categoryTag: 'Noun vs Verb Stress',
    symbol: 'REcord vs reCORD · PREsent vs preSENT',
    reading: '/ˈrekərd/ vs /rɪˈkɔːrd/',
    meaningOrRule: 'Two-syllable words often stress Syllable 1 when used as a noun and Syllable 2 when used as a verb.',
    strokeOrArticulationTip: 'Make the stressed syllable louder, longer, and slightly higher in pitch.',
    exampleWord: 'We need to reCORD a quick voice REcord.',
    exampleReading: 're-KORD (verb) vs REK-erd (noun)',
    exampleMeaning: 'Clear workplace & daily rhythm',
  },
  {
    id: 'silent_letters',
    categoryTag: 'Silent Letters',
    symbol: 'kn- · -bt · -sl- · -mb',
    reading: 'knee / debt / island / subtle',
    meaningOrRule: 'Silent letters in English spellings are completely dropped when spoken aloud.',
    strokeOrArticulationTip: 'Never pronounce the "b" in debt/subtle/doubt or the "s" in island/aisle.',
    exampleWord: 'The subtle island trail had no sign of debt.',
    exampleReading: 'SUH-tul EYE-land trayl · syne · det',
    exampleMeaning: 'Avoiding spelling-pronunciation traps',
  },
  {
    id: 'linking_consonant_vowel',
    categoryTag: 'Word Linking',
    symbol: 'check_it_out · pick_it_up',
    reading: 'che-ki-tout · pi-ki-tup',
    meaningOrRule: 'Words ending in a consonant flow straight into the next word starting with a vowel—no choppy pauses.',
    strokeOrArticulationTip: 'Imagine moving the final consonant to the start of the next word.',
    exampleWord: 'Hold on, let me check it out right now.',
    exampleReading: 'hol-DON let-mee che-ki-TOUT ryte-now',
    exampleMeaning: 'Effortless connected flow',
  },
  {
    id: 'reduction_coulda',
    categoryTag: 'Past Modal Blends',
    symbol: 'coulda / shoulda / woulda',
    reading: '/ˈkʊdə/ · /ˈʃʊdə/ · /ˈwʊdə/',
    meaningOrRule: '"Could have", "should have", and "would have" compress "have" into a quick "-uh" sound in conversation.',
    strokeOrArticulationTip: 'Stress the first word and glide straight into "-uh".',
    exampleWord: 'We shoulda left ten minutes earlier!',
    exampleReading: 'wee SHU-duh left ten MI-nits ER-lee-er',
    exampleMeaning: 'Natural casual hindsight',
  },
];
