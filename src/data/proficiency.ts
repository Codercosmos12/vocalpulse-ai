import type {
  AcademyTabConfig,
  DailyTargetMinutes,
  FocusTopic,
  LanguageProficiencyLadder,
  LearningGoal,
  ProficiencyTier,
  TutorVibe,
} from '../types/language';

export const LEARNING_GOALS: Array<{
  id: LearningGoal;
  subtitle: string;
}> = [
  {id: 'Daily Speaking Fluency', subtitle: 'Natural small talk, reactions, and confident everyday flow'},
  {id: 'Career & Tech Interviews', subtitle: 'Standups, architecture explanations, and workplace clarity'},
  {id: 'Travel & Culture', subtitle: 'Cafés, transit, dining, local etiquette, and hidden gems'},
  {id: 'Media, Anime & Reading', subtitle: 'Shows, podcasts, colloquial slang, and authentic stories'},
];

export const DAILY_TARGETS: Array<{
  minutes: DailyTargetMinutes;
  xpGoal: number;
  label: string;
  caption: string;
}> = [
  {minutes: 5, xpGoal: 30, label: '5 min', caption: '30 XP/day · Quick daily warm-up'},
  {minutes: 10, xpGoal: 50, label: '10 min', caption: '50 XP/day · Balanced path & voice chat'},
  {minutes: 15, xpGoal: 80, label: '15 min', caption: '80 XP/day · Deep speaking & review'},
  {minutes: 30, xpGoal: 120, label: '30 min', caption: '120 XP/day · Immersive fluency sprint'},
];

export function getDailyXpTarget(minutes: DailyTargetMinutes): number {
  return DAILY_TARGETS.find((t) => t.minutes === minutes)?.xpGoal ?? 50;
}

export const NATIVE_LANGUAGES: Array<{name: string; nativeLabel: string}> = [
  {name: 'English', nativeLabel: 'English'},
  {name: 'Urdu', nativeLabel: 'اردو'},
  {name: 'Hindi', nativeLabel: 'हिन्दी'},
  {name: 'Arabic', nativeLabel: 'العربية'},
  {name: 'Spanish', nativeLabel: 'Español'},
  {name: 'French', nativeLabel: 'Français'},
  {name: 'Portuguese', nativeLabel: 'Português'},
  {name: 'German', nativeLabel: 'Deutsch'},
  {name: 'Japanese', nativeLabel: '日本語'},
  {name: 'Mandarin Chinese', nativeLabel: '中文'},
  {name: 'Korean', nativeLabel: '한국어'},
  {name: 'Turkish', nativeLabel: 'Türkçe'},
  {name: 'Indonesian', nativeLabel: 'Bahasa Indonesia'},
  {name: 'Bengali', nativeLabel: 'বাংলা'},
  {name: 'Russian', nativeLabel: 'Русский'},
];

export const FOCUS_TOPICS: FocusTopic[] = [
  'Daily Casual Conversation',
  'Job & Tech Interviews',
  'Travel & Survival',
  'Pronunciation & Accent',
  'Reading & Characters',
  'Anime / Media',
];

export const TUTOR_VIBES: Array<{
  id: TutorVibe;
  description: string;
}> = [
  {
    id: 'Warm & Encouraging Friend',
    description: 'Supportive, relaxed friend vibe with gentle corrections and upbeat praise.',
  },
  {
    id: 'Direct & Detailed Coach',
    description: 'Crisp, thorough grammar and native-nuance feedback after every turn.',
  },
  {
    id: 'Playful & Energetic',
    description: 'Lively, witty banter and dynamic follow-ups to keep speaking effortless.',
  },
];

export function mapFocusGoalsToLearningGoal(focusGoals: FocusTopic[]): LearningGoal {
  if (focusGoals.includes('Job & Tech Interviews')) return 'Career & Tech Interviews';
  if (focusGoals.includes('Travel & Survival')) return 'Travel & Culture';
  if (focusGoals.includes('Anime / Media') || focusGoals.includes('Reading & Characters')) {
    return 'Media, Anime & Reading';
  }
  return 'Daily Speaking Fluency';
}

const JLPT_LADDER: LanguageProficiencyLadder = {
  scaleName: 'JLPT',
  scaleDescription: 'Japanese Language Proficiency Test (Zero to N1)',
  tiers: [
    {
      id: 'Zero',
      shortLabel: 'Zero',
      fullLabel: 'Starting from Zero',
      rank: 0,
      description: 'First Hiragana sounds, survival greetings, and zero prior knowledge.',
      aiCalibration:
        'Absolute Zero starter: use pure Hiragana/Katakana with Romaji on every item, ultra-short 2–4 word phrases, zero Kanji except very basic numbers/person if explained.',
      ttsRate: 0.82,
    },
    {
      id: 'N5',
      shortLabel: 'N5',
      fullLabel: 'JLPT N5 · Elementary',
      rank: 1,
      description: 'Hiragana/Katakana, ~100 basic Kanji, polite desu/masu everyday sentences.',
      aiCalibration:
        'JLPT N5 level: stick strictly to basic Hiragana, Katakana, ~100 foundational N5 Kanji (with full Romaji), and polite desu/masu forms with short sentences.',
      ttsRate: 0.86,
    },
    {
      id: 'N4',
      shortLabel: 'N4',
      fullLabel: 'JLPT N4 · Basic Conversation',
      rank: 2,
      description: '~300 Kanji, te-form connectors, casual plain forms, and daily stories.',
      aiCalibration:
        'JLPT N4 level: use ~300 basic Kanji, te-form/ta-form/nai-form connectors, everyday conversational fillers, and mix polite with friendly plain forms.',
      ttsRate: 0.94,
    },
    {
      id: 'N3',
      shortLabel: 'N3',
      fullLabel: 'JLPT N3 · Intermediate',
      rank: 3,
      description: '~650 Kanji, natural casual speech, passive/causative, and bridging into native media.',
      aiCalibration:
        'JLPT N3 level: use ~650 common Kanji, natural casual conversational contractions (〜てる, 〜ちゃう, んだ), nuance particles, and medium-length natural turns.',
      ttsRate: 1.0,
    },
    {
      id: 'N2',
      shortLabel: 'N2',
      fullLabel: 'JLPT N2 · Upper-Intermediate',
      rank: 4,
      description: '~1,000 Kanji, natural casual & keigo register switching, news & workplace fluency.',
      aiCalibration:
        'JLPT N2 level: use natural ~1,000+ Kanji, fluent register switching between casual friend talk and workplace Keigo (sonkeigo/kenjougo), idiomatic expressions, and native speed.',
      ttsRate: 1.03,
    },
    {
      id: 'N1',
      shortLabel: 'N1',
      fullLabel: 'JLPT N1 · Near-Native',
      rank: 5,
      description: '2,000+ Joyo Kanji, subtle nuance, literary/professional expressions, and native speed.',
      aiCalibration:
        'JLPT N1 level: use full Joyo Kanji, nuanced idiomatic and literary/business Japanese, fast natural cadence, and subtle pragmatic implications.',
      ttsRate: 1.06,
    },
  ],
};

const HSK_LADDER: LanguageProficiencyLadder = {
  scaleName: 'HSK',
  scaleDescription: 'Hanyu Shuiping Kaoshi (Zero to HSK 6)',
  tiers: [
    {
      id: 'Zero',
      shortLabel: 'Zero',
      fullLabel: 'Starting from Zero',
      rank: 0,
      description: '4 tones + neutral tone, Pinyin sounds, and core survival greetings.',
      aiCalibration:
        'Absolute Zero Mandarin starter: stick to 1-3 syllable survival chunks with full tone-marked Pinyin and ultra-clear tone awareness.',
      ttsRate: 0.82,
    },
    {
      id: 'HSK 1',
      shortLabel: 'HSK 1',
      fullLabel: 'HSK 1 · Core Foundation',
      rank: 1,
      description: '~150 core words with full Pinyin support and simple present-time statements.',
      aiCalibration:
        'HSK 1 level: stay strictly within ~150 core everyday words, simple SVO sentences, and full Pinyin tone scaffolding.',
      ttsRate: 0.86,
    },
    {
      id: 'HSK 2',
      shortLabel: 'HSK 2',
      fullLabel: 'HSK 2 · Daily Basics',
      rank: 2,
      description: '~300 words, measure words, time expressions, and everyday errands.',
      aiCalibration:
        'HSK 2 level: use ~300 foundational words, common measure words, 了/过 aspect basics, and clear Pinyin support.',
      ttsRate: 0.92,
    },
    {
      id: 'HSK 3',
      shortLabel: 'HSK 3',
      fullLabel: 'HSK 3 · Conversational',
      rank: 3,
      description: '~600 words, 把/被 basics, natural connectors, and smooth daily chat.',
      aiCalibration:
        'HSK 3 level: use ~600 vocabulary words, natural everyday connectors (因为…所以, 虽然…但是), result complements, and relaxed conversational cadence.',
      ttsRate: 0.98,
    },
    {
      id: 'HSK 4',
      shortLabel: 'HSK 4',
      fullLabel: 'HSK 4 · Independent Fluency',
      rank: 4,
      description: '~1,200 words, richer idioms, opinions, and work/travel discussions.',
      aiCalibration:
        'HSK 4 level: use ~1,200+ words, natural spoken fillers (其实, 说实话, 反正), common 4-character chengyu where natural, and full sentences.',
      ttsRate: 1.0,
    },
    {
      id: 'HSK 5',
      shortLabel: 'HSK 5',
      fullLabel: 'HSK 5 · Advanced Fluency',
      rank: 5,
      description: '~2,500 words, minimal Pinyin scaffolding, idiomatic depth, and native pace.',
      aiCalibration:
        'HSK 5 level: use rich ~2,500-word vocabulary, nuanced chengyu and colloquial phrasing, natural native speed, and challenge the learner without over-simplifying.',
      ttsRate: 1.04,
    },
    {
      id: 'HSK 6',
      shortLabel: 'HSK 6',
      fullLabel: 'HSK 6 · Mastery',
      rank: 6,
      description: '5,000+ words, abstract topics, humor, and near-native precision.',
      aiCalibration:
        'HSK 6 mastery: use sophisticated 5,000+ word range, subtle cultural allusions, native rhetorical flow, and nuanced tone.',
      ttsRate: 1.06,
    },
  ],
};

const TOPIK_LADDER: LanguageProficiencyLadder = {
  scaleName: 'TOPIK',
  scaleDescription: 'Test of Proficiency in Korean (Zero to TOPIK 6)',
  tiers: [
    {
      id: 'Zero',
      shortLabel: 'Zero',
      fullLabel: 'Starting from Zero',
      rank: 0,
      description: 'Hangul consonants/vowels, syllable blocks, and basic polite greetings.',
      aiCalibration:
        'Absolute Zero Korean starter: use ultra-simple Hangul words with Revised Romanization on every item and gentle polite greetings.',
      ttsRate: 0.82,
    },
    {
      id: 'TOPIK 1',
      shortLabel: 'TOPIK 1',
      fullLabel: 'TOPIK 1 · Beginner',
      rank: 1,
      description: '~800 core words, -아/어요 polite endings, particles, and daily survival.',
      aiCalibration:
        'TOPIK 1 level: use basic everyday vocabulary (~800 words), polite -아/어요 endings, core particles (은/는, 이/가, 을/를, 에/에서), and short clear sentences.',
      ttsRate: 0.86,
    },
    {
      id: 'TOPIK 2',
      shortLabel: 'TOPIK 2',
      fullLabel: 'TOPIK 2 · High Beginner',
      rank: 2,
      description: '~1,500 words, past/future tenses, -고 싶어요, and everyday errands.',
      aiCalibration:
        'TOPIK 2 level: use ~1,500 words, basic connective endings (-고, -아서/어서, -지만), polite informal (-아/어요) and basic honorifics (-시-).',
      ttsRate: 0.92,
    },
    {
      id: 'TOPIK 3',
      shortLabel: 'TOPIK 3',
      fullLabel: 'TOPIK 3 · Intermediate',
      rank: 3,
      description: 'Natural daily conversations, indirect speech, and casual Banmal awareness.',
      aiCalibration:
        'TOPIK 3 level: use intermediate conversational Korean, natural endings (-거든요, -잖아요, -는데), and clear distinctions between Jondaetmal and Banmal.',
      ttsRate: 0.98,
    },
    {
      id: 'TOPIK 4',
      shortLabel: 'TOPIK 4',
      fullLabel: 'TOPIK 4 · Upper-Intermediate',
      rank: 4,
      description: 'Workplace & social nuance, idioms, and confident extended turns.',
      aiCalibration:
        'TOPIK 4 level: use rich upper-intermediate vocabulary, nuanced speech levels, natural colloquial expressions, and multi-clause storytelling.',
      ttsRate: 1.02,
    },
    {
      id: 'TOPIK 5',
      shortLabel: 'TOPIK 5',
      fullLabel: 'TOPIK 5 · Advanced',
      rank: 5,
      description: 'Abstract discussions, Sino-Korean vocabulary, and native-speed flow.',
      aiCalibration:
        'TOPIK 5 level: use advanced Sino-Korean vocabulary, formal/informal register agility, nuanced proverbs, and natural native speed.',
      ttsRate: 1.05,
    },
    {
      id: 'TOPIK 6',
      shortLabel: 'TOPIK 6',
      fullLabel: 'TOPIK 6 · Mastery',
      rank: 6,
      description: 'Near-native fluency across media, workplace, and subtle cultural register.',
      aiCalibration:
        'TOPIK 6 mastery: use near-native expressions, subtle emotional particles, news/professional fluency, and effortless natural flow.',
      ttsRate: 1.06,
    },
  ],
};

function buildCefrLadder(examPrefix?: string, scaleLabel = 'CEFR'): LanguageProficiencyLadder {
  const tag = (lvl: string) => (examPrefix ? `${examPrefix} ${lvl}` : undefined);
  return {
    scaleName: examPrefix ? `${scaleLabel} (${examPrefix})` : scaleLabel,
    scaleDescription: `${scaleLabel} proficiency scale (A0 Zero to C2 Mastery)`,
    tiers: [
      {
        id: 'A0 Zero',
        shortLabel: 'A0',
        fullLabel: 'A0 Zero · First Words',
        examTag: tag('A0'),
        rank: 0,
        description: 'Starting from scratch with core sounds, greetings, and survival phrases.',
        aiCalibration:
          'CEFR A0 Zero starter: use ultra-simple survival phrases (2-5 words), slow clear articulation, and supportive phonetic tips.',
        ttsRate: 0.84,
      },
      {
        id: 'A1',
        shortLabel: 'A1',
        fullLabel: 'A1 · Breakthrough',
        examTag: tag('A1'),
        rank: 1,
        description: 'Everyday introductions, ordering food, numbers, and simple present tense.',
        aiCalibration:
          'CEFR A1 level: stick to high-frequency concrete vocabulary, present tense, simple polite requests, and short clear sentences.',
        ttsRate: 0.88,
      },
      {
        id: 'A2',
        shortLabel: 'A2',
        fullLabel: 'A2 · Elementary',
        examTag: tag('A2'),
        rank: 2,
        description: 'Daily routines, past weekend stories, shopping, and simple opinions.',
        aiCalibration:
          'CEFR A2 level: use practical everyday vocabulary, past/future basics, simple connectors (because, so, but), and clear natural sentences.',
        ttsRate: 0.94,
      },
      {
        id: 'B1',
        shortLabel: 'B1',
        fullLabel: 'B1 · Intermediate',
        examTag: tag('B1'),
        rank: 3,
        description: 'Conversational fluency on travel, work, hobbies, and explaining reasons.',
        aiCalibration:
          'CEFR B1 level: use natural everyday idioms, relaxed conversational flow, connected speech, and multi-sentence stories.',
        ttsRate: 1.0,
      },
      {
        id: 'B2',
        shortLabel: 'B2',
        fullLabel: 'B2 · Upper-Intermediate',
        examTag: tag('B2'),
        rank: 4,
        description: 'Confident debates, tech/career discussions, humor, and spontaneous nuance.',
        aiCalibration:
          'CEFR B2 level: use rich idiomatic expressions, nuanced conditionals/subjunctives, natural fillers, and confident workplace or social fluency.',
        ttsRate: 1.03,
      },
      {
        id: 'C1',
        shortLabel: 'C1',
        fullLabel: 'C1 · Advanced',
        examTag: tag('C1'),
        rank: 5,
        description: 'Subtle register shifts, abstract reasoning, reductions, and rapid flow.',
        aiCalibration:
          'CEFR C1 level: use sophisticated vocabulary, subtle pragmatics, fast natural connected speech, and complex syntactic agility.',
        ttsRate: 1.06,
      },
      {
        id: 'C2',
        shortLabel: 'C2',
        fullLabel: 'C2 · Mastery',
        examTag: tag('C2'),
        rank: 6,
        description: 'Near-native precision across slang, rhetoric, humor, and specialized topics.',
        aiCalibration:
          'CEFR C2 mastery: use effortless native-level nuance, cultural idioms, understated humor, and rapid native cadence.',
        ttsRate: 1.08,
      },
    ],
  };
}

const EXAM_PREFIX_BY_BASE: Record<string, string> = {
  es: 'DELE',
  fr: 'DELF/DALF',
  de: 'Goethe',
  it: 'CILS',
  pt: 'CAPLE',
  ru: 'TORFL',
  nl: 'CNaVT',
  sv: 'TISUS',
  pl: 'B1/C2',
  el: 'Ellinomatheia',
  tr: 'TÖMER',
  ar: 'ALPT',
  hi: 'CEFR',
};

export function getProficiencyLadder(languageCode: string): LanguageProficiencyLadder {
  const base = (languageCode.split('-')[0] || '').toLowerCase();
  if (base === 'ja') return JLPT_LADDER;
  if (base === 'zh' || base === 'yue') return HSK_LADDER;
  if (base === 'ko') return TOPIK_LADDER;
  const examPrefix = EXAM_PREFIX_BY_BASE[base];
  return buildCefrLadder(examPrefix, 'CEFR');
}

export function getDefaultTierForLanguage(languageCode: string): string {
  const ladder = getProficiencyLadder(languageCode);
  // Default to Tier rank 1 (A1 / N5 / HSK 1 / TOPIK 1)
  return ladder.tiers[1]?.id ?? ladder.tiers[0].id;
}

export function getTierMetadata(languageCode: string, rawLevel: string): ProficiencyTier {
  const ladder = getProficiencyLadder(languageCode);
  const normalized = normalizeProficiencyLevel(languageCode, rawLevel);
  return (
    ladder.tiers.find((t) => t.id === normalized) ??
    ladder.tiers[1] ??
    ladder.tiers[0]
  );
}

export function normalizeProficiencyLevel(languageCode: string, rawLevel: unknown): string {
  const ladder = getProficiencyLadder(languageCode);
  if (typeof rawLevel === 'string') {
    const exact = ladder.tiers.find((t) => t.id.toLowerCase() === rawLevel.trim().toLowerCase());
    if (exact) return exact.id;

    // Migrate legacy 3-tier levels cleanly
    const lower = rawLevel.trim().toLowerCase();
    if (lower === 'beginner') {
      return ladder.tiers.find((t) => t.rank === 1)?.id ?? ladder.tiers[0].id;
    }
    if (lower === 'conversational') {
      return (
        ladder.tiers.find((t) => t.rank === 3)?.id ??
        ladder.tiers.find((t) => t.rank === 2)?.id ??
        ladder.tiers[1]?.id ??
        ladder.tiers[0].id
      );
    }
    if (lower === 'advanced' || lower === 'fluent') {
      return (
        ladder.tiers.find((t) => t.rank === 5)?.id ??
        ladder.tiers[ladder.tiers.length - 1].id
      );
    }
  }
  return getDefaultTierForLanguage(languageCode);
}

const NON_LATIN_BASE_CODES = new Set([
  'ar',
  'hi',
  'ur',
  'ru',
  'th',
  'el',
  'he',
  'bn',
  'pa',
  'uk',
  'fa',
  'ta',
  'te',
  'ml',
  'kn',
  'mr',
  'gu',
  'am',
  'ka',
  'hy',
  'my',
  'km',
  'lo',
]);

export function getAcademyTabConfig(languageCode: string, languageName: string): AcademyTabConfig {
  const base = (languageCode.split('-')[0] || '').toLowerCase();
  if (base === 'ja') {
    return {
      kind: 'kana_kanji',
      desktopLabel: 'Kana & Kanji',
      mobileLabel: 'Kana',
      title: 'Kana & Kanji Academy',
      subtitle:
        'Interactive Hiragana & Katakana sound charts, JLPT-tier Kanji cards, and audio matching drills.',
    };
  }
  if (base === 'ko') {
    return {
      kind: 'hangul',
      desktopLabel: 'Hangul Lab',
      mobileLabel: 'Hangul',
      title: 'Hangul & Syllable Lab',
      subtitle:
        'Master consonants, vowels, real-time syllable block composition (가, 나, 다…), and batchim pronunciation.',
    };
  }
  if (base === 'zh' || base === 'yue') {
    return {
      kind: 'pinyin_hanzi',
      desktopLabel: 'Pinyin & Hanzi',
      mobileLabel: 'Hanzi',
      title: 'Pinyin, Tones & Hanzi Lab',
      subtitle:
        'Interactive 4-tone + neutral audio trainer, initials/finals, and HSK-tier Hanzi characters & radicals.',
    };
  }
  if (NON_LATIN_BASE_CODES.has(base)) {
    return {
      kind: 'script_alphabet',
      desktopLabel: 'Script & Alphabet',
      mobileLabel: 'Script',
      title: `${languageName} Script & Alphabet Lab`,
      subtitle: `Master ${languageName} letters, vowel marks, sound distinctions, and reading drills.`,
    };
  }
  return {
    kind: 'phonics',
    desktopLabel: 'Phonics & Sound Lab',
    mobileLabel: 'Phonics',
    title: `${languageName} Phonics & Sound Lab`,
    subtitle:
      base === 'en'
        ? 'Connected speech, natural reductions (gonna/wanna), word stress patterns, and silent letters.'
        : `Connected speech rhythm, native sound rules, accent stress, and tricky letter patterns in ${languageName}.`,
  };
}
