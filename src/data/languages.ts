import type {
  DailyStepDefinition,
  LanguageOption,
  ProficiencyLevel,
  VoicePersonaOption,
} from '../types/language';

export const VOICE_PERSONAS: VoicePersonaOption[] = [
  {id: 'Zephyr', label: 'Zephyr', descriptor: 'Warm & Expressive Female'},
  {id: 'Puck', label: 'Puck', descriptor: 'Upbeat Casual Male'},
  {id: 'Kore', label: 'Kore', descriptor: 'Calm & Friendly Female'},
  {id: 'Fenrir', label: 'Fenrir', descriptor: 'Deep Conversational Male'},
  {id: 'Charon', label: 'Charon', descriptor: 'Clear Storyteller Male'},
];

export const PINNED_DEFAULT_LANGUAGES: LanguageOption[] = [
  {
    code: 'en-US',
    name: 'English',
    nativeName: 'English',
    shortTag: 'EN',
    guideLabel: 'Stress & Phonetics',
    isDefaultPinned: true,
  },
  {
    code: 'ja-JP',
    name: 'Japanese',
    nativeName: '日本語',
    shortTag: 'JA',
    guideLabel: 'Romaji',
    isDefaultPinned: true,
  },
  {
    code: 'zh-CN',
    name: 'Mandarin Chinese',
    nativeName: '中文',
    shortTag: 'ZH',
    guideLabel: 'Pinyin',
    isDefaultPinned: true,
  },
  {
    code: 'ko-KR',
    name: 'Korean',
    nativeName: '한국어',
    shortTag: 'KO',
    guideLabel: 'Romanization',
    isDefaultPinned: true,
  },
];

export const WORLD_LANGUAGE_CATALOG: LanguageOption[] = [
  ...PINNED_DEFAULT_LANGUAGES,
  {code: 'es-ES', name: 'Spanish', nativeName: 'Español', shortTag: 'ES', guideLabel: 'Phonetics'},
  {code: 'fr-FR', name: 'French', nativeName: 'Français', shortTag: 'FR', guideLabel: 'Phonetics'},
  {code: 'de-DE', name: 'German', nativeName: 'Deutsch', shortTag: 'DE', guideLabel: 'Phonetics'},
  {code: 'ar-SA', name: 'Arabic', nativeName: 'العربية', shortTag: 'AR', guideLabel: 'Transliteration'},
  {code: 'hi-IN', name: 'Hindi', nativeName: 'हिन्दी', shortTag: 'HI', guideLabel: 'Romanization'},
  {code: 'ur-PK', name: 'Urdu', nativeName: 'اردو', shortTag: 'UR', guideLabel: 'Romanization'},
  {code: 'tr-TR', name: 'Turkish', nativeName: 'Türkçe', shortTag: 'TR', guideLabel: 'Phonetics'},
  {code: 'ru-RU', name: 'Russian', nativeName: 'Русский', shortTag: 'RU', guideLabel: 'Transliteration'},
  {code: 'it-IT', name: 'Italian', nativeName: 'Italiano', shortTag: 'IT', guideLabel: 'Phonetics'},
  {code: 'pt-BR', name: 'Portuguese', nativeName: 'Português', shortTag: 'PT', guideLabel: 'Phonetics'},
  {code: 'id-ID', name: 'Indonesian', nativeName: 'Bahasa Indonesia', shortTag: 'ID', guideLabel: 'Phonetics'},
  {code: 'th-TH', name: 'Thai', nativeName: 'ไทย', shortTag: 'TH', guideLabel: 'RTGS Romanization'},
  {code: 'vi-VN', name: 'Vietnamese', nativeName: 'Tiếng Việt', shortTag: 'VI', guideLabel: 'Tone Guide'},
  {code: 'nl-NL', name: 'Dutch', nativeName: 'Nederlands', shortTag: 'NL', guideLabel: 'Phonetics'},
  {code: 'pl-PL', name: 'Polish', nativeName: 'Polski', shortTag: 'PL', guideLabel: 'Phonetics'},
  {code: 'sv-SE', name: 'Swedish', nativeName: 'Svenska', shortTag: 'SV', guideLabel: 'Phonetics'},
  {code: 'el-GR', name: 'Greek', nativeName: 'Ελληνικά', shortTag: 'EL', guideLabel: 'Romanization'},
  {code: 'he-IL', name: 'Hebrew', nativeName: 'עברית', shortTag: 'HE', guideLabel: 'Transliteration'},
  {code: 'bn-IN', name: 'Bengali', nativeName: 'বাংলা', shortTag: 'BN', guideLabel: 'Romanization'},
  {code: 'pa-IN', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', shortTag: 'PA', guideLabel: 'Romanization'},
  {code: 'ms-MY', name: 'Malay', nativeName: 'Bahasa Melayu', shortTag: 'MS', guideLabel: 'Phonetics'},
  {code: 'fil-PH', name: 'Filipino', nativeName: 'Filipino', shortTag: 'FIL', guideLabel: 'Phonetics'},
  {code: 'sw-KE', name: 'Swahili', nativeName: 'Kiswahili', shortTag: 'SW', guideLabel: 'Phonetics'},
  {code: 'uk-UA', name: 'Ukrainian', nativeName: 'Українська', shortTag: 'UK', guideLabel: 'Transliteration'},
  {code: 'cs-CZ', name: 'Czech', nativeName: 'Čeština', shortTag: 'CS', guideLabel: 'Phonetics'},
  {code: 'fa-IR', name: 'Persian', nativeName: 'فارسی', shortTag: 'FA', guideLabel: 'Transliteration'},
  {code: 'ta-IN', name: 'Tamil', nativeName: 'தமிழ்', shortTag: 'TA', guideLabel: 'Romanization'},
  {code: 'nb-NO', name: 'Norwegian', nativeName: 'Norsk', shortTag: 'NO', guideLabel: 'Phonetics'},
  {code: 'yue-HK', name: 'Cantonese', nativeName: '廣東話', shortTag: 'YUE', guideLabel: 'Jyutping'},
];

export const DAILY_PATH_STEPS: DailyStepDefinition[] = [
  {
    id: 'warmup',
    stepNumber: 1,
    title: 'Warmup Vocab',
    subtitle: 'High-frequency words and instant listening recall',
    focus: 'Core spoken vocabulary and quick audio recognition',
    durationLabel: '1 min',
    xpReward: 25,
  },
  {
    id: 'phrasing',
    stepNumber: 2,
    title: 'Natural Phrasing',
    subtitle: 'Choose what native speakers actually say in context',
    focus: 'Everyday idioms, politeness levels, and natural tone',
    durationLabel: '1.5 min',
    xpReward: 25,
  },
  {
    id: 'builder',
    stepNumber: 3,
    title: 'Sentence Builder',
    subtitle: 'Tap blocks into natural spoken word order',
    focus: 'Conversational sentence structure and particles',
    durationLabel: '1.5 min',
    xpReward: 25,
  },
  {
    id: 'speaking',
    stepNumber: 4,
    title: 'Quick Speaking Prompt',
    subtitle: 'Listen, shadow aloud, and lock in pronunciation',
    focus: 'Rhythm, intonation, and clear mouth articulation',
    durationLabel: '1 min',
    xpReward: 25,
  },
];

export interface VoiceScenarioOption {
  id: string;
  title: string;
  subtitle: string;
  context: string;
  durationHint: string;
}

export const VOICE_SCENARIOS: VoiceScenarioOption[] = [
  {
    id: 'casual_chat',
    title: 'Casual Daily Chat',
    subtitle: 'Catching up with a friendly local over daily routines and weekend plans',
    context: 'Warm, relaxed everyday chat with natural filler words and friendly follow-up questions',
    durationHint: '3–5 min chat',
  },
  {
    id: 'tech_interview',
    title: 'Tech/Startup Interview',
    subtitle: 'Walking through product ideas, engineering trade-offs, and team impact',
    context: 'Encouraging startup founder or tech lead chat focused on clear, confident explanations',
    durationHint: '5 min prep',
  },
  {
    id: 'coffee_travel',
    title: 'Coffee & Travel',
    subtitle: 'Ordering custom drinks, asking locals for hidden gems, and getting around',
    context: 'Polite, effortless café and neighborhood transit conversations with a friendly local',
    durationHint: '3 min roleplay',
  },
  {
    id: 'culture_anime',
    title: 'Culture & Anime/K-Drama',
    subtitle: 'Sharing favorite shows, music, food, and cultural moments naturally',
    context: 'Lively pop-culture, cinema, anime, K-drama, and local food chat with genuine enthusiasm',
    durationHint: '5 min talk',
  },
  {
    id: 'free_talk',
    title: 'Free Talk',
    subtitle: 'Open-ended conversation about whatever is on your mind today',
    context: 'Unscripted friendly conversation adapting smoothly to whatever topic the learner brings up',
    durationHint: 'Open session',
  },
];

export const ROLEPLAY_MISSIONS: import('../types/language').RoleplayMissionOption[] = [
  {
    id: 'cafe_order',
    title: 'Custom Coffee & Wi-Fi Password',
    subtitle: 'Order a customized coffee, ask for the café Wi-Fi password, and wrap up politely.',
    context: 'Cozy neighborhood specialty coffee shop counter',
    aiRole: 'Warm, friendly local barista taking your order',
    durationHint: '3 objectives',
    objectives: [
      {id: 'order_coffee', label: 'Greet politely & order a custom coffee (size, milk, or iced)'},
      {id: 'ask_wifi', label: 'Ask for the Wi-Fi password'},
      {id: 'confirm', label: 'Confirm the order/password & thank the barista'},
    ],
  },
  {
    id: 'tech_internship',
    title: 'AI Project Job Interview',
    subtitle: 'Introduce your background, explain an AI project you built, and ask about the team.',
    context: 'Friendly technical job interview with a hiring lead',
    aiRole: 'Supportive engineering lead interviewing you for an AI/software role',
    durationHint: '3 objectives',
    objectives: [
      {id: 'intro', label: 'Introduce yourself and your technical focus'},
      {id: 'explain_ai', label: 'Explain your AI project and its real-world impact'},
      {id: 'ask_team', label: 'Ask about the team stack or next interview steps'},
    ],
  },
  {
    id: 'market_negotiation',
    title: 'Negotiating at a Local Market',
    subtitle: 'Ask about an item, politely negotiate a better price, and close the deal.',
    context: 'Vibrant local weekend street market stall',
    aiRole: 'Cheerful, witty local shopkeeper selling handmade goods or fresh produce',
    durationHint: '3 objectives',
    objectives: [
      {id: 'ask_price', label: 'Ask about an item and how much it costs'},
      {id: 'negotiate', label: 'Politely negotiate a discount or bundle price'},
      {id: 'close', label: 'Agree on the final price and thank the seller'},
    ],
  },
  {
    id: 'hotel_checkin',
    title: 'Hotel Check-In & Room Issue',
    subtitle: 'Check in with your reservation, politely explain a room issue, and confirm the fix.',
    context: 'Boutique hotel reception desk',
    aiRole: 'Attentive, welcoming front-desk receptionist',
    durationHint: '3 objectives',
    objectives: [
      {id: 'checkin', label: 'Greet reception and give your reservation details'},
      {id: 'room_issue', label: 'Politely explain a minor room issue (noise, AC, or Wi-Fi)'},
      {id: 'confirm_fix', label: 'Confirm the solution or room change & say thank you'},
    ],
  },
  {
    id: 'transit_directions',
    title: 'Asking Directions & Transit',
    subtitle: 'Excuse yourself politely, ask which line or turn to take, and confirm the route.',
    context: 'Busy central train station concourse',
    aiRole: 'Helpful local commuter pausing to help you navigate',
    durationHint: '3 objectives',
    objectives: [
      {id: 'excuse', label: 'Get attention politely and name your destination'},
      {id: 'route', label: 'Ask which train, exit, or direction to take'},
      {id: 'verify', label: 'Confirm travel time or landmark and thank them'},
    ],
  },
];

export const GRAMMAR_FOCUS_OPTIONS: string[] = [
  'Tenses & Storytelling',
  'Connectors & Fluency Fillers',
  'Politeness Levels',
  'Prepositions & Particles',
  'Sentence Structure',
];

export const PROFICIENCY_LEVELS: {
  id: ProficiencyLevel;
  description: string;
}[] = [
  {id: 'Beginner', description: 'Simple everyday words, short sentences, and gentle pacing'},
  {id: 'Conversational', description: 'Natural everyday idioms, relaxed phrasing, and medium replies'},
  {id: 'Advanced', description: 'Rich vocabulary, complex grammar, and native-speed flow'},
];

const STARTER_PHRASES_BY_LANG: Record<string, Record<ProficiencyLevel, string[]>> = {
  'ja-JP': {
    Beginner: [
      '私は冷たいコーヒーを飲みたいです、一つください。',
      'すみません、駅はどこにありますか？',
      'あなたのアイデアはとても良いと思います。',
    ],
    Conversational: [
      '今日は仕事がたくさんあるので、とても忙しいです。',
      'もし時間があったら、週末に一緒に映画を見ませんか？',
      'あなたの言っていることの意味がよく分かりました。',
    ],
    Advanced: [
      'その件につきましては、一度社内で検討した上でご連絡いたします。',
      '昨日の会議の雰囲気は少し緊張していたように感じました。',
      'ご期待に沿えるよう最善を尽くしますので、よろしくお願いいたします。',
    ],
  },
  'zh-CN': {
    Beginner: [
      '我想喝一杯冰咖啡，请给我一杯。',
      '请问，火车站在哪里？',
      '我觉得你的主意非常好。',
    ],
    Conversational: [
      '今天我有很多工作要做，所以非常忙。',
      '如果周末有时间的话，我们一起去喝咖啡吧。',
      '我觉得这个办法挺好的，我们就这样决定吧。',
    ],
    Advanced: [
      '关于这个方案的细节，我们需要进一步沟通协调一下。',
      '虽然遇到了一些挑战，但整体进度还算符合预期。',
      '如果方便的话，能不能把相关资料发给我参考一下？',
    ],
  },
  'ko-KR': {
    Beginner: [
      '저는 차가운 커피를 마시고 싶어요. 하나 주세요.',
      '실례지만 기차역이 어디에 있나요?',
      '당신의 생각이 아주 좋다고 생각해요.',
    ],
    Conversational: [
      '오늘은 일이 너무 많아서 정말 바빠요.',
      '주말에 시간 괜찮으면 같이 점심 먹을래요?',
      '그 방법 꽤 좋은 것 같은데 한번 해 봅시다.',
    ],
    Advanced: [
      '이번 프로젝트 방향에 대해서는 팀원들과 좀 더 논의해 볼 필요가 있습니다.',
      '예상보다 일정이 빠듯하지만 최대한 맞춰 보도록 하겠습니다.',
      '말씀하신 취지는 충분히 공감하지만 현실적인 부분도 고려해야 합니다.',
    ],
  },
  'es-ES': {
    Beginner: [
      'Yo quiero beber un café frío, por favor deme uno.',
      '¿Puede decirme dónde está ubicada la estación de tren?',
      'Pienso que tu idea es muy buena, hagámoslo.',
    ],
    Conversational: [
      'Hoy estoy muy ocupado porque tengo muchos trabajos que hacer.',
      'Si tienes tiempo este fin de semana, ¿quieres tomar un café?',
      'Me parece una buena idea, deberíamos intentarlo pronto.',
    ],
    Advanced: [
      'Con respecto a esa propuesta, convendría analizar primero su viabilidad.',
      'Aunque surgieron varios imprevistos, logramos sacar el proyecto adelante.',
      'Agradezco mucho tu disposición para ayudarnos con este tema.',
    ],
  },
  'fr-FR': {
    Beginner: [
      'Je veux boire un café froid, donnez-m’en un s’il vous plaît.',
      'Pouvez-vous me dire où se trouve la gare ?',
      'Je pense que ton idée est très bonne, faisons-le.',
    ],
    Conversational: [
      'Aujourd’hui je suis très occupé parce que j’ai beaucoup de travail.',
      'Si tu es libre ce week-end, on pourrait aller boire un verre.',
      'Je trouve que c’est une excellente proposition, on essaie ?',
    ],
    Advanced: [
      'Concernant ce dossier, il serait préférable d’en discuter lors de la prochaine réunion.',
      'Bien que le délai soit serré, nous ferons tout notre possible pour respecter l’échéance.',
      'Je vous remercie par avance de bien vouloir me confirmer votre disponibilité.',
    ],
  },
  'de-DE': {
    Beginner: [
      'Ich möchte einen kalten Kaffee trinken, bitte geben Sie mir einen.',
      'Können Sie mir sagen, wo der Bahnhof ist?',
      'Ich finde, deine Idee ist sehr gut, lass es uns machen.',
    ],
    Conversational: [
      'Heute bin ich sehr beschäftigt, weil ich viele Aufgaben habe.',
      'Hast du am Wochenende Lust, zusammen einen Kaffee zu trinken?',
      'Das klingt nach einem guten Plan, lass uns das ausprobieren.',
    ],
    Advanced: [
      'Bezüglich dieses Vorschlags sollten wir zunächst alle Details im Team abstimmen.',
      'Obwohl die Zeit knapp war, konnten wir das Projekt erfolgreich abschließen.',
      'Vielen Dank im Voraus für Ihre Unterstützung in dieser Angelegenheit.',
    ],
  },
  'en-US': {
    Beginner: [
      'I want to drink a cold coffee, please give me one.',
      'Can you tell me where is the train station located?',
      'I think your idea is very good, let us do it.',
    ],
    Conversational: [
      'Today I am very busy because I have many works to finish.',
      'If you have free time on weekend, shall we meet for coffee?',
      'I very much agree with your opinion about this topic.',
    ],
    Advanced: [
      'Regarding the aforementioned schedule, I would like to propose a slight adjustment.',
      'Despite the unexpected setback, we managed to deliver the project on time.',
      'Please let me know at your earliest convenience whether this works for you.',
    ],
  },
};

function mapTierToBucket(level: ProficiencyLevel): 'Beginner' | 'Conversational' | 'Advanced' {
  const lower = String(level || '').toLowerCase();
  if (
    lower.includes('zero') ||
    lower === 'a0' ||
    lower === 'a1' ||
    lower === 'n5' ||
    lower === 'hsk 1' ||
    lower === 'topik 1' ||
    lower === 'beginner'
  ) {
    return 'Beginner';
  }
  if (
    lower === 'n2' ||
    lower === 'n1' ||
    lower === 'hsk 5' ||
    lower === 'hsk 6' ||
    lower === 'topik 5' ||
    lower === 'topik 6' ||
    lower === 'c1' ||
    lower === 'c2' ||
    lower === 'advanced'
  ) {
    return 'Advanced';
  }
  return 'Conversational';
}

export function getStiffStarterSentences(
  langCode: string,
  langName: string,
  level: ProficiencyLevel,
): string[] {
  const bucket = mapTierToBucket(level);
  const exact = STARTER_PHRASES_BY_LANG[langCode]?.[bucket];
  if (exact) return exact;

  const base = langCode.split('-')[0]?.toLowerCase() ?? '';
  const prefixMatch = Object.entries(STARTER_PHRASES_BY_LANG).find(([code]) =>
    code.toLowerCase().startsWith(`${base}-`),
  );
  if (prefixMatch?.[1]?.[bucket]) {
    return prefixMatch[1][bucket];
  }

  if (bucket === 'Beginner') {
    return [
      `How do locals naturally order an iced coffee in ${langName}?`,
      `Excuse me, could you tell me where the nearest station is? (${langName})`,
      `I really like your idea, let's do it! (${langName})`,
    ];
  }
  if (bucket === 'Advanced') {
    return [
      `Regarding this proposal, let's align on the key trade-offs first. (${langName})`,
      `Although the timeline was tight, we delivered on schedule. (${langName})`,
      `Could you confirm your availability at your earliest convenience? (${langName})`,
    ];
  }
  return [
    `Today I have a lot of work, so I am super busy. (${langName})`,
    `If you're free this weekend, want to grab coffee together? (${langName})`,
    `I think that's a great idea — let's give it a try! (${langName})`,
  ];
}
